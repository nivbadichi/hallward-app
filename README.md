# HallWard

A software company that runs on your own computer. You open a project and say what you need. The company asks questions,
writes a specification, builds after you approve it, checks its own work and hands you the result. It is for people who need
small software made and do not write code. Douglas is the one who
speaks with you; everyone else is a role.

> **Early.** The company app in this repository is not released yet. The [download page](https://github.com/nivbadichi/hallward-app/releases/latest)
> still offers the previous version, 0.3.1, which works differently. To try the company app, build it from source.
>
> **Not proven yet:** no product has been built from the first question to the delivery with real Claude. Real projects have
> reached the building of their parts; the rest of the way was tested only with stand-ins. The check of a page in a browser has
> [open security faults](docs/adr/0056-the-reviewer-sees-the-page-in-a-browser.md#what-the-second-attack-found-open). Where it stands:
> [the plan](docs/plan/company-app.md#13-status-2026-12-28).

- Quick start: [English](docs/quick-start.md), [Hebrew](docs/quick-start.he.md)
- User manual: [English](docs/manual/en.md), [Hebrew](docs/manual/he.md)
- The screens one by one, in Hebrew: [tour](docs/tour/README.md)

## What you need

- Windows.
- Claude Code, installed and signed in to your own Claude plan. All work runs through it.
- Git. HallWard does not install it.
- Chrome or Edge, so that the company can try a page it built. Without them it says that the page was not tested in a browser.
  Firefox is never tested.

The installer carries its own Node. It is not signed, so Windows may warn about an unknown publisher: choose More info,
then Run anyway.

## How it works

1. You open a project: the need in your own words, with links and files if you have them.
2. The company asks in rounds, then shows you what it understood. You correct it until it is right.
3. It writes the requirements and a plan, and waits for your approval.
4. It builds one part at a time. Another role writes the tests, and others review the code, the use and the security. A page is
   opened in a real browser for the one who reviews its use.
5. You accept the result and it is released to a folder on your computer. Nothing is published to the internet.

It is made first for small web projects. Larger ones follow the same steps.

## What is here

| Folder | What it is |
|---|---|
| `app/company/` | The screens and their words, in Hebrew and in English ([design notes](app/company/DESIGN-NOTES.md)) |
| `app/shell/` | The Windows app around them ([guide](app/shell/README.md)) |
| `door/` | The one small program that listens, on your computer only ([guide](door/README.md)) |
| `engine/src/company/` | The company: projects, stages, approvals, roles, the build |
| `engine/`, `app/design/` | Also hold the previous version, a town of agents, replaced by [ADR-0052](docs/adr/0052-the-app-is-a-company-with-projects.md) ([guide](engine/README.md)) |
| `docs/handbook/` | How the company works, in Hebrew. The roles and the process are compiled from it |
| `docs/adr/` | Why things are the way they are ([list](docs/adr/README.md)) |
| `docs/plan/`, `docs/history/` | The plan and where it stands; what came before |
| `agents/`, `skills/` | The roles as files for Claude Code, made from the handbook |
| `scripts/`, `docker/` | The checks of the repository and the sealed container for the tests |

## Build it on Windows

You need Rust 1.100, Microsoft's C++ Build Tools and Node 24. From the repository root, build the page, then the app:

    node app/company/build.mjs
    cd app/shell
    cargo build --release --locked

[The install file](app/shell/README.md#the-install-file) shows how to make an installer.

## Run the tests

With Docker running: `sh scripts/test-in-container.sh` for the engine and the door (never run them directly on Windows),
and `cargo test --locked` in `app/shell` for the app, after `node app/company/build.mjs` was run once. The one exception, and the rules of a change, are in [CONTRIBUTING.md](CONTRIBUTING.md).

## Privacy and use of Claude

Your projects stay on your computer. What the company reads is sent to Claude under your own account, and the sites you
attach are visited from your computer. When there is no example to read, up to three general web searches may be made, and up to
three sites found are visited the same way.

HallWard counts no money. It watches how much of your Claude plan is used and starts nothing new above the line you set.
The limits on what the company's runs may do are rules in the program, not a wall around it.

## Contributing and security

[How to contribute](CONTRIBUTING.md). [How to report a security problem](SECURITY.md). [What changed](CHANGELOG.md).

## Licence

[MIT](LICENSE). Bundled art and libraries of the previous version keep their own licences, beside them under
`app/design/vendor/`.
