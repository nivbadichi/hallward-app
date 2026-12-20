# ADR-0005: Tests run in a sealed container

**Status:** Accepted
**Date:** 2026-11-26
**Deciders:** the owner (plan approved 2026-11-26, slice 0)

Number 0004 is taken by the customer-platform decision on the branch `docs/sdlc-foundation`.

## Context

- On the owner's Windows computer `npm test` must never be run. `gateway/runner.js` starts its
  stand-in for Claude through a shell on Windows, and `test/runner.test.js` hands it a `.js`
  file as the program, so Windows opens that file in the editor again and again and the run hangs.
- The redesign (a new engine, built in thin slices) needs every slice proven the same way on any
  machine, with no Claude and no network, at no cost.
- CI already runs the suite on Linux with Node 24.

## Decision

All tests run inside one container image, defined in `docker/test.Dockerfile`:

- the official Node image at an exact version (`node:24.22.3-bookworm-slim`);
- the ordinary `node` user, never root;
- dependencies fetched once at build time from the lock file, with install scripts off;
- at test time: no network, a read-only file system with a scratch `/tmp`, all extra powers dropped;
- only `gateway/` enters the image; `memory/`, secrets and logs never do (`.dockerignore`
  starts from "nothing" and then allows).

One command runs it: `sh scripts/test-in-container.sh`.

## Options considered

| Option | Result |
|---|---|
| Run on Windows after fixing the runner | The fix itself needs a safe place to be proven first |
| Run only in CI | Slow feedback, and a push for every try |
| WSL without a container | Works, but is not sealed and not the same as CI |
| **A sealed container** | The same everywhere, no network, nothing of the computer inside |

## Consequences

- Docker Desktop must be running on the owner's computer to test.
- The image is never pushed to a registry.
- The Windows fault in the runner stays until slice 3b fixes it; the container makes it harmless.
- The time zone is set on purpose in the image (`Europe/Athens`), so a test that depends on the
  clock behaves the same on every machine.

## Undo

Delete `docker/`, `.dockerignore`, `scripts/test-in-container.sh` and this record. Nothing else depends on them.

## Proven (2026-11-26)

`sh scripts/test-in-container.sh` on the owner's Windows computer, Docker 29.9.3: `tests 37, pass 37, fail 0`.
The 4 runner tests, which cannot run on Windows, pass here. Inside the running container: the user is `node`,
a name lookup fails (no network), writing under `/work` is refused (read-only), and `/work` holds only `gateway`.

Two things had to be made right for that, and both are part of this decision:

- The tests work on a throwaway copy under `/tmp`, because one test marks its stand-in program as runnable
  and the image itself is read-only.
- Files that Linux starts by their first line (`gateway/test/fake-claude.js`, `gateway/ops/*`, `*.sh`) keep
  Linux line ends on every machine (`.gitattributes`). With Windows line ends the stand-in never started and
  the 4 runner tests failed.
