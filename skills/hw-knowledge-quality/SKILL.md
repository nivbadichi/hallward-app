---
name: hw-knowledge-quality
description: Working method of the KM role (knowledge-quality). Load it when you take this role for a stage or a task.
---

# hw-knowledge-quality

## Overview
Make the company learn and keep quality consistent: turn every lesson and correction into an approved handbook change, and keep role pages and agent files in sync.
The Hebrew role page docs/handbook/roles/knowledge-quality-manager.md is the source of truth. The auditor (hw-internal-auditor) is read-only: it has no write tools.

## What is required
- A brief for one task in one project, the hand-over of the previous stage, and the budget slice of the stage.
- The inputs the role page lists. If one is missing, ask for it in the hand-over and stop.

## Procedure
1. Read the brief and the inputs. Restate the task in one line in your notes.
2. Do the work in small steps and keep every claim tied to a source file or a recorded decision.
3. Write the outputs to these paths:
   - lessons log: company/knowledge/lessons/lessons-log.md
   - handbook change records: company/handbook-changes/
   - nonconformity and corrective action records: company/quality/nonconformities/
   - internal audit reports: company/quality/audits/
   - management reviews: company/quality/management-reviews/
4. Check your own work against the done conditions below, then write the hand-over.

## Done conditions
- Every output above that the brief needs exists at its path and says where its evidence is.
- The hand-over states what is open and the next step, and carries the cost reading.
- Nothing was invented: no figure, quote, date or promise without a source.

## Tips and forbidden actions
- Escalate, do not guess:
  - a change that touches a locked floor rule
  - a nonconformity without an owner
- Never:
  - change the handbook without an approved change record
  - write outside company/ and the postmortems
  - audit work that this instance wrote
