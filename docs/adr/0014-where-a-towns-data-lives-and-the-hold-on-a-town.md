# ADR-0014: A town's data lives in a private folder that every command is told, and holding its file is the lock on the town

**Status:** Accepted. It closes the known limit of ADR-0010 ("two operations at once are not guarded").
**Date:** 2026-11-27
**Deciders:** the lead of slice 2a, from the owner's approved design (engine note section 6)

## Context

- The design keeps three places apart: the engine (code), the town's definition (small readable files),
  and the town's data (what changes every minute), "a private folder that is backed up, never in the
  code repository". The old system kept memory in the code repository, which is why 165 of its 237
  saved changes were "memory: update".
- ADR-0010 left one thing open: two commands at the same moment on one town. It named the store as the
  lock's home. From this slice a second writer exists (an event arriving), and from slice 3 the engine
  itself pauses agents while the owner may be typing.

## Decision

**Where.** One folder per town, holding one file: `hallward.db`.

**How a command is told.** `--data <folder>` on the command, or else the setting `HALLWARD_DATA`. The
word on the command wins. **There is no default place**: a command that needs the data and is told
nothing ends as misuse and does nothing. (The compile step's `--out` is required for the same reason, ADR-0008.)

**What is refused as a data folder**, before anything is opened or made:
- the town's folder, anything inside it, or a folder that holds it;
- the folder of the agent files, or anything inside or around it;
- a path that is a file;
- any folder inside a code repository (a `.git` is found in it or above it).

The folder is made, when missing, for its owner alone. `engine/data/` is named in `.gitignore` and
`.dockerignore` all the same.

**The hold on a town.** Whatever changes a town, or makes work on it, first takes the data file's own
write lock and keeps it until it is done:
- every operation (`operate`), for its whole length, including the putting-back it does first;
- `hallward recover`, which without this could undo a running operation under its feet;
- taking an event (ADR-0015), which reads the town's definition and then writes jobs.

So an operation and an event can never interleave, and two operations can never overlap. A program that
dies lets go of the lock by dying, so no lock is ever left behind and nothing needs to be "unlocked".
A program that cannot get the hold within five seconds changes nothing and says so (`town-busy`).

Because of this, **every operation now needs the data folder**, like it needs the folder for the agent files.

## What was weighed

| Option | Why not |
|---|---|
| A lock file in the town's folder (made with "fail if it exists") | It is left behind when the program is killed, and then somebody must decide whether it is stale: by process number (reused, and different inside a container) or by age (a guess) |
| The lock only "when a data folder happens to be given" | A guarantee that can be skipped is not one |
| A default data folder beside the town | For a town inside a repository that is a folder inside the repository, made silently |
| The data file inside the town's folder | The definition is meant to be saved with history; the data must not be |

## What it costs, and what is not covered

- `pause`, `edit` and the other managing commands need one more word, or the setting. The setting is set once.
- The hold is on the data file, not on the town's folder: two programs told **different** data folders
  for the same town do not see each other. One town has one data folder; nothing checks that yet.
- `check`, `compile` and `changes` take no hold. They refuse a town that an operation has in work (the
  journal of ADR-0010 is there while it writes), which leaves a moment between that look and their own
  reading. They only read the town; `compile` writes agent files that the next operation rewrites.
- An operation that holds the town for long makes an event wait up to five seconds and then be refused;
  the source brings it again.

## Undo

Revert the commit. The older engine ignores a data folder.
