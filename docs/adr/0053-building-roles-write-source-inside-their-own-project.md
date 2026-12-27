# ADR-0053: Building roles write source files inside their own project, and the engine runs everything else

**Status:** Accepted, built in the engine (`engine/src/company/`)
**Date:** 2026-12-27
**Changes:** [ADR-0040](0040-a-real-run-on-the-persons-own-computer.md) decision 5, for runs of the company only.
**See also:** [ADR-0045](0045-a-real-job-runs-on-the-persons-own-claude-plan.md) (the sign-in), [ADR-0050](0050-the-plan-pays-the-owner-watches-his-limits.md) (the limits of the plan), ADR-0055 (reading references and searching)

## Context

The app becomes a development company. Its builders must write web pages, scripts and tests, and somebody must run
those tests, commit and merge. The look before every act (ADR-0040) lets an agent write plain documents only, and
lets it read anywhere except the person's Claude sign-in. The first is too tight for a builder; the second is too
loose for a company that keeps several clients apart. A run is still the person's own user, with no wall around it.

## Decision

1. **A look of its own for the company.** `build-guard.js` decides, `build-hook.js` asks it before each act. It is an
   allow-list by kind of run:

   | Kind | Tools | Writes |
   |---|---|---|
   | `build` | Read, Grep, Glob, LS, TodoWrite, Write, Edit, MultiEdit | source files in the unit's own folder, never `test/` |
   | `tests` | the same | only `test/**/*.test.mjs` and `test/fixtures/*` |
   | `review`, `write` | Read, Grep, Glob, LS, TodoWrite | nothing (their documents are in their answer; the engine saves them) |
   | `none` | nothing | nothing |
   | `search` | WebSearch, at most 3 | nothing (ADR-0055) |
   | `look` | Read, `.png` files of one folder | nothing; starts only when the engine passes `allowLook: true` |

   Every other tool stops in every kind: shells, helpers, WebFetch, notebooks, skills, outside tools, and any tool not known.
2. **Reads are held to the folders the run was given.** No link, junction or file with a second name is followed,
   even one that stays inside. `.git`, `.claude` and `skills` folders are not opened.
3. **Source endings are a list:** `.html .css .js .mjs .svg .md .txt .json .csv .webmanifest`. Every name ADR-0040
   refuses is still refused, and so are AGENTS.md, dependency lists, `*.config.js` and its kind, `node_modules` and
   `docs/hallward/**`, the engine's own records.
4. **The rules of a run lie outside its reach.** They are in a file in the run's own record folder; the hook's command
   line carries its path and sha256. A changed or missing file stops every act, and the engine does not take the work.
5. **The look is tried before every start:** it must stop a delete and a read outside, and let a harmless search pass.
6. **Claude's own rules are a second layer that does not need the look.** Only the offered tools exist (`--tools`),
   reading and writing are allowed only for the run's folders, everything else is denied or refused without asking.
7. **No yes opens a stopped act.** Not the client's, not a role's, not one at a gate. A stop is information.
8. **One more file starts programs.** Claude is started by `body-claude.js`; git and Node's test runner by
   `company/programs.js`, with no shell, from an absolute path outside the project, with surroundings built from a
   short list. A test holds both files to this.
9. **Git is the engine's.** Ten subcommands are possible and none speaks to another computer; hooks, the file monitor,
   outside diff programs, signing and the person's own settings are off in every call. No remote is added. A fault
   rejects; a unit that does not fit main is an answer (`ok: false`) and leaves main as it was.
10. **Tests are run by the engine** under Node's permission model: they read the unit's folder and nothing else, write
    nothing, and start no program, worker or addon. Node's network doors are closed by a file loaded first. No tests,
    only skipped tests, an early exit or a report that is not whole do not count as a pass.
11. **Dependency installs are refused in this version.** Projects use what Node and the browser already have.

## Threat model

| Threat | What stands in the way | What is left |
|---|---|---|
| A role reads the person's files or another client's | decision 2, decision 6 | Claude searches folders with its own program; what that program follows inside them is not seen by the look |
| A role changes files outside its unit | decisions 1, 2, 6 | a link made by another program between the look and the write |
| A role writes something that runs by itself | endings, refused names, no shell | a file some program reads that is not on the list; a page runs its scripts when a person opens it |
| A role changes its own rules | decision 4 | another program of the same user could change file and command together |
| The hook dies or takes too long, and Claude goes on with the act | decision 5, decision 6 | the finer rules then do not hold for that act: a refused name inside the unit's folder could be written |
| A builder changes the tests that judge it | `test/` is closed to it | its source runs in the same process as the tests, so it could print a false report; a separate review and QA read the code |
| A test harms the computer | Node's permission model; no run at all if the folder holds a link | a fault in Node itself. Node says its model is no guard against hostile code |
| A test speaks to the network | Node's doors are closed before it loads | **a rule and not a wall:** Node 24 cannot switch the network off, and code that looks for another door may find one |
| A repository makes git start a program | decision 9, `.git` and `.gitattributes` refused | a fault in git itself |
| A search carries the client's details | the look and the rule of ADR-0055, three searches | words that say who the client is without naming him |
| A fault in Claude Code | nothing here | these rules lean on Claude Code calling the hook and keeping to its own rules |

## What changes in ADR-0040, and what stays

- **Changes, for runs of the company only:** source files may be written; reading is no longer allowed anywhere.
- **Stays:** `act-guard.js` and `act-hook.js` decide for the town's runs exactly as before. No git, no shell that
  acts, no send, publish or spend by an agent; no yes opens an act; the look is tried before each start; the person's
  sign-in is not read; no settings, plugins or servers of the person or the project are loaded.

## Consequences

- A builder that wants to run something must say so in its answer; the engine runs the tests and hands back what failed.
- A name on the refused list (`vite.config.js`, a folder called `skills`) cannot be used even when it is harmless.
- It is still a rule and not a wall. A client who needs a wall needs a separate user or a virtual machine.
