# The app becomes the company: technical plan

2026-12-27. Status: in build on `feat/company-app`. The handbook (`docs/handbook`) is the source of truth; this plan says how the app carries it out.

## 1. Shape

```
window (app/company page) -> shell (Rust, closed command list) -> door (127.0.0.1, /company/*) -> engine/src/company -> Claude Code on the owner's plan
```

- The company is a new part of the engine, `engine/src/company/`, with its own data file. The town engine stays in the tree for old data and its tests; the client-facing app no longer opens it.
- The engine decides stage order, mandatory checks, who reviews, and what waits for a person. A prompt never does.
- An agent never commits, installs, publishes or answers a gate. The engine makes worktrees, commits and merges, locally only.

## 2. Folders (all under the app's own data folder, `<base>/company/`)

```
company.db                       the store (never inside a project)
clients/<client-id>/<project-id>/
  repo/                          the project's git repository; main holds accepted work only
    docs/hallward/               prd.md, estimate.md, design.md, architecture.md, units.json, process.lock.json,
                                 gates/<gate>-<n>.json, reviews/, handoffs/, progress.md, package/
  units/<unit-id>/               a git worktree, one per build unit
  evidence/                      engine-written test output
runs/<run-id>/                   the look's file of stopped acts, the brief, the raw answer
backups/                         copies made before a migration
```

## 3. Store (SQLite, numbered migrations, `engine/src/company/store.js`)

- `clients(id, name, language, created)`
- `projects(id, client_id, title, request, size, playbook, state, stage, step, lock_hash, hold_reason, created, updated)`; `state`: active, waiting, held, live, closed, rejected
- `stages(project_id, stage, status, started, ended)`
- `units(id, project_id, title, spec_json, status, rounds, branch, commit_hash)`; `status`: todo, building, review, passed, stuck
- `runs(id, project_id, unit_id, stage, step, role, mode, attempt, status, started, ended, session, model, usage_json, result_json, error)`; `status`: running, done, failed, interrupted
- `gates(id, project_id, gate, n, package_json, checks_json, status, decision, conditions, seat, seat_kind, decided, opened)`; `status`: open, decided; `decision`: go, go_with_change, recycle, hold, kill
- `questions(id, project_id, stage, items_json, answers_json, status, created, answered)`; one bundled row per stage
- `changes(id, project_id, text, status, created)`; `messages(id, project_id, who, text, created)`; `log(id, ts, project_id, kind, text)`
- `usage(ts, reading_json)`; `settings(key, value_json)`

## 4. State machine (`machine.js`, a pure function: state in, next action out)

`next(project, lock, facts) -> { do: 'run', role, step, mode } | { do: 'engine', act } | { do: 'gate', gate } | { do: 'questions' } | { do: 'wait', why } | { do: 'done' }`

| Stage | Steps (role) | Leaves through |
|---|---|---|
| S0 intake | intake (AM), qualification (DM) | G0, internal, recorded |
| S1 discovery | bundled questions (AM), discovery (PM) | exit check |
| S2 requirements | prd (PM), testability review (QA) | G1 |
| S3 estimate and plan | estimate (FIN), plan and process lock (DM) | G2 (G1+G2 one package for XS and S; two decisions are recorded) |
| S4 design | design (UI), review (FE reviewer) | G3 (joined to G4 for S when the lock says so) |
| S5 architecture | architecture and units (ARCH), review (SEC) | R1 |
| S6-S9 build loop, per unit | contract and tests (QA planner), build (builder), engine tests, code review, QA, security | engine merge |
| S10 acceptance | manual and support text (TW), whole-package check (QA) | G4 |
| S11 release | release list (REL), engine makes the local release folder | G5 |
| S12-S14 | operation, maintenance, closing | closing record |

Rules held in code: a gate opens only when every mandatory check is true; a reviewer role never equals the maker of the reviewed run; a failed review returns to the builder at most 2 times, then becomes a question; 1 run at a time per project; at the usage line nothing starts. A run found `running` with no live process at start becomes `interrupted` and is run again (at most 3 attempts).

G5 today releases to a folder on this computer. Publishing to the internet is a hard-floor step and has no command in this version.

## 5. Interfaces between units (the contract)

- `roles.js`: `loadRoles({ handbookDir }) -> { version, roles: { CODE: { code, title_he, title_en, purpose, page, instructions, modes: { write|review|build: { tools, model, maxTurns, maxMinutes } } } } }`. Built from `docs/handbook/roles/*.md` by `scripts/build-company.mjs` into `engine/company/company.json` (generated, checked by CI for drift; the installer carries it).
- `process.js`: `compileProcess({ size, playbook, company }) -> lock` (stages, steps, gates, mandatory checks, merges, versions, sha256); `lockHash(lock)`.
- `machine.js`: above. `projects.js`: `openCompany({ base, now }) -> company` with `createProject({ text, client, language })`, `answerQuestions`, `decideGate({ gateId, decision, text, seat })`, `requestChange`, `hold`, `resume`, `view()`, `projectView(id)`.
- `orchestrator.js`: `createOrchestrator({ company, runRole, tests, git, usage, say }) -> { wake(), stop(), settled() }`.
- `run-role.js`: `runRole({ role, mode, brief, cwd, readable, model, maxTurns, maxMinutes, signal, runDir }) -> { ok, text, json, session, usage, stopped, why }`. A step's answer ends in one JSON block; its shape is checked (`shapes.js`), one retry on a bad shape.
- `build-guard.js`: `judge({ mode, tool, input, cwd, roots }) -> { verdict, category, why }`, called by `build-hook.js`.
- `project-git.js`: `initRepo, addWorktree, commitUnit, mergeUnit, diffOf, removeWorktree`. `project-tests.js`: `runTests({ cwd, evidenceFile }) -> { ok, passed, failed, output }`.
- Door: `GET /company`, `GET /company/project?id=`, `GET /company/doc?project=&path=`, `POST /company/say|answers|change|hold|resume|gate-slip|gate`. Preview files are served by a second loopback listener with no access to the door.
- Shell commands: `company_read(what)`, `company_send(what, body)`, `gate_decide(gate, decision, text)` (the core signs the slip), `open_result(project)`.

## 6. Units, files, dependencies

| Unit | Owns | Needs |
|---|---|---|
| U1 company data | `scripts/build-company.mjs`, `engine/company/`, `roles.js`, `process.js`, tests | handbook |
| U2 store, machine, projects, orchestrator, migration | `store.js`, `machine.js`, `projects.js`, `orchestrator.js`, `briefs.js`, `shapes.js`, `migrate-town.js`, tests | contract | `feat/company-app` | done |
| U1 data, U2a core, U2b flow, U3 guard, U4 screens, U5 door and shell | `feat/company-{data,core,flow,guard,screens,door}` | started 12:10, one worktree each |
| wiring (`engine/src/company/index.js`) | `feat/company-app` | written against the contract, not run yet |

Next: merge in the order data, core, guard, flow, door, screens; run everything with stand-ins; rehearse with real Claude through the door by 12:50; independent review of the guard; proof through the window from 13:10; words last.
