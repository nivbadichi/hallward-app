# HallWard

A small town of seven agents that works for one person. You tell the lead what you want in one sentence, watch the team in the town, answer when something needs your yes, and see what the day cost.

![The HallWard town](docs/pictures/town.png)

> **Early.** The Windows app runs, starts its team and walks you through getting started. With Claude Code installed and signed in to a Claude plan, a job you give the lead runs on your own plan, within $1 a run and your daily limit; without it the team answers with stand-ins and nothing is spent.

A full tour of every screen, in Hebrew with pictures: [docs/tour](docs/tour/README.md).

## Download

[HallWard for Windows](https://github.com/nivbadichi/hallward-app/releases/latest). One installer, nothing else needed. It is not signed, so Windows may warn about an unknown publisher: choose More info, then Run anyway.

## What is here

| Folder | What it is |
|---|---|
| `app/` | The desktop app: the pages and the small native shell ([guide](app/shell/README.md)) |
| `engine/` | Agents as checked records, the operations on a town, jobs, the daily limit ([guide](engine/README.md)) |
| `door/` | The one small program that listens, on your computer only ([guide](door/README.md)) |
| `docs/adr/` | Why things are the way they are |

## Build it on Windows

You need Rust 1.100 and Node 24. In `app/shell`, `cargo build --release --locked` builds the app; [the install file](app/shell/README.md#the-install-file) section shows how to make an installer that carries Node, so the computer you install on needs nothing else.

## Run the tests

With Docker running: `sh scripts/test-in-container.sh` for the engine and the door (never run them directly on Windows), and `cargo test --locked` in `app/shell` for the app.

## Money and privacy

Your town and its data stay on your computer. Real runs use your own Claude plan under a daily limit you set.

## Licence

[MIT](LICENSE). Bundled art and libraries keep their own licences, beside them under `app/design/vendor/`.
