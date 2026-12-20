# ADR-0025: What the first real project showed, and the three faults it found

**Status:** Accepted
**Date:** 2026-12-01
**Deciders:** the lead of slice 4c, from the one real project the owner said yes to on 2026-12-01 (his sentence: "Write a one-page guide to how this town works, for a newcomer.")

## Context

`sh scripts/real-run-in-container.sh project "<sentence>"` was run once, with real Claude, in the container
for real runs, on a throwaway copy of the sample town. Every job was the owner's own start (ADR-0024).

## What happened

| Run | Agent | Job | Minutes | Turns | Cost (Claude's own estimate, US dollars) |
|---|---|---|---|---|---|
| 1 | Douglas | intake | 0.5 | 2 | 0.26 |
| 2 | Pippa | draft_post | 0.6 | 3 | 0.19 |
| 3 | Douglas | hand_out | 0.4 | 3 | 0.21 |
| 4 | Ambrose | check_facts | 0.5 | 4 | 0.15 |
| 5 | Douglas | unstick | 2.4 | 57 | 1.25 |
| 6 | Prudence | file_document | 0.3 | 3 | 0.12 |
| | | **In all: 6 runs** | **4.7** | **72** | **2.17** |

- The road held: the sentence went to the lead, the lead handed the writing to a specialist, the writing
  came back through the lead to a checker who had not written it. Five hand-overs went through, each asked
  for in words at the end of a last message and read without a fault. Every run was recorded once, with
  its cost. Nothing was stuck, and no question was left for the owner.
- The guide was written: one page, `town-guide.md`, in the project's folder. It is in the notes of the
  project (the run's whole print-out is kept there).
- The lead held no acting tool in any of its three runs. The one hand-over the engine refused was a check
  sent to the agent the engine had on record as the maker.
- **The check was never completed, and the lead never did its last check.** The project ended when no job
  was waiting, not when the work was proven.

## The three faults

**1. An agent read the town's own data file.** In run 5 the lead, holding only the tools that read and
search, looked for a list that was missing from the project's folder, found the town's data file beside
the work folder, and read a job card out of it. Nothing was changed and nothing left the container. But
the data folder holds every job, run and cost, and later the notes of every scope: an agent must not be
able to read it, whatever its tools. Reading tools are not held to the folder a run works in. This is the
costly kind of fault, and it must be closed before another real run: the folder a run works in has to be
the only place the run can read (a refusal list in the run's own settings, or a separate user for the
run with no rights on the data folder, tried and proven with a stand-in that tries to read out).

**2. After a check, the checker was written down as the maker.** A specialist that hands work on is
recorded as the maker of it (ADR-0022). That is right for a writer and wrong for a checker handing its
verdict back: when the lead then asked the same checker to check again, with the list that had been
missing, the engine refused, because it now held the checker to be the maker. Through a check kind the
maker must stay who it was.

**3. A refused hand-over out of the lead's sorting job reached nobody.** It was written on the timeline
and nowhere else (ADR-0022, so that refusals cannot feed themselves). With questions for the owner now in
the data (ADR-0023), such a refusal should become one question for him.

## What else it showed

- **What goes with a hand-over does not stay with the project.** The writer was handed a list of facts in
  her job card; the checker, two hand-overs later, did not have it, and the lead cannot write a file. The
  agents worked around it at the cost of run 5. A project needs its brief kept where every run of it can
  read it: the engine writing what came with each job into the project's folder is the simple way.
- **Cost.** The lead's ordinary runs cost about 0.2 to 0.26 dollars each on the strongest model, the
  specialists 0.12 to 0.19. One run that went looking cost 1.25. The lead's estimate before the run was
  five to ten times the 0.09 of slice 3c's one job, so 0.45 to 0.9; the project cost 2.17. A limit on
  turns per run (`limits.max_turns`, empty in every record today) would have stopped run 5 early.
- **Time.** 4.7 minutes of agents' work in all; no run came near its limit.

## Decision

The three faults are mended before any further real run, and before slice 5a builds memory on the same
folders: fault 1 first. The daily budgets and the limits for the seven records are proposed to the owner
with these numbers.

## Undo

This record changes no code.
