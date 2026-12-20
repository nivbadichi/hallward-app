# ADR-0029: Notes of an older memory come in only by the owner's list, with the private parts left out, each marked with where it came from, and can be taken back

**Status:** Accepted
**Date:** 2026-12-02
**Deciders:** the lead of slice 5b, from the owner's approved plan (slice 5b) and his yes of 2026-12-02 to the list of what moves

## Context

- The plan: "the 65 old memory files are read one by one, and a list is shown to him: what moves into
  which scope, what is stale, what holds something private. Only what he approves is copied." Its proof:
  "the list, with a count that adds up to 65; after his yes, each approved note is found in its scope."
  Its undo: "the seeded notes are removed by their stamp. The old folder is never changed or deleted."
- The archive never deletes (ADR-0028). So "removed" cannot mean deleted.
- The engine holds no personal data (design section 6). The list of his files is his, not the engine's.
- Some of the notes that are worth keeping hold a private address, a link or a number that is not.

## Decision

**1. The owner's list decides.** `seed` (in `engine/src/seed.js`, the commands `seed-look`, `seed`,
`seed-back`) takes a list the owner gives, one line per file: `{ file, scope, standing, leave_out }`.
Nothing that is not on the list is read. The list lives outside the engine's code: with the owner's own
notes, not in this repository.

**2. Private parts are left out before anything is kept.** `leave_out` is a list of patterns for that
file; every match is replaced by `[left out]` before the text reaches the archive. `seed-look` writes
nothing and prints exactly what would be kept, so it can be read first.

**3. Every note says where it came from**, twice: in its first line, for whoever reads it, and in a new
column (`source`, step 8 for the tables), for the engine. Only the owner can give a note a source.

**4. All or nothing, and once.** One line that cannot be brought in (no such file, a place this town does
not have, a text over the size limit) and nothing is kept. A file that is already in is skipped.

**5. Taken back means moved to the archive.** `seed-back` moves every live note that was brought in (or
those of one file) to the archive, a standing note among them included. Nothing is deleted; a search
still finds them, marked as archived. This is how the plan's undo is kept without breaking the rule that
the archive never deletes.

**6. The source folder is only read.** No file in it is changed, and a file named outside it is refused.

## What was weighed

| Option | Why not |
|---|---|
| The list kept in the repository, beside the code | It names his files and what is private in them |
| Leaving private things out by hand, in a copy of each file | A second copy of his notes to keep and to lose. A pattern in the list is one line, and the look shows what it did |
| Deleting seeded notes to take them back | The archive never deletes; a note taken back by mistake must be findable |
| A summary of each file written by an agent, instead of its text | That is a run of Claude over his private notes, and its words would not be his. It can be done later, note by note, and the old one stays |

## What it costs, and what is open

- A pattern leaves out what it matches and nothing else. A private line that no pattern names comes in.
  That is why the look is read before the bring-in, and why the taking back is one command.
- A brought-in note is as true as the file was on the day it was last changed. Its first line names the
  file; it does not say how old it is.
- Notes come in whole, at most 16 KB each. A longer file has to be cut by hand first.

## Undo

`hallward seed-back <town>` for the notes. For the code: revert the commit; the data file keeps one more
column, and the older engine refuses it as made by a newer one.
