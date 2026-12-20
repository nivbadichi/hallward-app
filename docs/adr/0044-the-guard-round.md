# ADR-0044: The guard round: more names, a look that fails closed, and no `..` in a path

**Status:** Accepted (built in `engine/src/act-guard.js`)
**Date:** 2026-12-09
**Deciders:** the lead, within [ADR-0040](0040-a-real-run-on-the-persons-own-computer.md) decision 5

## Context

A job may write only where the guard allows (ADR-0040, decision 5). Three gaps were known before any real
job runs on the owner's computer and money: names missing from the list of files a job may never write,
the moment between the guard's look at a path and the write, and links or Windows junctions that lead
out of the town. A second reading of the first fixes found five more points, which are decisions 4 to 8.

## Decisions

1. **More names.** `SETTINGS_NAMES` gains `CMakeLists.txt`, `CMakePresets.json`, `compose.override.yml`,
   `compose.override.yaml`, `docker-compose.override.yml`, `docker-compose.override.yaml`,
   `npm-shrinkwrap.json` and `mkdocs.yaml` (the names the brief listed), and two siblings found by one
   test: a tool already on the list reads the file by itself from the folder, with no flag pointing at it.
   Those are `CMakeUserPresets.json` (CMake reads it beside the presets file) and `pnpm-lock.yaml` (the one
   lock file with a plain ending that was still writable; `yarn.lock` and `bun.lock` are refused by their
   endings already). Names are stored lowercase because they are compared without case. This **extends the
   list in ADR-0040** (decision 5), whose prose list is left as it was and is now behind this one; the
   code is the list. `CMakeLists.txt` really was writable before this, because `.txt` is a plain ending.

2. **Look, then write: refuse.** The guard is a hook. It only decides; Claude Code does the write after
   the hook has ended, so the guard cannot hold the write and "decide on the real path at the moment of the
   write" is not open to it. The choice is therefore to refuse in every case it cannot prove:
   - The look used to pass when the run's own folder could not be resolved (`staysInReally` ended in
     `return true`). It now refuses. The test file's old `CWD` did not exist and relied on that pass; it is
     now a real temporary folder, and no assertion was changed. (The "not there" branch of
     `noLinksOnTheWay` passes again, as it did before this round; the second look, `staysInReally`, then decides.)
   - Nothing that passes can change the path between the look and the write: no passing act makes a link or
     a junction (`ln`, `New-Item -ItemType Junction`, `cmd /c mklink`) or moves a path (`mv`, `Move-Item`).
     Test G4 pins this; it passed before this round too.
   - What stays open, said plainly: another process outside the run (not an act of the run) could swap a
     folder for a link in that moment. The guard is a rule, not a wall (ADR-0040).

3. **Links and junctions: refuse `..`.** A link that stands in the way was already refused (a link on the
   way, a dangling link, a hard link, a real path that leaves the folder: tests R5/5 and R6/B3). The real
   gap was a link followed by `..`, for example `link/../escape.md`: `path.resolve` reads it flat as
   `escape.md` and the look passes it, while the system follows the link first and goes to the link's
   parent, outside the town. Any `..` segment in the raw target, split on `/` and `\`, is now refused
   before it is resolved (the shell's `mkdir` and `touch` use the same check). Test G3 first writes such a
   path on Linux to show the escape is real. The nearest existing parent is still resolved with its real
   path, and a junction, which Node reports as a link, goes through the same code. **A real Windows
   junction was not run**: the tests use symbolic links in the Linux container.

4. **A comma in PowerShell's `mkdir` and `md` stops.** `mkdir a,..\x` is one word to the reader and has no
   lone `..` segment, but PowerShell reads a comma as a list of paths and makes both; `md a,\x` and
   `mkdir a,/x` reach the root of the drive. Any word holding a comma after `mkdir` or `md` in PowerShell
   now stops (test G5). `touch` is not a PowerShell command that passes (it is not on PowerShell's looking
   list), so it needs no such rule there. This is read from PowerShell's argument rules and **was not run
   on Windows**.

5. **Only "not there" counts as not there.** In `staysInReally` the two places that used to pass on any
   error now pass only on `ENOENT` and `ENOTDIR`; any other error (no right to look, a loop of links)
   refuses (test G6, which shuts a folder with `chmod 0` and so is skipped if the tests ever run as root;
   in the container they run as an ordinary user and it ran). Another error in `noLinksOnTheWay` already
   refused.

6. **The path key is chosen by the tool.** `NotebookEdit` is judged on `notebook_path`, the other writing
   tools on `file_path` (or `path`). When more than one path key is present with different values the act
   stops, because the tool may use a different one than the one judged (test G7).

7. **Names are compared after a fold.** A name is compared after `.toUpperCase().toLowerCase()`, so a
   letter that Windows may read as a plain one (`ſ` as `s`, `ı` as `i`) does not get a listed name round
   the list: `taſks.json` is `tasks.json` (test G8). This is a net, not a measurement: **what Windows
   really folds was not run on Windows.**

8. **More names, deploy files.** `vercel.json`, `firebase.json`, `wrangler.json` and `docker-bake.json` join
   the list: the guard already stops `vercel`, `firebase` and `wrangler` as publishing commands, so their
   files, which a deploy reads by itself, are never written; the bake file is the sibling of the compose
   files. `wrangler.toml`, `wrangler.jsonc` and `docker-bake.hcl` have no plain ending and are refused by
   that already. Considered and left for later: `turbo.json`, `nx.json`, `lerna.json` (task runners of
   a kind not on the list yet) and `requirements.txt` (read only when a command names it).

## Consequences

- A job can no longer write the names above, and can no longer write a path that holds `..` (it can
  always name the same place without one).
- A guard started for a folder that is not there refuses every write.
- The prose list in ADR-0040 is stale; the code is the one place of the list.
- Not run on Windows: the comma rule, the fold, a real junction.
