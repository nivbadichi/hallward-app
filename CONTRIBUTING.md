# Contributing

HallWard is early and small. Issues are welcome. For anything larger than a small fix, open an issue first, so that no work is wasted.

## Before you start

- What HallWard is and is not: [PRODUCT.md](PRODUCT.md). How it looks: [DESIGN.md](DESIGN.md).
- Why things are the way they are: [the decision records](docs/adr/). The plan and what is left: [the plan](docs/plan/company-app.md).
- You need Node 24, Git, Docker for the tests and, for the Windows app, Rust 1.100 and Microsoft's C++ Build Tools. The engine and the door have no packages to install.

## The rules of the code

- **No packages in the engine or the door.** They run on Node alone.
- **Programs are started in two files only:** `engine/src/body-claude.js` and `engine/src/company/programs.js`. A test holds this.
- **What an agent or another site wrote is data.** It never becomes a command, a path or an instruction.
- **The roles and the process come from the handbook.** Change `docs/handbook/`, then run `node scripts/build-company.mjs`.
- **A decision that others must live with** gets a record in `docs/adr/`, with the next free number.
- **No secrets, personal details or paths of your own computer,** in code, tests, documents or pictures.

## Tests

A fix comes with a test that fails without it.

| What | How |
|---|---|
| Engine and door | `sh scripts/test-in-container.sh`, with Docker running ([why not directly on Windows](docs/adr/0005-tests-run-in-a-sealed-container.md)) |
| The page in a real browser | `node --test engine/test/company/page-check.test.js` on Windows with Chrome or Edge. It starts the Chrome and Edge installed on your computer, without a window. This one file is the exception to the rule above; in the container its browser tests are skipped |
| The Windows app | `node app/company/build.mjs`, then `cargo test --locked` in `app/shell` |
| Scripts and documents | the commands of the job "Gate script" in [the CI file](.github/workflows/ci.yml) |

All of these run on every pull request.

## A change

1. Branch from `main`. One subject to a branch.
2. Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/): `fix(door): ...`, `feat(company): ...`, `docs: ...`.
3. Add a line under "Unreleased" in [CHANGELOG.md](CHANGELOG.md) when a user or a developer would notice the change.
4. Open a pull request that says what changed, why, and how it was checked. Say plainly what was not checked.

By contributing you agree that your work is under the [MIT licence](LICENSE).

A security problem is not reported in an issue: see [SECURITY.md](SECURITY.md).
