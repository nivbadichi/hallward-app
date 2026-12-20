'use strict';
// Runs: one record for every attempt at a job, and the ledger they add up to (docs/adr/0017).
//
// A run is opened when a worker that holds a job starts on it, and closed once with one of
// four outcomes. The ledger tells them apart, because "nothing happened" can mean three things:
//   result    it ran and there is a result
//   nothing   it ran and found nothing to do
//   failed    it ran and failed
//   not_run   it did not run at all
//
// Closing a run and moving its job happen in one step of the data file, so the record and the
// queue can never disagree. A run is closed once and never changed afterwards, and no run is
// ever deleted: the ledger only grows.
//
// Nothing here takes a job out of the queue. Whoever does that (the guard and its worker, in
// slice 3) opens the run; in this slice only the tests do.

const { tx } = require('./store');
const { createQueue } = require('./jobs');

const OUTCOMES = Object.freeze(['result', 'nothing', 'failed', 'not_run']);
const LEDGER_WORDS = Object.freeze({
  result: 'ran, with a result',
  nothing: 'ran and found nothing',
  failed: 'ran and failed',
  not_run: 'did not run',
  open: 'running now',
});

const isText = (v) => typeof v === 'string' && v.trim().length > 0;
const isTextList = (v) => Array.isArray(v) && v.length > 0 && v.every(isText);

function createRuns(db, { now = () => Date.now(), kinds } = {}) {
  const queue = createQueue(db, kinds ? { now, kinds } : { now });
  const q = {
    job: db.prepare('SELECT * FROM jobs WHERE id = ?'),
    insert: db.prepare(`INSERT INTO runs (job_id, attempt, agent, agent_version, worker, started, ended, outcome, reason)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    get: db.prepare('SELECT * FROM runs WHERE id = ?'),
    close: db.prepare(`UPDATE runs SET ended = ?, outcome = ?, reason = ?, result_json = ?, checked_json = ?, error = ?, cost_usd = ?
                       WHERE id = ? AND outcome IS NULL`),
    uncount: db.prepare('UPDATE runs SET attempt = NULL WHERE id = ?'),
    open: db.prepare('SELECT * FROM runs WHERE outcome IS NULL ORDER BY id ASC'),
    all: db.prepare('SELECT * FROM runs ORDER BY id ASC'),
    forJob: db.prepare('SELECT * FROM runs WHERE job_id = ? ORDER BY id ASC'),
    counts: db.prepare("SELECT COALESCE(outcome, 'open') AS outcome, COUNT(*) AS n FROM runs GROUP BY COALESCE(outcome, 'open')"),
    line: db.prepare('INSERT INTO timeline (ts, agent, job_id, kind, text) VALUES (?, ?, ?, ?, ?)'),
  };
  const row = (r) => r && {
    ...r,
    result: r.result_json ? JSON.parse(r.result_json) : null,
    checked: r.checked_json ? JSON.parse(r.checked_json) : null,
    ledger: LEDGER_WORDS[r.outcome === null ? 'open' : r.outcome],
  };
  // The worker still holds the job for the attempt this run is about.
  const holds = (run, job) => Boolean(job) && job.status === 'running' && job.worker === run.worker && job.attempts === run.attempt;

  // Opens the run for a job this worker holds. Returns the run's id.
  function open(jobId, worker) {
    if (!isText(worker)) throw new Error('open: a run needs the name of its worker');
    return tx(db, () => {
      const job = q.job.get(jobId);
      if (!job) throw new Error(`open: there is no job ${jobId}`);
      if (job.status !== 'running' || job.worker !== worker) {
        throw new Error(`open: job ${jobId} is not held by "${worker}" (it is ${job.status}); a run is opened by the worker that took the job`);
      }
      if (!Number.isInteger(job.agent_version)) {
        throw new Error(`open: job ${jobId} was not pinned to a version of its agent, so nothing can say which agent would run it`);
      }
      const r = q.insert.run(job.id, job.attempts, job.agent, job.agent_version, worker, now(), null, null, null);
      return Number(r.lastInsertRowid);
    });
  }

  // Closes a run, once, and moves its job to match:
  //   result, nothing  the job is done           (checked: what was looked at, as sentences)
  //   failed           the job waits and is tried again, or is dead after its last try  (error)
  //   not_run          the job goes back to the queue and the attempt is not counted    (reason)
  // cost is what the body reported in dollars, or null for "not reported".
  // Returns { ok: true, job: its new status }, or { ok: false, lost: true } when the worker no
  // longer holds the job (its lease ran out and the job went back): then the job is not touched,
  // so a late report can never finish a job that somebody else now holds.
  function close(runId, { outcome, reason = null, result = null, checked = null, error = null, cost = null, final = false, forMoney = false } = {}) {
    if (!OUTCOMES.includes(outcome)) throw new Error(`close: the outcome of a run is one of ${OUTCOMES.join(', ')}`);
    if (['result', 'nothing'].includes(outcome) && !isTextList(checked)) {
      throw new Error('close: a run that ran says what it checked, as a list of sentences: a "done" is what was checked, not what was hoped');
    }
    if (outcome === 'failed' && !isText(error)) throw new Error('close: a run that failed says what went wrong');
    if (outcome === 'not_run' && !isText(reason)) throw new Error('close: a run that did not run says why');
    if (!(cost === null || (typeof cost === 'number' && Number.isFinite(cost) && cost >= 0))) {
      throw new Error('close: the cost is an amount from 0, or empty when it was not reported');
    }
    return tx(db, () => {
      const run = q.get.get(runId);
      if (!run) throw new Error(`close: there is no run ${runId}`);
      if (run.outcome !== null) throw new Error(`close: run ${runId} is already closed (${run.outcome}); a run is recorded once`);
      const job = q.job.get(run.job_id);
      const t = now();
      if (!holds(run, job)) {
        const why = 'the worker lost its hold on the job before it reported, so its report was not used';
        q.close.run(t, 'failed', why, null, null, why, cost, runId);
        q.line.run(t, run.agent, run.job_id, 'run_closed', `run ${runId} of job ${run.job_id}: ${LEDGER_WORDS.failed} (${why})`);
        return { ok: false, lost: true };
      }
      let status;
      if (outcome === 'result' || outcome === 'nothing') {
        queue.complete(job.id, outcome === 'result' ? result : null);
        status = 'done';
      } else if (outcome === 'failed') {
        status = queue.fail(job.id, error, { final: final === true, forMoney: forMoney === true });
        // A run that only ran short of today's money gives its attempt back (jobs.js, fail): it is
        // taken off this run too, so the next real attempt carries that number. A failed run with no
        // attempt is how the worker knows the job was stopped short (docs/adr/0045).
        if (status === 'waiting_budget') q.uncount.run(runId);
      } else {
        // Nothing was tried, so the attempt is given back to the job and taken off this run:
        // the next real attempt will carry that number.
        queue.release(job.id, run.worker);
        q.uncount.run(runId);
        status = 'queued';
      }
      const errorText = outcome === 'failed' ? String(error).slice(0, 2000) : null;
      q.close.run(t, outcome, reason, outcome === 'result' ? JSON.stringify(result) : null,
        checked ? JSON.stringify(checked) : null, errorText, cost, runId);
      const detail = outcome === 'failed' ? errorText : outcome === 'not_run' ? reason : null;
      q.line.run(t, run.agent, run.job_id, 'run_closed', `run ${runId} of job ${run.job_id}: ${LEDGER_WORDS[outcome]}${detail ? ` (${detail})` : ''}`);
      return { ok: true, job: status };
    });
  }

  // Records that a job did not run, for a job nobody took: it stays in the queue as it is.
  // (The guard of slice 3 uses this when it will not start a job.) Returns the run's id.
  function skip(jobId, reason) {
    if (!isText(reason)) throw new Error('skip: a job that did not run says why');
    return tx(db, () => {
      const job = q.job.get(jobId);
      if (!job) throw new Error(`skip: there is no job ${jobId}`);
      if (job.status !== 'queued') throw new Error(`skip: job ${jobId} is ${job.status}; only a job waiting in the queue can be marked as not run`);
      const t = now();
      const r = q.insert.run(job.id, null, job.agent, job.agent_version, null, t, t, 'not_run', reason);
      const id = Number(r.lastInsertRowid);
      q.line.run(t, job.agent, job.id, 'run_closed', `run ${id} of job ${job.id}: ${LEDGER_WORDS.not_run} (${reason})`);
      return id;
    });
  }

  // After a stop: jobs whose lease ran out go back to the queue (the queue's own recover), and
  // every run left open by a worker that no longer holds its job is closed as failed, so no
  // run stays "running now" for ever. Returns { requeued, dead, closed }.
  function closeAbandoned() {
    return tx(db, () => {
      const recovered = queue.recover();
      const t = now();
      let closed = 0;
      for (const run of q.open.all()) {
        if (holds(run, q.job.get(run.job_id))) continue;
        const why = 'the worker stopped before it reported';
        q.close.run(t, 'failed', why, null, null, why, null, run.id);
        q.line.run(t, run.agent, run.job_id, 'run_closed', `run ${run.id} of job ${run.job_id}: ${LEDGER_WORDS.failed} (${why})`);
        closed += 1;
      }
      return { ...recovered, closed };
    });
  }

  // Takes a job away from a worker that still holds it but has not reported for too long (the
  // supervisor's act, docs/adr/0023). The run is closed as failed and the job is counted as a
  // failed try: it waits and is tried again, or is given up after its last try. A report that
  // comes afterwards finds its run closed and is not used.
  // Returns { ok: true, job: its new status }, or { ok: false } when the run was already closed.
  function takeAway(runId, why) {
    if (!isText(why)) throw new Error('takeAway: a run that is stopped says why');
    return tx(db, () => {
      const run = q.get.get(runId);
      if (!run) throw new Error(`takeAway: there is no run ${runId}`);
      if (run.outcome !== null) return { ok: false };
      const job = q.job.get(run.job_id);
      const t = now();
      const status = holds(run, job) ? queue.fail(job.id, why) : null;
      q.close.run(t, 'failed', why, null, null, why, null, runId);
      q.line.run(t, run.agent, run.job_id, 'run_closed', `run ${runId} of job ${run.job_id}: ${LEDGER_WORDS.failed} (${why})`);
      return { ok: true, job: status };
    });
  }

  // How many runs ended each way: { result, nothing, failed, not_run, open }, zeros included.
  function ledger() {
    const counts = { result: 0, nothing: 0, failed: 0, not_run: 0, open: 0 };
    for (const r of q.counts.all()) counts[r.outcome] = r.n;
    return counts;
  }

  return {
    open, close, skip, closeAbandoned, takeAway, ledger,
    stillOpen: () => q.open.all().map(row),
    get: (id) => row(q.get.get(id)),
    list: () => q.all.all().map(row),
    forJob: (jobId) => q.forJob.all(jobId).map(row),
  };
}

module.exports = { createRuns, OUTCOMES, LEDGER_WORDS };
