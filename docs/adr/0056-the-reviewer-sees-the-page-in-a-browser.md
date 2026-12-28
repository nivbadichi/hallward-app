# ADR-0056: The reviewer sees the page in a browser

**Status:** Accepted, in build. An independent review of `page-check.js` is still to come.
**Date:** 2026-12-28
**Deciders:** the owner's word that the engine must be able to produce this evidence and that the bar is not lowered; the design is the lead's

## Context

In the first real project the reviewer refused a unit three times. The code was right, but two of its criteria speak of a running page (it opens with a double click and no network; a line disappears once the code has loaded), and the engine gave the reviewer only the output of Node's tests. Building again could never help. The reviewer's own role page forbids a yes from reading code alone.

## Decision

1. **The engine opens the page, and no role does.** `page-check.js` opens the exact version under review by its file address, in every browser it finds and can steer, before `qa` and before `package-check`. It always looks twice: with scripts, and without them.
2. **The reviewer may ask for more, once.** Instead of a verdict it answers with `look`: data with a closed list of acts (type, clear, click, press, read, page, picture, reload) and a few settings (width, zoom, scripts, grey, less motion). The engine carries them out and asks again with what was read. An act that is not on the list is refused with its reason. No text of a role is ever run as a program.
3. **Only what was seen is told.** The engine never writes "passed". A browser that is missing, did not start or cannot be steered is written as not tested, to the reviewer and in the review's page. The brief says that nobody pressed a real double click.
4. **The page is held.** It is a program that an agent wrote. The browser's own sandbox stays on; the profile is made for one check and deleted; steering goes through a pipe; a file is given only from the unit's folder; every other request is refused, no name can be looked up and the proxy does not exist; windows it opens are closed; there is a limit of time. What is read is read from a world apart from the page's scripts.
5. **`programs.js` still starts every program.** It finds the browser at known places and writes every flag itself.

## Considered and not taken

- **Moving such criteria to the end of the project.** The fault would be found late, and the last check had no browser either.
- **Asking the person for pictures.** It hands the client the work of the reviewer.
- **Turning on `web-look.js` (ADR-0055).** It is made for the sites of others and needs a way to the network. It stays off.
- **Letting the reviewer write a script for the page.** A closed list is enough and can be held.

## Consequences

- A review of a page may be two calls to Claude in place of one. They are one run in the records, with their use added up.
- Only Windows places are searched, and only Chrome and Edge are steered. Firefox is always told as not tested. A project whose requirements name it needs somebody to test it there.
- The reviewer reads values and not pictures. The pictures are kept with the evidence for people.
- A fault in the browser itself is outside what any of this can stop.
