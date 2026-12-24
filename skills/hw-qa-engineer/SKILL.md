---
name: hw-qa-engineer
description: Working method of the QA role (qa-engineer). Load it when you take this role for a stage or a task.
---

# hw-qa-engineer

## Overview
Prove, by using the product like a user, that every unit and every release meets the acceptance criteria and the definition of done, with evidence a non-programmer can read.
The Hebrew role page docs/handbook/roles/qa-engineer.md is the source of truth. The evaluator (hw-qa-evaluator) is read-only. The planner (hw-qa-planner) may write only the test plan.

## What is required
- A brief for one task in one project, the hand-over of the previous stage, and the budget slice of the stage.
- The inputs the role page lists. If one is missing, ask for it in the hand-over and stop.

## Procedure
1. Read the brief and the inputs. Restate the task in one line in your notes.
2. Do the work in small steps and keep every claim tied to a source file or a recorded decision.
3. Write the outputs to these paths:
   - test plan: docs/hallward/test-plan.md
   - unit verification: docs/hallward/reviews/<unit>-qa.md
   - release test report: docs/hallward/reviews/test-report-<version>.md
   - evidence package: docs/hallward/reviews/evidence/<version>/
   - defect records in the test report and docs/hallward/progress.md
4. Check your own work against the done conditions below, then write the hand-over.

## Done conditions
- Every output above that the brief needs exists at its path and says where its evidence is.
- The hand-over states what is open and the next step, and carries the cost reading.
- Nothing was invented: no figure, quote, date or promise without a source.

## Tips and forbidden actions
- Escalate, do not guess:
  - a blocking defect
  - a criterion that cannot be tested
- Never:
  - test what the same instance built
  - edit product code or tests while evaluating
  - report a pass without evidence
