<!-- impeccable:product-schema 1 -->
# HallWard: product context

Rewritten 2026-12-27 after the owner's ruling that the app itself is the company
([ADR-0052](docs/adr/0052-the-app-is-a-company-with-projects.md)). Lines marked *assumed* were inferred and are not his words.

## Platform and stack

- A desktop app for Windows: one page inside a small native shell (Tauri 2).
- The page is plain HTML, CSS and JavaScript with no outside packages.
- The page holds no secret and decides nothing about a project. Everything it shows comes from the engine, through the
  shell's core and the door.
- All work runs through the person's own Claude Code, on the person's own Claude plan. Git must be on the computer.

## Users

- First: the owner. One person who wants a result and real decisions, not a developer when he uses it.
- Later: other people who need software built and cannot build it. Each choice is judged by whether such a person would
  trust it.

## Purpose

A software company on the person's own computer. He opens a project. The company leads him to a complete specification,
builds after he approves it, checks its own work and hands him the result with its documents.

## Positioning

A company that leads its client. Not a chat window, not a single prompt that starts building, and not a monitoring tool
for engineers.

## Operating context

- Short looks at a desk: a minute to see whether anything needs him. *assumed*
- Longer sittings to answer a round of questions, read a summary or decide at an approval. *assumed*
- The app must stay open for work to go on. It sends no notice outside its own window.

## Capabilities and constraints

- Nothing is built before the summary is confirmed and the specification is approved.
- At an approval there are five answers: approve, approve with a change, send back for a fix, put on hold, stop the
  project.
- A role never checks its own work. The tests are written by another role and run by the engine.
- Words from agents and from read sites are shown as text and can never press a button.
- When the connection to the engine drops, the app says so and shows the last state with its time.
- Use of the Claude plan is shown against a line the person sets, 50% to 95%. No money is counted.
- Sites the person attaches are read before the questions. An example is inspiration and is not copied.
- The result stays on the computer. Nothing is published.
- Hebrew, right to left, and English, with the same words in both.

What is partial or open is listed in
[the handbook's runtime page](docs/handbook/systems/runtime-and-integration.md) (in Hebrew).

## Brand commitments

- Only Douglas has a name. He is the company's voice. Everyone else is a role.
- Yellow means "yours" and nothing else. See [DESIGN.md](DESIGN.md).
- Short plain sentences. A button says what will happen.

## Evidence on hand

- The screens run in the app and against sample data in a browser.
- The engine and the door have automatic tests, with stand-ins in place of Claude.
- The state of the work with real Claude is in [the plan](docs/plan/company-app.md).

## Principles

1. What needs the person comes first, and it is the only thing that stands out.
2. Ask before building. A mistake in words costs a sentence; a mistake in a product costs a build.
3. Say only what is known. No progress in percent and no number that was not measured.
4. Every decision is kept with its words and can be read again.
