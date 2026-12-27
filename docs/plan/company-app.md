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
| U2 store, machine, projects, orchestrator, migration | `store.js`, `machine.js`, `projects.js`, `orchestrator.js`, `briefs.js`, `shapes.js`, `migrate-town.js`, tests | contract |
| U3 guarded building | `build-guard.js`, `build-hook.js`, `run-role.js`, `project-git.js`, `project-tests.js`, adversarial set, ADR-0053 | contract |
| U4 screens | `app/company/` | contract |
| U5 door and shell | `door/src/company.js`, `door/src/door.js`, `app/shell/` | U2 |
| U6 words | PRODUCT, DESIGN, README, quick starts, tour, handbook runtime page | U4, U5 |
| U7 reviews and proof | independent reviews, the sample run | all |

## 7. The eleven required changes

| # | Change | Unit |
|---|---|---|
| 1 | Fixed ceilings to the profile | done earlier (ADR-0050); shown as percentages in U4 |
| 2 | Month and project budget, 80% and 100% | project share of the usage window: U2 (warn 80%, stop 100%). A month in dollars belongs to paid-key mode: not today |
| 3 | Roles instead of characters | U1, U2 |
| 4 | Project model, stages, gates | U2 |
| 5 | Client register and separation | U2 (folders and records), U3 (read limits) |
| 6 | Compiled process with a lock | U1, U2 |
| 7 | Local worktrees and their cleaning | U3 |
| 8 | Gate script and evidence | U2, reusing the rules of `scripts/gate-check.mjs` |
| 9 | Second computer, signing | not today: needs another computer and a certificate |
| 10 | Mode B, a paid key | not today: the existing key way stays off for company runs |
| 11 | Anthropic's written approval | not today: needs their answer |

## 8. Risks

- **Tests written by an agent are programs.** They run only through the engine's test runner, under Node's permission model (files of the project only, no other program, no worker). Node 24 cannot switch the network off; the runner blocks Node's network modules, which is a rule and not a wall.
- **A guard that is too tight stops the work, too loose harms the computer.** An adversarial set and a separate reviewer.
- **The plan's five-hour window.** The orchestrator reads it before every run and stops at the owner's line.
- **Two hours.** The end-to-end path for size XS and S web work comes first. Sizes M and L follow the same machine but are proven with stand-ins only.

## 9. Test plan

Pure tests for the machine (every stage, every decision, every refusal); store and migration tests on a copy; guard adversarial set; orchestrator end to end with a stand-in runner, including a stop in the middle; door route tests; shell tests; page checks in a browser in both languages; one real run through the built app on a throwaway sample.

## 10. Not today

Dependency installs inside a project (the guard refuses them; projects use what Node and the browser already have), publishing to the internet, items 9 to 11 above.

## 11. Decided after the first review of this plan

- **Frozen shapes.** `engine/test/company/fixtures/*.json` are what the door hands the window and what the window sends. Screens render them, the door is built against a fake company that returns them, and the store has a test that its views have the same keys and types. A change to a shape is made in `build.mjs` and told to every unit.
- **Builders get no shell at all.** Tools: Read, Grep, Glob, Edit, Write. The engine runs the tests, makes the worktree, commits and merges, and hands failures back. Source endings are an allow-list (`.html .css .js .mjs .svg .md .txt .json .csv`); dot names, `.git` (a file in a worktree), `.gitattributes`, `package.json`, CLAUDE.md, links and names outside the unit's folder stay refused. Reads are held to the project's own folder.
- **One file starts programs.** Every start goes through `engine/src/body-claude.js` (Claude) or `engine/src/company/programs.js` (git and Node's test runner, exact argument lists built by the engine, never by an agent). ADR-0053 names both; the test that holds the list is widened by exactly that one file.
- **Git over agent-written files** always runs with hooks, fsmonitor, external diff, filters and the person's own git settings off.
- **Tests** run as `node --permission --allow-fs-read=<unit> --allow-fs-write=<unit> --test --test-isolation=none <files>`. Tried on Windows on 2026-12-27: a read outside the folder and starting a program were both refused.
- **Long words go in on standard input.** The agent's definition on the command line stays short; the role page and the brief go in with the task (Windows cuts a command line at about 32,000 characters).
- **Old towns.** The app copies `towns/` to `company/backups/town-<date>/`, compares every file by hash, records the result, and leaves the original untouched. Nothing of a town is turned into a project. The old town can be opened again by the old version or by the engine's own commands.
- **A yes at a gate** is signed by the app's own key over a slip that names gate, decision and project. A door opened with `testSeat: true` (never by the released app) also takes an unsigned decision and records `seat_kind: "test"`.
- **Test build.** A debug build takes its data folder from `HALLWARD_TEST_BASE` and its one-copy name gets a suffix, so it never touches the installed app's data.

### The path of an XS project (13 runs at least)

intake and qualification (AM; G0 recorded by the engine) -> bundled questions to the person -> requirements (PM) -> testability review (QA) -> estimate and plan (DM) -> **G1+G2** -> design (UI) -> architecture and units (ARCH) -> per unit: acceptance tests (QA-P), build (FE), engine tests, code review (FE-R), QA check (QA), security (SEC), engine merge -> manual and support (TW) -> whole-package check (QA) -> **G4+G5 in one message, each recorded** -> engine makes the local release -> live. S adds a separate discovery, FIN, G4 apart from G5 and R1. M and L keep every gate apart.

## 12. How each unit works

- Work only in your own worktree and only in the files you own. The lead alone edits `engine/package.json`, `.github/workflows/ci.yml`, `app/shell/installer.conf.json`, `app/shell/build.rs`, `app/shell/tauri.conf.json` and this file: name what you need added there in your report.
- Plain Node 24, no packages, CommonJS in the engine and the door, short comments that say why. Tests with `node --test` in `engine/test/company/` or `door/test/`.
- No names of people, no e-mail, no absolute path of this computer, no client data: the repository is public. Hebrew always right to left.
- Never weaken a test. Never start a real Claude run unless the brief says so. Never touch the installed app or its data. Never stop a process you did not start.
- Commit to your branch (do not push). End with a report of at most 25 lines: what works and how it was proven, what is not proven, what the lead must add, the skills really loaded.

## 13. Status

| Unit | Branch | State |
|---|---|---|
| contract | `feat/company-app` | done |
