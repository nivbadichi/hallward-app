# ADR-0049: The two caps on money are the owner's own, kept in one place and shown

Date: 2026-12-22. Status: accepted (the owner's yes of 2026-12-22). Replaces the numbers in ADR-0045 decision 3
and the "one dollar, three dollars" ceilings of ADR-0040.

## Context

On the person's own computer the engine held two numbers of its own: one US dollar a run and three a day
(`OWN_COMPUTER_CEILINGS`). The day was "the lower of three dollars and the town's own limit". The app lets the owner
choose a daily limit from 1 to 20, so a limit of ten dollars was shown as ten and silently held to three. The owner
could neither see the cap nor change it, and nothing said that a run had been stopped by a number he had not chosen.

## Decision

1. **One setting for each cap, the owner's.** The day is the town's `budget_per_day` and a run is the town's
   `limits.max_usd_per_run`, both in the town's own settings in the app's data. The engine reads them from there and
   fixes no number of its own. The only numbers the engine names are what a town starts with (one dollar a run, three
   a day) and the range the owner may set (a run: 0.5 to 20 in steps of 0.5; a day: 1 to 20 in whole dollars), all in
   `engine/src/limits.js`.
2. **One way to write them.** The engine's `budget` operation: scope `town` for the day (as before), and a new scope
   `run` for the cap on a run. The door takes `POST /run-budget` beside `POST /day-budget`; the app's core has
   `set_run_budget` beside `set_day_budget`; the page has one row for each in the Budget tool. Nothing else writes them.
3. **The day of the computer is the town's purse.** The second number "day of this computer" is removed: the town's
   daily limit already is a purse the guard checks, and a run is told the smallest of the cap on a run and what is left
   in each purse.
4. **Seen.** `GET /money` carries `caps`: both caps, their starting numbers and range, and where today stands
   (`ok`, `near`, `stopped`, `no-limit`). The Budget tool shows the cap on a run beside the day's money.
5. **Never silent.** From four fifths of the day the owner is told once; when the day is all used, jobs wait (nothing is
   lost) and the owner is told why, once. Both notices are in English and in Hebrew, the Hebrew on its own line wrapped
   as a right-to-left isolate. The page shows the same two notices from the money read.

## Consequences

- A town the owner set to twenty dollars a day can now spend twenty on the person's own computer; the starting
  three dollars are a default, not a ceiling. The owner is the one who raises it, and sees where it stands.
- A run on a plan is still Claude's own estimate of use, not a charge (ADR-0045); the caps are ceilings on that estimate.
- `hallward budget <town> run <amount>` is new; `none` is not accepted for a run: a run always has a cap.
- Not done here: a cap on a run per agent, and a per-week cap.
