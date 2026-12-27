# ADR-0054: The window opens the company and not a town

**Status:** Accepted, in build
**Date:** 2026-12-27
**Deciders:** the owner's ruling of 2026-12-27 that the app itself is the company (ADR-0052); the design here is the lead's

## Context

- The window used to open a sample town and could ask for a town's things. The company (ADR-0052) has projects, documents and gates, and a town has no place for them.
- What held the town's window still has to hold: the door listens on this computer only and asks for its token, the page never sees the token, and an important yes is signed by the app itself.
- A finished result has to be looked at. Showing pages written by agents inside the app's own window, or from the door, would put them next to the token and the company's data.
- The app has to be tried on a computer where the real one is installed, without touching its data.

## Decision

1. **One door, two settings.** The door is opened for a town or, with `--company`, for the company, never both. For the company it needs the token handed in, listens on `127.0.0.1` only, has only the `/company` addresses and the line of changes, and never loads the town's addresses. A town's door never loads the company. The door still starts no program: the engine does.
2. **A closed list.** The page may ask the core for six things: `company_read` (the company, a project, a document), `company_send` (twelve named requests with a JSON object as body), `gate_decide`, `open_result`, `line_open` and `plan_status`. The core checks names, ids, paths and sizes before anything is sent. The opening form may be 8 MB, because it carries files; everything else 32 KB. The town's operations and the key window are no longer granted.
3. **An answer at a gate is signed.** All five decisions need a slip from the door that names the gate, the decision, the project, the seat and the sha256 of the exact words. It is good once and for two minutes. The core checks that the slip says exactly what the person pressed, computing the hash itself, and signs it with the app's own key. A gate's slip has its own first line, so it can never pass for a question's.
4. **A test seat is marked.** Only a door opened with `--test-seat` also takes a decision with no slip at all, and records it as a test's. Half a slip or a wrong signature is refused there too.
5. **A result opens in the person's own browser,** from a second listener that holds no token and changes nothing. It serves one project's release, or its accepted work, read only, under an address that cannot be guessed. A file is served only when its real place on the disk is exactly the one asked for, so links, short names and other spellings lead nowhere. Names that begin with a dot and the company's own papers are never served. The page policy blocks requests to other servers and the sending of forms; a page can still lead the browser to an outside address, like any link. The core opens an address only when it is a plain one on `127.0.0.1` and not the door's.
6. **Old towns are left alone.** The app names their folder to the engine, which copies them. It makes no sample town and writes nothing there.
7. **A test build keeps to its own folder.** In a debug build, `HALLWARD_TEST_BASE` (an absolute path) replaces the app's data folder, for the team and for the page viewer, and the window, its class and the one-copy name are its own. A wrong value stops the start; it never falls back to the real folder. `HALLWARD_TEST_SEAT=1` adds the test seat and needs the folder. A release build looks at neither.

## Considered and not taken

- **Showing the result in a frame in the window.** The page policy refuses every frame, and loosening it for pages that agents wrote is the wrong place to begin.
- **Serving the result from the door.** One mistake there would put an agent's page beside the token.
- **A yes without a slip for hold or kill.** They are hard to take back, so all five are held the same way.

## Consequences

- The window opens even when Claude is not signed in: what was made can be read, and the page says what is missing.
- A signature shows that the app's window gave the answer. It does not prove that a person pressed: whatever can press in the window can decide (as in ADR-0039). A press in a test build's window is signed too, and so is recorded as a person's.
- A result can load nothing from the network, so one that needs an outside service shows without it. A link in it can still lead out of the browser page when it is pressed.
- The code for a town, the key window and the gatekeeper stays in the tree, held by its tests and reached by nothing the page can ask. It can go with the town engine.
