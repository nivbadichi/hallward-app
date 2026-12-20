# ADR-0007: The check, its named rules, and the choices inside them

**Status:** Accepted
**Date:** 2026-11-26
**Deciders:** the lead of slice 1a, from the owner's approved design (twelve refusals) and plan

## Context

The design lists twelve things the check refuses. Written as a program, several of them needed a
choice the design did not make. This record holds those choices, so a later reader does not take
them for accidents. The rules themselves are listed in `engine/README.md`.

## Decision

**The check only reads, and judges a whole town at once.** It takes a town (already read from disk
into one plain object) and returns, per record, accepted or the refusals with each rule's name.
Reading the files (`town.js`) and judging them (`checker.js`) are kept apart, so every rule is tested
in memory with no files.

**Every rule has a stable name**, printed with each refusal. Twelve are the design's; two more guard
the file itself: `record-readable` and `record-shape` (an unknown field, or the wrong kind of value).

**Levels of job kinds are in code** (`engine/src/job-kinds.js`), not in the town's files. A level is
never taken from anything read, so no edited file can raise what a kind of job may do. The price: a
new kind of job is a change to the engine, not to a town.

**A faulty record does not get its neighbours refused.** When Prudence's record is refused, the
agents who hand work to her are not refused for "Prudence is not an agent". They are judged against
her once she is mended. An agent who is `active` still counts as covering its work while its own
record waits for a mend. One fault, one refusal: otherwise the owner is sent to fix seven records
for one mistake.

**Status.**
- A `retired` agent is kept and only its file is checked (readable, shape, fields, id). It gets no work.
- A `draft` is checked like any other agent, and does not count as covering work.
- `reports_to` must name an `active` agent (the design's words). Pausing the lead therefore refuses
  the six who report to him.

**Rule 8 is one step stricter than the design.** The design says an agent never reads another agent's
notes. The check also refuses writing into them.

**Rule 9 fails closed.** An empty budget counts as nothing. An agent with a budget in a district with
no share is refused, and so are districts with a share in a town with no budget.

**Rule 11 names the lead as the one agent who reports to nobody.** It applies only when there is
exactly one; two leads are rule 3's refusal.

**Rule 12 is read as a state, not as a change.** The check sees one town, not "before and after".
So: every subject in the town's `check_subjects` needs an active agent, and every kind of job held by
a paused agent needs another active agent. Pausing the only agent for a kind of work is refused, and
the paused agent's record carries the refusal. What this cannot see: a kind of job that vanishes
because its only agent was retired. That needs the before and the after, which slice 1c has.

**The sample town's seven are `active`.** The design keeps them as drafts until the owner approves
each. A town of seven drafts cannot pass rule 3 or rule 12, and slices 1b and 4a need active agents
to test on. A real town still starts every new agent as a draft.

## Options considered

| Choice | Other way | Why not |
|---|---|---|
| Rules written as code | A schema file and a schema library | Half the rules look across records (roads, budgets, cover); a schema covers only the shape. And it is a dependency |
| Stop at the first refusal | (chosen: report all) | The owner would fix one fault per run |
| Cascade every fault | (chosen: one fault, one refusal) | Seven refusals for one mistake hides the mistake |

## Consequences

- Open, for the owner or for slice 1c: should pausing the only agent for a kind of work really be
  refused, or only warned about? The engine itself will pause an agent that runs out of budget.
- Open: may an agent hand work to a draft? Today yes; the draft cannot be given work until it is active.
- The stand-in list of skills in the sample town proves nothing about a real machine. Rule 4 gets its
  real answer on the server.

## Undo

Revert the merge of slice 1a. Nothing outside `engine/` depends on the check.

## Known limits

- A persona or instructions path must stay inside the town's folder, but a link placed inside the
  folder that points outside it is followed. The check only reads the size of that file. To close
  when a town's folder can be written by anyone but the owner and the engine.
- Files in `agents/` that do not end in `.json` are not looked at.
