# ADR-0010: An operation changes the town all or nothing, behind a rollback journal

**Status:** Accepted
**Date:** 2026-11-26
**Deciders:** the lead of slice 1c, from the owner's approved design (engine note, section 4) and plan

## Context

- The design: "Each operation is one transaction: check, write the definition, compile, record the
  change, done. If the check fails, nothing changes." And requirement E2: a change never half-applies.
- One operation touches several files in two folders: a record, perhaps a face or instructions file, the
  kept versions, the town file or the roads, the compiled agent files (which live outside the town,
  ADR-0008), and one line of the change log.
- A half-applied operation is the costly kind of fault: a record that says "paused" beside an agent file
  that still starts the agent, or a change with no line in the log.
- The engine has no dependencies and no database yet (the data store arrives in slice 2).

## Decision

**Every operation takes one road** (`operate` in `engine/src/operations.js`): put back anything an earlier
run left half done; read the town; build in memory the town as it would be; run the check on that; compile
it; plan the agent files; then write everything together. A refusal anywhere before the writing leaves
the disk untouched, because nothing has been written yet.

**The writing is guarded by a rollback journal** (`engine/src/transaction.js`):

1. The original bytes of every file about to change (or "was not there") go into one file inside the
   town, `operation-in-progress.json`, together with the folders about to be made and the length of the
   change log. It is written whole under another name and moved into place: it exists complete or not at all.
2. The changes are made. Each new file is written whole under another name, then moved into place.
   Old agent files are removed first (ADR-0008's rule: what a cut leaves behind must not start an agent).
3. The line is added to the change log.
4. The journal is removed. **That one act is the moment the operation counts as done.**

**After a stop.** While the journal exists the town is "interrupted". `hallward recover <town>` puts every
file back from the journal, cuts the change log back to its old length, removes the folders the operation
made, and removes the journal last. It can itself be stopped and run again any number of times. The next
operation runs the same recovery by itself before it does anything, and says so. `check`, `compile` and
`changes` refuse to read an interrupted town.

**A step that fails by itself** (a folder that may not be written, a full disk) is put back at once, in the
same run, and the operation is reported as refused.

So a stop at any point leaves the town either fully before (journal present, put back) or fully after
(journal gone). There is no third state that anything will read as a town.

**No operation that changes nothing.** If the town would be the same afterwards, the operation is refused
(`nothing-to-change`): no version is spent and no line is written.

**The clock is passed in.** `operate` never reads the time itself, so the same change at the same moment
writes the same bytes; the command passes the real time.

## Options considered

| Choice | Other way | Why not |
|---|---|---|
| Rollback journal (save the old, change, delete the journal) | Write-ahead: save the new, then replay forward | A step that fails by itself could then never finish and never go back. With the old bytes saved, both a failure and a stop return to "before" |
| A journal | A staging copy of the whole town swapped in by renaming folders | Two folders (the town and the agent files) cannot be swapped in one act; renaming a folder that a program has open fails on Windows; a town in a git repository cannot have its folder replaced |
| A journal | Write files one by one, in a careful order | No order makes five files and a log line one act |
| Recovery by the next operation, and refused reads | Recover silently inside `check` | The check promises to change nothing |
| Our own forty lines | A library | The engine keeps no dependencies |

## Consequences

- From slice 3a, whatever starts an agent must look for `operation-in-progress.json` in the town first
  and refuse to start anything while it is there. The agent files alone do not show that they are half changed.
- Slice 2 brings a real data store. The change log moves into it (ADR-0012); the journal stays for the
  files, or the store's own transaction takes over the commit moment. To be decided there.
- A cost: every operation writes the journal first, so it writes each changed file's old bytes once more.
  For a town of small text files that is nothing.

## Known limits

- **One operation at a time.** Nothing stops two commands running at the same moment on one town; the
  second would take the first one's journal for a cut-short run. One owner typing commands does not do
  this. The lock arrives with the data store in slice 2, before anything runs by itself.
- **The journal is trusted.** Recovery writes what the journal says where it says. Whoever can write into
  the town's folder can already change the town; from slice 3 an agent's tools must never reach that folder.
- A folder inside the town that is itself a link to somewhere else (`personas` as a link) is written
  through. The check refuses a linked file, not a linked folder.
- A stop between "written" and "flushed to the disk" on a machine that loses power is covered only as far
  as the operating system keeps its promise about a flush. Each file and the journal are flushed; folders are not.
- The change log line is read back whole or cut away; a log damaged by hand stops the next operation with an error.

## Undo

Revert the merge of slice 1c. A town changed by operations stays a valid town for the older engine: the
`registry/` folder is simply not read.

## Precedents

- **SQLite, "Atomic Commit"** (sqlite.org/atomiccommit.html, read 2026-11-26: sections 1 to 6.1 word for
  word, the rest only as a summary and not used): the rollback journal. Taken: save the original content
  first and flush it; the commit is the removal of the journal ("the instant where the transaction
  commits"); a journal found at the next start is played back before anything is read; playback can be
  repeated. Its way of joining several files (a super-journal that names each file's journal) is not
  needed here, because one journal holds every file of the operation.
- **Write whole, then rename** as the way to never leave a half-written file: seen in search only (several
  small libraries and lecture notes), known from practice, and already used by the compile step (ADR-0008).
- **A staging folder swapped in**: seen in search only, weighed and not taken (table above).
