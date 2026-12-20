# ADR-0043: The first start in the app

**Status:** Accepted for stages 1 to 4, a parked stage 5, stage 7 told honestly, stage 8 as a real job through the town and the daily limit in the Budget tool (built in `app/design/` and `app/shell/`); stage 9 as the end of the walk (decision 15); stages 5 and 6 as stages are planned and not built
**Date:** 2026-12-09
**Since 2026-12-09:** a real job runs on the person's own Claude plan ([ADR-0045](0045-a-real-job-runs-on-the-persons-own-claude-plan.md)); where stage 5 below says "your key", the plan way's sign-in in Claude's own window comes first, and the money rule left for later is ADR-0045 decision 3.
**Deciders:** the owner's wish to be walked in by Douglas inside the app itself; the choices below are the lead's, and the owner may overrule any of them

## Context

The first start is nine stages with Douglas ([DESIGN.md](../../DESIGN.md) sections 0.1 and 0.2). It was built and
approved as a stand-in that runs in a browser behind `?start`. The app ([ADR-0039](0039-the-app-on-the-persons-own-computer.md))
shows the daily screen at once and never shows the first start, so the person who opens the app for the first
time meets a town and no guide. Several stages are made up on the stand-in page: a key box in the page (against
ADR-0039 decision 5), a percent, a checker who walks over and "$0.12" (against "Nothing of the stand-in day is
mixed in", DESIGN.md 0.3). This record decides how the first start runs inside the app without any of that.

## Decisions

1. **The first start is the front door of app mode.** When the core is present and the saved record is not
   finished for this town, the page runs the first start over the town the core started. The town is drawn
   from the door's agents first, then the first start hides those who have not joined. Only agents the town
   has can be chosen for the team.
2. **Three groups of stages.**
   - **A, real now:** hello (1), you (2), team (3), rules (4), and later budget (6) and ready (9). Stages 1 to 4
     are the page alone; nothing leaves the computer. Stage 6 will set the town's real day ceiling: the door's
     `POST /day-budget` is joined, the core's operation that calls it (`set_day_budget`) is built and the page
     uses it in the Budget tool (decisions 12 to 14); stage 6 as a stage in the talk is not built.
   - **B, waits for real runs and for stage 5 to drive the key window:** power (5). The key window and its two
     operations (`key_state`, `key_open`, ADR-0041) are in the app, reached today from the corner Key tool, which
     the first start hides. Until stage 5 drives that window, it says one honest line and stays open (decision 8).
   - **C, told honestly:** link (7) and task (8), decisions 5 and 6.
3. **The saved record and how it is rebuilt on each open.** The conversation (the stage reached, the answers, the
   team) stays in the page's one saved record, which survives the app closing. The record gains two fields: `app`
   (it was made in the app) and `town` (the town it was made over). The key is never in it. What is true
   elsewhere is worked out again from its source on every open once those stages are built: whether a key is
   saved (the core), the town's ceiling (the money read), the first job's state (the jobs read). A record made
   over another town keeps the answers, the team and the rules, keeps the stage it reached up to 5, and drops
   everything after the rules. A record finished for this town, or set aside at stage 5 (decision 8), opens the
   daily screen and nothing of the first start shows again.
4. **The town's identity** is the time of the first row of its change log, read with the read the page already
   uses. The row is written when the town is made and an engine operation never rewrites the log. When the log
   could not be read the town is unknown: the page keeps the record's own town, trusts the record's own word
   that it is finished, and saves nothing at the start. A record that has no town yet takes the town of the
   first good read. (A name is no identity: every sample town is called "Sample town".)
5. **Stage 7 stays as a stage; no Connect.** Nothing can link a service yet. Douglas says "Links come later. I
   ask when a job needs one." with one button that leads on. **Built (2026-12-09, app mode only):** under his line stand
   the two rows of what a link would allow (the browser's list for the first job), "Nothing goes out without your
   yes." and one button, "Next"; there is no Connect, no Later and no waiting
   sign, and the page never says "Connecting" or "Linked" in the app. **Stage 8 is built (2026-12-09):** the button leads on to stage 8 in the same talk
   (`link` stays empty); it first ended the first start with `fin: true, parked: 8`, and "To my town" is now stage 5's alone. A person cannot yet reach stage 7 by the talk (stage 5
   still ends with "To my town" and stage 6 as a stage is not built): it opens only for a saved record that stands
   there. On open, a record at stage 7 for this town opens stage 7; a record at stage 6 opens stage 5; a record at
   stage 8 or 9 that is not finished opens stage 8 (built, decision 6); a record made over another town goes no further than stage 5.
   A finished record opens the daily screen. Coming back says "Welcome back, <name>. We stopped at the first link."
   with the amber mark. In the app nothing has switched the team on (decision 8), so the city is not switched on at
   stage 7: it brightens a step per stage and is fully on only when the first start is finished. The saved record
   no longer says `power: true` in the app. The browser `?start` path and door mode are unchanged.
6. **Stage 8's first job is a real job.** Douglas answers one sentence, read-only, up to one dollar, through the
   town, done by the stand-in body until real runs exist. No percent, checker or cost is made up in the app; the
   cost reads "Not recorded" while runs are stand-ins. **Built (2026-12-09, app mode only; DESIGN.md 0.6):** Douglas says "A small first job: ask me one
   thing." and "Ready means: the job is done in your town."; one box ("Your sentence", 200 characters, filled in advance with the stage 2
   answer), "Go" and "Later". Go makes a key once (`dmKey`), saves `job: {key, text, ids: []}` before anything is sent, and sends the sentence by the
   daily screen's path (`say_to_lead`, never with `real`); a second press, a retry or a reopen sends the same key. The jobs the town names are saved as
   `ids`; for a repeated sentence (`created: false`) they are found in the jobs read by the answer's event number (the read carries `event_id`; after
   two reads that show none, the sentence is said to have made no job). A refusal is said in the town's words, the sentence returns to the box and the
   key is dropped; with no answer the key is kept. The job is followed from the reads the page already makes (no clock): stopped, waiting for money,
   waiting for a yes (a question of this job only; another job's stays held, decision 10) and done are each said or asked in the town's words, and a done
   job opens the talk with the result the town recorded (job, kind, who, "Done" with its time, cost, runs; "Not recorded" for a run with no reported
   cost; the stand-in's text is not shown). Accept and Change (a second sentence, "What to change", 80 characters, under its own key, saved as `chg`)
   follow. A return opens stage 8: from its start with no job, following with a job that is running or waiting (nothing is sent), sending the same key
   again when it never got an answer, the result when the job is done. While a key is saved with no job number (a lost answer), the box shows the saved words read-only and Go only sends that key again, for the change box too, so no edit can make a second job. While the town is not known (its change log could not be read) a saved job is neither sent nor followed and stays on record; a read that shows the same town takes it up, one that shows another drops it (stage 5). The saved job is checked field by field: a broken change drops only itself, and a record below stage 8 holds no job. The stand-in's job table is never
   reached in the app, so a team with no job in it cannot break stage 8. The city is not switched on and never brightens past the finished one.
7. **After the first start the city shows the town's agents** as the daily screen does, not only those who joined.
8. **Stage 5, before it drives the key window** (the lead's decision after the second reading): Douglas says
   "Next is your key. Use the Key tool when you are ready." with one button, "To my town". There is no ladder and
   no key box in the page, and no amber mark. Until the button is pressed a reload shows the same line and the
   button. Pressing it ends the first start onto the daily screen at once (tools, day line, the sentence box, the
   Key tool, and a waiting yes question) and saves the record as finished for now with the stage set aside
   (`fin: true`, `parked: 5`; stage 8's Accept and "Later" no longer end it this way: they lead to stage 9, decision 15), so a later piece can bring stages 5 and 6 back. Later opens go straight to the daily
   screen. When stage 5 drives the key window, the ladder and the last line follow: after a key is saved Douglas
   says "Your key is saved."; "Your team is on." waits until real runs are switched on.
9. **One line is added under the rules' "Your things stay on this computer."**: "What a job needs goes to
   Claude." Not built in the first piece: the stage 4 text is unchanged there.
10. **While the first start is open** the tools and the day line stay hidden, as in the browser. The "out of
    reach" banner still shows: a team that stopped is always said. A question that waits for the owner's yes is
    held until the first start is finished (in this piece: until "To my town"), and the town's news is neither
    drawn into Douglas's talk nor announced meanwhile. An agent's card says what the town says ("Free",
    "Working · Job 3"), never a word made up by the first start.
11. **Starting over, for walks only.** A debug build opened with `--first-start-new` loads the page as
    `?start=new`; the page drops it from the address at once so a reload resumes. The release build ignores the
    argument and has no way to start over (the first start runs once). The argument reads no key and switches
    nothing else.

12. **The town's daily limit is a sixth operation, `set_day_budget(dollars)`.** It refuses outside 1 to 20 in the
    core, before any request, with a refusal in the door's own shape; inside that it posts to the door's
    `POST /day-budget` and gives the door's status and words. It joins the closed list in every place the list
    lives: `build.rs`, `generate_handler!`, one permission (`allow-set-day-budget`) in the page's capability in
    `tauri.conf.json`, the shell README's table, and (by this note) the list of ADR-0039 decision 1, which
    now holds six operations on the town and two on the key. The key window is not granted it.
13. **The town the app makes fits any ceiling from 1 to 20.** Its ceiling at making is 3 (the owner's ruling of a
    daily limit of three dollars, as a ceiling). The engine's check holds that the districts' shares add up to
    no more than the ceiling and the door refuses a ceiling below them; an empty share counts as nothing to
    spend, so a job would wait for money for ever. So no share is left empty and none is large: the two
    districts that have an agent with money (town-hall for Douglas, people for Pippa) get half a dollar each,
    which is exactly 1 in all, and each of those agents gets its district's whole half. The check then accepts
    every ceiling from 1 up, and a job at level "ask" still reaches its question and waits for the yes. The
    engine does not scale shares, so shares that fit are the simplest honest arrangement. A town made earlier
    (the owner's `sample-1`, if it was made by an earlier build) is not rewritten: it keeps a ceiling of 20 and
    shares of 4 and 2 and is left aside, as it is. **Which town the app opens is the lead's decision of round 2
    (the owner may overrule it):** a new town carries a last mark, `fits-any-limit`, written after its money was
    given; the app opens the newest town that has all three marks (`ready`, `ready-for-a-yes`, `fits-any-limit`),
    and when none has, it makes the next numbered town the new way and opens that. It never tops up, rewrites or
    deletes a town made the old way, and `for_a_yes` no longer runs on one. The alternative, lowering the old
    town's shares once on one click (the reader's recommendation, because it keeps the town's history), was not
    taken: it needs a seventh operation and an act on the owner's own town, and it stays open as his choice.
    Real runs keep their own cap of three dollars a day in the engine (ADR-0040), whatever this ceiling says.
14. **The row in the page** (app mode only; DESIGN.md 0.4): "Daily limit", a number from 1 to 20 with a minus, a
    plus and Set, in the Budget tool. The page does not keep what the town holds: after Set the row stays dimmed
    until the door's money read shows the number (after two reads that do not, it shows what the town holds); the
    tool and the day line draw the ceiling from that read. A refusal is shown in the town's own words and the
    number goes back to the town's own. The first start's leftovers of the second reading are closed in the same
    piece: a finished record with no town adopts the first known town (A-N1); "To my town" puts each yard and
    each retired agent as the daily screen does (A-N2); and Douglas carries the amber mark while a question waits
    for the owner's yes once the first start is over (A-N3).
15. **Stage 9, Ready, is the end of the walk in the app.** Accept at stage 8, "Later" before Go and the quiet "Later" while a job is
    followed all lead to it in the same page, with no reload (`fsTkFinish` in `app/design/arena.src.html`). The record is saved
    finished first (`fin: true`, stage 9, no `parked`, the town as before, the job as each ending keeps it: Accept and the quiet
    "Later" keep it, "Later" before Go keeps only a saved key with no numbers). Then the talk closes, the count gives way to the day
    line, the city is its finished self and no brighter, and the three tools rise one by one (the Key button stays out of the rise), each opening onto what the town
    reports (the daily screen's own windows: Projects lists the town's jobs, Budget the town's money with "Not recorded" where
    the town gives none, Team the town's agents). Douglas says "That's it. Touch me when you need something." once, as a line
    of his ordinary talk, and it is announced; the same line stays in his small bubble over his name until his name is first touched; he does not say "Your team is on.", which waits for real runs. The focus rests on
    Douglas's name, where his line and any question wait one press away; for a moment after stage 9 a doubled Enter on
    his name does not open his talk, and while his bubble shows a held Enter does not either. With reduced motion the tools appear at once and the same words are said. A yes-question of
    another job, held while the first start ran, shows at once: his amber mark and the question with Yes and No in his talk;
    nothing is answered for him. Every later open of the same town goes straight to the daily screen; a record saved by the piece
    before (`fin: true`, `parked: 9`) is read as finished the same way and is not walked again. A finished record over another
    town opens the first start again at stage 5 at most and keeps the earlier answers. The browser's `?start` stage 9 and door
    mode are as they were. The view is set at once when stage 9 ends, because a name drawn off the glide of the camera loses the
    focus.
16. **Stages 5 and 6 in the app (2026-12-13; supersedes decision 8, and the stage 6 part of decision 7).** HallWard has no
    sign-in of its own (ADR-0045): stage 5 tells the person to sign in to Claude once, in Claude itself, and shows a status row
    from the core's `plan_status` `[answer, signed_in, ends]` (asked when the talk opens, every 5 s while it stays open and the
    window is seen, on "Check again" and when the window returns; never with the talk closed; a rejected, late or odd answer
    reads as "did not answer"). One plain line for each answer; signed in moves to stage 6. The amber mark now shows while stage 5
    waits (it is his move). `ends` is a date, not a plan name, so no plan name is shown. Stage 6 reuses the browser's, and Set goes
    through `set_day_budget`; nothing is saved as set before the town takes it, a failure leaves stage 6 open, and a record at
    stage 6 reopens at stage 6. After it, the page asks the eighth operation, `runs_are_on` (a plain bool, true only for a team
    that is up on the plan way). It is about real runs, it only reads, it takes nothing from the page, and it is the one
    stated exception to the rule that no operation of the page's list names real runs (the test in `gate.rs` names it and
    holds its shape to `(State<Arc<Team>>) -> bool`); the name is not a way round that rule: "Your team is on." and the
    city lights once when true, "Your team switches on with your first real job." otherwise (always, until real runs are switched
    on). The app's welcome-back lines for stages 2 to 8 and stage 4's rules line lost their "we". Set at stage 6 gives up after ten seconds without an answer (the core may wait about a minute while the team starts) and Set is ready again; one outcome counts per press, so a late answer is dropped.

## The operations

The first piece added none. This piece adds `set_day_budget` (decision 12). The page uses the reads, the owner's
sentence, the line of changes, the owner's yes and no, and the daily limit. Present and not yet used by the first
start: `key_state` and `key_open` (ADR-0041). Since 2026-12-13 the page also uses `plan_status` and the eighth operation `runs_are_on` (decision 16). The key window is not used by stage 5.

## Consequences

- `arena.src.html` gains an app branch of the first start; the browser `?start` path and door mode are unchanged.
  The two share one saved record key, and an app record carries `app` and `town`.
- A first open of the app shows Douglas alone in the city, and stages 1 to 4 run over the real town. A second
  town keeps the person's answers and the stage reached, up to 5.
- The person is never stuck: after "Agreed" the one button reaches the town, the Key tool, the sentence box and
  the one-click yes.
- Known and left: the first start's walk-in uses the page's own looks for the town's agents; an agent the page
  has no hello line for is introduced as "This is <name>."

## Not proven

- That the first row of a freshly made town's change log exists and is stable was read from the engine's code
  (the operations that make the town write it) and not seen in a real town.
- The row in the real window, a real screen reader, and the owner's existing town. The row was walked in a browser with
  a stand-in core only (1440 and 420 wide, the keyboard alone, reduced motion). That a freshly made town accepts 1, 3
  and 20 in the real door and engine is written into the ignored Windows test and was not run here; the arithmetic of the
  shares is a plain test. That a job at level "ask" still reaches its question under half-dollar shares was read from
  `engine/src/guard.js` (a purse is open while it is not empty) and is covered by the same ignored test (its two jobs that wait for a yes).
- Where the page viewer keeps the page's saved record on this computer, and that it survives every way the app can
  end, beyond the note in `app/shell/src/main.rs` (three of three on one walk).
- Stage 7 in the app was walked in a browser with a stand-in core (1440 and 420 wide, the keyboard alone, reduced motion), and on 2026-12-09 in the real window by the lead, with a seeded record: the welcome-back line with the amber mark; the honest line, the two rows and one button at 1440 wide and drawn 420 wide (nothing scrolls sideways); Tab then Enter on the button; the daily screen with its tools; closed and reopened onto the daily screen. Nobody can reach stage 7 by the talk yet. **Not walked in the real window:** a screen reader, reduced motion, `?no3d`.
- Stage 8 in the app was walked in a browser with a stand-in core that answers `say_to_lead`, the reads and the line as the door's README describes (1440 and 420 wide, the keyboard alone, reduced motion): one call for a double press and a held Enter, a reload while the job runs (no new call), a reload before the answer (the same key, the job found by its event number), a refusal, no answer and a retry with the same key, a failing job, a yes through `guarded_yes` with another job's question not shown, Change, Accept and "Later"; the browser `?start` path was walked once from stage 7 to the end and is as before. Breaking the rule once on purpose (a new key on every reopen) made the reload walk fail with two keys; it was put back. **Not proven:** stage 8 against the real door and engine and in the real window; that the real jobs read carries `event_id` as the door's code says (read from `door/src/reads.js`, not run); what a real job's runs and costs look like; a screen reader; `?no3d`; a job that spawns further jobs (only the jobs the answer names are followed).
- Stage 9 in the app was walked in a browser with a stand-in core (1440 and 420 wide, the keyboard alone, reduced motion): Accept, "Later" before Go and the quiet "Later" each ending on the daily screen with the record saved finished; Projects, Budget and Team drawn from the town's reads; a reload and a record from the piece before opening the daily screen at once; a held yes-question showing after stage 9; a finished record over another town opening stage 5; the browser `?start` path unchanged; no console error. A deliberate break of the finished-record check made the reload walk the stage again, and was put back. On 2026-12-09 the lead walked it in the real window with the sample town: "Later" before Go and Go then Accept each ended at stage 9 with the record finished; the tools and the day line rose, the Key button not among them; Douglas's line showed in his small bubble over his name and went at the first touch of his name; real repeated Enter key-downs on his name left his talk closed while a plain Enter opened it; a reload and a close and reopen went straight to the daily screen; 420 wide nothing scrolled sideways. **Not walked:** a screen reader, `?no3d` in the real window, and the rise of the tools felt by a person at its real speed.
- Stages 5 and 6 in the app are not built as stages, so nothing is proven about them.

## Left for later

- **Before real runs, the money rule is not settled.** A real run may cost up to one dollar against a half-dollar
  share, and two runs started together may spend more than a district holds before either is charged. Three ways
  are open and none is decided: (a) shares of a whole dollar and a ceiling of at least 2 (the lowest the owner
  could then set), (b) the engine charging a run's whole dollar up front and giving back the difference, (c) the
  engine refusing a job whose district holds less than a dollar. The reader's wording of the ways: (a) the per-run
  cap never more than what is left in the tightest purse; (b) every share at least the per-run cap; (c) accept a
  one-run overshoot and tell the owner. Also open: the own-computer three-dollar check (`engine/src/guard.js`, line
  134) does not see the owner's lower daily limit. This piece does not touch it: the app opens no real run.
- A making that keeps failing leaves a new numbered town folder (about 100 KB each) at every opening. Later: a first
  mark when a making starts, and a retry in that folder or a stop with the error.
- `fsLeave` can still seat a retired agent twice while it is walking (cosmetic).

- While the first start is open the town's news still collects in Douglas's thread, which keeps only its last 30
  lines, so some news can drop off before the person sees it (for the ticket that finishes the first start).
- (Closed 2026-12-09: the app's stage 8 never reaches `FSJ`; the browser's still does, which has only the seven known agents.)
- (Closed 2026-12-09: stage 9 in the app, decision 15.)
- Stage 8 follows only the jobs the sentence's answer names; a job those jobs make later is not followed.
- Bringing the set-aside stages 5 and 6 back: a record with `parked: 5` or `parked: 8` must be read by that ticket (a record with `parked: 9` is already read as finished).
