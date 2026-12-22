# The HallWard door

The one small program that listens. The app never knows where the town is: it always talks to the
door, and the door checks who is asking, calls one engine operation, and says when the town's data
was written ([ADR-0037](../docs/adr/0037-a-desktop-app-a-door-and-a-private-way-between-them.md),
[ADR-0038](../docs/adr/0038-the-door-on-the-persons-own-computer-first.md)). The engine itself still
listens to nothing.

Node 24, CommonJS, no dependencies. It requires the engine's own files from `../engine/src/`, so it
sits beside `engine/` and is copied with it.

## What works today (the first piece)

- **It listens on this computer only**: `127.0.0.1` by default, or `::1`. Any other address, a name
  such as `localhost` included, is refused before anything listens, with the reason, unless the
  setting `--beyond-this-computer` is given on purpose.
- **Proof is always asked.** Each time the door opens it makes a new random token and, once it really
  listens, writes it to `door-token` in the town's private data folder, readable by its owner alone
  where the system allows. The token is written whole to a new file of its own and renamed over the old
  one, so a door that could not open never replaces the token of one that did.
  Every request must bring it: `Authorization: Bearer <token>`. Never in an address. A request from a
  browser page whose origin is not on the door's list is refused, even with the right token; a request
  with no origin is decided by the token alone. A request addressed to another name than this computer
  is refused too.
- **Reads, as JSON**, each one the engine's own read of the town's files and data, nothing estimated.
- **One change: the owner's sentence for the lead.** It becomes one event, and the town's own trigger
  turns it into one job for the lead. Then one waking, with the stand-in playing every agent.
- **One open line of changes** (server-sent events): `changed` after the door's own write and when the
  waking it called has ended. Nothing is looked at by the clock.

Since then: the guarded yes (a one-use slip signed by the owner's key; see
[A yes only the owner can give](#a-yes-only-the-owner-can-give)), and the town's daily ceiling (see
[The day's budget](#the-days-budget)). Not built yet: pairing with keys, any other change than the
sentence, the answer and the daily ceiling, and the public setting. See
[What is not built](#what-is-not-built).

## Open it

```bash
node door/bin/door.js engine/sample-town --data ~/hallward-data/sample
```

```
The door is open at http://127.0.0.1:4790, on this computer only.
Its token is in /home/you/hallward-data/sample/door-token (a new one each time the door opens). Send it in the Authorization header: Bearer <token>.
```

| Setting | What it does |
|---|---|
| `--data <folder>` | The town's private data folder, or the setting `HALLWARD_DATA`. Required: no place is guessed. Refused inside the town, around it, or inside a code repository |
| `--host <address>` | `127.0.0.1` (the default) or `::1`. Any other only with `--beyond-this-computer` |
| `--port <number>` | `4790` by default |
| `--allow-origin <origin>` | A page origin that may use the door, such as `http://127.0.0.1:5173`: exactly `scheme://host` or `scheme://host:port`, nothing after it. `*` and `null` are refused. May be given again. None by default |
| `--beyond-this-computer` | Allows an address beyond this computer. Not for the owner's own town |

**Started by the app** ([ADR-0039](../docs/adr/0039-the-app-on-the-persons-own-computer.md) decision 3):

```bash
node door/bin/door.js <town folder> --data <folder> --token-from-stdin
```

The program that starts the door hands it the token as the first line of standard input: 32 to 512
characters, each a letter, a digit or one of `. _ ~ -`. In this mode the door writes no token file,
listens on `127.0.0.1` on a free port the system picks, and prints that port first and alone on its line,
`HALLWARD_DOOR_PORT=<number>`. It allows no page origin, so every request that carries one is refused,
and it takes none of `--host`, `--port`, `--allow-origin` and `--beyond-this-computer`. When its
standard input ends, the program that started it is gone, and the door closes. A line that is no token,
or an input that ends before one came, opens nothing; the line is never repeated.

The token is never printed. Ctrl+C closes the server and every open line and ends the program at once,
with 0, without waiting for a waking: a waking that is cut is taken over by the next waker
([ADR-0036](../docs/adr/0036-awake-while-a-job-is-active-dormant-otherwise.md)). It ends with 1 when it
refused to open, 2 when it was misused.

**To see the design page on a real town** before the app shell exists, `sh scripts/open-town-here.sh` stands
in for the shell. It builds a small image with the engine and the door (`docker/door-here.Dockerfile`), and
inside the container only it copies the sample town, gives it money and opens it with the engine's own
commands (as the door's tests do, so the stand-in does the lead's job; nothing real is spent), then starts the
door for one page origin (`HALLWARD_PAGE_ORIGIN`, by default `http://127.0.0.1:8771`), published on
`127.0.0.1` of this computer only (`HALLWARD_DOOR_PORT`, by default 4790). It prints one link to
`first-page.html` with the door's address and token in the fragment; the page reads it once, removes it from
the address bar and keeps the token in memory (`DESIGN.md` section 0.3). The link holds the token of that
throwaway town and is worth nothing once the container ends; reloading the page leaves door mode, so open the
link again to see the town. Ctrl+C, or `docker stop hallward-door-here`, ends it and removes the container. The
built image `hallward-door-here:local` stays on the computer; remove it by hand with
`docker image rm hallward-door-here:local`. The container sits on Docker's default network, so it could reach
out to other hosts, though nothing in it does.

## What it answers

Every request needs the token. Every answer is JSON.

| Request | Answer |
|---|---|
| `GET /town` | `name`, `switch` (`open`, `paused` or `frozen`), `awake` (`awake` or `dormant`), `awake_since`, `accepted` (the check) |
| `GET /agents` | Per agent: `id`, `name`, `role`, `district`, `status` |
| `GET /jobs` | Every job, as the queue holds it: status, kind, agent, the version it is pinned to, project, times |
| `GET /runs` | Every attempt at a job, with the ledger's words, and the ledger's counts |
| `GET /questions` | The questions that wait for the owner, with their ready answers |
| `GET /change-log` | The town's change log, oldest first |
| `GET /starter` | The starter pack: each agent's first four skills with their state and progress, the safe settings the town holds, and the starter jobs for the agents the town has (engine/src/starter-pack.js) |
| `GET /money` | Today (the town's own day): `spent`, `runs_without_a_reported_cost` and `ceiling` for the town, each district and each agent |
| `GET /line` | The open line of changes (below) |
| `POST /sentence` | `{ "key": "...", "text": "..." }`: the owner's sentence for the lead (below) |
| `POST /slip` | `{ "question": n }`: a slip for the owner to sign, for a question that waits for his yes ([below](#a-yes-only-the-owner-can-give)) |
| `POST /answer` | `{ "question": n, "answer": "no" }`, or a yes with the slip and the owner's signature (below) |
| `POST /day-budget` | `{ "amount": n }`: the town's daily ceiling, whole dollars 1 to 20 ([below](#the-days-budget)) |
| `POST /run-budget` | `{ "amount": n }`: the most one run may cost, dollars 0.5 to 20 in steps of 0.5; written to `limits.max_usd_per_run` through the engine's `budget` operation (scope `run`); refusals are `run-budget-not-understood` (400). `GET /money` carries `caps`: both caps, their starting numbers and range, and `today` (`ok`, `near`, `stopped`, `no-limit`) |

- A ceiling the town never set is `"not recorded"`, never a number. A run whose cost was not reported is
  `"not recorded"` too, adds nothing to `spent`, and is counted in `runs_without_a_reported_cost` of
  its agent, its district and the town. When every run of a purse today had no cost reported and no
  cost is on record for it, its `spent` is `"not recorded"`, not 0.
- While an operation on the town is cut short, `/town`, `/agents`, `/change-log` and `/money` answer
  409 `town-interrupted`, as the engine's commands refuse it, and so does `/sentence`. `/jobs`, `/runs`
  and `/questions` read only the data folder and still answer.

### The sentence

```
POST /sentence
Authorization: Bearer <token>
Content-Type: application/json

{ "key": "click-7f3a", "text": "Plan the spring fair in the old station hall." }
```

```json
{ "created": true, "event": 1, "jobs": [{ "id": 1, "trigger": "owner-message", "agent": "douglas", "kind": "answer_owner", "level": "alone", "waits": false }], "skipped": [], "said": "The sentence was taken." }
```

- The sentence becomes one event: source `owner`, type `message`, carrying `{ text }`. That source is
  how it is written as the owner. The engine's one gate for events takes it
  ([ADR-0015](../docs/adr/0015-events-once-and-triggers-as-data.md)), and the town's own triggers decide
  what it becomes. In the sample town the trigger `owner-message` makes one job `answer_owner` for the
  lead of the town hall. The door decides nothing about it.
- **The key** is the page's own name for this one sentence, made once when the owner sends it. A second
  click, or a retry after a lost answer, brings the same key: the answer is 200 with `created: false`,
  and nothing new is made. A new sentence needs a new key.
- After a sentence, a repeated one too (whatever arrives through the door calls the waking, ADR-0037
  decision 7), the door calls one waking
  ([ADR-0036](../docs/adr/0036-awake-while-a-job-is-active-dormant-otherwise.md)) with the stand-in. In
  a frozen town, or one with no money set, the job waits and the town goes dormant again; in an open
  town with money the stand-in does the job. **The door's own files cannot start Claude**: they take no
  body from anybody and never name the file that starts it. Only with `--own-computer` (below) can a
  sentence ask for a real run, and then the engine's `src/real-run.js` loads that file.

### A real run, only on the person's own computer

[ADR-0040](../docs/adr/0040-a-real-run-on-the-persons-own-computer.md). Started with
`--token-from-stdin --own-computer --work <folder> [--claude <command>]`. The app's core then hands the
gatekeeper on a line of the standard input, after the token:
`gatekeeper http://127.0.0.1:<port> <launch secret>`; the door answers `HALLWARD_GATEKEEPER=taken` or
`HALLWARD_GATEKEEPER=refused`. A sentence may then carry `"real": true`. Before the sentence is taken the
door refuses, by name and with nothing stored: a real run outside the mode (409
`real-run-outside-own-computer`), and one without a gatekeeper that answers, with the secret, that it
holds a key (409 `real-run-needs-a-gatekeeper`). A `real` that is not true or false is 400. A real run is
asked for per job: the jobs a sentence with `real: true` makes, and the jobs made out of them, are done for real (and
only while the gatekeeper is there with a key, asked each time); every other job, a sentence with `real: false`
after a real one included, is done by the stand-in. The set of real jobs is kept in memory, so a door that is
opened again does every job with the stand-in until a sentence asks again. The run is not walled off and is guarded by
rules, not a wall (see the engine's README).

**The plan way, the main way** ([ADR-0045](../docs/adr/0045-a-real-job-runs-on-the-persons-own-claude-plan.md)).
Started with `--token-from-stdin --own-computer --plan --work <folder> [--claude <command>]`, the door runs a real job
on the person's own Claude plan: the Claude program he installed and signed in to himself, in Claude's own window. It
takes no gatekeeper (a gatekeeper line is answered `HALLWARD_GATEKEEPER=refused`), and the run is handed no key or
sign-in under any name. A sentence with `"real": true` is taken at once. Right after the port, a door in the setting
of the person's own computer says which way it runs, and nothing secret: `HALLWARD_REAL_RUNS=plan`, or
`HALLWARD_REAL_RUNS=key` for the key way above.
- Refused, and nothing stored: no words (400 `sentence-empty`), no key or a wrong one (400
  `event-not-understood`), not JSON (400), over 32 KB (413, and the connection is closed), a town the
  check refuses or with an operation cut short (409), the town held by another program (503).

### The day's budget

```
POST /day-budget
Authorization: Bearer <token>
Content-Type: application/json

{ "amount": 4 }
```

```json
{ "set": true, "ceiling": 4, "said": "The town has a daily budget of 4." }
```

Sets the town's daily ceiling (`GET /money`: `town.ceiling`) through the engine's own `budget` operation,
scope `town`, the change `hallward budget town 4` makes, written in the change log as the owner. The
ceiling the owner types in the first start is the ceiling the town keeps; it replaces the one the app gave
the town when it made it. The districts' and the agents' ceilings are not touched, and no request can
name a scope, an agent or "none".

- **Only `{ "amount": n }`**, and `n` a whole number, as a number, from 1 to 20. Everything else is 400
  `day-budget-not-understood`: 0, 21 and more, below 0, a fraction such as 3.5, a text such as `"4"`,
  `null`, a list, a missing amount, another name, any extra field, a body that is not an object, not
  JSON, or not sent as JSON. Over 32 KB is 413.
- **The proof is the door's own**, as for every request: no token or a wrong one is 401, a page from an
  origin the door does not allow is 403, even with the right token.
- **A town held by another program** is 503 `town-busy`: nothing was changed, and the same request can be
  sent again. **A town with an operation cut short** is 409 `town-interrupted`; the door does not put it
  back (the owner's own command `hallward recover` does). **A town the check refuses** is 409
  `town-refused`, with the check's own words. The one to expect: the check holds that the districts'
  shares add up to no more than the town's ceiling, so a ceiling below them is refused ("the districts add
  up to 8 a day, over the town's 7"). A town the app made gives the town hall 4 and the people district
  4, so its ceiling cannot go below 8 until those shares are lowered. Any other refusal of the engine's
  operation keeps its own name, with 409.
- **The same ceiling again** is 200 with `"set": false`: nothing is changed, nothing is written to the
  change log, and the line stays quiet. A retry after a lost answer is therefore safe.
- After a change the line hears `changed` (`written`) and one waking is called, like for any other
  change the door makes (ADR-0037 decision 7): a new ceiling may let a job that waited for money go on.
- The engine writes the agents' files to a folder apart from the town and the data folder. The door
  uses `agent-files` beside the data folder (how the app lays a town out), or `agentFiles` when the door
  is opened from code. There is no command-line setting for it; a ceiling does not change any agent
  file.

### The line of changes

`GET /line` stays open and sends server-sent events:

```
event: open
data: {"at":"2026-12-08T09:00:00.000Z"}

event: changed
data: {"what":"written","at":"2026-12-08T09:00:01.000Z"}

event: changed
data: {"what":"waking-ended","at":"2026-12-08T09:00:01.200Z"}
```

`changed` means "read again". It is sent after the door's own write (`written`) and when a waking it
called has ended (`waking-ended`, also after a repeated sentence), and at no other time: nothing is sent by a clock. A change made by another program (a command
typed by the owner) is not seen until the door's next write; the page reads again when it opens.

A browser's own `EventSource` cannot send the token in a header. That fits ADR-0037 decision 1: the
pages ask the app's own core, and the core, not the page, speaks to the door.

## A yes only the owner can give

([ADR-0039](../docs/adr/0039-the-app-on-the-persons-own-computer.md) decision 4.) A question of the kind
`yes` has a job parked on it. The token alone can say **no** to it; a **yes** is taken only when it comes
back with a slip the door made and the owner's key signed. Two requests, and one line on the input.

### The owner's key, on the input

With `--token-from-stdin` the input stays a private channel from the program that started the door. Line 1
is the token. Every line after it is read for as long as the input is open; a line over 2048 characters is
dropped whole and said once on standard error, without repeating it. One line means something:

```
owner-key <n> <e>
```

`<n>` and `<e>` are the RSA modulus and exponent, big-endian, each in base64url without padding, written
exactly (re-encoding the bytes gives the same text). Accepted: a modulus of 256 to 1024 bytes with its
first bit set (2048 bits or more); an odd exponent of at least 3, at most 8 bytes. The key is set once per
life of the door; the same key again is taken again; a different second key is refused. For each such line
the door prints one line on standard output, `HALLWARD_OWNER_KEY=taken` or `HALLWARD_OWNER_KEY=refused`,
and the reason on standard error, never the key. The line may come in the same write as the token, before
the door listens (it is held until the door exists) or at any time later. Every other line is ignored.
Without `--token-from-stdin` there is no way to hand the door a key.

### The slip

```
POST /slip     { "question": 3 }
-> 201 { "slip": "<base64url>", "expires": "2026-12-08T09:02:00.000Z" }
```

Only for an open question of the kind `yes` whose job is `waiting_approval`; it needs no owner key. One
live slip per question: the newest replaces the older, which is then unknown. Slips live in the door's
memory only. The slip is the base64url text (no padding) of exactly these bytes, lines joined by `\n`, no
trailing newline:

```
HallWard slip 1
question: 3
answer: yes
job: 5
kind: send_or_post
agent: pippa
project: job:2
cost: not recorded
issued: 2026-12-08T09:00:00.000Z
expires: 2026-12-08T09:02:00.000Z
nonce: <64 hex characters from 32 random bytes>
```

Every value comes from the engine's own rows (the question and its job), never from the question's words
and never from the job's payload. A value that is not plain (job kind and agent: letters, digits, `_`, `-`,
1 to 64; project: the same, with `:`, or the word `none`; job id: a whole number above 0) makes the door
refuse to make the slip (`slip-not-plain`). The owner's key signs these exact bytes with RSA PKCS#1 v1.5 and
SHA-256, and the signature goes back in base64url.

### The answer

```
POST /answer   { "question": 3, "answer": "no" }
POST /answer   { "question": 3, "answer": "yes", "slip": "<base64url>", "signature": "<base64url>" }
-> 200 { "answered": true, "question": 3, "answer": "yes", "job": "queued", "jobId": 5, "said": "..." }
```

A no (`no` in any case, with spaces round it) needs the token alone, and only an open question of the kind
yes; the engine is handed the constant `no`, and any live slip of the question is dropped. A yes is checked
in this order, and each refusal has its own name:

| Rule | Status | When |
|---|---|---|
| `yes-needs-a-slip` | 403 | no slip or no signature: a yes with the token alone, however it is written |
| `slip-unknown` | 403 | not the live slip of any question of this door: wrong bytes, one byte changed, replaced by a newer one, from an earlier door, dropped, not canonical |
| `slip-used` | 409 | it was spent already (the door remembers the last 256) |
| `slip-for-another-question` | 409 | it is live, for a different question than the body names (not spent) |
| `slip-too-old` | 409 | now is past its `expires` (two minutes) |
| `no-owner-key` | 409 | the door was not handed the owner's key |
| `slip-not-signed` | 403 | the signature is not the owner's, or not canonical base64url (the slip is not spent) |

When all holds, the slip is spent first, then the engine's `answerQuestion` is called with the town held:
the job goes back to the queue, `changed` goes out on the line, and one waking follows. If another program
holds the town the answer is 503 `town-busy` and the slip stays spent (the owner signs a new one). The
check, the spend and the engine call are one step with nothing awaited between them, so two answers at the
same moment cannot both pass. Also refused: `no-such-question` (404), `question-closed` (409),
`not-a-yes-question` (409), `job-not-waiting` (409, for `/slip`), `question-not-understood` and
`answer-not-understood` (400). Any answer but a yes or a no is `answer-not-understood`; a question of the
kind info is not answered through the door yet. No refusal repeats a token, a slip, a signature or a key.

### The stand-in lead

The door's one waking body is still the stand-in, with one line for the lead (`src/stand-in-lead.js`, a
script of the stand-in and not a rule of the town; it goes when real runs arrive): when the owner's sentence
holds the word send, post or publish, the lead hands a `send_or_post` job to Pippa, which needs the owner's
yes, so a question is asked. The engine judges the hand-over as always. In the app's town Pippa and her
district have no budget today: her job then waits for money and no question is asked (a test writes that
down). The app's side must give `people` and `pippa` a budget.

## What is not built

- **Pairing with keys** (ADR-0037 decision 4, the pairing part): the app makes a pair of keys, the owner
  types a short code once, every request is signed, a paired computer can be cut off. Today the proof is
  the token, and only a yes needs the owner's key.
- **Not proven by these tests:** that the app really signs what the door made (they sign with throwaway
  keys made by Node); that a key handed on a real pipe by the app's own core arrives as written; an owner
  key held in the door's memory only (a restarted door must be handed it again and forgets every slip);
  a program run as the owner's own user can still say **no**, and can still read the token.
- **Any change but the sentence, the answer and the town's daily ceiling**, the public setting, and
  notices. A ceiling for an agent or a district, and "no ceiling", are not asked for through the door.
- **The door stops answering while another program holds the town.** Its reads and the sentence use
  the engine's SQLite calls, which wait in place: a sentence waits up to five seconds and is then
  refused with 503; a read that must write (the awake row) can wait as long.
- **Known exceptions to "no logic of the town"**: `/money` runs its own query over today's runs and
  sums each district itself (`src/reads.js`). Both move into one engine read for money later.
- **The token keeps out other people and web pages, not a program run as the owner's own user.** Such a
  program can read the token file. Under the owner's ruling the agents on his computer are not walled
  off ([ADR-0038](../docs/adr/0038-the-door-on-the-persons-own-computer-first.md)), so this matters
  before the door can say yes to anything.

## Test

```bash
sh scripts/test-in-container.sh
```

The door's suite runs last in the sealed container, after the gateway's and the engine's. Never run the
tests directly on Windows ([ADR-0005](../docs/adr/0005-tests-run-in-a-sealed-container.md)).

| Test file | Holds |
|---|---|
| `test/reads.test.js` | Every read against a throwaway copy of the sample town, held against the engine's own read |
| `test/sentence.test.js` | One sentence makes one event and one job; a repeated click makes no second; the waking; the line of changes |
| `test/handed-token.test.js` | The mode for the app: the port printed first, the handed token and no other, no token file, no origin, no setting of its own, a line that is no token, and the command itself started with a pipe and ended by closing it |
| `test/guarded-yes.test.js` | The slip and the answer: every refusal by its own name, a signed yes, a no, the owner key, the engine busy, two at once, the stand-in lead |
| `test/proof.test.js` | No token, a wrong token, a foreign origin and a foreign name are refused; the token file |
| `test/reach.test.js` | The door refuses to listen beyond this computer |
| `test/no-claude.test.js` | Nothing in the door's own files can start Claude or any program; no timer of its own |
| `test/run-budget.test.js` | The cap on one run: 2.5 is set and the money read shows it; the ends and the same again; every wrong value by its own 400; no token or the wrong method; the `caps` read with its defaults, range and where today stands (ok, near, stopped, no-limit) |
| `test/day-budget.test.js` | The town's daily ceiling: 4 is set and the money read shows it; 1 and 20; the same again; every wrong value, shape and body by its own 400; no token, a wrong token, a foreign origin; a held town (503), a town cut short (409), a town the check refuses (409); the line of changes |
| `test/real-run.test.js` | A real run: refused outside the mode and without a gatekeeper holding a key; end to end with stand-ins |
| `test/plan-way.test.js` | The plan way: a real run with no gatekeeper and no key of any name; no gatekeeper taken; the setting checked; the command's `--plan` and the line that says the way |

## Where things live

| Path | What |
|---|---|
| `bin/door.js` | The starting command |
| `src/door.js` | The door: the requests it answers, the line of changes, the waking |
| `src/reach.js` | Where the door may listen |
| `src/proof.js` | The token, its file, and the checks of the token, the origin and the name |
| `src/reads.js` | The reads: the engine's own, as JSON |
| `src/run-budget.js` | What a page may ask for the cap on one run, and the engine's own `budget` operation (scope `run`) that sets it |
| `src/day-budget.js` | What a page may ask for the town's daily ceiling, and the engine's own `budget` operation that sets it |
| `src/sentence.js` | The owner's sentence for the lead, through the engine's one gate for events |
| `src/slip.js` | Makes, keeps and checks slips (no HTTP) |
| `src/owner-key.js` | Checks and holds the owner's public key; checks a signature |
| `src/stand-in-lead.js` | The stand-in's one line for the lead: a sentence to send or post hands a job to Pippa |
| `test/` | The tests |
