// A real job on the person's own Claude plan (ADR-0045): the main way of real runs.
//
// SWITCHED ON since 2026-12-20, on the owner's yes. `switch` names the Claude program found on the
// path; no environment variable and no setting changes it. On a computer with no Claude program,
// or with nobody signed in to a Claude plan, the team still starts, with stand-ins and nothing
// spent. Signed in, a sentence the owner gives the lead asks for a real run.
//
// When it is switched on, the core first asks the Claude program whether it is signed in to a
// Claude plan; only then does it start the door with `--own-computer --plan --work <folder>
// --claude <command>` and no gatekeeper; the door says `HALLWARD_REAL_RUNS=plan` right after its
// port, and the team is up only once it did. A real run is the person's own installed Claude
// program, which he signed in to his own Claude plan himself, in Claude's own window. The core
// never sees, keeps, asks for or passes on that sign-in.
//
// Beside it, one thing the page may ask, and nothing more of Claude:
// - `status`: runs the Claude program with `auth status --text`, for at most five seconds, and
//   tells the page three things only, [answer, signed_in, ends]: whether a Claude program was found
//   and answered (0 not installed, 1 did not answer, 2 answered, 3 real work is off, so nothing was
//   looked for), whether a sign-in to a Claude plan is shown, and when it ends. Every other line is dropped where it is read: no token, e-mail or
//   account number leaves this file.
// HallWard offers no sign-in of its own (the owner's ruling of 2026-12-13): the page tells the
// person to sign in once inside Claude itself, and shows this status turn green once he has.
// The Claude program is found as the door finds it (engine/src/real-run.js, resolveClaude): a
// name is looked for as an .exe in the folders of the path, an absolute path is taken as it is. In
// a debug build only, the environment value `HALLWARD_PLAN_PROGRAM` may name another, for a walk
// with a stand-in. Claude is never run with anything else from here: never `-p`, never a prompt.
// Every name a key, a sign-in or another provider goes by is taken off whatever is started here,
// without regard to case, as Windows reads them.

use std::ffi::OsString;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};

/// The door's own flag for the plan way (door/bin/door.js), and what it says once it runs that way.
pub const PLAN_FLAG: &str = "--plan";
pub const WAY_PLAN: &str = "HALLWARD_REAL_RUNS=plan";
/// The environment value a debug build may read for the program; a release build never reads it.
const PROGRAM_IN_DEBUG: &str = "HALLWARD_PLAN_PROGRAM";
/// The names taken off (engine/src/body-claude.js, TAKEN_OFF_NAMES, the same list): the names a key
/// or a sign-in goes by, and the switches that send Claude to another provider and its bill. None
/// of them reaches the program asked for its status or the door, so each
/// answers for the sign-in the person made in Claude's own window and for nothing else.
pub const TAKEN_OFF: [&str; 8] = [
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_AUTH_TOKEN",
    "CLAUDE_CODE_OAUTH_TOKEN",
    "ANTHROPIC_BASE_URL",
    "ANTHROPIC_CUSTOM_HEADERS",
    "CLAUDE_CODE_USE_BEDROCK",
    "CLAUDE_CODE_USE_VERTEX",
    "CLAUDE_CODE_USE_FOUNDRY",
];
/// The words that name a Claude plan, as a word of their own on the login-method or subscription line.
const PLAN_WORDS: [&str; 4] = ["pro", "max", "team", "enterprise"];
/// The longest date kept from the "Sign-in ends" line.
const ENDS_MAX: usize = 40;
/// How long the page's status may take before the program is ended and the answer is "did not answer".
pub const STATUS_LIMIT: Duration = Duration::from_secs(5);
/// How long the status asked before the plan way starts may take: longer than the page's, since a
/// Claude program that is slow to answer while the computer starts is not yet one that is not there.
pub const START_LIMIT: Duration = Duration::from_secs(20);
/// The most of the status that is read.
const STATUS_MAX_BYTES: u64 = 64 * 1024;

/// What the Claude program said of the person's sign-in: [answered, signed_in, ends].
/// answered: the program answered in time; signed_in: a sign-in to a Claude plan is shown;
/// ends: the date the sign-in ends, as Claude wrote it, when it said one.
pub type State = (bool, bool, Option<String>);

const NOTHING: State = (false, false, None);

/// What the page is told: [answer, signed_in, ends], a plain array. answer is one of the four below;
/// signed_in and ends are as in `State`, and false and null unless the program answered.
pub type Answer = (u8, bool, Option<String>);
/// No Claude program was found at all: Claude is not installed on this computer.
pub const NOT_INSTALLED: u8 = 0;
/// A Claude program was found and did not answer in time (or could not be started).
pub const NO_ANSWER: u8 = 1;
/// The Claude program answered; signed_in says whether it shows a sign-in to a Claude plan.
pub const ANSWERED: u8 = 2;
/// Nothing is configured because real work is switched off in this build, so no Claude program was looked for.
/// The page says "not checked yet", never "not installed": it was not asked for, so it is not known.
pub const OFF: u8 = 3;

/// The page's answer from what the program said: None when no program was found at all.
pub fn answer_of(said: Option<State>) -> Answer {
    match said {
        None => (NOT_INSTALLED, false, None),
        Some((false, _, _)) => (NO_ANSWER, false, None),
        Some((true, signed_in, ends)) => (ANSWERED, signed_in, ends),
    }
}

/// What the plan way is switched on with: the Claude program real runs are started with (a name on
/// the path, or an absolute path), and how the core asks it whether it is signed in to a plan
/// within a time limit (`status_of_plan`; a test names another). The answer is None when no Claude
/// program is found at all, so the start can tell "not installed" from "did not answer". Only the
/// app's own tests make one (`Team::start_with`); nothing in a build the owner can run does.
#[derive(Clone)]
#[cfg_attr(not(test), allow(dead_code))]
pub struct Plan {
    pub claude: String,
    /// Without a sign-in to a plan the team starts with stand-ins instead of not starting.
    pub or_stand_ins: bool,
    pub status: fn(&Plan, &Path, Duration) -> Option<State>,
}

#[cfg_attr(not(test), allow(dead_code))]
impl Plan {
    pub fn new(claude: impl Into<String>) -> Plan {
        Plan { claude: claude.into(), or_stand_ins: false, status: status_of_plan }
    }
}

// Two plans are the same when they name the same program; how each asks is not compared.
impl PartialEq for Plan {
    fn eq(&self, other: &Plan) -> bool {
        self.claude == other.claude
    }
}

impl std::fmt::Debug for Plan {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Plan").field("claude", &self.claude).finish_non_exhaustive()
    }
}

/// The switch of the plan way for the app as the owner runs it: on, with the `claude` of the path,
/// and stand-ins where there is none or nobody is signed in. It reads no environment variable.
pub fn switch() -> Option<Plan> {
    Some(Plan { or_stand_ins: true, ..Plan::new("claude") })
}

/// Which way real runs go, when any: the plan way when it is on, the key way only when the plan
/// way is off and the key way is on. Both are off today.
pub fn choose<K>(plan: Option<Plan>, key: Option<K>) -> (Option<Plan>, Option<K>) {
    match plan {
        Some(plan) => (Some(plan), None),
        None => (None, key),
    }
}

/// The words the door is started with in the plan way: the words of a door without real runs,
/// then the setting of the person's own computer with --plan. No gatekeeper is named.
pub fn door_words(home: &Path, town: &Path, data: &Path, plan: &Plan, work: &Path) -> Vec<OsString> {
    let mut words = crate::gate::door_words(home, town, data, None);
    words.extend([crate::gate::OWN_FLAG.into(), PLAN_FLAG.into(), "--work".into(), work.as_os_str().to_owned(), "--claude".into(), plan.claude.clone().into()]);
    words
}

/// The words the door is started with to open the company (ADR-0054, door/bin/door.js). `towns` is only
/// named, never made. The test seat is a debug build's alone (main.rs).
pub fn company_words(home: &Path, company: &Path, towns: &Path, claude: &str, test_seat: bool) -> Vec<OsString> {
    let mut words: Vec<OsString> = vec![
        home.join("door").join("bin").join("door.js").into_os_string(),
        "--company".into(),
        company.as_os_str().to_owned(),
        "--towns".into(),
        towns.as_os_str().to_owned(),
        "--claude".into(),
        claude.into(),
        PLAN_FLAG.into(),
        "--token-from-stdin".into(),
    ];
    if test_seat {
        words.push("--test-seat".into());
    }
    words
}

/// Takes every name of TAKEN_OFF off what `command` is started with. Rust's own removal is without
/// regard to case on Windows; the names of the app's own surroundings are also matched in upper
/// case here, so `Anthropic_Api_Key` goes as `ANTHROPIC_API_KEY` does, on every system.
pub fn strip(command: &mut Command) {
    for name in TAKEN_OFF {
        command.env_remove(name);
    }
    for (name, _) in std::env::vars_os() {
        if TAKEN_OFF.contains(&name.to_string_lossy().to_uppercase().as_str()) {
            command.env_remove(name);
        }
    }
}

/// Reads what `auth status --text` printed. Only three things are taken from it, and every other
/// line is dropped here: a line that says nobody is signed in; the login-method or subscription
/// line, when it names a Claude plan as a word of its own (a word with an @ in it, an e-mail, is
/// never read for one); and the date on the "Sign-in ends" line, kept only when it is made of the
/// characters a date is written with.
pub fn read_status(text: &str) -> State {
    let mut signed_out = false;
    let mut plan = false;
    let mut ends = None;
    for line in text.lines() {
        let low = line.trim().to_ascii_lowercase();
        if ["not logged in", "not signed in", "logged out", "signed out", "no sign-in", "not authenticated"].iter().any(|w| low.contains(w)) {
            signed_out = true;
            continue;
        }
        if let Some(rest) = ["sign-in ends", "sign in ends", "signin ends"].iter().find_map(|w| low.strip_prefix(w)) {
            let at = line.trim().len() - rest.len();
            ends = date_in(line.trim()[at..].trim_start_matches([':', ' ', '\t']));
            continue;
        }
        if (low.starts_with("login method") || low.starts_with("subscription")) && names_a_plan(&low) {
            plan = true;
        }
    }
    let signed_in = plan && !signed_out;
    (true, signed_in, if signed_in { ends } else { None })
}

/// Whether a line names a Claude plan as a word of its own, outside anything shaped like an e-mail.
fn names_a_plan(low: &str) -> bool {
    low.split_whitespace()
        .filter(|token| !token.contains('@'))
        .flat_map(|token| token.split(|c: char| !c.is_ascii_alphanumeric()))
        .any(|word| PLAN_WORDS.contains(&word))
}

/// The date of the "Sign-in ends" line, or nothing: digits and letters, spaces, and - : , . / +,
/// with at least one digit, no longer than ENDS_MAX. Nothing else of the line is kept.
fn date_in(text: &str) -> Option<String> {
    let text = text.trim();
    let fits = !text.is_empty()
        && text.len() <= ENDS_MAX
        && text.chars().any(|c| c.is_ascii_digit())
        && text.chars().all(|c| c.is_ascii_alphanumeric() || " -:,./+".contains(c));
    fits.then(|| text.to_string())
}

/// The Claude program as the door finds it (engine/src/real-run.js, resolveClaude): a name with a
/// folder in it must be an absolute path, an .exe on Windows, outside the folder the runs work in;
/// a plain name is looked for in the folders of `path_list` (absolute ones only, none inside the
/// runs' folder), as name.exe on Windows. None when it is not there.
pub fn resolve(name: &str, work: Option<&Path>, path_list: Option<OsString>) -> Option<PathBuf> {
    let inside = |place: &Path| work.is_some_and(|w| place.starts_with(w));
    let windows = cfg!(windows);
    if name.contains(['/', '\\']) {
        let path = PathBuf::from(name);
        let exe = path.extension().is_some_and(|e| e.eq_ignore_ascii_case("exe"));
        return (path.is_absolute() && (!windows || exe) && !inside(&path)).then_some(path);
    }
    if name.is_empty() {
        return None;
    }
    let file = if windows { format!("{name}.exe") } else { name.to_string() };
    std::env::split_paths(&path_list?)
        .filter(|folder| folder.is_absolute() && !inside(folder))
        .map(|folder| folder.join(&file))
        .find(|candidate| candidate.is_file())
}

/// The program the page asks about: in a debug build only, the one the environment names; otherwise
/// the plan way's own program, found as the door finds it. None when nothing is configured, which
/// is every build today.
pub fn configured() -> Option<PathBuf> {
    if cfg!(debug_assertions) {
        if let Some(named) = std::env::var_os(PROGRAM_IN_DEBUG).filter(|v| !v.is_empty()) {
            return Some(PathBuf::from(named));
        }
    }
    switch().and_then(|plan| resolve(&plan.claude, None, std::env::var_os("PATH")))
}

/// Asks `command` (the Claude program, or a stand-in for it in a test) `auth status --text` and
/// reads what it printed, waiting at most `limit`: a program that takes longer is ended and has not
/// answered, and neither has one that is not there or could not be started.
pub fn status_within(mut command: Command, limit: Duration) -> State {
    command.args(["auth", "status", "--text"]);
    strip(&mut command);
    crate::kept::no_window(&mut command);
    command.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null());
    let Ok(mut child) = command.spawn() else { return NOTHING };
    let Some(out) = child.stdout.take() else {
        let _ = child.kill();
        let _ = child.wait();
        return NOTHING;
    };
    // Read on a thread of its own: a program it started may keep the pipe open after it ends.
    let (sends, gets) = mpsc::channel::<Vec<u8>>();
    thread::spawn(move || {
        let mut bytes = Vec::new();
        let _ = out.take(STATUS_MAX_BYTES).read_to_end(&mut bytes);
        let _ = sends.send(bytes);
    });
    let began = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if began.elapsed() < limit => thread::sleep(Duration::from_millis(20)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return NOTHING;
            }
        }
    }
    let left = limit.saturating_sub(began.elapsed()).max(Duration::from_millis(200));
    match gets.recv_timeout(left) {
        Ok(bytes) => read_status(&String::from_utf8_lossy(&bytes)),
        Err(_) => NOTHING,
    }
}

/// As `status_within`, with the limit of five seconds.
pub fn status_of(command: Command) -> State {
    status_within(command, STATUS_LIMIT)
}

/// How the core asks the plan way's own program, found as the door finds it, whether it is signed in.
/// None when no such program is found at all.
#[cfg_attr(not(test), allow(dead_code))]
pub fn status_of_plan(plan: &Plan, work: &Path, limit: Duration) -> Option<State> {
    resolve(&plan.claude, Some(work), std::env::var_os("PATH")).filter(|program| program.is_file()).map(|program| status_within(Command::new(program), limit))
}

/// The page's answer for `program`, asked with the page's limit of five seconds: not installed when
/// there is none, or no file there.
pub fn page_status(program: Option<PathBuf>) -> Answer {
    answer_of(program.filter(|p| p.is_file()).map(|p| status_of(Command::new(p))))
}

/// The page's answer for what is configured and whether a way of real work is switched on: with a program, as
/// `page_status`; with none and no way switched on, `OFF` (nothing was looked for); with none and a way switched
/// on, not installed. No search of the path is added.
pub fn status_when(program: Option<PathBuf>, switched_on: bool) -> Answer {
    if program.is_none() && !switched_on {
        return (OFF, false, None);
    }
    page_status(program)
}

/// True when any way of real work is switched on, the plan way or the key way. The answer "real work is
/// off" (3) is for the case where neither is, so both are asked (ADR-0045).
pub fn any_way_on<A, B>(plan_way: &Option<A>, key_way: &Option<B>) -> bool {
    plan_way.is_some() || key_way.is_some()
}

/// The status of the configured program, for the page.
pub fn status() -> Answer {
    status_when(configured(), any_way_on(&switch(), &crate::gate::switch()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plain(words: &[OsString]) -> Vec<String> {
        words.iter().map(|w| w.to_string_lossy().into_owned()).collect()
    }

    fn removed(command: &Command) -> Vec<String> {
        command.get_envs().filter(|(_, v)| v.is_none()).map(|(k, _)| k.to_string_lossy().into_owned()).collect()
    }

    // What a stand-in prints for a person signed in to a plan: the lines that must never leave are among them.
    const SIGNED_IN: &str = "Signed in\nLogin method: Claude Max account\nEmail: someone@example.org\nOrganization ID: 00000000-0000-0000-0000-000000000000\nToken: sk-ant-oat01-made-up-for-tests\nSign-in ends: 2027-01-08\n";

    #[test]
    fn the_plan_switch_is_the_claude_of_the_path_whatever_the_surroundings_say() {
        std::env::set_var("HALLWARD_PLAN", "off");
        let got = switch();
        std::env::remove_var("HALLWARD_PLAN");
        let got = got.expect("the plan way is off");
        assert_eq!(got.claude, "claude");
        assert!(got.or_stand_ins, "a computer without Claude would get no town at all");
    }

    #[test]
    fn the_page_says_both_what_is_real_and_what_is_a_stand_in() {
        let page = include_str!("../../design/arena.src.html");
        assert!(page.contains("runs on your own Claude plan"));
        assert!(page.contains("agents are stand-ins"));
        assert!(crate::gate::switch().is_none(), "the key way is switched on, and the page does not speak of a key's bill");
    }

    #[test]
    fn the_answer_real_work_is_off_means_that_neither_way_is_on() {
        // Either way switched on is enough to look for Claude; only both off is "off" (3).
        assert!(!any_way_on(&None::<u8>, &None::<u8>));
        assert!(any_way_on(&Some(1u8), &None::<u8>));
        assert!(any_way_on(&None::<u8>, &Some(1u8)));
        assert!(any_way_on(&Some(1u8), &Some(1u8)));
        // As the app is built today the plan way is on; with neither, nothing would be looked for.
        assert!(any_way_on(&switch(), &crate::gate::switch()));
        assert_eq!(status_when(None, any_way_on(&None::<u8>, &None::<u8>)), (OFF, false, None));
        // The key way alone is a way: with no program the answer is "not installed", never "off".
        assert_eq!(status_when(None, any_way_on(&None::<u8>, &Some(1u8))).0, NOT_INSTALLED);
        // status() asks both ways: the source says so.
        let src = include_str!("plan.rs");
        let at = src.find("pub fn status() -> Answer {").expect("status() is there");
        assert!(src[at..].lines().nth(1).unwrap().contains("any_way_on(&switch(), &crate::gate::switch())"));
    }

    #[test]
    fn the_plan_way_wins_and_the_key_way_goes_only_when_the_plan_way_is_off() {
        let plan = Plan::new("C:\\stand-in.exe");
        assert_eq!(choose(Some(plan.clone()), Some(7)), (Some(plan), None));
        assert_eq!(choose(None, Some(7)), (None, Some(7)));
        assert_eq!(choose::<u8>(None, None), (None, None));
        // As the app is built today, the plan way alone.
        assert_eq!(choose(switch(), crate::gate::switch()), (switch(), None));
    }

    #[test]
    fn the_company_is_opened_with_these_words_and_the_test_seat_only_when_asked() {
        let at = |name: &str| PathBuf::from(name);
        let words = |seat| plain(&company_words(&at("H"), &at("C"), &at("T"), "claude", seat));
        assert_eq!(words(false)[1..], ["--company", "C", "--towns", "T", "--claude", "claude", "--plan", "--token-from-stdin"]);
        assert_eq!(words(true)[..9], words(false)[..]);
        assert_eq!(words(true)[9..], ["--test-seat"]);
    }

    #[test]
    fn the_door_is_started_with_plan_and_no_gatekeeper() {
        let (home, town, data, work) = (PathBuf::from("H"), PathBuf::from("T"), PathBuf::from("D"), PathBuf::from("W"));
        let plan = Plan::new("C:\\stand-in.exe");
        let off = plain(&crate::gate::door_words(&home, &town, &data, None));
        let on = plain(&door_words(&home, &town, &data, &plan, &work));
        assert_eq!(on[..off.len()], off[..]);
        assert_eq!(on[off.len()..], ["--own-computer", "--plan", "--work", "W", "--claude", "C:\\stand-in.exe"]);
        assert!(!on.iter().any(|w| w.contains("gatekeeper") || w.contains("secret")));
    }

    #[test]
    fn the_names_taken_off_are_the_engines_own_list() {
        let engine = include_str!("../../../engine/src/body-claude.js");
        for name in TAKEN_OFF {
            assert!(engine.contains(&format!("'{name}'")), "{name} is not in the engine's list");
        }
        assert!(engine.contains("const TAKEN_OFF_NAMES = Object.freeze([...KEY_NAMES, ...PROVIDER_NAMES]);"));
        let lists = engine.matches("'ANTHROPIC_").count() + engine.matches("'CLAUDE_CODE_USE_").count() + engine.matches("'CLAUDE_CODE_OAUTH_TOKEN'").count();
        assert_eq!(lists, TAKEN_OFF.len(), "the engine's list has a name this one does not");
    }

    #[test]
    fn every_name_is_taken_off_whatever_its_case() {
        // Windows reads Anthropic_Api_Key as ANTHROPIC_API_KEY: a name of the app's own surroundings in another case goes too.
        std::env::set_var("Claude_Code_Use_Bedrock", "1");
        let mut command = Command::new("C:\\Tools\\claude.exe");
        strip(&mut command);
        std::env::remove_var("Claude_Code_Use_Bedrock");
        let gone = removed(&command);
        for name in TAKEN_OFF {
            assert!(gone.iter().any(|r| r.eq_ignore_ascii_case(name)), "{name} was left");
        }
        assert!(gone.iter().any(|r| r.eq_ignore_ascii_case("Claude_Code_Use_Bedrock")));
    }

    #[test]
    fn signed_in_to_a_plan_gives_the_end_date_and_drops_every_other_line() {
        let state = read_status(SIGNED_IN);
        assert_eq!(state, (true, true, Some("2027-01-08".to_string())));
        let shown = format!("{state:?}");
        for never in ["someone@example.org", "00000000-0000", "sk-ant", "Max", "Email", "Token"] {
            assert!(!shown.contains(never), "{never} left the reading");
        }
    }

    #[test]
    fn signed_out_is_not_signed_in_and_carries_no_date() {
        assert_eq!(read_status("Not signed in.\nRun claude auth login to sign in.\n"), (true, false, None));
        assert_eq!(read_status("Not logged in\nSign-in ends: 2027-01-08\n"), (true, false, None));
        assert_eq!(read_status(""), (true, false, None));
        // A sign-in that names no Claude plan (a key of the Console, say) is not a plan sign-in.
        assert_eq!(read_status("Logged in\nLogin method: API key\n"), (true, false, None));
    }

    #[test]
    fn the_plan_word_is_read_only_from_the_login_method_or_subscription_line_and_never_from_an_e_mail() {
        assert_eq!(read_status("Logged in\nAccount: max.cohen@example.com\nLogin method: API key\n"), (true, false, None));
        assert_eq!(read_status("Logged in\nAccount: max.cohen@example.com\n"), (true, false, None));
        assert_eq!(read_status("Login method: Console account (max.cohen@example.com)\n"), (true, false, None));
        assert_eq!(read_status("Signed in as team@example.com\nPlan: Pro\n"), (true, false, None));
        assert_eq!(read_status("Subscription: Claude Pro\n"), (true, true, None));
        assert_eq!(read_status("Login method: Claude Enterprise account\n").1, true);
    }

    #[test]
    fn an_end_date_that_is_not_written_like_a_date_is_dropped() {
        for line in ["Sign-in ends: someone@example.org", "Sign-in ends: soon", "Sign-in ends: <script>1</script>", &format!("Sign-in ends: {}", "1".repeat(41))] {
            let state = read_status(&format!("Login method: Claude Pro account\n{line}\n"));
            assert_eq!(state, (true, true, None), "{line}");
        }
        let state = read_status("Login method: Claude Team account\nsign in ends 8 January 2027, 10:00 +02:00\n");
        assert_eq!(state.2.as_deref(), Some("8 January 2027, 10:00 +02:00"));
    }

    #[test]
    fn a_program_that_is_not_there_is_not_found_and_nothing_is_started() {
        let nowhere = std::env::temp_dir().join("hallward-no-such-claude").join("claude.exe");
        assert!(!nowhere.exists());
        assert_eq!(status_of(Command::new(&nowhere)), (false, false, None));
    }

    /// The command shell of Windows itself, from the Windows folder: a program the tests may start.
    #[cfg(windows)]
    fn command_shell() -> PathBuf {
        let windows = std::env::var_os("SystemRoot").filter(|v| !v.is_empty()).unwrap_or_else(|| OsString::from("C:\\Windows"));
        PathBuf::from(windows).join("System32").join("cmd.exe")
    }

    /// The line the command shell is started with, written as it is.
    #[cfg(windows)]
    fn shell_line(command: &mut Command, line: &str) {
        use std::os::windows::process::CommandExt;
        command.raw_arg(line);
    }

    #[test]
    fn the_start_waits_longer_for_the_status_than_the_page_does() {
        assert_eq!(STATUS_LIMIT, Duration::from_secs(5));
        assert_eq!(START_LIMIT, Duration::from_secs(20));
    }

    #[cfg(windows)]
    #[test]
    fn a_status_that_does_not_answer_in_time_is_ended_and_not_found() {
        // A stand-in that waits about five seconds (a program of Windows itself), whatever words follow it.
        let mut waits = Command::new(command_shell());
        shell_line(&mut waits, "/d /c ping -n 6 127.0.0.1 >nul & rem");
        let began = Instant::now();
        assert_eq!(status_within(waits, Duration::from_millis(500)), (false, false, None));
        assert!(began.elapsed() < Duration::from_secs(3), "the status waited {:?}", began.elapsed());
    }

    #[cfg(windows)]
    #[test]
    fn a_status_that_answers_is_read() {
        let mut answers = Command::new(command_shell());
        shell_line(&mut answers, "/d /c echo Login method: Claude Pro account& rem");
        assert_eq!(status_within(answers, Duration::from_secs(5)), (true, true, None));
    }

    #[test]
    fn nothing_named_in_debug_asks_for_the_claude_of_the_path() {
        // A release build never reads the value; a test build reads it only when it is set, and it is not.
        std::env::remove_var(PROGRAM_IN_DEBUG);
        assert_eq!(configured(), resolve("claude", None, std::env::var_os("PATH")));
    }

    #[test]
    fn the_off_answer_is_apart_from_not_installed_and_a_switched_on_way_with_no_program_is_not_installed() {
        assert_eq!((NOT_INSTALLED, NO_ANSWER, ANSWERED, OFF), (0, 1, 2, 3));
        assert_eq!(status_when(None, false), (3, false, None));
        assert_eq!(status_when(None, true), (0, false, None));
        assert_eq!(status_when(Some(PathBuf::from("no-such-claude-program.exe")), false), (0, false, None), "a program named but not there is not installed");
    }

    #[test]
    fn the_page_is_told_not_installed_apart_from_did_not_answer() {
        // [answer, signed_in, ends]: 0 = no Claude program found, 1 = found and did not answer, 2 = answered.
        assert_eq!((NOT_INSTALLED, NO_ANSWER, ANSWERED), (0, 1, 2));
        assert_eq!(answer_of(None), (0, false, None));
        assert_eq!(answer_of(Some((false, false, None))), (1, false, None));
        assert_eq!(answer_of(Some((true, false, None))), (2, false, None));
        assert_eq!(answer_of(Some((true, true, Some("2027-01-08".to_string())))), (2, true, Some("2027-01-08".to_string())));
        // A program named that is not there is not installed, not one that did not answer.
        let nowhere = std::env::temp_dir().join("hallward-no-such-claude").join("claude.exe");
        assert!(!nowhere.exists());
        assert_eq!(page_status(None), (0, false, None));
        assert_eq!(page_status(Some(nowhere.clone())), (0, false, None));
        // The start says the same: an absolute path to no program is no Claude program found.
        assert_eq!(status_of_plan(&Plan::new(nowhere.to_str().unwrap()), Path::new("W"), STATUS_LIMIT), None);
    }

    #[cfg(windows)]
    #[test]
    fn a_program_that_is_there_is_asked_and_its_answer_told() {
        // The command shell of Windows, asked `auth status --text`, prints no plan: it answered, not signed in.
        assert_eq!(page_status(Some(command_shell())), (ANSWERED, false, None));
    }

    #[test]
    fn the_plan_ways_own_status_is_none_when_no_claude_program_is_found_at_all() {
        let work = std::env::temp_dir().join("hallward-plan-no-program-work");
        let plan = Plan::new("hallward-no-such-claude-program");
        assert_eq!(status_of_plan(&plan, &work, STATUS_LIMIT), None);
        assert_eq!(status_of_plan(&Plan::new("dir/claude.exe"), &work, STATUS_LIMIT), None, "a path that is not absolute is not a program");
    }

    #[test]
    fn the_program_is_found_as_the_door_finds_it() {
        let folder = std::env::temp_dir().join(format!("hallward-plan-path-{}", std::process::id()));
        let work = folder.join("work");
        std::fs::create_dir_all(&work).unwrap();
        let file = if cfg!(windows) { "claude.exe" } else { "claude" };
        std::fs::write(folder.join(file), b"").unwrap();
        std::fs::write(work.join(file), b"").unwrap();
        let list = |folders: &[&Path]| Some(std::env::join_paths(folders).unwrap());
        assert_eq!(resolve("claude", Some(&work), list(&[&work, &folder])), Some(folder.join(file)), "the runs' own folder is passed over");
        assert_eq!(resolve("claude", Some(&work), list(&[&work])), None);
        assert_eq!(resolve("claude", None, list(&[Path::new("relative")])), None, "a folder of the path that is not absolute is passed over");
        assert_eq!(resolve("claude", None, None), None);
        assert_eq!(resolve("dir/claude.exe", None, None), None, "a path that is not absolute");
        let inside = work.join("claude.exe");
        assert_eq!(resolve(inside.to_str().unwrap(), Some(&work), None), None, "inside the runs' folder");
        if cfg!(windows) {
            assert_eq!(resolve("C:\\Tools\\claude.cmd", None, None), None, "only an .exe on Windows");
            assert_eq!(resolve("C:\\Tools\\claude.exe", None, None), Some(PathBuf::from("C:\\Tools\\claude.exe")));
        }
        std::fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    fn the_doors_word_for_the_plan_way_is_the_one_the_door_says() {
        // door/bin/door.js: WAY_LINE + plan
        assert_eq!(WAY_PLAN, "HALLWARD_REAL_RUNS=plan");
        assert_eq!(PLAN_FLAG, "--plan");
    }
}
