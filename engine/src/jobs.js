'use strict';
// The works yard: a job queue that survives a restart. Copied from the old gateway's
// engine/jobs.js with its 12 tests (docs/adr/0013).
// queued -> running -> done | failed -> queued (after a wait) | dead | waiting_approval
// - Leases: a running job holds lease_until; heartbeat() extends it; recover() puts back the
//   jobs whose lease ran out.
// - No duplicates: enqueue() with an idemKey returns the job that is already there.
// - One running job per agent at a time, so an agent never works two jobs at once.
// - Only a kind in the engine's table can become a job. Its level is read from that table when
//   it is needed, and is never stored in the row, so no stored value can raise it.
//
// Nothing in this slice calls lease(): jobs are made and wait. Starting them is the guard's
// work, in slice 3.
const { tx } = require('./store');
const { JOB_KINDS, levelOf } = require('./job-kinds');

const MIN = 60 * 1000;
const BACKOFF_MS = [1 * MIN, 5 * MIN, 25 * MIN]; // after attempt 1, 2, 3+
const DEFAULT_LEASE_MS = 2 * MIN;

// kinds is the table of job kinds this queue accepts. It is the engine's own table unless a
// test passes another; it is never read from a file, an event or a payload.
function createQueue(db, { now = () => Date.now(), kinds = JOB_KINDS } = {}) {
  const q = {
    insert: db.prepare(`INSERT INTO jobs (created, agent, kind, priority, due, next_run, max_attempts, idem_key, payload_json, event_id, trigger, agent_version, project, parent_job, maker)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
    letGo: db.prepare(`UPDATE jobs SET status = 'queued', attempts = attempts - 1, next_run = ?, lease_until = NULL, worker = NULL
                       WHERE id = ? AND status = 'running' AND worker = ?`),
    byIdem: db.prepare('SELECT id FROM jobs WHERE idem_key = ?'),
    get: db.prepare('SELECT * FROM jobs WHERE id = ?'),
    pick: db.prepare(`SELECT * FROM jobs j WHERE status = 'queued' AND next_run <= ?
                        AND NOT EXISTS (SELECT 1 FROM jobs r WHERE r.status = 'running' AND r.agent = j.agent)
                      ORDER BY priority ASC, COALESCE(due, 9e15) ASC, id ASC LIMIT 1`),
    start: db.prepare(`UPDATE jobs SET status = 'running', attempts = attempts + 1, lease_until = ?, worker = ? WHERE id = ?`),
    beat: db.prepare(`UPDATE jobs SET lease_until = ? WHERE id = ? AND status = 'running' AND worker = ?`),
    finish: db.prepare(`UPDATE jobs SET status = ?, result_json = ?, error = ?, lease_until = NULL, worker = NULL, finished = ? WHERE id = ?`),
    retry: db.prepare(`UPDATE jobs SET status = 'queued', next_run = ?, error = ?, lease_until = NULL, worker = NULL WHERE id = ?`),
    park: db.prepare(`UPDATE jobs SET status = 'waiting_approval', lease_until = NULL, worker = NULL WHERE id = ? AND status = 'running'`),
    resume: db.prepare(`UPDATE jobs SET status = 'queued', next_run = ? WHERE id = ? AND status = 'waiting_approval'`),
    parkWaiting: db.prepare("UPDATE jobs SET status = 'waiting_approval' WHERE id = ? AND status = 'queued'"),
    expired: db.prepare(`SELECT * FROM jobs WHERE status = 'running' AND lease_until < ?`),
    waiting: db.prepare(`SELECT * FROM jobs j WHERE status = 'queued' AND next_run <= ?
                           AND NOT EXISTS (SELECT 1 FROM jobs r WHERE r.status = 'running' AND r.agent = j.agent)
                         ORDER BY priority ASC, COALESCE(due, 9e15) ASC, id ASC`),
    busy: db.prepare("SELECT 1 AS yes FROM jobs WHERE status = 'running' AND agent = ? LIMIT 1"),
    hold: db.prepare("UPDATE jobs SET status = 'waiting_budget' WHERE id = ? AND status = 'queued'"),
    holdGivenBack: db.prepare(`UPDATE jobs SET status = 'waiting_budget', attempts = attempts - 1, next_run = ?, error = ?, lease_until = NULL, worker = NULL
                               WHERE id = ? AND status = 'running'`),
    wake: db.prepare("UPDATE jobs SET status = 'queued' WHERE status = 'waiting_budget'"),
    counts: db.prepare('SELECT status, COUNT(*) AS n FROM jobs GROUP BY status'),
    all: db.prepare('SELECT * FROM jobs ORDER BY id ASC'),
  };
  const row = (r) => r && { ...r, payload: JSON.parse(r.payload_json), result: r.result_json ? JSON.parse(r.result_json) : null };

  // Adds a job. Returns { id, created } where created is false when idemKey already existed.
  // agentVersion is the version of the agent's record at this moment: the job is pinned to it.
  function enqueue({ agent, kind, payload = {}, priority = 5, due = null, idemKey = null, maxAttempts = 3, eventId = null, runAt = null, trigger = null, agentVersion = null, project = null, parentJob = null, maker = null }) {
    if (!agent || !kind) throw new Error('enqueue: agent and kind are required');
    if (typeof kind !== 'string' || !Object.hasOwn(kinds, kind)) {
      if (kinds === JOB_KINDS) levelOf(kind); // throws, and says whether the kind is a "never"
      throw new Error(`enqueue: "${kind}" is not in the table of job kinds`);
    }
    return tx(db, () => {
      if (idemKey) {
        const hit = q.byIdem.get(idemKey);
        if (hit) return { id: hit.id, created: false };
      }
      const t = now();
      const r = q.insert.run(t, agent, kind, priority, due, runAt ?? t, maxAttempts, idemKey, JSON.stringify(payload), eventId, trigger, agentVersion, project, parentJob, maker);
      return { id: Number(r.lastInsertRowid), created: true };
    });
  }

  // Claims the next runnable job for this worker, or null. Atomic, so two workers never get the same job.
  function lease(worker, { leaseMs = DEFAULT_LEASE_MS } = {}) {
    return tx(db, () => {
      const j = q.pick.get(now());
      if (!j) return null;
      q.start.run(now() + leaseMs, worker, j.id);
      return row(q.get.get(j.id));
    });
  }

  // The jobs that could be taken now, best first, without taking any. The guard looks at
  // these one by one and decides which may start (guard.js).
  const due = () => q.waiting.all(now()).map(row);

  // Claims one named job for this worker, or null when it cannot be claimed: it is not waiting
  // in the queue, or its agent is already at work on another job.
  function take(id, worker, { leaseMs = DEFAULT_LEASE_MS } = {}) {
    return tx(db, () => {
      const j = q.get.get(id);
      if (!j || j.status !== 'queued' || q.busy.get(j.agent)) return null;
      q.start.run(now() + leaseMs, worker, j.id);
      return row(q.get.get(j.id));
    });
  }

  // A job that may not start because the money for today is used up waits apart from the queue,
  // and comes back when the guard looks again (a new day, or a budget the owner raised).
  const holdForBudget = (id) => q.hold.run(id).changes === 1;
  const wakeBudgetHolds = () => Number(q.wake.run().changes);

  // Extends a lease. Returns false if the worker no longer holds the job (it was recovered or finished).
  const heartbeat = (id, worker, leaseMs = DEFAULT_LEASE_MS) => q.beat.run(now() + leaseMs, id, worker).changes === 1;

  const complete = (id, result = null) => { q.finish.run('done', JSON.stringify(result), null, now(), id); };

  // Records a failure: retries after a wait, or marks the job dead after max_attempts. Returns the new status.
  // final: this failure is not to be tried again by itself, whatever tries are left (a run that
  // was stopped at its ceiling would only spend the same money again, docs/adr/0031).
  // forMoney: the run was stopped only because it was told less than a whole run may spend (what was
  // left today); the job is not lost but waits for money, and the attempt is given back, as release
  // does: running short of today's money is not a try that went wrong. It cannot come back round and
  // round: the worker starts such a job again only on a fresh day, and only when the guard gives it
  // money; and on a day it is given the whole of what a fresh day can give, a stop at the ceiling is
  // final (docs/adr/0045).
  function fail(id, error, { final = false, forMoney = false } = {}) {
    return tx(db, () => {
      const j = q.get.get(id);
      if (!j) throw new Error(`fail: no job ${id}`);
      const msg = String(error?.message || error).slice(0, 2000);
      if (forMoney) {
        q.holdGivenBack.run(now(), msg, id);
        return 'waiting_budget';
      }
      if (final || j.attempts >= j.max_attempts) {
        q.finish.run('dead', null, msg, now(), id);
        return 'dead';
      }
      q.retry.run(now() + BACKOFF_MS[Math.min(j.attempts, BACKOFF_MS.length) - 1], msg, id);
      return 'queued';
    });
  }

  // Puts a job back that was taken but did not run. The attempt is not counted and there is no
  // wait: nothing was tried. Returns false if the worker no longer holds the job.
  const release = (id, worker, { runAt = null } = {}) => q.letGo.run(runAt ?? now(), id, worker).changes === 1;

  // Parks a running job until the owner decides. resumeApproved() puts it back in the queue.
  const awaitApproval = (id) => q.park.run(id).changes === 1;
  // Parks a job that has not started: it needs the owner's yes before it may (docs/adr/0030).
  const parkForYes = (id) => q.parkWaiting.run(id).changes === 1;
  const resumeApproved = (id) => q.resume.run(now(), id).changes === 1;
  const reject = (id, why = 'rejected') => { q.finish.run('failed', null, why, now(), id); };

  // After a crash or restart: jobs whose lease ran out go back to the queue (or dead if out of attempts).
  function recover() {
    return tx(db, () => {
      let requeued = 0, dead = 0;
      for (const j of q.expired.all(now())) {
        if (j.attempts >= j.max_attempts) { q.finish.run('dead', null, 'lease expired', now(), j.id); dead++; }
        else { q.retry.run(now(), 'lease expired', j.id); requeued++; }
      }
      return { requeued, dead };
    });
  }

  const get = (id) => row(q.get.get(id));
  const stats = () => Object.fromEntries(q.counts.all().map((r) => [r.status, r.n]));
  const list = () => q.all.all().map(row);

  return { enqueue, lease, due, take, holdForBudget, wakeBudgetHolds, heartbeat, complete, fail, release, awaitApproval, parkForYes, resumeApproved, reject, recover, get, stats, list };
}

module.exports = { createQueue, BACKOFF_MS, DEFAULT_LEASE_MS };
