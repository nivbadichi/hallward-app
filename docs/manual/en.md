# HallWard user manual

HallWard is a software company that runs on your computer. You open a project and say what you need. The company asks
questions, writes a specification, builds after you approve it, checks its own work and hands you the result. You do not
need to know how software is built.

Hebrew: [he.md](he.md). The short version: [quick start](../quick-start.md).

This manual describes the company version, which is not released yet. The installer on the download page, 0.3.1, is still
the previous version and looks different.

## Before you start

You need four things on a Windows computer:

- **HallWard.** Windows may warn about an unknown publisher, because the installer is not signed. Choose More info, then
  Run anyway. Keep the folder the installer suggests.
- **Claude Code, installed and signed in to your own Claude plan.** HallWard works through it. It never sees your sign-in
  and does not install Claude for you.
- **Chrome or Edge,** so that a page the company built can be tried in a browser. Without them it is written as not tested.
- **Git.** The company keeps every version of your project in Git. HallWard does not install it, and the first screen
  does not check for it. If it is missing, **Start the project** is refused with a message that says so. Install Git, open
  HallWard again and start the project. What you wrote is kept.

The first time HallWard opens it takes you through three steps: Claude on this computer, your language and name, and your
first project. If Claude was not found or is not signed in, fix that and press **Check again**.

Keep HallWard open while you want work to go on. Closing the window stops the team. Nothing finished is lost: work that
was cut in the middle starts again the next time you open the app. HallWard does not send Windows notifications, so look
at the Projects screen to see what is waiting for you.

## Opening a project

Press **Start a new project** and fill in what you know:

- **What you need built:** a website, a system or app in the browser, a phone app, a connection or automation, data or
  AI. "Not sure" is a fine answer.
- **What you need, in your own words.** This is the only text you must write. It is kept exactly as you wrote it.
- **Who it is for, what already exists, and a date that matters.** All optional.
- **Links:** up to 10 sites you like, or a site you already have.
- **Files:** up to 5, together no more than 5 MB. Pictures, PDF, Word, text or tables.

What you type is kept on this computer until you press **Start the project**. The company then decides whether it can take
the project. If it cannot, the project says "Not accepted".

HallWard is made first for small web projects. Larger ones follow the same steps.

## The question rounds

The company asks in rounds, up to five questions each. A small project has at least two rounds, a larger one three or
four, and there are never more than six.

Each question says why it is asked and offers choices, usually with a recommendation. You can:

- choose an answer, write your own, or both
- press **I don't know, recommend for me**. The company chooses and shows its choice later as an assumption you can correct
- press **Save and come back later**

You can change an answer on the **Specification** tab. **What would change?** shows what the new answer touches before you
decide. A changed answer means you will be asked to confirm the summary again. After the specification is approved, the
change is recorded as a request for a change.

## The summary you confirm

When the company knows enough it shows **This is what we understood**. Read it slowly. A mistake is cheapest to fix here.

- **You got it right** confirms the summary and also the assumptions listed under it.
- **Something needs fixing** opens a box for your words. You get a new version to read, as many times as needed.

Only then does the company write the full requirements. Nothing is built before you approve them.

## Example sites

You can add links when you open the project, or later with **Add a link**, until the plan is approved. If you add a link
while the requirements are being written, the approval that was waiting is withdrawn and you confirm the summary again.

HallWard reads up to five pages of each site, and its style files. It only reads. It does not sign in, fill in forms, or
run the site's scripts, and it respects a site that asks not to be read. If a site cannot be read, HallWard says why and
the project goes on.

The **Examples** tab shows what was read and what the company suggests: take, change or leave out. Press **Correct** on
any point you disagree with.

The look of a site is read from its code. HallWard does not take pictures of the site. An example is inspiration only.
The company is told not to copy text, pictures or design, and a part that repeats a long run of words from a page it read
is not accepted.

If you gave no example that could be read, the company may search the web, up to three searches with general words only, and read up to
three sites it finds.

## Approvals and the five answers

The company stops at fixed points and waits for you:

| Approval | What you approve |
|---|---|
| The specification | What will be built |
| The plan and its size | How much work it is |
| The design | How it will look and be built |
| Accepting the result | That what was built is what you asked for |
| Delivery | That the project can be handed over |

In a small project some of these are asked together. An approval reaches you only after the company's own checks passed.
The screen shows what was checked, the documents behind it and a recommendation.

You have five answers:

| Answer | What happens |
|---|---|
| **Approve** | The company goes on to the next step. |
| **Approve with a change** | You write the change. The company makes it and asks you for the same approval again, with the new version. |
| **Send back for a fix** | You write what is wrong. The company fixes it and asks again. |
| **Put on hold** | Nothing moves until you press **Continue the project**. Then the same approval is asked again. |
| **Stop the project** | HallWard asks once more. Then the project closes for good. Its documents and files are kept. |

## Following the build

The project page shows where the work is, why, and what comes next. While parts are being built you see each part, its
tests and its three checks: code reading, use check and security check. Whoever builds a part never checks it.

One part is built at a time. A part that fails a check goes back for a fix. If it still fails, or a step fails three
times, the company stops and asks you or puts the project on hold. It does not go on trying without end.

Projects are built only with what your computer and browser already have. The company does not install packages from the
internet for them. A website is tried in the Chrome and Edge of your computer, with no window. A browser that is not there is
written as not tested, and so is Firefox, always: the company cannot try a page in it.

## Getting the result

After the last approval the project says **The product is ready**. A website or browser app opens with **Open the
product**, in your own browser. The same button is there when you are asked to accept the result, so you can
try it before you decide. Other kinds of project are files in the project's folder.

You receive six things: the product, setup instructions, how to control it, a user guide, maintenance and support, and
the handover. The written ones are under **Documents**.

The result is on this computer. HallWard does not publish it to the internet.

## Pausing, and how much of Claude it uses

Work uses your own Claude plan. The **Usage** screen shows how much of the last five hours and of this week is used.

- **Where to stop** sets a line from 50% to 95%. It starts at 90%. When usage reaches the line no new work starts. What
  already started finishes. Work goes on by itself when usage resets.
- If Claude does not say how much was used, HallWard goes on working, and the screen says so.
- Each project also has a share of a five-hour window, 40%. When it is used up the company asks whether to go on. The
  share cannot be changed in the app yet.
- **Put the project on hold** stops one project now, also in the middle of a step.

HallWard counts no money. What your plan costs is between you and Claude.

## Asking for a change

On the project page, under **Talk with Douglas**, choose **Request a change** and write it. Before you are asked to accept
the result, the company asks about each change: **Add it now** or **Leave it for another time**.

After the result was accepted a change is refused and not recorded. Open a new project for it.

A plain message to Douglas is kept with the project and given to the roles that work after it, but nobody answers it. To steer the work use the question
rounds, the approvals or a change request.

## Backup and restore

**HallWard does not back up your projects.** Do it yourself:

1. Close HallWard.
2. Copy this whole folder to another disk:

   ```
   %LOCALAPPDATA%\app.hallward.desktop\company
   ```

To restore, close HallWard, put the copied folder back in exactly the same place, and open HallWard. There is no restore
button. Use the same version of HallWard or a newer one; an older one refuses data from a newer one.

If you have data from the previous version, HallWard copies that by itself. See the next part.

## Data from the previous version

Earlier versions of HallWard kept their data in "towns". When the app starts it copies them into the `backups` folder
inside the company folder, checks every file of the copy, and leaves the original as it was. **Settings** shows when the
copy was made.

Old towns do not become projects, and this version does not open them.

## What leaves your computer

- **What the company reads goes to Claude,** under your own account: your words, your files, and the project itself. How
  Claude treats it depends on your plan and its settings.
- **The sites you attach, and up to three that the company finds, are visited from this computer,** so they see its internet address, as with any visit.
- **A web search,** up to three, may be made if no example could be read. It carries general words. A search holding your
  name, email, phone or address is refused.

HallWard has no server of its own and collects nothing about you. Projects, documents and settings stay on this computer.

The programs the company writes are tested on your computer. The limits on what they may touch, and on reaching the
network, are rules and not a wall.

## Updates and support

HallWard does not update itself. Download a new version from the
[releases page](https://github.com/nivbadichi/hallward-app/releases) and install it over the old one. Your projects stay.
Make a copy of the company folder first.

For help or to report a fault, open an [issue](https://github.com/nivbadichi/hallward-app/issues). Issues are public, so
leave out personal details.

| You see | What to do |
|---|---|
| We didn't find Claude on this computer | Install Claude Code, then press **Check again** |
| We found Claude, but it isn't signed in | Sign in inside Claude, then press **Check again** |
| Starting a project is refused because Git is missing | Install Git, open HallWard again and press **Start the project** |
| Usage has reached the line | Wait for the reset, or raise the line in **Usage** |
| No connection to the engine | Close HallWard and open it again |

## Removing HallWard

Remove it from Windows settings, like any other app. The remover offers a box to delete the app's data, which is not
ticked. **If you tick it, every project is deleted.** If you leave it, your projects stay in the company folder.

Claude and Git stay on the computer. Remove them yourself if you do not need them.
