# ADR-0028: The archive: notes by scope, one short standing note per scope, nothing deleted, and an agent sees only what the engine hands it

**Status:** Accepted
**Date:** 2026-12-02
**Deciders:** the lead of slice 5a, from the owner's approved design (engine note sections 6, 7 and 9) and plan (slice 5a)

## Context

- The plan: "notes by scope (owner, town, district, agent, project); a short standing note per scope with a
  size limit; search for the rest; every note stamped with author, job and time; a tidy job that moves and
  never deletes". Its proof: an agent asking for another agent's notes is refused; a standing note over
  the limit is refused; a tidied note is found in the archive.
- The design (section 7): who reads what is in each agent's record, and "an agent cannot read a scope it
  is not given"; "notes are added, not rewritten"; what a tidy removes "goes to the archive, never away".
- A record already lists `reads` and `writes`, and the check already refuses a record that names another
  agent's scope (rule 8, ADR-0007).
- Since ADR-0027 no run can read the town's data. So an agent cannot open the archive at all: whatever it
  knows of the town's memory, the engine handed it.
- How others do it (seen in search only, the makers' pages not read in full): Letta keeps a few short
  blocks of memory always in front of the agent, each with a limit in characters, and a larger store the
  agent has to search; LangGraph's store keeps memories under namespaces, and what a caller may read is
  decided by the namespace.

## Decision

**1. A scope is a place for notes**: `owner`, `town`, `district:<id>`, `agent:<id>`, `project:<name>`.
In a record the word `project` stands for the project of the job the agent is doing, and for no other.

**2. The engine decides every read and every write from the record as it is now**
(`engine/src/archive.js`). An agent that names a scope its record does not give it is refused, by name;
it is never answered with "nothing found", and it is never handed a note from such a scope. The owner
reads and writes every scope.

**3. Two kinds of note.**

| Kind | What it is | Limits |
|---|---|---|
| note | added, stamped with its author, the job and the time, never rewritten | 16 KB |
| standing | the one short note of a scope, always handed to whoever may read the scope | 4096 bytes, or the town's own `limits.standing_note_max_bytes`; over it, refused |

A new standing note takes the place of the old one, and the old one is kept.

**4. Nothing is deleted.** Tidying moves the oldest notes of each scope to the archive (the newest fifty
stay, or the number given); it changes no word. A search still finds an archived note, and says that it
is archived. A standing note is never tidied away.

**5. What an agent gets, and how it writes.** With every job the worker hands the body the standing notes
of the scopes the agent may read, in the order of its record, and the scopes it may write to. A run that
ran may ask for notes to be kept (`notes: [{ scope, text, standing }]` in its report; a real agent ends its
last message with a line `NOTES-TO-KEEP:` and a JSON list). Each one is judged and written in the same
step that records the run; a refused one is said on the timeline with the reason. At most ten per run.

**6. The notes are rows in the town's data** (step 7 for the tables: `notes`), not text files. The design
said "notes as text files, with a search index". It also said the data is private; with the wall, a file
an agent could open would be a scope it was given. Rows give the stamp, the "never rewritten" and the
tidy as one step each, with no second place to keep in step. A search is a look through the readable
scopes for notes that hold every word.

**7. The owner's commands**: `note`, `standing`, `notes` (with `--scope` and `--search`), `tidy`.

## What was weighed

| Option | Why not |
|---|---|
| Notes as text files in the data folder, with an index | Two places to keep in step, and a stamp that is only a line in a file. Nothing reads the files that could not read the rows |
| A tool the agent calls to search the archive in the middle of a run | A tool of our own needs a server beside each run (ADR-0024). Until then an agent has its standing notes; a search for an agent is the engine's to do when it gathers what the agent reads |
| Letting an agent write to any scope it reads | Reading the owner's scope is not a right to change what the town believes about him |
| A tidy that shortens notes | Shortening needs an agent, and what it writes is a new note. The move is the engine's; the rest is a job for later |

## What it costs, and what is open

- An agent cannot search the archive by itself yet. It is handed the standing notes; the rest waits for
  the engine to gather what a job needs ("context assembly", design section 5, point 7).
- A search reads every note of the readable scopes. A town with years of notes will want an index.
- Standing notes are written by whoever may write the scope. What stands there is handed over with every
  job, so a wrong standing note misleads every run that reads it; the old ones are kept, and the owner
  can set it right with one command.
- The old memory (65 files) is not moved here: that is slice 5b, and his yes.
- The old test that lists the tables now expects `notes` (the third change to what the 12 copied tests
  assert).

## Undo

Revert the commit. The data file keeps one more table; the older engine refuses it as made by a newer
one, so a test's data folder is thrown away with it.
