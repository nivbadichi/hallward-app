# The HallWard engine

> **The town below is replaced by [ADR-0052](../docs/adr/0052-the-app-is-a-company-with-projects.md).** The app now opens
> a software company with projects. Its engine is `src/company/`, started from `src/company/index.js`; its roles and
> process are compiled from the handbook into `company/company.json`. This page describes the town engine, which stays
> in the tree with its tests. The company still uses parts of it: the reading of Claude usage and the start of Claude.

A town of agents that one owner can manage: add an agent, edit it, pause it, retire it, safely.
Every agent is one record in a file, a program checks every record before anything is built on it,
and another program turns each active record into the file Claude itself starts an agent from.

This folder is the engine. It replaces an older, unpublished one and shares no code with it.
It has no dependencies: only Node 24 and what comes with it.

## What works today (slices 1a to 3b)

- The shape of an agent record: 26 fields, always all present, nothing else allowed.
- The check: twelve rules, each with its own name, plus two that guard the file itself.
- A sample town with seven agents, used by the tests. It holds nothing about a real person.
- One command that checks a town.
- The compile step: one command that turns every active record, with its face and its instructions,
  into Claude's own agent file. Nobody writes an agent file by hand.
- Managing the town: fifteen operations (add, activate, edit, pause, resume, move, clone, retire, bring
  back, roll back, set a budget, open and close a road, freeze and open the town), each all or nothing,
  each with a kept version and one line in the change log.
- The town's data: one SQLite file in a private folder, through Node's own `node:sqlite`.
- Events, stored once: the same event arriving twice is ignored.
- Triggers, kept in the town's definition: "this kind of event makes this kind of job for this agent or
  district". The owner adds, pauses, resumes and closes them; the check judges them.
- Jobs: a queue that survives a restart. An event makes its jobs, and they wait.
- A hold on the town: two programs can never change one town at the same moment.
- Runs: one record for every attempt at a job, closed once, never deleted.
- The version pin: a job remembers the version of its agent from the moment it is made.
- The ledger: it tells apart "ran, with a result", "ran and found nothing", "ran and failed" and "did not run".

- The guard: before any job starts it asks whether the town is open, the agent active, the hours
  quiet, the money there, and what level the kind of job has.
- A worker that takes one job past the guard, with a stand-in playing the agent, from start to finish.
- Surviving a crash: a worker renews its hold on a job while it works; when a worker dies, its job is
  put back, runs once more and is recorded once. A watchdog look finds what a dead worker left.

- The real body: one run of the Claude command per job, in a fresh folder, with only the tools the
  guard allowed. Built and tested against a stand-in program.

- The first real run is done (2026-12-01): one harmless job by real Claude, in its own container,
  started by hand. `sh scripts/real-run-in-container.sh rehearse` walks the same road with a stand-in.

- The whole town working together: an agent that finished a job asks for work to be handed on, and
  the engine decides along the roads. The checker is never the maker. A refused hand-over reaches the lead.

- Stuck work is noticed: a run is stopped at its time limit, a job is given up after its last try and
  reported once, and `hallward supervise` is one look for a worker that went silent, a job that is late,
  and work that waits for an agent who will not take it.

- The first real project is done (2026-12-01): your sentence, six runs by four agents, a one-page guide.
  It found three faults ([ADR-0025](../docs/adr/0025-what-the-first-real-project-showed.md)), all mended:
  the serious one, that an agent could read the town's data file, by a wall: a real run is another user
  of the system and cannot enter the town's folders
  ([ADR-0027](../docs/adr/0027-a-run-is-another-user-walled-off-from-the-towns-own.md)). The wall is
  proven with a stand-in that goes looking, and one real job was done behind it by real Claude
  (2026-12-01).

- The town remembers: notes kept by place (the owner, the town, a district, an agent, a project), one
  short standing note per place that is always handed to whoever may read it, and an archive nothing is
  ever deleted from. An agent reads and writes only the places its record gives it.

- Notes of an older memory can be brought in: only what your list names, with the private parts left
  out, each note marked with where it came from, and taken back with one command.

- A job that needs your yes is parked before it starts, and only your answer to its own question lets
  it go on. A question that stays open is reminded of three times and then no more.

- The town is awake while a job is active and dormant otherwise. After something arrives, one
  command (`hallward wake`) does what may start, waits only for a job with a known moment, and then
  lets go: no program runs and nothing is held. Nothing looks at the town by the clock.

Not yet: the server, and a screen. Nothing in the engine calls `wake` by itself: whatever brings an
event calls it. The tests start no Claude; the only program any test starts is a stand-in for it.

## Check a town

```bash
node engine/bin/hallward.js check engine/sample-town
```

```
Town: Sample town (7 agent records)
  accepted  ambrose
  accepted  douglas
  ...
7 accepted, 0 refused
```

A refused record names its rule and says what is wrong:

```
  refused   douglas   lead-has-no-acting-tools: the lead may not hold a tool that edits or runs: run_commands
```

The command only reads. It ends with 0 when the whole town is accepted, 1 when anything is refused,
2 when it is misused.

## Compile a town

```bash
node engine/bin/hallward.js compile engine/sample-town --out engine/compiled/sample-town
```

```
Town: Sample town (7 agent records)
  written    ambrose.md
  written    douglas.md
  ...
7 agent files: 7 written, 0 unchanged. 0 agents without a file. 0 old files removed.
```

The command runs the check first. For a town the check refuses it writes nothing at all. Run it a second
time and every file is `unchanged`: the same town always gives the same bytes.

- Only an `active` agent gets a file. A draft, a paused and a retired agent get none (`no file`).
- The file of an agent who is no longer active is removed (`removed`), so it cannot start that agent.
- A file the compile step did not make is never changed or removed. If one sits under a name the step
  needs, the compile stops and changes nothing.
- The output folder is required, and may not be the town's folder, inside it, or around it.
  Compiled files are outputs: delete them and make them again whenever you like.
  `engine/compiled/` is ignored by git.

What a compiled file holds:

```
---
# HallWard agent file. Made by the compile step; never edited by hand.
# Record: agents/douglas.json, version 1.
name: "douglas"
description: "The lead. Give him every new project, ..."
model: fable
tools: Read, Grep, Glob
permissionMode: dontAsk
skills:
  - "capability-check"
  ...
mcpServers:
  - "mail"
  ...
---

# Douglas

- Role: ...
- Goal: ...
- Reports to: nobody. You are the lead of the town.
- Checks in others' work: fit_to_request
- May hand work to: prudence, nigel, rupert, pippa, sterling, ambrose

(the face file, then the instructions file)
```

| In the record | In the agent file |
|---|---|
| `id`, `description`, `version` | `name`, `description`, the comment line |
| `model`: `strongest`, `strong` | `model`, through the one table in `src/compiler.js`. Real model names appear only there |
| `tools`: `read` / `search` / `write_files` / `run_commands` | `Read` / `Grep`, `Glob` / `Edit`, `Write` / `Bash`. Nothing else, and never an empty list |
| `apps` | `mcpServers`: the apps it may read or change. No app tool is handed out yet |
| `max_level` | Nothing is opened by it: every agent gets `permissionMode: dontAsk` |
| `limits.max_turns` | `maxTurns`, when set |
| `skills` | `skills` |
| `name`, `role`, `goal`, `reports_to`, `checks_for`, `hands_to`, the face, the instructions | The instructions, in that order |

The rest of the record is not compiled; the engine enforces it. Why the file is built this way:
[ADR-0008](../docs/adr/0008-the-compile-step.md). Why an agent gets these tools and no more, and what is
still open: [ADR-0009](../docs/adr/0009-what-a-compiled-agent-may-do.md).

When the compile step changes on purpose, the stored expected files are remade and read in review:

```bash
node engine/bin/hallward.js compile engine/sample-town --out engine/test/expected/sample-town
```

## Manage a town

Never edit a town's files by hand once it is in use: change it with these commands. Each one is one
operation. It builds the town as it would be, runs the check on that, compiles it, and only then writes
everything together: the town's files, the kept version, the agent files, and one line in the change
log. If the check refuses, nothing at all changes. Every command needs `--out <folder>`, the folder the
agent files go to, and the town's data folder ([below](#the-towns-data-events-triggers-and-jobs)): `--data <folder>`,
or the setting `HALLWARD_DATA` set once. Both are written `...` below.

| Command | What it does |
|---|---|
| `hallward add <town> <id> [--set field=value]... [--from <file.json>] [--persona <file>] [--instructions <file>] ...` | A new agent from `template/agent.json`. Always a draft |
| `hallward activate <town> <id> ...` | A draft becomes active. The only way it ever does |
| `hallward edit <town> <id> [--set field=value]... [--persona <file>] [--instructions <file>] ...` | Changes fields, the face, the instructions |
| `hallward pause <town> <id> ...` / `resume` | Its work waits / it works again |
| `hallward move <town> <id> --district <district> ...` | Another district; its shelf of shared notes moves with it |
| `hallward move <town> <id> --host <machine> ...` | Another machine |
| `hallward clone <town> <id> <new id> [--name <name>] ...` | A new draft: the same work parts, a blank face, no budget |
| `hallward retire <town> <id> ...` / `bring-back` | No more work; the record stays / back, as a draft |
| `hallward rollback <town> <id> --to <version> ...` | Back to a kept version, written as a new version |
| `hallward budget <town> agent <id> <amount\|none> ...` | Also `district <id> <amount\|none>`, `town <amount\|none>` and `run <amount>` (the most one run may cost: 0.5 to 20 in halves) |
| `hallward road <town> open\|close <from> <to> ...` | Who may hand work to whom. A road is one-way |
| `hallward freeze <town> ...` / `open` | The town's one switch. Frozen: nothing starts by itself |
| `hallward changes <town>` | The change log, oldest first |
| `hallward versions <town> <id>` | The versions of an agent the town keeps |
| `hallward recover <town>` | After a run that was cut short: every file back as it was. It needs the data folder too, so it waits for an operation that is still at work |

`--set` reads its value as JSON when it is JSON (`--set 'tools=["read","search"]'`, `--set budget=3`)
and as plain text otherwise (`--set goal=Every sum is right`).

```
$ hallward pause engine/sample-town nigel --out engine/compiled/sample-town
Nigel is paused (reason: owner). Its work waits.
  version    nigel 1 -> 2
  warning    nigel: these kinds of job wait while this agent is paused, nobody else is active for them: build_slice, ...
  removed    nigel.md (its agent is no longer active)
  change log line 1: #1  2026-11-26T12:00:00.000Z  the owner  pause  agent:nigel  version: 1 -> 2; status: active -> paused; pause_reason: null -> owner.
```

A refused command says why and changes nothing:

```
$ hallward retire engine/sample-town sterling --out engine/compiled/sample-town
Refused. Nothing was changed.
  ...
  refused   the town itself  work-stays-covered: no active agent checks "risk"
```

What the operations keep, whatever is asked of them ([ADR-0011](../docs/adr/0011-the-operations-and-who-may-do-them.md)):

- **Nothing is deleted.** Retiring keeps the record. A closed road stays on the map as closed. Rolling
  back writes a new, higher version and keeps the one it left. The change log only grows.
- **Every accepted change to an agent raises its `version` by one** and adds exactly one line to the change log.
- **A draft becomes active only through `activate`.** `status`, `version`, `pause_reason` and `id` cannot
  be set by hand; a roll back or a bring-back never activates.
- **Only the owner flips the freeze switch**, and `freeze` works even in a town the check refuses.
- **A pause makes work wait** and is only warned about. **Work may not vanish:** retiring the only agent
  for a kind of job, or taking the kind away from it, is refused until another agent holds it.
- The engine itself may pause an agent (budget used up, or runs failing) and wake one it paused for
  budget, with its reason in the change log. Nothing else, and no agent may change the town at all.

To see every command once, on a throwaway copy of the sample town: `node engine/scripts/tour.js`.

### All or nothing, also when the program is stopped

Before an operation touches anything it writes the old content of every file it will change into
`operation-in-progress.json` inside the town. Removing that file is the moment the operation counts as
done. If the program stops in between, the file is still there: `check`, `compile` and `changes` then
refuse to read the town, and `hallward recover <town>` (or simply the next operation) puts every file
back as it was. Why this way: [ADR-0010](../docs/adr/0010-operations-are-all-or-nothing.md).

### The registry: kept versions and the change log

```
<town>/registry/changes.jsonl                    one line per accepted operation: when, who, which, on what, before, after
<town>/registry/versions/<id>/<n>/record.json    agent <id> as it was at version <n>, with persona.md and instructions.md
```

They live inside the town ([ADR-0012](../docs/adr/0012-kept-versions-and-the-change-log.md)). The change
log moves to the town's data when something needs it there
([ADR-0016](../docs/adr/0016-what-slice-2a-carries-on.md)).

## The town's data: events, triggers and jobs

What changes every minute is kept apart from the town's definition, in a private folder holding one
file, `hallward.db`. Every command that needs it is told where it is: `--data <folder>`, or the setting
`HALLWARD_DATA`. There is no default place, and the folder is refused when it is the town, inside it,
with the agent files, or inside a code repository
([ADR-0014](../docs/adr/0014-where-a-towns-data-lives-and-the-hold-on-a-town.md)).

```bash
export HALLWARD_DATA=~/hallward-data/sample        # once; anywhere outside a repository
node engine/bin/hallward.js triggers engine/sample-town
node engine/bin/hallward.js event engine/sample-town mail new --key message-1
node engine/bin/hallward.js event engine/sample-town mail new --key message-1     # the same event again
node engine/bin/hallward.js jobs engine/sample-town
```

```
Event 1 is stored (mail/new, key message-1).
  job 1    triage_email for prudence, level alone, by the trigger mail-triage
1 job(s) made. Nothing is started: jobs wait in the queue.

Event 1 was already taken (mail/new, key message-1). Nothing new was made.

#1  queued    triage_email for prudence at version 1, level alone, priority 6, by the trigger mail-triage, from event 1
```

| Command | What it does |
|---|---|
| `hallward triggers <town>` | The town's triggers, one line each |
| `hallward trigger <town> add <id> --on <source>/<type> --kind <job kind> --agent <id> \| --district <id> [--pass <name,name>] [--priority <1 to 9>] [--due <minutes>] ...` | A new trigger, active. Refused when the agent, the district or the kind does not exist, or the agent does not hold that kind |
| `hallward trigger <town> pause <id> ...` | Its events make no job until it is resumed |
| `hallward trigger <town> resume <id> ...` | Active again. Events that came during the pause stay without a job |
| `hallward trigger <town> close <id> ...` | Closed for good. It stays in the file |
| `hallward event <town> <source> <type> --key <key> [--payload <file.json>]` | Takes one event: stores it, and when it is new, makes the jobs its triggers ask for |
| `hallward events <town>` | The last 50 events |
| `hallward jobs <town>` | Every job, with its state, its level and the version of its agent it is pinned to |
| `hallward runs <town>` | The ledger: every attempt at a job and how it ended |
| `hallward start <town> <job number> --body claude --work <folder> --run-as <user number>:<group number> [--run-home <folder>] [--claude <command>] [--gate <address>]` | The same job done by real Claude, in its own folder under `--work`, started as another user who cannot read the town's data or files. Without `--run-as`, or as a user who could read them, nothing is started. With `wake`, one of the two commands that can start Claude ([ADR-0020](../docs/adr/0020-the-real-body.md), [ADR-0027](../docs/adr/0027-a-run-is-another-user-walled-off-from-the-towns-own.md)) |
| `hallward start <town> <job number>` | You start this one job yourself, even in a frozen town or in quiet hours. A stand-in plays the agent |
| `hallward work <town>` | The town does what is due, one job after another. Never when frozen, paused or in quiet hours |
| `hallward wake <town> [--to <letterbox folder>] [--body claude ... as for start]` | One waking: every job that may start is done, a job with a known moment is waited for, and then the town is dormant. Called again while the town is awake, it only leaves a knock. Never when frozen, paused or in quiet hours |
| `hallward awake <town>` | Looking: is the town awake, and since when, or dormant |
| `hallward watch <town>` | One look for work a stopped worker left behind. It is put back; nothing is started |
| `hallward quiet <town> <from> <to> [--zone <time zone>] ...` | The quiet hours, as two clock times in the town's time zone; `quiet <town> none` for no quiet hours |

**An event** is stored once. Two events are the same when they have the same source and the same key;
the key is the source's own name for what happened (the id of a message, the number of a run, the time
slot of a clock tick). An event with no key is refused.

**A trigger** has ten fields, always all present:

| Field | Holds |
|---|---|
| `id` | A lower-case word. A closed trigger keeps its id |
| `source`, `type` | The event it answers |
| `kind` | The kind of job it makes. It must be in the engine's table |
| `agent` or `district` | Who gets the job: one of the two, the other is `null`. A district means the one agent there who holds that kind |
| `pass` | Which top-level names of what the event carries are handed to the job. Nothing else is |
| `priority` | 1 (first) to 9 (last) |
| `due_in_minutes` | `null`, or how long after the event the job is due |
| `status` | `active`, `paused` or `closed` |

**What an event can never decide:** who gets the job, what kind it is, or what it may do. The first two
come from the trigger; the level of a kind of job is in the engine's code (`src/job-kinds.js`) and is
read from there every time, never stored and never read from an event. Four things are never a job, for
anyone: `delete`, `move_money`, `change_security`, `lift_freeze`.

**What happens, by the state of things:** a paused trigger makes no job and says so on the timeline; a
paused agent's job is made and waits; a draft gets no job until it is activated; an agent cannot be
retired while a trigger still sends it work; in a frozen town jobs are made and wait. A town with an
operation cut short, or one the check refuses, gets no work at all, and the event is not stored, so it
can be brought again. Why: [ADR-0015](../docs/adr/0015-events-once-and-triggers-as-data.md).

**Making a job starts nothing.** Jobs are made and wait; whether one may start is the guard's question.

### The guard

Before any job starts, the guard asks, in this order:

| # | Question | When the answer is no |
|---|---|---|
| 1 | Is this kind of job in the engine's table? | It cannot run |
| 2 | Is the agent, as it is now, there and active? | Retired or draft: it cannot run. Paused: it waits |
| 3 | Does the agent still hold this kind of job, within its highest level? | It cannot run |
| 4 | Is the town open? | It waits, unless you started this job yourself |
| 5 | Is it outside quiet hours? | It waits, unless you started this job yourself |
| 6 | Is there money left today, for the agent, its district and the town? | It waits for budget, for you too |
| 7 | For a job at level `ask`: did you say yes to this very job? | It is parked, and you are asked once |

- **No budget set means nothing to spend.** Give the town, the district and the agent a daily budget
  (`hallward budget ...`) before anything can start.
- A job over budget waits apart (`waiting_budget`) and comes back on a new day or when you raise the
  budget. **One notice** is written per purse and day, however many jobs wait.
- **A word before a purse is empty.** When a purse is four fifths used, one line is written for that
  purse and day (`budget_warning`); the job still runs
  ([ADR-0031](../docs/adr/0031-a-ceiling-on-every-run-and-a-word-before-a-purse-is-empty.md)).
- A job the guard holds back is marked "did not run" once, with the reason.
- **The tools a run gets** are the agent's tools as its record says now, less any the pinned version did
  not have.

### Your yes, and the questions that wait for you

Some kinds of job are done only on your yes (level `ask`: posting, releasing).

- Such a job is **parked before it starts**. It reaches no agent, so it holds no tool at all. You are
  asked once, with two ready answers: yes or no.
- **Only your answer to that very question moves the job.** Yes puts it back in the queue; no ends it.
  Nothing a job carries, nothing an agent says and no other question's answer counts. Starting the job
  yourself does not count either: the question says exactly what will be done.
- Other questions have no job waiting on them (a job late twice, too much on the lead's desk, a
  hand-over nobody could sort out). You answer those in your own words, and the answer is kept.
- A question that stays open is **reminded of once a day, three times, and then no more.** It stays
  open; a parked job does not expire, and your yes works whenever it comes.

| Command | What it does |
|---|---|
| `hallward questions <town>` | The questions that wait for you, each with how to answer it |
| `hallward answer <town> <number> <answer>` | You answer one question. A job that waited on your yes goes on, and no other |

```console
$ hallward questions my-town
#1  2026-12-02T09:00:00.000Z  pippa is asked to do "send_or_post" (job 4, project owner:fair). This kind of job is done only on your yes. May it be done?
    answer with: yes or no (job 4 waits on it)
1 question(s) wait for you. Answer one with: hallward answer <town> <its number> <your answer>
$ hallward answer my-town 1 yes
Question 1 is answered: yes. Job 4 is back in the queue; nothing else was released.
```

Why: [ADR-0030](../docs/adr/0030-a-job-that-needs-a-yes-is-parked-and-only-his-answer-moves-it.md).
- The town is never held while an agent works, and at most one job starts per call.

```
$ hallward work <town>
  waits  job 2 (triage_email for prudence): the town is frozen
No job was started.

$ hallward start <town> 2
Job 2 (triage_email) was done by the stand-in agent as prudence at version 1, level alone, with the tools: read, search, write_files.
  run 4: ran and found nothing. The job is now done. Cost: not reported.
```

Why each rule: [ADR-0018](../docs/adr/0018-the-guard-and-the-worker.md).

### Hand-overs: one agent passing work to another

An agent that finished a job may ask, in its report, for work to be handed on: who it goes to, the kind
of job, and what goes with it. The engine decides. It goes through only when the kind is a real job,
the other agent takes work, the giver's record lists that agent, a road is open between their
districts, the other holds that kind of job, and, for a check of somebody's work, **the checker is not
the one who made it**.

- A hand-over that goes through is a new job in the same project, pinned to the receiving agent.
- A hand-over that is refused is not dropped: it becomes a job for the lead to sort out, saying what was
  asked and why it was refused. When nobody is left to sort it out (it came out of the lead's own sorting
  job), it becomes one question for you.
- Whose work a job is about does not change because somebody checked it: a checker can be asked to check
  the same work again, and the writer is never handed the check of what it wrote
  ([ADR-0026](../docs/adr/0026-through-a-check-the-maker-stays-and-a-refusal-with-nobody-left-is-a-question.md)).
- The lead never gets a tool that edits or runs: it hands work out.
- The town works on at most three jobs at once, or the number written in `town.json` under
  `limits.max_running`.

A scripted project in the tests goes: your sentence, the lead, a specialist, a checker, the lead's last
check. Why: [ADR-0022](../docs/adr/0022-hand-overs-the-maker-and-the-cap.md).

**A real agent asks the same way, in words.** Its job card lists whom it may hand work to and the kinds
of job each holds. To ask, it ends its last message with one line `HAND-OVERS:` and a JSON list of
`{ "to", "kind", "payload" }`. The engine judges every item as above. A request that cannot be read hands
nothing on, and the run's result says why.

**A project has one folder.** Every run of a project works in `project-<name>` inside the work folder,
so the checker finds what the specialist made. What came with each job of the project is kept there too,
in `briefs/`, so a later run can read what an earlier one was told. A job with no project keeps a fresh
folder per attempt.

```console
$ sh scripts/real-run-in-container.sh project-rehearse     # a whole small project, with a stand-in program
$ sh scripts/real-run-in-container.sh project "<sentence>" # the real one: the owner's sentence and his yes
```

The script behind both (`scripts/first-real-project.js`) types the engine's own commands on a throwaway
copy of the sample town: budgets, one rule, the sentence, then your own start of each waiting job, one
after another, at most eight. It prints who did what, the minutes, turns and cost of each run, every
hand-over, and what is in the project's folder. Why:
[ADR-0024](../docs/adr/0024-a-real-agent-hands-work-on-and-a-project-has-one-folder.md).

### When a worker dies

- While an agent works, the worker renews its hold on the job every third of a lease (a lease is two
  minutes). A job that takes an hour keeps its hold for an hour.
- A worker that dies stops renewing. Once its hold has run out, the next `start`, `work` or `watch` puts
  the job back in the queue and closes the run it left as "ran and failed (the worker stopped before it
  reported)". The job then runs once more, as a new attempt, and is recorded once.
- A job that is left like this on each of its three tries is given up (`dead`), with every try on record.
- A worker that was only slow and reports after its run was closed is told so; its report is not used.
- `hallward watch <town>` is one look for what a dead worker left. It puts back only what died, writes
  one line on the timeline, and starts nothing. Nothing calls it by the clock: every waking begins
  with this look (see "Awake and dormant" below).

Why: [ADR-0019](../docs/adr/0019-surviving-a-crash.md).

### Awake and dormant

Your ruling: "if a job is active it needs to stay awake, if not stay dormant". Nothing looks at the
town by the clock.

- **Dormant** means no program runs for the town and nothing is held. It costs nothing.
- **Something arrives** (an event, your answer to a question, your own change to the town) and
  whatever brought it calls `hallward wake <town>` once. That call is the town's one waker.
- **A waking** works in passes: one look for stuck work, then every job that may start, one after
  another, then your letters when `--to <letterbox folder>` is given. The guard decides about every
  job as it does for `work`.
- **It stays awake for a job that can go on without you**: one that waits for its next try, for the
  end of quiet hours, for the new day after today's money was used up, or that another program is
  working on. It waits for that moment with one timer, not with looks.
- **It does not stay awake for a job that waits for you**: your yes, a frozen or paused town, a
  paused agent, a purse you never gave a budget. Your own act is what arrives next; call `wake`
  after it.
- **Calling `wake` twice, or at the same moment, is safe.** The second call finds the town awake,
  leaves a knock and ends. The waker sees the knock before it lets go and looks once more, so
  nothing that arrives is lost between "nothing left" and "dormant". A knock also ends a wait early.
- **A waker that dies** stops renewing its hold. The next `wake` after two minutes takes over and
  puts back what it left. Nothing notices a dead waker while nothing arrives: on a server, whatever
  starts `wake` must start it again when it ends with an error.
- `hallward awake <town>` says which it is now.

```console
$ hallward event my-town mail new --key message-7
$ hallward wake my-town --to ~/hallward-letters
The town woke.
Job 4 (triage_email) was done by the stand-in agent as prudence at version 1, level alone, with the tools: none.
  run 6: ran and found nothing. The job is now done. Cost: not reported.
The town is dormant again. 1 job(s) were started in this waking.
```

`sh scripts/real-run-in-container.sh wake-rehearse` walks all of it in the container for real runs,
sealed, with the stand-in program. Not yet tried with real Claude.

Why: [ADR-0036](../docs/adr/0036-awake-while-a-job-is-active-dormant-otherwise.md).

### The letterbox: how a word from the town reaches you

- `hallward post <town> --to <letterbox folder>` is one look. Every new word for you (a question, a
  reminder, a warning about a purse, a job that was given up) becomes one small file in that
  folder, once. A look that is cut short writes the same files again, with the same words.
- A letter is whole or absent, and readable by its owner alone. A question's letter carries its
  number and its ready answers; you still answer with `hallward answer`.
- The letterbox is kept apart from the town's folder, its data and any code repository.
- The engine sends nothing and deletes no letter. What carries a letter to your phone is outside
  the engine and is not built yet. `hallward wake <town> --to <letterbox folder>` writes the letters
  at the end of each pass of a waking; nothing calls `post` by the clock.

Why: [ADR-0034](../docs/adr/0034-a-letterbox-for-the-owners-words.md).

### A sealed copy of the data, and bringing one back

- `hallward backup-key <file>` makes the key that seals the copies. Keep it apart from them, and
  keep it safe: a lost key opens no copy.
- `hallward backup <town> --to <folder> --seal <key file>` makes one whole copy of the data, right
  even while the town works. It is checked, sealed, written under a new name, and opened once more
  before it is called a copy. There is no unsealed copy.
- `hallward backup-look <copy> --seal <key file>` says whether a copy is sound and what it holds.
- `hallward restore <town> --from <copy> --seal <key file>` brings a copy back, only into a data
  folder that holds nothing yet. Nothing is ever written over: not data, not a key, not a copy.
- A copy is refused inside the data folder, and beside its key. The engine deletes no copy and sends
  none anywhere; nothing calls `backup` by the clock yet.

Why: [ADR-0033](../docs/adr/0033-a-sealed-copy-of-the-towns-data-brought-back-once.md).

### A user for each project

- With one user for every run, a run of one project could read another project's folder. With
  `--run-as-from <first user number>` on `hallward start ... --body claude`, every project's runs are
  started as a user of that project's own, counted up from that number. A number, once given, never
  changes and is never given twice.
- A project's folder, and a home of its own for what a run leaves behind, are closed to everybody
  but that user. The list of which project is which user is the engine's alone.
- It goes only with `--gate`: a project's user has no sign-in and is handed none.
- `sh scripts/real-run-in-container.sh projects-rehearse` tries it with three projects and a stand-in
  that is told the exact names of the others' folders: each run must be a different user and read
  nothing outside its own folder. `projects-as-one-user` is the same with one user for all, and
  shows the fault on purpose.
- Not tried with real Claude yet: that needs the paid key behind the gatekeeper.

Why: [ADR-0035](../docs/adr/0035-a-user-for-each-project.md).

### The key stays outside the run

- A run of an agent can read files and run commands, so a key it runs with is a key it can read and
  send anywhere. So a run is never handed a key: before any run starts, the real body takes off
  whatever key or sign-in its own surroundings hold.
- With `--gate <address>` the run is told to send its requests to the gatekeeper at that address,
  with a placeholder where the key would be. The gatekeeper (`gatekeeper/gatekeeper.js`, a program of
  its own) throws away whatever key a request brings, puts the real one on, and sends the request to
  Anthropic and nowhere else. It passes only thinking (`POST /v1/messages`) and counting; anything
  else is refused there. It reads the key once, from a file, and never prints, logs or returns it.
- The run's container sits on a closed network where the gatekeeper is the only thing that answers.
  `sh scripts/real-run-in-container.sh gate-rehearse` tries all of it with a pretend key, a stand-in
  for Anthropic and a stand-in agent that goes looking: it must think through the gatekeeper, reach
  nothing else and not find the key. `gate-own-rehearse` is the same with the run started as the
  project's own user, the way an always-on town starts a run.
- No part of the engine itself listens to a network or speaks to one. A test holds that.
- Not tried yet: real Claude through the gatekeeper with a real key (the owner's key and his yes).

Why: [ADR-0032](../docs/adr/0032-the-key-stays-outside-the-run.md).

### A real run on the person's own computer (no wall, a guard of rules)

On the person's own computer there is no second user to wall a run off, so the app (and only the app)
may ask for the body in a mode of its own: `createClaudeBody({ ownComputer: { secret } })`. There is no
flag on the command for it: `hallward start --body claude` and `hallward wake --body claude` refuse
without the wall exactly as before, and `--own-computer` there is misuse (code 2). Why and what is given
up: [ADR-0040](../docs/adr/0040-a-real-run-on-the-persons-own-computer.md).

**This is a protection of rules, not a wall.** The guard sees what an act looks like, not what it
does; a program built to go round it is not stopped by it.

**The plan way, the main way** ([ADR-0045](../docs/adr/0045-a-real-job-runs-on-the-persons-own-claude-plan.md)):
`createClaudeBody({ ownComputer: { plan: true } })`. The run is the person's own Claude program, signed in by him to his
own Claude plan in Claude's own window; the engine never sees, keeps or passes on that sign-in. No gatekeeper (one given
with it is an error), every name a key, a sign-in or a switch to another provider goes by (`TAKEN_OFF_NAMES`) is taken off
the run without regard to case, and so are `POSIXLY_CORRECT`, the start-up files `CLAUDE_ENV_FILE`, `BASH_ENV` and `ENV`,
and `GREP_OPTIONS` and `RIPGREP_CONFIG_PATH` (`SHELL_SHAPE_NAMES`: with the first, grep reads the words after its first
file as files; a line that names it stops, and the words of grep and rg are read in one walk from the left, so a flag's
value, even `-e`, `--` or `-`, is never taken for the pattern's flag or the end of the flags), the look stops reads of Claude's own folder and `~/.claude.json` (on Windows also in
Git Bash's spellings, `/c/...`; never through `~name`, a file stuck to a flag, a stream, or Git Bash's own root such as
`/proc` or `/etc`; the pattern of a search is not a place), no key helper, no
`--bare`, and the look before every act as in the key way. The key way below (`{ secret }` with a gatekeeper) is the second way.

**The money, in both ways** (ADR-0045 decision 3): a run is told, with `--max-budget-usd`, the smallest of one dollar
and what is left today in each of its purses (the town's own daily limit is the third purse; ADR-0049), in whole cents; with less than a cent left the job waits for money. Runs may overlap, so a run's whole
ceiling is written to the day when it starts and the difference when its cost is known. A run may pass its ceiling by
what the step it is in costs; under a plan the dollars are Claude's own estimate of use, not a charge. A run told less
than a whole run's ceiling (what was left today) that stops at it leaves its job waiting for money, not closed, and
gives its try back; the job starts again at most once a fresh day (counted from the day its short run started), and only
when the guard gives it money. A job stopped short three times ends, and says to raise the day's budget or the run ceiling.

- A run in the mode is started as the person's own user, is handed no key, brings the launch secret where
  a key would go, and sends its requests to a gatekeeper on this computer. Each run is recorded as not
  walled off (a timeline line `run_not_walled`, and `walled_off: false` in the run's result).
- The gatekeeper in this mode (`node gatekeeper/gatekeeper.js --own-computer`) is started by the app and
  reads two lines on standard input, each ending in a newline, and nothing else: `key <the key>` and
  `secret <the launch secret>` (32 to 256 letters, digits, `_` or `-`; never the key). It listens on
  `127.0.0.1` only, says `HALLWARD_GATEKEEPER_PORT=<number>` first, refuses to start if a key file, an
  address or a port is set, refuses any request with an `Origin` (403), any with another host name (403)
  and any without the secret (401), and ends when its input ends. No file holds the key.
- Before every act of an agent a hook (`src/act-hook.js`, with `src/act-guard.js`) looks at it, and an act
  passes only when it is proven to be looking: a reader that tracks the quotes of bash and PowerShell goes
  through the line, and anything it cannot follow (a backtick, `$`, a parenthesis, a redirect in any form, a
  command that is a path, an unquoted `*`, `?` or `[` in bash, a path on another computer in any spelling, a
  quote that does not balance) is stopped as unsorted. Only a short list of commands that only look passes
  (`ls`, `cat`, `grep`, `rg`, `head`, `echo` and a few more, without a flag that writes or runs a program);
  **no `git` command passes at all**, `sort`, `date`, and a program that runs another do not either. A line
  passes only if every command in it does. The hook exits 0 and says nothing for an act that passes, and
  exits 2 with the reason for everything else, and for every fault inside it (a time-out of the hook itself is
  not covered, and is not proven). **Only plain documents are written:** by Claude's own tools and by `touch`, a
  name must end in `.md`, `.txt`, `.json`, `.csv`, `.tsv`, `.yaml`, `.yml` or `.log`, stay in the run's folder
  (links already in it are followed to where they really lead), and never be `.git`, `.claude`, `.mcp.json`,
  `CLAUDE.md`, `CLAUDE.local.md`, `.gitattributes`, `desktop.ini`, a Windows device name (`NUL`, `CON`,
  `COM1` ... `COM9`, `COM0`, `LPT0`, the superscript digits, also with blanks or dots before the ending), a name that
  begins with `-`, `HEAD` or `config` at the top of the folder, any name that begins with a dot at any depth (`.vscode`, `.env`),
  and a short list of settings names that tools act on (`package.json`, `tsconfig.json`, `tasks.json`, `launch.json`,
  `settings.json`, `devcontainer.json`, `docker-compose.yml`, `compose.yml`, `mkdocs.yml` and a few more, whatever the case).
  A symbolic link or junction on the way (also one that leads nowhere), and an existing file with a second hard link, are
  refused outright. The list of names is a short list, not every file a program may read: a plain document with another
  name is still written, and what a program does with it is not looked at. In PowerShell only
  its own cmdlets and aliases pass (no `rg`, `grep`, `head` and the like), and a word that still holds a quote,
  an unquoted `*` or `?`, stops. `rg` with `z` in any short-flag group and `diff` with `l` in one or any
  `--p...` flag stop. Any two of `/` and `\` in a row, the `\??\`
  prefix and `::` stop a word, or a path given to a read or write tool, as a path on another computer (a web
  address is let through only as an argument of `curl` or `Invoke-WebRequest`; the whole word is checked
  against a web address first, and only a word that is not one is split at `,` and `:` in PowerShell).
- **In this version no yes of the owner opens any act an agent wrote.** What the look stops is only told to
  him; nothing is parked, no job is made out of a stop, the hook has no second file to open by, and the deny
  list is the same for every job. Sending will come later as a send the engine builds itself. The few shapes
  of `curl` and PowerShell's `Invoke-WebRequest`/`Invoke-RestMethod` that are named as a send only decide
  which kind the owner is told it was.
- Under it, layers that do not depend on it: Claude's own deny list is handed to the run in the same
  settings; the run is started with `--setting-sources=`, `--strict-mcp-config` and
  `--disable-slash-commands`, so none of the person's or the project's settings, hooks, plugins, servers or
  commands are loaded; and before each run the hook's own command is tried once on a known delete, and the
  run is not started unless it is stopped. The deny list also names `node`, `python`, `powershell`, `pwsh`,
  `bash`, `sh`, `cmd`, `find` and `git`, and the run's surroundings carry no git setting of the engine's, and
  `safe.bareRepository=explicit`, `core.fsmonitor=false` and a `GIT_CEILING_DIRECTORIES` above the work folder.
  Claude is started from one absolute path outside every folder a run works in (`resolveClaude` in
  `src/real-run.js`), never from a name found in a run's own place, and on Windows only from an `.exe` (the
  body refuses anything else itself in this mode).
- A stop becomes a question that tells the owner what was wanted and that it was not done, in his words
  ("the engine does not do this for anyone, so nothing waits on your answer; if you want it done, do it
  yourself"). The question holds what was tried, cut at 160 characters; how the app's screen shows it was not
  looked at.
- Ceilings: one US dollar a run (told to Claude too) and three a day for the whole town; a job that
  would pass the day's three waits for the next day. A run whose price is not told, that was stopped, ran
  out of time or crashed is charged the whole dollar against the day (its own record keeps the truth: an
  unknown price stays unknown). In this mode a run has no second try of its own (no retry after a slow
  start), so a run is one program and at most one dollar; a job the town tries again after a crash is a new
  attempt and is charged again.
- Not tried with a real Claude (to check before the first real run): that it honours the hook and its
  exit code 2, what a hook time-out does, what `--setting-sources=` with nothing after it does, the deny
  rules' syntax, and the Windows quoting of the hook's command. See [ADR-0040](../docs/adr/0040-a-real-run-on-the-persons-own-computer.md).

### When work is stuck

- **A run has a time limit**: the agent's `limits.max_minutes`, or 30 minutes when the record leaves it
  empty. At the limit the worker tells the body to stop, stops waiting, and records a failed try.
- **A job is tried a set number of times**: the agent's `limits.max_tries`, or three. After the last try
  it is given up (`dead`) and never started again.
- **A run has a ceiling on money and on steps.** The most one run may cost is the town's
  `limits.max_usd_per_run` in `town.json` (the owner sets it in the app's Budget tool, from 0.5 to 20 dollars, or with
  `hallward budget <town> run <amount>`), or 1 US dollar when the town names none, on the person's own computer as well
  (ADR-0049); the most steps are
  the agent's `limits.max_turns`, or 40. Claude itself stops at either. A run stopped at its ceiling is
  given up at once and not tried again by itself: a second try would spend the same again
  ([ADR-0031](../docs/adr/0031-a-ceiling-on-every-run-and-a-word-before-a-purse-is-empty.md)). Not yet
  tried with real Claude.
- **`hallward supervise <town>` is one look for stuck work.** It starts nothing.

| It notices | What it does, once |
|---|---|
| a job whose worker died | puts it back, like `watch` |
| a job still held, with no report for longer than its limit and a minute | takes it away: a failed try |
| a job given up after its last try | one line on the timeline, and a job for the lead to sort out |
| a job past its due time | a note; still open an hour or more later, one question for you, then nothing more |
| a paused agent with work that could be done | a job for the lead to sort out |
| a job waiting for a retired agent | a job for the lead to sort out; the job stays on record |
| more than ten things waiting for the lead | one question for you, once a day |

When the stuck one is the lead itself, you are asked instead. `hallward questions <town>` lists the
questions that wait for you, and one look also reminds you of a question that is still open (three times,
then no more). Nothing calls `supervise` by the clock: every pass of a waking begins with this look,
so a reminder, a late job and stuck work are noticed while the town is awake and not in between.

```console
$ hallward supervise my-town
  stuck     prudence gave no report on job 1 (triage_email) for too long; it was taken away and is now queued
Nothing was started.
0 job(s) are being worked on now.
```

Why: [ADR-0023](../docs/adr/0023-stuck-work-a-limit-on-a-run-and-the-supervisors-look.md).

**Two at once.** Every operation, every event and `recover` hold the data file while they work, so they
never overlap. A program that cannot get the hold within five seconds changes nothing and says
`town-busy`. Nothing is ever left locked: a program that dies lets go by dying.

The store and the queue are copied from the old gateway with their 12 tests
([ADR-0013](../docs/adr/0013-the-store-is-nodes-own-sqlite.md)).

### What the town remembers

Notes are kept by place. A place is `owner`, `town`, `district:<id>`, `agent:<id>` or `project:<name>`.
An agent's record says which places it reads and which it writes (`reads`, `writes`); there the word
`project` means the project of the job it is doing, and no other.

- **A note** is added, stamped with who wrote it, for which job and when, and is never rewritten.
- **A standing note** is the one short note of a place. It is handed, with every job, to whoever may read
  that place. It may be at most 4096 bytes (or the town's own `limits.standing_note_max_bytes`); a longer
  one is refused. A new one takes the place of the old one, which is kept.
- **Nothing is deleted.** `tidy` moves the oldest notes of each place to the archive and changes no word;
  a search still finds them, marked as archived.
- **An agent that asks for a place it was not given is refused**, by name. It is never handed a note from
  such a place. The notes live in the town's data, which no run can read: an agent sees a note only when
  the engine hands it over.
- A run that ran may ask for notes to be kept. Each is judged against the agent's record and written
  with the run; a refused one is said on the timeline with its reason.

| Command | What it does |
|---|---|
| `hallward note <town> <place> --text "<words>"` | You add a note |
| `hallward standing <town> <place> --text "<words>"` | You set the standing note of a place |
| `hallward notes <town> [--scope <place>] [--search "<words>"]` | Looks through the notes, the archived ones too. Every word must be in a note |
| `hallward tidy <town> [--keep <number>]` | The oldest notes of each place move to the archive (the newest fifty stay, or the number given) |

```console
$ hallward notes my-town --search fair
#1  2026-12-02T09:00:00.000Z  town  by owner  [archived]
    The spring fair is in the old station hall this year.
1 note(s).
```

Why: [ADR-0028](../docs/adr/0028-the-archive-notes-by-scope.md).

### Bringing notes in from an older memory

You decide what comes in, with a list: a JSON file with one line per file you approved.

```json
[
  { "file": "shared/user.md", "scope": "owner", "standing": true },
  { "file": "shared/people.md", "scope": "owner", "leave_out": ["[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[a-z]{2,}"] }
]
```

- `leave_out` is a list of patterns for that file. Every match is replaced by `[left out]` before the
  text is kept, so a private address or number never enters the town's memory.
- Look first: `seed-look` writes nothing and prints exactly what would be kept.
- It is all or nothing: one line that cannot be brought in, and nothing is. A file already in is skipped.
- Every note says where it came from. `seed-back` moves what was brought in to the archive (one file, or
  all); nothing is deleted.
- The folder the files are in is only read. Keep the list with your own notes, not in this repository.

| Command | What it does |
|---|---|
| `hallward seed-look <town> --from <list> --source <folder>` | Shows what would be kept. Writes nothing |
| `hallward seed <town> --from <list> --source <folder>` | Brings the notes in |
| `hallward seed-back <town> [--file <file>]` | Takes back what was brought in: it moves to the archive |

Why: [ADR-0029](../docs/adr/0029-bringing-notes-in-from-an-older-memory.md).

### Runs, the version pin and the ledger

**A run** is one attempt at one job. The worker that holds a job opens the run and closes it once, with
one of four outcomes; closing the run and moving the job happen together, so the two never disagree.

| Outcome | The ledger says | The run must say | The job |
|---|---|---|---|
| `result` | ran, with a result | what it checked | done |
| `nothing` | ran and found nothing | what it checked | done |
| `failed` | ran and failed | what went wrong | tried again after 1, 5, 25 minutes, then dead |
| `not_run` | did not run | why | back in the queue; no attempt counted |

A report that comes after its worker lost the job is not used, so a job is never finished twice. A cost
that was not reported stays empty and is never shown as zero. No run is ever deleted.

**The version pin.** A job is pinned to the version of its agent at the moment it is made. Edit the
agent while the job waits, and that job still belongs to the old version; the next job belongs to the
new one. The town keeps every version an agent has left, so the old one can always be read back whole:
record, face and instructions. When a pinned version cannot be found, nothing else is used in its place.
The pin never widens what an agent may do: that is the guard's rule, in slice 3
([ADR-0017](../docs/adr/0017-runs-the-version-pin-and-the-ledger.md)).

```
#1  job 1  prudence at version 1  ran and found nothing, cost not reported
#2  job 2  prudence at version 2  ran and failed (the mail app did not answer), cost 0.02
#3  job 3  prudence at version 2  did not run (the town is frozen), cost not reported
3 run(s): 0 ran, with a result; 1 ran and found nothing; 1 ran and failed; 1 did not run; 0 running now.
```

## Test

The tests run in the sealed container with the old suite, from the repository root:

```bash
sh scripts/test-in-container.sh
```

Never run the repository's tests directly on Windows ([ADR-0005](../docs/adr/0005-tests-run-in-a-sealed-container.md)).

## Where things live

| Path | What |
|---|---|
| `bin/hallward.js` | The command |
| `src/record.js` | The 26 fields and what each may hold |
| `src/job-kinds.js` | Every kind of job and its level. In code on purpose |
| `src/town.js` | Reads a town's folder |
| `src/checker.js` | The rules |
| `src/compiler.js` | The compile step: a checked town in, the text of each agent file out. Holds the tables for the model, the tools and the mode |
| `src/agent-files.js` | Puts the compiled files into a folder and removes the ones that are out of date |
| `src/operations.js` | The fifteen operations, who may do them, and the one road each takes |
| `src/transaction.js` | All or nothing for a set of files: the journal, and putting back after a stop |
| `src/store.js` | The town's data file: opening it, and the numbered steps that change its tables |
| `src/data-folder.js` | Where the data may live, how a command is told, and the hold on a town |
| `src/jobs.js` | The job queue: leases, retries, no duplicates, one job per agent, recovery |
| `src/triggers.js` | The ten fields of a trigger, the four rules the check holds them to, and who a trigger's job goes to |
| `src/events.js` | Events stored once, and the one gate through which an event becomes jobs |
| `src/runs.js` | One record per attempt at a job, the four outcomes, and the ledger |
| `src/pinned-agent.js` | The agent a job is pinned to, read back exactly as it was at that version |
| `src/guard.js` | The questions asked before a job starts, the quiet hours and the town's day |
| `src/worker.js` | Takes one job past the guard, lets a body do it, records how it ended and what it cost |
| `src/stand-in.js` | The stand-in body: it plays the agent from a script, so no Claude is needed |
| `src/watchdog.js` | One look for work a dead worker left behind: it is put back, nothing is started |
| `src/hand-overs.js` | The rules for passing work on: the roads, who holds what, the checker who is never the maker |
| `src/limits.js` | How long one run may take and how often a job is tried, read from the agent's record |
| `src/supervisor.js` | One look for stuck work: a silent worker, a given-up job, a late job, work that waits for nobody |
| `src/questions.js` | Questions for the owner: each asked once, however often the same thing is noticed |
| `src/archive.js` | What the town remembers: notes by place, the standing notes, the search, the tidy that deletes nothing |
| `src/seed.js` | Brings notes in from an older memory by the owner's list, private parts left out, and marks where each came from |
| `src/letterbox.js` | The letterbox: each new word for the owner written out once as a small file; nothing is sent, nothing deleted |
| `src/awake.js` | Awake and dormant: one waking does what may start, waits only for a known moment, and lets go; a second call leaves a knock |
| `src/backup.js` | A sealed copy of the town's data: making one, looking at one, bringing one back; nothing is written over |
| `src/body-claude.js` | The real body: one run of the Claude command for one job. The one file that may start a program |
| `gatekeeper/gatekeeper.js` | The gatekeeper: a program of its own that holds the key outside a run, adds it to a request and sends it to Anthropic only |
| `test/fake-claude.js` | A stand-in program for the Claude command, started by the tests of the real body |
| `test/reach.js` | What that stand-in does when it goes looking for a way round the gatekeeper and for the key |
| `test/fake-anthropic.js` | A stand-in for Anthropic's servers, for the gatekeeper's tests and rehearsal |
| `scripts/projects-rehearsal.js` | A rehearsal of a user for each project: three projects, and a stand-in that tries to read the others' folders |
| `scripts/gate-rehearsal.js` | The gatekeeper's side of a rehearsal: a pretend key and the stand-in for Anthropic |
| `scripts/tour.js` | Every managing command typed once on a throwaway copy of the sample town, then triggers, events and jobs |
| `test/` | The tests: the seven accepted, the twelve broken, the file's shape, the commands, the compile step, every operation, a stop before every step, the store and the queue, events, triggers and jobs |
| `test/expected/sample-town/` | The seven agent files the sample town must compile into, byte for byte |
| `compiled/` | Where the engine's own script puts compiled files. Not kept by git |
| `sample-town/` | A whole small town to test on |

## A town's folder

| File | Holds |
|---|---|
| `town.json` | The name, the switch (open, paused, frozen), the daily budget, what must be checked in others' work, size limits |
| `districts.json` | The districts and each one's share of the budget |
| `apps.json` | The outside apps the town knows |
| `roads.json` | Which district may hand work to which. A road is one-way |
| `hosts.json` | The machines, and the skills present on each |
| `triggers.json` | Which kind of event makes which kind of job for whom. May be absent: a town with no triggers |
| `agents/<id>.json` | One record per agent |
| `personas/<id>.md` | The face: character and voice. Changing it never changes what the agent may do |
| `instructions/<id>.md` | How the agent works, and its own hard rules |
| `template/agent.json` | The start of a new agent: every field, as a draft, at the lowest level |
| `registry/` | Made by the operations: the change log and every kept version. Never edited by hand |
| `operation-in-progress.json` | Only there while an operation runs, or after one was cut short |

Why JSON and not another format: [ADR-0006](../docs/adr/0006-agent-records-are-json-files.md).

## The record: 26 fields

An empty value is written as `null` or an empty list. It is never left out.

| Field | What it is |
|---|---|
| `id` | Lower case, and the name of its file |
| `name` | As the owner sees it |
| `description` | When the lead should hand work to this agent |
| `version` | A whole number. The engine raises it by one with every accepted change; never set by hand |
| `status` | `draft`, `active`, `paused` or `retired`. A new agent is always a draft |
| `pause_reason` | Only for a paused agent: `owner`, `budget` or `error` |
| `role` | Its field, in a few words |
| `goal` | The one result it exists for |
| `district` | Where it lives. Must exist |
| `reports_to` | An active agent. Empty for exactly one agent, the lead |
| `checks_for` | What it reviews in others' work |
| `persona` | The path of its face file |
| `instructions` | The path of its instructions file |
| `model` | A tier, `strongest` or `strong`. Never the real name of a model |
| `tools` | From `read`, `search`, `write_files`, `run_commands` |
| `skills` | Each must be present on its host |
| `apps` | Per app: `read` and `write`, each true or false |
| `max_level` | `alone`, `tell` or `ask`. A ceiling: the record can only lower what an agent may do |
| `job_kinds` | The only kinds of work it may be given |
| `reads` | The scopes of notes it may read |
| `writes` | The scopes its notes go to |
| `hands_to` | The agents it may hand work to |
| `limits` | `max_turns`, `max_tries`, `max_minutes` for one run |
| `budget_per_day` | Empty means only the owner can start it |
| `host` | `server`, `owner_pc` or `cloud` |
| `measures` | What it is judged on |

Scopes of notes: `owner`, `town`, `project`, `district:<id>`, `agent:<id>`.

## The rules

A record is accepted only when no rule refuses it. One refusal anywhere means the town is not accepted.

| # | Name | Refuses |
|---|---|---|
| | `record-readable` | A file that cannot be read as one record, or that names one field twice |
| | `record-shape` | A field the engine does not know, or the wrong kind of value |
| 1 | `id-matches-file` | An id that is not lower case, is used twice, or is not the name of its file |
| 2 | `all-fields-present` | Any of the 26 fields left out |
| 3 | `district-and-lead` | A district that does not exist; a lead who is missing, not active or doubled; a reporting line that loops |
| 4 | `skills-exist-on-host` | A skill that is not on the agent's own machine |
| 5 | `apps-known-and-writes-allowed` | An app the town does not know; changing an app with no job kind at level tell or ask |
| 6 | `job-kinds-within-level` | A kind of job the engine does not know, or one above the agent's highest level |
| 7 | `hand-overs-have-roads` | A hand-over to nobody, to oneself, to a retired agent, or with no open road |
| 8 | `memory-scopes-real` | A scope that does not exist, or another agent's own notes |
| 9 | `budgets-add-up` | Agents over their district's share, districts over the town's, a budget with no share above it |
| 10 | `persona-and-instructions-files` | A face or instructions file that is missing, too big, or outside the town |
| 11 | `lead-has-no-acting-tools` | A lead who holds a tool that edits or runs |
| 12 | `work-stays-covered` | A check nobody active does; a check the town does not list; in an operation, a kind of job that would be left with no agent |

The town's triggers have four rules of their own. A refused trigger refuses the town itself.

| Name | Refuses |
|---|---|
| `trigger-shape` | A trigger without its ten fields, with an unknown one, with the wrong kind of value, with both or neither of agent and district, or with an id used twice |
| `trigger-target-exists` | An agent or a district that does not exist, or an agent who is retired |
| `trigger-kind-is-a-job` | A kind of job that is not in the engine's table, a "never" among them |
| `trigger-kind-held` | A kind its agent does not hold; a district where nobody, or more than one, holds it |

A closed trigger is judged for its shape alone.

Some things are only **warned** about: the town is still accepted, and the warning is printed and kept
in the change log. A paused agent whose work nobody else does (the work waits), a paused lead, a
hand-over to an agent who is still a draft, a trigger whose agent is paused or still a draft.

How the rules treat drafts, paused and retired agents, and why a faulty record does not get its
neighbours refused: [ADR-0007](../docs/adr/0007-the-check-and-its-rules.md), and what slice 1c changed
in it: [ADR-0011](../docs/adr/0011-the-operations-and-who-may-do-them.md).

## The sample town

Seven agents in seven districts: Douglas the lead in the town hall, Prudence (planning), Nigel (code),
Rupert (money), Pippa (people), Sterling (risk), Ambrose (learning). All seven are `active` here so the
tests have a working town; a real town starts every new agent as a draft. Every budget is empty and the
switch is `frozen`. The list of skills in `hosts.json` is a stand-in: it says what the sample server is
taken to have, and proves nothing about a real machine. It has four triggers: new mail goes to Prudence,
a message from the owner to the town hall, a change request on the code host to Nigel, and the morning
tick of the clock to Douglas.
