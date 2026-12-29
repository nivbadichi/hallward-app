# Decision records

Why things are the way they are, one decision to a file. A new record takes the next free number; the numbers begin at 0005.
Records 0005 to 0051 are of the previous version, a town of agents. Much of it still runs under the company; where a later record
changes an earlier one, the later one says so.

| Number | Decision |
|---|---|
| [0005](0005-tests-run-in-a-sealed-container.md) | Tests run in a sealed container |
| [0006](0006-agent-records-are-json-files.md) | An agent record is a JSON file, read with no library |
| [0007](0007-the-check-and-its-rules.md) | The check, its named rules, and the choices inside them |
| [0008](0008-the-compile-step.md) | The compile step: one agent file per active record, as an output that can be remade |
| [0009](0009-what-a-compiled-agent-may-do.md) | What a compiled agent may do: tools, apps, the level and the model |
| [0010](0010-operations-are-all-or-nothing.md) | An operation changes the town all or nothing, behind a rollback journal |
| [0011](0011-the-operations-and-who-may-do-them.md) | The operations, who may do them, and the open points of slice 1a settled |
| [0012](0012-kept-versions-and-the-change-log.md) | Kept versions and the change log live in the town's `registry/` folder, for now |
| [0013](0013-the-store-is-nodes-own-sqlite.md) | The town's data store is Node's own SQLite, copied in with the old queue and its tests |
| [0014](0014-where-a-towns-data-lives-and-the-hold-on-a-town.md) | A town's data lives in a private folder that every command is told, and holding its file is the lock on the town |
| [0015](0015-events-once-and-triggers-as-data.md) | An event is stored once, and triggers in the town's definition turn it into jobs that wait |
| [0016](0016-what-slice-2a-carries-on.md) | The change log stays in the town's `registry/` folder for now, and what happens to queued work when an agent changes |
| [0017](0017-runs-the-version-pin-and-the-ledger.md) | One record for every attempt at a job, a job pinned to its agent's version when it is made, and a ledger with four outcomes |
| [0018](0018-the-guard-and-the-worker.md) | The guard decides before any job starts, the worker never holds the town while an agent works, and the body is a function |
| [0019](0019-surviving-a-crash.md) | A working job renews its hold, a dead worker's job is put back and runs once more, and the watchdog is one look |
| [0020](0020-the-real-body.md) | The real body is one run of the Claude command per job, in a fresh folder, with only the tools the guard allowed |
| [0021](0021-the-container-for-a-real-run-and-what-the-first-run-showed.md) | A real run happens in its own container, the owner signs in himself, and what the first real run showed |
| [0022](0022-hand-overs-the-maker-and-the-cap.md) | An agent asks for a hand-over and the engine decides; the checker is never the maker; a refused hand-over reaches the lead; the town works on a few jobs at once |
| [0023](0023-stuck-work-a-limit-on-a-run-and-the-supervisors-look.md) | Stuck work: every run has a time limit, a supervisor's look notices what is stuck, three tries then a report, late twice then one question |
| [0024](0024-a-real-agent-hands-work-on-and-a-project-has-one-folder.md) | A real agent asks for a hand-over at the end of its last message; a project's runs share one folder; the first real project is started by hand, job by job |
| [0025](0025-what-the-first-real-project-showed.md) | What the first real project showed, and the three faults it found |
| [0026](0026-through-a-check-the-maker-stays-and-a-refusal-with-nobody-left-is-a-question.md) | Through a check the maker stays who it was; a refused hand-over with nobody left to sort it out is a question for the owner; a project keeps the brief of each job |
| [0027](0027-a-run-is-another-user-walled-off-from-the-towns-own.md) | A real run is started as another user, walled off from the town's data and files; the engine starts none that is not |
| [0028](0028-the-archive-notes-by-scope.md) | The archive: notes by scope, one short standing note per scope, nothing deleted, and an agent sees only what the engine hands it |
| [0029](0029-bringing-notes-in-from-an-older-memory.md) | Notes of an older memory come in only by the owner's list, with the private parts left out, each marked with where it came from, and can be taken back |
| [0030](0030-a-job-that-needs-a-yes-is-parked-and-only-his-answer-moves-it.md) | A job that needs the owner's yes is parked before it starts; only his answer to that very question moves it; a question is reminded of three times and then no more |
| [0031](0031-a-ceiling-on-every-run-and-a-word-before-a-purse-is-empty.md) | Every run has a ceiling on money and on steps; a run stopped at its ceiling is not tried again by itself; a purse is spoken of at four fifths |
| [0032](0032-the-key-stays-outside-the-run.md) | The key stays outside the run: a gatekeeper adds it, and a run can reach the gatekeeper and nothing else |
| [0033](0033-a-sealed-copy-of-the-towns-data-brought-back-once.md) | A sealed copy of the town's data, never written over, and brought back once as proof |
| [0034](0034-a-letterbox-for-the-owners-words.md) | A letterbox: every word for the owner is written out once, and the engine still sends nothing |
| [0035](0035-a-user-for-each-project.md) | A user for each project, behind the gatekeeper only |
| [0036](0036-awake-while-a-job-is-active-dormant-otherwise.md) | Awake while a job is active, dormant otherwise |
| [0037](0037-a-desktop-app-a-door-and-a-private-way-between-them.md) | A desktop app, a door beside the engine, and a private way between them |
| [0038](0038-the-door-on-the-persons-own-computer-first.md) | The door runs on the person's own computer first, and the agents there are not walled off |
| [0039](0039-the-app-on-the-persons-own-computer.md) | The app on the person's own computer: it starts the team, holds the proof, and keeps the key in the computer's own safe |
| [0040](0040-a-real-run-on-the-persons-own-computer.md) | A real run on the person's own computer: asked for by name, guarded by rules, held to a dollar a run and three a day |
| [0041](0041-the-key-in-the-windows-safe-and-the-window-that-asks-for-it.md) | The person's key in the Windows safe, and the small window that asks for it |
| [0042](0042-the-app-hands-the-key-to-the-gatekeeper-built-and-switched-off.md) | The app hands the key to the gatekeeper and tells the door, built and switched off |
| [0043](0043-the-first-start-in-the-app.md) | The first start in the app |
| [0044](0044-the-guard-round.md) | The guard round: more names, a look that fails closed, and no `..` in a path |
| [0045](0045-a-real-job-runs-on-the-persons-own-claude-plan.md) | A real job runs on the person's own Claude plan |
| [0046](0046-the-starter-pack.md) | The starter pack |
| [0047](0047-getting-started.md) | Getting started, the phase after the first start |
| [0048](0048-the-install-file-carries-node.md) | The install file carries the team and its own Node |
| [0049](0049-the-owners-own-caps-on-money.md) | The two caps on money are the owner's own, kept in one place and shown |
| [0050](0050-the-plan-pays-the-owner-watches-his-limits.md) | On the owner's own Claude plan nothing is counted in dollars; HallWard watches his two Claude limits |
| [0051](0051-first-run-guide-and-quick-start.md) | The first run is a guide the owner can leave and come back to, and a Quick Start in two languages |
| [0052](0052-the-app-is-a-company-with-projects.md) | The app is a company with projects, in a new part of the engine beside the town |
| [0053](0053-building-roles-write-source-inside-their-own-project.md) | Building roles write source files inside their own project, and the engine runs everything else |
| [0054](0054-the-window-opens-the-company.md) | The window opens the company and not a town |
| [0055](0055-the-company-reads-public-sites-before-it-asks.md) | The company reads public sites before it asks, and the engine does the reading |
| [0056](0056-the-reviewer-sees-the-page-in-a-browser.md) | The reviewer sees the page in a browser |
