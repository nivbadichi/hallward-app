// The core hands the person's key to the gatekeeper and tells the door where it is
// (ADR-0042; the gatekeeper is ADR-0040 decision 3, the key's way is ADR-0039 decision 5).
//
// BUILT AND SWITCHED OFF, IN EVERY BUILD. `switch` is nothing: there is no environment variable,
// no path and no setting that turns real runs on, so no gatekeeper is started, no Claude is started,
// nothing is spent, and the person's key in the safe is not even read. Only the app's own tests
// switch real runs on, by calling `Team::start_with` themselves, with a stand-in for Claude and a
// made-up key in a `HallWard/test/...` entry of the safe. The owner's own switch comes with the
// piece that lets him ask for his first real task; no page operation turns real runs on.
//
// When real runs are switched on (by that test call) and a key is kept in the safe, the core:
// 1. makes a launch secret, new at each launch (32 random bytes from Windows, 64 hex characters,
//    written once into a text given its whole room first; the random bytes are wiped at once);
// 2. starts the gatekeeper in its own-computer mode inside the same group as the door, and hands
//    it two lines on its standard input, `key <KEY>` and `secret <SECRET>`, nothing else;
// 3. reads the port the gatekeeper says it took (`HALLWARD_GATEKEEPER_PORT=<n>`);
// 4. starts the door with `--own-computer --work <folder> --claude <command>`, and hands it the
//    line `gatekeeper http://127.0.0.1:<port> <secret>` on its standard input; the door says
//    `HALLWARD_GATEKEEPER=taken` or `refused` (team.rs reads that).
// The key is in the core's memory only for the length of the first write, then wiped. The secret
// is in no file, no log, no command line and never reaches a page. In the core it exists as one text
// (the secret) and one text for the line handed to the door, each built without growing, so no
// smaller copy is left behind; both are wiped once written or let go. What is not wiped: the
// copies the operating system makes in the pipes while it carries the text, and the copy each real
// Claude run holds in its environment. It is NOT out of every environment: each
// real Claude run is handed it as its ANTHROPIC_API_KEY (ADR-0040, engine/src/body-claude.js), and
// ADR-0042 lists what must be decided about that before the owner's switch. The gatekeeper's
// standard input stays open for its whole life; it closes when that input ends, or when the group
// ends. When the door ends, the core ends the gatekeeper too, and says no gatekeeper holds the key.

use crate::kept::Kept;
use crate::safe::{wipe, wipe_text, Key};
use crate::team::{node, not_started, Said};
use std::ffi::OsString;
use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{ChildStdin, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::Duration;

/// The gatekeeper's own flag for the person's own computer.
pub const OWN_FLAG: &str = "--own-computer";
/// What the gatekeeper says first, once it listens: its port.
const PORT_LINE: &str = "HALLWARD_GATEKEEPER_PORT=";
/// What the door says to the gatekeeper line it is handed (door/bin/door.js).
pub const GATE_TAKEN: &str = "HALLWARD_GATEKEEPER=taken";
pub const GATE_REFUSED: &str = "HALLWARD_GATEKEEPER=refused";
/// Settings the gatekeeper refuses in this mode: they must not reach it from the app's own surroundings.
const NOT_WITH_OWN_FLAG: [&str; 3] = ["GATEKEEPER_KEY_FILE", "GATEKEEPER_HOST", "GATEKEEPER_PORT"];
const STARTING_TOO_LONG: &str = "The gatekeeper did not start: it said nothing.";

/// What real runs are switched on with: the command the door starts instead of Claude. Only the
/// app's own tests make one (`Team::start_with`); nothing in a build the owner can run does.
#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(not(test), allow(dead_code))]
pub struct Real {
    pub claude: String,
}

/// The switch of real runs for the app as the owner runs it: nothing, in every build. It reads no
/// environment variable and no file. The owner's switch comes with piece 8.
pub fn switch() -> Option<Real> {
    None
}

/// The launch secret, in the core's memory. It is wiped when let go, on every path.
pub struct Secret(String);

impl Secret {
    pub fn new(text: String) -> Secret {
        Secret(text)
    }
    pub fn as_str(&self) -> &str {
        &self.0
    }
    #[cfg(test)]
    pub fn capacity(&self) -> usize {
        self.0.capacity()
    }
}

impl Drop for Secret {
    fn drop(&mut self) {
        wipe_text(&mut self.0);
    }
}

/// The words the door is started with. Without real runs they are exactly what they were before
/// this piece; with them the three more of the person's own computer are added.
pub fn door_words(home: &Path, town: &Path, data: &Path, real: Option<(&Real, &Path)>) -> Vec<OsString> {
    let mut words: Vec<OsString> = vec![
        home.join("door").join("bin").join("door.js").into_os_string(),
        town.as_os_str().to_owned(),
        "--data".into(),
        data.as_os_str().to_owned(),
        "--token-from-stdin".into(),
    ];
    if let Some((real, work)) = real {
        words.extend([OWN_FLAG.into(), "--work".into(), work.as_os_str().to_owned(), "--claude".into(), real.claude.clone().into()]);
    }
    words
}

/// The two lines the gatekeeper is handed, and nothing else. The caller wipes the bytes once written.
pub fn handing(key: &Key, secret: &str) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(key.expose().len() + secret.len() + 16);
    bytes.extend_from_slice(b"key ");
    bytes.extend_from_slice(key.expose());
    bytes.extend_from_slice(b"\nsecret ");
    bytes.extend_from_slice(secret.as_bytes());
    bytes.push(b'\n');
    bytes
}

/// The line the door is handed: where the gatekeeper is, and the secret its runs bring.
/// Built in a text given its whole room first, so it never grows and leaves no smaller copy of the
/// secret behind; the caller wipes it once written.
pub fn gatekeeper_line(port: u16, secret: &str) -> String {
    let port = port.to_string();
    const START: &str = "gatekeeper http://127.0.0.1:";
    let mut line = String::with_capacity(START.len() + port.len() + 1 + secret.len() + 1);
    line.push_str(START);
    line.push_str(&port);
    line.push(' ');
    line.push_str(secret);
    line.push('\n');
    line
}

/// The port in the gatekeeper's first line.
pub fn parse_gate_port(line: &str) -> Option<u16> {
    let digits = line.trim().strip_prefix(PORT_LINE)?;
    if digits.is_empty() || digits.len() > 5 || !digits.bytes().all(|c| c.is_ascii_digit()) {
        return None;
    }
    digits.parse().ok().filter(|port| *port != 0)
}

/// A gatekeeper that is running and holds the key. Letting go of it closes its standard input,
/// which is how it is told to end; the group ends it too if the core goes first.
pub struct Gate {
    input: Option<ChildStdin>,
    /// False once it was told to end.
    open: bool,
    pub port: u16,
    /// Set by the thread that waits for the process, when the process has ended, for any reason.
    ended: Arc<AtomicBool>,
    /// Kept for the test that asks the gatekeeper whether it holds a key, as a run would.
    #[cfg(test)]
    pub secret: String,
}

impl Gate {
    /// Tells the gatekeeper to end, the way it was built to be told: its input ends.
    pub fn end(&mut self) {
        self.input = None;
        self.open = false;
    }
    /// Running now: not told to end, and the process has not ended by itself either.
    pub fn is_up(&self) -> bool {
        self.open && !self.ended.load(Ordering::SeqCst)
    }
    /// A gatekeeper that was never a process, for the tests of what the core says about one.
    #[cfg(test)]
    pub fn stand_in() -> Gate {
        Gate { input: None, open: true, port: 4711, ended: Arc::new(AtomicBool::new(false)), secret: "s".repeat(64) }
    }
}

/// Where the core keeps the gatekeeper from the moment it is started, before the door is, so a key
/// removed while the team is still starting ends it too. Once the key is removed, no gatekeeper is
/// stored any more: it is ended at once instead.
#[derive(Default)]
pub struct Slot(Mutex<SlotState>);

#[derive(Default)]
struct SlotState {
    removed: bool,
    gate: Option<Gate>,
}

impl Slot {
    /// Keeps the gatekeeper. False when the key was removed already: the gatekeeper is ended and
    /// nothing is kept.
    pub fn store(&self, mut gate: Gate) -> bool {
        let mut state = self.0.lock().unwrap();
        if state.removed {
            gate.end();
            return false;
        }
        state.gate = Some(gate);
        true
    }
    /// The key was removed: the gatekeeper, if one is kept, is told to end, and none is kept later.
    pub fn remove(&self) {
        let mut state = self.0.lock().unwrap();
        state.removed = true;
        if let Some(gate) = state.gate.as_mut() {
            gate.end();
        }
    }
    /// Whether a gatekeeper that holds the key is running now.
    pub fn holds(&self) -> bool {
        self.0.lock().unwrap().gate.as_ref().is_some_and(Gate::is_up)
    }
    /// The port and the secret of the gatekeeper kept, for the tests that ask it as a run would.
    #[cfg(test)]
    pub fn for_the_test(&self) -> Option<(u16, String)> {
        self.0.lock().unwrap().gate.as_ref().map(|gate| (gate.port, gate.secret.clone()))
    }
}

/// Starts the gatekeeper inside the group, hands it the key and the secret, and reads its port.
pub fn start(kept: &Kept, home: &Path, key: &Key, secret: &str) -> Result<Gate, String> {
    let mut command = node(home);
    command.arg(home.join("engine").join("gatekeeper").join("gatekeeper.js")).arg(OWN_FLAG);
    for name in NOT_WITH_OWN_FLAG {
        command.env_remove(name);
    }
    command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = command.spawn().map_err(|e| not_started(&e))?;
    // Into the group before it is handed anything.
    const NOT_TAKEN: &str = "Windows did not take the gatekeeper into the group that ends with the app.";
    kept.take(&child).map_err(|_| NOT_TAKEN.to_string())?;
    if !kept.holds(&child) {
        return Err(NOT_TAKEN.to_string());
    }
    let mut input = child.stdin.take().ok_or("The gatekeeper could not be handed the key.")?;
    let mut words = handing(key, secret);
    let wrote = input.write_all(&words).and_then(|()| input.flush());
    wipe(&mut words);
    wrote.map_err(|_| "The gatekeeper could not be handed the key.".to_string())?;

    let said = Said::default();
    let out = child.stdout.take().ok_or("The gatekeeper could not be heard.")?;
    let err = child.stderr.take().ok_or("The gatekeeper could not be heard.")?;
    let heard = said.follow(err);
    let rest = said.clone();
    let (first_line, first) = mpsc::channel::<String>();
    thread::spawn(move || {
        let mut lines = BufReader::new(out).lines().map_while(Result::ok);
        if let Some(line) = lines.next() {
            let _ = first_line.send(line);
        }
        drop(first_line);
        // What it says after the port is read to its end, so it never blocks on a full pipe.
        for line in lines {
            rest.keep(line);
        }
    });
    // Reaps the process when it ends, and records that it has: `Gate::is_up` reads it.
    let ended = Arc::new(AtomicBool::new(false));
    let when_ended = ended.clone();
    thread::spawn(move || {
        let _ = child.wait();
        when_ended.store(true, Ordering::SeqCst);
    });
    let port = match first.recv_timeout(Duration::from_secs(30)) {
        Ok(line) => match parse_gate_port(&line) {
            Some(port) => port,
            // A refusal of the gatekeeper is a sentence of its own that never repeats what it was handed.
            None => return Err(line.chars().take(300).collect()),
        },
        Err(_) => {
            for _ in 0..20 {
                if heard.is_finished() {
                    break;
                }
                thread::sleep(Duration::from_millis(50));
            }
            let last = said.last();
            return Err(if last.is_empty() { STARTING_TOO_LONG.to_string() } else { format!("The gatekeeper did not start: {last}") });
        }
    };
    Ok(Gate {
        input: Some(input),
        open: true,
        port,
        ended,
        #[cfg(test)]
        secret: secret.to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::safe::FAKE;
    use crate::team::new_token;
    use std::path::PathBuf;

    fn plain(words: &[OsString]) -> Vec<String> {
        words.iter().map(|w| w.to_string_lossy().into_owned()).collect()
    }

    #[test]
    fn the_secret_is_64_hex_characters_new_each_time_and_not_the_doors_token() {
        let (secret, token) = (new_token().unwrap(), new_token().unwrap());
        for text in [&secret, &token] {
            assert_eq!(text.len(), 64);
            assert!(text.bytes().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c)), "{text}");
        }
        assert_ne!(secret, token);
        // the shape the gatekeeper and the door accept for a secret: 32 to 256 of letters, digits, - and _
        assert!(secret.len() >= 32 && secret.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_'));
    }

    #[test]
    fn switched_off_the_doors_words_are_what_they_were() {
        let (home, town, data) = (PathBuf::from("H"), PathBuf::from("T"), PathBuf::from("D"));
        let off = plain(&door_words(&home, &town, &data, None));
        assert_eq!(off, [Path::new("H").join("door").join("bin").join("door.js").to_string_lossy().into_owned(), "T".into(), "--data".into(), "D".into(), "--token-from-stdin".into()]);
        assert!(!off.iter().any(|w| w.contains("own-computer") || w == "--work" || w == "--claude"));
    }

    #[test]
    fn switched_on_the_door_gets_the_own_computer_words_after_the_old_ones() {
        let (home, town, data, work) = (PathBuf::from("H"), PathBuf::from("T"), PathBuf::from("D"), PathBuf::from("W"));
        let real = Real { claude: "C:\\stand-in.js".into() };
        let off = plain(&door_words(&home, &town, &data, None));
        let on = plain(&door_words(&home, &town, &data, Some((&real, &work))));
        assert_eq!(on[..off.len()], off[..]);
        assert_eq!(on[off.len()..], ["--own-computer", "--work", "W", "--claude", "C:\\stand-in.js"]);
        assert!(!on.iter().any(|w| w.contains("fake-key")));
    }

    #[test]
    fn the_gatekeeper_is_handed_two_lines_and_nothing_else() {
        let key = Key::from_text(FAKE).unwrap();
        let secret = "ab".repeat(32);
        let bytes = handing(&key, &secret);
        assert_eq!(String::from_utf8(bytes).unwrap(), format!("key {FAKE}\nsecret {secret}\n"));
        // every line is one word and one value, so the gatekeeper's own reading takes it
        let text = String::from_utf8(handing(&key, &secret)).unwrap();
        assert_eq!(text.lines().count(), 2);
        assert!(text.lines().all(|l| l.split(' ').count() == 2));
    }

    #[test]
    fn the_door_is_handed_the_address_and_the_secret_on_one_line() {
        assert_eq!(gatekeeper_line(4711, "abc"), "gatekeeper http://127.0.0.1:4711 abc\n");
        let line = gatekeeper_line(65535, &"f".repeat(64));
        assert_eq!(line.capacity(), line.len(), "the line grew while it was built");
        assert_eq!(gatekeeper_line(1, &"f".repeat(64)).capacity(), "gatekeeper http://127.0.0.1:1 ".len() + 64 + 1);
        assert!(line.starts_with("gatekeeper http://127.0.0.1:65535 ") && line.ends_with('\n') && line.matches('\n').count() == 1);
    }

    #[test]
    fn the_gatekeepers_port_is_read_from_its_first_line_and_nothing_else_passes() {
        assert_eq!(parse_gate_port("HALLWARD_GATEKEEPER_PORT=4711"), Some(4711));
        assert_eq!(parse_gate_port("HALLWARD_GATEKEEPER_PORT=4711\r"), Some(4711));
        for wrong in ["", "HALLWARD_GATEKEEPER_PORT=", "HALLWARD_GATEKEEPER_PORT=0", "HALLWARD_GATEKEEPER_PORT=65536x", "HALLWARD_GATEKEEPER_PORT=123456", "HALLWARD_GATEKEEPER_PORT=-1", "HALLWARD_DOOR_PORT=4711", "The gatekeeper did not start: nothing.", " 4711"] {
            assert_eq!(parse_gate_port(wrong), None, "{wrong:?}");
        }
        assert_eq!(parse_gate_port("HALLWARD_GATEKEEPER_PORT=70000"), None);
    }

    #[test]
    fn the_door_words_for_the_gatekeeper_are_the_ones_the_door_says() {
        // door/bin/door.js: GATE_LINE + taken|refused
        assert_eq!(GATE_TAKEN, "HALLWARD_GATEKEEPER=taken");
        assert_eq!(GATE_REFUSED, "HALLWARD_GATEKEEPER=refused");
        assert_ne!(GATE_TAKEN, crate::team::KEY_TAKEN);
    }

    /// A gatekeeper that was never a process, for the tests of what the core records about one.
    fn a_gate(ended: &Arc<AtomicBool>) -> Gate {
        Gate { input: None, open: true, port: 4711, ended: ended.clone(), secret: "s".repeat(64) }
    }

    #[test]
    fn a_gatekeeper_that_has_ended_by_itself_is_no_longer_up() {
        let ended = Arc::new(AtomicBool::new(false));
        let gate = a_gate(&ended);
        assert!(gate.is_up());
        ended.store(true, Ordering::SeqCst); // what the thread that waits for the process does
        assert!(!gate.is_up(), "a gatekeeper that ended still reads as up");
        let slot = Slot::default();
        assert!(slot.store(gate));
        assert!(!slot.holds());
        // told to end is no longer up either, and telling it again does no harm
        let alive = Arc::new(AtomicBool::new(false));
        let mut other = a_gate(&alive);
        other.end();
        other.end();
        assert!(!other.is_up());
    }

    #[test]
    fn a_key_removed_before_the_gatekeeper_is_kept_ends_it_and_none_is_kept() {
        let alive = Arc::new(AtomicBool::new(false));
        let slot = Slot::default();
        slot.remove(); // the owner removed the key while the team was still starting
        assert!(!slot.store(a_gate(&alive)), "a gatekeeper was kept after the key was removed");
        assert!(!slot.holds());
        assert!(slot.for_the_test().is_none());
    }

    #[test]
    fn a_key_removed_after_the_gatekeeper_is_kept_ends_it() {
        let alive = Arc::new(AtomicBool::new(false));
        let slot = Slot::default();
        assert!(slot.store(a_gate(&alive)));
        assert!(slot.holds());
        assert_eq!(slot.for_the_test().map(|(port, _)| port), Some(4711));
        slot.remove();
        assert!(!slot.holds());
        slot.remove();
    }

    #[test]
    fn the_secret_is_wiped_when_it_is_let_go() {
        let before = crate::safe::WIPES.load(Ordering::SeqCst);
        let secret = Secret::new("ab".repeat(32));
        assert_eq!(secret.as_str().len(), 64);
        drop(secret);
        assert!(crate::safe::WIPES.load(Ordering::SeqCst) > before, "the secret was let go without a wipe");
    }

    // No build has a switch: no environment variable, no path. This runs in a test build and under
    // `cargo test --release`. The variable the first version read is set here to the real program's
    // usual place, to hold that nothing reads it any more.
    #[test]
    fn the_switch_is_nothing_in_every_build_whatever_the_surroundings_say() {
        std::env::set_var("HALLWARD_STAND_IN_CLAUDE", "C:\\Users\\someone\\AppData\\Roaming\\npm\\claude.cmd");
        let got = switch();
        std::env::remove_var("HALLWARD_STAND_IN_CLAUDE");
        assert_eq!(got, None);
    }

    #[test]
    fn nothing_on_the_pages_list_turns_real_runs_on() {
        // No operation of the closed list switches real runs on, or names the gatekeeper, the secret or a switch.
        // The one stated exception is `runs_are_on`: it is about real runs but only reads whether they are on, so
        // it is allowed by name and its shape is held to `(State<Arc<Team>>) -> bool` (it takes nothing from the
        // page and answers a plain true or false).
        let main = include_str!("main.rs");
        assert!(main.contains("fn runs_are_on(team: State<'_, Arc<Team>>) -> bool {\r\n    team.real_runs_on()\r\n}") || main.contains("fn runs_are_on(team: State<'_, Arc<Team>>) -> bool {\n    team.real_runs_on()\n}"), "runs_are_on is not a read-only plain bool");
        let from = main.find("tauri::generate_handler![").unwrap();
        let list = &main[from..from + main[from..].find(']').unwrap()];
        let list = list.replace("runs_are_on", "");
        for word in ["real", "gate", "secret", "switch", "claude"] {
            assert!(!list.contains(word), "the page's list names {word}");
        }
        let build = include_str!("../build.rs");
        let config = include_str!("../tauri.conf.json");
        for word in ["gatekeeper", "secret", "STAND_IN"] {
            assert!(!build.contains(word) && !config.contains(word), "the page's grants name {word}");
        }
    }
}
