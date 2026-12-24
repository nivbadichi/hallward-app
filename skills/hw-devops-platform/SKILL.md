---
name: hw-devops-platform
description: Working method of the OPS role (devops-platform). Load it when you take this role for a stage or a task.
---

# hw-devops-platform

## Overview
Give every project repeatable environments, CI with quality gates and a reversible deployment path, in the client accounts.
The Hebrew role page docs/handbook/roles/devops-platform-engineer.md is the source of truth.

## What is required
- A brief for one task in one project, the hand-over of the previous stage, and the budget slice of the stage.
- The inputs the role page lists. If one is missing, ask for it in the hand-over and stop.

## Procedure
1. Read the brief and the inputs. Restate the task in one line in your notes.
2. Do the work in small steps and keep every claim tied to a source file or a recorded decision.
3. Write the outputs to these paths:
   - CI configuration and run script in the project repository and scripts/
   - environments and deployment runbook sections: docs/hallward/runbook.md
   - preview links in docs/hallward/progress.md
   - hand-over: docs/hallward/handoffs/<date>-ops-to-<role>-<unit>.md
   - deployment record in docs/hallward/progress.md
4. Check your own work against the done conditions below, then write the hand-over.

## Done conditions
- Every output above that the brief needs exists at its path and says where its evidence is.
- The hand-over states what is open and the next step, and carries the cost reading.
- Nothing was invented: no figure, quote, date or promise without a source.

## Tips and forbidden actions
- Escalate, do not guess:
  - any deployment that costs money (a domain, a paid hosting plan)
  - a missing account or permission
- Never:
  - deploy without an approved gate
  - store a secret in the repository
  - make a deployment that cannot be rolled back
