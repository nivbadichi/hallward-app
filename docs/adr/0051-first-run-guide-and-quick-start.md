# ADR-0051: The first run is a guide the owner can leave and come back to, and a Quick Start in two languages

Date: 2026-12-23. Status: accepted (the owner's words of 2026-12-23: the first run should feel "like starting a new
game": a prologue, the connection, short explanations, practice, power-on and an instructions page, for a person who
cannot code). Extends ADR-0043 (the first start) and ADR-0047 (Getting started); does not replace them.

## Context

HallWard already has a nine-stage first start with Douglas (ADR-0043) and a six-part "Getting started" phase
(ADR-0047: Look around, Explained, Set-up check, About you, Practice, Way back). What was missing after ADR-0050 was
that the first start still asked for a dollar limit that no longer applies to a person on his own Claude plan, the
cost explanation spoke of dollars, there was no written Quick Start, and the set-up check did not say who pays.

## What was looked at, what was taken, what was dropped

Sources (fetched 2026-12-23, paraphrased; the list with the rows marked "unverified" is in the working notes of this
change, and nothing marked unverified is relied on here):

| Source | Taken | Dropped, and why |
|---|---|---|
| Claude Code quickstart (code.claude.com/docs/en/quickstart) | First run = install, check, sign in on first use; an approval before changes. The set-up check mirrors it: found, signed in, and plain next steps. | Terminal commands: the owner is not shown any. |
| Replit Agent docs | Describe in plain words; approve before it acts; a way back. Matches "your yes" and the Way back part. | Publishing emphasis: the first project is practice. |
| GitHub Desktop getting started | Sign-in is its own step, reachable later. | Nothing else documented there. |
| Nielsen Norman Group, onboarding articles | A visible skip; short and optional; help at the moment it is needed; staged steps for steps that do not depend on each other. | "No tutorial at all": a practice with nothing real at stake is the exception NN/g itself allows for unfamiliar work. |
| Userpilot, Produktly benchmarks | Under five minutes to the first useful thing; five lines at most; most people do not finish, so every part saves where it stopped; a replay the user starts. | Vendor numbers are not quoted as facts; the "skippable beats mandatory by 25%" claim has no method and is not used. |
| Duolingo (First Round, Appcues) | Try before being asked for anything; a soft "later"; a friendly guide (Douglas). | Streaks and pressure: wrong for a business owner. |
| Super Mario Bros. 1-1, Portal (Valve talks, via secondary summaries) | One idea at a time; the first level is the lesson; watch real people instead of reading reports. | Wordless teaching: owner and client, gates and "never without your yes" are abstract and need a few words. Some Valve material was read only through summaries and is marked so. |
| W3C internationalization (`dir`, bidi), MDN logical properties, WCAG 2.2 SC 2.2.1 | `dir="rtl"` and `lang="he"` in the markup; logical properties; English names inside Hebrew isolated; nothing advances on a timer. | Vertical writing modes. |

## Decision

1. **Extend, not rebuild.** The nine stages and six parts stay. What changes follows ADR-0050:
   - Stage 6 of the first start, in the app, asks where HallWard pauses (50 to 95 percent in fives, 90 to start)
     through `set_usage_guard`, and says plainly that no dollars are counted. The dollar stage stays only in the
     browser demonstration.
   - The set-up check (part 3) has "Where HallWard pauses" in place of "Daily limit set", and says "Paid by your own
     Claude plan". Found, signed in and the folder are as before: the page asks the core, and a fix is one plain step
     the owner does himself (HallWard never installs and never sees the sign-in).
   - The cost tab of Explained (part 2) and the look at Budget (part 1) speak of the two Claude limits, not dollars,
     when the town is on a plan; the safe-settings row of the starter read follows the same mode.
2. **A Quick Start in two languages**, five short lines, in part 6 ("Way back") and as `docs/quick-start.md` and
   `docs/quick-start.he.md`. The Hebrew is right to left (`dir="rtl"` `lang="he"`) in the page and a Hebrew file in the
   docs, checked.
3. **Skippable, resumable, replayable.** As ADR-0047 already has it: Later keeps the place, each part saves, and the
   corner entry brings the phase back from any part. Nothing advances on a timer.
4. **Practice is a real run through the real gates**, with nothing sent, posted, paid or deleted (the starter jobs of
   ADR-0046); not changed here.
5. **Power-on check.** The set-up check is the power-on: the Claude program found, signed in to a plan, where HallWard
   pauses, and a folder. It never restarts anything; the one sentence about closing and reopening HallWard is said only
   when all four are ready and the person has just signed in.

## Not done, and why

- A separate full-screen "game-like" prologue and a second practice project: ADR-0043 and ADR-0047 already give the
  spoken prologue with Douglas and the six parts; adding another path would double the maintenance without a real
  person having walked the current one. The next step is to watch two people use it (precedent: Portal's playtests).
- A walk-through with a real screen reader: not done. What was done (2026-12-23): the Quick Start is a labelled group with a level-3 heading and a labelled list in each language, the Hebrew part its own right-to-left group (dir and lang), and a page test holds that structure. Reading order and announcements still need a person with a screen reader.

## Consequences

- A new person on a plan never sees a dollar amount he cannot act on.
- The Quick Start lives in three places (page, English file, Hebrew file); a test holds all three to five lines each and
  the Hebrew to right to left, so one cannot lose a line unnoticed.
