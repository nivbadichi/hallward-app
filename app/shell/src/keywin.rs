// What stands between the windows and the safe (safe.rs).
//
// The town page may learn two things about the key: whether one is kept, and the date; and it may
// ask the core to open the small key window. Only the key window may keep a key, remove it or close
// itself. That is held twice: tauri.conf.json grants each window only its own operations, and every
// operation here checks the label of the window that called, so a grant gone wrong still opens
// nothing. `take` is on no list: no window can ask the core for the key.

use crate::safe::{wipe_text, Key, Safe};
use crate::WINDOW;

/// The small window's name inside the app.
pub const KEY_WINDOW: &str = "key";

/// What a window learns of the key: whether one is kept, and the date it was kept.
pub type State = (bool, Option<String>);

const NOT_FOR_YOU: &str = "That is not for this window to ask.";
const NOT_KEPT: &str = "Windows's safe did not keep the key. Paste it again.";

fn only(label: &str, allowed: &[&str]) -> Result<(), String> {
    if allowed.contains(&label) {
        Ok(())
    } else {
        Err(NOT_FOR_YOU.to_string())
    }
}

/// Kept or not, and the date. The town page and the key window may ask.
pub fn state(safe: &dyn Safe, label: &str) -> Result<State, String> {
    only(label, &[WINDOW, KEY_WINDOW])?;
    safe.have().map(|date| (date.is_some(), date))
}

/// Keeps the typed key. Only the key window. The typed text is wiped once it is read, and a
/// refusal never repeats it.
pub fn keep(safe: &dyn Safe, label: &str, mut typed: String) -> Result<State, String> {
    let allowed = only(label, &[KEY_WINDOW]);
    let key = allowed.and_then(|()| Key::from_text(&typed));
    wipe_text(&mut typed);
    let key = key?;
    safe.keep(&key)?;
    // A keep that does not read back is an error the person is told about, never silence: the
    // window would otherwise empty the field and show nothing.
    match safe.take() {
        Ok(Some(held)) if held.expose() == key.expose() => {}
        _ => return Err(NOT_KEPT.to_string()),
    }
    state(safe, label)
}

/// Removes the key. Only the key window.
pub fn remove(safe: &dyn Safe, label: &str) -> Result<State, String> {
    only(label, &[KEY_WINDOW])?;
    safe.remove()?;
    state(safe, label)
}

/// Who may ask the core to open the key window: the town page.
pub fn may_open(label: &str) -> Result<(), String> {
    only(label, &[WINDOW])
}

/// Who may ask the core to close the key window: the key window itself.
pub fn may_close(label: &str) -> Result<(), String> {
    only(label, &[KEY_WINDOW])
}

/// The hand-over point: the key, in memory, for the core to give the gatekeeper on its standard
/// input when it starts the team. The team start calls it only when real runs are switched on
/// (team.rs, gate.rs), which they never are in a build the owner can run; so there, nothing calls it.
#[allow(dead_code)] // called by the team start only when real runs are on, which no build the owner can run has
pub(crate) fn key_for_the_gatekeeper(safe: &dyn Safe) -> Result<Option<Key>, String> {
    safe.take()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::safe::memory::Memory;
    use crate::safe::FAKE;

    const OTHERS: [&str; 6] = ["main", "", "KEY", "key ", "main-2", "other"];

    #[test]
    fn the_town_page_cannot_keep_remove_close_or_take_a_key() {
        let safe = Memory::default();
        // the town page's own label is refused for every operation that belongs to the key window
        assert!(keep(&safe, WINDOW, FAKE.to_string()).is_err());
        assert!(safe.take().unwrap().is_none(), "a call from the town page kept a key");
        safe.keep(&Key::from_text(FAKE).unwrap()).unwrap();
        assert!(remove(&safe, WINDOW).is_err());
        assert!(safe.take().unwrap().is_some(), "a call from the town page removed the key");
        assert!(may_close(WINDOW).is_err());
        // and so is any other label
        for label in OTHERS.iter().filter(|l| **l != WINDOW) {
            assert!(keep(&safe, label, "fake-key-for-tests-0002".to_string()).is_err(), "{label:?} kept a key");
            assert!(remove(&safe, label).is_err(), "{label:?} removed the key");
            assert!(may_close(label).is_err(), "{label:?} closed the key window");
            assert!(state(&safe, label).is_err(), "{label:?} read the state");
        }
        assert_eq!(safe.take().unwrap().unwrap().expose(), FAKE.as_bytes(), "the key changed");
    }

    #[test]
    fn only_the_town_page_opens_the_key_window_and_only_it_closes_itself() {
        assert!(may_open(WINDOW).is_ok());
        assert!(may_close(KEY_WINDOW).is_ok());
        assert!(may_open(KEY_WINDOW).is_err());
        assert!(may_open("other").is_err());
    }

    #[test]
    fn the_key_window_keeps_and_removes_and_both_windows_may_read_the_state() {
        let safe = Memory::default();
        assert_eq!(state(&safe, WINDOW).unwrap(), (false, None));
        assert_eq!(keep(&safe, KEY_WINDOW, format!(" {FAKE}\n")).unwrap(), (true, Some("2026-12-08".to_string())));
        assert_eq!(state(&safe, WINDOW).unwrap(), (true, Some("2026-12-08".to_string())));
        assert!(state(&safe, KEY_WINDOW).unwrap().0);
        assert_eq!(remove(&safe, KEY_WINDOW).unwrap(), (false, None));
        assert_eq!(remove(&safe, KEY_WINDOW).unwrap(), (false, None));
    }

    #[test]
    fn nothing_a_window_can_read_holds_the_key() {
        let safe = Memory::default();
        let mut seen: Vec<String> = Vec::new();
        let mut look = |r: Result<State, String>| seen.push(format!("{r:?}"));
        look(state(&safe, WINDOW));
        look(keep(&safe, WINDOW, FAKE.to_string())); // refused
        look(keep(&safe, KEY_WINDOW, format!("{FAKE} {FAKE}"))); // refused: a space inside
        look(keep(&safe, KEY_WINDOW, "   ".to_string()));
        look(keep(&safe, KEY_WINDOW, FAKE.to_string()));
        look(state(&safe, WINDOW));
        look(state(&safe, "other"));
        look(remove(&safe, WINDOW));
        look(remove(&safe, KEY_WINDOW));
        for line in &seen {
            assert!(!line.contains("fake-key") && !line.contains("0001"), "a window can read the key: {line}");
        }
        assert_eq!(seen.len(), 9);
    }

    /// A safe that says it kept the key and holds nothing, or something else (a lost write).
    struct Forgetful(Option<Vec<u8>>);
    impl Safe for Forgetful {
        fn keep(&self, _: &Key) -> Result<(), String> {
            Ok(())
        }
        fn have(&self) -> Result<Option<String>, String> {
            Ok(self.0.as_ref().map(|_| "2026-12-08".to_string()))
        }
        fn remove(&self) -> Result<(), String> {
            Ok(())
        }
        fn take(&self) -> Result<Option<Key>, String> {
            Ok(self.0.clone().map(|b| Key::from_stored(b).unwrap()))
        }
    }

    #[test]
    fn a_keep_that_does_not_read_back_is_an_error_in_plain_words() {
        for held in [None, Some(b"another-key-0002".to_vec())] {
            let refusal = keep(&Forgetful(held), KEY_WINDOW, FAKE.to_string()).expect_err("a lost write was shown as kept");
            assert_eq!(refusal, NOT_KEPT);
            assert!(!refusal.contains("fake-key"));
        }
    }

    #[test]
    fn the_hand_over_point_returns_what_was_kept() {
        let safe = Memory::default();
        assert!(key_for_the_gatekeeper(&safe).unwrap().is_none());
        keep(&safe, KEY_WINDOW, FAKE.to_string()).unwrap();
        assert_eq!(key_for_the_gatekeeper(&safe).unwrap().unwrap().expose(), FAKE.as_bytes());
    }

    // The same, on the real Windows safe, under a test name.
    #[cfg(windows)]
    #[test]
    fn the_hand_over_point_returns_what_was_kept_in_the_real_safe() {
        let safe = crate::safe::testing::Scratch::new("hand-over");
        keep(&safe.0, KEY_WINDOW, FAKE.to_string()).unwrap();
        assert_eq!(key_for_the_gatekeeper(&safe.0).unwrap().unwrap().expose(), FAKE.as_bytes());
    }

    // ---------- what the two pages say (read as text: the windows are not opened here) ----------

    const PAGE: &str = include_str!("../../design/arena.src.html");
    const KEY_JS: &str = include_str!("../ui/key.js");
    const KEY_HTML: &str = include_str!("../ui/key.html");

    #[test]
    fn the_town_pages_key_entry_is_among_the_visible_corner_tools() {
        let at = PAGE.find("id=\"hw-key\"").expect("the town page has no key entry");
        let tools = PAGE.find("<nav class=\"hw-tools\"").expect("no corner tools");
        let tools_end = tools + PAGE[tools..].find("</nav>").unwrap();
        assert!(tools < at && at < tools_end, "the key entry is not among the corner tools");
        // not inside the old header, which the city-first skin hides
        let header = PAGE.find("<header class=\"bar").unwrap();
        let header_end = header + PAGE[header..].find("</header>").unwrap();
        assert!(!(header < at && at < header_end), "the key entry is inside the hidden header");
        let hidden = PAGE.lines().find(|l| l.starts_with(".bar,.dock,")).expect("the skin's hide list moved");
        for name in [".hw-tools", ".hw-tool", "#hw-key", "hw-kflag"] {
            assert!(!hidden.contains(name), "the skin hides {name}");
        }
        assert!(!PAGE.contains("keybtn"), "the old entry is still there");
        assert!(PAGE.contains("hw-tool[hidden]"), "a hidden tool would still show: .hw-tool sets display");
    }

    #[test]
    fn stage_5_in_the_app_asks_the_plan_and_has_no_key_box_and_stage_6_sets_the_limit_through_the_core() {
        // The old line is gone: nothing says the key is next, and the page asks plan_status.
        assert!(!PAGE.contains("Next is your key"), "the old stage 5 line is still on the page");
        assert!(PAGE.contains("invoke('plan_status')"), "stage 5 never asks the plan");
        // One plain line for each answer, and the sign-in is Claude's own: no sign-in button of HallWard's.
        for line in [
            "Claude is not installed on this computer.",
            "Claude did not answer. Checking again.",
            "Claude is not signed in to a plan yet.",
            "Signed in to Claude.",
            "Sign in to Claude once, in Claude itself. I check here.",
        ] {
            assert!(PAGE.contains(line), "a stage 5 line is missing: {line}");
        }
        // The app's stage 5 block is the status row; the key box (#fs-key) belongs to the browser's ladder only.
        let row = PAGE.find("class=\"fs-pl\"").expect("no status row");
        let row_end = row + PAGE[row..].find("</div>'").unwrap();
        assert!(!PAGE[row..row_end].contains("fs-key") && !PAGE[row..row_end].contains("type=\"password\""), "the status row holds a key box");
        // Stage 6 goes through the core, and "Your team is on" waits for runs_are_on.
        assert!(PAGE.contains("invoke('set_day_budget',{dollars:n})") && PAGE.contains("invoke('runs_are_on')"));
        assert!(PAGE.contains("if(on){FS.on=true;fsPowerOn();fsSay(FSON)}else fsSay(FSOFF)"), "the last line does not follow runs_are_on");
        assert!(PAGE.contains("FSON='Your team is on.'"));
        // A core that waits (the team is still starting) does not leave Set gone: the page gives up after ten seconds.
        let bud = PAGE.find("function fsBudApp").expect("no stage 6 Set");
        let bud = &PAGE[bud..bud + PAGE[bud..].find("function fsBudDone").unwrap()];
        assert!(bud.contains("10000") && bud.contains("Array.isArray(a)"), "stage 6 Set has no time limit or does not check the answer's shape");
        // No "we" in the app's first start: the lines that had one have an app wording.
        assert!(PAGE.contains("fsAppMode()?'Three things I never do without your yes.'"));
        assert!(PAGE.contains("app?'Welcome back. Next, a few words about you.'") && PAGE.contains("app?'Welcome back'+nm+'. Next, the house rules.'"));
        assert!(PAGE.contains("FSOFF='Signed in to Claude? Close HallWard and open it again to switch your team on.'"));
        // The record keeps stages 5 and 6 where they stopped.
        assert!(PAGE.contains("function fsAppStage(st,same){return!same?Math.min(st,5):st>=8?8:st}"));
    }

    #[test]
    fn the_save_handler_clears_the_field_before_the_core_is_asked_and_every_state_starts_empty() {
        let from = KEY_JS.find("save.addEventListener('click'").expect("no save handler");
        let handler = &KEY_JS[from..from + KEY_JS[from..].find("\n  });").unwrap()];
        let cleared = handler.find("field.value = ''").expect("the save handler does not clear the field");
        let asked = handler.find("ask('key_keep'").expect("the save handler does not ask");
        assert!(cleared < asked, "the field is cleared after the core is asked");
        let hide = &KEY_JS[KEY_JS.find("function hide()").unwrap()..];
        let hide = &hide[..hide.find("\n  }").unwrap()];
        assert!(hide.contains("field.value = ''") && hide.contains("field.type = 'password'") && hide.contains("'Show'") && hide.contains("'aria-pressed', 'false'"));
        let show = &KEY_JS[KEY_JS.find("function show(").unwrap()..];
        let show = &show[..show.find("\n  }").unwrap()];
        assert!(show.contains("hide();"), "a change of state does not reset the field and the Show toggle");
        assert!(KEY_JS.contains("addEventListener('pagehide', hide)"));
    }

    #[test]
    fn a_paste_with_a_line_break_inside_is_refused_in_the_window_and_the_page_has_no_storage() {
        let from = KEY_JS.find("addEventListener('paste'").expect("no paste handler");
        let handler = &KEY_JS[from..from + KEY_JS[from..].find("\n  });").unwrap()];
        assert!(handler.contains("[\\r\\n]") && handler.contains("preventDefault") && handler.contains("trim()"));
        for storage in ["localStorage", "sessionStorage", "document.cookie", "BroadcastChannel", "console."] {
            assert!(!KEY_JS.contains(storage), "key.js uses {storage}");
        }
    }

    #[test]
    fn the_key_window_is_drawn_with_the_city_first_values_and_none_of_the_old_skin() {
        for value in ["--hw-paper:#fbf6ea", "--hw-ink:#2a241c", "\"Segoe UI Variable Text\"", "--hw-lift:", "#8a5a00"] {
            assert!(KEY_HTML.contains(value), "the window lacks {value}");
        }
        for old in ["--bg:#1e1e2e", "Cascadia", "text-transform:uppercase", "3px 3px 0"] {
            assert!(!KEY_HTML.contains(old), "the window still has the old skin: {old}");
        }
    }

    // ---------- what the configuration grants each window ----------

    const CONFIG: &str = include_str!("../tauri.conf.json");
    const BUILD: &str = include_str!("../build.rs");
    const MAIN: &str = include_str!("main.rs");

    /// The permissions the capability for one window names, read from tauri.conf.json.
    fn granted(window: &str) -> Vec<String> {
        let at = CONFIG.find(&format!("\"windows\": [\"{window}\"]")).unwrap_or_else(|| panic!("no capability for {window}"));
        let rest = &CONFIG[at..];
        let from = rest.find("\"permissions\": [").expect("no permissions") + "\"permissions\": [".len();
        let list = &rest[from..from + rest[from..].find(']').unwrap()];
        list.split(',').map(|p| p.trim().trim_matches('"').to_string()).filter(|p| !p.is_empty()).collect()
    }

    #[test]
    fn the_town_page_is_granted_the_state_and_the_opening_and_nothing_else_of_the_key() {
        let page = granted("main");
        let of_the_key: Vec<&str> = page.iter().map(String::as_str).filter(|p| p.contains("key")).collect();
        assert_eq!(of_the_key, ["allow-key-state", "allow-key-open"]);
        assert!(!page.iter().any(|p| p.contains("take") || p.contains("keep") || p.contains("remove") || p.contains("close")));
    }

    #[test]
    fn the_key_window_is_granted_its_own_four_and_no_window_is_granted_a_take() {
        assert_eq!(granted("key"), ["allow-key-state", "allow-key-keep", "allow-key-remove", "allow-key-close"]);
        assert!(!CONFIG.contains("take"), "a take is granted to a window");
        assert!(!BUILD.contains("key_take") && !MAIN.contains("fn key_take") && !MAIN.contains("key_take,"), "a take is on the list");
    }

    #[test]
    fn the_closed_list_in_the_build_is_the_list_the_core_answers() {
        let listed = |text: &str, open: &str, close: &str| -> Vec<String> {
            let from = text.find(open).unwrap() + open.len();
            let list = &text[from..from + text[from..].find(close).unwrap()];
            let mut names: Vec<String> = list.split(',').map(|n| n.trim().trim_matches('"').to_string()).filter(|n| !n.is_empty()).collect();
            names.sort();
            names
        };
        let built = listed(BUILD, ".commands(&[", "]");
        let answered = listed(MAIN, "tauri::generate_handler![", "]");
        assert_eq!(built, answered);
        assert_eq!(built.len(), 15);
    }

    #[test]
    fn the_plan_status_is_asked_by_the_town_page_only_and_there_is_no_sign_in_of_hallwards_own() {
        assert!(granted("main").iter().any(|p| p == "allow-plan-status"));
        assert!(!granted("key").iter().any(|p| p.contains("plan")));
        // The page is told [answer, signed_in, ends]: 0 not installed, 1 no answer, 2 answered, 3 real work is off (ADR-0045).
        assert!(MAIN.contains("async fn plan_status() -> Result<plan::Answer, String>"), "plan_status answers with the plan::Answer shape: [answer, signed_in, ends]");
        // The person signs in inside Claude itself (the owner's ruling of 2026-12-13): no operation opens a sign-in.
        for text in [BUILD, MAIN, CONFIG] {
            assert!(!text.contains("sign_in") && !text.contains("sign-in\"") && !text.contains("allow-open-plan"), "a sign-in operation is listed");
        }
    }

    #[test]
    fn whether_real_runs_are_on_is_asked_by_the_town_page_only_and_answers_a_plain_bool() {
        assert!(granted("main").iter().any(|p| p == "allow-runs-are-on"));
        assert!(!granted("key").iter().any(|p| p.contains("runs")), "the key window may ask whether runs are on");
        assert!(BUILD.contains("\"runs_are_on\"") && MAIN.contains("fn runs_are_on(team: State<'_, Arc<Team>>) -> bool"), "the operation is not on the closed list as a plain bool");
    }

    #[test]
    fn the_daily_limit_is_asked_by_the_town_page_only() {
        assert!(granted("main").iter().any(|p| p == "allow-set-day-budget"));
        assert!(!granted("key").iter().any(|p| p.contains("budget")));
    }

    #[test]
    fn where_hallward_pauses_is_asked_by_the_town_page_only() {
        assert!(granted("main").iter().any(|p| p == "allow-set-usage-guard"));
        assert!(!granted("key").iter().any(|p| p.contains("usage")));
        assert!(BUILD.contains("\"set_usage_guard\"") && MAIN.contains("async fn set_usage_guard("), "the operation is not on the closed list");
    }

    #[test]
    fn what_one_run_may_cost_is_asked_by_the_town_page_only() {
        assert!(granted("main").iter().any(|p| p == "allow-set-run-budget"));
        assert!(BUILD.contains("\"set_run_budget\"") && MAIN.contains("async fn set_run_budget("), "the operation is not on the closed list");
    }
}
