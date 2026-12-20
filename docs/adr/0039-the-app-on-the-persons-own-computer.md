# ADR-0039: The app on the person's own computer: it starts the team, holds the proof, and keeps the key in the computer's own safe

**Status:** Accepted in direction (the owner approved the stage 2 plan on 2026-12-08). Built: the window, and decisions 1 to 3 without the guarded yes (`app/shell/`, the door's `--token-from-stdin`). Not built: decisions 4 to 7 (decisions 6 and 7 as far as the engine, the gatekeeper and the door go: [ADR-0040](0040-a-real-run-on-the-persons-own-computer.md))
**Date:** 2026-12-08
**Deciders:** the owner's rulings (the team runs on the person's own computer first; the agents there are not walled off; the key is the person's own and is kept in the computer's own safe; his yes before every install, download and spend); the design is the lead's

## Context

- [ADR-0037](0037-a-desktop-app-a-door-and-a-private-way-between-them.md) decided the shape: pages
  inside a small native shell, a core that holds the secrets, a door that is the only thing that listens.
  [ADR-0038](0038-the-door-on-the-persons-own-computer-first.md) put the door on the person's own
  computer and built its first piece. Stage 1 ended with the approved screens reading a real town
  through a link opened in a browser, the door's token in the link.
- Stage 2 replaces the link with a real Windows app, makes the key real, and ends with one real job.
- Three things stand in the way today:
  - The token is written to a file and carried in a link. Both are stand-ins.
  - The engine starts no real run that is not walled off
    ([ADR-0027](0027-a-run-is-another-user-walled-off-from-the-towns-own.md), decision 2), and on
    Windows it cannot tell which user a run would be, so it refuses every real run there.
  - The gatekeeper reads the key from a file
    ([ADR-0032](0032-the-key-stays-outside-the-run.md), decision 5).
- Precedents, and what was taken from each:
  - Tauri 2, prerequisites and the Node sidecar guide (v2.tauri.app): what a Windows build needs;
    that the shell does not stop the programs it started by itself, and that their children are
    left running. Taken: decision 2. Not taken: packing Node into the app; that is for the stage
    where another person installs.
  - Electron's guidance and write-ups on a desktop app's local service: the secret stays in the main
    process, the page gets a narrow list of operations, a new secret at each launch handed to the
    child on a private channel, the name and origin of each request checked. Taken: decisions 1 and 3.
  - The Rust `keyring` crate (docs.rs): the Windows Credential Manager, one store per user. Taken:
    decision 5. What it does not give is stated under Consequences.
  - Chromium's user-verifying key on Windows and Microsoft's `UserConsentVerifier`: a signature
    released only after the person's fingerprint, face or PIN; and the warning that the system's
    prompt can open behind other windows. Taken: decision 4.
  - Claude Code's sandboxing page (code.claude.com): no sandbox on plain Windows. Taken: decision 6
    names its protection as rules, not a wall.
  - Anthropic's workspaces (support.claude.com): a monthly limit per workspace, a key tied to one
    workspace. Taken: the person is walked to set that limit himself.
  - Read as search results, not opened in full. Nothing was installed or tried.

## Decision

1. **The pages hold nothing and ask the core.** In the app the pages are served from the app's own
   files, may load nothing from outside, and can call only a closed list of the core's operations:
   the door's reads, the owner's sentence, the line of changes as events, the owner's yes to a
   question and the owner's no: five, as built. For a yes the page hands the question's number and
   nothing else; it never holds a slip or a signature. The door's token never reaches a page. Door mode behind a link stays for the design page only.
2. **The core starts the team and ends it.** It starts the door (and with it the engine) with the Node
   already on the computer, in a group of processes that Windows ends when the core ends, however the
   core ends. One copy of the app at a time. Tests still run only in the sealed container
   ([ADR-0005](0005-tests-run-in-a-sealed-container.md)); the owner's yes covers the app itself
   running the engine and the door on Windows.
3. **The token is made by the core at each launch and handed to the door on its standard input.** In
   that mode the door writes no token file. The core speaks to `127.0.0.1` only and sends no origin,
   so the door needs no allowed origin. The door takes a free port itself and says which on its
   standard output; the core speaks only to the port its own door reported, so a program that already
   holds a port is never sent the token.
4. **A guarded yes needs the person, not the token.** For an answer that lets an agent send, publish,
   delete or spend, the door hands out the slip of ADR-0037 decision 5 (two minutes; one use). The
   slip counts only when it comes back signed by a key that Windows releases after the person's
   fingerprint, face or PIN. For the app this replaces the second click of ADR-0037 decision 5.
   **Changed by the owner on 2026-12-08, after he was shown Windows's prompt in the real app:**
   "I DONT WANT ANY FURTHER AUTHENTICATION WHEN IM INSIDE THE APP". Inside the app a click on Yes is
   his yes, and nothing more is asked of him. The Windows Hello key and its prompt were built, shown
   and taken out the same day. What is built:
   - **The slip is a short text in a fixed order,** made by the door from the engine's own rows: the
     question's number, the answer yes, the job's number, its kind, its agent, its project, the
     cost, when it was issued, when it ends, and 32 random bytes. Nothing in it is an agent's own
     words. The cost reads "not recorded": no cost is known before a run. One live slip per
     question; a newer one replaces the older. Slips live in the door's memory only.
   - **The key is the app's own,** one RSA key of 2048 bits made new at each run in Windows's
     ordinary software key store, with no name, never written to disk, gone when the app ends. It
     signs only, and it asks for no one.
   - **The public half is handed to the door on its standard input,** the private channel the token
     came on, and the door says on its output that it took it. The door takes one key in its life.
     It is not registered through an engine store step, and no engine change was needed.
   - **The order is fixed in the core:** the slip, the key, the door's word that it took the key,
     the signature, the answer. One yes at a time.
   - **A no needs the token only,** and only for a question that waits for a yes. The engine is
     handed the word no, never the caller's own text.
   - **What is given up, and known:** the yes no longer proves a person. Whatever can press Yes in
     the app's window, or run code inside the app, gives the yes. What is kept: the door's token
     alone gives no yes, so an agent that learns the door's address and token still cannot record
     one. If the app is ever given to other people, this decision is asked again.
5. **The key lives in the computer's own safe and nowhere else.** The person types it into a window of
   the core, never the town page. The core stores it in the Windows Credential Manager and hands it to the
   gatekeeper on its standard input when the team starts. It is never written to a file, a setting, a
   log or an address, and no run is handed it (ADR-0032 decision 6 holds). The app shows only that a
   key is saved and since when, and can remove it. For the app this replaces the key file of ADR-0032
   decision 5. The closed network of ADR-0032 decision 7 does not exist on this computer, so here the
   gatekeeper listens on `127.0.0.1` only, refuses a request that carries an origin, and answers only
   a request that brings a secret the core makes at each launch and hands it on standard input beside
   the key. A run brings that secret where a key would go; it is worth nothing at Anthropic and is
   thrown away as before. This keeps out the network and other accounts; a program of the person's
   own user can still read it from a run, as it can read the safe.
6. **A real run on the person's own computer is started without the wall, only when asked for by
   name.** The engine gets one explicit setting for this place. With it, ADR-0027's refusal is lifted
   for that start, the run is the person's own user, and each such run is written to the change log
   as not walled off. Without it, and on a server, everything is as before. What protects the person
   there:
   - the agent's own list of tools, with everything else refused without asking (as today);
   - a look before every act of a run: one that would delete, send, publish or spend is stopped and
     becomes a question for the owner, answered only by decision 4; an act the look cannot sort is
     stopped the same way, never let through;
   - the ceilings of [ADR-0031](0031-a-ceiling-on-every-run-and-a-word-before-a-purse-is-empty.md),
     and the limit the person sets on the key at the provider.
   These are rules, not a wall.
7. **The door may ask for a real waking only in that setting and only when a gatekeeper holds a key.**
   This replaces "always with the stand-in" of ADR-0038 decision 7 for the app, and with it that
   record's line that nothing in the door can start Claude, which from then on holds only outside
   this setting; the door alone, and every test, still use the stand-in. The door still holds no
   logic of the town (ADR-0038 decision 8): the waking is the engine's.

## Options considered

- **The key in a file readable by its owner alone.** Refused: the owner's ruling, and a file is copied
  by backups and searches.
- **The page keeps the token in memory, as in door mode.** Refused: the page is the weak point the
  shell's own makers name; the core can hold it instead.
- **The token in the door's environment or on its command line.** Refused: both can be read by other
  programs more easily than a pipe, and a command line is shown in the list of processes.
- **A named pipe instead of a port on this computer.** Not taken now: the door is the same program
  that moves to a server later, where it must speak over a network.
- **A yes by a second click alone.** Refused: an agent on the open computer holds everything a click
  needs.
- **A wall for real runs on the person's computer too.** Refused by the owner's ruling (ADR-0038).
- **A drawer of its own for the key, the town's data and the yes** (a second Windows account that only
  the keeper runs as, with the agents still reaching the rest of the computer). Not taken now; it
  costs an administrator's approval at install and more to build. It is weighed again before the team
  works while the person is away and before another person installs.
- **Building the app on GitHub's machine only, with nothing installed on the person's computer.**
  Kept as the check on every request, not as the only build: the lead must be able to walk the real
  window before the owner does.

## Consequences

- Easier: the app opens the town with no link; nothing secret is on disk outside the computer's own
  safe; the first real job becomes possible.
- **The safe keeps the key from other people, other accounts and web pages, not from a program run as
  the person's own user.** An agent that is not walled off is such a program. The same holds for the
  town's data: a program that goes around the door can change it directly. Decisions 4 to 6 stop an
  agent that errs or is misled while it works the ordinary way; they do not stop a program written to
  go around them. The ceilings bound what goes the ordinary way; against a program that goes around
  them, only the limit the person sets on the key at the provider bounds the harm.
- The engine gains one setting that lifts a refusal. It is off unless named, and the server never
  names it.
- Harder: a Windows-only part (the safe, the prompt, the group of processes) that the sealed container
  cannot run; it is proven on GitHub's Windows machine and by a person's walk.
- The app's build pulls packages from outside for the first time in this repository. Their list is
  locked in a file, shown to the owner before the first download, and checked against known
  advisories on every request.

## Not decided here

Packing Node and Claude's program into the app; signing the installer; how the app updates itself;
the Mac; the drawer above; reach and pairing for the server (ADR-0037 decisions 3 and 4).

## Proof

Decisions 1 to 3, as built on 2026-12-08 (the guarded yes of decision 1 is decision 4's piece):

- In the sealed container: the door's mode for the app (`door/test/handed-token.test.js`). Each of its rules
  was broken once on purpose and its test failed.
- On GitHub's Windows machine: the core's own tests, and one that starts the real door and engine as the app
  does and sees the team end with its group while its input is still open.
- By the lead's walk of the real window on the owner's computer: the town shows with no link, one sentence
  for the lead becomes one job done by the stand-in, a name that is not on the list and the door's own address
  are refused to the page, a second start leaves one copy, closing leaves no process, and no token file exists.
- Three things were settled while building. The page is given Tauri's own way to hear events
  (`core:event:allow-listen`) and the app's own object for asking (`window.__TAURI__`), both named in
  `tauri.conf.json`. The door also closes when its standard input ends, a second reason beside the group.
  And the town is a copy of the sample town kept in the app's data folder, which the app never deletes.
- By a second reading of the change (read only, nothing run): no way was found for the token to leave the
  core, for a request to be shaped by the page, or for the team to outlive the app. What it found is mended;
  two things are left as they are and known: Node is given the app's environment except two names, and the
  page may hear every event sent to its window, not only the line's.
- By one act on the owner's computer, on his word for it: the app was opened and its own process ended by
  force from outside. One second later no process of the app, no Node of the team and no process of the page
  viewer was left.
- Not proven: that the token is not left in memory that Windows writes to disk; a team started while another
  program holds the group's limits.

Decision 4, as built on 2026-12-08:

- In the sealed container: the door's slips and answers (`door/test/guarded-yes.test.js`) with a throwaway
  key made by Node. Each refusal by its own name: a yes with the token alone, a slip the door does not know,
  a slip for another question, a slip used twice, a slip past two minutes, a slip not signed by the owner's
  key, no owner's key. The door's writer reports each rule broken once on purpose and its test failing; in
  the core, the slip for another question and the answer that is not a yes were broken once and seen to fail.
- On GitHub's Windows machine: the core's own steps against the real door and engine, signed by the app's
  own key as the app makes it: a yes with the token alone, a question that does not exist, no key handed
  yet, a slip signed by another key, a slip for another question, a slip used twice, a closed question,
  and a yes through the core that sends the job on. One yes at a time is not covered by any test.
- On the owner's computer: the app's key is checked against Windows's own verifier (`cargo test`), and by
  the lead's walk of the real window one click on Yes recorded the yes and the waiting job went on, with
  no prompt of any kind. Before the change the same walk saw Windows's prompt open, and a closed prompt
  record nothing.
- A second reading of the change as it stood with the prompt (read only) found no way to record a yes
  without a valid signature over the slip; its smaller findings are mended. The change that took the
  prompt out was not read a second time.
- Known and left as they are. The engine's own command line still records a yes with no slip
  (`hallward answer <number> yes`): a program run as the person can call it, so the look of decision 6 must
  keep it from an agent before a real run. A no sent by anything that holds the token is written as the
  owner's. Slips are lost when the door ends. The door holds a small script for the stand-in lead (a
  sentence with "send", "post" or "publish" hands a job to Pippa); it is the stand-in's, not a rule of
  the town, and goes with real runs.

For the rest nothing is built. Each decision is proven when its piece is built: in the sealed container
with stand-ins where it can run there, on GitHub's Windows machine for the core, and by the lead's
walk of the real window. That the Windows Credential Manager is open to a program of the same user is
general knowledge, not read on Microsoft's own page. The signature of decision 4 is built with plain
calls to Windows's own key store, with no new package. How the look of decision 6 is built is settled with its piece. A second
reader read this record on 2026-12-08; what it found is in decisions 3 to 7 and the consequences.

## To undo

Revert the request that built a piece. For decision 4 also remove the app's key from Windows, in a
terminal, as the person (`app/shell/README.md` has the one command). Nothing else is left behind: the
door keeps the public half in memory only.
