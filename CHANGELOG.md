# Changelog

What changed in HallWard, newest first. Versions are listed once a release is made.

## Unreleased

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
