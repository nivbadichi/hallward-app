# Changelog

What changed in HallWard, newest first. What each version up to 0.3.1 held is on the
[releases page](https://github.com/nivbadichi/hallward-app/releases); from the next one on it is listed here too.

## Unreleased

### Added: the app is a company with projects

- You open a project and say what you need. The company asks, writes a specification, builds after your approval, reviews its own work and
  releases the result to a folder. It replaces the town of agents in the app ([ADR-0052](docs/adr/0052-the-app-is-a-company-with-projects.md),
  [ADR-0054](docs/adr/0054-the-window-opens-the-company.md)).
- The roles that build write only inside their own project, and the engine runs the tests and Git
  ([ADR-0053](docs/adr/0053-building-roles-write-source-inside-their-own-project.md)).
- Public sites given as examples are read by the engine before the questions ([ADR-0055](docs/adr/0055-the-company-reads-public-sites-before-it-asks.md)).

### Fixed: the tests in the container run again

- The image was missing Git and files that the company's tests read, so nothing was tested there. CI now runs the container too.

### Fixed: a page check left empty tiles in Alt+Tab

- Edge gave Windows an entry for each page it tried, and the entries stayed after it had closed. It no longer does.

### Added: the reviewer sees the page in a browser

- Before a page is judged, the engine opens it by its file address in the Chrome and Edge of the computer, with no window and no network,
  and hands the reviewer what was read. The reviewer may ask once for more, from a closed list of acts. A browser that is missing is
  written as not tested ([ADR-0056](docs/adr/0056-the-reviewer-sees-the-page-in-a-browser.md)).

### Known and open: the page check is not safe enough yet

- A second security check of the browser part, by a checker who did not write it, was not clean. What is open is listed in
  [ADR-0056](docs/adr/0056-the-reviewer-sees-the-page-in-a-browser.md#what-the-second-attack-found-open).

### Added: CONTRIBUTING and SECURITY

- How to propose a change and how to report a security problem. CI also runs the browser tests on Windows, where the browsers are.

### Changed: the documents speak of the company

- The README, PRODUCT.md, DESIGN.md, both quick starts, the tour and the door's guide now describe the company app
  ([ADR-0052](docs/adr/0052-the-app-is-a-company-with-projects.md)). The town's design is DESIGN.md at the tag v0.3.1.
- New: a user manual in English and in Hebrew (`docs/manual/`).
- The handbook's runtime page says for each of its eleven required changes whether it is done, partial or open.
- The old pictures of the tour, which showed the town, were removed.

### Fixed: the usage reading no longer goes missing on a cold start

- Claude fills the structured limits of `/usage` only when it already has a fresh answer, so a cold start sometimes gave no reading and the pause line had nothing to act on. The two percents are now also read from the words of the same answer ("Current session: 8% used"); the reset times, which the words give in the local clock, stay unknown rather than guessed. An unknown reading still never stops work.

### Changed: the first run follows the plan, and a Quick Start in two languages

- **No dollar question on a plan.** Stage 6 of the first start asks where HallWard pauses (50 to 95 percent in fives, 90 to start)
  instead of a daily dollar limit, and says that no dollars are counted. The set-up check says "Where HallWard pauses" and "Paid by your
  own Claude plan"; the cost answer and the look at Budget speak of the two Claude limits. A town paid for by a key keeps the dollar
  wording. The starter read's safe-settings row follows the same mode.
- **Quick Start.** Five lines in part 6 of Getting started, in English and in Hebrew (right to left), and as `docs/quick-start.md` and
  `docs/quick-start.he.md`. ADR-0051 lists what was taken from other first-run guides and what was dropped.

### Changed: on your own Claude plan HallWard counts no dollars; it watches your two Claude limits

- **Plan is the default.** A town on the owner's own Claude plan has no separate dollar budget. The Budget tool shows his
  5-hour and weekly limits as Claude states them, with their reset times, and the one thing he sets: where HallWard pauses
  new work (50 to 95 percent, default 90; the warning comes ten points earlier). There is no value that switches the guard
  off. The dollar caps of the previous change remain for a paid key (`billing_mode: key`). ADR-0050.
- **Your other Claude work keeps room.** At the pause line jobs wait, nothing is lost, and they go on when the limit resets
  or the line is raised. A limit that cannot be read never stops work and is shown as not read.
- **An estimate that says it is one.** After a few finished jobs the tool says what a job usually takes of each limit; before
  that it says there is no estimate yet.
- **New:** `hallward budget <town> mode <plan|key>`, `hallward budget <town> usage <percent>`, door `POST /usage-guard` and
  `GET /usage`, app core `set_usage_guard`.

### Changed: the two caps on money are the owner's, and visible

- **The hidden ceiling is gone.** A real run on the person's own computer used to be held to one US dollar a run
  and three a day by numbers fixed in the engine, whatever the owner set in the app (the screen took 1 to 20, and
  the engine quietly cut it to 3). Now the day is exactly the town's own daily limit and a run is told exactly the
  town's own cap on a run. A town that has set nothing starts with one dollar a run and three a day, and those two
  starting numbers are named in one place (`engine/src/limits.js`, `BUDGET_DEFAULTS`).
- **The owner sets the cap on a run in the app.** The Budget tool has a second row beside the daily limit:
  "The most one run may cost", from $0.5 to $20 in steps of half a dollar. It is written to the same place as the
  daily limit (`town.json`, `limits.max_usd_per_run`) through the engine's own `budget` operation (new scope `run`;
  command line: `hallward budget <town> run <amount>`; door: `POST /run-budget`), so the engine reads the very
  setting the screen writes. The cap on a run is shown with the day's money, and `GET /money` carries both caps, their
  starting numbers and range, and where today stands (`caps`).
- **A word at 80%, and a stop at 100% that never goes quiet.** When a purse reaches four fifths of the day the owner
  hears it once, in English and in Hebrew (the Hebrew on its own line, right to left). When the day is all used,
  jobs wait, nothing is lost, and the owner is told why in both languages; the Budget tool shows the same notice
  from the money read.
- The "day of this computer" as a second number beside the town's purse is removed: the town's daily limit is that
  purse. `OWN_COMPUTER_CEILINGS` and `ownDayUsd` no longer exist.
- The 80% line is now exact at the line itself (2.4 of 3 dollars is four fifths).

### Tests

- New `engine/test/budget-caps.test.js` (defaults, range, the operation and the command, a raised cap being
  honoured, 80% and 100% in both languages through the worker, and a scan that no second constant exists) and
  `door/test/run-budget.test.js` (the route, its refusals, the `caps` read). Tests that assumed the hidden three
  dollars now set the town's own limit to three.
