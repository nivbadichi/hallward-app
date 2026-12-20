# ADR-0023: Stuck work: every run has a time limit, a supervisor's look notices what is stuck, three tries then a report, late twice then one question

**Status:** Accepted
**Date:** 2026-12-01
**Deciders:** the lead of slice 4b, from the owner's approved design (engine note sections 4, 5, 9 and 11b, point 8) and plan (slice 4b)

## Context

- The plan: "the supervisor job that notices a stuck agent; three tries then stop and report; an item late
  twice becomes one question". Its proof: "a stand-in that never finishes is noticed, stopped and reported
  once".
- The design (11b, point 8): "a supervisor job whose only work is noticing stuck agents, as its own small
  part and not a duty of the lead". And (point 10): the owner is never nagged for ever.
- What earlier slices left open:
  1. a worker that hangs without dying keeps renewing its hold for ever (ADR-0019), so a limit on how long
     a run may take is needed before a real agent works unattended;
  2. the lead's sorting jobs can pile up (ADR-0022);
  3. the lead is not told when a paused agent has due work (ADR-0018);
  4. a retired agent's queued jobs still wait under its name (ADR-0016).
- A record already has `limits.max_minutes` and `limits.max_tries`; nothing read them.
- How others do it (read from the maker): Temporal tells a crashed worker from a slow one with two
  clocks: a limit on one attempt ("start to close"), and a heartbeat. A heartbeat proves the worker is
  alive, not that the work moves. Seen in search only: BullMQ gives up a job that stalls more than a set
  number of times, so one bad job cannot restart for ever.

## Decision

**All four open points belong to this slice**, because each is work that waits and nobody notices.

**1. Every run has a time limit.** It is the agent's `limits.max_minutes`, or 30 minutes when the record
leaves it empty; with the version the job is pinned to, the shorter of the two (a pin never widens). The
worker enforces it itself: at the limit it tells the body to stop (`signal`), stops waiting, and records a
failed try. Past the limit it also stops renewing its hold, so even a worker that cannot record anything
loses the job.

**2. A job is tried as often as its agent's `limits.max_tries` says**, three times when the record leaves
it empty. The number is written on the job when it is made. After the last try the job is given up
(`dead`), as before.

**3. The supervisor is one look by the engine** (`supervise` in `engine/src/supervisor.js`, the command
`hallward supervise <town>`). It is not an agent and not a job in the queue: it reads the town's data,
costs nothing, and cannot itself get stuck behind the work it watches. One look:

| # | It notices | What it does | Held to once by |
|---|---|---|---|
| 1 | a job whose worker died | puts it back (the watchdog's own step) | the lease |
| 2 | a job still held, with no report for longer than the limit and a minute of grace | takes it away: the run is closed as failed, the job is a failed try | the run, closed once |
| 3 | a job given up after its last try | one line on the timeline, and a job for the lead to sort out | the line; the job's key |
| 4 | a job past its due time | a note; still open at a look an hour or more later, a second note and one question for the owner; after that nothing | two notes; the question's key |
| 5 | a paused agent with work that could be done | a job for the lead to sort out | the agent's version (a new pause is a new version) |
| 6 | a job waiting for a retired agent | a job for the lead to sort out; the job stays as it is | the job's key |
| 7 | more than ten things waiting for the lead to sort out | one question for the owner | the day |

When the matter is the lead's own (the lead is paused, or its own sorting job was given up), or the town
has no lead, the owner is asked instead: nothing goes back to the one who is stuck.

**4. A question for the owner is a row in a new table** (step 6: `questions`, with a key that holds it to
one). `hallward questions <town>` lists the open ones. Parking a job on a question, answering and
reminding are slice 6; this slice only makes sure a question is asked once.

**5. It starts nothing.** What it hands the lead is a job that waits like any other; the guard still
decides. Nothing calls it by the clock before slice 7b.

## What was weighed

| Option | Why not |
|---|---|
| The supervisor as an eighth agent, or as a job kind in the queue | No eighth agent (the owner's ruling). A job in the queue waits behind the cap, the budget and the freeze it is meant to watch, and would cost a run of Claude to read numbers |
| Only the heartbeat, with no limit on a run | A heartbeat shows the worker is alive, not that the work moves: the fault this slice closes |
| Killing the body from outside | The engine cannot kill a function; it can tell it to stop and stop waiting. The real body obeys: on `signal` it stops its program, so a run the worker gave up on cannot go on working beside the next try |
| Moving a retired agent's jobs to the lead | A job is pinned to its agent and its kind; the lead may not hold that kind. The lead is told, and decides |
| A question on the timeline only | "One question" must be held by the data, not by reading a log |

## What it costs, and what is open

- The real body stops its program when the worker says so, and keeps its own fixed limit of ten minutes
  (ADR-0020), so today a real run ends at ten minutes or at `max_minutes`, whichever is shorter. Whether
  that fixed limit should follow the record is for slice 4c, with the numbers of real runs.
- A body that blocks the whole program (no timer can fire) is not stopped by its worker; its hold runs out
  and the next look, in another program, puts the job back.
- "Late" is counted from the job's due time, which only a trigger with `due_in_minutes` sets. A handed-on
  job has no due time and is never late; it can still be stuck or given up.
- The look needs a town it can read: in a town the check refuses, or one with an operation cut short, it
  is refused, and only the watchdog's look still works there.
- One look reads the whole list of jobs a few times. A town of seven does not feel it; a town with years
  of jobs will want an index or a cut-off.
- The hour between the two notes of lateness and the pile of ten are numbers in code, not settings.
- The old test that lists the tables now expects `questions` (the second change to what the 12 copied
  tests assert, after `runs`).

## Undo

Revert the commit. The data file keeps one more table; the older engine refuses it as made by a newer
one, so a test's data folder is thrown away with it.
