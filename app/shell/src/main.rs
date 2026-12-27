// HallWard's window (ADR-0039, decision 1, its first piece).
//
// What it does: opens one window that shows the approved page, read from the
// program's own files. What the page may do: nothing outside itself.
// - It may load nothing from another address, and open no frame: the page policy
//   in tauri.conf.json.
// - The window may not leave for another address: `stays_home` below. It is asked
//   only when the whole window goes somewhere, not for a frame.
// - It may open no second window: no handler for new windows is set, and without
//   one the window library refuses them. Setting one would open that way.
// - It may save no file to the computer: every download is refused below.
// - It may ask the core for six things and no other (ADR-0054): to read the company, one project
//   or one document; to send one of a closed list of requests; the person's answer at a gate; to
//   open a project's result in the person's own browser; the line of changes; and whether his
//   Claude program shows him signed in to a plan. For a gate the page hands the decision and the
//   words only: the core signs with the app's own key, and the page never holds a slip or a
//   signature. For a result it hands the project only and never learns the address.
//   The list is closed in build.rs, what the page is granted is named in
//   tauri.conf.json, and build.rs refuses a capabilities folder.
// - It never holds the door's token and cannot reach the door itself: the page
//   policy lets it speak to the core only.
//
// Behind the window the core starts the team and ends it (team.rs, ADR-0039
// decisions 2 and 3).
// A known limit, upstream: an address the library cannot read at all is let
// through without `stays_home` being asked. No such address is known.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

// The window opens the company and no town (ADR-0054). What only a town or a paid key needed (its reads, the
// key window, the gatekeeper) is no longer reached by a page or a start; the app's tests still hold it.
mod company;
#[cfg_attr(not(test), allow(dead_code))]
mod gate;
mod kept;
mod key;
#[cfg_attr(not(test), allow(dead_code))]
mod keywin;
mod place;
#[cfg_attr(not(test), allow(dead_code))]
mod plan;
#[cfg_attr(not(test), allow(dead_code))]
mod safe;
#[cfg_attr(not(test), allow(dead_code))]
mod speak;
#[cfg_attr(not(test), allow(dead_code))]
mod team;

use std::ffi::OsString;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::{Emitter, Manager, State, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use team::Team;

/// The window's name inside the app, and the name of the event that carries the line of changes.
const WINDOW: &str = "main";
const LINE_EVENT: &str = "town-line";
const NO_ANSWER: &str = "The app could not answer.";

const TITLE: &str = "HallWard";
/// The window's own class name, so a second start finds this window and no other with the same title.
const WINDOW_CLASS: &str = "HallWard.Main";
/// The name of the one-copy lock. `Local\` keeps it inside this person's own session on the computer.
const ONE_COPY: &str = "Local\\app.hallward.desktop.one-copy";

/// A test build (ADR-0054): a debug build started with HALLWARD_TEST_BASE keeps everything it writes in that
/// folder, the page viewer's own files too, and runs beside the app without being taken for it.
#[derive(Debug, PartialEq)]
struct TestBuild {
    base: PathBuf,
    /// HALLWARD_TEST_SEAT=1: the door also takes an unsigned answer at a gate, recorded as a test's.
    seat: bool,
}
const TEST_BASE: &str = "HALLWARD_TEST_BASE";
const TEST_SEAT: &str = "HALLWARD_TEST_SEAT";

/// Reads the two values, in a debug build only: a release build never looks at them. A folder that is
/// not an absolute path is an error and never the person's own folder instead; so is a seat with no folder.
fn test_build(debug: bool, value: impl Fn(&str) -> Option<OsString>) -> Result<Option<TestBuild>, String> {
    if !debug {
        return Ok(None);
    }
    let seat = value(TEST_SEAT).is_some_and(|said| said == "1");
    match value(TEST_BASE) {
        None if seat => Err(format!("{TEST_SEAT} needs {TEST_BASE}.")),
        None => Ok(None),
        Some(base) if PathBuf::from(&base).is_absolute() => Ok(Some(TestBuild { base: base.into(), seat })),
        Some(_) => Err(format!("{TEST_BASE} is not an absolute path.")),
    }
}

/// The one-copy name, the window's class and its title: a test build has its own of each.
fn names(test: Option<&TestBuild>) -> (String, String, String) {
    match test {
        None => (ONE_COPY.to_string(), WINDOW_CLASS.to_string(), TITLE.to_string()),
        Some(_) => (format!("{ONE_COPY}.test"), format!("{WINDOW_CLASS}.Test"), format!("{TITLE} TEST")),
    }
}

/// The only places the window may show: the program's own files.
/// On Windows Tauri serves them as `http://tauri.localhost`; elsewhere as `tauri://localhost`.
fn stays_home(url: &Url) -> bool {
    match (url.scheme(), url.host_str(), url.port()) {
        ("tauri", Some("localhost"), None) => true,
        ("http", Some("tauri.localhost"), None) => true,
        _ => false,
    }
}

/// The page the window opens. In a debug build only, the argument `--first-start-new` opens it
/// as `index.html?start=new`, so a walk can begin the first start again. It reads no key and
/// switches nothing else; a release build ignores it.
fn first_page(debug: bool, mut args: impl Iterator<Item = String>) -> &'static str {
    if debug && args.any(|a| a == "--first-start-new") {
        "index.html?start=new"
    } else {
        "index.html"
    }
}

// ---------- the closed list of what a page may ask the core ----------
// Each answers with the door's own status and the door's own answer as text; the page reads it
// as it reads the door. A failure says only that the town did not answer, or why the team is not up.

/// A read of the company: "home", "project:<id>" or "doc:<id>:<path>" (company.rs). Nothing else.
#[tauri::command]
async fn company_read(team: State<'_, Arc<Team>>, what: String) -> Result<(u16, String), String> {
    let team = team.inner().clone();
    tauri::async_runtime::spawn_blocking(move || team.company_read(&what)).await.map_err(|_| NO_ANSWER.to_string())?
}

/// One of the closed list of requests: { what, body }, the body a JSON object (company.rs).
#[tauri::command]
async fn company_send(team: State<'_, Arc<Team>>, request: tauri::ipc::Request<'_>) -> Result<(u16, String), String> {
    let (what, body) = company::sent_by_the_page(request.body()).ok_or("The app could not read this request.")?;
    let team = team.inner().clone();
    tauri::async_runtime::spawn_blocking(move || team.company_send(&what, &body)).await.map_err(|_| NO_ANSWER.to_string())?
}

/// The person's answer at a gate. A press on a decision in the app is the decision: nothing more is asked of him.
#[tauri::command]
async fn gate_decide(team: State<'_, Arc<Team>>, gate: u64, decision: String, text: String) -> Result<(u16, String), String> {
    let team = team.inner().clone();
    tauri::async_runtime::spawn_blocking(move || team.gate_decide(gate, &decision, &text)).await.map_err(|_| NO_ANSWER.to_string())?
}

/// Opens what was built for a project in the person's own browser.
#[tauri::command]
async fn open_result(team: State<'_, Arc<Team>>, project: String) -> Result<(u16, String), String> {
    let team = team.inner().clone();
    tauri::async_runtime::spawn_blocking(move || team.open_result(&project, browser::open)).await.map_err(|_| NO_ANSWER.to_string())?
}

/// Opens the line of changes. What it carries arrives as "town-line" events: [kind, status, words].
#[tauri::command]
async fn line_open(team: State<'_, Arc<Team>>) -> Result<(), String> {
    let team = team.inner().clone();
    tauri::async_runtime::spawn_blocking(move || team.open_line()).await.map_err(|_| NO_ANSWER.to_string())
}

// ---------- the person's own Claude plan (plan.rs, ADR-0045) ----------
// The page may ask whether the person is signed in to his Claude plan in his own Claude program.
// Nothing of the sign-in reaches the page or the core: the status is three plain facts. HallWard
// offers no sign-in of its own (the owner's ruling of 2026-12-13): the person signs in once inside
// Claude itself, and the page shows this status turn green.

/// Whether the configured Claude program is there and answered, whether it shows a sign-in to a
/// Claude plan, and when that ends. [answer, signed_in, ends or null]; answer is 0 when no Claude
/// program was found (not installed), 1 when it did not answer, 2 when it answered.
#[tauri::command]
async fn plan_status() -> Result<plan::Answer, String> {
    tauri::async_runtime::spawn_blocking(plan::status).await.map_err(|_| NO_ANSWER.to_string())
}

fn main() {
    // Before anything else, so a test build that is not set up right starts nothing and touches nothing.
    let test = match test_build(cfg!(debug_assertions), |name| std::env::var_os(name)) {
        Ok(test) => test,
        Err(why) => {
            eprintln!("HallWard did not start: {why}");
            std::process::exit(2);
        }
    };
    let (one_copy_name, window_class, title) = names(test.as_ref());
    // One copy at a time. A second start shows the first window and ends.
    let Some(_only) = one_copy::claim(&one_copy_name) else {
        one_copy::show_the_first(&window_class, &title);
        return;
    };

    tauri::Builder::default()
        // The closed list of what a page may ask the core.
        .invoke_handler(tauri::generate_handler![company_read, company_send, gate_decide, open_result, line_open, plan_status])
        // Closing the window ends the program there and then: the process ends itself and
        // Windows takes the window and the page viewer with it. It does not wait for the
        // window library to take the page viewer down first: on the walk, that way left a
        // copy alive with no window (seen after a second close request, and once after one),
        // and a copy left alive keeps the next start from opening. The core holds nothing
        // that needs saving at the end, and it does not end the team itself: Windows ends
        // the team's group of processes when this process is gone (kept.rs). The page does keep its first-start answers in its
        // own storage; on the walk a note written there and closed on at once was read back
        // after the next start, three times of three.
        .on_window_event(|window, event| {
            if window.label() == WINDOW && matches!(event, WindowEvent::CloseRequested { .. }) {
                std::process::exit(0);
            }
        })
        .setup(move |app| {
            // The team starts beside the window, not before it: the window does not wait.
            let window = app.handle().clone();
            let tell: team::Tell = Arc::new(move |kind, status, words| {
                let _ = window.emit_to(WINDOW, LINE_EVENT, (kind, status, words));
            });
            let program = std::env::current_exe()?;
            // The safe is made first: the team reads it only when real runs are switched on, which
            // they never are in any build the owner can run (gate.rs).
            let base = match &test {
                Some(test) => test.base.clone(),
                None => app.path().app_local_data_dir()?,
            };
            app.manage(Team::start(tell, program, base, safe::own(), test.as_ref().is_some_and(|test| test.seat)));

            let mut window = WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::App(first_page(cfg!(debug_assertions), std::env::args()).into()))
                .title(title)
                .window_classname(window_class)
                .inner_size(1440.0, 900.0)
                .min_inner_size(420.0, 640.0)
                .on_navigation(stays_home)
                .on_download(|_, _| false);
            if let Some(test) = &test {
                window = window.data_directory(test.base.join("viewer"));
            }
            window.build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("the window could not be opened");
}

#[cfg(windows)]
mod browser {
    use std::{iter::once, ptr::null};
    use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};

    /// Hands one address to Windows, which opens it in the browser the person chose. The address was
    /// already held to a plain one on this computer (company.rs, result_address).
    pub fn open(address: &str) -> Result<(), String> {
        let wide = |s: &str| s.encode_utf16().chain(once(0)).collect::<Vec<u16>>();
        let (verb, address) = (wide("open"), wide(address));
        let said = unsafe { ShellExecuteW(std::ptr::null_mut(), verb.as_ptr(), address.as_ptr(), null(), null(), SW_SHOWNORMAL) };
        // Windows says 32 or less when it opened nothing.
        if said as usize > 32 { Ok(()) } else { Err("Windows did not open the result in a browser.".to_string()) }
    }
}

#[cfg(not(windows))]
mod browser {
    pub fn open(_: &str) -> Result<(), String> {
        Err("The app opens a result on Windows only.".to_string())
    }
}

#[cfg(windows)]
mod one_copy {
    use std::{iter::once, ptr::null};
    use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS, HANDLE};
    use windows_sys::Win32::System::Threading::CreateMutexW;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        FindWindowW, IsIconic, MessageBoxW, SetForegroundWindow, ShowWindow, MB_ICONINFORMATION, MB_OK, SW_RESTORE,
    };

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(once(0)).collect()
    }

    /// Held for as long as the program lives; Windows frees the name when it ends, however it ends.
    pub struct Only(HANDLE);
    impl Drop for Only {
        fn drop(&mut self) {
            unsafe { CloseHandle(self.0) };
        }
    }

    pub fn claim(name: &str) -> Option<Only> {
        let name = wide(name);
        let handle = unsafe { CreateMutexW(null(), 0, name.as_ptr()) };
        if handle.is_null() {
            return None;
        }
        let only = Only(handle);
        if unsafe { GetLastError() } == ERROR_ALREADY_EXISTS {
            return None; // `only` is dropped here, the first copy keeps the name
        }
        Some(only)
    }

    /// Brings the first copy's window forward. When the name is held but no window of ours is
    /// found (a copy still starting or ending, or another program holding the name), it says so
    /// in one plain message and does not end without a word.
    pub fn show_the_first(class: &str, title: &str) {
        let class = wide(class);
        let title = wide(title);
        unsafe {
            // the first copy may still be opening its window: look for up to three seconds
            let mut window = FindWindowW(class.as_ptr(), null());
            for _ in 0..12 {
                if !window.is_null() {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(250));
                window = FindWindowW(class.as_ptr(), null());
            }
            if window.is_null() {
                let text = wide("HallWard is already open, but its window was not found.\n\nIf you cannot see it, end \"hallward\" in Task Manager and start it again.");
                MessageBoxW(std::ptr::null_mut(), text.as_ptr(), title.as_ptr(), MB_OK | MB_ICONINFORMATION);
                return;
            }
            if IsIconic(window) != 0 {
                ShowWindow(window, SW_RESTORE);
            }
            SetForegroundWindow(window);
        }
    }
}

#[cfg(not(windows))]
mod one_copy {
    // The app is Windows only for now (ADR-0039, "Not decided here": the Mac).
    pub struct Only;
    pub fn claim(_: &str) -> Option<Only> {
        Some(Only)
    }
    pub fn show_the_first(_: &str, _: &str) {}
}

#[cfg(test)]
mod tests {
    use super::*;

    fn home(s: &str) -> bool {
        stays_home(&Url::parse(s).unwrap())
    }

    #[test]
    fn the_programs_own_files_are_home() {
        assert!(home("http://tauri.localhost/index.html"));
        assert!(home("http://tauri.localhost/"));
        assert!(home("tauri://localhost/index.html"));
    }

    #[test]
    fn the_first_start_argument_counts_in_a_debug_build_only() {
        let given = || ["hallward.exe".to_string(), "--first-start-new".to_string()].into_iter();
        assert_eq!(first_page(true, given()), "index.html?start=new");
        assert_eq!(first_page(false, given()), "index.html");
        assert_eq!(first_page(true, ["hallward.exe".to_string()].into_iter()), "index.html");
        assert_eq!(first_page(true, ["hallward.exe".to_string(), "--first-start-news".to_string()].into_iter()), "index.html");
    }

    fn given<'a>(values: &'a [(&'a str, &'a str)]) -> impl Fn(&str) -> Option<OsString> + 'a {
        move |name| values.iter().find(|(n, _)| *n == name).map(|(_, v)| OsString::from(v))
    }

    #[test]
    fn a_release_build_never_looks_at_the_test_values() {
        let folder = std::env::temp_dir();
        let folder = folder.to_str().unwrap();
        assert_eq!(test_build(false, |name| panic!("a release build looked at {name}")), Ok(None));
        assert_eq!(test_build(false, given(&[(TEST_BASE, folder), (TEST_SEAT, "1")])), Ok(None));
        let real = names(None);
        assert_eq!((real.0.as_str(), real.1.as_str(), real.2.as_str()), (ONE_COPY, WINDOW_CLASS, "HallWard"));
    }

    #[test]
    fn a_debug_build_takes_an_absolute_folder_and_never_falls_back_to_the_persons_own() {
        let folder = std::env::temp_dir();
        let text = folder.to_str().unwrap();
        assert_eq!(test_build(true, given(&[])), Ok(None));
        assert_eq!(test_build(true, given(&[(TEST_BASE, text)])), Ok(Some(TestBuild { base: folder.clone(), seat: false })));
        for (said, seat) in [("1", true), ("0", false), ("true", false), ("", false)] {
            assert_eq!(test_build(true, given(&[(TEST_BASE, text), (TEST_SEAT, said)])).unwrap().unwrap().seat, seat);
        }
        for wrong in ["", "here", "..\\x"] {
            assert!(test_build(true, given(&[(TEST_BASE, wrong)])).is_err(), "{wrong:?}");
        }
        assert!(test_build(true, given(&[(TEST_SEAT, "1")])).is_err(), "a test seat on the person's own company");
        let test = names(Some(&TestBuild { base: folder, seat: false }));
        let real = names(None);
        assert!(test.0 != real.0 && test.1 != real.1 && test.2.contains("TEST"));
    }

    // The three lists that say what the page may ask are one list.
    #[test]
    fn what_the_page_may_ask_is_the_same_in_the_core_the_build_and_the_grants() {
        let names = ["company_read", "company_send", "gate_decide", "open_result", "line_open", "plan_status"];
        let quoted: Vec<String> = names.iter().map(|n| format!("\"{n}\"")).collect();
        assert!(include_str!("../build.rs").contains(&format!("&[{}]", quoted.join(", "))));
        assert!(include_str!("main.rs").contains(&format!("generate_handler![{}]", names.join(", "))));
        let grants: Vec<String> = names.iter().map(|n| format!("\"allow-{}\"", n.replace('_', "-"))).collect();
        assert!(include_str!("../tauri.conf.json").contains(&format!("\"permissions\": [{}, \"core:event:allow-listen\"]", grants.join(", "))));
        assert_eq!(include_str!("../tauri.conf.json").matches("\"permissions\"").count(), 1);
    }

    #[test]
    fn every_other_address_is_refused() {
        for other in [
            "https://example.com/",
            "http://example.com/",
            "https://tauri.localhost/",
            "http://tauri.localhost:8080/",
            "http://tauri.localhost.example.com/",
            "http://localhost/",
            "http://127.0.0.1:4790/",
            "file:///C:/Windows/win.ini",
            "data:text/html,hello",
            "about:blank",
            "javascript:alert(1)",
            "ms-settings:privacy",
        ] {
            assert!(!home(other), "{other} was let through");
        }
    }

    #[cfg(windows)]
    #[test]
    fn a_second_claim_is_refused_while_the_first_is_held() {
        // a name of its own, so the test passes while the app itself is open
        let name = "Local\\app.hallward.desktop.one-copy.test";
        let first = one_copy::claim(name);
        assert!(first.is_some());
        assert!(one_copy::claim(name).is_none());
        drop(first);
        assert!(one_copy::claim(name).is_some());
    }
}
