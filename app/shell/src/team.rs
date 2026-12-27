// The core starts the team and ends it (ADR-0039, decisions 2 and 3).
//
// When the app opens, the core starts the door for the company (`node door/bin/door.js --company ...
// --token-from-stdin`, ADR-0054) with the Node the installed app carries, or else the one on the computer; the
// engine runs inside the door and does its work on the person's own Claude plan. No town is made or opened.
// The ways that open a town (stand-ins, the plan way, the key way below) are reached by the app's own tests
// alone, which hold what the company still rests on: the token, the group, the signed yes. A gatekeeper that holds the
// person's key is started only when real runs are switched on, and no build the owner can run has
// a way to switch them on (gate.rs, ADR-0042); only the app's own tests do.
//
// - The door is put into the group that Windows ends with the core (kept.rs) before it is
//   handed anything. This holds when `node` on the path is Node itself. If it is a small
//   launcher that starts Node, that Node may begin before the launcher is in the group; it
//   then ends by the second reason below, its input ending, and not by the group.
// - The token is made here, new at each launch, 32 random bytes from Windows itself, and
//   handed to the door as the first line of its standard input. It is in no file, no
//   setting, no command line and no log, and it never reaches a page.
// - The door says which port it took as its first line; the core speaks only to that port
//   on 127.0.0.1 (speak.rs).
// - The core keeps the door's standard input open for as long as it lives. The door closes
//   by itself when that input ends, so it has a second reason to end beside the group.
//
// What the page may ask goes through `company_read`, `company_send`, `gate_decide`, `open_result` and
// `open_line` of this file's `Team`. An answer at a gate is signed as the owner's yes below is.
//
// The owner's yes (ADR-0039, decision 4). The page hands a question's number and nothing
// else, and nothing more is asked of the person (his ruling of 2026-12-08). The core asks
// the door for a slip for that question, reads it, signs it with the app's own key (key.rs)
// and sends it back. The page never sees a slip or a signature, and no operation hands
// either out. The public half of the app's key goes to the door on the same private
// channel as the token, the door's standard input, and the door says on its output whether
// it took it.

use std::sync::atomic::{AtomicBool, Ordering};
use crate::company;
use crate::gate;
use crate::key::{self, Public, Signer};
use crate::kept::{no_window, Kept};
use crate::keywin;
use crate::place;
use crate::plan;
use crate::safe::Safe;
use crate::speak::{parse_port_line, read_slip, slip_in, Door, Ended, BODY_MAX_BYTES};
use std::collections::VecDeque;
use std::ffi::OsString;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{ChildStdin, Command, Stdio};
use std::sync::{mpsc, Arc, Condvar, Mutex};
use std::thread;
use std::time::Duration;

/// How the core tells the page of the line: the kind ("open", "changed", "down", "refused"),
/// a status when the door refused, and words for the person.
pub type Tell = Arc<dyn Fn(&str, u16, &str) + Send + Sync>;

const NODE: &str = "node";
const STARTING_TOO_LONG: &str = "The team is still starting. Try again in a moment.";
const DOOR_ENDED: &str = "The team stopped. Close HallWard and open it again.";
const NODE_TOO_OLD: &str = "The team needs Node 24 or newer, and this computer has an older one.";
const NODE_AT_LEAST: u32 = 24;

/// What the door says on its output for each owner's key it is handed (door/bin/door.js).
pub(crate) const KEY_TAKEN: &str = "HALLWARD_OWNER_KEY=taken";
const KEY_REFUSED: &str = "HALLWARD_OWNER_KEY=refused";
const ONE_YES_AT_A_TIME: &str = "Your answer is already on its way. Wait for it.";
const SLIP_NOT_READ: &str = "The town's slip for this question could not be read. Nothing was signed.";
const GATE_SLIP_NOT_READ: &str = "The slip for this decision could not be read. Nothing was signed.";
const NOT_AN_OPERATION: &str = "The app does not have this operation.";
const NO_RESULT_ADDRESS: &str = "The result's address could not be read. Nothing was opened.";
const KEY_NOT_TAKEN: &str = "The town did not take the key for your yes. Nothing was signed. Close HallWard and open it again.";
// A gatekeeper that fails takes the whole team down, stand-ins included (there is no fall-back to a
// team without real runs yet: ADR-0042, to be decided with piece 8). So the words say that, and do
// not promise that opening the app again will help.
const GATE_NOT_STARTED: &str = "The team did not start, because the gatekeeper for real runs did not. Opening HallWard again may not help if this repeats.";
// The plan way starts only when the Claude program says it is signed in to a Claude plan (plan.rs).
// A program that is not there, or did not answer in time, is told apart from one that answered
// that it is not signed in: the first may only be slow, the second needs the person.
const PLAN_NOT_INSTALLED: &str = "Claude is not installed on this computer. Install Claude, sign in to your Claude plan, then open HallWard again.";
const PLAN_NO_ANSWER: &str = "Claude on this computer did not answer. Open HallWard again in a moment.";
const PLAN_NOT_SIGNED_IN: &str = "The team did not start, because Claude on this computer is not signed in to a Claude plan. Sign in to Claude, then open HallWard again.";
const PLAN_NOT_TAKEN: &str = "The team did not start, because the town did not say it runs on your Claude plan. Opening HallWard again may not help if this repeats.";
const GATE_NOT_TAKEN: &str ="The team did not start, because the town did not take the gatekeeper for real runs. Opening HallWard again may not help if this repeats.";

/// What the door is started for.
#[derive(Clone, Copy, PartialEq)]
enum Opens {
    /// The company, which is what the app opens. The test seat is a debug build's alone (main.rs).
    Company { test_seat: bool },
    /// A sample town: the app's own tests only.
    #[cfg_attr(not(test), allow(dead_code))]
    Town,
}

enum State {
    Starting,
    Up(Arc<Door>),
    Down(String),
}

#[derive(PartialEq)]
enum Line {
    Down,
    Opening,
    Up,
}

/// What must live as long as the core does: the group, and the door's standard input.
struct Held {
    #[allow(dead_code)] // held for what happens when it is let go, never read
    kept: Option<Kept>,
    /// Kept open for the door's whole life. The owner's key is handed on it, after the token.
    input: ChildStdin,
    /// What the door said to each key it was handed: taken, or refused.
    took: mpsc::Receiver<bool>,
}

pub struct Team {
    opens: Opens,
    state: Mutex<State>,
    turned: Condvar,
    line: Mutex<Line>,
    held: Mutex<Option<Held>>,
    tell: Tell,
    signer: Arc<dyn Signer>,
    /// Held while a yes is on its way: one at a time, whatever the question.
    asking: Mutex<()>,
    /// The key this door has taken, so it is handed once in the door's life.
    handed: Mutex<Option<Public>>,
    /// Where the person's key is kept; read only when real runs are switched on.
    safe: Arc<dyn Safe>,
    /// Real runs the key way: nothing in any build the owner can run (gate.rs).
    real: Option<gate::Real>,
    /// Real runs on the person's own Claude plan, the main way: nothing in any build the owner can
    /// run (plan.rs). When it is on, the key way is not used.
    plan: Option<plan::Plan>,
    /// The door was started in the plan way and said so: the owner's sentences ask for real runs.
    on_plan: AtomicBool,
    /// The gatekeeper that holds the person's key, kept from the moment it starts, so a key
    /// removed while the team is still starting ends it (gate.rs).
    slot: gate::Slot,
}

/// 32 random bytes from the system's own source, as 64 hex characters.
pub fn new_token() -> io::Result<String> {
    random_hex()
}

/// The launch secret for the gatekeeper and the door: 64 hex characters, written once into a text
/// that was given its whole room first (so it never grows and leaves a smaller copy behind), with
/// the random bytes wiped as soon as they are written out. The text is wiped when the secret is let go.
pub fn launch_secret() -> io::Result<gate::Secret> {
    random_hex().map(gate::Secret::new)
}

/// 64 hex characters from 32 random bytes. The room is reserved once, the bytes are wiped on every path.
fn random_hex() -> io::Result<String> {
    use std::fmt::Write as _;
    let mut bytes = [0u8; 32];
    let filled = fill_random(&mut bytes);
    let mut text = String::with_capacity(64);
    if filled.is_ok() {
        for b in &bytes {
            let _ = write!(text, "{b:02x}");
        }
    }
    crate::safe::wipe(&mut bytes);
    filled.map(|()| text)
}

#[cfg(windows)]
fn fill_random(bytes: &mut [u8]) -> io::Result<()> {
    use windows_sys::Win32::Security::Cryptography::{BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG};
    let status = unsafe { BCryptGenRandom(std::ptr::null_mut(), bytes.as_mut_ptr(), bytes.len() as u32, BCRYPT_USE_SYSTEM_PREFERRED_RNG) };
    if status != 0 {
        return Err(io::Error::other("Windows gave no random bytes"));
    }
    Ok(())
}

#[cfg(not(windows))]
fn fill_random(bytes: &mut [u8]) -> io::Result<()> {
    std::fs::File::open("/dev/urandom")?.read_exact(bytes)
}

/// The last lines a program said, kept in memory only, for the one sentence that says why it failed.
#[derive(Clone, Default)]
pub(crate) struct Said(Arc<Mutex<VecDeque<String>>>);

impl Said {
    pub(crate) fn keep(&self, line: String) {
        let mut lines = self.0.lock().unwrap();
        if lines.len() == 20 {
            lines.pop_front();
        }
        lines.push_back(line.chars().take(300).collect());
    }
    pub(crate) fn last(&self) -> String {
        self.0.lock().unwrap().iter().rev().find(|l| !l.trim().is_empty()).cloned().unwrap_or_default()
    }
    pub(crate) fn follow(&self, from: impl Read + Send + 'static) -> thread::JoinHandle<()> {
        let said = self.clone();
        thread::spawn(move || {
            for line in BufReader::new(from).lines().map_while(Result::ok) {
                said.keep(line);
            }
        })
    }
}

/// The Node the installed app carries, `node\node.exe` beside the team's files. Without one (the app
/// run from where it was built), the Node already on the computer.
fn node_program(home: &Path) -> OsString {
    let carried = home.join("node").join("node.exe");
    if carried.is_file() { carried.into_os_string() } else { OsString::from(NODE) }
}

/// A command for Node, with nothing of the person's settings that could change what Node loads.
pub(crate) fn node(home: &Path) -> Command {
    let mut command = Command::new(node_program(home));
    command.current_dir(home).env_remove("NODE_OPTIONS").env_remove("HALLWARD_DATA");
    no_window(&mut command);
    command
}

pub(crate) fn not_started(error: &io::Error) -> String {
    if error.kind() == io::ErrorKind::NotFound {
        "Node was not found on this computer. The team needs Node 24 or newer.".to_string()
    } else {
        format!("Node could not be started ({error}).")
    }
}

/// The first number of what `node --version` prints ("v24.1.0" gives 24).
fn node_major(said: &str) -> Option<u32> {
    let version = said.trim().strip_prefix('v')?;
    let first = version.split('.').next()?;
    if first.is_empty() || first.len() > 4 || !first.bytes().all(|c| c.is_ascii_digit()) {
        return None;
    }
    first.parse().ok()
}

/// Asks Node which it is, inside the group, before anything is made on the disk for it.
fn node_is_new_enough(kept: &Kept, home: &Path) -> Result<(), String> {
    let mut command = node(home);
    command.arg("--version").stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null());
    let child = command.spawn().map_err(|e| not_started(&e))?;
    kept.take(&child).map_err(|_| "Windows did not take Node into the group that ends with the app.".to_string())?;
    let done = child.wait_with_output().map_err(|e| format!("Node gave no answer ({e})."))?;
    match node_major(&String::from_utf8_lossy(&done.stdout)) {
        Some(major) if major >= NODE_AT_LEAST => Ok(()),
        Some(_) => Err(NODE_TOO_OLD.to_string()),
        None => Err("Node did not say which version it is. The team needs Node 24 or newer.".to_string()),
    }
}

/// One of the engine's own commands, run to its end inside the group.
fn engine(kept: &Kept, home: &Path, words: Vec<OsString>) -> Result<(), String> {
    let mut command = node(home);
    command.arg(home.join("engine").join("bin").join("hallward.js")).args(&words);
    command.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let child = command.spawn().map_err(|e| not_started(&e))?;
    kept.take(&child).map_err(|_| "Windows did not take the engine into the group that ends with the app.".to_string())?;
    let done = child.wait_with_output().map_err(|e| format!("The engine gave no answer ({e})."))?;
    if done.status.success() {
        return Ok(());
    }
    let said = String::from_utf8_lossy(if done.stdout.is_empty() { &done.stderr } else { &done.stdout }).into_owned();
    let last = said.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("it said nothing");
    Err(format!("The sample town could not be made ready: {}", last.chars().take(300).collect::<String>()))
}

impl Team {
    /// Starts the team on a thread of its own and returns at once: the window does not wait for it.
    /// `program` is the app's own file; `base` is the app's data folder on this computer.
    /// `safe` is where the person's key is kept; it is read only when real runs are switched on,
    /// which they never are in any build the owner can run (gate.rs).
    pub fn start(tell: Tell, program: PathBuf, base: PathBuf, safe: Arc<dyn Safe>, test_seat: bool) -> Arc<Team> {
        Team::launch(Opens::Company { test_seat }, tell, program, base, Arc::new(key::Own::new()), safe, gate::switch(), plan::switch())
    }

    /// A team on a sample town, with what signs the owner's yes and the switches for real runs named: the
    /// app's own tests only. The plan way wins: with it on, the key way is not used.
    #[cfg(test)]
    fn start_with(tell: Tell, program: PathBuf, base: PathBuf, signer: Arc<dyn Signer>, safe: Arc<dyn Safe>, real: Option<gate::Real>, plan: Option<plan::Plan>) -> Arc<Team> {
        Team::launch(Opens::Town, tell, program, base, signer, safe, real, plan)
    }

    #[allow(clippy::too_many_arguments)]
    fn launch(opens: Opens, tell: Tell, program: PathBuf, base: PathBuf, signer: Arc<dyn Signer>, safe: Arc<dyn Safe>, real: Option<gate::Real>, plan: Option<plan::Plan>) -> Arc<Team> {
        let (plan, real) = plan::choose(plan, real);
        let team = Arc::new(Team {
            opens,
            state: Mutex::new(State::Starting),
            turned: Condvar::new(),
            line: Mutex::new(Line::Down),
            held: Mutex::new(None),
            tell,
            signer,
            asking: Mutex::new(()),
            handed: Mutex::new(None),
            safe,
            real,
            plan,
            on_plan: AtomicBool::new(false),
            slot: gate::Slot::default(),
        });
        let starting = team.clone();
        thread::spawn(move || {
            let brought = match starting.bring_up(&program, &base) {
                Ok(door) => State::Up(door),
                Err(why) => {
                    // Whatever was started ends with the group; the slot is told the team is gone.
                    starting.slot.remove();
                    State::Down(why)
                }
            };
            // Only while it is still starting: a door that ended in the meantime stays down.
            let mut state = starting.state.lock().unwrap();
            if matches!(*state, State::Starting) {
                *state = brought;
            }
            drop(state);
            starting.turned.notify_all();
        });
        team
    }

    fn bring_up(self: &Arc<Self>, program: &Path, base: &Path) -> Result<Arc<Door>, String> {
        // The plan way runs only on a sign-in to a Claude plan: without one a run would use
        // something else (or nothing), so the team does not start and the reason is said plainly.
        // It waits longer than the page's own status does (plan::START_LIMIT); this is on the team's own thread.
        // A plan that allows stand-ins (the app's own) starts them instead of saying why not.
        // The company opens without a sign-in too: what was already made can be read, and the page says
        // itself that Claude is not signed in (`plan_status`). So nothing is asked of Claude here.
        let mut plan = self.plan.as_ref();
        if let (Some(on), Opens::Town) = (plan, self.opens) {
            let why = match (on.status)(on, &place::real_work_place(base), plan::START_LIMIT) {
                None => Some(PLAN_NOT_INSTALLED),
                Some((false, _, _)) => Some(PLAN_NO_ANSWER),
                Some((true, false, _)) => Some(PLAN_NOT_SIGNED_IN),
                Some((true, true, _)) => None,
            };
            match why {
                Some(_) if on.or_stand_ins => plan = None,
                Some(why) => return Err(why.to_string()),
                None => {}
            }
        }
        if !cfg!(windows) {
            return Err("The team is started by the app on Windows only.".to_string());
        }
        let home = place::home_above(program).ok_or("The team's files were not found beside the app.")?;
        // Everything below that fails drops `kept`, and Windows then ends whatever was started.
        let kept = Kept::new().map_err(|_| "Windows could not make the group that ends the team with the app.".to_string())?;
        node_is_new_enough(&kept, &home)?;
        let town = match self.opens {
            Opens::Town => Some(place::the_town(&home, base, &|words| engine(&kept, &home, words))?),
            Opens::Company { .. } => None,
        };
        let token = new_token().map_err(|_| "The computer gave no random bytes for the team's token.".to_string())?;

        // Real runs (gate.rs): nothing here when they are switched off, and then the safe is not read.
        // When they are on and a key is kept, the gatekeeper is started first, inside the group, and
        // handed the key and a launch secret that is new at each launch. The key is wiped when written.
        // The gatekeeper is kept in `self.slot` at once, before the door starts, so a key removed
        // in the meantime ends it (and if it was removed already, none is kept and the team goes on
        // without real runs).
        let mut real = None;
        if let (Some(on), Opens::Town) = (&self.real, self.opens) {
            if let Some(key) = keywin::key_for_the_gatekeeper(&*self.safe)? {
                let work = place::real_work_folder(base).map_err(|e| format!("The folder for real runs could not be made ({e})."))?;
                let secret = launch_secret().map_err(|_| "The computer gave no random bytes for the launch secret.".to_string())?;
                let started = gate::start(&kept, &home, &key, secret.as_str()).map_err(|why| format!("{GATE_NOT_STARTED} {why}"));
                drop(key);
                let started = started?;
                let port = started.port;
                if self.slot.store(started) {
                    real = Some((on.clone(), work, port, secret));
                }
            }
        }

        // The plan way (plan.rs): no gatekeeper and no key; the door is told to run on the person's
        // own Claude plan, through the Claude program he signed in to himself. The safe is not read.
        let plan_work = match plan {
            Some(_) if town.is_some() => Some(place::real_work_folder(base).map_err(|e| format!("The folder for real runs could not be made ({e})."))?),
            _ => None,
        };

        let mut command = node(&home);
        match (&town, plan, &plan_work) {
            (None, _, _) => {
                // Its work is real, so no key, sign-in or switch to another provider may reach it, signed in or not.
                plan::strip(&mut command);
                let folder = place::company_folder(base).map_err(|e| format!("The company's folder could not be made ({e})."))?;
                let claude = plan.map_or("claude", |on| on.claude.as_str());
                let test_seat = self.opens == Opens::Company { test_seat: true };
                command.args(plan::company_words(&home, &folder, &place::old_towns(base), claude, test_seat))
            }
            (Some(town), Some(on), Some(work)) => {
                // No key, sign-in or switch to another provider reaches the door, whatever its case.
                plan::strip(&mut command);
                command.args(plan::door_words(&home, &town.town, &town.data, on, work))
            }
            (Some(town), _, _) => command.args(gate::door_words(&home, &town.town, &town.data, real.as_ref().map(|(on, work, _, _)| (on, work.as_path())))),
        };
        command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
        let mut child = command.spawn().map_err(|e| not_started(&e))?;
        // Into the group first. The door does nothing until it is handed the token, so nothing
        // it could start exists yet.
        kept.take(&child).map_err(|_| "Windows did not take the team into the group that ends with the app.".to_string())?;
        if !kept.holds(&child) {
            return Err("Windows did not take the team into the group that ends with the app.".to_string());
        }
        let mut input = child.stdin.take().ok_or("The team could not be handed its token.")?;
        input.write_all(format!("{token}\n").as_bytes()).and_then(|()| input.flush()).map_err(|_| "The team could not be handed its token.".to_string())?;

        let said = Said::default();
        let (first_line, first) = mpsc::channel::<String>();
        let out = child.stdout.take().ok_or("The team could not be heard.")?;
        let err = child.stderr.take().ok_or("The team could not be heard.")?;
        let heard = said.follow(err);
        let rest = said.clone();
        let (takes, took) = mpsc::channel::<bool>();
        let (gate_takes, gate_took) = mpsc::channel::<bool>();
        let (way_says, way_said) = mpsc::channel::<()>();
        thread::spawn(move || {
            let mut lines = BufReader::new(out).lines().map_while(Result::ok);
            if let Some(line) = lines.next() {
                let _ = first_line.send(line);
            }
            drop(first_line);
            for line in lines {
                match line.as_str() {
                    KEY_TAKEN => drop(takes.send(true)),
                    KEY_REFUSED => drop(takes.send(false)),
                    gate::GATE_TAKEN => drop(gate_takes.send(true)),
                    gate::GATE_REFUSED => drop(gate_takes.send(false)),
                    plan::WAY_PLAN => drop(way_says.send(())),
                    _ => rest.keep(line),
                }
            }
        });
        let port = match first.recv_timeout(Duration::from_secs(30)) {
            Ok(line) => match parse_port_line(&line) {
                Some(port) => port,
                None => return Err(format!("The team did not start: {}", line.chars().take(300).collect::<String>())),
            },
            Err(_) => {
                // What it said last may still be on its way: wait for it a moment, no longer.
                for _ in 0..20 {
                    if heard.is_finished() {
                        break;
                    }
                    thread::sleep(Duration::from_millis(50));
                }
                let last = said.last();
                return Err(if last.is_empty() { "The team did not start: it said nothing.".to_string() } else { format!("The team did not start: {last}") });
            }
        };

        // In the plan way the team is up only once the door says it runs that way.
        if (plan.is_some() || town.is_none()) && way_said.recv_timeout(Duration::from_secs(10)).is_err() {
            return Err(PLAN_NOT_TAKEN.to_string());
        }
        self.on_plan.store(plan.is_some(), Ordering::SeqCst);

        // Tell the door where the gatekeeper is, on the same private channel as the token. The team
        // is up only when the door says it took it; otherwise everything ends with `kept`.
        // The line and the secret are wiped as soon as the line is written, on every path.
        if let Some((_, _, port, secret)) = real {
            let mut line = gate::gatekeeper_line(port, secret.as_str());
            let wrote = input.write_all(line.as_bytes()).and_then(|()| input.flush());
            crate::safe::wipe_text(&mut line);
            drop(secret);
            wrote.map_err(|_| GATE_NOT_TAKEN.to_string())?;
            match gate_took.recv_timeout(Duration::from_secs(10)) {
                Ok(true) => {}
                _ => return Err(GATE_NOT_TAKEN.to_string()),
            }
        }

        // When the door ends for any reason, the page hears it.
        let watching = self.clone();
        thread::spawn(move || {
            let _ = child.wait();
            watching.door_ended();
        });
        *self.held.lock().unwrap() = Some(Held { kept: Some(kept), input, took });
        Ok(Arc::new(Door::new(port, token)))
    }

    /// The door has ended, for any reason: the page hears it, and the gatekeeper that held the key
    /// is told to end too, so the core never says one holds it for a team that is gone.
    fn door_ended(&self) {
        *self.state.lock().unwrap() = State::Down(DOOR_ENDED.to_string());
        self.slot.remove();
        self.turned.notify_all();
        (self.tell)("down", 0, DOOR_ENDED);
    }

    /// The door, once it is up. Waits while the team is still starting; says why when it is not up.
    fn door(&self) -> Result<Arc<Door>, String> {
        let state = self.state.lock().unwrap();
        let (state, _) = self.turned.wait_timeout_while(state, Duration::from_secs(60), |s| matches!(s, State::Starting)).unwrap();
        match &*state {
            State::Up(door) => Ok(door.clone()),
            State::Down(why) => Err(why.clone()),
            State::Starting => Err(STARTING_TOO_LONG.to_string()),
        }
    }

    /// Hands the public half of the owner's key to the door, on its standard input, and waits
    /// for the door to say it took it. Once in the door's life; the same key again is not sent.
    fn hand_the_key(&self, public: &Public) -> Result<(), String> {
        let mut handed = self.handed.lock().unwrap();
        if handed.as_ref() == Some(public) {
            return Ok(());
        }
        let mut held = self.held.lock().unwrap();
        let held = held.as_mut().ok_or(KEY_NOT_TAKEN)?;
        while held.took.try_recv().is_ok() {} // nothing said earlier counts for this key
        let line = format!("owner-key {} {}\n", key::base64url(&public.n), key::base64url(&public.e));
        held.input.write_all(line.as_bytes()).and_then(|()| held.input.flush()).map_err(|_| KEY_NOT_TAKEN.to_string())?;
        match held.took.recv_timeout(Duration::from_secs(10)) {
            Ok(true) => {
                *handed = Some(public.clone());
                Ok(())
            }
            _ => Err(KEY_NOT_TAKEN.to_string()),
        }
    }

    /// A read of the company: "home", "project:<id>" or "doc:<id>:<path>". Anything else is refused here.
    pub fn company_read(&self, what: &str) -> Result<(u16, String), String> {
        let address = company::read_address(what).ok_or(NOT_AN_OPERATION)?;
        self.door()?.company_get(&address)
    }

    /// One of the closed list of requests, with a body that is a JSON object (company.rs). One past its
    /// limit is refused here, before anything is sent.
    pub fn company_send(&self, what: &str, body: &str) -> Result<(u16, String), String> {
        let (address, most) = company::send_address(what).ok_or(NOT_AN_OPERATION)?;
        if body.len() > most {
            return Ok(company::too_big(most));
        }
        self.door()?.company_post(address, body)
    }

    /// The person's answer at a gate, signed as the owner's yes is: the slip, the app's own key, the
    /// door's word that it took the key, the signature, the answer. Only a slip that is exactly for this gate,
    /// this decision and these words is signed. Whatever fails before the last step, nothing was decided.
    pub fn gate_decide(&self, gate: u64, decision: &str, text: &str) -> Result<(u16, String), String> {
        let asked = company::gate_body(gate, decision, text, None).ok_or(NOT_AN_OPERATION)?;
        // Room is left for the slip and the signature, so what was asked for can also be sent.
        let most = BODY_MAX_BYTES - 4096;
        if asked.len() > most {
            return Ok(company::too_big(most));
        }
        let door = self.door()?;
        let Ok(_asking) = self.asking.try_lock() else { return Err(ONE_YES_AT_A_TIME.to_string()) };
        let (status, said) = door.company_post(company::GATE_SLIP, &asked)?;
        if status != 201 {
            return Ok((status, said)); // the door's own refusal, in its own words
        }
        let slip = slip_in(&said).ok_or(GATE_SLIP_NOT_READ)?;
        let bytes = key::from_base64url(slip).ok_or(GATE_SLIP_NOT_READ)?;
        if !std::str::from_utf8(&bytes).is_ok_and(|said| company::is_the_slip(said, gate, decision, text)) {
            return Err(GATE_SLIP_NOT_READ.to_string());
        }
        let digest = key::sha256(&bytes).ok_or(GATE_SLIP_NOT_READ)?;
        self.hand_the_key(&self.signer.public()?)?;
        let signature = key::base64url(&self.signer.sign(&digest)?);
        let answer = company::gate_body(gate, decision, text, Some((slip, &signature))).ok_or(GATE_SLIP_NOT_READ)?;
        door.company_post(company::GATE, &answer)
    }

    /// Opens what was built for a project with `open`, the person's own browser. The page is told only that
    /// it opened, never the address.
    pub fn open_result(&self, project: &str, open: impl Fn(&str) -> Result<(), String>) -> Result<(u16, String), String> {
        let body = company::project_body(project).ok_or(NOT_AN_OPERATION)?;
        let door = self.door()?;
        let (status, said) = door.company_post(company::PREVIEW, &body)?;
        if status != 200 {
            return Ok((status, said));
        }
        open(&company::result_address(&said, door.port()).ok_or(NO_RESULT_ADDRESS)?)?;
        Ok((200, "{\"opened\":true}".to_string()))
    }

    /// Operation 4 of 6: the owner's yes to one question. Nothing is asked of the person: a
    /// click on Yes in the app is the yes (his ruling of 2026-12-08). The order is fixed: the
    /// slip, the app's own key, the door's word that it took the key, the signature, the
    /// answer. Whatever fails before the last step, nothing was sent as an answer and nothing
    /// is recorded. The answer is the door's own status and words.
    pub fn guarded_yes(&self, question: u64) -> Result<(u16, String), String> {
        let door = self.door()?;
        let Ok(_asking) = self.asking.try_lock() else { return Err(ONE_YES_AT_A_TIME.to_string()) };
        let (status, said) = door.slip(question)?;
        if status != 201 {
            return Ok((status, said)); // the door's own refusal, in its own words
        }
        let slip = slip_in(&said).ok_or(SLIP_NOT_READ)?;
        let bytes = key::from_base64url(slip).ok_or(SLIP_NOT_READ)?;
        let text = std::str::from_utf8(&bytes).map_err(|_| SLIP_NOT_READ.to_string())?;
        // only a slip that is exactly a yes to this very question is ever signed
        read_slip(text, question).ok_or(SLIP_NOT_READ)?;
        let digest = key::sha256(&bytes).ok_or(SLIP_NOT_READ)?;
        self.hand_the_key(&self.signer.public()?)?;
        let signature = self.signer.sign(&digest)?;
        door.answer_yes(question, slip, &key::base64url(&signature))
    }

    /// Operation 5 of 6: the owner's no to one question. A no needs no slip.
    pub fn say_no(&self, question: u64) -> Result<(u16, String), String> {
        self.door()?.answer_no(question)
    }

    /// Operation 6 of 6: the town's daily limit, whole dollars from 1 to 20. Refused here, before any request, outside that;
    /// otherwise the door's own status and words. Nothing is asked of the person.
    pub fn set_day_budget(&self, dollars: u64) -> Result<(u16, String), String> {
        self.door()?.set_day_budget(dollars)
    }

    /// What one run may cost, dollars from 0.5 to 20 in steps of half a dollar. Refused here, before any request, outside that;
    /// otherwise the door's own status and words. Nothing is asked of the person.
    #[allow(dead_code)] // a town's: no page asks for it since ADR-0054
    pub fn set_run_budget(&self, dollars: f64) -> Result<(u16, String), String> {
        self.door()?.set_run_budget(dollars)
    }

    /// Where HallWard pauses new work on the owner's own Claude plan: percent of his Claude limits from 50 to 95 in steps of five.
    /// Refused here, before any request, outside that; otherwise the door's own status and words. Nothing is asked of the person.
    #[allow(dead_code)] // as above
    pub fn set_usage_guard(&self, pause: u64) -> Result<(u16, String), String> {
        self.door()?.set_usage_guard(pause)
    }

    /// Operation 1 of 6: one of the door's reads, by its name. A name not on the list is refused here.
    pub fn read(&self, what: &str) -> Result<(u16, String), String> {
        let door = self.door()?;
        door.read(what).unwrap_or_else(|| Err("The app does not have this operation.".to_string()))
    }

    /// Operation 2 of 6: the owner's sentence for the lead.
    pub fn say(&self, key: &str, text: &str) -> Result<(u16, String), String> {
        self.door()?.say(key, text, self.real_runs_on())
    }

    /// Operation 3 of 6: opens the line of changes, or says it is open. The page then hears
    /// "open" and each "changed" as events, and "down" or "refused" when the line ends.
    /// One line at a time: asking again while it is up only says "open" again.
    pub fn open_line(self: &Arc<Self>) {
        let door = match self.door() {
            Ok(door) => door,
            Err(why) => return (self.tell)("down", 0, &why),
        };
        {
            let mut line = self.line.lock().unwrap();
            match *line {
                Line::Up => return (self.tell)("open", 0, ""),
                Line::Opening => return,
                Line::Down => *line = Line::Opening,
            }
        }
        let team = self.clone();
        thread::spawn(move || {
            let ended = door.listen(|event| {
                if event == "open" {
                    *team.line.lock().unwrap() = Line::Up;
                }
                if event == "open" || event == "changed" {
                    (team.tell)(event, 0, "");
                }
            });
            *team.line.lock().unwrap() = Line::Down;
            match ended {
                Ended::Refused(status, words) => (team.tell)("refused", status, &words),
                Ended::Dropped => {
                    // If the team itself stopped, the page is told why, whichever word lands last.
                    let why = match &*team.state.lock().unwrap() {
                        State::Down(why) => why.clone(),
                        _ => String::new(),
                    };
                    (team.tell)("down", 0, &why)
                }
            }
        });
    }

    /// Whether a gatekeeper that holds the person's key is running now, for a team that is up. True
    /// only when real runs are switched on and a key was kept at the start; false once the team is
    /// down or the door has ended; never true in a build the owner can run. For the core itself: no
    /// page operation reports it.
    #[allow(dead_code)] // read by the piece that lets the owner ask for a real task
    pub fn gatekeeper_holds_key(&self) -> bool {
        let up = matches!(*self.state.lock().unwrap(), State::Up(_));
        up && self.slot.holds()
    }

    /// Whether real runs are on, the plan way: the team is up and the door said it runs on the person's
    /// own Claude plan (the team is up in the plan way only after it said so). False for a team that is
    /// starting or down, and on a computer where the team started with stand-ins.
    /// The page reads it to say "Your team is on" only when that is true.
    pub fn real_runs_on(&self) -> bool {
        self.on_plan.load(Ordering::SeqCst) && matches!(*self.state.lock().unwrap(), State::Up(_))
    }

    /// The person removed the key: the gatekeeper that holds it is told to end, the way it was built
    /// to be told (its input ends), also when the team is still starting (then none is kept at all).
    /// The door keeps the name it was given until the app is opened again. A new real job asked for
    /// after that is refused at the door, which asks the gatekeeper whether it holds a key (nothing
    /// is charged); only a run already going when the gatekeeper ends is charged the whole dollar by
    /// the engine's rule for a run that did not finish (ADR-0040). A key saved while real runs are
    /// on is taken up at the next start.
    pub fn key_removed(&self) {
        self.slot.remove();
    }

    /// Lets go of the group alone, as Windows does with the core's handle when the core ends.
    /// The door's input stays open, so what ends the door then is the group and nothing else.
    #[cfg(test)]
    fn let_go_of_the_group(&self) {
        if let Some(held) = self.held.lock().unwrap().as_mut() {
            held.kept = None;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;

    #[test]
    fn a_token_is_64_hex_characters_and_new_each_time() {
        let a = new_token().unwrap();
        let b = new_token().unwrap();
        for token in [&a, &b] {
            assert_eq!(token.len(), 64);
            assert!(token.bytes().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c)), "{token}");
            assert_ne!(token, &"0".repeat(64));
        }
        assert_ne!(a, b);
        let many: std::collections::HashSet<String> = (0..200).map(|_| new_token().unwrap()).collect();
        assert_eq!(many.len(), 200);
    }

    #[test]
    fn the_launch_secret_is_64_hex_characters_built_in_room_reserved_once_and_the_bytes_are_wiped() {
        let before = crate::safe::WIPES.load(std::sync::atomic::Ordering::SeqCst);
        let secret = launch_secret().unwrap();
        // the bytes were wiped at once (and the secret's text is wiped when let go)
        assert!(crate::safe::WIPES.load(std::sync::atomic::Ordering::SeqCst) > before, "the random bytes were not wiped");
        assert_eq!(secret.as_str().len(), 64);
        assert!(secret.as_str().bytes().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c)));
        // 64 reserved at the start and 64 at the end: it never had to grow, so no smaller copy was left behind
        assert_eq!(secret.capacity(), 64);
        assert_ne!(secret.as_str(), launch_secret().unwrap().as_str());
        let token = new_token().unwrap();
        assert_eq!(token.len(), 64);
        assert_eq!(token.capacity(), 64);
    }

    /// A team that was never started, with the gatekeeper stand-in kept, for what the core says about the key.
    fn a_team_with_a_gate(state: State) -> Arc<Team> {
        let tell: Tell = Arc::new(|_, _, _| {});
        let team = Team {
            opens: Opens::Town,
            state: Mutex::new(state),
            turned: Condvar::new(),
            line: Mutex::new(Line::Down),
            held: Mutex::new(None),
            tell,
            signer: Arc::new(key::Own::new()),
            asking: Mutex::new(()),
            handed: Mutex::new(None),
            safe: Arc::new(Tripwire::default()),
            real: None,
            plan: None,
            on_plan: AtomicBool::new(false),
            slot: gate::Slot::default(),
        };
        assert!(team.slot.store(gate::Gate::stand_in()));
        Arc::new(team)
    }

    /// A team that was never started, in the state named and with the plan way on or off.
    fn a_team_in(state: State, plan: Option<plan::Plan>) -> Arc<Team> {
        let tell: Tell = Arc::new(|_, _, _| {});
        Arc::new(Team {
            opens: Opens::Town,
            state: Mutex::new(state),
            turned: Condvar::new(),
            line: Mutex::new(Line::Down),
            held: Mutex::new(None),
            tell,
            signer: Arc::new(key::Own::new()),
            asking: Mutex::new(()),
            handed: Mutex::new(None),
            safe: Arc::new(Tripwire::default()),
            real: None,
            on_plan: AtomicBool::new(plan.is_some()),
            plan,
            slot: gate::Slot::default(),
        })
    }

    #[test]
    fn real_runs_are_on_only_for_a_team_that_is_up_on_the_plan_way() {
        let up = || State::Up(Arc::new(Door::new(4711, "t".repeat(64))));
        let plan = || Some(plan::Plan::new("claude"));
        assert!(a_team_in(up(), plan()).real_runs_on(), "a team up on the plan way said it was off");
        // Up, but nothing switched the plan way on (every build the owner can run): never on.
        assert!(!a_team_in(up(), None).real_runs_on());
        // The plan way is switched on but the team is not up (yet, or any more): not on.
        assert!(!a_team_in(State::Starting, plan()).real_runs_on());
        assert!(!a_team_in(State::Down("no".to_string()), plan()).real_runs_on());
        // The key way's gatekeeper is not the plan way: it does not say "on" here.
        assert!(!a_team_with_a_gate(up()).real_runs_on());
    }

    #[test]
    fn a_team_that_is_not_up_does_not_hold_the_key_even_with_a_gatekeeper_kept() {
        let starting = a_team_with_a_gate(State::Starting);
        assert!(starting.slot.holds());
        assert!(!starting.gatekeeper_holds_key());
        let down = a_team_with_a_gate(State::Down("no".to_string()));
        assert!(down.slot.holds());
        assert!(!down.gatekeeper_holds_key());
    }

    #[test]
    fn a_door_that_ends_ends_the_gatekeeper_and_the_core_stops_saying_it_holds_the_key() {
        let heard = Arc::new(Mutex::new(Vec::<String>::new()));
        let into = heard.clone();
        let team = a_team_with_a_gate(State::Starting);
        let mut team = Arc::try_unwrap(team).ok().unwrap();
        team.tell = Arc::new(move |kind, _, words| into.lock().unwrap().push(format!("{kind}: {words}")));
        let team = Arc::new(team);
        *team.state.lock().unwrap() = State::Up(Arc::new(Door::new(4711, "t".repeat(64))));
        assert!(team.gatekeeper_holds_key());
        team.door_ended();
        assert!(!team.slot.holds(), "the gatekeeper was left holding the key after the door ended");
        assert!(!team.gatekeeper_holds_key());
        assert!(matches!(*team.state.lock().unwrap(), State::Down(_)));
        assert_eq!(heard.lock().unwrap().as_slice(), [format!("down: {DOOR_ENDED}")]);
    }

    #[test]
    fn the_version_node_says_is_read_by_its_first_number() {
        assert_eq!(node_major("v24.1.0\n"), Some(24));
        assert_eq!(node_major("v22.11.0\r\n"), Some(22));
        assert_eq!(node_major("v100.0.0"), Some(100));
        for wrong in ["", "24.1.0", "v", "v.1", "vx.1.0", "v-1.0", "v24000.0", "Node.js v24.1.0", "v 24"] {
            assert_eq!(node_major(wrong), None, "{wrong:?}");
        }
        assert!(NODE_AT_LEAST == 24);
    }

    #[test]
    fn the_node_beside_the_teams_files_is_used_and_without_one_the_computers() {
        let home = std::env::temp_dir().join(format!("hallward-shell-node-{}", std::process::id()));
        std::fs::create_dir_all(home.join("node")).unwrap();
        assert_eq!(node_program(&home), OsString::from("node"));
        std::fs::write(home.join("node").join("node.exe"), b"").unwrap();
        assert_eq!(node_program(&home), home.join("node").join("node.exe").into_os_string());
        std::fs::remove_dir_all(&home).unwrap();
    }

    #[test]
    fn a_team_whose_files_are_not_there_says_so_and_starts_nothing() {
        let heard = Arc::new(Mutex::new(Vec::<String>::new()));
        let into = heard.clone();
        let tell: Tell = Arc::new(move |kind, _, words| into.lock().unwrap().push(format!("{kind}: {words}")));
        let nowhere = std::env::temp_dir().join("hallward-shell-test-no-team-here").join("hallward.exe");
        let team = Team::start_with(tell, nowhere, std::env::temp_dir().join("hallward-shell-test-no-team-here"), Arc::new(key::Own::new()), Arc::new(Tripwire::default()), None, None);
        let said = team.read("town").unwrap_err();
        assert!(said.contains("not found") || said.contains("Windows only"), "{said}");
        assert!(team.say("k", "hello").is_err());
        team.open_line();
        assert_eq!(heard.lock().unwrap().len(), 1);
        assert!(heard.lock().unwrap()[0].starts_with("down: "));
        assert!(team.held.lock().unwrap().is_none());
        assert!(!team.gatekeeper_holds_key());
        team.key_removed(); // with nothing held, it does nothing
    }

    /// A team that is up on the company, with a stand-in for the door that gives these answers in turn and keeps
    /// what it was sent.
    #[cfg(windows)]
    fn a_company_team(answers: Vec<String>) -> (Arc<Team>, u16, mpsc::Receiver<String>) {
        let listener = std::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let (says, sent) = mpsc::channel();
        thread::spawn(move || {
            for answer in answers {
                let (mut link, _) = listener.accept().unwrap();
                let (mut got, mut part) = (Vec::new(), [0u8; 4096]);
                loop {
                    let n = link.read(&mut part).unwrap();
                    got.extend_from_slice(&part[..n]);
                    let text = String::from_utf8_lossy(&got).into_owned();
                    let whole = text.find("\r\n\r\n").is_some_and(|at| got.len() >= at + 4 + text.lines().find_map(|l| l.strip_prefix("Content-Length: ")).map_or(0, |v| v.parse::<usize>().unwrap()));
                    if whole || n == 0 {
                        break;
                    }
                }
                let _ = says.send(String::from_utf8_lossy(&got).into_owned());
                link.write_all(answer.as_bytes()).unwrap();
            }
        });
        let mut team = Arc::try_unwrap(a_team_in(State::Up(Arc::new(Door::new(port, "t".repeat(64)))), None)).ok().unwrap();
        team.opens = Opens::Company { test_seat: false };
        (Arc::new(team), port, sent)
    }
    #[cfg(windows)]
    fn http(status: u16, body: &str) -> String {
        format!("HTTP/1.1 {status} X\r\nContent-Length: {}\r\n\r\n{body}", body.len())
    }

    #[cfg(windows)]
    #[test]
    fn what_is_not_on_the_companys_list_is_never_sent() {
        let (team, _, sent) = a_company_team(vec![http(200, "{}")]);
        for wrong in ["town", "project:../x", "doc:p-1:../company.db"] {
            assert_eq!(team.company_read(wrong), Err(NOT_AN_OPERATION.to_string()));
        }
        assert_eq!(team.company_send("gate", "{}"), Err(NOT_AN_OPERATION.to_string()));
        assert_eq!(team.company_send("say", &"x".repeat(32 * 1024 + 1)).unwrap().0, 413);
        assert_eq!(team.company_send("open", &"x".repeat(8 * 1024 * 1024 + 1)).unwrap().0, 413);
        assert_eq!(team.gate_decide(7, "yes", ""), Err(NOT_AN_OPERATION.to_string()));
        assert_eq!(team.gate_decide(7, "go", &"x".repeat(32 * 1024)).unwrap().0, 413);
        assert_eq!(team.open_result("p\"1", |_| panic!("opened")), Err(NOT_AN_OPERATION.to_string()));
        assert!(sent.try_recv().is_err(), "something was sent");
        assert_eq!(team.company_send("hold", "{\"project\":\"p-1\"}").unwrap().0, 200);
        assert!(sent.recv().unwrap().starts_with("POST /company/hold HTTP/1.1\r\n"));
    }

    // The core asks for a slip and signs nothing that is not for this very gate, decision and words.
    #[cfg(windows)]
    #[test]
    fn a_slip_for_something_else_is_not_signed_and_no_answer_is_sent() {
        let words = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"; // the sha256 of "abc"
        let slip = |gate: &str, decision: &str| {
            let text = format!("HallWard gate slip 1\ngate: {gate}\ndecision: {decision}\nproject: p-1\nseat: client\ntext: {words}\nissued: 2026-12-27T10:00:00.000Z\nexpires: 2026-12-27T10:02:00.000Z\nnonce: {}", "0f".repeat(32));
            http(201, &format!("{{\"slip\":\"{}\",\"expires\":\"x\"}}", key::base64url(text.as_bytes())))
        };
        let (team, _, sent) = a_company_team(vec![slip("8", "go"), slip("7", "kill"), slip("7", "go"), http(201, "{}"), http(409, "{\"refused\":[]}"), slip("7", "go")]);
        for text in ["abc", "abc", "other words", "abc"] {
            assert_eq!(team.gate_decide(7, "go", text), Err(GATE_SLIP_NOT_READ.to_string()));
        }
        // The door's own refusal comes back as it is.
        assert_eq!(team.gate_decide(7, "go", "abc").unwrap(), (409, "{\"refused\":[]}".to_string()));
        // The right slip gets past the reading, and stops where this team has no door to hand its key to.
        assert_eq!(team.gate_decide(7, "go", "abc"), Err(KEY_NOT_TAKEN.to_string()));
        let sent: Vec<String> = sent.try_iter().collect();
        assert_eq!(sent.len(), 6);
        assert!(sent.iter().all(|s| s.starts_with("POST /company/gate-slip ")), "an answer was sent");
    }

    #[cfg(windows)]
    #[test]
    fn a_result_is_opened_only_at_a_plain_address_on_this_computer() {
        let good = "http://127.0.0.1:9/abc/index.html";
        let (team, _, _sent) = a_company_team(vec![http(200, &format!("{{\"url\":\"{good}\"}}")), http(200, "{\"url\":\"https://evil.example/\"}"), http(409, "{\"refused\":[]}"), http(200, &format!("{{\"url\":\"{good}\"}}"))]);
        let opened = Mutex::new(Vec::new());
        let open = |url: &str| {
            opened.lock().unwrap().push(url.to_string());
            Ok(())
        };
        assert_eq!(team.open_result("p-1", open).unwrap(), (200, "{\"opened\":true}".to_string()));
        assert_eq!(team.open_result("p-1", open), Err(NO_RESULT_ADDRESS.to_string()));
        assert_eq!(team.open_result("p-1", open).unwrap().0, 409);
        assert_eq!(opened.lock().unwrap().as_slice(), [good]);
        assert_eq!(team.open_result("p-1", |_| Err("no browser".to_string())), Err("no browser".to_string()));
    }

    // The real door and the real company, as the app starts them, on a throwaway folder. No project is opened, so
    // Claude has nothing to do. HALLWARD_PACKED names another folder that holds the team's files.
    #[cfg(windows)]
    #[test]
    #[ignore = "starts the door and the engine: only on GitHub's Windows machine"]
    fn the_app_starts_the_door_for_the_company_makes_no_town_and_ends_it() {
        let base = std::env::temp_dir().join(format!("hallward-shell-company-{}", std::process::id()));
        let program = std::env::var_os("HALLWARD_PACKED").map(|packed| PathBuf::from(packed).join("hallward.exe")).unwrap_or_else(|| std::env::current_exe().unwrap());
        let tripwire = Arc::new(Tripwire::default());
        let tell: Tell = Arc::new(|_, _, _| {});
        let team = Team::start(tell, program, base.clone(), tripwire.clone(), false);
        let (status, home) = team.company_read("home").expect("the door did not come up");
        assert_eq!(status, 200, "{home}");
        assert!(home.contains("\"projects\""), "{home}");
        assert_eq!(team.company_read("project:p-404").unwrap().0, 404);
        assert_eq!(team.gate_decide(404, "go", "").unwrap().0, 404);
        assert_eq!(team.read("town").unwrap().0, 404, "a town was opened");
        assert!(base.join("company").is_dir());
        assert!(!base.join("towns").exists() && !base.join("real-work").exists());
        assert_eq!(tripwire.touched(), 0);
        team.let_go_of_the_group();
        wait_for("the door to end with the group", || team.company_read("home").is_err());
        std::fs::remove_dir_all(&base).unwrap();
    }

    /// A safe that counts every time it is touched, and holds no key.
    #[derive(Default)]
    struct Tripwire(std::sync::atomic::AtomicUsize);
    impl Tripwire {
        fn touched(&self) -> usize {
            self.0.load(std::sync::atomic::Ordering::SeqCst)
        }
    }
    impl Safe for Tripwire {
        fn keep(&self, _: &crate::safe::Key) -> Result<(), String> {
            self.0.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            Ok(())
        }
        fn have(&self) -> Result<Option<String>, String> {
            self.0.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            Ok(None)
        }
        fn remove(&self) -> Result<(), String> {
            self.0.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            Ok(())
        }
        fn take(&self) -> Result<Option<crate::safe::Key>, String> {
            self.0.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            Ok(None)
        }
    }

    #[test]
    fn a_team_with_real_runs_on_but_no_files_starts_no_gatekeeper_and_leaves_the_key_alone() {
        let nowhere = std::env::temp_dir().join("hallward-shell-test-no-team-here-either");
        let safe = Arc::new(Tripwire::default());
        let tell: Tell = Arc::new(|_, _, _| {});
        let real = Some(gate::Real { claude: std::env::temp_dir().join("a-stand-in.js").to_string_lossy().into_owned() });
        let team = Team::start_with(tell, nowhere.join("hallward.exe"), nowhere, Arc::new(key::Own::new()), safe.clone(), real, None);
        assert!(team.read("town").is_err());
        assert!(!team.gatekeeper_holds_key());
        assert_eq!(safe.touched(), 0, "the key was looked for although the team's files were not there");
    }

    fn wait_for(what: &str, mut is: impl FnMut() -> bool) {
        let until = Instant::now() + Duration::from_secs(20);
        while !is() {
            assert!(Instant::now() < until, "waited too long for {what}");
            thread::sleep(Duration::from_millis(50));
        }
    }

    fn every_file_under(dir: &Path, found: &mut Vec<PathBuf>) {
        for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            if entry.path().is_dir() {
                every_file_under(&entry.path(), found);
            } else {
                found.push(entry.path());
            }
        }
    }

    // The real door and the real engine, started as the app starts them, on a new sample town in
    // the system's temporary folder. It runs only where it is asked for by name: on GitHub's
    // Windows machine (`cargo test -- --ignored`), never on the owner's computer by hand.
    #[cfg(windows)]
    #[test]
    #[ignore = "starts the door and the engine: only on GitHub's Windows machine"]
    fn the_app_starts_the_real_door_speaks_to_it_and_ends_it() {
        let base = std::env::temp_dir().join(format!("hallward-shell-team-{}", std::process::id()));
        let heard = Arc::new(Mutex::new(Vec::<String>::new()));
        let into = heard.clone();
        let tell: Tell = Arc::new(move |kind, _, _| into.lock().unwrap().push(kind.to_string()));
        let count = |kind: &str| heard.lock().unwrap().iter().filter(|k| *k == kind).count();
        // The app's own key, as the app makes it, and another key that is not the app's.
        let soft = Arc::new(key::Own::new());
        let other = key::Own::new();
        // Real runs are off: the safe must never be touched, and no gatekeeper may exist.
        let tripwire = Arc::new(Tripwire::default());
        // HALLWARD_PACKED names a folder laid out as the installer lays it out: the same test then
        // runs from those files and that folder's own Node.
        let program = std::env::var_os("HALLWARD_PACKED").map(|packed| PathBuf::from(packed).join("hallward.exe")).unwrap_or_else(|| std::env::current_exe().unwrap());
        let team = Team::start_with(tell, program, base.clone(), soft.clone(), tripwire.clone(), None, None);

        let (status, town) = team.read("town").expect("the door did not come up");
        assert_eq!(status, 200, "{town}");
        assert!(town.contains("\"name\""), "{town}");
        assert_eq!(team.read("agents").unwrap().0, 200);
        assert!(team.read("line").is_err() && team.read("sentence").is_err() && team.read("answer").is_err());

        team.open_line();
        wait_for("the line to open", || count("open") == 1);
        team.open_line();
        wait_for("the line to say it is open", || count("open") == 2);
        let (status, said) = team.say("shell-test-1", "Hello from the app's own test.").unwrap();
        assert_eq!(status, 201, "{said}");
        wait_for("the line to tell of the sentence", || count("changed") >= 1);
        wait_for("the stand-in to do the lead's job", || team.read("jobs").is_ok_and(|(_, jobs)| jobs.contains("\"done\"")));

        // No token file, and the token is in nothing the team wrote.
        let token = match &*team.state.lock().unwrap() {
            State::Up(door) => door.token_for_the_test().to_string(),
            _ => panic!("the team is not up"),
        };
        assert_eq!(token.len(), 64);
        let mut files = Vec::new();
        every_file_under(&base, &mut files);
        assert!(!files.is_empty());
        for file in &files {
            assert!(!file.file_name().is_some_and(|n| n.to_string_lossy().contains("door-token")), "a token file was written: {}", file.display());
            let bytes = std::fs::read(file).unwrap_or_default();
            assert!(!bytes.windows(token.len()).any(|part| part == token.as_bytes()), "{} holds the token", file.display());
        }

        // ---- the owner's yes (ADR-0039, decision 4) ----
        // Two sentences the stand-in lead turns into two jobs that each need a yes.
        let door = match &*team.state.lock().unwrap() {
            State::Up(door) => door.clone(),
            _ => panic!("the team is not up"),
        };
        assert_eq!(team.say("shell-test-2", "Please post the reply.").unwrap().0, 201);
        assert_eq!(team.say("shell-test-3", "Please publish the note.").unwrap().0, 201);
        let waiting = || -> Vec<u64> {
            let Ok((200, said)) = team.read("questions") else { return Vec::new() };
            said.split("{\"id\":").skip(1).filter(|q| q.contains("\"kind\":\"yes\"")).filter_map(|q| q.split(',').next()?.parse().ok()).collect()
        };
        wait_for("two questions that wait for a yes", || waiting().len() == 2);
        let (first, second) = (waiting()[0], waiting()[1]);
        let refused = |answer: Result<(u16, String), String>, rule: &str| {
            let (status, said) = answer.unwrap();
            assert!(status >= 400 && said.contains(rule), "wanted {rule}, the door said {status} {said}");
        };
        let signed = |by: &key::Own, question: u64| -> (String, String) {
            let (status, said) = door.slip(question).unwrap();
            assert_eq!(status, 201, "{said}");
            let slip = slip_in(&said).unwrap().to_string();
            let bytes = key::from_base64url(&slip).unwrap();
            assert!(read_slip(std::str::from_utf8(&bytes).unwrap(), question).is_some());
            let signature = by.sign(&key::sha256(&bytes).unwrap()).unwrap();
            (slip, key::base64url(&signature))
        };

        // A yes with the token alone, and no key handed yet: refused, nothing recorded.
        refused(door.answer_in_any_words(&format!("{{\"question\":{first},\"answer\":\"yes\"}}")), "yes-needs-a-slip");

        // A question that does not exist is refused by the door before anything is signed.
        refused(team.guarded_yes(first + second + 1000), "no-such-question");
        assert_eq!(waiting(), [first, second]);
        // The first yes through the core hands the app's key to the door.
        let (slip, signature) = signed(&other, first);
        refused(door.answer_yes(first, &slip, &signature), "no-owner-key");

        // The whole way, as the page asks for it: the question's number in, the door's yes out.
        let (status, said) = team.guarded_yes(second).unwrap();
        assert_eq!(status, 200, "{said}");
        assert!(said.contains("\"answered\":true"), "{said}");
        assert_eq!(waiting(), [first]);
        let whole = said;

        // The door now holds the app's key. A slip signed by any other key is refused.
        let (slip, signature) = signed(&other, first);
        refused(door.answer_yes(first, &slip, &signature), "slip-not-signed");
        // A slip for one question does not answer another; it answers its own once, and never twice.
        let (slip, signature) = signed(&soft, first);
        refused(door.answer_yes(second, &slip, &signature), "slip-for-another-question");
        assert_eq!(waiting(), [first]);
        let (status, said) = door.answer_yes(first, &slip, &signature).unwrap();
        assert_eq!(status, 200, "{said}");
        refused(door.answer_yes(first, &slip, &signature), "slip-used");
        assert!(waiting().is_empty());
        refused(team.guarded_yes(first), "question-closed");
        refused(team.say_no(second), "question-closed");
        wait_for("the jobs to go on after the yes", || team.read("jobs").is_ok_and(|(_, jobs)| !jobs.contains("waiting_approval")));
        // The page is handed no slip and no signature by any of it.
        assert!(!whole.contains(&slip) && !whole.contains(&signature) && !whole.contains("signature"));

        // ---- the daily limit (ADR-0043): a freshly made town takes any ceiling from 1 to 20, and the money read shows it ----
        let ceiling_is = |wanted: u64| {
            let (status, money) = team.read("money").unwrap();
            let after = money.split("\"ceiling\":").nth(1).unwrap_or("");
            let digits: String = after.chars().take_while(|c| c.is_ascii_digit()).collect();
            assert_eq!(status, 200, "{money}");
            assert_eq!(digits, wanted.to_string(), "the money read said {money}");
        };
        ceiling_is(3); // the town as the app made it
        for wanted in [1u64, 3, 20] {
            let (status, said) = team.set_day_budget(wanted).unwrap();
            assert_eq!(status, 200, "{said}");
            assert!(said.contains(&format!("\"ceiling\":{wanted}")), "{said}");
            ceiling_is(wanted);
        }
        // outside 1 to 20 nothing is sent and the town keeps what it had
        for wrong in [0u64, 21] {
            assert_eq!(team.set_day_budget(wrong).unwrap().0, 400);
            ceiling_is(20);
        }
        team.set_day_budget(3).unwrap();
        ceiling_is(3);

        // Switched off: no gatekeeper, no real-run folder, and the safe was not touched.
        assert!(!team.gatekeeper_holds_key());
        assert_eq!(tripwire.touched(), 0, "the safe was touched with real runs off");
        assert!(!base.join("real-work").exists(), "a folder for real runs was made with real runs off");

        // The core ends: Windows closes the group, and the door is gone, its input still open.
        team.let_go_of_the_group();
        wait_for("the door to end with the group", || team.read("town").is_err());
        wait_for("the page to hear that the team stopped", || count("down") >= 1);
    }

    // ---------- real runs switched on, with a stand-in for Claude and a made-up key ----------

    /// The port and the launch secret of the gatekeeper the team holds.
    #[cfg(windows)]
    fn gate_of(team: &Team) -> (u16, String) {
        team.slot.for_the_test().expect("no gatekeeper is held")
    }

    /// What the gatekeeper says to its health question, as a run would ask it (the secret where a
    /// key goes). Err when nothing listens.
    #[cfg(windows)]
    fn ask_the_gatekeeper(port: u16, secret: Option<&str>) -> io::Result<String> {
        let mut link = std::net::TcpStream::connect_timeout(&std::net::SocketAddr::from(([127, 0, 0, 1], port)), Duration::from_secs(3))?;
        link.set_read_timeout(Some(Duration::from_secs(5)))?;
        let header = secret.map_or(String::new(), |s| format!("x-api-key: {s}\r\n"));
        link.write_all(format!("GET /gatekeeper/health HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n{header}Connection: close\r\n\r\n").as_bytes())?;
        let mut said = String::new();
        link.read_to_string(&mut said)?;
        Ok(said)
    }

    /// The team started as the app starts it, with real runs on (the stand-in for Claude from the
    /// engine's tests) and a made-up key in a `HallWard/test/...` entry of the safe, which the
    /// returned `Scratch` sweeps away when it is let go. The person's own entry is never read.
    #[cfg(windows)]
    fn switched_on(what: &str) -> (Arc<Team>, crate::safe::testing::Scratch, PathBuf, Arc<Mutex<Vec<String>>>) {
        let scratch = crate::safe::testing::Scratch::new(what);
        scratch.0.keep(&crate::safe::Key::from_text(crate::safe::FAKE).unwrap()).unwrap();
        let base = std::env::temp_dir().join(format!("hallward-shell-gate-{what}-{}", std::process::id()));
        let program = std::env::current_exe().unwrap();
        let home = place::home_above(&program).expect("the repository was not found above the test program");
        let stand_in = home.join("engine").join("test").join("fake-claude.js");
        let heard = Arc::new(Mutex::new(Vec::<String>::new()));
        let into = heard.clone();
        let tell: Tell = Arc::new(move |kind, _, _| into.lock().unwrap().push(kind.to_string()));
        assert!(stand_in.is_absolute() && stand_in.ends_with("fake-claude.js"), "the stand-in is the repository's own fake");
        let real = gate::Real { claude: stand_in.to_string_lossy().into_owned() };
        let team = Team::start_with(tell, program, base.clone(), Arc::new(key::Own::new()), scratch.safe(), Some(real), None);
        (team, scratch, base, heard)
    }

    #[cfg(windows)]
    #[test]
    #[ignore = "starts the gatekeeper, the door and the engine: only on GitHub's Windows machine"]
    fn the_app_hands_the_key_to_the_gatekeeper_and_tells_the_door_and_removing_the_key_ends_the_gatekeeper() {
        let (team, _safe, base, _heard) = switched_on("gate-key");
        // The door took the gatekeeper line, or the team would not be up (the door says taken or refused).
        let (status, town) = team.read("town").expect("the door did not come up");
        assert_eq!(status, 200, "{town}");
        assert!(team.gatekeeper_holds_key());
        let (port, secret) = gate_of(&team);
        assert_eq!(secret.len(), 64);

        // The gatekeeper answers on this computer, and only to a request that brings the launch secret.
        let answer = ask_the_gatekeeper(port, Some(&secret)).expect("the gatekeeper did not answer");
        assert!(answer.starts_with("HTTP/1.1 200") && answer.contains("holds a key"), "{answer}");
        assert!(ask_the_gatekeeper(port, None).unwrap().starts_with("HTTP/1.1 401"));
        assert!(ask_the_gatekeeper(port, Some(&"0".repeat(64))).unwrap().starts_with("HTTP/1.1 401"));

        // The folder for real runs is under the app's own data, and neither the key nor the secret is in a file the app wrote.
        assert!(base.join("real-work").is_dir());
        let mut files = Vec::new();
        every_file_under(&base, &mut files);
        assert!(!files.is_empty());
        for file in &files {
            let bytes = std::fs::read(file).unwrap_or_default();
            for needle in [secret.as_bytes(), crate::safe::FAKE.as_bytes()] {
                assert!(!bytes.windows(needle.len()).any(|part| part == needle), "{} holds the key or the secret", file.display());
            }
        }

        // The key is removed: the gatekeeper is told to end, and goes.
        team.key_removed();
        assert!(!team.gatekeeper_holds_key());
        wait_for("the gatekeeper to end", || ask_the_gatekeeper(port, Some(&secret)).is_err());
        assert_eq!(team.read("town").unwrap().0, 200, "the door ended with the gatekeeper");
    }

    #[cfg(windows)]
    #[test]
    #[ignore = "starts the gatekeeper, the door and the engine: only on GitHub's Windows machine"]
    fn the_gatekeeper_and_the_door_end_when_the_group_ends() {
        let (team, _safe, _base, heard) = switched_on("gate-group");
        assert_eq!(team.read("town").expect("the door did not come up").0, 200);
        let (port, secret) = gate_of(&team);
        assert!(ask_the_gatekeeper(port, Some(&secret)).unwrap().starts_with("HTTP/1.1 200"));
        // The core ends: Windows closes the group, the gatekeeper's and the door's input still open.
        team.let_go_of_the_group();
        wait_for("the gatekeeper to end with the group", || ask_the_gatekeeper(port, Some(&secret)).is_err());
        wait_for("the door to end with the group", || team.read("town").is_err());
        wait_for("the page to hear that the team stopped", || heard.lock().unwrap().iter().any(|k| k == "down"));
        assert!(!team.gatekeeper_holds_key(), "the core still said a gatekeeper holds the key after the door ended");
    }

    // ---------- the plan way switched on (plan.rs), with the stand-in for Claude ----------

    #[test]
    fn with_the_plan_way_on_the_key_way_is_not_used_and_the_safe_is_left_alone() {
        let nowhere = std::env::temp_dir().join("hallward-shell-test-no-team-for-the-plan");
        let safe = Arc::new(Tripwire::default());
        let tell: Tell = Arc::new(|_, _, _| {});
        let stand_in = std::env::temp_dir().join("a-stand-in.js").to_string_lossy().into_owned();
        let real = Some(gate::Real { claude: stand_in.clone() });
        let team = Team::start_with(tell, nowhere.join("hallward.exe"), nowhere, Arc::new(key::Own::new()), safe.clone(), real, Some(plan::Plan::new(stand_in)));
        assert!(team.real.is_none(), "the key way was kept beside the plan way");
        assert!(team.plan.is_some());
        assert!(team.read("town").is_err());
        assert!(!team.gatekeeper_holds_key());
        assert_eq!(safe.touched(), 0, "the safe was touched in the plan way");
    }

    #[test]
    fn the_plan_way_does_not_start_without_a_sign_in_to_a_claude_plan_and_says_so() {
        let nowhere = std::env::temp_dir().join("hallward-shell-test-no-team-without-a-plan");
        let safe = Arc::new(Tripwire::default());
        let tell: Tell = Arc::new(|_, _, _| {});
        // Found but not signed in to a plan (a Console key, say): the person is asked to sign in.
        let mut plan = plan::Plan::new("claude");
        plan.status = |_, _, _| Some((true, false, None));
        let team = Team::start_with(tell.clone(), nowhere.join("hallward.exe"), nowhere.clone(), Arc::new(key::Own::new()), safe.clone(), None, Some(plan));
        assert_eq!(team.read("town"), Err(PLAN_NOT_SIGNED_IN.to_string()));
        assert!(!team.gatekeeper_holds_key());
        assert_eq!(safe.touched(), 0);
    }

    #[test]
    fn a_computer_with_no_claude_program_at_all_is_told_to_install_claude() {
        let nowhere = std::env::temp_dir().join("hallward-shell-test-no-team-without-claude");
        let safe = Arc::new(Tripwire::default());
        let tell: Tell = Arc::new(|_, _, _| {});
        let mut plan = plan::Plan::new("claude");
        plan.status = |_, _, _| None;
        let team = Team::start_with(tell, nowhere.join("hallward.exe"), nowhere, Arc::new(key::Own::new()), safe.clone(), None, Some(plan));
        assert_eq!(team.read("town"), Err(PLAN_NOT_INSTALLED.to_string()));
        assert_eq!(PLAN_NOT_INSTALLED, "Claude is not installed on this computer. Install Claude, sign in to your Claude plan, then open HallWard again.");
        assert!(!team.gatekeeper_holds_key());
        assert_eq!(safe.touched(), 0);
    }

    #[cfg(windows)]
    #[test]
    fn with_stand_ins_allowed_no_sign_in_is_no_reason_not_to_start() {
        let nowhere = std::env::temp_dir().join("hallward-shell-test-stand-ins-without-a-plan");
        let tell: Tell = Arc::new(|_, _, _| {});
        let mut plan = plan::Plan::new("claude");
        plan.or_stand_ins = true;
        plan.status = |_, _, _| None;
        let team = Team::start_with(tell, nowhere.join("hallward.exe"), nowhere, Arc::new(key::Own::new()), Arc::new(Tripwire::default()), None, Some(plan));
        // It goes on past the sign-in, and stops only where this folder has no team's files.
        let why = team.read("town").unwrap_err();
        assert_ne!(why, PLAN_NOT_INSTALLED);
        assert!(!team.real_runs_on());
    }

    /// The limit the plan way's start asked its status with, in milliseconds (the seam is a plain
    /// function, and it runs on the team's own thread).
    static ASKED_WITHIN_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

    #[test]
    fn a_claude_that_is_not_there_or_does_not_answer_is_told_apart_from_one_not_signed_in() {
        let nowhere = std::env::temp_dir().join("hallward-shell-test-no-team-without-an-answer");
        let safe = Arc::new(Tripwire::default());
        let tell: Tell = Arc::new(|_, _, _| {});
        let mut plan = plan::Plan::new("claude");
        plan.status = |_, _, limit| {
            ASKED_WITHIN_MS.store(limit.as_millis() as u64, std::sync::atomic::Ordering::SeqCst);
            Some((false, false, None))
        };
        let team = Team::start_with(tell, nowhere.join("hallward.exe"), nowhere, Arc::new(key::Own::new()), safe.clone(), None, Some(plan));
        assert_eq!(team.read("town"), Err(PLAN_NO_ANSWER.to_string()));
        assert_eq!(PLAN_NO_ANSWER, "Claude on this computer did not answer. Open HallWard again in a moment.");
        assert_eq!(ASKED_WITHIN_MS.load(std::sync::atomic::Ordering::SeqCst), 20_000, "the start waits twenty seconds, not the page's five");
        assert!(!team.gatekeeper_holds_key());
        assert_eq!(safe.touched(), 0);
    }

    #[cfg(windows)]
    #[test]
    #[ignore = "starts the door and the engine: only on GitHub's Windows machine"]
    fn the_plan_way_starts_the_door_with_plan_no_gatekeeper_and_the_safe_untouched() {
        let base = std::env::temp_dir().join(format!("hallward-shell-plan-{}", std::process::id()));
        let program = std::env::current_exe().unwrap();
        let home = place::home_above(&program).expect("the repository was not found above the test program");
        let stand_in = home.join("engine").join("test").join("fake-claude.js");
        assert!(stand_in.is_absolute() && stand_in.ends_with("fake-claude.js"), "the stand-in is the repository's own fake");
        let tripwire = Arc::new(Tripwire::default());
        let tell: Tell = Arc::new(|_, _, _| {});
        let mut plan = plan::Plan::new(stand_in.to_string_lossy().into_owned());
        // The stand-in answers no status: it is taken to be signed in to a plan here.
        plan.status = |_, _, _| Some((true, true, None));
        let team = Team::start_with(tell, program, base.clone(), Arc::new(key::Own::new()), tripwire.clone(), None, Some(plan));
        // The team is up only once the door said it runs on the plan (HALLWARD_REAL_RUNS=plan).
        let (status, town) = team.read("town").expect("the door did not come up in the plan way");
        assert_eq!(status, 200, "{town}");
        assert!(!team.gatekeeper_holds_key(), "a gatekeeper was started in the plan way");
        assert_eq!(tripwire.touched(), 0, "the safe was touched in the plan way");
        assert!(base.join("real-work").is_dir());
        team.let_go_of_the_group();
        wait_for("the door to end with the group", || team.read("town").is_err());
    }
}
