# ADR-0011: The operations, who may do them, and the open points of slice 1a settled

**Status:** Accepted. Replaces three choices of ADR-0007 (marked below); the rest of ADR-0007 stands.
**Date:** 2026-11-26
**Deciders:** the lead of slice 1c, from the owner's approved design (engine note section 4, agents note sections 5 and 6)

## Context

The design lists the operations in one table and leaves their edges open. Slice 1a left four points for
this slice, and ADR-0007 named a fifth that only an operation can see. This record holds every choice
made while writing the operations as a program.

## Decision

### The fifteen operations

| Operation | What it does | Refused when |
|---|---|---|
| `add` | A new record from the town's template: always a draft, version 1, with its two files | the id is taken; a field is unknown |
| `activate` | Draft to active. The only way a draft ever becomes active | the agent is not a draft |
| `edit` | Any fields, the face, the instructions | the agent is retired; the field belongs to the engine or has its own operation |
| `pause` / `resume` | Active to paused with a reason, and back | the agent is not active / not paused |
| `move-district` | The district, and with it the shelf of shared notes (`district:` scopes) | |
| `move-host` | The machine | |
| `clone` | A new draft: the same work parts and instructions, a blank face, its own notes scope, no budget | the id is taken |
| `retire` | Status `retired`; the agent leaves every other agent's hand-over list in the same step | already retired |
| `bring-back` | Retired to draft | not retired |
| `rollback` | The record, face and instructions of a kept version, written as a new version | the version is not kept, or is not earlier |
| `budget` | For an agent, a district or the town; `none` takes it away | |
| `road` | Opens (or adds) a one-way road, or closes one. A road is never removed | the road to close does not exist |
| `freeze` / `open` | The town's one switch | |

Every one of them is then judged by the check on the town as it would be, and refused by it like any
record on disk. Moving an agent to a district with no road for its hand-overs, a budget with no share
above it, a clone of the lead (a second agent who reports to nobody): the check refuses these; the
operations hold no second copy of its rules.

Not in this slice, because the town has nothing for them yet: add, merge or close a district; move an
agent to another project. They arrive with the slices that bring districts' leads and projects.

### Who may do what

- **The owner** may do everything. The command line is the owner: whoever can run it on the town's folder.
- **The engine** may `pause` an agent with the reason `budget` or `error`, and `resume` one that was paused
  for `budget`. It must say why, and the change log keeps `who: engine` with the reason. Nothing else.
- **Nobody else** may do anything: every other name is refused with `only-the-owner`.
- **The freeze switch** is flipped only by `freeze` and `open`, and only by the owner, in both directions.
  No field of any record and no other operation can change it.
- **A draft becomes active only through `activate`**, and only by the owner. `status`, `version`,
  `pause_reason` and `id` can never be set through `add` or `edit` (`set-by-the-engine`). A roll back and a
  bring-back cannot activate either (below).
- **The door for "propose a change"** (an agent's own fourth tool, a later slice) is this shape: a
  proposal is an `add` or `clone` that the engine carries out for an agent. It lands as a draft, a draft
  gets no agent file and no work, and only the owner's `activate` goes further. Opening that door is one
  line in the table of who may do what, with nothing else to change.

### Freezing can never be refused by the check

`freeze` is carried out even in a town the check refuses: it writes the switch and the change log line,
leaves the agent files as they were, and says so in a warning. A safety switch that a typing mistake in
another file could disable is not a safety switch. `open` gets no such favour. The one case where `freeze`
does nothing: the town file itself cannot be read, and then the town already counts as frozen (ADR-0007's
fail-closed reading).

### A pause makes work wait; a retirement may not make work vanish (settles two open points)

*Replaces ADR-0007's reading of rule 12 for paused agents, and its "reports_to must be active".*

- **Pausing the only agent for a kind of work is allowed, with a warning.** The engine will pause an agent
  whose budget is used up, and the owner pauses as a safety act; neither can be something the town
  refuses. In the real town each of the seven is the only one for most of its work, so a refusal would have
  made pause unusable. The check now carries **warnings**: said, kept in the change log line, and
  refusing nothing. A paused agent's kinds of job and checks "wait".
- **The lead can be paused too.** `reports_to` must name an agent that is active *or paused*; a paused lead
  is still the lead, and the six are warned that what they send waits. A draft or retired lead is still refused.
- **Work that would vanish is refused**, by the operation, which sees the town before and after (the check
  sees one town): a kind of job that an active or paused agent held before, and that no active or paused
  agent holds after, refuses the change (`work-stays-covered`) and names the kinds. This covers `retire`,
  and equally an `edit` or a `rollback` that takes a kind away from its only holder. The owner first gives
  the work to another agent, then retires. A check subject with no active agent left is refused by the
  check itself, as before.

### A hand-over to a draft is allowed, with a warning (settles an open point)

A record may name a draft in `hands_to`: the road can be prepared before the newcomer is activated. The
check warns, and the draft cannot be given work, since it has no agent file. The engine refuses the
hand-over itself when it happens (slice 4a).

### A record file that names one field twice is refused (settles an open point)

Node keeps the last of two values and says nothing, so a file could read one way to a person and
another to the engine. Every JSON file of a town is now scanned for a name written twice inside one
object; an agent record is refused by `record-readable`, a town file by `town-definition`. A doubled
`switch` in the town file leaves the town counted as frozen.

### A link out of the town is no longer measured (settles an open point)

The check measured a face file by following a link, wherever it led. It now applies the wall the compile
step already had: a face or instructions file that is a link to outside the town is treated as missing
(`persona-and-instructions-files`).

### What an operation may write

A text handed to an operation is written only as `personas/<name>.md` or `instructions/<name>.md`, and
only to a file that no other agent's record names. Otherwise `edit --set persona=town.json` with a new
face would overwrite the town file, or a neighbour's face without a new version for the neighbour.

### Choices inside single operations

- **`edit` cannot set `district`, `host` or `budget_per_day`**: each has its own operation, so the change
  log's "which operation" says what really happened.
- **`retire` cascades** into the other agents' `hands_to`: one command, one line in the change log (the
  others are listed under `also`), and each touched agent gets its own new version. The other way, refusing
  until the owner edits each list by hand, turns one decision into several commands.
- **`bring-back` returns a draft**, whatever the agent was before it retired. It must pass the check as a
  draft and be activated by the owner like any newcomer.
- **`rollback` restores everything except where the agent stands today**: `status` and `pause_reason` stay
  as they are, and `version` rises. So a roll back never activates, pauses or retires. District, machine
  and budget do return; the check then judges the result like any change.
- **`clone` gives no budget** to the copy, and a face file of zero bytes: "blank is allowed" (the design's template).
- **A closed road stays on the map** as closed. Nothing is removed from a town's files by any operation.

## Consequences

- The sample town's twelfth "broken record" test now breaks rule 12 another way (a check the town does
  not list); pausing the only checker is a warning.
- Slice 3a's guard must treat `paused` as "its work waits" for the lead as for anyone.
- Open, carried on: what the lead is told when a paused agent has due work (the design's table); the
  queue side of every operation ("what happens to work in flight") belongs to slices 2 and 4.

## Undo

Revert the merge of slice 1c.
