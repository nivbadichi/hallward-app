# ADR-0026: Through a check the maker stays who it was; a refused hand-over with nobody left to sort it out is a question for the owner; a project keeps the brief of each job

**Status:** Accepted
**Date:** 2026-12-01
**Deciders:** the lead, on the owner's word of 2026-12-01 ("yes mend them"), from the faults the first real project found (ADR-0025)

## Context

ADR-0025 lists three faults and one gap. This record mends faults 2 and 3 and the gap. Fault 1 (an agent
could read the town's data file) has its own record, ADR-0027.

## Decision

**1. Through a check, the maker stays who it was.** ADR-0022 said: a specialist hands on its own work, so
the maker is the giver; only through the lead does the maker stay. A checker handing its verdict back is
not handing on its own work. So when the job an agent just did was a check kind (`check_*`, `last_check`,
`code_review`, `voice_check`), whatever it hands on is still about the work of the one who made it. This
changes point 3 of ADR-0022 and nothing else in it.

- A checker can be asked to check the same work again.
- The writer can still never be handed the check of what it wrote, however many checks lie between.

**2. A refused hand-over with nobody left to sort it out becomes one question for the owner.** ADR-0022
wrote a refusal out of the lead's own sorting job on the timeline only, so that refusals cannot feed
themselves. That stays true: no job is made. But with questions in the data (ADR-0023) the refusal is no
longer dropped: it is one row in `questions`, held to one by the run and its place in the list. The same
holds in a town with no lead who sorts things out.

**3. A project keeps what came with each of its jobs.** Before a run of a project starts, the real body
writes what came with the job into the project's folder: `briefs/job-<n>-<kind>-for-<agent>.json`. The
job card says so. A later run (a checker, the lead) reads there what an earlier one was told. A job with
no project leaves nothing behind for another.

Questions are now asked in one place, `engine/src/questions.js` (`askOwner`), used by the supervisor and
the worker.

## What was weighed

| Option | Why not |
|---|---|
| The checker stays "the maker of its verdict" and the lead is exempt when it asks for a re-check | A rule with an exception by who asks is the kind that gets widened. Whose work a job is about does not change because somebody looked at it |
| A refusal out of the sorting job goes back to the lead once more | That is the loop ADR-0022 closed |
| The agent that hands work on must repeat everything the next one needs | It did, and two hand-overs later the list was gone. The engine has every job's payload already; keeping it where the project lives costs one small file |

## What it costs, and what is open

- With the maker fixed through checks, a long chain of checks keeps one agent shut out of every check
  in it. That is the owner's rule, held more strictly than before.
- The briefs in a project's folder can be read by every agent of that project, and changed by one that
  holds a writing tool. The engine's own copy, in the data, is the record.
- A limit on turns per run (`limits.max_turns`) is still empty in every record: the numbers are the
  owner's to rule, with what ADR-0025 measured.

## Undo

Revert the commit. Nothing in a town's files or data changes shape.
