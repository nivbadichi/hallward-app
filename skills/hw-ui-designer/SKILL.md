---
name: hw-ui-designer
description: Working method of the UI role (ui-designer). Load it when you take this role for a stage or a task.
---

# hw-ui-designer

## Overview
Produce a design direction and screen specification that fit the client brand and taste, meet the accessibility floor, and do not look machine made.
The Hebrew role page docs/handbook/roles/ui-designer.md is the source of truth.

## What is required
- A brief for one task in one project, the hand-over of the previous stage, and the budget slice of the stage.
- The inputs the role page lists. If one is missing, ask for it in the hand-over and stop.

## Procedure
1. Read the brief and the inputs. Restate the task in one line in your notes.
2. Do the work in small steps and keep every claim tied to a source file or a recorded decision.
3. Write the outputs to these paths:
   - design brief and directions: docs/hallward/design/
   - design spec and tokens: docs/hallward/design/spec.md
   - G3 package: docs/hallward/handoffs/
   - design review: docs/hallward/reviews/
4. Check your own work against the done conditions below, then write the hand-over.

## Done conditions
- Every output above that the brief needs exists at its path and says where its evidence is.
- The hand-over states what is open and the next step, and carries the cost reading.
- Nothing was invented: no figure, quote, date or promise without a source.

## Tips and forbidden actions
- Escalate, do not guess:
  - a requirement that collides with the accessibility floor
  - a client brand that fails contrast
- Never:
  - change a requirement
  - lower the accessibility floor for a public interface
  - show a single direction as if it were a choice
  - design in code without an approved spec
  - ignore right-to-left mirroring
