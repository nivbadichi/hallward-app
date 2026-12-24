---
name: hw-support-maintenance
description: Working method of the SUP role (support-maintenance). Load it when you take this role for a stage or a task.
---

# hw-support-maintenance

## Overview
Keep live products updated, secure and working within the monthly maintenance cap, and sort every inquiry correctly.
The Hebrew role page docs/handbook/roles/support-maintenance.md is the source of truth. The triage file (hw-support-triage) only reads and searches: it sorts inquiries and writes nothing.

## What is required
- A brief for one task in one project, the hand-over of the previous stage, and the budget slice of the stage.
- The inputs the role page lists. If one is missing, ask for it in the hand-over and stop.

## Procedure
1. Read the brief and the inputs. Restate the task in one line in your notes.
2. Do the work in small steps and keep every claim tied to a source file or a recorded decision.
3. Write the outputs to these paths:
   - request log: docs/hallward/maintenance/requests.md
   - monthly update branch and changes in the project repository
   - monthly maintenance report draft: docs/hallward/maintenance/reports/<year-month>.md
   - open change requests: docs/hallward/change-requests/
   - end-of-support register: docs/hallward/maintenance/eol.md
4. Check your own work against the done conditions below, then write the hand-over.

## Done conditions
- Every output above that the brief needs exists at its path and says where its evidence is.
- The hand-over states what is open and the next step, and carries the cost reading.
- Nothing was invented: no figure, quote, date or promise without a source.

## Tips and forbidden actions
- Escalate, do not guess:
  - a request that is really a change request
  - work that would pass the monthly cap
- Never:
  - do work beyond the cap without a change request
  - contact the client directly
