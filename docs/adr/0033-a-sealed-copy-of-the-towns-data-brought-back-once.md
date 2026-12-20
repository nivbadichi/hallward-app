# ADR-0033: A sealed copy of the town's data, never written over, and brought back once as proof

**Status:** Accepted
**Date:** 2026-12-02
**Deciders:** the lead of the main line, inside slice 7b of the approved plan, from the security review's findings 5 and 10

## Context

- The security review (finding 5): the town's data has no backup and is not encrypted where it lies.
  It is one file in one folder on one machine, and everything the town knows and did is in it. The
  design says the data is "a private folder that is backed up".
- The town's definition (the records, the kept versions, the change log) lives in a repository of
  its own, which is its backup. The data file does not, and may never be inside a repository
  (ADR-0014).
- A copy that goes to "a second place of his" may leave his machine (another disk, a cloud folder).
  So a copy must say nothing to whoever finds it.
- SQLite can write a whole, tidy copy of a data file in one step while other programs use it
  (`VACUUM INTO`), and Node's own `crypto` can seal a file so that it neither reads nor opens
  after any change (AES-256 in GCM mode). The engine keeps no dependencies; neither needs one.
- The same finding list (10): the container images were named by a label. A label can be moved by
  its publisher.

## Decision

1. **Every copy is sealed.** `hallward backup <town> --to <folder> --seal <key file>` makes one
   copy: taken by the data file itself in one step, checked for soundness, sealed with the key,
   written under a new name (`hallward-data-<day>-<time>Z.sealed`), then opened once more and
   compared with what was sealed before it is called a copy. There is no unsealed copy and no way
   to ask for one.
2. **The key is a file the owner keeps** (`hallward backup-key <file>`: 32 bytes of chance, readable
   by its owner alone). The engine does not remember it. A copy is refused when it would lie in the
   key's folder, or the key in the copies' folder: whoever finds both can read the copy. **A lost
   key opens no copy; there is no other way in.**
3. **Nothing is written over.** A key is never replaced. A copy never replaces a copy. A copy is
   brought back (`hallward restore <town> --from <copy> --seal <key file>`) only into a data folder
   that holds no data yet; to go back to an earlier state, the owner names a new, empty folder and
   points the town at it. The older data stays where it was, untouched.
4. **A copy goes to another place than the data folder**, and is refused inside it.
5. **Looking is not bringing back.** `hallward backup-look <copy> --seal <key file>` opens a copy and
   says whether it is sound and what it holds, table by table, and changes nothing.
6. **The engine deletes no copy and sends none anywhere.** How many copies are kept, where the
   second place is, and what carries them there are the owner's, decided at switching on. Nothing
   calls `backup` by the clock yet.
7. **Images by digest.** Both container definitions now name their base image by its exact contents
   (`node:24.22.3-bookworm-slim@sha256:873f586f…`), read from the image already on the owner's
   computer. Both images were rebuilt from saved layers; nothing was fetched.

## Options considered

| Option | For | Against | Outcome |
|---|---|---|---|
| A sealed copy made by the engine, key in a file of the owner's | No install; one command; proven by bringing one back | A lost key loses every copy | Chosen |
| Copy the data file with the system's copy command | Simplest | Not safe while the town works (the file and its side files can disagree); not sealed | Refused |
| A pass phrase the owner types instead of a key file | Nothing to keep | Nothing can run by itself with it; a weak phrase is a weak seal | Not now |
| A ready-made backup tool (restic, borg) | Does much more | An install and a download (the owner's yes); more than one file needs | Not now |
| Whole-disk encryption on the server instead | Covers everything at rest | Says nothing about the copy that leaves the machine | Beside this, at the server |

## Consequences

- The town's data can be lost with its machine only back to the last copy. How often a copy is made
  is set at switching on.
- The data file itself is still not encrypted where it lies; that is the server's disk to do
  (finding 5's second half), and waits for the server.
- The key is one more thing the owner must keep: on his own computer and in one more safe place,
  never beside the copies and never in a repository.

## Proof

- In the sealed container: 37 old and 551 engine tests pass (540 before). The 11 new tests: a copy
  brought back holds every row of every table as it was, and the town goes on working on it; a copy
  made in the middle of an unfinished change holds the last whole state; the sealed file shows
  neither a note nor the mark of a data file; another key, one changed byte, a cut-off file and
  another kind of file do not open, and leave nothing behind; nothing is written over (data, key,
  copy); a copy is refused inside the data folder and beside its key.
- Broken on purpose (a copy brought back over data that is there, a key written over, the seal's
  check of a changed file left out): 8 of the new tests failed. Put back: all pass.
- **Not proven:** a copy brought back on another machine (there is one machine); a copy of the
  owner's own town (it has no data yet).

## Undo

Revert the commits. No table changed. Copies already made stay readable by the reverted-to engine
only through this code: keep the commit that holds `engine/src/backup.js` to open them.
