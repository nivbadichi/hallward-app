# The app's window

A small native shell (Tauri 2) that opens the approved page in a window of its own, on Windows.
The direction is [ADR-0039](../../docs/adr/0039-the-app-on-the-persons-own-computer.md); this is its
first built pieces: the window, the team behind it, and the owner's yes. When the app opens, its core starts the door and
the engine on a sample town with stand-in agents, and the page shows that town. With Claude installed and
signed in to a plan, each sentence given to Douglas is a real run on that plan, within one dollar a run and the
daily limit; otherwise the agents are stand-ins and nothing is spent.

## What the page may do

Nothing outside itself.

- It is read from the program's own files (`app/design/first-page.html`, made from `arena.src.html` by `node app/design/build-arena.mjs` and copied in at build time; the built page is not stored in git).
- It may load nothing from another address: the page policy in `tauri.conf.json` starts from
  "nothing" and allows only the page's own scripts, styles, pictures and models.
  The same policy refuses every frame.
- The window may not leave for another address: `stays_home` in `src/main.rs` refuses every address
  that is not the program's own files. It is asked only when the whole window goes somewhere.
- It may open no second window: no handler for new windows is set, and the window library refuses
  them without one. Setting one would open that way.
- It may save no file to the computer: every download is refused.
- It may ask the core for six things about the town and two about the key, and no other (below). No other operation of the core, and no
  built-in operation of Tauri but hearing events, is granted. The list is closed in `build.rs`; what
  the page is granted is named in `tauri.conf.json`, in the one capability `the-page`. A
  `capabilities` folder would grant more without being seen there, so `build.rs` stops a build
  that has one.
- It never holds the door's token and cannot speak to the door: the page policy lets it connect to
  the core only (`ipc: http://ipc.localhost`), so a request to `127.0.0.1` is refused.

Three guards, then: the page policy, `stays_home`, and the missing handler for new windows. Loosening
any one opens its own way out. A known limit upstream: an address the window library cannot read at
all is let through without `stays_home` being asked; no such address is known.

One copy runs at a time; a second start shows the first window and ends, and says so in one message
if the first copy's window cannot be found. Closing the window ends the process there and then,
without waiting for the page viewer to be taken down.

## What the page may ask the core

| Operation | What it does |
|---|---|
| `town_read` | One of the door's reads, by name: `town`, `agents`, `jobs`, `runs`, `questions`, `change-log`, `money`, `starter`. Any other name is refused in the core and nothing is sent |
| `say_to_lead` | The owner's sentence for the lead, with the page's own key for it |
| `line_open` | Opens the door's line of changes. What it carries arrives as `town-line` events: `open`, `changed`, `down`, `refused` |

| `guarded_yes` | The owner's yes to one question that waits for it, by the question's number. Nothing more is asked of the person (below) |
| `say_no` | The owner's no to one such question, by its number |
| `set_day_budget` | The town's daily limit, whole dollars from 1 to 20, as the door's `POST /day-budget` takes it. Outside 1 to 20 it is refused in the core and nothing is sent; the answer is the door's own status and words |
| `set_run_budget` | The most one run may cost, dollars from 0.5 to 20 in steps of half a dollar, as the door's `POST /run-budget` takes it. Outside that, or off a half step, it is refused in the core and nothing is sent |
| `key_state` | Whether the person's key is kept, and the day: `[kept, day or null]`. Never the key |
| `key_open` | Opens the small key window, or brings it forward |

(`key_keep`, `key_remove` and `key_close` are the small key window's own, and the town page is refused
them: see "The person's key". The list in `build.rs` has eleven names.)

Each answers with the door's own status and the door's own answer as text. The page reaches these through `window.__TAURI__`, which the app puts in the page
itself; nothing is loaded for it.

## The town the app makes

At its first start the app makes a copy of the engine's sample town in its own data folder (`towns\sample-<number>`),
and never deletes or rewrites one. The copy is given its money so that the owner's daily limit can be set to any
whole dollar from 1 to 20: the town's ceiling is 3 (the owner's ruling), the two districts that have agents with money
(town-hall and people) get half a dollar each, and the agent in each (Douglas, Pippa) gets that whole half. The engine's
check holds the districts' shares to no more than the ceiling, so the two halves (1 in all) are accepted under every
ceiling from 1 up; an empty share would leave a job waiting for money for ever, so none is left empty. A town made by an
earlier build (a ceiling of 20 and shares of 4 and 2) is left aside as it is: a town made the new way carries a last mark
(`fits-any-limit`), the app opens the newest town with all three marks (`ready`, `ready-for-a-yes`, `fits-any-limit`),
and when none has, it makes the next numbered town and opens that. The app never tops up, rewrites or deletes a town
folder that is already there; removing the old one is the owner's own act.

## The team behind the window

- **Started by the core** (`src/team.rs`): `node door/bin/door.js <town> --data <folder> --token-from-stdin`,
  with the Node the installed app carries (`node\node.exe`), or else the one on the computer (24 or
  newer). The engine runs inside the door. The app finds `door/` and `engine/` in the nearest folder
  above its own file, which is its own folder once installed (see "The install file").
- **Ended by Windows, not by the core** (`src/kept.rs`). The door is put into a job object set to end
  everything in it when its last handle closes, before it is handed anything (this holds when `node` on
  the path is Node itself; behind a small launcher, Node ends by its input ending instead). The core
  first asks Node for its version, inside the group, and makes nothing on the disk for a Node older
  than 24. The core holds the only
  handle, it is not inherited, and the core itself is not in the group, so the page viewer's processes
  are not either. However the core ends, closed or ended from outside, Windows ends the team. The door
  also closes by itself when its standard input ends.
- **The token** is made by the core at each launch (32 random bytes from Windows), handed to the door as
  the first line of its standard input, and kept in the core's memory only. No token file is written, and
  it is in no command line, setting, log or page.
- **The core speaks to `127.0.0.1` only, on the port its own door reported**, and sends no origin
  (`src/speak.rs`). The door takes a free port and prints it first; the core reads only that exact line.
- **When the team cannot start** (no Node, the files not found, the engine refused), the page says why in
  its own "out of reach" banner. When the door ends while the app is open, the page says the team
  stopped; the app is closed and opened again to start it.

## The owner's yes

A job that lets an agent send, publish, delete or spend waits for the owner's yes. In the app that yes
is given in the talk with Douglas by a click on Yes. Nothing more is asked of the person inside the
app (the owner's ruling of 2026-12-08; ADR-0039, decision 4).

- **What the page does:** hands the core the question's number. It never holds a slip or a signature,
  and no operation hands either out.
- **What the core does** (`src/team.rs`, `guarded_yes`), in this order: asks the door for a slip for
  that question; reads it, and refuses a slip that is not exactly a yes to that question
  (`src/speak.rs`, `read_slip`); hands the public half of the app's own key to the door on its
  standard input and waits for the door's word that it took it; signs the slip; sends the slip and
  the signature to the door. One yes at a time.
- **The key** (`src/key.rs`): one RSA key of 2048 bits, made new each time the app runs, in Windows's
  ordinary software key store, with no name. It is never written to disk and is gone when the app
  ends. It signs only. Made with plain calls to Windows's own key store; no package was added for it.
- **What this gives:** the door records a yes only with a one-use slip signed by the key the app's
  core handed it. The door's token alone gives no yes.
- **What this does not give:** proof that a person pressed Yes. Whatever can press Yes in the app's
  window gives the yes. That is the owner's choice for his own computer.
- **A no** needs no slip.

The owner's yes leaves nothing on the computer: there is no key of its own to remove. (The person's own
paid key is a different thing: see "The person's key".)

## The person's key

The person's own paid key is typed once into a small window of the core and kept in Windows's own
safe (Credential Manager), nowhere else. [ADR-0039](../../docs/adr/0039-the-app-on-the-persons-own-computer.md)
decision 5; the choices in [ADR-0041](../../docs/adr/0041-the-key-in-the-windows-safe-and-the-window-that-asks-for-it.md).

- **The safe** (`src/safe.rs`): one generic credential, `HallWard/the-persons-key`, through
  `CredWriteW`, `CredReadW`, `CredDeleteW` and `CredFree` of Windows, called with `windows-sys` (two more
  features of the crate already there, credentials and time; `Cargo.lock` unchanged). Behind a small trait:
  `keep`, `have` (the day it was kept, on this computer's clock), `remove` (nothing kept is no error) and
  `take` (the key, in memory, for the core; what the safe holds must pass the same rules as a typed key).
  On another system every call answers with a plain error.
- **Where the key goes, said truly.** In the core it is held in a `Key` that prints nothing and wipes its
  bytes when let go; it is in no file the app writes, log, error text, `Debug` print or event. The town page
  never gets it and learns only kept or not, and the day. The key window's own strings, the page viewer's
  and the call to the core are not wiped. Any program run as the same Windows user, the team's runs
  included, can read or replace the key in the safe: "no run is handed it" is a rule, not a wall.
  A refused key is never repeated in the refusal. A keep that does not read back is an error in plain words.
- **The small window** (`ui/key.html`, `ui/key.js`, copied beside the town page at build time), in the
  city-first look: title "Your key", one line of why, a masked field with Show, Save; when a key is kept,
  "Key kept", the day, Remove key, Done. The field is emptied the moment Save is pressed; a pasted key with
  a line break inside is refused. Focus starts in the field, Escape closes. Opened by the tool "Key" among
  the town page's corner tools, which shows kept or not as its own mark and refreshes when the window closes.
- **Who may ask what** (`src/keywin.rs`, `tauri.conf.json`):

  | Operation | Town page | Key window |
  |---|---|---|
  | `key_state` (kept or not, the day) | yes | yes |
  | `key_open` (open the small window) | yes | no |
  | `key_keep`, `key_remove`, `key_close` | no | yes |

  Each window is granted only its own in `tauri.conf.json` (the capabilities `the-page` and
  `the-key-window`), and each call also checks the label of the window that made it. There is no operation
  that returns the key.
- **Hand-over (built, switched off; [ADR-0042](../../docs/adr/0042-the-app-hands-the-key-to-the-gatekeeper-built-and-switched-off.md)):**
  `keywin::key_for_the_gatekeeper` returns the key in memory, and `src/gate.rs` hands it on. When real runs
  are on and a key is kept, the core makes a launch secret (64 hex characters, new at each launch, built in room reserved once, the random bytes wiped at once), starts
  the gatekeeper (`--own-computer`) in the same group as the door, writes `key <key>` and `secret <secret>`
  to its standard input and reads its port, then starts the door with `--own-computer --work <folder>
  --claude <command>` and writes `gatekeeper http://127.0.0.1:<port> <secret>` to its input; the team is up
  only when the door says `HALLWARD_GATEKEEPER=taken`. The work folder is `real-work` under the app's data
  folder.
  - **It is off, in every build.** There is no switch: no environment variable, no path, no setting, and no
    page operation turns real runs on. The app starts no gatekeeper and no Claude, spends nothing, does not
    read the safe, and starts the door with the words it always had. Only the app's own tests switch it on
    (`Team::start_with`, with the repository's `engine/test/fake-claude.js` and a made-up key in a
    `HallWard/test/...` entry). The owner's own switch comes with the piece in which he asks for his first
    real task.
  - **Removing the key** ends the gatekeeper (its input is closed), also while the team is still starting.
    **Saving a key** while real runs are on is taken up at the next start of the app. The door keeps the
    gatekeeper's name until then; a new real job asked for after a removal is refused at the door and
    nothing is charged, and only a run already going when the gatekeeper ends is charged the whole dollar.
  - **When the door ends**, the gatekeeper is ended too, and `Team::gatekeeper_holds_key` says no from then
    on (it is also no while the team is not up).
  - **What is wiped:** the core's texts for the secret and for the line handed to the door, and the key's
    bytes, once written or let go. Not wiped: what the operating system copies in the pipes, and the copy in
    each real run's environment.
  - **Known:** the launch secret is in the environment of each real Claude run (ADR-0040), and if the
    gatekeeper fails to start the whole team stays down. Both are listed in ADR-0042 as decisions for piece 8.
  - `key_state` is unchanged (kept or not, the day); `Team::gatekeeper_holds_key` is for the core only.
  - **Proof:** unit tests for the secret's shape, the door's words with it off and on, the two lines
    handed over and the port line; and two ignored tests (GitHub's Windows machine) that start the real
    gatekeeper, door and engine with the stand-in and a made-up key in a `HallWard/test/...` safe entry
    that is swept.
- **Tests:** the real Credential Manager is used, under test names (`HallWard/test/<what>-<pid>`); every
  real-safe test takes a turn, sweeps away every entry of its own process on the way in and on the way out
  (also when it fails), and a test checks the sweep. The made-up key is `fake-key-for-tests-0001`; the
  person's own key is never touched. The real safe has been seen to lose a write now and then (cause not
  known), which is why a keep is read back.
- **Walk check, after one save in the real window:**
  `node app/shell/check-key-not-in-viewer-files.mjs <the made-up key>` searches
  `%LOCALAPPDATA%\app.hallward.desktop\EBWebView` for it as UTF-8 and UTF-16 and fails if the folder is
  missing. The unit test `keep_itself_writes_no_file_with_the_key` covers only the core's own code.
- **To remove a key by hand:** the "Remove key" button, or `cmdkey /delete:HallWard/the-persons-key`.

## The sample town

The town the app opens in this piece is a copy of `engine/sample-town`, opened and given money by the
engine's own commands as `scripts/open-town-here.sh` does, so the lead's job is done by the stand-in. It
lives in the app's own data folder (`src/place.rs`):

    %LOCALAPPDATA%\app.hallward.desktop\towns\sample-<number>\  town\  data\  agent-files\  ready  ready-for-a-yes  fits-any-limit

The stand-in lead hands a job that needs a yes to Pippa when the owner's sentence says "send", "post"
or "publish". For that job to ask and not wait for money, the town gives Pippa and her district a
little money too (`ready-for-a-yes` marks it). A town made before that, or before the daily limit,
lacks a mark and is left aside as it is, never topped up (see "The town the app makes").

It is made at the first start and used at every start after. **The app never deletes it or anything in
it.** A making that was cut short is left where it is and a new town is made beside it under the next
number. A folder that cannot be read ends the making with an error and nothing is written into a
town that is there. Removing a town is the owner's own act.

## Build and run (Windows)

Needs Rust and Microsoft's C++ Build Tools. From this folder:

    cargo test --locked
    cargo build --release --locked
    target\release\hallward.exe

`--locked` makes the build fail if it would use a package or a version that is not in `Cargo.lock`.
The page is copied into the program when it is built: after a change to `app/design`, build again.

One test starts the real door and engine and is left out unless asked for by name
(`cargo test --locked -- --ignored`). It runs on GitHub's Windows machine on every request, never by
hand on the owner's computer. There the yes goes the whole way: the app's own key, the real door
and the real engine.

## The packages

Every package a build pulls is fixed in `Cargo.lock`. The list is checked against the known security
advisories on every request (`node check-advisories.mjs`, also a step of the Windows job). A version
changes only in a request of its own, after the list was shown to the owner.

`icons/icon.ico` is a plain square, a stand-in that Windows needs before it will build a program;
`icons/make-icon.mjs` writes it.

## To undo

The piece is this folder and one job, with their lines in `CHANGELOG.md` and `DESIGN.md` (0.4).
Remove `app/shell/` and the `shell` job in `.github/workflows/ci.yml`; nothing else reads them. On a
computer that built or ran it: the folder `app/shell/target` goes with the folder; the downloaded
packages are in `%USERPROFILE%\.cargo\registry`; and the page viewer keeps the app's own data
(with what the page saved) in `%LOCALAPPDATA%\app.hallward.desktop`, where the sample towns are too
(`towns\`). Those are removed only on the owner's word.

To undo only the owner's yes: revert the request that added it and remove the key from Windows with
the one command above. The sample town keeps the money it was given.

To undo only the team behind the window: revert the request that added it. The window then shows its
stand-in day again; the door keeps its `--token-from-stdin` mode, which nothing else uses.

## The install file

One unsigned Windows installer (NSIS, for the current user only; no administrator rights). It carries the
app, the door, the engine with its sample town, and Node with its licence, so nothing else is needed on the
computer (on a Windows 10 computer without WebView2, the installer downloads it, so it needs the internet
once). Windows may show its "unknown publisher" notice once.

An installed copy looks for its team's files in its own folder only. Keep the default folder: one made
straight under `C:\` can be changed by other people on the computer. Uninstalling offers a box, not
ticked, to delete the app's data; ticking it removes every town.

It is built only when asked for; a plain `cargo build` does not read [installer.conf.json](installer.conf.json).
Both of these go in `target/installer-tools/`, which git ignores:

- `node/node.exe` and `node/LICENSE` from the official `node-v24.22.3-win-x64.zip` (nodejs.org), checked
  against that release's `SHASUMS256.txt`;
- the packager: `npm install --prefix target/installer-tools --ignore-scripts @tauri-apps/cli@2.13.0`.

Then, in `app/shell`:

```
target/installer-tools/node_modules/.bin/tauri build --config installer.conf.json -- --locked
```

The packager fetches NSIS itself, into `%LOCALAPPDATA%\tauri`; delete that folder afterwards, or move it
under `target/installer-tools/` and back for the next build. It may rewrite `Cargo.toml`; put it back.
The file is `target/release/bundle/nsis/HallWard_<version>_x64-setup.exe`.
