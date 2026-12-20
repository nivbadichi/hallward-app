# ADR-0009: What a compiled agent may do: tools, apps, the level and the model

**Status:** Accepted, with four points open for the owner
**Date:** 2026-11-26
**Deciders:** the lead of slice 1b. The design left these choices open; each was settled by the safer reading

## Context

The design's rule: "Level beats record. A record can only lower what an agent may do", and a level is
"fixed per kind of job in code, never taken from anything read". The field table says `tools` becomes the
file's allow list, `apps` becomes "`mcpServers` and the allow list", and `max_level` becomes
"`permissionMode` and the allow list". It does not say which of Claude's tools, which mode, or which of
an app's tools. Claude Code's page (read 2026-11-26) gives the facts the choice rests on:

- `tools` is an allow list. **Left out, the agent inherits every tool.**
- `permissionMode` may be `default`, `acceptEdits`, `auto`, `dontAsk`, `bypassPermissions` or `plan`.
  `dontAsk` "auto-denies calls that would prompt"; "explicitly allowed tools still work".
- `model` takes a short name (`opus`, `fable`, ...) or a full model id.
- An app's tools are named `mcp__<server>__<tool>`; `mcp__<server>__*` gives every tool of one server.

## Decision

Everything below lives in `engine/src/compiler.js`, as four small tables.

**1. Tools: the narrowest of Claude's tools for each word.**

| In the record | In the file |
|---|---|
| `read` | `Read` |
| `search` | `Grep`, `Glob` (searching files, not the web) |
| `write_files` | `Edit`, `Write` |
| `run_commands` | `Bash` |

Nothing else is ever listed: no web tool, no tool that starts another agent, no skill tool. The skills in
the record are loaded whole through `skills`; an agent cannot pull in one the record does not list.

**2. An agent with no tools is not compiled.** An empty list would be read as "no list", and that gives
every tool. The compile stops instead.

**3. Apps: connected, but no app tool is handed out yet.** An app the record may read or change is named
under `mcpServers`. Its tools are added to the allow list only from a table that says, per app, which
tools read and which change. That table is empty today, because the real connectors are not chosen, and
`mcp__<app>__*` would hand a read-only agent the app's changing tools too. So today a compiled agent can
use no app. It fails closed.

**4. The level opens nothing.** Every agent compiles to `permissionMode: dontAsk`, whatever its
`max_level`: what was not allowed beforehand is refused, never asked for in the middle of a run with
nobody there, and never waved through. `acceptEdits`, `auto` and `bypassPermissions` are never written.
The level of a job is applied when the job starts (the guard, slice 3a), and it can only take tools away
from what the file lists: a job waiting for the owner's yes gets no tool that acts. The compiled file is
the ceiling.

**5. The model: one table, short names.** `strongest` is `fable`, `strong` is `opus`. A test fails if a
model name appears anywhere else in the engine or in a town.

## Options considered

| Choice | Other way | Why not |
|---|---|---|
| `search` is file search only | Also web search and web reading | The web is where text that tries to give orders comes from. Opening it is the owner's choice, not a default |
| No app tools until a table exists | `mcp__<app>__*` for every listed app | It cannot tell read from write, so "read: true, write: false" would not hold |
| `dontAsk` for every level | `default` for ask, `acceptEdits` for tell and alone | A mode taken from the record would let an edited record raise what an agent does. And nobody is there to answer a prompt |
| Short model names | Full, dated model ids | A short name follows the maker's newest model of that family with no change here. The price is below |

## Consequences

- A compiled agent today can read and search files and, where its record says so, edit files and run
  commands, subject to what the engine allows at run time. It can reach no app and no web page.
- With `dontAsk`, a tool that would normally ask (editing, running a command) works only where the
  engine's run settings allow it beforehand. Those settings are slice 3a's. Until then a compiled file
  alone lets an agent read and search, and nothing more. That is the intended order.
- A short model name means the same compiled file can run on a newer model after the maker moves the
  name. The bytes of the file stay the same; the behaviour may not.

## Open, for the owner

1. **Web search.** Should some agents (Ambrose for research, Rupert for markets) get web search and web
   reading, as a fifth tool word in the record? Today nobody has it.
2. **App tools.** When the real connectors are chosen, the table of read and change tools per app is
   filled in. Until then no agent can use mail, the calendar, files, sheets, the code host or the design tools.
3. **A limit on steps.** The seven records set none, so the files carry none and Claude's own default
   applies. The plan sets the limits after the first measured run (slice 3c).
4. **Model names.** Keep the short names that follow the newest model, or pin exact versions so nothing
   changes without a new compile?

## Undo

Each choice is one table in `engine/src/compiler.js`. Changing one changes the stored expected files,
and the tests name what moved.
