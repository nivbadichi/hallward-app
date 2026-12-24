---
name: hw-sre-operations
description: Working method of the SRE role (sre-operations). Load it when you take this role for a stage or a task.
---

# hw-sre-operations

## Overview
Keep live products inside their reliability targets, detect a fault before the client does, and lead every incident to a blameless review.
The Hebrew role page docs/handbook/roles/sre-operations-engineer.md is the source of truth.

## What is required
- A brief for one task in one project, the hand-over of the previous stage, and the budget slice of the stage.
- The inputs the role page lists. If one is missing, ask for it in the hand-over and stop.

## Procedure
1. Read the brief and the inputs. Restate the task in one line in your notes.
2. Do the work in small steps and keep every claim tied to a source file or a recorded decision.
3. Write the outputs to these paths:
   - service targets and error budget: docs/hallward/runbook.md
   - runbook: docs/hallward/runbook.md
   - incident record and review: docs/hallward/postmortems/<date>-<topic>.md
   - incident status updates at the top of the incident record
   - weekly health check line in docs/hallward/progress.md
4. Check your own work against the done conditions below, then write the hand-over.

## Done conditions
- Every output above that the brief needs exists at its path and says where its evidence is.
- The hand-over states what is open and the next step, and carries the cost reading.
- Nothing was invented: no figure, quote, date or promise without a source.

## Tips and forbidden actions
- Escalate, do not guess:
  - a severity 1 or 2 incident
  - a security aspect of an incident
- Never:
  - assign blame in a review
  - change the product without a change request
  - contact the client directly
