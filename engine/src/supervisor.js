'use strict';
// The supervisor: one look at a town for work that is stuck (docs/adr/0023).
//
//   supervise({ townDir, dataDir, now })
//
// Its only work is noticing. It is its own small part of the engine, not a duty of the lead and
// not an agent: it reads the town's data, never a word an agent wrote, and it costs nothing.
// One look does, in this order:
//   1. what the watchdog does: a job whose worker died goes back to the queue;
//   2. stuck: a job whose worker still holds it but has not reported for longer than the
//      agent's limit is taken away, and counted as a failed try;
//   3. given up: a job that failed on its last try is reported, once, and reaches the lead;
//   4. late: a job past its due time is noted once; still open at a later look, at least an
//      hour on, it becomes one question for the owner, and is never asked about again;
//   5. a paused agent with work that is due: the lead is told, once for each pause;
//   6. a retired agent's waiting work: each job reaches the lead, once;
//   7. the lead's own pile of things to sort out: past ten, one question for the owner a day;
//   8. a question that still waits for the owner: a reminder, a set number of times, then no more.
// It starts nothing. What it hands the lead is a job that waits like any other: the guard still
// decides. And it does not run by itself: something outside the engine calls it on a clock,
// and that something is not switched on before slice 7b.

const { loadTown } = require('./town');
const { checkTown } = require('./checker');
const { isInterrupted } = require('./transaction');
const { createQueue } = require('./jobs');
const { createRuns } = require('./runs');
const { townDay } = require('./guard');
const { leadOf, SORT_OUT_KIND } = require('./hand-overs');
const { maxMinutesOf, MINUTE_MS } = require('./limits');
const { dataFolderProblem, withTownHeld } = require('./data-folder');
const { isPlainObject } = require('./record');
const { askOwner, openQuestions, remindOpen } = require('./questions');

// How long past its limit a run is left before it is taken away: the worker stops it itself at
// the limit, so the supervisor only acts when the worker did not.
const GRACE_MS = MINUTE_MS;
// How long after the first note of lateness a job must still be open to become a question.
const LATE_AGAIN_MS = 60 * MINUTE_MS;
// How many things to sort out may wait for the lead before the owner is asked.
const PILE = 10;
const OPEN_STATES = ['queued', 'running', 'waiting_budget', 'waiting_approval'];

function supervise({ townDir, dataDir, now, busyMs } = {}) {
  const at = new Date(now);
  if (now === undefined || now === null || Number.isNaN(at.getTime())) throw new Error('a look at the town needs the time, passed in');
  const ms = at.getTime();
  const refused = (rule, message) => ({ ok: false, refused: [{ rule, message }] });
  const wrongPlace = dataFolderProblem(townDir, dataDir);
  if (wrongPlace) return refused('data-folder', wrongPlace);

  const held = withTownHeld(dataDir, (db) => {
    if (isInterrupted(townDir)) return refused('town-interrupted', 'an operation on this town was cut short; put the town back first: hallward recover <town folder>');
    const town = loadTown(townDir);
    if (!checkTown(town).ok) return refused('town-refused', 'the check refuses this town, so it cannot be looked after');

    const clock = () => ms;
    const queue = createQueue(db, { now: clock });
    const runs = createRuns(db, { now: clock });
    const line = db.prepare('INSERT INTO timeline (ts, agent, job_id, kind, text) VALUES (?, ?, ?, ?, ?)');
    const lines = db.prepare('SELECT ts FROM timeline WHERE kind = ? AND job_id = ? ORDER BY id ASC');
    const records = town.agents.map((entry) => entry.record).filter(isPlainObject);
    const recordOf = (id) => records.find((r) => r.id === id) || null;
    const lead = leadOf(town);
    const seen = { stuck: [], gaveUp: [], late: [], questions: [], told: [] };

    // One question for the owner, held to one by its key. Returns whether it is new.
    const ask = (key, job, agent, text) => {
      if (!askOwner(db, { ts: ms, key, job, agent, text })) return false;
      seen.questions.push({ key, job, text });
      return true;
    };
    // One thing for the lead to sort out, held to one by its key. When there is no lead to
    // tell (none, or the matter is the lead's own), the owner is asked instead.
    const tellLead = (key, job, about, text) => {
      if (lead && lead.id !== about.agent && lead.job_kinds.includes(SORT_OUT_KIND)) {
        const made = queue.enqueue({
          agent: lead.id, kind: SORT_OUT_KIND, priority: 3, payload: { stuck: about, why: text }, idemKey: `supervisor:${key}`,
          agentVersion: lead.version, project: job ? job.project : null, parentJob: job ? job.id : null, maker: job ? job.maker || job.agent : about.agent,
        });
        if (made.created) seen.told.push({ key, leadJob: made.id, text });
        return made.created;
      }
      return ask(key, job ? job.id : null, about.agent, text);
    };

    // 1. What a dead worker left.
    const found = runs.closeAbandoned();

    // 2. Stuck: held, and silent for longer than the limit.
    for (const run of runs.stillOpen()) {
      const job = queue.get(run.job_id);
      if (!job || job.status !== 'running') continue;
      const minutes = maxMinutesOf(recordOf(run.agent));
      if (ms - run.started <= minutes * MINUTE_MS + GRACE_MS) continue;
      const why = `no report after ${Math.floor((ms - run.started) / MINUTE_MS)} minutes (the limit is ${minutes}); the supervisor took the job away`;
      const taken = runs.takeAway(run.id, why);
      if (!taken.ok) continue;
      const jobNow = taken.job || job.status;
      seen.stuck.push({ job: job.id, run: run.id, agent: run.agent, kind: job.kind, jobNow });
      line.run(ms, run.agent, job.id, 'stuck', `${run.agent} was stuck on job ${job.id} (${job.kind}): ${why}. The job is now ${jobNow}.`);
    }

    // 3. Given up: every try used. Reported once.
    for (const job of queue.list().filter((j) => j.status === 'dead')) {
      if (lines.get('gave_up', job.id)) continue;
      const text = `job ${job.id} (${job.kind} for ${job.agent}) was tried ${job.attempts} time(s) and is given up: ${job.error || 'no reason on record'}`;
      line.run(ms, job.agent, job.id, 'gave_up', text);
      seen.gaveUp.push({ job: job.id, agent: job.agent, kind: job.kind, tries: job.attempts });
      // The lead's own sorting job that is given up goes to the owner: it cannot go back to the lead.
      if (job.kind === SORT_OUT_KIND && lead && job.agent === lead.id) ask(`gave-up:${job.id}`, job.id, job.agent, text);
      else tellLead(`gave-up:${job.id}`, job, { job: job.id, agent: job.agent, kind: job.kind }, text);
    }

    // 4. Late: noted once; late again at a later look, one question.
    for (const job of queue.list().filter((j) => OPEN_STATES.includes(j.status) && j.due !== null && j.due < ms)) {
      const noted = lines.all('late', job.id);
      const by = Math.floor((ms - job.due) / MINUTE_MS);
      if (noted.length === 0) {
        line.run(ms, job.agent, job.id, 'late', `job ${job.id} (${job.kind} for ${job.agent}) is late by ${by} minute(s); it is ${job.status}`);
        seen.late.push({ job: job.id, agent: job.agent, kind: job.kind, times: 1 });
      } else if (noted.length === 1 && ms - noted[0].ts >= LATE_AGAIN_MS) {
        line.run(ms, job.agent, job.id, 'late', `job ${job.id} (${job.kind} for ${job.agent}) is still late, by ${by} minute(s); it is ${job.status}`);
        seen.late.push({ job: job.id, agent: job.agent, kind: job.kind, times: 2 });
        ask(`late:${job.id}`, job.id, job.agent, `Job ${job.id} (${job.kind} for ${job.agent}) is late for the second time, by ${by} minute(s), and is ${job.status}. Should it wait, go to someone else, or be dropped?`);
      }
    }

    // 5 and 6. Work that waits for an agent who is not working.
    const waiting = queue.list().filter((j) => j.status === 'queued' && j.next_run <= ms);
    for (const record of records.filter((r) => r.status === 'paused')) {
      const theirs = waiting.filter((j) => j.agent === record.id);
      if (!theirs.length) continue;
      tellLead(`paused-work:${record.id}:${record.version}`, null, { agent: record.id, jobs: theirs.map((j) => j.id) },
        `${record.id} is paused and has ${theirs.length} job(s) waiting that could be done now`);
    }
    for (const job of waiting) {
      const record = recordOf(job.agent);
      if (record && record.status !== 'retired') continue;
      tellLead(`ownerless:${job.id}`, job, { job: job.id, agent: job.agent, kind: job.kind },
        `job ${job.id} (${job.kind}) waits for ${job.agent}, who ${record ? 'is retired' : 'is not in this town'} and will never take it`);
    }

    // 7. The lead's own pile.
    if (lead) {
      const pile = queue.list().filter((j) => j.status === 'queued' && j.agent === lead.id && j.kind === SORT_OUT_KIND).length;
      if (pile > PILE) {
        ask(`pile:${townDay(town.settings, at)}`, null, lead.id, `${pile} things wait for ${lead.id} to sort out, more than ${PILE}. Something keeps going wrong; look at the timeline.`);
      }
    }

    // 8. Questions that still wait for the owner: reminded of a set number of times, then no more
    //    (docs/adr/0030).
    const reminders = remindOpen(db, { now: clock });

    const alive = db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE status = 'running'").get().n;
    return { ok: true, ...found, ...seen, reminded: reminders.reminded, alive };
  }, { busyMs });
  if (held.busy) return refused('town-busy', 'another program is changing this town right now; look again');
  return held.result;
}

module.exports = { supervise, openQuestions, GRACE_MS, LATE_AGAIN_MS, PILE };
