# ADR-0037: A desktop app, a door beside the engine, and a private way between them

**Status:** Accepted in direction (the owner's rulings below); not built
**Date:** 2026-12-02
**Deciders:** the owner's rulings (his words: "the desktop app is the users interface with the town. of course, for the town to live always it needs to sit on a server"; on how the app reaches the server: "whatever you recommend, as long as it doesnt compromise the eco systems features"); the design is the lead's

## Context

- The engine is built and proven with stand-ins (ADR-0018 to ADR-0036). It is used by typing
  commands. It listens to no network and has no outside packages.
- The plan left the town's screen for "its own plan". The owner ruled that the screen is a
  desktop app, that the town lives on a server so it is always on, and that the whole is to be
  designed as one product: the app, what it talks to, the engine, the data and the server.
- His requirements for the first version (2026-12-02): a new project in one sentence; the seven
  agents and what each is doing; each project's progress; what needs him, answered there; talking
  to the lead; the timeline with costs; managing the town. Windows and Mac (the Mac version is for
  other people; he has no Mac). His yes for an act that spends, deletes, publishes or sends may be
  given in the app, with a second click. English. A notice only when the town needs him.
- Precedents, and what was taken from each:
  - Paperclip (github.com/paperclipai/paperclip, its deployment pages): how the owner proves who
    he is is kept apart from where the server can be reached at all; a private setting for a
    private network and a public one. Taken: decision 3. Not taken: its "trusted, no login"
    setting, because this app can approve money.
  - Tauri 2 (v2.tauri.app, architecture and security): a core that holds the secrets, and pages
    that can do only what they were granted; its own pages name the page as the weak point.
    Taken: decision 1.
  - Tailscale (tailscale.com, pricing and serve): a service reachable only inside one's own
    private network. Taken: the private setting of decision 3.
  - Read as search results, not opened in full. Nothing was installed or tried.

## Decision

1. **The app** is one set of pages inside a small native shell for Windows and Mac. The pages
   hold no secret and can only ask the app's own core for the listed operations. The core keeps
   the pairing secret in the computer's own safe, speaks to the door, and shows notices.
2. **The door** is a new small program beside the engine, in its own container, with no outside
   packages. It is the only thing that listens. It checks who is asking, calls one engine
   operation, and sends changes back. The engine itself still listens to nothing (ADR-0018 holds).
   The app holds no logic of its own: everything it can do, a command can do.
3. **Reach has two settings, and proof is always asked.** *Private* (the owner's own town): his
   computer and the server join one private network and the door listens only inside it.
   *Public* (other people, later): the door behind an ordinary secure address, with more defence.
   The door is built so the second can be added; it is not built first.
4. **Pairing, not a password.** The app makes a pair of keys and shows a short code; the owner
   types the code once on the server. Every request is signed. A paired computer can be cut off
   with one command. Every change is written to the change log as the owner, with the computer.
5. **A guarded yes takes two steps.** For an answer that lets an agent spend, delete, publish or
   send, the door first hands out a slip naming the exact question, the act and its cost, good
   for two minutes and one use; the second click sends it back. The act is described by the
   engine's own words, never by the agent's. (As built for the app on the person's own computer,
   [ADR-0039](0039-the-app-on-the-persons-own-computer.md) decision 4: the slip names the job, its
   kind and its agent from the engine's rows, its cost reads "not recorded" because none is known
   before a run, slips live in the door's memory, and the second step is the person's signature
   and not a click.)
6. **Changes reach the app on one open line,** sent when the town's data was written, not by
   looks on a clock. When the line drops the app says so, shows the last state with its time, and
   lets nothing be changed.
7. **Whatever arrives through the door calls the waking** (ADR-0036).
8. **The first release is tried by a person on Windows.** The Mac version is built by a machine
   and marked "not tried by a person" until somebody with a Mac walks it.

## What this needs from the engine (not built)

- Answers a program can read, for every read the app shows.
- A project as a thing of its own, with a state counted from its jobs.
- Talking to the lead: a message is an event that makes one job for him; his reply is its result.
- Money today as one read: spent and left, for the town, each district and each agent.
- Paired computers and the one-use slips: one store step.

## Consequences

- Kept: nothing of the town is reachable by a stranger on the internet; the engine's proofs.
- The owner's condition, "as long as it doesnt compromise the eco systems features": the private
  setting changes how *he* reaches the town, not what the agents can do. They still reach
  outside through their own apps and the gatekeeper. What it does not give: an outside service
  cannot push news to the town (a new mail, a change on GitHub), because nothing listens on the
  internet. When a feature needs that, it gets a small entrance of its own that can only drop a
  signed event and can approve nothing; that is a later decision record, not this one.
- Harder: one install on each computer of his (a safety review and his yes at that moment); a
  second company knows which of his devices are connected.
- Other people get the public setting, which is more work and is not built yet.
- A Mac app that opens without a warning needs a paid Apple account; that spend is the owner's
  and is needed only when a Mac user exists.

## Not decided here

The server and the second place for the sealed copies (at release, with prices read that day);
the screens (the design stage); how the app updates itself; how several people's towns would be
kept apart on one shared server.

## Proof

None yet: nothing is built. This record was not read by a second reader. Each decision is proven
when its piece is built, in the sealed container, with a stand-in for Claude.

## To undo

Revert this record. Nothing else depends on it yet.
