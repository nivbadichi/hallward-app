# ADR-0027: A real run is started as another user, walled off from the town's data and files; the engine starts none that is not

**Status:** Accepted
**Date:** 2026-12-01
**Deciders:** the lead, on the owner's word of 2026-12-01 ("yes mend them"), from fault 1 of the first real project (ADR-0025)

## Context

- In the first real project an agent holding only the tools that read and search found the town's data
  file beside its work folder and read a job card out of it (ADR-0025, fault 1).
- A run's tools are not held to the folder it works in. The refusing mode refuses tools that were not
  allowed; a tool that was allowed may read any file its user may read. An agent that may run commands
  can read anything a command can.
- The town's data holds every job, run and cost, and from slice 5a the notes of every scope. The engine
  note's rule (section 7): "an agent cannot read a scope it is not given". A folder an agent can open is
  a scope it has been given.
- The engine has no dependencies and installs nothing.

## Decision

**1. The wall is the system's own.** A real run is started as another user of the system than the engine,
one who has no right to enter the places the engine keeps private. The engine hands that user the run's
own folder (the project's folder, or the attempt's) and nothing else. This holds for every tool at once,
because it does not depend on what a tool is willing to do.

**2. The engine starts no real run that is not walled off.** Before anything is taken or started, the
command looks at who the run would be and whether that user could read the town's data or the town's
files (`wallProblem` and `canReach` in `engine/src/body-claude.js`): every folder on the way must let the
user through and the place itself must let it read; what a user owns never stops it, and the all-powerful
user is never accepted. If the run could read either, nothing is started and the command says why. The
body looks again before every run. So `hallward start <town> <job> --body claude` now needs
`--run-as <user number>:<group number>` (and `--run-home <folder>` for where that user's sign-in lives),
and is refused without it wherever the engine's own user can read the data: which is everywhere.

**3. A run is told nothing of where the town keeps its things**: the settings whose names begin with
`HALLWARD_` are taken out of what the run is started with.

**4. In the container for real runs** (`scripts/real-run-in-container.sh`) the engine runs as the
container's first user with only the rights it needs for this: to start a program as somebody else, and
to hand a folder over. Every run is started as the ordinary user (number 1000), whose home holds the
owner's sign-in as before. The town, its data and the agent files sit in a folder closed to everybody but
the engine; the runs work in a folder apart from it.

**5. Proof.** The tests hold the looking (who could read what), the refusals, and that an unwalled run is
never started; they cannot become another user. That a walled run is refused by the system is proven in
the container for real runs, with a stand-in that goes looking: `sh scripts/real-run-in-container.sh
wall-rehearse`. On 2026-12-01 it ran as user 1000, could write in its own folder, was refused three times
and read nothing outside its folder. A test also runs the same stand-in with no wall and shows it reading
a file beside its folder: the witness is a fair one.

## What was weighed

| Option | Why not |
|---|---|
| A list of refused paths in the run's own settings | It rests on each tool honouring the list, and a tool that runs commands does not read it. It can be added as a second wall once it is tried with real Claude |
| A container for every run | The strongest wall, and a second moving part the engine would have to drive from inside a container. To be weighed in the security review of slice 7a, for the server |
| A sandbox program for the run | An install |
| Moving the work folder far from the data | A path is not a wall: the agent found the file by looking |

## What it costs, and what is open

- **Not tried with real Claude.** The run's user is the same ordinary user Claude ran as before, with the
  same home, so nothing should change for it; one small real run will show it. That is the owner's yes.
  *Added 2026-12-01, after this record was accepted:* tried, on the owner's yes ("Yes, run it").
  `sh scripts/real-run-in-container.sh run` did one real job behind the wall: started as user 1000, Claude
  signed in from the owner's volume as before, wrote its three-line summary into its own folder, and the
  run was recorded once with a cost of 0.08 US dollars by Claude's own estimate. What this does not show:
  a real agent trying to read outside its folder and being refused; that is proven with the stand-in only.
- The engine in the container for real runs is now the first user, with four rights kept
  (start as another user and group, hand a folder over, pass its own closed folders). A fault in the
  engine itself weighs more there than before. The runs, which are the part that reads what came from
  outside, weigh less.
- Two runs of different projects are the same user: one could read the other's project folder. One user
  per project, or a container per run, closes that; it matters once two projects of different trust run
  side by side.
- A run can still reach the network, as Claude must. What a run may send out is not walled here.
- Whatever else the ordinary user may read on the machine, a run may read. In the container that is the
  engine's code and Claude's own program. On a server it is a question for slice 7a.
- On Windows the engine cannot tell who a run would be, so no real run is started there at all.

## Undo

Revert the commit. `start --body claude` then starts a run as the engine's own user again, which is the
fault this record closes.
