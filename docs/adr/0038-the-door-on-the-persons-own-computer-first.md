# ADR-0038: The door runs on the person's own computer first, and the agents there are not walled off

**Status:** Accepted (the owner's rulings below); the first piece of the door is built
**Date:** 2026-12-08
**Deciders:** the owner's rulings of 2026-12-08; the first piece of the door is the lead's design, built by one writer

## Context

- ADR-0037 decided the shape: a desktop app, a door beside the engine that is the only thing that
  listens, and a private way between them. It left the place open and built nothing.
- The owner ruled on 2026-12-08:
  - The team first runs on the person's own computer. Later it moves to that person's own server.
  - On the person's computer the agents are not kept in a closed room. They can reach the whole
    computer, as a program he runs himself can.
  - Stage 1 is a real team behind the approved screens, on his computer, with stand-in agents, at no
    cost and with nothing installed.
- The engine is used by typing commands and listens to nothing (ADR-0018, ADR-0032). The app's screens
  (`app/design/`) show stand-in data only. Until this piece, nothing could reach the engine except a
  typed command.
- Precedents were not looked up again for this record; the ones ADR-0037 read still hold (a core
  that holds the secrets and pages that only ask it; proof kept apart from reach).

## Decision

1. **The door runs on the person's own computer first.** It listens on that computer only, on
   `127.0.0.1` (or `::1`). Any other address is refused before anything listens, with the reason,
   unless the setting `--beyond-this-computer` is given on purpose. A name such as `localhost` is
   refused too: a name can be pointed elsewhere, an address cannot. On the person's own computer the
   door runs in the engine's process on the host, not in a container of its own: this replaces "in
   its own container" of ADR-0037 decision 2 for this setting.
2. **The same door moves to the person's server later**, unchanged in what it answers. What changes
   then is reach: the private setting of ADR-0037 decision 3 (the server and the computer on one
   private network) and pairing (decision 4). Neither is built here.
3. **On the person's computer the agents are not walled off.** That is the owner's ruling, and it is
   kept. What protects the person instead:
   - **His yes before an act that sends, publishes or releases.** A job of such a kind (today
     `send_or_post`, `release` and `release_go`) is parked before it starts and only his answer moves
     it (ADR-0030). Deleting and moving money are never a job at all, for anyone (the engine's table
     of job kinds).
   - **The budget ceiling.** Spending is bounded by ceilings, not by a yes per act: no purse without
     a daily budget spends anything, and a run has a ceiling of its own (ADR-0031).
   - **The change log.** Every change to the town is one line, with who made it (ADR-0012).
   - **The key kept by the gatekeeper.** A run is never handed the key it thinks with (ADR-0032).
4. **Proof is always asked, and for this first piece it is a token.** A random token is made each
   time the door opens and written to one file in the town's private data folder, readable by its
   owner alone where the system allows. Every request brings it in the `Authorization` header, never
   in an address. The door never prints it. A request from a browser page whose origin is not on the
   door's list is refused even with the right token; one with no origin is decided by the token
   alone; one addressed to another name than this computer is refused. Pairing with keys (ADR-0037
   decision 4) replaces the token later.
5. **What the door does in this piece:** the reads a page shows (the town, the agents, the jobs, the
   runs, the open questions, the change log, today's money), each the engine's own read and nothing
   estimated, with "not recorded" where the record holds no number; one change, the owner's sentence
   for the lead; and one open line of changes (server-sent events), sent after the door's own write
   and when the waking it called has ended, never by a clock.
6. **The sentence is an event, and the town's own rules decide.** The door hands the engine's one
   gate for events (ADR-0015) an event from the source `owner`, of the type `message`, carrying the
   words. The town's trigger makes the job; in the sample town that is one `answer_owner` job for the
   lead. The key of the event is the page's own name for that one sentence, so a second click or a
   retry makes nothing new. The source `owner` is how it is written as the owner: the engine's event
   has no other field for who.
7. **Then one waking (ADR-0036, ADR-0037 decision 7), always with the stand-in.** The door takes no
   body from anybody and never loads the file that starts Claude, nor the engine's command that can.
   Starting real Claude through the door is a later decision.
8. **The door holds no logic of the town.** It requires only `engine/src/` files and Node's own
   modules, adds no rule, and has no timer of its own. Everything it does, a command can do.
   Known exceptions, to be moved into an engine read for money later: `/money` runs the door's own
   query over today's runs and sums each district itself (`door/src/reads.js`).
9. **Closing does not wait for a waking.** The door's close ends the server and every open line;
   the starting command then ends the program. A waking that is cut is taken over by the next waker
   (ADR-0036). Whatever arrives through the door, a repeated sentence included, calls one waking
   (ADR-0037 decision 7); the door does not wake the town when it opens.
10. **The token is written only once the door listens**, whole, to a new owner-only file renamed over
    the old one, so a door that could not open never replaces the token of one that did.

## Options considered

- **The town on a server from the first day** (ADR-0037's first picture). Refused by the owner's
  ruling: the first runs are on the person's own computer, at no cost.
- **Agents walled off on the person's computer as well**, as on the server (ADR-0027). Refused by the
  owner's ruling. The cost is stated below.
- **No proof on the person's own computer**, since only he is there. Refused: a web page open in his
  browser could otherwise reach the door, and later the door says yes to money.
- **Pairing with keys now.** Kept for its own piece: it needs a store step and the app's core, and
  neither exists yet.
- **The token in the address of the line of changes**, because a browser's `EventSource` cannot send a
  header. Refused: an address is kept in histories and logs. The page asks the app's core, and the
  core speaks to the door (ADR-0037 decision 1).
- **The door picks the key of the sentence** (a hash of the words). Refused: the same words sent twice
  on purpose would be one sentence, and a retry after a lost answer would depend on the words alone.

## Consequences

- Easier: the app's screens can be connected to a real town on his computer, with no cost and no
  install, and the door is the one place that listens.
- **The token keeps out other people and web pages, not a program run as the person's own user.**
  Such a program can read the token file, and under decision 3 an agent on his computer can reach the
  whole computer. Today nothing behind the door can say yes or spend; before the door may answer a
  question that lets an agent spend, delete, publish or send, the two-step yes of ADR-0037 decision 5
  must be built so that it cannot be given by anything that only holds the token.
- A change made by a typed command is not announced on the line; the page reads again when it opens.
- A browser page cannot use the line directly; the app's core must.
- Harder later: moving to the server brings reach and pairing, both still to build.

## How it was proven

- The door's own tests in the sealed container (`sh scripts/test-in-container.sh`, which now runs the
  door's suite after the gateway's and the engine's): every read against a throwaway copy of the
  sample town, held against the engine's own read of the same data; one sentence makes exactly one
  event and one job for the lead and a repeated click makes no second; the waking leaves a frozen
  town's job waiting and has the stand-in do it in an open town with money; the line hears the write
  and the end of the waking and nothing else; no token, a wrong token, a foreign origin and a foreign
  name are refused, and a refused sentence stores nothing; the token file is new at each start and
  owner-only, and the token is never printed; the door refuses to listen beyond this computer and
  writes nothing then; nothing in the door can start Claude or any program, and it has no timer.
- Each rule was broken on purpose once and its test was seen to fail; the list is in the change that
  brought this record.
- The engine's tests are unchanged in number (591), and the gateway's (37).

**Not proven:** the door with the app (no screen is connected yet); the door on Windows or a Mac (the
tests run in the Linux container only; on Windows the token file's owner-only mode is not set); the
door with real Claude (it cannot start it); the door on a server; many pages on the line at once;
the line held open for hours. The door stops answering while another program holds the town: its
calls into the engine's SQLite are synchronous, so a sentence waits up to five seconds before it is
refused, and the waking it called can hold the process up to a minute while it waits for the town. This record was not read by a second reader.

## To undo

Remove `door/`, its lines in `docker/test.Dockerfile`, `.dockerignore` and `.github/workflows/ci.yml`,
and this record. Nothing in the engine depends on the door.
