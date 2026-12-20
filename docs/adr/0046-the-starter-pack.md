# ADR-0046: The starter pack

**Status:** Accepted (built; the page was not walked in a window, see DESIGN.md 0.7)
**Date:** 2026-12-13
**Deciders:** the owner ("Yes to the starter pack as shown on your 3 screens: build it."); the choices below are the lead's and the writer's, and the owner may overrule any of them

## Context

A new person should start with beginner gear, as in a game: each agent in hand with a little, more that opens by use, safe settings already set and shown, and a few small jobs to start on. The owner approved three screens: an agent's card with its gear, starter jobs where the first start ends, and the safe settings.
Precedents used: Slay the Spire (a fixed starting kit, unlocks by play and never lost), Cities: Skylines II (the basic tier open, milestones open more, with progress shown), Lindy (templates by use, one click each), Linear (optional steps skippable, defaults changed in one place), flutter doctor (one status row per item).
Nothing here is copied: the idea and the structure only.

## Decisions

1. **One read, from the engine.** `engine/src/starter-pack.js` makes the gear, the safe settings and the starter jobs from the town's own parts; the door serves it as `GET /starter` and the app's closed list of reads names it (`starter`). The page holds no rule of its own in a town.
2. **Gear is each agent's own first four skills,** read from the agent record, in the record's order. The first two are in hand. The third opens after three finished jobs of that agent, the fourth after a week in the town (whole days since the first change in the town's log). An agent with fewer than four skills has fewer slots. No skill is invented; the words for a skill (a name and one line) are the page's, and a skill with no words there shows under its own id.
3. **Opening is free, by use only, and never undone.** The counts only grow, and the page also keeps the slots it has seen open (on this computer, for the town it was made over; a list made over another town is not used, and while the app's town has no name yet no list is read or written), so a count that falls never closes one. What is shown is progress ("1 of 3 jobs", "Day 2 of 7"), moving after jobs. **The slots are shown, not enforced:** the engine lets an agent use any skill in its record at any time. The lock is the pack's own, a way to show a beginner a few things first. The foot line claims only what is true: it opens by use, never by money, and nothing opened is taken away.
4. **The safe settings are only what the town holds.** The daily limit is read from the town's settings. "Sending and posting: Ask first" is read from the engine's table of job kinds (the guard parks that kind until the owner says yes). "Deleting" and "Moving money" are "Never": they are not job kinds at all (`NEVER_KINDS`). The brief's "Deleting: ask first" would not be true, so deleting is shown as never. Left out, because the town holds nothing behind them: **"Folders the team may read"** (a run on the person's own computer may look anywhere its guard passes, and writes only in its own folder) and **"Quiet hours"** (the sample town has none set). Amber marks only a row the owner's yes decides: "Ask first" for sending and posting, and "Not set" for the daily limit (nothing runs until the owner sets one). A "never" is never amber.
5. **Starter jobs are sentences to the lead.** One row for each agent the town has. Start hands the row's own sentence to the town as a typed sentence goes (one key, saved before it is sent), so the practice path does it and nothing real runs. No sentence asks for a send, a post or a publish (that kind of job needs a yes, and Pippa's "draft one post" would have made one), and a test proves it against the door's own script.
6. **Where it sits in the first start.** Stage 8 now opens with the safe settings ("These are set already."), then "Looks right", then "Pick one to start." with the rows and the quiet "Later, take me to my town". The nine stages and their order are unchanged. The old box ("Your sentence") stays only for a sentence whose answer was lost, so it still goes again under its own key. In a browser with no town, stage 8 shows the stand-in's own rows (the agents who joined) and the rule rows; the daily limit is the one the person set in stage 6.
7. **Motion.** One moment: a slot that has just opened gets a 420 ms settle with a green ring when the card is opened, and is said to a screen reader once. With reduced motion there is none; the tag still says "Open, new".

## Consequences

- A fresh town shows "Not set" for its daily limit until stage 6 sets it (in the first start it is already set when this screen shows).
- The Start rows do not ask for a note or a folder: a job with no input is what the practice path can do. A real run (switched off in every build) would ask the agent for what it needs.
- Every starter job is done by Douglas on the practice path (one sentence to the lead, one answer job for him). A specialist's unlock count ("0 of 3 jobs") therefore does not move from her own starter row. This is left as it is and is a question for the owner.
- The page marks a slot "new" only after its first look: on the first look on a computer, every slot already open for the whole team is the baseline, and a town that has not answered sets none.
- Not decided here: enforcing locks in the engine; quiet hours as a default of a new town; a folder to read as a setting.
