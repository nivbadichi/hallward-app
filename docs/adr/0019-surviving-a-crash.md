# ADR-0019: A working job renews its hold, a dead worker's job is put back and runs once more, and the watchdog is one look

**Status:** Accepted. It moves one line of the plan's slice 3b to slice 3c, and says why.
**Date:** 2026-12-01
**Deciders:** the lead of slice 3b, from the owner's approved design (engine note sections 5 and 11b) and plan (slice 3b)

## Context

- The design: "a worker takes the job and holds it with a lease it must keep renewing; if the engine
  dies, the lease runs out and the job goes back to the queue" (requirement E4: no lost work, no job
  done twice); "a watchdog outside the engine restarts only what died, and tells him" (one of the
  projects read was down for about eight days, twice, without one).
- The plan's proof for this slice: "the engine is killed in the middle of a job; after restart the job
  runs once more and is recorded once. The old runner's Windows start fault is fixed and its 4 tests
  pass in the container."
- Slice 3a left this open (ADR-0018): the lease was two minutes and nothing renewed it, so a body that
  worked longer would have been taken for dead.
- Two rules stand in the way of a literal reading: no engine test may start Claude or any other program
  before slice 3c, and the freeze stands, so nothing may be left running by itself.

## Decision

**1. The hold is renewed while a body works.** Every third of a lease, the worker renews its hold on
the job, through a short connection of its own, without holding the town. The renewing lives inside the
worker, so it stops the moment the worker stops. That is the whole signal: a job whose hold ran out
belongs to a worker that is no longer there.

**2. After a stop, the job runs once more and is recorded once.** Every start first puts back the jobs
whose hold ran out (`closeAbandoned`, ADR-0017): the job returns to the queue, or is given up when it
has no tries left, and the run it left open is closed as failed. The next attempt is a new run with the
next number. A worker that was only slow, and reports after its run was closed under it, is told its
report came too late; the job is not touched (ADR-0017, decision 4). What it spent is still written down.

**3. A run is stamped with the time it really ended**: the start time plus how long the body took.

**4. In a test, a kill is a body that throws an error marked `killed`.** The worker then records nothing
and tidies nothing, exactly as when a real program dies; the test then "restarts" by calling the worker
again at a later time. It is the same method the operations use (ADR-0010), and it starts no program.
A real kill of a real program is tried in slice 3c, where a program may first be started.

**5. The watchdog is one look, not a thing left running.** `lookAfter` (the command `hallward watch`)
finds what a dead worker left, puts it back, writes one line for the owner, and starts nothing: putting
a job back is not running it, and the guard still decides at the next `work` or `start`. A job whose
worker is alive is never touched. What calls this look on a clock, from outside the engine, is switched
on in slice 7b with the server, by the owner. Until then it is called by hand, and every start does the
same putting-back anyway.

**6. The old runner and its Windows fault move to slice 3c.** The old runner (`gateway/runner.js`)
starts a program, and so do its 4 tests (they start a stand-in program). Copying them into the engine
now would break the rule that no engine test starts a program before slice 3c, and the test that holds
that rule. So:
- the 4 tests keep running where they are, in the old suite, in the container: they are 4 of the 37 that pass;
- the runner is copied into the engine in slice 3c, as the first real body, with those 4 tests;
- the fault is understood and its mend is written here, to be built there: on Windows the old code
  starts the program through a shell, and when the program is a script file the shell opens it with
  whatever opens that kind of file, which on the owner's computer is his editor. The mend: a script is
  started with Node's own program and the script's path as its first word, never through a shell; only
  a real command file (`claude.cmd`) goes through the shell.

## What was weighed

| Option | Why not |
|---|---|
| A longer lease instead of renewing | A real job has no upper bound, and a long lease means a dead worker's job waits that long |
| Renewing by a separate program | That program can die apart from the worker, and then a dead worker looks alive |
| A test that starts and kills a real program now | No engine test starts a program before slice 3c; the test of that rule would have to be weakened first |
| A watchdog that also starts the jobs it put back | Then one program both judges what died and starts work, in a frozen town too. The guard alone decides what starts |
| A watchdog process left running now | The freeze: nothing runs by itself before the owner lifts it |

## What it costs, and what is open

- One line of the plan's proof for 3b (the runner's 4 tests on the engine's copy, the Windows mend built)
  is not met in this slice. It is slice 3c's now, and the plan's notes say so.
- A worker that hangs without dying keeps renewing, so its job is never put back. A limit on how long a
  run may take (`max_minutes` in the record) is the answer, and is not built yet.
- The renewing uses real time from the moment the job was taken, so a test that waits really waits
  (about one second in all).
- Between a worker's death and the end of its lease (two minutes) the job waits for nobody.

## Undo

Revert the commit. No table changed.
