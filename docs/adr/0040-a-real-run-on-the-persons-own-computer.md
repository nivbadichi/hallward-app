# ADR-0040: A real run on the person's own computer: asked for by name, guarded by rules, held to a dollar a run and three a day

**Status:** Accepted, built in the engine, the gatekeeper and the door (piece 7 of the own-computer plan). Not started with a real Claude: no program of Claude's was started and no money was spent in building or proving it
**Date:** 2026-12-08
**Since 2026-12-09:** a real job runs on the person's own Claude plan ([ADR-0045](0045-a-real-job-runs-on-the-persons-own-claude-plan.md)); the key way below is the second way, and the day's money rule is ADR-0045 decision 3.
**Deciders:** the owner's rulings (the agents on his own computer are not walled off; the key is his own; the limit on a run is one US dollar and on a day three; "I DONT WANT ANY FURTHER AUTHENTICATION WHEN IM INSIDE THE APP"); the design is the lead's

## Context

- [ADR-0027](0027-a-run-is-another-user-walled-off-from-the-towns-own.md) lets a run happen only as another user of the
  computer, walled off from the town and from the person's own files. On the person's own computer
  that wall cannot be made: there is no second user, and the person's own files are what the
  agents are for. [ADR-0039](0039-the-app-on-the-persons-own-computer.md) decision 6 therefore ruled
  that a real run there starts without the wall, only when asked for by name, guarded by rules that the
  record calls rules. This record is how that was built.
- [ADR-0032](0032-the-key-stays-outside-the-run.md) keeps the key outside the run, in a small separate
  program (the gatekeeper) that adds it to a request. It read the key from a file. ADR-0039 decision 5
  replaces the file: the key is handed on standard input and is never written.
- [ADR-0031](0031-a-ceiling-on-every-run-and-a-word-before-a-purse-is-empty.md) puts ceilings on a run and a day. They are the town's
  own settings; on this computer they are also fixed from above.

## Decision

1. **The mode is a library option, asked for only by the app.** `createClaudeBody({ ownComputer: { secret } })`
   is the one way in. There is no flag on the engine's command (`--own-computer` there is misuse, code 2),
   so `hallward start --body claude` and `hallward wake --body claude` refuse without the wall exactly as
   before, and the server never names the mode. In the mode: the run is started as the person's own user,
   no wall is looked for, the engine's surroundings are still stripped (no key or sign-in under any
   name the run could use; no `HALLWARD_` setting), and the run is handed no key at all.
2. **Each run in the mode is recorded as not walled off.** The timeline gets a line of kind
   `run_not_walled`, and the run's result says `walled_off: false`. (The brief spoke of "the change log";
   the change log holds changes to the town's rules and agents, not runs, so the record of runs, the
   timeline, is where it is written.)
3. **The gatekeeper takes the key on standard input, with a secret made for this launch.** Started with
   `--own-computer`, it reads exactly two lines and nothing else:

   ```
   key <the key>
   secret <the launch secret>
   ```

   Each line ends with a newline. The key has no blanks and is at most 512 characters. The secret is
   32 to 256 characters of letters, digits, `_` and `-`, and is never the key. The gatekeeper listens
   on `127.0.0.1` only, on a free port, and says which on its first line of output
   (`HALLWARD_GATEKEEPER_PORT=<number>`). It refuses to start if a key file, an address or a port is
   set in its surroundings: no key file exists. It ends when its input ends. For each request, in this
   order: one that carries an `Origin` is refused (403: a web page can be made to ask for anything); one
   addressed to any name but `127.0.0.1` or `localhost` is refused (403); one without the secret, in
   the place a key would go (`x-api-key`), is refused (401). A request that passes has the secret taken
   off and the real key put on, and goes to Anthropic, as in ADR-0032.
4. **The run brings the secret where a key would go.** It is told the gatekeeper's address as its base
   address and the secret as its key; it never holds the key. A program that reads what the run holds
   finds a secret that works only against a gatekeeper on this computer, for as long as the app that
   made it lives.
5. **A guard sits before every act of an agent, and an act passes only when it is proven to be looking.**
   Claude is started with a hook that is looked at before each tool is used (`--settings`, inline). The
   hook never says "allow": for an act proven harmless it exits 0 and says nothing, so Claude's own
   permission rules decide; for every other act it exits 2 with the reason on its error output, and it
   exits 2 too on every fault (a line it cannot read, a part it cannot load, a stop it cannot write down).
   The look is an allow-list with one stance, not a list of bad things:
   - A real reader goes through a command line from left to right, one character at a time, and tracks
     the quotes of bash and of PowerShell. A line it cannot follow with certainty is stopped as
     **unsorted**: an unbalanced or doubled quote, a backtick, `$`, any `(` or `)`, `{`, `@` or `[` in
     PowerShell, **an unquoted `*`, `?` or `[` in bash** (the shell would put file names in their place, and a
     file the agent wrote can be a flag), a redirect in any form, a single `&`, a command word that is a path or
     has an ending, and anything that is not plain ASCII outside quotes. **In PowerShell** a word that still holds
     a quote after its own quotes are taken off (`'"x"'`, `"it's"`), two quoted pieces side by side (`"a""b"`), and
     an unquoted `*` or `?` stop too (round 5; bash already stopped on the glob signs). **A path on another
     computer** is stopped in any spelling: any two of `/` and `\` in a row anywhere in a word (`\\`, `//`, `/\`,
     `\/`), the `\??\` prefix, and `::`. A web address is let through only where one belongs, as an argument of
     `curl` or of `Invoke-WebRequest`/`Invoke-RestMethod`: the whole word is checked first against a web address
     with no comma and no backslash in it, and only a word that is not one is then, in PowerShell, split at `,` and
     `:` and each piece held to the same rule (the earlier text said the split came first; the effect is the same,
     and today every curl and iwr stops anyway). The Read, Write,
     Edit, Grep and Glob tools' paths (`file_path`, `path`, `notebook_path` and Glob's `pattern`) are held to the
     same rule.
   - Each simple command of a line is sorted: delete, send, publish, spend, or unsorted. Only a short list
     of commands that only look (`ls`, `cat`, `grep`, `rg`, `head`, `echo` and a few more) can pass in bash, and
     only with none of the flags that write a file or start a program (`--output`, `--pre` and the like; for `rg`
     any group of short flags that holds `z`, since `-z` starts a decompressor; for `diff` any group that holds `l`
     and `--paginate` in any shortened form, since both pipe through `pr`). **In PowerShell only its own cmdlets and
     their aliases pass** (`Get-ChildItem`/`ls`/`dir`/`gci`, `Get-Content`/`cat`/`type`/`gc`, `Select-String`/`sls`,
     `Get-Location`/`pwd`/`gl`, `Write-Output`/`echo`, `mkdir`/`md`); a program merely installed beside it (`rg`,
     `grep`, `head`, `tail`, `wc`, `stat`, `touch`, `whoami`, `basename`, `dirname`, `true`, `false`, `diff`) stops
     there, because PowerShell hands such a program its words in its own way, which the look does not read. In
     round 5 every command left on the bash list was looked over once more for a flag that starts a program: `ls`,
     `cat`, `head`, `tail`, `wc`, `echo`, `pwd`, `whoami`, `true`, `false`, `basename`, `dirname`, `stat`, `grep`
     (GNU) and `type`/`dir` have none that I know of (`tail -f` waits, it starts nothing); this is from memory of
     their manuals, not run. **No `git` command passes in this version, not even one that only looks:** git reads
     settings out of the folder it is in (a `config`, a hook, an external diff program), and a folder the agent
     wrote in can be made to look like a git folder. A git command is stopped as unsorted (a few that delete are
     told as a delete). `sort`, `date`, `tree`, `file`, an outside app's tool whose name starts like a read (an
     app's tools are named by what they do and are never passed) and any program that runs another do not pass either.
   - **A stop is told by its kind, and no yes opens any of them.** The kinds send, publish, delete and spend only
     say what the owner is told it was. The few shapes named as a send are `curl` with only plain flags (`-s -S -L
     -f -i -I`, `-X` with GET, POST, PUT or PATCH, and a value for each of `-H -d --data --data-raw --data-binary
     --json -A -m`) and at least one `http(s)` address, and PowerShell's `Invoke-WebRequest` and
     `Invoke-RestMethod` with only `-Uri`, `-Method`, `-Body`, `-ContentType`, `-UseBasicParsing` and an address.
     `wget`, `scp`, `sftp`, `rsync`, `ssh`, `nc`, `mail`, `gh`, `vercel`, `npm publish`, `docker push`, every `git`
     command and the rest are unsorted.
   - A line passes only if **every** simple command in it passes. Its stops are all kept; it is named by its
     worst (unsorted, delete, spend, publish, send).
   - **Only plain documents are written** (round 5; the lead's decision). A write by a tool of Claude's own
     (`Write`, `Edit`) or by `touch` passes only inside the run's own folder and only to a name that ends in `.md`,
     `.txt`, `.json`, `.csv`, `.tsv`, `.yaml`, `.yml` or `.log` (whatever the case; the dots and blanks Windows
     ignores are taken off the end first). No ending, any other ending (`.html`, `.url`, `.scf`, `.py`, `.sh`,
     `.library-ms` ...), `desktop.ini` and the Windows device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1`-`COM9`,
     `LPT1`-`LPT9`, with or without an ending, in any part of the path) are refused, because Windows or a program
     acts on such a file when the owner opens the folder or the file (an icon fetched from another computer, a page
     run in his browser). The older nets stay under it: `.git`, `.claude`, `.mcp.json`, `CLAUDE.md`,
     `CLAUDE.local.md` and `.gitattributes` at any depth, a name with `:` (a stream) or `~` (a short name), a name
     that begins with `-` (a command reads it as a flag when a `*` hands it over), a file named `HEAD` or `config` at
     the top of the folder, and the endings of files that can be run. `mkdir` makes a folder with no ending needed,
     but never one with a device name or a name that holds settings; `mkdir` and `touch` take only plain letter
     flags. **Where the folder exists, the real path of the target (or of the nearest folder on the way that
     exists) is compared with the real path of the run's folder, and a write whose real place leaves it is
     refused** (a link or junction already in the folder; the agent cannot make one with what passes).
   - **Settings files, device names and links** (round 6; the lead's decision). Round 5 let any plain-ended file
     through, and some are settings other programs act on when the owner opens the folder in an editor. So a write is
     also refused when any part of its path begins with a dot (`.vscode/tasks.json`, `.env`, any case, at any depth; the
     same for `mkdir` and `touch`), and when the file's name, whatever the case and without trailing blanks and dots, is
     one of a short list (`SETTINGS_NAMES` in `act-guard.js`: `package.json`, `package-lock.json`, `tsconfig.json`,
     `jsconfig.json`, `deno.json`, `deno.jsonc`, `composer.json`, `tasks.json`, `launch.json`, `settings.json`,
     `devcontainer.json`, `docker-compose.yml`/`.yaml`, `compose.yml`/`.yaml`, `pnpm-workspace.yaml`, `mkdocs.yml`). A
     name that only contains one (`notes.package.json.md`, `my.settings.json`) passes. The list is short on purpose:
     it does not name every file some program reads, and **a plain document with another name that a program reads is
     not stopped**. The device-name check now takes the blanks and dots off the end of the stem first (`con .md`,
     `com1 .txt`) and also covers `COM0`, `LPT0` and the superscript digits 1, 2 and 3; the earlier statement that
     `lpt0.md` passes is turned round. Before a write, the target and every part of its path that already exists
     inside the run's folder is looked at without following links (`lstat`): a symbolic link, a junction (Node reports
     it as a link) or a link that leads nowhere is refused outright, and so is an existing file with more than one hard
     link (`nlink > 1`, a write through it changes a file elsewhere). **Not covered:** other reparse points that Node
     does not report as links, a hard link made after the look and before the write, and the Windows reading of names
     with trailing dots when the file is only reached by that name on a Linux test machine; none of it was run on Windows.
   - Reading by Claude's own read tools stays allowed anywhere, except on another computer.

   Because a look written for this can fail, there are layers that do not depend on it. A **second layer**:
   the settings handed to Claude carry a deny list of Claude's own (`permissions.deny`: the delete and spend
   commands, `node`, `python`, `powershell`, `pwsh`, `bash`, `sh`, `cmd`, `find` and `git`, the send and
   publish commands and `WebFetch`/`WebSearch`, and writes to the names above; nothing takes a rule out of it).
   **Git is also closed in the run's surroundings**: whatever git settings the engine holds are not handed on, and
   the run is told `safe.bareRepository=explicit` and `core.fsmonitor=false` (`GIT_CONFIG_COUNT` and its keys) and a
   `GIT_CEILING_DIRECTORIES` set to the folder above the work folder; this is belt and braces, since the look stops
   every git command anyway. **The run is not given what the person or the project has**: it is started with
   `--setting-sources=` (no user, project or local settings), `--strict-mcp-config` (no server but the ones
   named) and `--disable-slash-commands`, so no hook, plugin, server or command of theirs is loaded in it. And
   **a look at the look**: before each real run the exact hook command is run once, with a known delete, and
   the run is not started unless it answers with a stop; the job then fails, charged nothing, saying so.
   **Claude itself is started from one absolute path outside every folder a run works in** (a name is looked for
   only in absolute folders of the path that are not inside a work folder), so that a file an agent wrote can never
   be what "claude" means. **On Windows only an `.exe` is taken**: a `.cmd` would be started through the command
   shell, which splits the arguments (the look's settings among them) by its own rules, and a name with no ending is
   not a program there. When it is not found, the job fails, charged nothing, and nothing is started. The body
   (`createClaudeBody`) refuses such a command itself, in this mode on Windows, and does not rely on its caller.
6. **A stop becomes a question that only tells the owner, and in this version no yes opens any act an agent
   wrote.** A stop is written down by the hook; after the run the engine reads it and tells the owner what was
   wanted and that it was not done, for every kind: a delete, a spend, a send, a publish, and an act that could not
   be sorted. No job is made out of a stop, none is parked, and the question has no yes to give: "the engine does
   not do this for anyone, so nothing waits on your answer; if you want it done, do it yourself". The hook has no
   second file and no mark of a use; the settings handed to Claude carry the same deny list whatever the job; and
   the worker no longer hands a body any act to open. A job that has the owner's yes (a `send_or_post` job, say)
   therefore opens nothing: every send it tries stops. (Rounds 3 to 4 had built a way to open one exact act, once,
   on the owner's yes. A third reader found new ways round the rule that reads an agent's raw command line, so the
   lead decided that in this first version nothing an agent wrote is ever opened, and that sending comes later as a
   send the engine itself builds, in its own piece. The dead paths were removed, not left behind a switch.)
   **What the owner reads** is the act as the look cut it (at most 160 characters, no control characters). How the
   app's screen shows that text was not looked at; the earlier finding that the one-click Yes card shows no act, and
   the one about `curl` reading `@file`, following `-L` and `iwr` without `-UseBasicParsing`, fall away because
   there is nothing to open.
7. **Ceilings, fixed from above in this mode.** A run is told one US dollar at most, whatever the
   town's own setting is above that. A day, for the whole town, holds three: a job that would start
   when the day has spent more than two is held, with the reason named, until the next day. Both are
   checked by the engine, and the one dollar is also Claude's own limit on the run
   (`--max-budget-usd`). **In this mode what a run is charged against the day is never less than it could have
   cost:** a run whose price is not told, that was stopped, that ran out of time or that crashed is charged the
   whole one dollar; a run that reports a price is charged the larger of that and what its programs reported; a
   try that never started a program is charged nothing. **In this mode a run has no second try of its own**: an
   answer that blames a connector is the answer, so one run is one program and at most one dollar. A job that
   the town tries again after a crash is a new attempt, charged again, and the day is looked at before each. So
   the day ends at three dollars and not past it, as far as Claude's own limit on a run holds (a run may pass
   its limit by what the step it was in costs; that is not measured here). The run's own record keeps what is
   true: an unknown price stays unknown there.
8. **The door asks for a real run by name, and only in this mode.** The door's `--own-computer --work <folder>
   [--claude <command>]` (with `--token-from-stdin`) makes the door able to. The core hands it the
   gatekeeper on one more input line:

   ```
   gatekeeper http://127.0.0.1:<port> <launch secret>
   ```

   The door answers `HALLWARD_GATEKEEPER=taken` or `HALLWARD_GATEKEEPER=refused`. The owner's sentence
   may then carry `"real": true`. Before the sentence is taken, the door refuses, by name, a real run
   asked for outside the mode (`real-run-outside-own-computer`, 409) and one with no gatekeeper that
   answers with a key held (`real-run-needs-a-gatekeeper`, 409; the door asks the gatekeeper itself, with
   the secret, and a gatekeeper that answers otherwise does not count). A refused sentence leaves
   nothing in the town. **A real run is asked for per job, not per life of the door.** The jobs a sentence
   with `"real": true` makes are real, and so is any job made out of one of them; every other job, a sentence
   with `"real": false` included, is done by the stand-in, however many real ones came before. The kind of
   body is carried on the job (the worker asks the body, for each job, whether the rules of this mode hold),
   and a real job is done only while the gatekeeper is there with a key, asked each time. The set of real jobs
   is kept in the door's memory: a door opened again does every job with the stand-in until a sentence asks
   again.
9. **No part of the door starts Claude.** The door's own files do not name the program that starts
   Claude; the one engine file that does (`engine/src/real-run.js`) is loaded only when the mode is on.

## What is given up: there is no wall

An agent in this mode is the person's own user on the person's own computer. The guard of decision 5
is **a protection of rules, not a wall.**

- It sees what an act looks like, not what it does. A program written, or an agent misled, to go
  round the rules (a script that a plain program is told to run, a command put together so that the
  look cannot read it) is not stopped by looking. The look refuses what it cannot read, which makes
  going round harder, and it is not a promise of safety.
- It stops an agent that errs or is led astray while it works in the ordinary way. It does not stop
  a program built to go around it.
- Against such a program only two things bound the harm: the ceilings of decision 7, which count the
  money the engine sees, and the limit the person sets on the key at the provider, which bounds all of it.
- Reading is allowed, also outside the run's folder (except on another computer). A run that reads a file of the
  person's can say what it read in its answer.
- The gatekeeper keeps the key from other accounts and from web pages. It does not keep it from a program
  run as the person's own user that is built to ask the gatekeeper for itself: such a program holds
  the launch secret, which the run is handed.

Every text a person is shown about this mode says so in these words.

## Options considered

- **The wall with another Windows user.** Refused by the owner's ruling: agents work with the
  person's own files, and a second account would need his password.
- **Ask the owner before every act.** Refused: it is "further authentication inside the app", which he
  ruled out. The guard asks only for what could not be undone.
- **Only the permission rules of Claude.** Kept as the second layer, not the only one: they are made
  for a person who sits and watches, and a run in the background has none.
- **Put the mode on the engine's command.** Refused: the server and the command line then could name it.
  A library option can be named only by a program that holds the secret.
- **Count the day's money in the gatekeeper.** Refused: the gatekeeper does not see what a run costs,
  and it may hold only the three things it holds now (ADR-0032).

## Consequences

- Easier: the engine can make a real run on the person's own computer, with no file that holds the key.
- The engine's tests and the door's tests are written against stand-ins, as before; no test starts Claude.
  The one engine test file that starts a program (`test/programs.js`, for the stand-in Claude and the
  stand-in hook) is named in the structural tests that forbid the others.
- Harder: the first real run is not proven by this record. The stand-in runs the hook's command for each act that
  it is told to try; whether Claude does the same is not shown here. The list of what is not proven is
  below.

## Not decided here

How the app's core makes and holds the launch secret and starts the gatekeeper (piece 6, the key in
the Windows safe); what the first real job is; the tutorial.

## Not proven: to be checked against a real Claude before the first real run (piece 8)

None of these was tried with a real Claude, a real key or Windows; the stand-in only shows that the engine does
what it says if Claude does as its manual says.

- That Claude honours a hook given with `--settings` and treats exit code 2 as "do not do this", for every tool.
- That `--setting-sources=` with nothing after it means "no sources" (the form was only checked to be accepted by the
  parser in `--help`), and what it does to the lookup of an agent file in `.claude/agents` (if the agent is no
  longer found, it is passed with `--agents` instead).
- That `--strict-mcp-config` and `--disable-slash-commands` leave no server or command of the person's loaded.
- The syntax of the deny rules (`Bash(rm *)`, `Write(**/.git/**)`), and whether their names are matched without regard
  to case on Windows.
- Windows quoting of the hook's command and of the `--settings` JSON when the program's path has a blank in it (a
  `.cmd` is no longer taken, so the shell that splits arguments is not used for Claude).
- That the look's reader agrees with the real shell on every quoting rule: it refuses what it is not sure of, which
  is the safe way to be wrong, and it is still a look, not a wall.
- What a hook that takes longer than its time-out (30 seconds in the settings) does. Claude is documented to go
  on with the act when a hook ends in anything but 2, so a time-out may let an act through; the deny list is the
  layer that does not depend on the hook, and it is weaker. The test that every fault inside the look ends in 2 does
  not cover a time-out of the look itself.
- Which shell Claude runs the hook command in on Windows, and what form the hook's `cwd` has (`C:\...` or `/c/...`);
  the check before each run uses the system shell, which may not be the one Claude uses.
- That `--max-budget-usd` holds a run to one dollar closely (a run may pass it by what its last step costs), and
  what it counts when a session is resumed (moot in this mode: no run is resumed by the engine).
- How the app's screen shows the text of a question: the question holds what was tried (cut at 160 characters), and
  how the page shows it was not looked at here (no screen work in this piece).
- That `GIT_CONFIG_COUNT` and its keys, and `GIT_CEILING_DIRECTORIES` (a list separated by `;` on Windows), are read
  by the git the person has the way they are written here. They are only belt and braces: the look stops every git
  command, and the deny list names `git`.
- That a glob sign is the only way a bash line makes words out of file names, and that the other unusual ways of a
  shell to make or change a word (a `~` at the start of a word, a brace, a `!` history sign) are all refused or
  harmless here: `{`, `}`, `$` and a backtick are refused; `~` and `!` are not looked at by the reader, only by
  the path rule of writes.

- Fourth reading, from memory and not run: that Windows PowerShell 5.1 hands a native program a quoted word the way
  the reading says (the reason PowerShell lets no native program pass), that MSYS tools expand `*` themselves,
  that `rg -z` and `diff -l`/`--paginate` start the programs named, that Explorer fetches an icon from a
  `desktop.ini` or a `.url`, that Git Bash quotes arguments correctly when it starts a native `.exe`, and how Windows
  treats the device names. The PowerShell tool is not given to any agent today (`compiler.js` gives `Bash` only), so
  the PowerShell rules are for the day it is.

## Left on purpose (third reading, finding G)

Both fail safe and both are moot while nothing is opened; they are listed so that they are looked at again if
opening ever comes back: a yes to a `WebFetch` would rarely match the same act again, because its text carries the
model's own free-text prompt; and the mark that an opened act was used was keyed by the job's number only, so a new
town over the same work folder would have blocked the later yeses of reused job numbers.

## Proof

Built on 2026-12-08, in the sealed container ([ADR-0005](0005-tests-run-in-a-sealed-container.md)):

- The engine's 591 tests and the door's 73 tests that existed pass unchanged in meaning. After the first piece
  the counts were 633 and 84; after the second reader's findings 652 and 85; after the third reading's
  findings (N1 to N10) 662 and 85; after round 4 (no yes opens an act an agent wrote) they are 663 and 85, and the
  gateway's 37. The tests that had to change their words are named in the changelog. Each new test was run once
  against the code before the change (c0c69af): 8 engine tests failed there (the four of the guard: glob signs and a
  name beginning with `-`, git, network paths, and "no yes opens"; and the four of the body and worker: an approved
  job opens nothing, a stopped send is only told, an `.exe`-only start of Claude, and the git surroundings).
  After round 5 (only plain documents are written, PowerShell tightened, `rg -z` and `diff -l`, the body's `.exe`
  rule) the engine has 668 tests (the five new ones failed against the code before the change, then passed), the
  door 85 and the gateway 37.
  After round 6 (settings files, device names, links) the engine has 671 tests: three new ones, and the old
  `lpt0.md` pass case turned round; each new rule was broken once on purpose and its test failed.
  The tests of the opening path (the owner's yes opening one exact act, N1, N2, N4 and the hook's opened-file
  tests) were **removed**, not kept behind a switch, because there is nothing left for them to prove.
- Without the mode the engine refuses exactly as before.
- A stand-in agent that tries to delete, send, publish and spend is stopped and a question appears
  for each; an act that cannot be sorted is stopped; plain work goes on.
- With the key `fake-key-for-tests-0001` and a stand-in for Anthropic: a request passes carrying the
  key; the run never held the key (its surroundings and its arguments were searched); a request with an
  Origin is refused; a request without the secret is refused; no file holds a key, and the started
  gatekeeper shows no key in its own command line or surroundings.
- Ceilings with a stand-in price: a run told five is told one; a run that reports more than one dollar is
  stopped at it; a day that has spent 2.9 starts nothing.
- The door refuses a real run outside the mode and without a gatekeeper, and with a gatekeeper that
  does not hold a key.
- Each new rule was broken on purpose once, to see its tests fail, and then restored. For the second reader's
  findings each new test was run once against the code as first committed (`9a27133`): 29 of the engine's tests
  failed there, and one of the door's (a sentence with `real: false` after a real one woke the real program
  again); all pass now.

Not proven: a real Claude, its hook, a real Anthropic answer, any run on Windows.

## To undo

Take the option out of `createClaudeBody` and the three small changes in the worker, the guard and the
door that read it; the gatekeeper's `--own-computer` path and the five new engine files go with it.
