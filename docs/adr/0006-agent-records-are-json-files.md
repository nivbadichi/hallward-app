# ADR-0006: An agent record is a JSON file, read with no library

**Status:** Accepted
**Date:** 2026-11-26
**Deciders:** the lead of slice 1a; the owner's plan (approved 2026-11-26) left field and file names to this slice

## Context

- The redesign keeps every agent as one record in a file that a program checks (slice 1a of the plan).
  The design notes sketched the records in YAML.
- The engine is tested in a sealed container with no network, and the owner's standing limit is no
  install and no download without his yes. Node has no YAML reader of its own.
- The owner does not edit these files by hand. From slice 1c the engine's own operations write them;
  later the app does. The files must above all be read the same way by every program, every time.
- A record that is read wrongly is the costly kind of fault here: it decides what an agent may do.

## Decision

A record, and every other file of a town's definition, is JSON, read with `JSON.parse`.
The engine has no dependencies at all.

- An empty value is written as `null` or an empty list, never left out.
- The fields are kept in one agreed order (`engine/src/record.js`), so two versions of a record compare line by line.
- What a field means lives in `engine/README.md`, since JSON has no comments.
- The faces and the instructions stay as Markdown files beside the records.

## Options considered

| Option | For | Against |
|---|---|---|
| YAML with a library (for example `js-yaml`) | Comments; the design notes already use it | A download and a dependency to keep safe. The common readers still follow YAML 1.1, where a bare `no` or `on` becomes true or false and a version like `1.10` becomes a number |
| YAML read by our own small reader | No dependency; comments | A reader of our own for a format with many corner cases, in the one place where a misread is costly. Our dialect would be nobody else's |
| TOML | Comments; strict types | No reader in Node either; nested values such as `apps` read poorly |
| **JSON** | In Node already. One meaning for every value. Every editor and every later tool reads it | No comments. More brackets for a person to read |

## Consequences

- Nothing to install, nothing to fetch, nothing to keep up to date for reading records.
- A person reading a record needs the field guide beside it. Acceptable: the owner reads pages, not files.
- A known gap: when a file names the same field twice, `JSON.parse` keeps the last one silently.
  The engine's own operations will not write such a file; a hand edit could. To close when hand edits matter.
- Look again if the owner or the app needs comments inside a record.

## Undo

The format is used in one place (`readJson` in `engine/src/town.js`) and by the files of the sample town.
Changing it means replacing that function and rewriting those files; the checker never sees the format.

## Precedents

- JSON Schema's closed object (every field required, no additional properties) and Kubernetes' server-side
  refusal of unknown and duplicate fields (KEP-2885): the idea that a stored record is refused for any
  field the system does not know. Taken as an idea; no schema library is used.
- StrictYAML's own reasons for removing implicit typing, and the "Norway problem" write-ups: why YAML's
  guessing of types is the risk. Read in search summaries only, not on the makers' pages.
