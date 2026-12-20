# ADR-0012: Kept versions and the change log live in the town's `registry/` folder, for now

**Status:** Accepted
**Date:** 2026-11-26
**Deciders:** the lead of slice 1c, from the owner's approved design (engine note sections 3, 4 and 6; agents note section 6)

## Context

- The design: every accepted change gets a version number; roll back returns an earlier version and
  "writes a new version, never erases one"; ours covers the face and instructions files too (Paperclip's
  history does not). The change log holds "every edit to the town: who, what, before, after".
- The design puts the change log in the town's **data** (one database file, in a private folder), not in
  its definition. That store arrives in slice 2. This slice needs a home now that slice 2 can move without loss.

## Decision

**Both live in one folder inside the town: `registry/`** (the design's own town word for the change log).

```
<town>/registry/changes.jsonl                       the change log
<town>/registry/versions/<id>/<n>/record.json       agent <id> as it was at version <n>
<town>/registry/versions/<id>/<n>/persona.md        its face at that version
<town>/registry/versions/<id>/<n>/instructions.md   its instructions at that version
```

**Versions.**
- Every accepted change to an agent raises its `version` by exactly one and keeps the new version whole:
  the record and the two texts. A change to the face alone is a new version.
- The version being left is kept as well, the first time it is left. So a town from before this slice
  (no `registry/` yet) loses nothing at its first change.
- A kept version is never rewritten and never removed. Roll back reads one and writes the next number.
- The town file, the roads and the districts carry no version number: the change log holds their before
  and after, and each has an operation that sets it back.

**The change log.**
- One line per accepted operation, added to the end; earlier lines are never touched. Each line is one
  JSON object on its own line, so the file can be read by any tool and moved row by row:

```json
{"seq":5,"at":"2026-11-26T12:00:00.000Z","who":"owner","operation":"pause","target":"agent:ambrose",
 "before":{"version":1,"status":"active","pause_reason":null},
 "after":{"version":2,"status":"paused","pause_reason":"owner"},
 "warnings":["ambrose: ..."]}
```

- `seq` counts from 1. `at` is the time passed in. `who` is `owner`, or `engine` with `why`.
  `before` and `after` hold only what changed (for a new agent, `before` is null and `after` is the whole
  record). A changed face or instructions text is named by its fingerprint (`sha256:`); the text itself is
  in the kept version. `also` lists what else the same operation changed (a retirement's edits to other
  agents' hand-over lists). `warnings` are the check's warnings at that moment.
- A refused operation writes no line. The log is the record of what the town became, not of what was tried.
- Undo is a new line, never a removed one: roll back, resume, bring back, reopen.

## Options considered

| Choice | Other way | Why not |
|---|---|---|
| Whole copies of each version | Rebuild a version by replaying the log | The log holds fingerprints of texts, not texts; and a whole copy can be read and compared by a person |
| A folder in the town now | Wait for slice 2's store | Roll back and the change log are this slice's proof; and the operations must be testable with no store |
| A folder in the town now | A private data folder beside the town already | It would need a second place to name in every command before the store that owns it exists |
| JSON lines | One JSON list | A list must be rewritten whole to add to it; a line is added at the end, and a cut-short addition is cut away again by length (ADR-0010) |
| `git` history of the town as the versions | | The engine starts no other program, and a town need not be a repository |

## Consequences

- **For slice 2:** each line of `changes.jsonl` becomes one row of the store's `changes` table, in `seq`
  order; nothing in a line refers to a file path or a machine. After that the operation writes its row to
  the store, and `registry/changes.jsonl` is kept as the import's source, never deleted. The kept versions
  can stay as files (the design's "definitions as files with history") or move; nothing else depends on where.
- A town kept in a repository shows `registry/` in its history. That is noise the design wanted out of
  the definition; it ends when the log moves in slice 2.
- The folder grows with every change and is never trimmed. A town of seven agents changed by hand does
  not make this a problem; a tidy-and-archive job is slice 5a's kind of work.
- The compile step and the check do not read `registry/`.

## Undo

Revert the merge of slice 1c. A town's `registry/` folder can be left where it is; the older engine ignores it.

## Precedents

- **Microsoft, "Event Sourcing pattern"** (learn.microsoft.com/azure/architecture/patterns/event-sourcing,
  read whole 2026-11-26). Taken: a store that is only added to; "the only way to update an entity or undo
  a change is to add a compensating event"; a number that goes up by one per event; a time on every event.
  Not taken: rebuilding the present state by replaying events, and snapshots as a speed-up. Here the files
  are the truth and the log is its record; the page itself says the full pattern is not justified for most systems.
- **Paperclip** (read for the agents note, not again here): a restore keeps the present version in history;
  its history does not cover instruction files, ours does.
