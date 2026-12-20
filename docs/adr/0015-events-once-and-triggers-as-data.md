# ADR-0015: An event is stored once, and triggers in the town's definition turn it into jobs that wait

**Status:** Accepted
**Date:** 2026-11-27
**Deciders:** the lead of slice 2a, from the owner's approved design (engine note sections 5 and 9) and plan (slice 2a)

## Context

- The design: sources turn the outside world into events; "events are stored once, the same event arriving
  twice is ignored"; triggers are rules, "this kind of event makes this kind of job for this agent or
  district", and "they are data in the town's definition, so the owner can add or pause one"; "a job can
  only be created once for the same cause"; the level of a kind of job is fixed in code and "never taken
  from anything read"; "never" jobs cannot be created at all.
- The old branch `operator/engine-events` had events and rules, with the rules as functions in code. Two
  of its rules let the event choose: one took the agent from the event, one took the kind of job from the
  event's type. One fault: the event and its jobs were written in separate steps, so a stop between them
  left an event that could never make its jobs (its repeat is ignored).
- Read for this slice: SQLite's pages on transactions and on write-ahead logging (the maker's). Seen in
  search only: the "inbox pattern" as others describe it (the mark that a message was seen is written in
  the same step as its effect), which is what decision 3 does.

## Decision

**1. What makes two events the same: the same source and the same key.** The key is the source's own
name for what happened: the id of a message, the number of a run, the time slot of a clock tick. The
first one to arrive is kept; a repeat changes nothing, whatever it carries. **An event with no key is
refused**, because its repeat could not be recognised (the old code took every such event as new). The
database holds the same rule itself (ADR-0013, step 2). Keys are never forgotten, so a repeat is
recognised however late it comes. An event carries at most 64 KB: a source hands over a name for the
thing, not the thing.

**2. A trigger is data: `<town>/triggers.json`.** Ten fields, always all present: `id`, `source`,
`type`, `kind`, `agent` or `district` (one of the two), `pass`, `priority`, `due_in_minutes`, `status`
(`active`, `paused`, `closed`).
- **The trigger alone decides who gets the job and what kind it is.** An event can choose neither. From
  the event the job takes only the top-level names the trigger lists in `pass`; nothing else it carries
  reaches the job. A trigger is not a program: it cannot compute an agent or a kind.
- **A district as the target** means the one agent of that district who holds that kind of job and is not
  retired. None, or more than one, is refused by the check, so a job always has one owner. When the owner
  moves that work to another agent, the trigger follows by itself.
- **A trigger is never deleted.** A closed trigger stays in the file and keeps its id, like a closed road.

**3. One gate: `takeEvent`.** It holds the town (ADR-0014), refuses a town with an operation cut short and
a town the check refuses, then writes the event, every job and every timeline line **in one piece**. A
stop in the middle leaves nothing, and the source can bring the event again. When it refuses, nothing is
stored, for the same reason.

**4. The check judges triggers**, with four named rules of their own (the twelve are for agent records):
`trigger-shape`, `trigger-target-exists`, `trigger-kind-is-a-job`, `trigger-kind-held`. A refused trigger
refuses the town, so no operation and no event goes through until it is mended or closed.

**5. Four operations: `trigger-add`, `trigger-pause`, `trigger-resume`, `trigger-close`.** Each takes the
road of every operation (ADR-0010): all or nothing, one line in the change log. Only the owner may do them.

**6. What a trigger does, by the state of things:**

| State | What happens to a matching event |
|---|---|
| The trigger is paused | The event is stored. No job. One line on the timeline says so. Resuming does not go back for it |
| The trigger is closed | The event is stored. No job, no line |
| The agent is active | One job, `queued` |
| The agent is paused | One job, `queued`: it waits (the design: "queued jobs wait"). The check warns while the trigger is added or the agent paused |
| The agent is a draft | No job: a draft takes no work until the owner activates it. One line on the timeline says so. The check warns |
| The agent is retired | Cannot happen: the check refuses a trigger that names a retired agent, so the retirement itself is refused until the trigger is closed |
| The town is frozen or paused | Jobs are made and wait. Making a job starts nothing; whether a job may start is the guard's question (slice 3a) |

**7. Nothing starts a job in this slice.** The command has `event`, `events` and `jobs`, and no word that
takes a job out of the queue. A test reads the engine's files to hold that.

## What was weighed

| Option | Why not |
|---|---|
| Rules as functions in code (the old branch) | The owner could not add or pause one, and a function can let the event choose the agent or the kind |
| A key that may be left out | The clock and a hand-typed event would then make a job on every repeat |
| A paused trigger remembers its events and makes the jobs on resume | "Paused" would then mean "later, all at once"; a pause is the owner saying these events make nothing |
| No jobs at all while the town is frozen | Events that came during the freeze would be lost to the town; the freeze is about starting, and the guard holds it |
| A draft's jobs made and held | A draft may never be activated; its queue would be work nobody agreed to |

## What it costs, and what is open

- A trigger answers one exact kind of event. "Every event of a source" needs one trigger per type.
- Events are kept for good; nothing prunes them yet.
- Jobs that pile up while a town is frozen all become due when it opens. The guard of slice 3a decides
  what an old job is worth; each job carries when it was made and when it is due.
- What is in `pass` reaches the agent as text from outside. It can ask for nothing: the kind, the agent
  and the level are already fixed.

## Undo

Revert the commit. A town's `triggers.json` can stay: the older engine ignores it.
