# Security

## Reporting a problem

Please do not write the details of a security problem in a public issue.

- If the [Security tab](https://github.com/nivbadichi/hallward-app/security) shows **Report a vulnerability**, use it. The report is private.
- If it does not, open an issue that says only that you have a security report and asks for a private way to send it. Leave out what the
  problem is and how it is used.

Say which version or commit it is, what can happen, and the steps that show it. This is a small project with no promised time of answer.

## Versions

Fixes are made on `main`. Older releases are not mended. The company app has not been released yet; the last release, 0.3.1, is the previous version.

## What to know when you run it

- HallWard runs on your computer, and its work is done by Claude under your own account. What it reads is sent there.
- Its door listens on this computer only (`127.0.0.1`) and asks for a token.
- The roles get no shell. The engine runs the tests, Git and the browser, with arguments it builds itself.
- These limits are rules in the program and not a wall around it. What each one does not stop is written down:
  [building and tests](docs/adr/0053-building-roles-write-source-inside-their-own-project.md),
  [the window and the door](docs/adr/0054-the-window-opens-the-company.md),
  [reading public sites](docs/adr/0055-the-company-reads-public-sites-before-it-asks.md),
  [the page in a browser](docs/adr/0056-the-reviewer-sees-the-page-in-a-browser.md).
- The check of a page in a browser has known open faults, listed at the end of its page above. It is not in a release.
- The installer is not signed.
