# ADR-0018: The guard decides before any job starts, the worker never holds the town while an agent works, and the body is a function

**Status:** Accepted
**Date:** 2026-12-01
**Deciders:** the lead of slice 3a, from the owner's approved design (engine note sections 5, 8, 9 and 11b) and plan (slice 3a)

## Context

- The design: "the guard runs before any job starts: is the town open, is the agent active, is there
  budget left, is it quiet hours, what level does this kind of job have"; "frozen means the guard
  refuses everything that he did not start himself"; "reaching the cap puts jobs in waiting for budget
  and tells the owner once"; "a job that needs the owner's yes is parked before it gets any tool that
  acts"; agents are "started one after another, never all at once"; the body is a plug with a fake
  version, so the whole engine can be tested with no Claude and no cost.
- The plan's proof: with the town frozen, nothing starts except what the owner started; a paused
  agent's job waits; a job over budget goes to "waiting for budget" and one notice is written, not
  many; a job at level ask gets no acting tool.
- ADR-0017 left a rule for this slice: the version pin must never widen what an agent may do.
- No test may start Claude or any other program before slice 3c.
- Read for this slice: MDN's pages on `Intl.DateTimeFormat` (a 0 to 23 clock with `hourCycle: 'h23'`,
  the hour read from the parts, in a named time zone). Seen in search only: Paperclip's budget pages,
  as others retell them (the check is made against spending already on record, so a run under way may
  pass the line; each agent's budget stops on its own; a raised budget or a new period lets work go on).

## Decision

**1. The guard is one function that only decides** (`judge` in `engine/src/guard.js`). It reads nothing
and writes nothing. Its questions, in order:

| # | Question | When the answer is no |
|---|---|---|
| 1 | Is this kind of job in the engine's table? (its level comes from there) | cannot run |
| 2 | Is the agent, as it is now, there and active? | retired or draft: cannot run; paused: waits |
| 3 | Does the agent still hold this kind, within its highest level now? | cannot run |
| 4 | Is the town open? | waits, unless the owner started this job himself |
| 5 | Is it outside quiet hours? | waits, unless the owner started this job himself |
| 6 | Is there money left today: the agent's, its district's, the town's? | waits for budget, for the owner too |

**2. "Started by the owner" is a command of its own.** `hallward start <town> <job>` is the owner
starting one named job; `hallward work <town>` is the town doing what is due. Nothing read can make a
job "the owner's": not the event, not its source, not what it carries. The switch and the quiet hours
do not stop the owner's own start. Everything else does: he cannot start a paused agent's job (he
resumes the agent), and he cannot start a job past an empty purse (he raises the budget).

**3. No budget set means nothing to spend.** A job starts only when its agent, its district and the
town each have a daily budget and none is used up. The check is against what is already on record, so
the run that crosses the line finishes and the next one does not start. What a run cost is written to
the town's day (in the town's time zone) even when the run failed.

**4. A job over budget waits apart** (`waiting_budget`), and is looked at again at every pass: a new day
or a raised budget lets it through. **One notice per purse and day**, however many jobs it stops and
however often the guard looks. Likewise a job the guard holds back for another reason is marked as "did
not run" once per reason, not at every look.

**5. The tools a run gets** are the agent's tools as its record says **now**, less any the pinned
version did not have, and with no acting tool at all (`write_files`, `run_commands`) for a job at level
**ask**. Nothing can give the owner's yes before slice 6, so until then an ask job can read and prepare
and cannot act. The pin decides who the agent is; the record as it stands decides what it may do.

**6. The worker never holds the town while an agent works.** One attempt has three parts: choose (town
held), work (town let go), record (town held again). An event or an operation can go through in the
middle of a job. At most one job starts per call, so agents start one after another.

**7. The body is a function with one shape**: it is handed the agent as pinned, the job, the tools and
the level, and answers how the attempt ended. A body can only say that it ran (result, nothing,
failed); "did not run" is the guard's word. A body that stops, or reports nothing proper, or says
"done" without saying what it checked, leaves a failed run. The **stand-in** (`engine/src/stand-in.js`)
answers from a script and remembers what it was handed. It is the only body until slice 3c.

**8. Time.** The town may name its `time_zone` and its `quiet_hours` (two clock times). Quiet hours
without a time zone are refused, so the hours mean the same on every machine. A town with no time zone
counts its days in UTC. One new operation, `quiet-hours`, sets them; only the owner may.

## What was weighed

| Option | Why not |
|---|---|
| No budget set means no limit | The safe reading of "spending is capped by the engine with a hard stop" is that an unset cap spends nothing |
| A job's event source `owner` makes it "started by the owner" | Whoever brings an event names its source; the freeze would be one word away from open |
| The owner's start skips the whole guard | He would start a paused agent, or spend past the cap, by accident. Each of those has its own command |
| Holding the town for the whole job | A job can take minutes; every event and every command would wait or be refused |
| The body as a started program already | No test may start a program before slice 3c; a function proves the road first |
| A notice at every look | The design's own words: tell the owner once |

## What it costs, and what is open

- The lease on a running job is two minutes and nothing renews it yet: a real body will work longer.
  Slice 3b builds the renewing and the restart; the stand-in answers at once.
- An ask job runs with reading tools only and is then done. Slice 6 parks it for the owner's yes instead.
- A retired agent's queued jobs "cannot run" and stay in the queue under its name (ADR-0016, slice 4a).
- "The lead is told when a paused agent has due work" is not built: the job is marked once, nobody is told.
- Budgets are checked before a run, not during it: one run can cost more than what was left.
- Districts' spending is the sum of what their agents spent today, by where each agent is now.

## Undo

Revert the commit. The data file keeps no new table; a job left in `waiting_budget` is unknown to the
older engine and simply stays where it is.
