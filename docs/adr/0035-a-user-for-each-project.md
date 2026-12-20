# ADR-0035: A user for each project, behind the gatekeeper only

**Status:** Accepted
**Date:** 2026-12-02
**Deciders:** the lead of the main line, inside slice 7b of the approved plan, from the security review's finding 3

## Context

- The security review (finding 3): every run is the same user (number 1000), so a run of one
  project can read another project's folder. It matters the day two projects of different trust
  run side by side. ADR-0027 weighed "a user for each project, or a container for each run" and
  put it off to here.
- What stood in the way then: all runs shared one sign-in, kept in one home folder, so all runs
  had to be the one user who could read it. Since ADR-0032 a run behind the gatekeeper is handed
  no sign-in and no key at all. So a run no longer needs anybody else's home.
- Precedents, and what was taken from each:
  - Android's application sandbox (source.android.com, "Application Sandbox"): each app is given
    a user number of its own when it is installed, keeps it for good, and has a data folder only
    that user may enter. Taken: a number per unit, given once and never changed or reused, and a
    private folder closed by the system's own file rights.
  - systemd's `DynamicUser=`: a user made for the life of one service. Not taken: its number
    changes from start to start, and a project's folder must stay its own between runs.

## Decision

1. **`--run-as-from <first user number>`** on `hallward start ... --body claude`. Every project's
   runs are started as a user of that project's own. The numbers are counted up from the first
   number the owner names; the group number is the same as the user number. A job that belongs to
   no project runs as the first number itself, which no project gets.
2. **A number, once given, never changes and is never given twice.** Which project folder has
   which number is a list in the work folder (`.project-users.json`) that only the engine may
   read, written whole or not at all. Another first number than the one the list was begun with
   is refused. A list that cannot be read is never guessed: nothing is started.
3. **Closed by the system's own rights.** A project's folder is closed to everybody but its user
   (mode 700) while it is still the engine's, and then handed over. So is a home of its own
   (`.homes/<project folder>` in the work folder), where the run is told to keep everything it
   leaves behind, its scratch files too (`HOME`, `TMPDIR`).
4. **Only behind the gatekeeper.** `--run-as-from` is refused without `--gate`, and does not go
   with `--run-as`. A project's user has no sign-in and is handed none.
5. **The wall of ADR-0027 is looked at for the user of each run,** before each run, as before.
6. **The engine needs no new right.** A folder is closed before it is handed over, so the four
   rights of ADR-0027 are enough. Finding 4 (the engine as the first user) is unchanged.
7. **`--run-as` stays** for a run that uses the owner's own sign-in (the way of slices 3c and 4c).

## Options considered

| Option | For | Against | Outcome |
|---|---|---|---|
| A user for each project, numbered by the engine | The system's own file rights; no new right, no install; one container as now | A job of no project shares one user with the other such jobs | Chosen |
| A container for each run | Stronger: nothing shared at all | The engine would have to drive Docker (a way to every container on the machine), or something new has to be installed | Not now |
| One user, and each run told to stay in its folder | Nothing to build | A run's tools are not held to a folder (ADR-0027) | Refused |
| A user per run, new each time | Even less shared | A project's folder is meant to be shared by the project's runs (ADR-0022) | Refused |

## Consequences

- Jobs that belong to no project all run as the first number, each in a fresh folder of its own
  attempt; one such run could read what another left. They carry what came with one event and
  nothing of a project. Left as it is, and said here.
- Two project names that come out as the same folder name share that folder and so its user.
  That was so before this decision and is unchanged.
- On a server, the range of numbers must be one the system allows the engine to become. That is
  set where the server is set up.

## Proof

- In the sealed container: 37 old and 570 engine tests pass (564 before). The 6 new tests: every
  project folder gets a number of its own and keeps it; another first number is refused and a
  list that cannot be read is never guessed; a user for each project is refused without a
  gatekeeper, with `--run-as`, and from user 0; a run as its project's user has a home and a
  scratch folder of its own, both closed, and is handed a placeholder and no key; nothing is
  started as a user who could read what is guarded, or when its user cannot be told; the command.
- Broken on purpose (every project given the same number, the gatekeeper no longer asked for, a
  folder left open to others): 3 of the new tests failed. Put back: all pass.
- A rehearsal in the container for real runs, sealed, no network
  (`sh scripts/real-run-in-container.sh projects-rehearse`): three projects, one run each, played
  by a stand-in that is told the exact names of the other projects' folders and homes, of the
  town and of its data, and tries to read each. The runs were users 20001, 20002 and 20003; each
  wrote in its own folder; each read nothing outside it; each folder and each home belonged to
  its own user, closed to all others.
- The same rehearsal with one user for every run (`projects-as-one-user`), to see that the
  witness is fair: the second run read three files of the first project, the third read six files
  of the other two, and the rehearsal ended as failed.
- The two older rehearsals were run again and held (`wall-rehearse`, `gate-rehearse`).
- **Not proven:** real Claude as a project's own user (it needs the owner's paid key behind the
  gatekeeper, and his yes); the same on a server.

## Undo

Revert the commits. No table changed. A work folder used with `--run-as-from` keeps its list and
its closed folders; the engine as the first user can still read them, and `--run-as` hands a
project's folder to its one user again at the next run.
