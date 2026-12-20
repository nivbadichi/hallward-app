# ADR-0013: The town's data store is Node's own SQLite, copied in with the old queue and its tests

**Status:** Accepted
**Date:** 2026-11-27
**Deciders:** the lead of slice 2a, from the owner's approved design (engine note sections 5, 6 and 10) and plan (slice 2a)

## Context

- The design keeps two parts of the old gateway: the store with numbered migrations (67 lines) and the
  job queue with leases, retries after 1, 5 and 25 minutes, no duplicates, one job per agent and recovery
  (99 lines, 12 tests). They are the engine's requirement E4 (work survives a restart) already written.
- The engine has no dependencies and must keep none. A store that needs a downloaded package could not be taken.
- The old `gateway/` folder is never edited: kept parts are copied into `engine/` with their tests.

## What was checked first

- The old store reaches SQLite through `node:sqlite`, which is part of Node. Nothing is downloaded.
- Node's own page for 24.22.3 (the version the workbench pins) marks the module "Stability: 1.2, Release
  candidate". Inside the sealed container, loading it and opening a database printed no warning and
  needed no flag; the SQLite inside it is 3.54.1.
- Seen in search only, not read: the change that made it a release candidate and removed the warning
  landed in Node 25.7 and was brought to the 24 line; newer Node pages call the class `Database` and keep
  `DatabaseSync` as an older name.

## Decision

1. **`engine/src/store.js` is a copy of `gateway/engine/db.js`, and `engine/src/jobs.js` a copy of
   `gateway/engine/jobs.js`.** The 12 tests are copied to `engine/test/store-and-queue.test.js`. What each
   asserts is unchanged; only the setup differs (the two files are read from the engine, and the queue is
   told that the tests' made-up kinds `k`, `triage` and `post` are kinds).
2. **Tables change only through numbered migrations**, counted in the file itself (`PRAGMA user_version`).
   A shipped migration is never edited. Step 1 is the old gateway's, byte for byte. Step 2 makes the
   database itself hold "one event per source and key" (from the old branch `operator/engine-events`).
   Step 3 gives a job the name of the trigger that made it. No table was added, so the old test that
   lists the tables still holds as written.
3. **A data file from a newer engine is refused**, not guessed at.
4. **Every write starts with `BEGIN IMMEDIATE`**, with a wait of five seconds for another writer
   (SQLite's page on transactions, section 2.2: the wait then happens at the start and never in the
   middle). Write-ahead logging stays on for a file, as in the old store.
5. **Work inside work is one piece.** `tx()` joins a transaction that is already open, so a whole event
   with its jobs can be written together or not at all (ADR-0015).
6. **The queue refuses a kind of job that is not in the engine's table** (`job-kinds.js`). The four
   things that are never a job (`delete`, `move_money`, `change_security`, `lift_freeze`) are named in
   code, so the refusal can say why. A job row has no place to store a level: the level is read from the
   table in code each time it is needed.

## What was weighed

| Option | Why not |
|---|---|
| A downloaded SQLite package | A dependency, a download and a build step; the engine keeps none |
| Plain files for jobs (one file per job, or one growing file) | Leases, "one job per agent" and "no duplicates" would have to be rebuilt by hand, and the tested code thrown away |
| Importing the gateway's files in place | The engine would depend on a folder that is frozen and will be removed one day |

## What it costs

- The module is a release candidate, not yet stable: a later Node may rename things. One file
  (`store.js`) touches it, and the workbench pins the Node version.
- The old and the new copy can drift. The old one is frozen, so only the engine's copy changes from now.
- One machine only: a single file with one writer at a time. Looked at again when more than one machine runs jobs.

## Undo

Revert the commit. No data file exists outside a test's throwaway folder.
