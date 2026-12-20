# ADR-0017: One record for every attempt at a job, a job pinned to its agent's version when it is made, and a ledger with four outcomes

**Status:** Accepted
**Date:** 2026-11-29
**Deciders:** the lead of slice 2b, from the owner's approved design (engine note sections 3, 4, 5 and 11b) and plan (slice 2b)

## Context

- The design: "a shift" is one attempt at one job, with start, end, cost, outcome and the full record;
  "every accepted change gets a version number, and a job remembers the version of the agent it started
  with"; from other people's failures (section 11b): the ledger "tells three things apart: ran and found
  nothing, ran and failed, did not run"; "a done is believed only when the outside service confirmed it:
  a job records what it checked, not what it hoped"; "run records are kept for good".
- The plan's proof for this slice: "an agent edited while its job is **queued** still runs that job on
  the old version, and the next job on the new. Three scripted jobs land in the three ledger states."
- Nothing starts a job before slice 3. So this slice builds the bookkeeping of an attempt, and its tests
  script the attempts themselves.
- Read for this slice, from the makers: GitHub's page on status checks (a finished check has one
  conclusion; "neutral" and "skipped" are kept apart from "failure") and Temporal's page on worker
  versioning (a pinned piece of work "runs entirely on the version where it started"; moving it to
  another version is a deliberate act).

## Decision

**1. A run is one row per attempt, opened and closed.** `runs.open(job, worker)` is called by the worker
that holds the job; `runs.close(run, how)` closes it once. A closed run is never changed, and no run is
ever deleted. The row holds the job, the number of the attempt, the agent and its pinned version, the
worker, when it started and ended, the outcome, and what goes with the outcome.

**2. Four outcomes. The ledger keeps them apart.**

| Outcome | In words | What the run must say | What happens to the job |
|---|---|---|---|
| `result` | ran, with a result | what it checked, as sentences | done |
| `nothing` | ran and found nothing | what it checked, as sentences | done |
| `failed` | ran and failed | what went wrong | waits and is tried again (1, 5, 25 minutes), or is dead after its last try |
| `not_run` | did not run | why | back in the queue; the attempt is not counted and there is no wait |

A run with no outcome yet is "running now". A job nobody took can also be marked as not run
(`runs.skip`): it stays in the queue as it is. The guard of slice 3a uses that when it will not start a job.

**3. Closing a run and moving its job are one step of the data file.** The record and the queue cannot
disagree. When the step cannot be finished, neither half happens.

**4. A late report is not used.** A run is closed against its job only while its worker still holds the
job for that same attempt. A worker whose lease ran out, and whose job went back to the queue and
perhaps to another worker, gets its run closed as failed and the job is not touched. This is what keeps
a job from being finished twice.

**5. After a stop, no run stays open.** `closeAbandoned()` puts back the jobs whose lease ran out and
closes, as failed, every open run whose worker no longer holds its job. (Slice 3b builds the restart around it.)

**6. The cost is what the body reported, or empty.** Empty means "not reported" and is never shown as
zero. Whether Claude reports a cost each time is not known until slice 3c.

**7. A job is pinned when it is made.** `takeEvent` writes the agent's version into the job at the moment
the trigger makes it. `pinnedAgent(town, job)` returns the record, the face and the instructions exactly
as they were at that version: from the town's own files when the agent is still at that version, and
from the kept versions (`registry/versions/<id>/<n>/`, ADR-0012) otherwise. When the pinned version
cannot be found, it says so; nothing else is chosen in its place, and the job does not run on a guess.

## What was weighed

| Option | Why not |
|---|---|
| Pin when the job starts (Temporal's way, and one reading of the design's "started with") | The approved plan's proof names the queued job. And a job made for an agent should not change under the owner's feet between his look at the queue and its start. See the cost below |
| No pin; always the newest record | An edit in the middle of a retry would give two attempts of one job two different agents, and the ledger could not say which agent did what |
| One "outcome" word for both "found nothing" and "did not run" | It is the fault the design names: a quiet night and a dead town look the same |
| Counting a "did not run" as an attempt | A paused agent or a frozen town would use up a job's three tries without anything being tried |
| Keeping the result only on the job, with no row per attempt | The second and third try would overwrite the first; the cost of a failed try would be lost |

## What it costs, and what slice 3a must hold

- **An old version may hold more than the owner now allows.** If the owner takes a tool away from an
  agent, a job made before that is still pinned to the version that had it. So the pin decides *who the
  agent is* for the job (its instructions, its face, its model), and **must never widen what it may
  do**: the guard of slice 3a hands a run no tool, no app and no level beyond what the agent's record
  allows *at the moment the run starts*. An agent who is paused or retired by then does not run at all.
  This rule is not built here, because nothing starts a job here. It is written in the plan's notes for slice 3a.
- Nothing lets the owner move a queued job to the newest version yet. If he needs it, it is an
  operation of its own ("moving a pinned job is a deliberate act").
- A job made before this slice has no pin and cannot be run; `runs.open` refuses it. No such job exists
  outside a test: nothing has run for real.
- The table of runs is new, so the one old test that lists the tables now expects it. That is the only
  change to what the 12 copied tests assert.
- The full record of a run (everything the body said) is not kept yet: there is no body. Slice 3 adds it.

## Undo

Revert the commit. A data file that was brought to step 4 keeps its extra table and column; the older
engine refuses it as "made by a newer engine", so the data folder of a test is thrown away with it.
