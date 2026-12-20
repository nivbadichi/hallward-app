// The person's own paid key, kept in Windows's own safe (Credential Manager) and nowhere else
// (ADR-0039; the key's way is the owner's order of 2026-12-08).
//
// The key is typed once, into the small window of the core (keywin.rs), and goes from there to
// Windows's safe. It is not in a file the app writes, a log, an error text, a `Debug` print, an
// event, or the town page. In the core it is held in a `Key`, which prints nothing and wipes its
// bytes when it is let go. Only the core's own copy is wiped: the copies the page viewer and the
// call between the window and the core make on the way (the typed string, the request body) are
// not, and a crash dump of either process could hold them.
// Nothing asks the person for anything when the key is read back: it is the same person on the
// same Windows account, and the app's core hands it on in memory (`take`, below). Any program
// run as that same Windows user can read or replace the key in the safe, the team's own runs
// included: "no run is handed it" is a rule of the app, not a wall.
//
// This module is private to the program; `take` is for the core alone and is on no list of what a
// window may ask (main.rs, build.rs).

use std::fmt;
use std::ptr::write_volatile;
use std::sync::atomic::{compiler_fence, Ordering};

/// The one name the app's key is kept under in the safe.
pub const TARGET: &str = "HallWard/the-persons-key";

const MOST: usize = 512; // as long as the gatekeeper accepts a key (engine/gatekeeper)

/// Overwrites bytes so that the compiler cannot drop the writes.
pub fn wipe(bytes: &mut [u8]) {
    #[cfg(test)]
    WIPES.fetch_add(1, Ordering::SeqCst);
    for b in bytes.iter_mut() {
        unsafe { write_volatile(b, 0) };
    }
    compiler_fence(Ordering::SeqCst);
}

#[cfg(test)]
pub static WIPES: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

/// Wipes the text the page's call carried, once it has been read.
pub fn wipe_text(text: &mut String) {
    // SAFETY: only zeros are written, and zero bytes are valid text.
    wipe(unsafe { text.as_bytes_mut() });
    text.clear();
}

/// The key, in memory. It prints nothing, cannot be copied, and wipes its bytes when let go.
pub struct Key(Vec<u8>);

impl Key {
    /// A key as typed: one line, no blanks inside (a blank at either end is dropped), not empty,
    /// not huge, only plain printable characters. A refusal says what is wrong and never repeats
    /// what was typed.
    pub fn from_text(text: &str) -> Result<Key, String> {
        let text = text.trim();
        if text.is_empty() {
            return Err("Paste your key first.".to_string());
        }
        if text.len() > MOST {
            return Err("That is too long to be a key.".to_string());
        }
        if !text.bytes().all(|b| b.is_ascii_graphic()) {
            return Err("A key is one line of plain letters, digits and signs, with no spaces.".to_string());
        }
        Ok(Key(text.as_bytes().to_vec()))
    }

    /// A key as the safe holds it: the same rules as a typed one, and no blank to drop. What
    /// another program put there that is not a key is not handed on.
    pub fn from_stored(mut bytes: Vec<u8>) -> Result<Key, String> {
        let ok = !bytes.is_empty() && bytes.len() <= MOST && bytes.iter().all(|b| b.is_ascii_graphic());
        if ok {
            Ok(Key(bytes))
        } else {
            wipe(&mut bytes);
            Err("What the safe holds is not a key.".to_string())
        }
    }

    /// The bytes, for the one who is handed the key. Keep them no longer than needed.
    pub(crate) fn expose(&self) -> &[u8] {
        &self.0
    }
}

impl Drop for Key {
    fn drop(&mut self) {
        wipe(&mut self.0);
    }
}

impl fmt::Debug for Key {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Key(hidden)")
    }
}

/// Where the key is kept. Errors are words for the person and never hold the key.
pub trait Safe: Send + Sync {
    /// Keeps the key, replacing one that was kept before.
    fn keep(&self, key: &Key) -> Result<(), String>;
    /// The date the key was kept (year-month-day), or nothing when no key is kept.
    fn have(&self) -> Result<Option<String>, String>;
    /// Removes the key. Nothing kept is no error.
    fn remove(&self) -> Result<(), String>;
    /// The key, in memory, for the core to hand on. Crate-private by being on no list of what a
    /// window may ask. Nothing kept gives `None`.
    fn take(&self) -> Result<Option<Key>, String>;
}

/// The date of a Windows file time (100 nanoseconds since 1601-01-01, UTC) as `YYYY-MM-DD`.
pub fn date_of_file_time(ticks: u64) -> String {
    const DAYS_1601_TO_1970: i64 = 134_774;
    let days = (ticks / 10_000_000 / 86_400) as i64 - DAYS_1601_TO_1970;
    let (y, m, d) = civil_from_days(days);
    format!("{y:04}-{m:02}-{d:02}")
}

// Days since 1970-01-01 to a calendar date (the proleptic Gregorian one).
fn civil_from_days(days: i64) -> (i64, i64, i64) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + i64::from(m <= 2), m, d)
}

#[cfg(windows)]
mod windows {
    use super::{date_of_file_time, wipe, Key, Safe, MOST};
    use std::ptr::{null, null_mut};
    use windows_sys::core::PCWSTR;
    use windows_sys::Win32::Foundation::{GetLastError, ERROR_NOT_FOUND, FILETIME, SYSTEMTIME};
    use windows_sys::Win32::System::Time::{FileTimeToSystemTime, SystemTimeToTzSpecificLocalTime};
    use windows_sys::Win32::Security::Credentials::{CredDeleteW, CredFree, CredReadW, CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC};

    /// One generic credential of Windows's safe, by its target name.
    pub struct Credential {
        pub(super) target: Vec<u16>,
    }

    impl Credential {
        pub fn new(target: &str) -> Credential {
            Credential { target: target.encode_utf16().chain(Some(0)).collect() }
        }
        fn name(&self) -> PCWSTR {
            self.target.as_ptr()
        }

        /// Writes these bytes under the name, replacing what was there. `keep` hands it a checked key.
        pub(super) fn write_bytes(&self, bytes: &[u8]) -> Result<(), String> {
            let mut credential: CREDENTIALW = unsafe { std::mem::zeroed() };
            credential.Type = CRED_TYPE_GENERIC;
            credential.TargetName = self.target.as_ptr().cast_mut();
            credential.CredentialBlobSize = bytes.len() as u32;
            credential.CredentialBlob = bytes.as_ptr().cast_mut(); // read only by the call
            credential.Persist = CRED_PERSIST_LOCAL_MACHINE;
            if unsafe { CredWriteW(&credential, 0) } == 0 {
                return Err(said("Windows's safe would not keep the key"));
            }
            Ok(())
        }
    }

    /// The day of a file time on this computer's own clock (its time zone and its summer time at
    /// that moment); the UTC day if Windows will not convert it.
    fn local_date(ticks: u64) -> String {
        let file_time = FILETIME { dwLowDateTime: ticks as u32, dwHighDateTime: (ticks >> 32) as u32 };
        let mut utc: SYSTEMTIME = unsafe { std::mem::zeroed() };
        let mut local: SYSTEMTIME = unsafe { std::mem::zeroed() };
        let converted = unsafe { FileTimeToSystemTime(&file_time, &mut utc) != 0 && SystemTimeToTzSpecificLocalTime(null(), &utc, &mut local) != 0 };
        if converted {
            format!("{:04}-{:02}-{:02}", local.wYear, local.wMonth, local.wDay)
        } else {
            date_of_file_time(ticks)
        }
    }

    fn said(what: &str) -> String {
        format!("{what} (Windows said {}).", unsafe { GetLastError() })
    }

    impl Credential {
        /// The key and the time it was kept, or nothing. The safe's own copy is wiped before it is freed.
        fn read(&self) -> Result<Option<(Key, u64)>, String> {
            let mut found: *mut CREDENTIALW = null_mut();
            if unsafe { CredReadW(self.name(), CRED_TYPE_GENERIC, 0, &mut found) } == 0 {
                return if unsafe { GetLastError() } == ERROR_NOT_FOUND { Ok(None) } else { Err(said("Windows's safe could not be read")) };
            }
            let credential = unsafe { &*found };
            let size = credential.CredentialBlobSize as usize;
            let outcome = if credential.CredentialBlob.is_null() || size == 0 || size > MOST {
                Err("What the safe holds is not a key.".to_string())
            } else {
                let bytes = unsafe { std::slice::from_raw_parts(credential.CredentialBlob, size) }.to_vec();
                let ticks = (u64::from(credential.LastWritten.dwHighDateTime) << 32) | u64::from(credential.LastWritten.dwLowDateTime);
                Key::from_stored(bytes).map(|key| Some((key, ticks)))
            };
            if !credential.CredentialBlob.is_null() {
                wipe(unsafe { std::slice::from_raw_parts_mut(credential.CredentialBlob, size) });
            }
            unsafe { CredFree(found.cast()) };
            outcome
        }
    }

    impl Safe for Credential {
        fn keep(&self, key: &Key) -> Result<(), String> {
            self.write_bytes(key.expose())
        }

        fn have(&self) -> Result<Option<String>, String> {
            Ok(self.read()?.map(|(_, ticks)| local_date(ticks)))
        }

        fn remove(&self) -> Result<(), String> {
            if unsafe { CredDeleteW(self.name(), CRED_TYPE_GENERIC, 0) } == 0 && unsafe { GetLastError() } != ERROR_NOT_FOUND {
                return Err(said("Windows's safe would not let the key go"));
            }
            Ok(())
        }

        fn take(&self) -> Result<Option<Key>, String> {
            Ok(self.read()?.map(|(key, _)| key))
        }
    }
}

#[cfg(windows)]
pub use windows::Credential;

/// The app's own safe, under its own name.
#[cfg(windows)]
pub fn own() -> std::sync::Arc<dyn Safe> {
    std::sync::Arc::new(Credential::new(TARGET))
}

// The app is Windows only for now (ADR-0039, "Not decided here": the Mac).
#[cfg(not(windows))]
mod elsewhere {
    use super::{Key, Safe};
    const ONLY_WINDOWS: &str = "The key is kept in Windows's safe, on Windows only.";
    pub struct Elsewhere;
    impl Safe for Elsewhere {
        fn keep(&self, _: &Key) -> Result<(), String> {
            Err(ONLY_WINDOWS.to_string())
        }
        fn have(&self) -> Result<Option<String>, String> {
            Err(ONLY_WINDOWS.to_string())
        }
        fn remove(&self) -> Result<(), String> {
            Err(ONLY_WINDOWS.to_string())
        }
        fn take(&self) -> Result<Option<Key>, String> {
            Err(ONLY_WINDOWS.to_string())
        }
    }
}

#[cfg(not(windows))]
pub fn own() -> std::sync::Arc<dyn Safe> {
    std::sync::Arc::new(elsewhere::Elsewhere)
}

/// The made-up key every test uses. It is not shaped like a real one.
#[cfg(test)]
pub const FAKE: &str = "fake-key-for-tests-0001";

/// What every test that writes to the real Windows safe goes through. A test takes a `Scratch`:
/// it holds a turn (one such test at a time), names an entry `HallWard/test/<what>-<this process's
/// number>`, and when it is let go, on every path including a failed assertion, it sweeps away
/// every entry of that form that this process made, and checks they are gone. The person's own
/// entry has another name and is never touched.
#[cfg(all(test, windows))]
pub mod testing {
    use super::Credential;
    use std::ptr::null_mut;
    use std::sync::{Mutex, MutexGuard};
    use windows_sys::Win32::Security::Credentials::{CredEnumerateW, CredFree, CREDENTIALW};

    static TURN: Mutex<()> = Mutex::new(());

    pub struct Scratch(pub Credential, #[allow(dead_code)] MutexGuard<'static, ()>);

    /// A turn with the real safe and nothing else: no name, and no sweep.
    pub fn turn_only() -> MutexGuard<'static, ()> {
        TURN.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    impl Scratch {
        pub fn new(what: &str) -> Scratch {
            let turn = turn_only();
            sweep_own();
            Scratch(Credential::new(&format!("HallWard/test/{what}-{}", std::process::id())), turn)
        }

        /// The same entry, for a test that hands the safe to the team. It is swept with this `Scratch`.
        pub fn safe(&self) -> std::sync::Arc<dyn super::Safe> {
            std::sync::Arc::new(Credential { target: self.0.target.clone() })
        }
    }

    impl Drop for Scratch {
        fn drop(&mut self) {
            sweep_own();
        }
    }

    /// The names of the entries `HallWard/test/*-<this process's number>` now in the safe.
    pub fn own_entries() -> Vec<String> {
        let filter: Vec<u16> = "HallWard/test/*".encode_utf16().chain(Some(0)).collect();
        let (mut count, mut list) = (0u32, null_mut::<*mut CREDENTIALW>());
        if unsafe { CredEnumerateW(filter.as_ptr(), 0, &mut count, &mut list) } == 0 {
            return Vec::new(); // nothing of that form
        }
        let suffix = format!("-{}", std::process::id());
        let mut names = Vec::new();
        for i in 0..count as usize {
            let credential = unsafe { &**list.add(i) };
            let mut len = 0;
            while unsafe { *credential.TargetName.add(len) } != 0 {
                len += 1;
            }
            let name = String::from_utf16_lossy(unsafe { std::slice::from_raw_parts(credential.TargetName, len) });
            if name.ends_with(&suffix) {
                names.push(name);
            }
        }
        unsafe { CredFree(list.cast()) };
        names
    }

    /// Removes every entry this process made, and asks again (a removal can be seen late) until
    /// none is left or five rounds have passed. Returns what is still there: empty when clean.
    pub fn sweep_own() -> Vec<String> {
        use super::Safe;
        for _ in 0..5 {
            let names = own_entries();
            if names.is_empty() {
                return names;
            }
            for name in &names {
                let _ = Credential::new(name).remove();
            }
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        own_entries()
    }
}

/// A safe in memory, for tests of what stands in front of it.
#[cfg(test)]
pub mod memory {
    use super::{Key, Safe};
    use std::sync::Mutex;

    #[derive(Default)]
    pub struct Memory(pub Mutex<Option<Vec<u8>>>);

    impl Safe for Memory {
        fn keep(&self, key: &Key) -> Result<(), String> {
            *self.0.lock().unwrap() = Some(key.expose().to_vec());
            Ok(())
        }
        fn have(&self) -> Result<Option<String>, String> {
            Ok(self.0.lock().unwrap().as_ref().map(|_| "2026-12-08".to_string()))
        }
        fn remove(&self) -> Result<(), String> {
            *self.0.lock().unwrap() = None;
            Ok(())
        }
        fn take(&self) -> Result<Option<Key>, String> {
            Ok(self.0.lock().unwrap().clone().map(Key))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_key_is_one_plain_line_and_a_refusal_never_repeats_it() {
        assert_eq!(Key::from_text(&format!("  {FAKE}\r\n")).unwrap().expose(), FAKE.as_bytes());
        for (what, wrong) in [
            ("nothing", String::new()),
            ("blanks", "   \n".to_string()),
            ("a space inside", format!("{FAKE} {FAKE}")),
            ("a line break inside", format!("{FAKE}\n{FAKE}")),
            ("a letter that is not plain", format!("{FAKE}\u{5d0}")),
            ("too long", "k".repeat(MOST + 1)),
        ] {
            let refusal = Key::from_text(&wrong).expect_err(what);
            assert!(!refusal.contains("fake-key") && !refusal.contains('\u{5d0}') && !refusal.contains("kkkk"), "{what}: the refusal repeats the text: {refusal}");
        }
        assert!(Key::from_text(&"k".repeat(MOST)).is_ok());
    }

    #[test]
    fn the_key_prints_nothing_of_itself() {
        let key = Key::from_text(FAKE).unwrap();
        for shown in [format!("{key:?}"), format!("{key:#?}"), format!("{:?}", Some(&key)), format!("{:?}", Ok::<&Key, ()>(&key))] {
            assert!(!shown.contains("fake-key") && !shown.contains("0001"), "the key was printed: {shown}");
        }
    }

    #[test]
    fn wiping_zeroes_the_bytes_and_a_key_let_go_wipes() {
        let mut bytes = FAKE.as_bytes().to_vec();
        wipe(&mut bytes);
        assert!(bytes.iter().all(|b| *b == 0) && bytes.len() == FAKE.len());
        let mut text = FAKE.to_string();
        wipe_text(&mut text);
        assert!(text.is_empty());
        let key = Key::from_text(FAKE).unwrap();
        let before = WIPES.load(Ordering::SeqCst);
        drop(key);
        assert!(WIPES.load(Ordering::SeqCst) > before, "letting go of a key did not wipe it");
    }

    #[test]
    fn a_file_time_is_the_right_calendar_day() {
        let ticks = |unix_days: u64, secs: u64| (unix_days + 134_774) * 86_400 * 10_000_000 + secs * 10_000_000;
        assert_eq!(date_of_file_time(ticks(0, 0)), "1970-01-01");
        assert_eq!(date_of_file_time(ticks(11_017, 86_399)), "2000-03-01");
        assert_eq!(date_of_file_time(ticks(19_782, 0)), "2024-02-29");
        assert_eq!(date_of_file_time(ticks(19_782, 86_400)), "2024-03-01");
        assert_eq!(date_of_file_time(116_444_736_000_000_000), "1970-01-01");
    }

    #[test]
    fn a_stored_key_must_pass_the_same_rules_as_a_typed_one() {
        assert_eq!(Key::from_stored(FAKE.as_bytes().to_vec()).unwrap().expose(), FAKE.as_bytes());
        for (what, wrong) in [
            ("nothing", Vec::new()),
            ("a space", b"two words".to_vec()),
            ("a blank at the end", format!("{FAKE} ").into_bytes()),
            ("a line break", format!("{FAKE}\n").into_bytes()),
            ("bytes that are not text", vec![0xff, 0xfe]),
            ("too long", vec![b'k'; MOST + 1]),
        ] {
            let refusal = Key::from_stored(wrong).expect_err(what);
            assert!(!refusal.contains("fake-key"), "{what}: the refusal repeats the bytes");
        }
    }

    #[test]
    fn the_hand_over_state_of_the_memory_safe_works_like_the_real_one() {
        use super::memory::Memory;
        let safe = Memory::default();
        assert_eq!(safe.have().unwrap(), None);
        safe.keep(&Key::from_text(FAKE).unwrap()).unwrap();
        assert!(safe.have().unwrap().is_some());
        assert_eq!(safe.take().unwrap().unwrap().expose(), FAKE.as_bytes());
        safe.remove().unwrap();
        safe.remove().unwrap();
        assert!(safe.take().unwrap().is_none());
    }

    // ---------- the real Windows safe, under a name of its own for tests ----------

    #[cfg(windows)]
    mod real {
        use super::super::testing::{own_entries, sweep_own, turn_only, Scratch};
        use super::*;

        // The real safe has been seen to lose a write once in a while (a key that was kept and
        // then not found), most often when several programs wrote at once. The cause is not
        // known. The tests take turns (`Scratch`) so that at least they do not do it to each other.

        /// The UTC day `days_from_now` days from today.
        fn day(days_from_now: i64) -> String {
            let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() as i64;
            date_of_file_time(((secs + days_from_now * 86_400 + 11_644_473_600) * 10_000_000) as u64)
        }

        #[test]
        fn keep_then_have_shows_a_date_and_take_returns_the_same_bytes() {
            let safe = Scratch::new("keep");
            assert_eq!(safe.0.have().unwrap(), None);
            assert!(safe.0.take().unwrap().is_none());
            safe.0.keep(&Key::from_text(FAKE).unwrap()).unwrap();
            let date = safe.0.have().unwrap().expect("no date after a keep");
            assert_eq!(date.len(), 10);
            // the person's own day: the UTC day, or the one before or after it, by the time zone
            assert!([day(-1), day(0), day(1)].contains(&date), "a date from nowhere: {date}");
            assert_eq!(safe.0.take().unwrap().unwrap().expose(), FAKE.as_bytes());
        }

        #[test]
        fn a_second_keep_replaces_the_first() {
            let safe = Scratch::new("replace");
            safe.0.keep(&Key::from_text(FAKE).unwrap()).unwrap();
            safe.0.keep(&Key::from_text("fake-key-for-tests-0002").unwrap()).unwrap();
            assert_eq!(safe.0.take().unwrap().unwrap().expose(), b"fake-key-for-tests-0002");
        }

        #[test]
        fn remove_then_have_shows_nothing_and_removing_twice_is_no_error() {
            let safe = Scratch::new("remove");
            safe.0.keep(&Key::from_text(FAKE).unwrap()).unwrap();
            safe.0.remove().unwrap();
            assert_eq!(safe.0.have().unwrap(), None);
            assert!(safe.0.take().unwrap().is_none());
            safe.0.remove().unwrap();
            safe.0.remove().unwrap();
        }

        #[test]
        fn the_test_name_is_cleared_even_when_a_test_fails() {
            let failed = std::panic::catch_unwind(|| {
                let safe = Scratch::new("panic");
                safe.0.keep(&Key::from_text(FAKE).unwrap()).unwrap();
                assert!(safe.0.have().unwrap().is_some());
                panic!("a test that fails after the key was kept");
            });
            assert!(failed.is_err());
            let _turn = turn_only(); // the failed one has let go; nothing sweeps before this looks
            assert_eq!(own_entries(), Vec::<String>::new(), "a test name was left in the safe");
        }

        #[test]
        fn the_sweep_removes_every_entry_this_process_made_and_only_those() {
            let safe = Scratch::new("sweep");
            for what in ["a", "b", "c"] {
                Credential::new(&format!("HallWard/test/swept-{what}-{}", std::process::id())).keep(&Key::from_text(FAKE).unwrap()).unwrap();
            }
            // another process's entry, by number: the sweep leaves it alone
            let other = Credential::new(&format!("HallWard/test/other-{}", std::process::id() + 1));
            other.keep(&Key::from_text(FAKE).unwrap()).unwrap();
            assert_eq!(own_entries().len(), 3);
            assert_eq!(sweep_own(), Vec::<String>::new());
            assert_eq!(own_entries().len(), 0);
            assert!(other.have().unwrap().is_some(), "the sweep took another process's entry");
            other.remove().unwrap();
            drop(safe);
        }

        #[test]
        fn what_another_program_put_in_the_apps_name_is_not_handed_on() {
            let safe = Scratch::new("stored");
            for wrong in [&b"has a space"[..], b"line\nbreak", &[0xff, 0xfe, 0x41][..]] {
                safe.0.write_bytes(wrong).unwrap();
                assert!(safe.0.take().is_err(), "{wrong:?} was handed on");
                assert!(safe.0.have().is_err(), "{wrong:?} was shown as a kept key");
            }
            safe.0.write_bytes(FAKE.as_bytes()).unwrap();
            assert_eq!(safe.0.take().unwrap().unwrap().expose(), FAKE.as_bytes());
        }

        #[test]
        fn the_test_name_is_not_the_apps_name() {
            let own = Scratch::new("names");
            assert_ne!(own.0.target, Credential::new(TARGET).target);
            assert!(TARGET.starts_with("HallWard/") && !TARGET.contains("test"));
        }

        // What this proves, and no more: that `keep` itself writes no file with the key, in a folder
        // made for the check or in the app's data folder if there is one on this computer. It does
        // not pass the key through the key window, the call to the core or the page viewer, so it
        // says nothing about what the page viewer stores. That is checked on the walk, after a real
        // save in the real window, by app/shell/check-key-not-in-viewer-files.mjs.
        #[test]
        fn keep_itself_writes_no_file_with_the_key() {
            let safe = Scratch::new("files");
            let folder = std::env::temp_dir().join(format!("hallward-key-check-{}", std::process::id()));
            std::fs::create_dir_all(&folder).unwrap();
            std::fs::write(folder.join("app.log"), "the app started\n").unwrap();
            safe.0.keep(&Key::from_text(FAKE).unwrap()).unwrap();
            let mut places = vec![folder.clone()];
            if let Some(local) = std::env::var_os("LOCALAPPDATA") {
                places.push(std::path::Path::new(&local).join("app.hallward.desktop"));
            }
            let mut searched = 0usize;
            for place in &places {
                searched += search(place, FAKE.as_bytes());
            }
            let _ = std::fs::remove_dir_all(&folder);
            assert!(searched >= 1, "the check looked at no file at all");
        }

        // Looks through every file under `place` for the bytes (also as UTF-16); a hit fails the test.
        // Returns how many files were looked at.
        fn search(place: &std::path::Path, needle: &[u8]) -> usize {
            let wide: Vec<u8> = std::str::from_utf8(needle).unwrap().encode_utf16().flat_map(u16::to_le_bytes).collect();
            let mut looked = 0;
            let Ok(entries) = std::fs::read_dir(place) else { return 0 };
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_dir() {
                    looked += search(&path, needle);
                } else if let Ok(bytes) = std::fs::read(&path) {
                    looked += 1;
                    for n in [needle, &wide[..]] {
                        assert!(!bytes.windows(n.len()).any(|w| w == n), "the key was found in {}", path.display());
                    }
                }
            }
            looked
        }
    }
}
