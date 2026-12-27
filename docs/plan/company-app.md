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

## 14. The way in: a guided process, not a sentence (the owner's correction, 2026-12-27)

A client who turns to a development company opens a process, and the company leads the client to a complete specification. This section replaces every "one sentence" above.

1. **Opening (S0).** "Start a new project" opens a short guided form: the kind of project (or "not sure"), the need in the person's own words (kept word for word), who it is for, what already exists, links, files. AM's `intake` step registers it: title, size, playbook, risk flags, and what the material already answers. The engine records G0.
2. **Interview (S1).** Step `interview` (PM; Douglas speaks) runs once per round. It reads everything known, the playbook and the material first, updates the fields of the specification, and either asks a round of at most five questions or offers the playback. Every question has a reason, choices, a recommended choice, free text, and "I don't know, recommend". The engine, not the prompt, holds: at least 2 rounds (XS: 2, S: 2, M: 3, L: 4; at most 6), no playback while a mandatory field is empty, no question already answered. A delegated answer becomes an assumption in plain words.
3. **Playback (S1).** The company says back what it understood. "Correct" with words sends it back to `interview`, which returns a new playback; the loop goes on until confirmed. Confirming also confirms the assumptions shown.
4. **Requirements (S2).** `prd` writes requirements with priority and testable acceptance criteria, in and out of scope, assumptions, open questions. `prd-review` (QA) checks them.
5. **Completeness, in code** (`completeness.js`, pure, owned by U2b, used by U2a's view): `missing` lists every empty mandatory field, every unconfirmed assumption that changes the scope, every requirement with no acceptance criterion, and "no requirements". G1 does not open and is not decided while `missing` is not empty. No unit is saved and no build run starts before G2 is a go.
6. **Changing an answer later.** `change-answer` with `preview: true` says what it would touch. Done, it marks those fields as not confirmed and reopens the playback; after G1 it becomes a change request.
7. Depth follows size. No size skips the interview and the playback.
8. Research before asking reads the person's material, the sites they attach and the web: section 15.

`journey` tells the person at every moment: where they are, what is asked now, why, what comes next, what they will get.

New store methods: `openProject({ key, kind, need, who_for, have, deadline, links, files })` (replaces `createProject`; files at most 5, 5 MB together, safe names, endings .png .jpg .jpeg .webp .gif .pdf .txt .md .csv .docx), `answerRound`, `changeAnswer`, `answerPlayback`; internal: `askRound(id, { intro, items })`, `offerPlayback(id, { sections, assumptions })`, `updateSpec(id, patch)`. `facts` also carries `opening`, `interview`, `playback`, `spec`. New routes: `/company/open` (its own limit of 8 MB), `/company/round`, `/company/change-answer`, `/company/playback`. The XS path: intake -> interview, twice or more -> playback until confirmed -> prd -> prd-review -> estimate -> G1+G2 -> the rest as in section 11.

## 15. Reading references and searching before the questions (the owner's decision, 2026-12-27)

Limits: read only, public sites only, only in S0 to S2, never for a role that writes code. ADR-0055.

1. **The engine reads, not an agent.** `web-read.js` fetches pages itself; no agent gets WebFetch. `readSite(url, { limits }) -> { status, reason, pages: [{ url, title, text, ok, reason }] }`. http and https on their usual ports; every address a name resolves to must be public, the connection goes to the checked address, and each redirect is checked again. No cookies, sign-in, forms, scripts or downloads; text and html only. At most 5 pages of the same site, 1 MB a page, 5 redirects, 10 s a page, 40 s a link. `robots.txt` and 401, 403, 429 are respected. A failure is a status with a plain reason, never a stop.
2. **Search.** One run in mode `search` has only WebSearch, at most 3 searches, and gets the kind of project and general terms, not the person's own words or details. The guard refuses a search that holds the client's name, an e-mail, a phone number, a long number or an address of theirs. The engine then reads at most 3 results.
3. **The record.** Step `research` (role UXR, mode `none`: no tools at all) gets the page text marked as quoted material and returns the fixture's `breakdown` and `points` (take, change or drop, with a reason). The engine checks the shape and lengths, drops anything else, and stores it. Only this record goes on to later runs, again marked as quoted. Raw page text goes to no other run.
4. **Use.** `research` runs before the first round and again for each new link. A question may carry `ref`; the playback says what is taken from the example and what is done differently; a requirement may carry `refs`. The person can correct each point (`correct-reference`), which reopens an answered playback.
5. **A reference is inspiration.** Briefs of design and build say: no text, images, code, logo or distinctive design of another site. The code review and QA check it. The engine also refuses to merge a unit that holds a run of 12 or more words from a page it read.
6. **The design is read too** (the owner, the same day: design is also code).
   a. *From the code, always.* The same reader also fetches the page's style sheets (at most 12, 512 KB each, 2 MB together, under the same address rules, `@import` included) and its inline styles. `design-read.js` extracts, without running anything: colours and likely roles, typefaces, sizes, weights, line heights, spacing, widths and grid, breakpoints, corners, borders, shadows, light and dark, custom properties, states, transitions and keyframes with timing, use of canvas, SVG, video and WebGL, direction, visible accessibility traits. Each value is `code` or `inferred`, with where it was found.
   b. *From the screen, only once proven.* The Edge already on the computer, headless, in a throwaway profile, with every request going through a filter of the engine that applies the same address rules. Pictures at desktop and phone width, top and further down. The research run then gets mode `look`: Read, held to that folder of pictures. It is off (`look: false` in code, no setting opens it) until it passes its own tests and an independent review.
   c. `look_from` is `code` or `screen`; the person is told which. The playback says what was seen in the look and what is suggested, and asks only about taste that the example does not settle.
   d. *Design knowledge for the roles* is written by us under `skills/hw-*` and compiled into company.json (`skills: { name: text }`), so an installed copy depends on nothing from the builder's own computer. UXR gets `hw-reference-design`; UI gets `hw-interface-design` and `hw-motion`. No text of another skill is copied.

Unit W owns `engine/src/company/{web-read,references,design-read,web-look}.js` and the three design skills, their tests and ADR-0055. `references.js`: `quoteForResearch(pages)`, `cleanRecord(answer)`, `searchTermsAllowed(query, person)`, `copiedFrom(text, pages)`. Store (U2a): `addLink`, `correctReference`; internal `saveReference(id, reference)`, `pagesOf(id)`; `facts.references`. Runner (U3): modes `none` and `search`. Routes: `/company/add-link`, `/company/correct-reference`.
