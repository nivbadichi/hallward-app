# ADR-0021: A real run happens in its own container, the owner signs in himself, and what the first real run showed

**Status:** Accepted
**Date:** 2026-12-01
**Deciders:** the lead of slice 3c; the owner's yeses of 2026-12-01: "Build it, ask before the run (Recommended)", "Yes, download it", "I signed in, run it"

## Context

- The plan's slice 3c: one harmless job (read a note, write a summary note) run by real Claude, started
  by hand, in a container on the owner's computer, to measure what the engine note could not know.
- The workbench container has no network when tests run and must never see Claude. A real run needs the
  network and the owner's sign-in.

## Decision

**1. A second container image, `hallward-run:local` (`docker/run.Dockerfile`)**: the same Node as the
workbench, the engine copied in, and Claude's official package at one exact version (2.1.333). It is
apart from the workbench on purpose. Building it is a download and was the owner's yes.

**2. The owner signs in himself, once, inside a running container.** What the sign-in leaves lives in a
volume of his own (`hallward-claude-home`), in no image and in no file of the repository. No script
signs in, and the lead never does.

**3. One script, three words** (`scripts/real-run-in-container.sh`): `build`; `rehearse` (the whole road
with a stand-in program, no network, nothing kept); `run` (the real one: network on, the owner's volume
mounted, nothing else of the computer mounted in, and the town a throwaway copy inside the container).

**4. The run is typed through the engine's own command** (`engine/scripts/first-real-run.js`): a small
budget, a rule, a note arriving as an event, the owner's `start` with the real body, then the ledger
and what the agent left in its folder. Nothing is done behind the command.

## What the first real run showed (2026-12-01, one run)

- **It worked end to end.** The guard let the owner's start through in a frozen town, the job was pinned
  to Prudence at version 2, Claude was started in a fresh folder with the compiled agent file, and the
  run was recorded once: "ran, with a result", the job done.
- **Claude accepted the compiled agent file as written** and found the agent in the run's own folder
  with no other setting.
- **The tools held.** The agent was handed read, search and write; it wrote exactly one file,
  `summary.md`, three lines, a correct summary of the note. Nothing else was left in the folder.
- **A run reports its cost in a form the treasury can read**: `total_cost_usd` was in the answer, and the
  ledger and the day's spending took it. This run: 0.0928 US dollars by Claude's own estimate. On the
  owner's plan that is usage, not a charge.
- The figure is written with every digit Claude gave (0.09283880000000001). Rounding for the owner's eyes
  is a small follow-up.

## Not measured, still open

- **How many turns and how long it took.** The body keeps the number of turns in the job's result, but
  the script did not print it and the throwaway data was removed with the container. The script should
  print both next time. One run is also not a measure: the daily budgets are proposed after a few more.
- What happens when a skill named in the record is missing in the container, or an app is not set up:
  this agent's skills are not installed there, and the run did not need them. Not tested.
- A real kill of a real run (ADR-0019) was not tried.
- Whether the owner's plan allows an always-on town is the security review's question (slice 7a).

## Undo

Revert the commit; `docker image rm hallward-run:local`; `docker volume rm hallward-claude-home` removes
the sign-in (the owner's act).
