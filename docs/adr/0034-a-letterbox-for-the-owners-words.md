# ADR-0034: A letterbox: every word for the owner is written out once, and the engine still sends nothing

**Status:** Accepted
**Date:** 2026-12-02
**Deciders:** the lead of the main line, inside slice 7b of the approved plan, from the security review's finding 13

## Context

- The security review (finding 13): a question, a reminder, a warning about a purse and a job that
  was given up are lines in the town's data until somebody looks. A job that waits for the owner's
  yes waits silently. A town that needs its owner and cannot say so is a fault the old system had.
- The engine listens to no network and speaks to none (ADR-0018, ADR-0032). That is worth keeping:
  whatever can send a message out can be made to send the wrong thing out.
- What carries a word to the owner's phone is not chosen yet. It is his to choose, it needs an
  account or an install of his, and it belongs to switching on.
- Precedents, and what was taken from each:
  - The transactional outbox (microservices.io, "Transactional outbox"): the thing to be sent is
    recorded with the data that caused it, and a separate relay sends it. Taken: the engine writes,
    something else carries; the place the relay stopped is kept in the same data.
  - Maildir (D. J. Bernstein): a message is written under a temporary name and moved into place in
    one step, one file per message, so a reader never sees half a message and needs no lock. Taken:
    write beside, then rename; one file per letter; a name that never repeats.

## Decision

1. **A letterbox is a folder.** `hallward post <town> --to <folder>` is one look: every line on the
   town's timeline that is for the owner and newer than the last look becomes one small file there.
   The kinds: `question`, `reminder`, `budget_warning`, `budget_notice`, `gave_up`.
2. **A word is written once.** How far the last look came is one row in the town's data (table
   `letterbox`, store step 10) and moves only after the files are written. A look that is cut short
   writes the same files again: the same names (`letter-<line number>-<kind>.json`), the same words.
3. **A letter is whole or absent.** It is written under a hidden name and moved into place in one
   step. A letter is readable by its owner alone, and so is the folder.
4. **A letter says what the carrier needs:** when, what kind, the words, the agent and the job, and
   for a question or a reminder its number, whether a job waits on it, and its ready answers.
5. **The letterbox is kept apart:** never inside the town's folder, the data folder or a code
   repository, and never a folder that holds one of them. A carrier takes letters out of the one
   and must never reach into the other.
6. **The engine deletes no letter and sends none.** Taking a letter out is the carrier's act. A
   letter that was taken does not come back.
7. **One look writes at most 50 letters** and says how many wait for the next look.
8. **Nothing calls `post` by the clock yet,** and no carrier is built. Both belong to switching on.

## Options considered

| Option | For | Against | Outcome |
|---|---|---|---|
| A folder of letters written by the engine, a carrier outside it | The engine still speaks to no network; any carrier can be put behind it; proven without one | The owner is reached only when a carrier exists | Chosen |
| The engine sends the message itself (a chat app's address in its settings) | One piece | The engine would hold a second secret and reach the network; a run that tricks it could send | Refused |
| The carrier reads the town's data directly | No folder | The carrier would have to be let into everything the town knows | Refused |
| Wait for the front (the town's own screen) | Nothing to build now | A job that needs his yes goes on waiting in silence until then | Refused |

## Consequences

- Until a carrier is chosen and switched on, the letters are files he can read; nothing reaches his
  phone. That is said in the READMEs.
- His answer still goes in by `hallward answer`; a carrier that brings answers back is its own
  decision, with its own review (it would be a way in).
- The letters hold the words of his questions. The letterbox is a private folder like the data.

## Proof

- In the sealed container: 37 old and 564 engine tests pass (551 before). The 13 new tests: every
  kind of word becomes one letter and a second look writes nothing; a look cut short writes the
  same files with the same bytes; other lines never become letters; a question's letter carries its
  number and ready answers and a reminder names the same question; no half letter is left; nothing
  in the box is deleted and a taken letter does not come back; the limit of one look and the count
  that waits; the letterbox refused in the town, the data, a folder holding them, a repository and
  on a file; the command.
- Broken on purpose (the place of the last look never moved, the letterbox allowed inside the
  town, a letter copied into place and left readable by others): 10 of the new tests failed. Put
  back: all pass.
- **Not proven:** a carrier (none exists); a letter reaching his phone.

## Undo

Revert the commits. The table `letterbox` stays in a data file that was opened by this engine; an
older engine refuses such a file (it is at step 10), so keep the commit with step 10 or bring back
a copy made before it. Letters already written are plain files and can be read without the engine.
