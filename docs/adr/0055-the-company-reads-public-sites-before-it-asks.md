# ADR-0055: The company reads public sites before it asks, and the engine does the reading

**Status:** Accepted, in build
**Date:** 2026-12-27
**Deciders:** the owner (references are read and the web is searched before the questions; the design is read too); the way it is done is the lead's

## Context

- A client points at sites they like. Asking about things a site already answers wastes their time.
- An address may lead into the client's own computer or network, and a page may hold words written to steer an agent.
- The person cannot judge either danger, so the engine must.

## Decision

1. The engine reads, in `web-read.js`. No agent is given a tool that opens addresses.
2. Every address is checked before a connection, after it, and on every redirect. The connection goes to the address that was checked, not to the name.
3. At most 5 pages of one site and 12 style sheets. Plain GET. No cookies, sign-in, referrer, forms or scripts; no fonts or pictures. A style sheet may stand on another public host and goes through the same checks.
4. `robots.txt` is respected. A missing file (404) means no wishes; one the site refuses to show (401, 403, 429) or cannot show (5xx) is taken as a no. This is stricter than RFC 9309 asks for 401 and 403. 401, 403 and 429 on a page end the attempt.
5. A failure is a status with a reason in Hebrew and English. It never stops the project.
6. Page text goes to one run that has no tools, behind a fence that is new each time and with a mark on every line. Only its checked record goes further.
7. `design-read.js` reads the design from the code. Only numbers, colours, words of CSS and names of known typefaces leave it (any other typeface is told as "other typeface"), so a style sheet cannot pass on a sentence.
8. A unit that holds 12 or more words in a row from a page that was read is not merged.

## Threats

| Threat | What stands in the way | What is left |
|---|---|---|
| An address of this computer, the home network or a cloud's inner service | Closed list for IPv4, open list for IPv6, closed names, ports 80 and 443 only, odd spellings brought to one form, this computer's own networks | A router reached through its public address; a network translating IPv6 with a prefix of its own |
| A name that leads to a public and a private address, or changes its mind (DNS rebinding) | All addresses must be public; connection to the checked address; the far end is checked again | None known |
| A redirect inside, or to `file:` | The whole check at each of at most 5 steps; https never goes back to http | None known |
| Endless, slow or swollen answers | 1 MB a page after unpacking, 512 KB a sheet, 2 MB of sheets, 32 KB of headers, 10 s a page, 40 s a link | A large ordinary page is refused as too big |
| A false site | The certificate is always verified; no environment value switches that off | Certificates this computer was told to trust, for example by an office filter |
| A link that does something | GET only; links with a question mark, a file ending or a word of action are left alone | A site that acts on an ordinary-looking address |
| Instructions in a page | The text is quoted data for a run with no tools; hidden characters and hidden elements are dropped; the record has a fixed shape | A run may still be swayed in what it writes. The record holds words only, is quoted again, and the person sees and can correct it |
| Instructions in a style sheet | Strict patterns; unknown names, of typefaces too, are replaced by ours | None known |
| Words like `@path` that would attach a file to a run | A space after every @ in quoted and client text. One real run of our own arguments on 2026-12-27 did not attach a file even without the space | A later version of Claude may behave differently; the space stays |
| Client details in a search | No search at all until the client's real name is known. `searchTermsAllowed` refuses that name, e-mail and its domain, phone, long numbers, their addresses, what looks like a street and a house, more than 12 words | A second person's name written in the opening, a street with no number, a number before a street with no word for street, details in other words, a misspelt name |
| Copying another site | Briefs, review, and the check of 12 words | Close rewording, and a copied look |

## Privacy, in the words the person sees

Addresses you give are opened from your own computer, so the site sees your computer's address, as in any visit. Searches never carry your personal details.

## The test seam

Tests replace the name service and the bare connection with functions passed in code. Settings, the environment and the door cannot carry a function, and the replaced connection is still given only checked addresses and is checked again afterwards. No option allows a local address.

## The browser: written, and off

Pictures of a page need a browser that runs the page's scripts, a far larger opening than reading text. `web-look.js` holds that browser, and a constant in the file keeps it off. No setting, environment value, option or route opens it. While it is off the screen says that the look was not seen.

What holds it: the Edge already on the computer, with its own sandbox on; a profile made for one look and deleted after it; steering through a pipe, so there is no port to speak to; every request, to this computer too, through our own proxy, which applies the address rules above and connects only to a checked address; no name lookup by the browser itself; no QUIC, and WebRTC only through the proxy; no downloads, no permission prompts; 45 seconds and 40 MB in all. Only the program that was started is ever stopped.

Tested with a real Edge against a local server: fetch, pictures, beacons, frames, workers, pop-ups, WebSocket, WebRTC and WebTransport to this computer, private addresses, a redirect inside, `file:`, a download, a dialog, endless loading, too many bytes, and a script that never ends. With the proxy taken out of the way the same traps are reached, so the tests can see a failure.

Before it may be turned on:

- An independent review of `web-look.js`. Until then it lies in `engine/not-shipped/`, outside the product and its installer.
- **Edge speaks for itself.** Even with every flag it calls services of its maker. Those seen are refused by name, but the list cannot be known to be whole, and whether a new profile would take on the Windows account is not known.
- WebRTC towards other computers of the home network was not tried, only towards this one.
- A real https site through the proxy was not tried.
- `robots.txt` is not asked by the browser. It may only be given a page that `readSite` has read.
- A fault in the browser itself is outside what any of this can stop.

## Considered and not taken

- **Agents with WebFetch.** The address, the redirects and the size would be out of the engine's hands, and page text would reach a run that has tools.
- **A headless browser as the reader in this version.** See above.
- **An outside reading service.** The client's addresses would go to another company.
- **A parser package.** The engine has no dependencies; a small reader of our own is enough for text.

## Consequences

- Pages built only by scripts give little or no text. The reason says so.
- Very large pages are refused rather than read in part.
- The look is not seen. Design is known from code alone, and values that depend on the page are marked `inferred`.
