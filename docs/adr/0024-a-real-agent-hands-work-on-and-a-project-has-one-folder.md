# ADR-0024: A real agent asks for a hand-over at the end of its last message; a project's runs share one folder; the first real project is started by hand, job by job

**Status:** Accepted
**Date:** 2026-12-01
**Deciders:** the lead of slice 4c, from the owner's approved plan (slice 4c) and his yes of 2026-12-01 to one real small project with the sentence "Write a one-page guide to how this town works, for a newcomer."

## Context

- Slice 4a: an agent asks for a hand-over in its report, and the engine decides (ADR-0022). The stand-in
  can fill that list. The real body could not: it reports Claude's last message, as text.
- Slice 3c: every attempt worked in a fresh folder of its own (ADR-0020). In a project, the checker must
  see what the specialist made.
- The lead holds no tool that writes (ADR-0022), so "write the request into a file" cannot be the way.
- The plan for slice 4c: "he gives one sentence; the town takes it through its first stages with real
  Claude, started by hand, nothing scheduled", and the timeline shows who did what, who checked, the proof
  and the measured cost.

## Decision

**1. A real agent asks at the end of its last message**: one line `HAND-OVERS:` and after it a JSON list
of `{ to, kind, payload }`. The body only reads what was asked (`readHandOvers`); every item is judged by
the engine exactly like a stand-in's (ADR-0022). A request that cannot be read is not guessed at: nothing
is handed on, and the run's result says why.

**2. The job card tells the agent whom it may ask for.** The worker hands every body the agent's
colleagues as things stand now: each agent its record lists, who takes work, with the kinds of job that
one holds. The card lists them, says how to ask, and says that a check never goes to the maker. An agent
with nobody to hand to is told nothing of it.

**3. A job of a project works in the project's own folder**, `project-<name>` inside the work folder,
shared by every run of that project. A job with no project keeps its fresh folder per attempt. Either way
the folder holds one agent file, this run's, with only the tools the guard allowed: the body removes the
folder of agent files and writes it anew before each run. A project's name is cut down to letters,
digits, dots, dashes and underscores, so it cannot lead out of the work folder.

**4. The first real project is a script that types the engine's own commands**
(`engine/scripts/first-real-project.js`, `sh scripts/real-run-in-container.sh project "<sentence>"`): a
throwaway copy of the sample town, a daily budget for the town, every district and every agent, one rule
(a project from the owner goes to the lead), the sentence, and then the owner's own start of each waiting
job, one after another. The town stays frozen; nothing runs by itself. Two stops whatever the agents ask
for: the budgets, and at most eight starts. It prints the record: every job and attempt, minutes, turns
and cost per run, every hand-over, what each agent said, and what is in the project's folder.

## What was weighed

| Option | Why not |
|---|---|
| A tool the agent calls to hand work on | Claude's run takes the tools it was allowed beforehand; a tool of our own needs a server beside each run. A list at the end is judged once, with the run |
| The request written to a file in the folder | The lead holds no writing tool, on purpose |
| A fresh folder per attempt, with the project's folder added beside it | It rests on how Claude treats a second folder under the refusing mode, which has not been tried. One folder is what the first real run already proved |
| Starting the jobs with `work` | `work` is the town doing what is due by itself, and can never start Claude (ADR-0020). In this slice every start is the owner's |

## What it costs, and what is open

- Agents of one project can read and change each other's files in that folder. That is the point for a
  checker; it also means a specialist with a tool that runs commands can touch a colleague's work. The
  folder is a throwaway inside the container.
- The words after `HAND-OVERS:` must be the list and nothing else; an agent that adds a sentence after it
  hands nothing on, and the result says so. The first real project shows how often that happens.
- An agent only knows its colleagues' kinds of job, not what each kind means.
- What the project's folder holds is gone with the container; the script prints it.

## Undo

Revert the commit. Nothing in a town's files or data changes shape.
