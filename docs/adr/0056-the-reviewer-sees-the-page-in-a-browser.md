# ADR-0056: The reviewer sees the page in a browser

**Status:** Accepted, in build, **not safe enough to release**. A second attack by a checker who did not write it found faults that are still open (see the end). Points 3 and 4 below say what is meant to hold, not what has been proven.
**Date:** 2026-12-28
**Deciders:** the owner's word that the engine must be able to produce this evidence and that the bar is not lowered; the design is the lead's

## Context

A unit could be right and still never pass: some criteria speak of a running page (it opens with a double click and no network; a line disappears once the code has loaded), and the engine gave the reviewer only the output of Node's tests. Building again could never help. The reviewer's own role page forbids a yes from reading code alone.

## Decision

1. **The engine opens the page, and no role does.** `page-check.js` opens the exact version under review by its file address, in every browser it finds and can steer, before `qa` and before `package-check`. It always looks twice: with scripts, and without them.
2. **The reviewer may ask for more, once.** Instead of a verdict it answers with `look`: data with a closed list of acts (type, clear, click, press, read, page, picture, reload) and a few settings (width, zoom, scripts, grey, less motion). The engine carries them out and asks again with what was read. An act that is not on the list is refused with its reason. No text of a role is ever run as a program.
3. **Only what was seen is told.** The engine never writes "passed". A browser that is missing, did not start or cannot be steered is written as not tested, and one that stopped on the way as tested only in part, to the reviewer and in the review's page. These words come first and are never cut. The brief says that nobody pressed a real double click.
4. **The page is held.** It is a program that an agent wrote. The browser's own sandbox stays on; the profile is made for one check and deleted; steering goes through a pipe; a file is given only from the unit's folder; every other request is refused, no name can be looked up and the proxy does not exist; frames with a process of their own go through the same hands; a window it opens is closed before it loads anything; an address is judged before the disk is asked, so the name of another computer is never looked up; there is a limit of time, and a stop of the project stops the look. What is read is read from a world apart from the page's scripts.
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
- If the engine itself is killed in the middle, the browser ends, but its profile stays until a later check, an hour on or more.
- A fault in the browser itself is outside what any of this can stop.

## Entries left in Alt+Tab

Edge hands its tabs to Windows for Alt+Tab, also when it runs without a window. The entries belong to Explorer, so they stayed after Edge had
ended: empty tiles with the title of the page, until Explorer started again. On GitHub's Windows machine every way of ending a check left some,
and Chrome left none. Edge is now started with the feature `msWindowTabManagerPublic` off, and none is left, also when Edge or the engine is ended by force.
The name of that feature is not documented by Microsoft and may change; the test compares with a start without the flag, so it fails when the comparison no longer proves anything.

## What the first attack found

A page could make the computer call another one through a file address (`file://name/...`), by a picture and by a new window; a browser that hung was written as opened; a very long title could push the words about the other browsers out of the text. Each is mended and has a test. Service workers, and files or network from inside a new window, were tried and prove nothing, since they failed without the protection too.

## What the second attack found: open

On 2026-12-29 a checker who did not write the code attacked it again on GitHub's Windows machine, against a control without the protection, with
Chrome 159 and Edge 159. The answer was **not clean**. Nothing below is mended yet:

- **Network.** Web addresses were held wherever the control could reach them. A page can still make the computer call another one through a file address.
- **Files.** Nothing outside the product's folder was read, except through a hard link inside it. Links inside the folder can lead to a call to another computer.
- **Hanging.** A page can keep the whole engine busy, so that the limit of time comes late or, in the worst cases, had not come after three minutes.
- **Size.** The words stay short and true, but the pictures of one check have no limit of size.
- **Stop.** A stop or a hold of the project does not always keep the next browser from starting, and a stop at one moment of the check is lost.
- **Left behind.** After the engine is killed the profile stays until a later check, as said above. In one run of four a temporary folder of the browser stayed too.
- **Data.** Two odd shapes of a request are not refused cleanly. None of them ran as a program.

The browser's own sandbox was on and held. Some ways could not be judged, because they did not work without the protection either; starting another
program from a page is one of them. Until this is mended and attacked again, the check should open only pages whose maker is trusted.
