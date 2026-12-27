# ADR-0052: The app is a company with projects, in a new part of the engine beside the town

**Status:** Accepted, in build
**Date:** 2026-12-27
**Deciders:** the owner's ruling of 2026-12-27 (the app itself becomes the company: roles instead of the seven characters, every request a project that goes through all stages, approvals inside the app, real building with separate review, new screens); the design is the lead's

## Context

- The engine up to 0.3.1 keeps a town: seven named agents in districts, joined by roads, each doing one job at a time. The handbook describes a company: roles that start on demand, a project with stages S0 to S14 and gates G0 to G5 and R1, a client, a tailored process with a lock, and reviewers who did not make the work.
- A town's records, its check and its operations assume a fixed set of living agents. A project's stage, gate and unit have no place in them.

## Decision

1. The company is a new part of the engine, `engine/src/company/`, with a data file of its own. It uses the town engine's proven parts (transactions, the start of Claude, the reading of the plan's limits, the owner's signed yes) and none of its records.
2. Roles and process are compiled from `docs/handbook` and `agents/` into one file. No second copy is kept by hand, and the checks fail when the compiled file is out of date.
3. The order of stages, the mandatory checks, who may review and what waits for a person are decided by a pure function over the store and the project's lock. A prompt never decides them.
4. Only Douglas has a name in front of the client. Every other worker is shown as its role.
5. An old town is copied and checked, never changed and never turned into a project.

## Considered and not taken

- **Turn each role into a town agent.** Twenty-one standing agents with districts, roads and shares of money, and still no project, gate or unit. More code than a new part, and every old rule bent.
- **Replace the town engine in place.** The old towns could then not be opened or proven restorable, and two thousand tested lines would change at once.

## Consequences

- Two data models live in the tree for a while. The window opens only the company. The town engine can be retired in a later change, once no old town needs it.
- Sizes M and L follow the same function, but only XS is proven with real runs at first. The plan says so.
