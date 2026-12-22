# ADR-0045: A real job runs on the person's own Claude plan

**Status:** Accepted; switched on 2026-12-20 on the owner's yes
**Date:** 2026-12-09
**Deciders:** the owner ("it needs to use the users claude billing plan"), the lead, within
[ADR-0040](0040-a-real-run-on-the-persons-own-computer.md)

## Context

ADR-0040 to ADR-0042 built one way for a real job on the person's own computer: a paid key the owner
makes himself, held by a gatekeeper, with a launch secret in each run's `ANTHROPIC_API_KEY`. Asked how a
real job should be paid for, the owner ruled on 2026-12-09: "it needs to use the users claude billing
plan." A real job is therefore paid for by the person's own Claude plan (Pro, Max, Team or Enterprise),
through his own installed Claude program, which he signed in to himself.

What Anthropic's own pages say (read 2026-12-09; not legal advice):

- [Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance): plan limits assume
  "ordinary, individual usage of Claude Code and the Agent SDK". The rules do not prevent an end user from
  signing in to the unmodified Claude Code program with his own subscription. A product's developer should
  use key sign-in for the product itself, may not offer a Claude.ai sign-in in the product, may not route
  requests through plan credentials on behalf of users, and may not collect, store or pass on Claude.ai
  credentials; sign-in completes through Anthropic's own flow; the program is not modified.
- [Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview): unless approved, third-party
  developers may not offer claude.ai login or rate limits for their products.
- [Consumer terms](https://www.anthropic.com/legal/consumer-terms), section 3, item 7: no access "through
  automated or non-human means", except with a key or where Anthropic explicitly permits it.
- How Claude Code chooses its sign-in: in `-p`, a key in `ANTHROPIC_API_KEY` always wins over the plan's
  sign-in; `--bare` does not use the plan's sign-in; a key helper (`apiKeyHelper`) in the settings is used
  before it. `claude auth status --text` says when the sign-in ends. Under a plan, `total_cost_usd` is
  Claude's own estimate of use, not a charge, and `--max-budget-usd` checks that estimate.

## Decisions

1. **The plan way is the main way; the key way is the second.** A real job is the person's own installed,
   unmodified `claude`, signed in by him to his own Claude plan in Claude's own window. HallWard never sees,
   keeps, asks for or passes on that sign-in. The key way of ADR-0040 to ADR-0042 stays, built and switched
   off, as the second way: it is used only when the plan way is off and the key way is on. Both are off in
   every build the owner can run; opening the app still starts no Claude and spends nothing.

2. **The engine's plan way.** `createClaudeBody` takes `ownComputer: { plan: true }` beside `{ secret }`
   (`engine/src/body-claude.js`):
   - no gatekeeper: a gatekeeper given with the plan way is an error, and so is another user for the run;
   - every name in `TAKEN_OFF_NAMES` is taken off each run's surroundings, matched without regard to case
     (Windows reads `Anthropic_Api_Key` as `ANTHROPIC_API_KEY`), whatever the engine's own surroundings
     hold: the key and sign-in names of `KEY_NAMES` (`ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`,
     `CLAUDE_CODE_OAUTH_TOKEN`, `ANTHROPIC_BASE_URL`, `ANTHROPIC_CUSTOM_HEADERS`) and the switches to another
     provider (`CLAUDE_CODE_USE_BEDROCK`, `CLAUDE_CODE_USE_VERTEX`, `CLAUDE_CODE_USE_FOUNDRY`). So the run uses
     the person's sign-in and nothing else. The same is done in the key way (the gatekeeper's address and
     placeholder are put on after), and the `HALLWARD_` names are taken off without regard to case too. The
     app's core takes the same list off the door and the status call;
   - no key helper in the run's settings, none of the person's settings loaded (`--setting-sources=`, as in
     the key way, so a key helper of his is not loaded either), and `--bare` is never passed;
   - the look before every act (`act-guard.js`, ADR-0040 decision 5, ADR-0044) and its hook apply exactly
     as in the key way;
   - **the person's Claude sign-in is not read by a run**, in both ways: the look stops a reading tool (Read,
     Grep, Glob, LS) and a looking command (`cat`, `type`, `head`, `tail`, `grep`, `rg`, `ls`, `Get-Content`,
     `Select-String` and the rest) whose place is Claude's folder (`~/.claude`, and the folder
     `CLAUDE_CONFIG_DIR` names), anything inside it, `~/.claude.json`, or a folder above them; a pattern
     is judged by the folder it starts from, a link by where it leads, names without regard to case, a dot or
     space at the end of a name as Windows drops it. A name with a colon is cut at the first colon and the
     part before it is checked, with what follows dropped: a stream of a file (`name:stream`,
     `name::$DATA`) is held to the file, so `.credentials.json:x` is stopped and `grep "error:" app.log` or
     `grep 10:30 log.txt` are not. A name that may be another spelling of the same place that cannot be told
     apart here (a short 8.3 name, `CLAUDE~1`; on Windows a drive inside a path, `/C:/Users`) is not read
     at all. On Windows a path is also read as Git Bash, Claude's Bash there, reads it: `/c/...`,
     `/cygdrive/c/...` and `/mnt/c/...` are `C:\...`, and both readings are checked. Every other path
     that begins with a single `/` is not followed on Windows: it is read by Git Bash from its own root
     (`/proc`, `/etc`, `/usr`, `/tmp`, `/dev`, `/` itself), where `/proc/cygdrive/c/` is the C: drive
     again. A word that begins with `~` and a name (`~someone`, `~+`, `~-`) is not read. The pattern of
     a search is text to look for, not a place, and is held neither as a place nor as a path on another
     computer: for `grep` and `rg` the value of `-e` or `--regexp`, or else the first word that is not a
     flag; for `Select-String` the value of `-Pattern`. Only where it is plainly the pattern: when a flag
     gave the pattern or may have (`-e` or `-f` in a group of short flags, `--regexp`, `--file`, `rg
     --files`, or a long flag shortened to the start of one of them), and after a flag that may take a value
     of its own, the word is checked as a place like every other. In bash the
     text after each letter of a group of short flags is checked as a place too (`grep -f../../.claude.json`),
     and `grep` and `rg` refuse a file stuck to `-f` outright; a long flag's value is checked with `=` and,
     without it, as the next word. The check is handed the system it judges for (the platform, its path
     module and its `realpath`), so the Windows cases are tested in the Linux container with `path.win32`.
     Commands that copy, page or search in other ways (`cp`, `copy`, `less`, `more`, `findstr`) were never
     looking commands and stay stopped. Claude's own deny list names the same places for reading
     (`Read(~/.claude/**)`, `Read(~/.claude.json)`, `Read(**/.credentials.json)`, and the named folder);
   - the run is the person's own Windows user; `ownComputer: null` (the wall) is unchanged.

3. **Money: a ceiling on estimated use, for both ways.** (The numbers in this decision, one dollar a run and three a
   day as fixed ceilings, are replaced by the owner's own caps: [ADR-0049](0049-the-owners-own-caps-on-money.md).) A run on the person's own computer is told, with
   `--max-budget-usd`, the smallest of: one US dollar (or the town's lower ceiling on a run), what is left
   today in each of its purses (agent, district, town), and what is left of the day of this computer. The
   day of this computer is the lower of three dollars and the town's own `settings.budget_per_day`, so a
   lower daily limit the owner set is the one that holds (`engine/src/own-computer.js`, `ownDayUsd`;
   `engine/src/guard.js`, step 6b). Amounts are cut to whole cents. A job with less than one cent left does
   not start: it waits for money, as any job held for its budget. The old rule (a run that may cost a dollar
   does not start with less than a dollar left) is replaced; ADR-0043 named the gap ("Left for later").
   - **Runs overlap, so what a run may spend is held.** Up to `max_running` jobs work at once (three by
     default, `engine/src/worker.js`), the town is let go while a body works, and a start of the owner's own
     may run beside the town's. So the worker writes a run's whole ceiling to the day's spending when the run
     starts, and writes the difference once its cost is known: the run is charged what it cost, and a second
     run is never told the same remainder. A run that never comes back keeps its whole ceiling charged, the
     rule ADR-0040 decision 7 already had. This is the way ADR-0043 named as (b). While a run works, the
     money read shows its ceiling as spent. A job held for money only because a working run holds the rest
     is looked at again at the next look and starts once that run gives back what it did not use. When the
     record of a run cannot be written, what was held beyond its known cost is given back in a step of its
     own (if the town stays held by another program, the hold stays: the error is on the side of less).
   - **A run stopped at a ceiling it was told because money was short is not lost.** A ceiling stop is final
     (ADR-0031) only when the run was told the most a fresh day could ever give it: the smallest of the run's
     ceiling, each of its purses' whole daily budget and the day of this computer. A run told less (what was
     left today) that stops at it ran out of today's money: its job is not closed but waits for money, and
     the try is given back (`jobs.js`, `fail`, as `release` does; the run keeps no attempt number), since
     running short of today's money is not a try that went wrong. It cannot come back round and round: the
     worker does not start a job whose last run was stopped short on the same town day, however money comes
     back during that day; on a fresh day the guard decides as for any job, so it starts at most once a day
     and only when it is given money. The day of a short stop is the day its run started on, the day its
     money was held from and charged to, so a run that crosses midnight leaves its job free the next day.
     While it is held for the rest of that day the timeline says once that the job waits for the next day
     and that a budget raised today does not start it before then. A job stopped short three times ends
     (dead), with the reason "stopped short of money three times; raise the day's budget or the run
     ceiling and send it again": it was given only what was left each time, and waiting more would only
     stop it short again. A purse whose whole day is below a dollar gives it, on a fresh day, the whole of
     what any day can, so a stop there is final.
   - **A ceiling, not an exact bill.** A run may pass its ceiling by what the step it is in costs: Claude
     stops at the ceiling between steps, not inside one. Under a plan the dollar figures are Claude's own
     estimates of use, not charges; the rule keeps a busy day from using up the plan's week. Real money is
     spent under a plan only when the person turned on extra usage past his plan's limits.

4. **The door's plan way.** Started with `--own-computer --plan --work <folder> --claude <command>`, the
   door takes no gatekeeper line (one is answered `HALLWARD_GATEKEEPER=refused`), builds the body with
   `{ plan: true }` (`engine/src/real-run.js`), and says the way right after its port, with nothing secret:
   `HALLWARD_REAL_RUNS=plan` (the key way says `HALLWARD_REAL_RUNS=key`). A sentence that asks for a real
   run starts one at once in the plan way; a person who is signed out sees the run fail as Claude says. The
   key way is unchanged.

5. **The app's core.** `plan::switch()` (`app/shell/src/plan.rs`) names the `claude` of the path
   (since 2026-12-20; `gate::switch()` stays nothing). The app's own plan allows stand-ins: where the three
   sentences below would keep the team down, it starts with stand-ins instead, and no sentence asks for a
   real run. Signing in later takes effect when HallWard is opened again. When the plan way is on, the core first asks the Claude program for its status; only
   when it is found and signed in to a Claude plan does it start the door, with `--plan`, no gatekeeper and
   none of the taken-off names. That status is given twenty seconds (`plan::START_LIMIT`; the start runs
   on the team's own thread, not the window's). Otherwise the team stays down with one of three plain
   sentences: when no Claude program is found at all, "Claude is not installed on this computer. Install
   Claude, sign in to your Claude plan, then open HallWard again."; one that is there but did not answer in
   time, "Claude on this computer did not answer. Open HallWard again in a moment."; one that answered that
   it is not signed in to a plan is told to sign in to Claude, then open HallWard again. (A program named
   by an absolute path that is no file is not found either.) It does not read the safe, and the team is up only
   once the door said `HALLWARD_REAL_RUNS=plan`. One more thing the page may ask, on the closed list in
   `build.rs` and `main.rs` and granted in `tauri.conf.json`:
   - `plan_status`: runs the Claude program with `auth status --text`, for at most five seconds
     (`plan::STATUS_LIMIT`; a program that takes longer is ended and has not answered; it is not in the
     group that ends with the app, so a program it started itself may outlive that wait), and answers a
     plain array `[answer, signed_in, ends]` (`plan::Answer`), the same three meanings as the start:
     - `answer`: `0` when no Claude program is found at all (not installed; also nothing configured, and a
       path that is no file), `1` when one is found and did not answer in time or could not be started,
       `2` when it answered;
     - `signed_in`: `true` when it answered and shows a sign-in to a Claude plan, otherwise `false`;
     - `ends`: the date the sign-in ends as Claude wrote it, or `null`; always `null` unless it answered.
     A fourth answer, `3`, means real work is switched off in this build, so no Claude program was looked for
     (`plan::OFF`; `plan::status_when`): it is not "not installed", and the page says "not checked yet". It is
     answered only when nothing is configured and no way is switched on; with a way on and no program found it is `0`.
     For example `[0, false, null]` (install Claude), `[1, false, null]` (try again in a moment),
     `[2, false, null]` (sign in inside Claude), `[2, true, "2027-01-08"]` (green). The status
     reads only a line that says nobody is signed in, the login-method or subscription line when it names a
     Claude plan (Pro, Max, Team or Enterprise) as a word of its own outside anything shaped like an e-mail
     (`Account: max.cohen@example.com` is not a plan), and the date on the "Sign-in ends" line,
     kept only when written with the characters of a date. Every other line is dropped where it is read: no
     token, e-mail or account number leaves the core. A sign-in that names no plan (a key of the Console, say)
     is not counted as signed in to a plan.
   HallWard offers **no sign-in of its own** (the owner's ruling of 2026-12-13): the page tells the person
   in one line to sign in once, inside Claude itself, and shows `plan_status` turn green once he has. The
   operation that opened Claude's sign-in window from the app (`open_plan_sign_in`, built in this piece) is
   removed, with its tests and its place on the closed list and in the grant.
   The status is never run with `-p` or a prompt, and never hands the program a key of any name. The program
   is found as the door finds it (`resolveClaude` in `engine/src/real-run.js`): `claude.exe` in a folder of
   the path, or an absolute path, so both describe one program. Only a sign-in to a Claude plan counts as
   signed in. The status answers `[3, false, null]` (real work is off; nothing was looked for) only while neither way's switch names anything: the plan way's and the key way's. If the key way's switch is on and the plan way's is not, the look is made as usual, so the first start's stage 5 never says "off" while a way is on. In a debug
   build only, the environment value `HALLWARD_PLAN_PROGRAM` may name another, for a walk with a stand-in.

## What is not settled

- **The consumer terms' automation clause.** No Anthropic page names `claude -p` on a plan as explicitly
  permitted; the Claude Code pages imply it (a sign-in token "for CI pipelines, scripts"). The shape chosen
  is the one the pages allow most plainly: the person's own unmodified program, signed in by him in
  Claude's own flow, never touched by HallWard.
- **"Ordinary, individual usage".** Volume should stay ordinary. The day's ceiling on estimated use (three
  dollars, or lower) keeps it so; what counts as ordinary is not defined by any page.
- **The public copy.** Whether "offer ... rate limits for their products" covers an app that only starts
  the person's own program is not settled by any page; the pages say to ask Anthropic's sales team. This is
  settled at the store-copy stretch, with the key way as an equal option.
- **The real output of `claude auth status --text`** was not seen while building (no real Claude was run).
  The reading follows the words above and is tested on made-up text; it is checked against the real program
  before the owner's switch.
- **The run is the person's own user.** It can reach whatever he can; the look stops reads of Claude's
  folder and `~/.claude.json`, and that is a rule, not a wall (ADR-0040): a program built to go round the
  look is not stopped by it.
- **The shape of the status answer.** It is a list `[answer, signed_in, ends]`, not an object with
  names, because the core has no serialisation crate and none is added for this.

## Settled since

- **The pattern of grep and rg** (POSIXLY_CORRECT left low by the fourth reading; two more ways found by the
  readings of the change). The look skips the pattern of a search when it checks places, and each of these
  made it skip a file instead: with `POSIXLY_CORRECT` set, GNU grep stops reading flags at its first file, so
  in `grep foo notes.md -e x` the `x` is a file; a flag that takes a value swallows what follows it, so in
  `grep --label -e ../../.claude.json -e .` and `grep --label -- ../../.claude.json -e .` the path is a file;
  and a lone `-` is a word to grep, so in `grep - -i ../../.claude.json` the path is a file. The second and
  third needed no setting and passed on main too. What holds now:
  - The engine takes off every run, in any case of the name (`SHELL_SHAPE_NAMES`; not key names, which stay
    keys and providers only): `POSIXLY_CORRECT`; `CLAUDE_ENV_FILE`, `BASH_ENV` and `ENV`, files a shell reads
    before each command; `GREP_OPTIONS` and `RIPGREP_CONFIG_PATH`, flags grep and rg take from their surroundings.
  - The look stops any shell line that names `POSIXLY_CORRECT`, in any case and form.
  - The words of `grep` and `rg` are read in one walk from the left. A flag's value is only that value, even
    when it is `-e`, `--` or `-`: a short flag that takes a value as the last letter of its group (read from
    the left, so `-drecurse` is `-d recurse`), or a long flag written without `=` whose whole name is on the
    look's own list, for `grep` or for `rg`, of flags that take one (checked against grep 3.8's `--help` and
    ripgrep's documentation: `--include`, `--exclude-dir`, `--max-count`, `--label`, rg's `--glob`, `--max-depth`
    and more). Such a flag leaves the pattern where it is, so ordinary searches pass as on main. A `--` ends the flags only when no value is pending; a lone `-` is a
    word. The value of `-e` or `--regexp` is a pattern only while nothing but flags and their values stands
    before it, which holds whether or not grep reads flags after its files. With no flag that gave the
    pattern, only the first word that is not a flag is skipped. A long flag written without `=` that is on
    neither that list nor the list of flags known to take none (a shortening such as `--ignore`, an old name
    such as `--fixed-regexp`, an `rg` flag missing from both such as `--sort-files`) may take the next word or
    not, so with one on the line no word is skipped and every word is checked, whichever way the flag behaves;
    a pattern with `//` in it then stops too, as "a path on another computer"; a `--regexp`, `--file` or
    `--files` counts as giving the pattern even where it may be another flag's value.
  Not settled: Claude's Bash tool may bring in settings from the person's own shell start-up files, which the
  engine does not see; the walk is what holds there. The two lists of long flags may be incomplete: a flag
  on neither only means that no word on its line is taken for the pattern, so a search on it stops more often.
  A flag that takes no value put on the value list would be a leak, so a name not checked stays off it.
- **A sign-in button in the app** (whether one that opens Claude's own sign-in flow counts as offering
  claude.ai login in the product): there is none, by the owner's ruling of 2026-12-13. The person signs
  in inside Claude itself; the page only shows whether he has.

## Consequences

- The key window and the gatekeeper's key path are set aside, not removed. ADR-0040, ADR-0042 and ADR-0043
  each point here where they say the key is the way.
- A run's ceiling is now often below a dollar, and a day ends at its real limit instead of one dollar
  before it.
- The money read (`door/src/reads.js`) counts a working run's ceiling as spent until the run is recorded.
- **The page changed with the switch (2026-12-20).** It says both what is real (a job runs on your own Claude
  plan when signed in) and what is not (otherwise the agents are stand-ins). A test in `plan.rs` holds both,
  and fails if the key way is switched on.
