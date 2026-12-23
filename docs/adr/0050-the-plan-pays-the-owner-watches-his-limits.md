# ADR-0050: On the owner's own Claude plan nothing is counted in dollars; HallWard watches his two Claude limits

Date: 2026-12-23. Status: accepted (the owner's words of 2026-12-23: "Why a separate budget? If HallWard simply uses
the user's subscription, let it just use the subscription's tokens. We can just give an estimate of what percent of
the tokens it will take."). Narrows ADR-0049: its two dollar caps now hold for a paid key only.

## Context

ADR-0049 made the two dollar caps visible and the owner's own. But a person on his own Claude plan pays no money per
run: the plan has two limits instead, a 5-hour one and a weekly one, and everything he does in Claude (chat, Claude
Code, other devices, HallWard) draws on the same two. A dollar budget was therefore the wrong thing to show, and it
did not protect what he actually runs out of. One night HallWard used the whole limit and locked him out of his other
Claude work.

## What is documented, and what is not (the sources behind this decision)

- Claude Code prints `rate_limit_event` lines in `--output-format stream-json --verbose`; the documented fields are
  `status`, `resetsAt`, `rateLimitType`, `utilization`. On this computer's Claude Code (2.1.357) the line also carries
  `unifiedWindows.five_hour` and `unifiedWindows.seven_day` with their own `utilization`, `resetsAt`, `status`. That
  second part is **observed, not documented**; the code reads it defensively and shows nothing when it is absent.
- Claude Code answers its own `/usage` command in a non-interactive run (`claude -p /usage …`) without a model turn
  (reported cost 0, about ten seconds). The answer has a structured `usage_report.rate_limits.limits[]` with
  `kind` (`session`, `weekly_all`, `weekly_scoped`), `percent`, `resets_at`. This is how a reading is asked for before
  a run. It is observed on this version, not a promised interface.
- The status line's `rate_limits` exists only in the interactive program, so a run cannot use it.
- Anthropic does not publish the limits as token counts, and they are shared with chat and other devices. So any
  "percent of tokens" HallWard computes itself would be a guess: only Claude's own percentages are shown as readings.
- Environment variables for an API key take precedence over the signed-in plan; HallWard never sets them in plan mode
  and never passes on the sign-in.

## Decision

1. **Plan is the default.** A town has `billing_mode`: `plan` (the default) or `key`. In plan mode no dollar purse is
   checked, no `--max-budget-usd` is passed, and nothing is charged to the budget table. Claude's own cost estimate of a
   run is still kept on the run record. The dollar caps of ADR-0049 stay, unchanged, for `key` mode and for runs that
   are not real plan runs (the stand-in).
2. **The guard is a locked floor.** `usage_guard.pause_pct` is the owner's line (50 to 95 in steps of 5, default 90);
   the warning is ten points under it (default 80). There is no value that means "no guard". When either limit is at
   the line, jobs wait (nothing is lost) until the limit resets or the owner raises the line, so his other Claude work
   keeps room.
3. **Unknown never stops work and never invents a number.** A reading is asked for before a waking (at most every
   45 seconds) and read from `rate_limit_event`s during runs. A reading older than ten minutes, or none, is "unknown":
   work goes on and the page says the limits could not be read.
4. **Never silent.** The owner is told once per window when a limit passes the warning and once when HallWard has
   paused, in English and in Hebrew (right to left), in the timeline and on the Budget tool. A run that stops because
   Claude's own limit was hit says so ("Claude stopped the run: …").
5. **An estimate is labelled one.** From the measured changes in the two percentages across finished runs (`usage_log`),
   the Budget tool says "a job usually takes about X% of the 5-hour limit …, an estimate from N measured jobs"; with
   fewer than three measured runs it says there is no estimate yet. Changes are only taken when both readings are in
   the same window (same reset time), and other Claude work moving the numbers is said to blur them.
6. **One way to change it.** The engine's `budget` operation gains scope `mode` (`plan`|`key`) and `usage` (the pause
   line); door `POST /usage-guard`; the app core `set_usage_guard`; reads `GET /usage` and `mode` and `usage_guard` in
   `GET /money`. The app's Budget tool shows two bars with their reset times and the pause line in plan mode, and the
   dollar rows of ADR-0049 in key mode.
7. **Where a program is started.** Asking `/usage` starts the Claude program, so it lives in `body-claude.js` next to
   the run (`askClaude`); the regression test that only the real body starts a program counts two places there.

## Consequences

- A person on a plan sees what he can run out of, and no money number that does not apply to him.
- The numbers are Claude's; if a later Claude Code version changes `/usage` or the event, the reading becomes
  "unknown" and the work is not stopped; the tests that read the shapes will say so.
- Handbook rules COST-01, COST-03, COST-04 and COST-07 follow (a share of the plan is the unit; a run's cap comes from
  the guard; the stop is the pause line).
