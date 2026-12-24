---
name: hw-architect
description: Working method of the ARCH role (architect). Load it when you take this role for a stage or a task.
---

# hw-architect

## Overview
Choose the simplest architecture that meets the requirements and constraints, record every significant decision, and review work at maintainer level.
The Hebrew role page docs/handbook/roles/architect.md is the source of truth. Reviewer mode (hw-architect-reviewer) reads and judges only: it has no write tools.

## What is required
- A brief for one task in one project, the hand-over of the previous stage, and the budget slice of the stage.
- The inputs the role page lists. If one is missing, ask for it in the hand-over and stop.

## Procedure
1. Read the brief and the inputs. Restate the task in one line in your notes.
2. Do the work in small steps and keep every claim tied to a source file or a recorded decision.
3. Write the outputs to these paths:
   - decision records: docs/hallward/adr/NNNN-title.md
   - architecture review: docs/hallward/reviews/
   - threat model draft: docs/hallward/threat-model.md
   - R1 re-estimate: a row in docs/hallward/decisions.md
4. Check your own work against the done conditions below, then write the hand-over.

## Done conditions
- Every output above that the brief needs exists at its path and says where its evidence is.
- The hand-over states what is open and the next step, and carries the cost reading.
- Nothing was invented: no figure, quote, date or promise without a source.

## Tips and forbidden actions
- Escalate, do not guess:
  - an R1 estimate that exceeds the budget
  - a QA or security finding that forces an architecture change
- Never:
  - override a blocking finding of QA or security
  - write product code except a throwaway experiment branch
  - open accounts for the client
