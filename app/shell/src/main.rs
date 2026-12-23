// HallWard's window (ADR-0039, decision 1, its first piece).
//
// What it does: opens one window that shows the approved page, read from the
// program's own files. What the page may do: nothing outside itself.
// - It may load nothing from another address, and open no frame: the page policy
//   in tauri.conf.json.
// - The window may not leave for another address: `stays_home` below. It is asked
//   only when the whole window goes somewhere, not for a frame.
// - It may open no second window of its own: no handler for new windows is set, and without
//   one the window library refuses them. Setting one would open that way. The one other
//   window, the small key window, is opened by the core alone (`key_open`).
// - It may save no file to the computer: every download is refused below.
// - It may ask the core for six things and no other: one of the door's reads by
//   its name, the owner's sentence, the line of changes, the owner's yes to a
//   question, the owner's no and the town's daily limit (the operations below). For a yes the page hands
//   the question's number only: the core signs with the app's own key, and the
//   page never holds a slip or a signature.
//   Seventh, for the person's own Claude plan (ADR-0045): whether his Claude program shows him
//   signed in to a plan and when that ends. He signs in inside Claude itself; HallWard opens no
//   sign-in of its own. Nothing of the sign-in reaches the page or the core (plan.rs).
//   Eighth, whether real runs are on (the team is up on his plan): a plain true or false, so the
//   first start says "Your team is on" only when it is.
//   Beside these it may ask for the state of the person's key (kept or not, and the date) and
//   for the key window to open: nothing else of the key (below).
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

mod gate;
mod kept;
mod key;
mod keywin;
mod place;
mod plan;
mod safe;
mod speak;
mod team;

use safe::Safe;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, State, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use team::Team;

/// The window's name inside the app, and the name of the event that carries the line of changes.
const WINDOW: &str = "main";
const LINE_EVENT: &str = "town-line";
/// Sent to the town window when the key window has closed; it carries nothing.
const KEY_CLOSED_EVENT: &str = "key-window-closed";
const NO_ANSWER: &str = "The app could not answer.";

const TITLE: &str = "HallWard";
/// The window's own class name, so a second start finds this window and no other with the same title.
const WINDOW_CLASS: &str = "HallWard.Main";
/// The name of the one-copy lock. `Local\` keeps it inside this person's own session on the computer.
const ONE_COPY: &str = "Local\\app.hallward.desktop.one-copy";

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

/// One of the door's reads: town, agents, jobs, runs, questions, change-log, money, starter, usage. No other name.
#[tauri::command]
async fn town_read(team: State<'_, Arc<Team>>, what: String) -> Result<(u16, String), String> {
    let team = team.inner().clone();
    tauri::async_runtime::spawn_blocking(move || team.read(&what)).await.map_err(|_| NO_ANSWER.to_string())?
}

/// The owner's sentence for the lead. The key is the page's own name for this one sentence.
#[tauri::command]
async fn say_to_lead(team: State<'_, Arc<Team>>, key: String, text: String) -> Result<(u16, String), String> {
    let team = team.inner().clone();
    tauri::async_runtime::spawn_blocking(move || team.say(&key, &text)).await.map_err(|_| NO_ANSWER.to_string())?
}

/// Opens the line of changes. What it carries arrives as "town-line" events: [kind, status, words].
#[tauri::command]
async fn line_open(team: State<'_, Arc<Team>>) -> Result<(), String> {
    let team = team.inner().clone();
    tauri::async_runtime::spawn_blocking(move || team.open_line()).await.map_err(|_| NO_ANSWER.to_string())
}

/// The owner's yes to one question that waits for it. A click on Yes in the app is the yes:
/// nothing more is asked of the person. The page hands the question's number and nothing else.
#[tauri::command]
async fn guarded_yes(team: State<'_, Arc<Team>>, question: u64) -> Result<(u16, String), String> {
    let team = team.inner().clone();
    tauri::async_runtime::spawn_blocking(move || team.guarded_yes(question)).await.map_err(|_| NO_ANSWER.to_string())?
}

/// The owner's no to one question that waits for a yes.
#[tauri::command]
async fn say_no(team: State<'_, Arc<Team>>, question: u64) -> Result<(u16, String), String> {
    let team = team.inner().clone();
    tauri::async_runtime::spawn_blocking(move || team.say_no(question)).await.map_err(|_| NO_ANSWER.to_string())?
}

/// The town's daily limit, whole dollars from 1 to 20 (refused in the core outside that, before anything is sent).
#[tauri::command]
async fn set_day_budget(team: State<'_, Arc<Team>>, dollars: u64) -> Result<(u16, String), String> {
    let team = team.inner().clone();
    tauri::async_runtime::spawn_blocking(move || team.set_day_budget(dollars)).await.map_err(|_| NO_ANSWER.to_string())?
}

/// What one run may cost, in dollars from 0.5 to 20 in steps of half a dollar (refused in the core outside that, before anything is sent).
#[tauri::command]
async fn set_run_budget(team: State<'_, Arc<Team>>, dollars: f64) -> Result<(u16, String), String> {
    let team = team.inner().clone();
    tauri::async_runtime::spawn_blocking(move || team.set_run_budget(dollars)).await.map_err(|_| NO_ANSWER.to_string())?
}

/// Where HallWard pauses new work on the owner's own Claude plan, in percent of his Claude limits from 50 to 95 in steps of five (refused in the core outside that, before anything is sent).
#[tauri::command]
async fn set_usage_guard(team: State<'_, Arc<Team>>, pause: u64) -> Result<(u16, String), String> {
    let team = team.inner().clone();
    tauri::async_runtime::spawn_blocking(move || team.set_usage_guard(pause)).await.map_err(|_| NO_ANSWER.to_string())?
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

/// Whether real runs are on: the team is up on the person's own Claude plan (the door said so). The page
/// says "Your team is on" only when this is true. A plain true or false; nothing else is told.
#[tauri::command]
fn runs_are_on(team: State<'_, Arc<Team>>) -> bool {
    team.real_runs_on()
}

// ---------- the person's key (safe.rs, keywin.rs) ----------
// The town page may ask for the state of the key (kept or not, and the date) and for the small
// key window to open. Only the key window may keep a key, remove it or close itself. Each call is
// checked by the label of the window that made it, and tauri.conf.json grants each window only its
// own. No operation hands the key out: the core alone holds it (`keywin::key_for_the_gatekeeper`).

/// Whether a key is kept, and the date. [kept, date or null]
#[tauri::command]
async fn key_state(window: WebviewWindow, safe: State<'_, Arc<dyn Safe>>) -> Result<keywin::State, String> {
    let (safe, label) = (safe.inner().clone(), window.label().to_string());
    tauri::async_runtime::spawn_blocking(move || keywin::state(&*safe, &label)).await.map_err(|_| NO_ANSWER.to_string())?
}

/// Opens the small key window, or brings it forward when it is open.
#[tauri::command]
async fn key_open(window: WebviewWindow, app: AppHandle) -> Result<(), String> {
    keywin::may_open(window.label())?;
    if let Some(open) = app.get_webview_window(keywin::KEY_WINDOW) {
        let _ = open.show();
        let _ = open.set_focus();
        return Ok(());
    }
    const NOT_OPENED: &str = "The key window could not be opened.";
    WebviewWindowBuilder::new(&app, keywin::KEY_WINDOW, WebviewUrl::App("key.html".into()))
        .title("Your key")
        .inner_size(420.0, 300.0)
        .resizable(false)
        .minimizable(false)
        .maximizable(false)
        .center()
        .parent(&window)
        .map_err(|_| NOT_OPENED.to_string())?
        .on_navigation(stays_home)
        .on_download(|_, _| false)
        .build()
        .map_err(|_| NOT_OPENED.to_string())?;
    Ok(())
}

/// Keeps the typed key in Windows's safe. Only the key window.
#[tauri::command]
async fn key_keep(window: WebviewWindow, safe: State<'_, Arc<dyn Safe>>, key: String) -> Result<keywin::State, String> {
    let (safe, label) = (safe.inner().clone(), window.label().to_string());
    tauri::async_runtime::spawn_blocking(move || keywin::keep(&*safe, &label, key)).await.map_err(|_| NO_ANSWER.to_string())?
}

/// Removes the key from Windows's safe. Only the key window.
#[tauri::command]
async fn key_remove(window: WebviewWindow, safe: State<'_, Arc<dyn Safe>>, team: State<'_, Arc<Team>>) -> Result<keywin::State, String> {
    let (safe, team, label) = (safe.inner().clone(), team.inner().clone(), window.label().to_string());
    tauri::async_runtime::spawn_blocking(move || {
        let state = keywin::remove(&*safe, &label)?;
        // A gatekeeper that holds the key (only when real runs are switched on) is ended with it.
        if !state.0 {
            team.key_removed();
        }
        Ok(state)
    })
    .await
    .map_err(|_| NO_ANSWER.to_string())?
}

/// Closes the key window. Only the key window.
#[tauri::command]
async fn key_close(window: WebviewWindow) -> Result<(), String> {
    keywin::may_close(window.label())?;
    window.close().map_err(|_| NO_ANSWER.to_string())
}

fn main() {
    // One copy at a time. A second start shows the first window and ends.
    let Some(_only) = one_copy::claim(ONE_COPY) else {
        one_copy::show_the_first(WINDOW_CLASS, TITLE);
        return;
    };

    tauri::Builder::default()
        // The closed list of what a page may ask the core.
        .invoke_handler(tauri::generate_handler![town_read, say_to_lead, line_open, guarded_yes, say_no, set_day_budget, set_run_budget, set_usage_guard, plan_status, runs_are_on, key_state, key_open, key_keep, key_remove, key_close])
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
            // only the town window ends the program; the small key window just closes
            // and when the key window is gone it tells the town page, which then asks the state once
            if window.label() == keywin::KEY_WINDOW && matches!(event, WindowEvent::Destroyed) {
                let _ = window.app_handle().emit_to(WINDOW, KEY_CLOSED_EVENT, ());
            }
            if window.label() == WINDOW && matches!(event, WindowEvent::CloseRequested { .. }) {
                std::process::exit(0);
            }
        })
        .setup(|app| {
            // The team starts beside the window, not before it: the window does not wait.
            let window = app.handle().clone();
            let tell: team::Tell = Arc::new(move |kind, status, words| {
                let _ = window.emit_to(WINDOW, LINE_EVENT, (kind, status, words));
            });
            let program = std::env::current_exe()?;
            // The safe is made first: the team reads it only when real runs are switched on, which
            // they never are in any build the owner can run (gate.rs).
            let safe = safe::own();
            app.manage(Team::start(tell, program, app.path().app_local_data_dir()?, safe.clone()));
            app.manage::<Arc<dyn Safe>>(safe);

            WebviewWindowBuilder::new(app, WINDOW, WebviewUrl::App(first_page(cfg!(debug_assertions), std::env::args()).into()))
                .title(TITLE)
                .window_classname(WINDOW_CLASS)
                .inner_size(1440.0, 900.0)
                .min_inner_size(420.0, 640.0)
                .on_navigation(stays_home)
                .on_download(|_, _| false)
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("the window could not be opened");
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
