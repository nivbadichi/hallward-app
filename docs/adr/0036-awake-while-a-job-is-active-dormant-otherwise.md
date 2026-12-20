# ADR-0036: Awake while a job is active, dormant otherwise

**Status:** Accepted
**Date:** 2026-12-02
**Deciders:** the owner's ruling (his words, on the question card: "if a job is active it needs to stay awake, if not stay dormant"); the reading of it below is the lead's, inside slice 7b of the approved plan, and is shown to him before anything is switched on

## Context

- Until now nothing ran by itself. `work`, `watch`, `supervise` and `post` are each one look, and
  the guides said "nothing calls it by the clock yet: that is switched on with the server".
- The owner ruled that there will be no looks by the clock at all. The town is awake while a job
  is active and dormant otherwise. The old system woke every hour whether or not there was work,
  and that was money with no return.
- What his words leave open, and how they are read here:
  - *What wakes it.* Something arriving: an event, his answer to a question, his own change to
    the town. Whatever brings it calls `hallward wake` once.
  - *What "active" means.* A job that can go on without him: one that may start now, one being
    worked on, or one that waits for a moment that is already known (its next try, the end of
    quiet hours, the new day that brings back money that was used up).
  - *What is not active.* A job that waits for him: his yes, a frozen or paused town, a paused
    agent, a purse he never gave a budget. His own act is what arrives next.
- Precedents, and what was taken from each:
  - systemd's socket activation (the Arch wiki's page "Socket activation"; Red Hat's article
    "Painless services: implementing serverless with rootless Podman and systemd"): the system
    starts a service when something arrives for it, and the service ends itself when it is idle.
    Taken: no program runs while nothing is asked, and the program that works decides itself
    when it is done. Not taken: an idle *time* after which it ends; here the end is "no job is
    active", looked at once, not a timer.
  - Fly Machines' autostop and autostart (fly.io/docs/launch/autostop-autostart): a machine is
    stopped when idle and started by the next request. Its own page warns that idleness judged
    by open connections kills work in the background. Taken: idleness is judged by the jobs
    themselves, never by whether somebody is connected.
  - Laravel's queue worker with `--stop-when-empty` (laravel.com/api, class Worker): a worker
    that ends when no job is returned. It leaves open the moment between "empty" and "ended".
  - The lost wake-up in schedulers (Julia's developer notes, "Task scheduler wakeups"): say that
    you are going to sleep, look once more, and only then sleep; the one who brings work and the
    one who goes to sleep must be ordered by one lock. Taken whole: see decision 3.

## Decision

1. **One command, `hallward wake <town>`, is one waking.** It becomes the town's one waker, or,
   when a waker is already at work, leaves a knock for it and ends at once. A waker works in
   passes: one look for stuck work (`supervise`), then every job that may start, one after
   another, then the letters for the owner when `--to <letterbox>` is given. The guard decides
   about every job exactly as for `work`: a frozen or paused town, quiet hours, an empty purse
   and a job that needs his yes stop a waking as they stop everything that starts by itself.
2. **After a pass the waker decides, with the town held:**
   - something changed since the pass began (a knock, or the jobs are not as they were): another
     pass;
   - a job waits for a known moment: the waker stays awake and waits for that moment with one
     timer. The moments are: a queued job's next try; a job another program is working on; the
     end of quiet hours, when a job is due in an open town; the town's next day, when a job
     waits for money and money was spent today;
   - otherwise the town goes dormant in that same step. Dormant means no program runs for the
     town and nothing is held.
3. **No arrival is lost.** The knock of a second `wake` and the waker's letting go are both
   written with the town held (the data file's own write lock), so one of them is first. A knock
   that is first is seen at the decision and brings another pass. A `wake` that comes after the
   letting go is the new waker. As a second net the waker also compares the jobs with what they
   were when its pass began, so a job made by somebody who forgot to call `wake` is not slept on
   either.
4. **A knock ends a wait early.** While it waits for a known moment the waker renews its hold
   every third of a lease and reads the knocks then, so what arrives during a long wait is looked
   at within that time and not at the end of the wait.
5. **A waker that dies** stops renewing its hold (two minutes, as for a job). The next `wake`
   after that takes over, says so on the timeline, and its first look puts back what the dead one
   left, as `watch` always did. Nothing by itself notices a dead waker while no arrival comes:
   whatever starts `wake` on the server must start it again when it ends with an error. That
   belongs to the server's own setting-up, not to the engine.
6. **`wake` may be given the real body**, with the same words as `start` (`--body claude --work
   ... --run-as ... | --run-as-from ... --gate ...`). This widens ADR-0020, which named `start`
   as the only command that can start Claude: a town that runs by itself cannot be started job
   by job. What is unchanged: the wall, the gatekeeper, the ceilings and the guard are asked for
   every run; nothing in the engine calls `wake` by itself; and a frozen town starts nothing.
7. **`hallward awake <town>`** only looks: awake since when, or dormant.
8. **Store step 11:** a table `awake` with one row (the waker, since when, until when its hold
   counts, and the knocks). Two lines on the timeline per waking (`awake`, `dormant`), neither of
   them a letter for the owner.

## Options considered

- **A program that is always running and waits for work.** The usual worker. Refused by his
  ruling in spirit: something would always be up, and on a machine that is paid by the hour it
  would always cost.
- **Dormant whenever nothing can start this very moment, with a clock outside to wake it for a
  next try.** It needs exactly the clock he ruled out, and a job in the middle of its tries is
  active by any reading.
- **The arrival starts the waker as a program of its own from inside `event` and `answer`.** It
  would hide how Claude is started inside commands that only take something in, and it needs the
  body's settings stored somewhere. Kept apart instead: taking in is one command, waking is
  another, and the one who brings something calls both.
- **Only the knock, without comparing the jobs.** Simpler, and enough when every arrival calls
  `wake`. The comparison costs one small query and covers the arrival that forgot.

## Consequences

- Easier: a town with nothing to do costs nothing and holds nothing. One command to call after
  anything arrives, safe to call twice or at the same moment.
- Harder: a reminder of an open question, the note that a job is late and the look for stuck
  work now happen when the town is awake, not on a schedule. A question nobody answers is not
  reminded of while nothing else arrives. That follows from his ruling and is said to him.
- After the owner opens a frozen town, or raises a budget, `wake` has to be called for the
  waiting jobs to start: his act is the arrival.
- The waker waits for quiet hours and for the new day inside one program that stays up. On a
  server that is stopped when no program runs, that keeps it up through the night for a job that
  waits for the morning.

## How it was proven

- Tests in the sealed container: 37 old and 591 engine tests pass (570 before, on the same day's
  `main`). With the decision's "another pass" line taken out on purpose, two tests failed (a job
  that arrives after the last look, and a knock alone); put back, all pass.
- `sh scripts/real-run-in-container.sh wake-rehearse`, sealed, with the stand-in program started
  as another user: a frozen town starts nothing; opened, the next waking does the job; two calls
  of `wake` at the same moment end with each job done once by one waker and one knock; a job
  that needs his yes leaves the town dormant with his question in the letterbox, and his answer
  and one more waking do it; at the end nobody is awake and nothing is held.
- `gate-rehearse`, `projects-rehearse` and `wall-rehearse` were run again and held.
- **Not proven:** a waking with real Claude; a waking behind the gatekeeper; a waker killed by
  the system in the middle of a real run (in the tests a dead waker is a hold nobody renews); a
  wait of real hours (the tests pass the time in); what starts `wake` on a server.

## To undo

Revert the commits of this change. A data file that a newer engine opened is at step 11 and an
older engine refuses it: keep the commit with step 11, or bring back a sealed copy made before.
