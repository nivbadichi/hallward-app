# ADR-0031: Every run has a ceiling on money and on steps; a run stopped at its ceiling is not tried again by itself; a purse is spoken of at four fifths

**Status:** Accepted
**Date:** 2026-12-02
**Deciders:** the lead of the main line, on the owner's word ("Yes, build them") after the scout he asked for ("scout again and understand what other people do so we can implement it here"), and from the security review's finding 8

## Context

- The security review (finding 8): nothing limits what one run may cost except time. The daily budget
  is checked before a run starts, so the run that crosses it finishes. In the first real project one
  run took 57 turns and cost 1.25 US dollars by Claude's estimate; the others cost 0.12 to 0.26
  (ADR-0025).
- The owner ruled on 2026-12-02 that the always-on town will pay by a key of its own, by use. From then
  on a run that goes looking costs real money, not a share of a plan.
- How others do it (seen in search summaries on 2026-12-02; the makers' pages were not read in full):
  - Claude Code has two settings for a run started without a person: a ceiling on spend
    (`--max-budget-usd`) and one on turns. Both are off by default; its own guide names them as the
    limit to give unattended runs. The ceiling on spend is an estimate and can be passed a little.
    Claude ends such a run with an error named `error_max_budget_usd` or `error_max_turns`.
  - Paperclip warns at 80% of a budget and stops the agent at 100%; a run already going can pass it.
- Checked here: the installed Claude Code (2.1.333, in the image for real runs) lists
  `--max-budget-usd` in its own help. A setting for turns is not in that help; the engine already
  writes the number of steps into the agent's file (`maxTurns`, ADR-0016's compile step).

## Decision

**1. No run is without a ceiling on money.** The town's settings may name it
(`limits.max_usd_per_run`, an amount above nothing); when they do not, the engine's own number holds:
1 US dollar. The worker passes it with every job, and the real body passes it to Claude
(`--max-budget-usd`), on a resumed second try as well. A number that is no amount is refused when the
town is read.

**2. No run is without a ceiling on steps.** The agent's `limits.max_turns`, the smaller of the record
now and the pinned version; when neither names one, 40. The real body writes it into the agent file
of the run. An ordinary run of the first real project took 2 to 4 steps.

**3. A run stopped at its ceiling is a failed run that is not tried again by itself.** A second try
would spend the same again and stop at the same place. The body says so (`final`), the job is given
up at once whatever tries were left, and the look for stuck work reports it once, as it reports any
given-up job (ADR-0023). What the run spent up to its ceiling is put on record like any cost. Only a
failed run can be final; an ordinary error is tried again as before.

**4. A purse is spoken of at four fifths.** When the agent's, the district's or the town's purse for
the day is four fifths used and not yet empty, one line is written (`budget_warning`), once per purse
and day, before the job is judged. The job still runs. An empty purse stays what it was: the guard's
"no" and its one notice (ADR-0018).

## Consequences

- The most one run can cost is the town's ceiling, plus the little by which Claude's own estimate may
  be passed. The most a day can cost is the day's budget plus one run's ceiling, because the budget is
  still checked before a run starts.
- A job given up at its ceiling waits for the owner or the lead: a larger ceiling, a smaller job, or
  nothing.
- The warning is a line on the timeline, like the notice. Nothing carries it to the owner's phone
  yet; that is the review's finding 13, for slice 7b.

## What is proven, and what is not

- Proven in the sealed container with the stand-in program: the ceiling reaches the program as a
  setting and is not read as a tool; the steps are written into the agent file; a run that reports
  either ceiling is failed, final, costed and never started twice; the warning is written once and
  only for the purse that is nearly used.
- **Not proven with real Claude:** that Claude stops at the ceiling on money and names it as above,
  and that it obeys the number of steps written in an agent file when started this way. Both rest on
  its guide, read in summary. A real run that reaches a ceiling costs money and needs the owner's yes.

## Undo

Revert the commit. No table changed; a town file that names `limits.max_usd_per_run` is still read by
the older engine, which ignores it.
