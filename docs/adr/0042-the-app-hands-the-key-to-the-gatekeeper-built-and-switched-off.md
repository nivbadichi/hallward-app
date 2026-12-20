# ADR-0042: The app hands the key to the gatekeeper and tells the door, built and switched off

**Status:** Accepted (built in `app/shell/`; switched off in every build the owner can run)
**Date:** 2026-12-08
**Since 2026-12-09:** a real job runs on the person's own Claude plan ([ADR-0045](0045-a-real-job-runs-on-the-persons-own-claude-plan.md)); handing a key to the gatekeeper is the second way, used only when the plan way is off.
**Deciders:** the lead, within [ADR-0039](0039-the-app-on-the-persons-own-computer.md) decisions 5 to 7,
[ADR-0040](0040-a-real-run-on-the-persons-own-computer.md) and [ADR-0041](0041-the-key-in-the-windows-safe-and-the-window-that-asks-for-it.md)

## Context

The owner's key is kept in the Windows safe (ADR-0041). A real run can happen only through a local
gatekeeper that holds it (ADR-0040). Nothing connected the two: `key_for_the_gatekeeper` was called by
nothing, and the door was started without `--own-computer`. This piece connects them so that his first
real task needs no more building, and keeps them switched off: opening the app must still start no
gatekeeper, no Claude, and spend nothing.

## Decisions

1. **One module, `gate.rs`, and one place that decides.** When real runs are on and a key is kept, the
   core makes a launch secret (the same 32 random bytes from Windows as the door's token, 64 hex
   characters, a new one at each launch, never the token), starts `engine/gatekeeper/gatekeeper.js
   --own-computer` in the same Windows group as the door, hands it two lines on its standard input (`key
   <key>` and `secret <secret>`), reads `HALLWARD_GATEKEEPER_PORT=<n>`, starts the door with
   `--own-computer --work <folder> --claude <command>`, hands the door `gatekeeper http://127.0.0.1:<n>
   <secret>` on its standard input, and goes on only when the door says `HALLWARD_GATEKEEPER=taken`. If
   any step fails the team is down with a sentence that says so, and dropping the group ends everything
   started. The gatekeeper is kept in the core from the moment it starts, before the door does, so a key
   removed while the team is still starting ends it (decision 5), and the core records when the
   gatekeeper's process has ended by itself, so "a gatekeeper holds the key" is never claimed of a dead one.
   When the door ends, for any reason, the core ends the gatekeeper too, and it says a gatekeeper holds
   the key only while the team is up.
2. **The key and the secret travel on standard input only.** The key is in the core's memory for the
   length of one write; the bytes written are wiped, and the `Key` wipes itself when let go. The secret is
   in no file, no log, no command line, and no page operation returns it. In the core it is one text
   built in room reserved once (it never grows, so no smaller copy is left behind; the 32 random bytes
   are wiped as soon as they are written out), and one text for the line handed to the door, built the
   same way; both are wiped once written or let go. Not wiped: what the operating system copies while
   the pipes carry it, and the copy each real Claude run holds in its environment (see below). It is not out of every environment: see the
   consequences. The gatekeeper's input stays
   open for its whole life: it closes when that input ends, and Windows ends it with the group if the core
   goes first. The gatekeeper is started with the three settings it refuses in this mode removed from its
   surroundings.
3. **Off means off, in every build.** The switch (`gate::switch`) is nothing in every build, debug and
   release: it reads no environment variable and no file (the first version of this piece read one in a
   debug build, which could have named the real Claude and read the owner's real key; that was taken out
   after the second reading, and a test sets that variable to the real program's usual place and holds
   that nothing reads it). The code is built and linked but cannot be reached. With it off the safe is not
   even read, the door's words are exactly what they were, and the folder for real runs is not made. Only
   the app's own tests switch real runs on, by calling `Team::start_with` themselves with the repository's
   stand-in for Claude and a made-up key in a `HallWard/test/...` entry of the safe. There is no page
   operation, grant or setting for it (a test reads `main.rs`, `build.rs` and `tauri.conf.json` for
   that). The owner's own switch comes with the piece in which he asks for his first real task; it is not
   decided here.
4. **The work folder** is `real-work` under the app's own data folder, beside the towns and never inside
   one, made by the core only when real runs are on. It is never the repository and never his home folder,
   and the app never deletes it.
5. **A key removed ends the gatekeeper.** When the key window removes the key, the core closes the
   gatekeeper's input, the way it was built to be ended; nothing is force-stopped. This holds while the
   team is still starting too: a key removed then ends the gatekeeper, or, if it was removed before the
   gatekeeper was kept, none is kept and the team goes on without real runs. The door keeps the name it was
   given until the app opens again. A new real job asked for after that is refused at the door, which asks
   the gatekeeper whether it holds a key, and nothing is charged; only a run already going when the
   gatekeeper ends is charged the whole dollar, by the engine's rule for a run that did not finish
   (ADR-0040). A key saved while real runs are on is taken up at
   the next start of the app; doing it live was not small, because the door takes the gatekeeper once in its
   life.
6. **`key_state` is unchanged.** It still answers kept or not, and the day. The page and the key window read
   it as that pair and there is no new screen in this piece. Whether a gatekeeper holds the key now is a
   question the core can answer for itself (`Team::gatekeeper_holds_key`), true only in the switched-on
   path, and no page operation reports it. A piece that needs the page to show it adds the field then.

## Consequences

- No new package, no new operation on the page's list (still ten), `Cargo.lock` byte-identical, nothing
  under `engine/` or `door/` touched.
- The switched-on path is proved only with the stand-in for Claude, a made-up key in a `HallWard/test/...`
  safe entry that the test sweeps, and the real gatekeeper and door; the tests that start them are the
  ignored ones, run on GitHub's Windows machine, never by hand on the owner's computer.
- Known and left: while real runs are on, the key is held by the gatekeeper's process (as ADR-0040 says),
  and any program run as the same Windows user can read the safe (ADR-0041). The key is in no argument,
  environment variable, file or log.
- **The launch secret is in the environment of each real Claude run**, as ADR-0040 built it (it is the
  run's `ANTHROPIC_API_KEY`, `engine/src/body-claude.js`). Those runs are not walled off, so anything a run
  starts as the same user can read it and spend through the gatekeeper outside the run's own accounting
  for as long as the app lives. It is also in the memory of the core (wiped once written, as decision 2 says), the door and the
  gatekeeper. An earlier version of this record said the environment of nothing; that was wrong.
- If the gatekeeper fails to start, or the door does not take it, the whole team stays down, stand-in work
  included, and the sentence says so and does not promise that opening the app again helps. Falling back
  to a team without real runs, and saying so, was not built.
- Not decided here: the owner's switch and its words, a real first task (piece 8), and what the page shows
  of a gatekeeper that holds the key.

## To be decided before the owner's switch (piece 8)

1. **The launch secret in a run's environment:** a secret per run (the gatekeeper then accepts only the
   secret of a run that is going), or a cap on what one secret may spend at the gatekeeper. Today one
   shared secret serves every run.
2. **A failed gatekeeper:** keep the whole team down (as now), or fall back to the team without real runs
   and say so in plain words.
