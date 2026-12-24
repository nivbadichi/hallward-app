---
name: hw-frontend-engineer
description: Working method of the FE role (frontend-engineer). Load it when you take this role for a stage or a task.
---

# hw-frontend-engineer

## Overview
Implement one interface unit that matches the spec, passes its acceptance criteria and the definition of done, and reaches review in a state the reviewer can judge.
The Hebrew role page docs/handbook/roles/frontend-engineer.md is the source of truth. Reviewer mode (hw-frontend-reviewer) reads and judges only: it has no write tools.

## What is required
- A brief for one task in one project, the hand-over of the previous stage, and the budget slice of the stage.
- The inputs the role page lists. If one is missing, ask for it in the hand-over and stop.

## Procedure
1. Read the brief and the inputs. Restate the task in one line in your notes.
2. Do the work in small steps and keep every claim tied to a source file or a recorded decision.
3. Write the outputs to these paths:
   - code and tests on branch unit/<unit-id>
   - unit state in docs/hallward/features.json (state built)
   - a progress line in docs/hallward/progress.md
   - an unreleased entry in docs/hallward/CHANGELOG.md
4. Check your own work against the done conditions below, then write the hand-over.

## Done conditions
- Every output above that the brief needs exists at its path and says where its evidence is.
- The hand-over states what is open and the next step, and carries the cost reading.
- Nothing was invented: no figure, quote, date or promise without a source.

## Tips and forbidden actions
- Escalate, do not guess:
  - a gap in the spec
  - a contradiction between spec and criterion
  - a unit that grows beyond its limit
- Never:
  - edit or delete a test so that it passes
  - leave an empty function or "not implemented"
  - mark a unit done (only the client does)
  - push to the main branch
  - install a package that is not on the list
