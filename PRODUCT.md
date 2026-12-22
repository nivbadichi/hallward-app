<!-- impeccable:product-schema 1 -->
# HallWard: product context

Written 2026-12-02 from the owner's own answers (the requirements of the same day and ADR-0037).
Lines marked *assumed* were inferred by the lead and are not his words.

## Platform and stack

- A desktop app for Windows and Mac: web pages inside a small native shell (ADR-0037).
- The pages are plain HTML, CSS and JavaScript with no outside packages until a package is reviewed and approved.
- The pages hold no logic and no secret: everything they show comes from the door beside the engine.

## Users

- First: the owner. One person, not a developer by habit of mind when he uses it; he wants results and real decisions.
- Later: other individual people who run their own town, most of them not technical. Each choice is judged by whether such a person, paying for it, would trust it.

## Purpose

A town of seven agents works for one person. The app is that person's only way in: start a project in one sentence, see what each agent is doing, answer what needs a yes, talk to the lead, see what the day cost, and manage the town.

## Positioning

A household staff that works on its own and rings only when it needs you. Not a chat window, and not a monitoring tool for engineers.

## Operating context

- Short looks, many times a day, at a desk in an ordinary lit room: a minute to see whether anything needs him. *assumed*
- Longer sittings when he starts a project or reviews a day.
- A notice on the computer only when the town needs him.

## Capabilities and constraints

- A yes that spends, deletes, publishes or sends takes a second click, on a slip that names the act and its cost in the engine's own words, good for two minutes and one use.
- An agent's words are shown as plain text and can never press a button.
- When the line to the town drops, the app says so, shows the last state with its time, and lets nothing be changed.
- Money is shown against its ceiling: the owner's own daily limit for the whole town (3 US dollars to start with) and the owner's cap on one run (1 US dollar to start with), both set in Budget. The app says so at four fifths of the day and when the day is all used, in English and in Hebrew.
- English.

## Brand commitments

- Three layers, affirmed by the owner in November 2026: the day at a glance first, the town as a place you can watch second, the engineer's view last.
- Design is shown as pages that run and move.
- A small palette whose colours come from the product's own world, and nothing that reads as a stock template.
- The seven keep their names: Douglas, Prudence, Nigel, Rupert, Pippa, Sterling, Ambrose.

## Evidence on hand

- The engine and its decision records (ADR-0018 to ADR-0037); costs of real runs so far (about 0.08 to 0.26 US dollars for an ordinary run).
- No real screens exist yet. Design pages use stand-in data and say so on the page.

## Principles

1. What needs him comes first, and it is the only thing that moves loudly.
2. Every number is counted by the engine, never estimated by the page.
3. A guarded yes is slow on purpose; everything else is fast.
4. The town is a place with rooms and roads, and the app shows it as one.
