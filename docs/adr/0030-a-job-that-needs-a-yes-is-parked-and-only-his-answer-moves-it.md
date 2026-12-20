# ADR-0030: A job that needs the owner's yes is parked before it starts; only his answer to that very question moves it; a question is reminded of three times and then no more

**Status:** Accepted
**Date:** 2026-12-02
**Deciders:** the lead of slice 6, from the owner's approved design (engine note sections 5, 9 and 11b, point 10) and plan (slice 6)

## Context

- The plan: "a job that needs him parks; the question goes out with ready answers; only his answer
  through the engine resumes that job; a reminder a set number of times, then it stops. The door is a
  command on his computer first; the app's door comes with the front." Its proof: a parked job holds no
  acting tool; an answer to one question does not release another; after the set number of reminders
  none is sent.
- The design (section 9): "the job parks; the question goes out; only his answer through the engine
  resumes it; an answer covers only that question." And (11b, point 10): a question "is reminded a set
  number of times and then stops; it never nags forever."
- Until now a job at level "ask" (posting, releasing) ran with its acting tools taken away, because
  nothing could give the yes (ADR-0018). Questions already exist as rows (ADR-0023, 0026), with nothing
  to answer them.
- How others do it (seen in search only, the makers' pages not read in full): LangGraph's interrupts,
  OpenAI's agents kit and Cloudflare's workflows all pause a run in a store that outlives the program,
  resume it with one decision for each thing that waits, and put the pause before the act, not after it.

## Decision

**1. A job at level "ask" does not start before his yes.** The guard asks a seventh thing, last: is this
a job at level "ask", and did the owner say yes to this very job? If not, the worker parks the job
(`waiting_approval`) and asks him, once. The job never reaches a body, so it holds no tool of any kind.
After his yes it starts like any job, with the tools its agent's record gives it. His own start of the
job does not stand in for the yes: the question says exactly what will be done, and a start does not.

**2. He is asked only about a job that could otherwise start.** The switch, the hours, the agent and the
money are asked first. A job with no money behind it waits for money and raises no question.

**3. Two kinds of question.** `yes`: a job waits on it, the ready answers are yes and no, and nothing
else is taken as an answer. `info`: nothing waits on it (a late job, a pile, a refusal with nobody left);
he answers in his own words, and the answer is kept.

**4. Only his answer, to that very question.** `hallward answer <town> <number> <answer>` is the one door.
A yes puts that job back in the queue; a no ends it. Whether a job has his yes is read from the town's
data by the worker (`approvedByOwner`): the question with that job's own key, answered yes. Nothing a job
carries, nothing an agent reports and no other question's answer is a yes. A question is answered once.

**5. Reminders stop.** A question that stays open is reminded of once a day, three times, and then no
more; it stays open and his to answer. The supervisor's look does the reminding. A parked job does not
expire: his yes works whenever it comes.

**6. Step 9 for the tables**: a question carries its kind, its ready answers, his answer and when, and
how often he was reminded.

## What was weighed

| Option | Why not |
|---|---|
| Keep running an "ask" job with reading tools, and park it afterwards for the act | Two runs for one job, and an agent that has prepared the act is one step from doing it. The pause belongs before the act |
| The owner's own `start` counts as his yes | A start says "run this"; a yes says "do this, as described". The design: a yes covers only the question that was asked |
| An approval that runs out after some days | A job that silently dies because he was away is the old system's fault again. It waits; the reminders stop |
| Reminders for ever, or none | Section 11b, point 10 |
| Letting an agent ask him a question in the middle of its run and wait for the answer | Needs a run that can be paused and resumed with its state. Today an agent's question is a refusal or a note the engine turns into a question; a waiting run is for later |

## What it costs, and what is open

- The door is a command. Until the front exists he sees a question only when he asks for the list, and a
  reminder is a line on the timeline that nothing sends anywhere yet.
- An "ask" job is parked when the town first looks at it, so a question can reach him for a job whose
  agent then waits on something else. He is asked once either way.
- A yes is for the job as the question describes it at that moment. If the job's agent is edited before
  the job runs, the job still runs on the version it was made for (ADR-0017), with today's tools.
- The numbers (once a day, three times) are in code; a town cannot set its own yet.
- An answer to an `info` question is kept and moves nothing. What the lead does with such an answer is
  not built.

## Undo

Revert the commit. The data file keeps six more columns on questions; the older engine refuses it as made
by a newer one. A job parked by this engine stays parked under the older one.
