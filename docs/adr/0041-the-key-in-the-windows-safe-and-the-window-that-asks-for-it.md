# ADR-0041: The person's key in the Windows safe, and the small window that asks for it

**Status:** Accepted (built in `app/shell/`)
**Date:** 2026-12-08
**Deciders:** the owner's ruling that the key is his own, kept in the computer's own safe, and that nothing more is asked of him inside the app; the choices below are the lead's

## Context

[ADR-0039](0039-the-app-on-the-persons-own-computer.md) decision 5 says the person types the key into a
window of the core, the core keeps it in the Windows Credential Manager, and the app shows only that it
is kept and since when. It does not say how the window is told apart from the town page, what the key
may be held in, or what is shown. This record holds those choices.

## Decisions

1. **One generic credential, one fixed name, this computer only.** `HallWard/the-persons-key`, kept with
   the "this computer" persistence (not carried to other computers by a roaming profile). Tests use names
   of their own (`HallWard/test/<what>-<process number>`), and every real-safe test sweeps away every
   entry of that form its own process made when it ends, on every path, so a test never touches the
   person's key and leaves nothing behind.
2. **The key is a type, not a string, inside the core.** It prints nothing (`Key(hidden)`), cannot be
   copied, and wipes its bytes when let go; Windows's own copy of the blob and the core's copy of the
   typed text are wiped after they are read. That is all that is wiped. The key window's page strings,
   the call between the window and the core (its request body), and any copy the page viewer makes on the
   way are not wiped, and a crash dump of either process could hold them. A refusal of a typed key says
   what is wrong and never repeats it. What the safe holds is read back under the same rules as a typed
   key, so something another program put under the app's name is not handed on.
3. **Two windows, two lists.** The town page may ask `key_state` (kept or not, and the day) and
   `key_open`. Only the key window may ask `key_keep`, `key_remove` and `key_close`. This is held twice:
   each window is granted only its own in `tauri.conf.json`, and each call checks the label of the
   window that made it. There is no operation that returns the key: reading it back (`take`) is a plain
   function inside the core. The town page learns the key window has closed by an event with no content,
   and then asks `key_state` once.
4. **The key window is the core's own page, not the town page.** A tiny local page in `app/shell/ui/`,
   under the same page policy, drawn with the city-first values the town page uses now (paper, ink, the
   sans face, the soft lift, the dark-amber focus ring, sentence-case buttons). It shares the town page's
   origin, so its script uses no storage and no channel between pages. Closing it leaves the town open
   (only the town window ends the program). It refuses a pasted key with a line break inside, which a
   text field would otherwise join without a word.
5. **The day is the person's own.** The safe's own "written" time, shown as the day on this computer's
   clock (its time zone and summer time at that moment), through the Windows time calls (one more feature
   of the crate already there; no package, `Cargo.lock` unchanged). If Windows will not convert it the
   UTC day is shown.
6. **Remove asks nothing more.** One click removes the key. It can be undone by pasting the key again, and
   the owner ruled that nothing more is asked of him inside the app.
7. **A keep that does not read back is an error.** After a keep the core reads the key back and compares
   it; if it is not there, or is not the same, the person is told in plain words and the field stays empty
   to be pasted again. The real safe has been seen, a few times in many runs, to lose a write that was
   made while other programs were writing to it; the cause is not known.
8. **The hand-over is a function, wired in [ADR-0042](0042-the-app-hands-the-key-to-the-gatekeeper-built-and-switched-off.md).**
   `keywin::key_for_the_gatekeeper` returns the key in memory for the team start. The team start calls it
   only when real runs are switched on, which they never are in the release build.

## Consequences

- No new package: `windows-sys` gains two features of its own (credentials, time); `Cargo.lock` is
  byte-identical.
- The town page gains one corner tool ("Key") and a way to learn "kept or not". It never sees, sends or
  stores the key.
- Known and left: the key is in the key window's page while the person types it, and the page strings and
  the call to the core are not wiped (decision 2). The field is emptied the moment Save is pressed.
- Known and left: any program run as the same Windows user can read or replace the key in the safe, and
  the runs the app starts for the team are such programs (ADR-0039 decision 6: no sandbox on Windows). "No
  run is handed the key" is a rule of the app, not a wall.
- Not proven by a unit test: what the page viewer's own folder holds after a real save. It is checked on
  the walk with `node app/shell/check-key-not-in-viewer-files.mjs <the made-up key>`.
