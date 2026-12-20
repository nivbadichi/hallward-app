# ADR-0022: An agent asks for a hand-over and the engine decides; the checker is never the maker; a refused hand-over reaches the lead; the town works on a few jobs at once

**Status:** Accepted
**Date:** 2026-12-01
**Deciders:** the lead of slice 4a, from the owner's approved design (engine note sections 2, 4, 5, 9 and 11b; the owner's ruling that work is checked by another of the seven) and plan (slice 4a)

## Context

- The design: a road says "who may hand work to whom"; "a hand-over that has no open road is refused and
  goes to the lead"; hand-overs are "new jobs, only along open roads"; work is checked by another of the
  seven, never by an eighth agent and never by its maker; "the lead's tools: handing out work only";
  "agents are started one after another, never all at once", with "a cap on how many run at once".
- The plan's proof: a scripted project goes sentence, lead, specialist, checker, last check; the checker
  is never the maker; a hand-over with no road is refused and reaches the lead; the lead cannot be given
  a tool that edits.
- A body may be a real agent. What it asks for is a request from outside the engine.

## Decision

**1. A hand-over is something an agent asks for, in its report: `{ to, kind, payload }`.** The engine
decides (`judgeHandOver` in `engine/src/hand-overs.js`). It goes through only when:

| # | It must be true that | Otherwise |
|---|---|---|
| 1 | the kind is a job the engine knows; a "never" is not one | refused |
| 2 | the one it goes to is an agent of this town, not retired and not a draft | refused |
| 3 | the giver's own record lists that agent among those it hands to | refused |
| 4 | a road is open from the giver's district to the other's (none needed inside one district) | refused |
| 5 | the other holds that kind of job, within its highest level | refused |
| 6 | for a check of somebody's work, the checker is not the one who made it | refused |

What a hand-over carries is plain data of at most 64 KB, the same limit as an event: a name for the
thing, not the thing. A paused agent may be handed work: the job is made and waits, like any job of a paused agent.

**2. A hand-over that goes through is a new job**, in the same project, pinned to the receiving agent as
it is at that moment, remembering the job it grew out of. It is written in the same step of the data
file that records the run, so a run and what it handed on cannot disagree. Only a run that ran (with a
result, or having found nothing) hands work on; a failed run hands on nothing. At most ten per run.

**3. The maker.** Every job that comes from a hand-over carries whose work it is about. A specialist hands
on its own work, so the maker is the giver. The lead only passes on what somebody made, so through the
lead the maker stays who it was. A check kind (`check_*`, `last_check`, `code_review`, `voice_check`)
is never given to its maker. This is a column in the data (`jobs.maker`), set by the engine, never read
from what an agent says.

**4. A refused hand-over reaches the lead** as a job of the kind `unstick`, with what was asked, by
whom, and why it was refused. Nothing is dropped. A refused hand-over out of such a sorting job is only
written on the timeline, so refusals cannot feed themselves.

**5. A project** is everything that grows out of one event: `source:key`. Every job made by a trigger
starts one, and every hand-over stays in it.

**6. The lead holds no tool that edits or runs, twice over.** The check refuses such a record (rule 11,
ADR-0007), and the guard takes those tools off the lead's run whatever the record says.

**7. One after another, and never too many.** The worker starts at most one job per call (ADR-0018). And
it starts none while the town is already working on as many jobs as its cap: `limits.max_running` in
the town's settings, three when it is not written. The cap holds for the owner's own start too.

## What was weighed

| Option | Why not |
|---|---|
| A tool the agent calls in the middle of its run to hand work on | The engine would have to answer a running agent; a list in the report is judged once, with the run, all or nothing. A real agent's way of filling that list is slice 4c's |
| Letting the agent say whose work a check is about | The one rule the owner set for checking would rest on the agent's word |
| Dropping a refused hand-over with a line in the log | The design: nothing is dropped silently |
| The road alone, without the giver's own list | A road joins districts; the record says which agents this one works with. Both are the owner's to set |

## What it costs, and what is open

- The check refuses a town where an agent is set up to hand work along a closed road (rule 7), so on a
  checked town the road rule cannot be the one that refuses. It is judged all the same, for a town that
  changes while a job runs, and is tested in memory.
- The real body cannot ask for a hand-over yet: it reports Claude's last message, not a list. Slice 4c
  gives it a way.
- A retired agent's queued jobs still wait under its name (ADR-0016). With hand-overs built, moving them
  to the lead is a small step that is not taken here.
- The lead's sorting jobs can pile up if an agent keeps asking for what it may not. The supervisor of
  slice 4b is what notices.
- "Which kinds are a check" is a short list in code; a new check kind must be added to it.

## Undo

Revert the commit. The data file keeps three more columns on jobs; the older engine refuses it as made by
a newer one, so a test's data folder is thrown away with it.
