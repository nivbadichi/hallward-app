# ADR-0048: The install file carries the team and its own Node

Date: 2026-12-20. Status: accepted (the owner's yes to the Node download).

## Context

The app starts its team from `door/` and `engine/` with Node on the computer (ADR-0039 left packing
open). An installer holding only the program would open a window that cannot start a team.

## Decision

1. The install file carries `door/` (bin, src), `engine/` (bin, src, gatekeeper, sample-town) and
   the official Windows `node.exe` with its licence, laid out beside the program. No tests are carried.
2. The core uses `node\node.exe` beside those files when it is there, and the computer's Node when it is not.
3. The install is for the current user, unsigned. Signing costs money and is not done.
4. An installed copy (its uninstaller beside it) looks for the team's files in its own folder only.
   Uninstalling offers to delete the app's data, towns included; the box is not ticked.
5. The packaging settings live in `app/shell/installer.conf.json`, so an ordinary build needs no download.

## Consequences

- The install file grows by Node's size.
- Node is updated only by building a new install file.
- Before the file is published: the sample town it carries must be checked for personal details.
