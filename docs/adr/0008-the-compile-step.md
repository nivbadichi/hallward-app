# ADR-0008: The compile step: one agent file per active record, as an output that can be remade

**Status:** Accepted
**Date:** 2026-11-26
**Deciders:** the lead of slice 1b, from the owner's approved design (the record's field table) and plan

## Context

- The design keeps one truth per agent, its record, and says a program turns it into Claude's own
  agent file: "Nobody writes the compiled file by hand. One truth, one direction."
- Claude Code's page on the sub-agent file (read 2026-11-26) fixes the form: a Markdown file that opens
  with a settings block between two `---` lines, then the text that becomes the agent's instructions.
  Only `name` and `description` are required. A field Claude does not know is ignored without an error.
- The compiled file decides what a running agent may do. A wrong byte there is the costly kind of fault,
  so the step must give the same bytes for the same town everywhere, and must never leave a file behind
  that lets a paused or retired agent start.

## Decision

**A pure function and a thin command.** `compileTown(town)` (`engine/src/compiler.js`) takes a town read
from disk and returns the exact text of each file. It runs the check itself, so there is no way to compile
a town the check has not accepted. `engine/src/agent-files.js` puts the texts into a folder. The command
is `hallward compile <town> --out <folder>`.

**All or nothing.** A town the check refuses, a face or instructions file that cannot be read from inside
the town, or an agent with no tools: nothing is written, and the files of the last good compile stay as
they were.

**Only an active agent gets a file.** A draft, a paused and a retired agent get none.

**The file, top to bottom.**

| Line | From |
|---|---|
| Two comment lines: the mark of the compile step, then the record's path and `version` | the version comment of the design |
| `name` | `id`, as quoted text |
| `description` | `description`, as quoted text on one line |
| `model` | `model`, through the one table from tier to model (ADR-0009) |
| `tools`, `permissionMode` | `tools`, `apps`, `max_level` (ADR-0009) |
| `maxTurns` | `limits.max_turns`, left out when the record sets none |
| `skills` | `skills`, left out when empty |
| `mcpServers` | the apps the record may read or change, left out when none |
| Instructions | A short opening from the record (`name` as the first line, `role`, `goal`, `reports_to`, `checks_for`, `hands_to`), then the face, then the instructions file |

Not compiled, as the design says: `status`, `pause_reason`, `district`, `job_kinds`, `reads`, `writes`,
`budget_per_day`, `host`, `measures`, and the tries and minutes of `limits`. The engine enforces those.

**Text values are written as JSON strings.** A JSON string is also a valid quoted string in the settings
block's format, so the engine still needs no library, and a description that holds a quote, a colon, a
line break or a line of dashes stays one value on one line. In the instructions' opening, a line break
inside `name`, `role` or `goal` becomes a space, so no value can start a line of its own.

**The same bytes everywhere.** No date, no machine name, no path of the machine. Records are compiled in
the order of their ids, whatever order the folder lists them in. The face and the instructions lose a
byte-order mark, get Linux line ends, and end with one line end; nothing else in them is touched. The
stored expected files keep Linux line ends on every machine (`.gitattributes`).

**Compiled files are outputs and live outside the town.** `--out` is required. The folder may not be the
town's folder, inside it, or around it, also when reached through a link. The engine's own script writes
to `engine/compiled/`, which git and the container image both ignore. Where a real town's compiled files
go is decided by the slice that first starts an agent (3a); the command only needs a folder.

**The compile step owns only what it wrote.** Every compiled file carries a mark on its second line.
- A marked file whose text differs is replaced. A file that already holds the same bytes is not written again.
- A marked file whose agent is no longer active is **removed**, and the command says so. Left in place,
  it could start an agent the owner paused or retired. Old files are removed before new ones are written.
- A file without the mark is never changed and never removed. If one sits under a name the step needs,
  the whole compile stops and changes nothing.

## Options considered

| Choice | Other way | Why not |
|---|---|---|
| Remove a stale compiled file | Only report it | A report can be missed; the file would still start the agent. Removal is safe because the file can always be remade |
| Remove only marked files | Empty the output folder first | The folder could be one a person also uses; deleting what the step did not write is never acceptable |
| `--out` required | A default folder inside the town | Outputs mixed with the town's own files would be saved into its history and edited by hand |
| JSON strings for values | A YAML library | A download and a dependency, for a format we only write and never read |
| Stop on any unreadable file | Compile the rest | Half a town compiled is a state nobody asked for |

## Consequences

- From slice 3a the engine can start an agent from a record with no hand-written file in between.
- A change to the compile step changes the stored expected files; they are remade with
  `node engine/bin/hallward.js compile engine/sample-town --out engine/test/expected/sample-town`
  and the difference is read in review like any other change.
- Not known until the first real run (slice 3c): whether Claude Code reads this file exactly as its page
  says. No test here starts Claude; the tests prove the bytes, not Claude's behaviour.
- The page does not say whether a skill named with a prefix (`engineering:debug`) may be listed under
  `skills`, nor what happens when `mcpServers` names a server that is not set up. Both wait for slice 3c.

## Known limits

- A leftover `<id>.md.writing` file from a compile that was cut short is not cleaned up; the next compile
  of that agent writes over it.
- An output folder that does not exist yet, under a parent that is a link into the town, is not seen as
  inside the town.

## Undo

Revert the merge of slice 1b. Compiled files can be deleted at any time; nothing reads them yet.

## Precedents

- Claude Code's own sub-agent page (code.claude.com/docs/en/sub-agents, read 2026-11-26: the field table
  and the value forms word for word; the last third of the page only as a summary): the file's form.
- Stored expected files compared byte for byte ("golden files", as Go's own tools and Jest's snapshots
  use them): the test method. Known from practice, not read again for this slice.
- Terraform's plan before apply: work out every change first, refuse the whole plan on a conflict, then
  act. Taken as an idea. Known from practice, not read again for this slice.
