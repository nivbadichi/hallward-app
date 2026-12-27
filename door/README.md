# The HallWard door

The one small program that listens. The window never touches the company's files: its core speaks to the door, and the
door checks who is asking, calls the engine and answers. The engine itself listens to nothing.

Node 24, CommonJS, no dependencies. It uses the engine's own files from `../engine/src/`, so it sits beside `engine/` and
is copied with it. Why it is built this way: [ADR-0038](../docs/adr/0038-the-door-on-the-persons-own-computer-first.md)
and [ADR-0054](../docs/adr/0054-the-window-opens-the-company.md).

A door opens the company or an old town, never both. The app opens only the company.

## Open it

The app's core starts it like this ([the team behind the window](../app/shell/README.md#the-team-behind-the-window)):

```
node door/bin/door.js --company <folder> [--towns <folder>] --claude <command> --plan --token-from-stdin
```

| Setting | What it says |
|---|---|
| `--company` | The company's folder, an absolute path |
| `--towns` | The folder of old towns, when there is one. The engine copies them and leaves them as they are |
| `--claude` | The command that starts the person's own Claude Code |
| `--plan` | Work runs on the person's own Claude plan. The company has no other way |
| `--token-from-stdin` | The first line of standard input is the token. No token file is written |
| `--test-seat` | For tests only: an unsigned answer at an approval is also taken, and is recorded as a test's |

- It listens on `127.0.0.1` only, on a free port, and prints `HALLWARD_DOOR_PORT=<number>` first.
- A later line, `owner-key <n> <e>`, hands it the public half of the app's key. It answers
  `HALLWARD_OWNER_KEY=taken` or `refused`.
- It closes when its standard input closes.

## Who may ask

Every request brings the token in `Authorization: Bearer <token>`. A missing or wrong token, a page from another origin,
or a request addressed to another name is refused before anything is read. The token keeps out other people and web pages.
It does not keep out a program run by the same Windows user: that is a rule, not a wall.

## What it answers

| Request | What it does |
|---|---|
| `GET /company` | The whole company, for the first screen |
| `GET /company/project?id=` | One project |
| `GET /company/doc?project=&path=` | One document of a project: `{ path, title, text }` |
| `POST /company/open` | A new project from the opening form, with its files. Up to 8 MB. The same `key` sent twice makes one project |
| `POST /company/round` | The answers to a round of questions |
| `POST /company/change-answer` | Another answer to an old question. With `"preview": true` it only says what would change |
| `POST /company/playback` | Confirms or corrects the summary |
| `POST /company/answers` | The answers to a question from the work |
| `POST /company/say` | A message to Douglas. It is kept; nothing answers it yet |
| `POST /company/change` | A request for a change |
| `POST /company/add-link`, `correct-reference` | An example site, and a correction of what was taken from it. The door never opens the address |
| `POST /company/hold`, `resume` | Puts a project on hold and continues it |
| `POST /company/settings` | Language, name and the line where work pauses |
| `POST /company/gate-slip`, `gate` | An answer at an approval, in two steps (below) |
| `POST /company/preview` | The address of a project's result (below) |
| `GET /line` | One open line of changes, as server-sent events: `changed`, with `"what": "company"` and the project |

Everything but `open` is held to 32 KB. A refusal is `{ "refused": [{ "rule", "message" }] }`. Its status says the kind:
400 not understood, 404 not found, 409 not now, 413 too big, 503 busy.

The door decides nothing about a project. The store and the engine do, in `engine/src/company`.

## An answer at an approval

The five decisions are `go`, `go_with_change`, `recycle`, `hold` and `kill`.

1. `gate-slip` takes the gate's number, the decision and the words. It gives back a slip that names them, together with
   the project and the seat. A slip is good once and for two minutes.
2. The app's core signs the slip with its own key.
3. `gate` takes the same three with the slip and the signature. A slip that is old, used, unsigned or for something else
   is refused.

This shows that the answer came from the app's window. It does not prove that a person pressed.

## Showing a result

`/company/preview` opens a second listener for one project ([ADR-0054](../docs/adr/0054-the-window-opens-the-company.md)).
The app then opens its address in the person's own browser.

- It listens on `127.0.0.1` on a free port, and every address begins with 64 random characters.
- It only reads, and only one folder: the release, or the accepted work when there is no release yet.
- It serves only the kinds of file a site is made of. It lists no folder, follows no link out, and never shows hidden
  files or the company's papers in `docs/hallward`.
- A page it serves may load only from that folder. It may call no server and send no form.

## The previous version

The same program can still open a town of agents, the previous version of HallWard. The app no longer does. That way is
replaced by [ADR-0052](../docs/adr/0052-the-app-is-a-company-with-projects.md) and is kept with its tests.
`node door/bin/door.js` with no settings prints how it is started. Its full guide is this file as it was at the tag
[v0.3.1](https://github.com/nivbadichi/hallward-app/blob/v0.3.1/door/README.md).

## Test

```bash
sh scripts/test-in-container.sh
```

The door's tests run in the sealed container with the engine's. Never run them directly on Windows
([ADR-0005](../docs/adr/0005-tests-run-in-a-sealed-container.md)).

| Test file | Holds |
|---|---|
| `test/company.test.js` | Every request of the company against a stand-in, and every refusal of a slip |
| `test/company-whole.test.js` | One project from the opening form to its result, on the real store and engine, with stand-in roles |
| `test/company-preview.test.js` | The result's listener: one folder, read only |
| `test/handed-token.test.js` | The token on standard input, the port printed first, and closing with the input |
| `test/proof.test.js`, `test/reach.test.js` | Who may ask, and where it may listen |
| `test/no-claude.test.js` | Nothing in the door's own files starts Claude or any other program |
| The other files | The previous version |

## Where things live

| Path | What |
|---|---|
| `bin/door.js` | The starting command |
| `src/door.js` | The listener, the checks of every request, the line of changes, and the town's requests |
| `src/company.js` | The company's requests and the slips of its approvals |
| `src/preview.js` | The listener that shows a result |
| `src/reach.js`, `src/proof.js` | Where it may listen; the token, the origin and the name |
| `src/slip.js`, `src/owner-key.js` | Slips; the public half of the app's key and the check of a signature |
| The other files in `src/` | The previous version |
