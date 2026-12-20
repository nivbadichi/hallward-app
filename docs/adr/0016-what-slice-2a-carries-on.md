# ADR-0016: The change log stays in the town's `registry/` folder for now, and what happens to queued work when an agent changes

**Status:** Accepted. It keeps ADR-0012 as it stands and names when it is looked at again.
**Date:** 2026-11-27
**Deciders:** the lead of slice 2a

## Context

Slice 1c carried four points to the slice that brings the store:
1. the lock against two operations at once (ADR-0010);
2. moving the change log into the store, row by row (ADR-0012);
3. whatever creates work must refuse a town that holds `operation-in-progress.json`;
4. the design's column "what happens to work in flight" for each operation, now that jobs exist.

Points 1 and 3 are settled and built: ADR-0014 and ADR-0015. This record is about 2 and 4.

## Decision

**The change log is not moved in this slice.**
- Nothing reads the change log from the store yet. The version pin of slice 2b needs the kept
  *versions* of an agent, and those are files in the town.
- Moving it changes the proof of every operation. Today one operation is all or nothing across files,
  behind one journal. With the log in the data file, an operation would span the files and the data
  file, and "all or nothing" would need a second, joined mechanism, with every stop-at-each-step test rewritten.
- So it moves when something needs it there, and not before. The first that may is the timeline the
  owner reads (the front), or the ledger of slice 2b. Whoever moves it writes the record that replaces
  ADR-0012. The form of the log (one JSON line per change, each with its number) still lets it move row by row.

**Queued work when an agent changes** (the design's table, engine note section 4):

| Operation | What the design says | Where it stands after this slice |
|---|---|---|
| Pause, resume | Queued jobs wait | Holds: a job belongs to an agent by name and stays `queued`. Nothing starts jobs yet; the guard of slice 3a must skip a paused agent's jobs |
| Edit, roll back | A running job finishes on the old version, the next uses the new | Slice 2b (the version pin) |
| Move to another district | Queued jobs follow the agent | Holds by itself: a job names its agent, not a district |
| Move to another machine | Takes effect at the next job | Slice 3 (the body) |
| Retire | Queued jobs go to the lead; nothing is dropped | **Not built.** Today a retired agent's queued jobs stay `queued` under its name and nothing would ever run them. Slice 4a, which builds hand-overs and what the lead does with work that is not his, must move them. Until then nothing starts any job, so nothing is lost |
| Close a road | A hand-over on it is refused | Slice 4a |
| Set a budget | A job over the cap waits | Slice 3a |
| Freeze | Nothing new starts | Slice 3a (the guard). Jobs are still made while frozen (ADR-0015) |
| Pause or close a trigger | (new) | Jobs it already made stay as they are. Only new events are affected |

**"The lead is told if a paused agent has due work"** is also slice 3a's: it needs something that looks
at the queue by the clock, and nothing runs by the clock before the guard.

## What it costs

- Two books for one more slice at least: the change log in the town's folder, jobs and events in the data file.
- The retire gap is real and is written into the plan's notes for slice 4a, so it is not found by accident.

## Undo

Nothing to undo: this record changes no code.
