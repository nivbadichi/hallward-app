'use strict';
// The store and the job queue: the 12 tests of the old gateway (gateway/test/engine-jobs.test.js),
// copied with the code they test (docs/adr/0013). What each test asserts is unchanged, but for
// one list that had to grow: the tables, which slice 2b added `runs` to. Only the
// setup differs: the two files are read from the engine, and the queue is told that these tests'
// made-up kinds of job (k, triage, post) are kinds, because the engine's queue refuses a kind
// that is not in its table.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDb, migrate, SCHEMA_VERSION } = require('../src/store');
const jobs = require('../src/jobs');

const { BACKOFF_MS, DEFAULT_LEASE_MS } = jobs;
const TEST_KINDS = Object.freeze({ k: 'alone', triage: 'alone', post: 'ask' });
const createQueue = (db, options = {}) => jobs.createQueue(db, { ...options, kinds: TEST_KINDS });

// A queue on a fresh in-memory DB with a clock the test controls.
function setup(start = 1_000_000) {
  const clock = { t: start };
  const db = openDb(':memory:');
  return { db, clock, q: createQueue(db, { now: () => clock.t }) };
}

test('db: migrates to the latest schema, and migrating again is a no-op', () => {
  const db = openDb(':memory:');
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, SCHEMA_VERSION);
  assert.equal(migrate(db), SCHEMA_VERSION);
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((r) => r.name);
  // Changed once since the copy, and only here: slice 2b added the table of runs (docs/adr/0017).
  // And once more: step 10 added the letterbox's one row (docs/adr/0034), and step 11 the one
  // row that says who is awake (docs/adr/0036), and step 12 the reading of the owner's Claude limits (docs/adr/0050).
  assert.deepEqual(tables, ['approvals', 'awake', 'budget', 'events', 'jobs', 'letterbox', 'notes', 'questions', 'runs', 'timeline', 'usage_log']);
});

test('db: a file database survives reopening (restart safety)', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hq-')), 'data', 'hq.db');
  const a = createQueue(openDb(file));
  const { id } = a.enqueue({ agent: 'prudence', kind: 'triage', payload: { msg: 'x' } });
  const b = createQueue(openDb(file));
  assert.equal(b.get(id).status, 'queued');
  assert.deepEqual(b.get(id).payload, { msg: 'x' });
});

test('enqueue: requires agent and kind', () => {
  const { q } = setup();
  assert.throws(() => q.enqueue({ kind: 'x' }), /agent and kind/);
  assert.throws(() => q.enqueue({ agent: 'nigel' }), /agent and kind/);
});

test('enqueue: same idempotency key returns the existing job, no duplicate', () => {
  const { q } = setup();
  const a = q.enqueue({ agent: 'prudence', kind: 'triage', idemKey: 'gmail:123:triage' });
  const b = q.enqueue({ agent: 'prudence', kind: 'triage', idemKey: 'gmail:123:triage' });
  assert.equal(a.created, true);
  assert.deepEqual(b, { id: a.id, created: false });
  assert.deepEqual(q.stats(), { queued: 1 });
});

test('lease: priority first, then earliest due, then oldest', () => {
  const { q } = setup();
  const low = q.enqueue({ agent: 'a', kind: 'k', priority: 9 }).id;
  const lateDue = q.enqueue({ agent: 'b', kind: 'k', priority: 1, due: 5000 }).id;
  const soonDue = q.enqueue({ agent: 'c', kind: 'k', priority: 1, due: 100 }).id;
  assert.equal(q.lease('w1').id, soonDue);
  assert.equal(q.lease('w1').id, lateDue);
  assert.equal(q.lease('w1').id, low);
  assert.equal(q.lease('w1'), null);
});

test('lease: one running job per agent; other agents still run', () => {
  const { q } = setup();
  q.enqueue({ agent: 'nigel', kind: 'k' });
  q.enqueue({ agent: 'nigel', kind: 'k' });
  const r = q.enqueue({ agent: 'rupert', kind: 'k' }).id;
  const first = q.lease('w1');
  assert.equal(first.agent, 'nigel');
  assert.equal(q.lease('w2').id, r);
  assert.equal(q.lease('w3'), null, 'second nigel job waits');
  q.complete(first.id);
  assert.equal(q.lease('w3').agent, 'nigel');
});

test('lease: sets running, counts the attempt, and respects runAt', () => {
  const { q, clock } = setup();
  const { id } = q.enqueue({ agent: 'a', kind: 'k', runAt: clock.t + 1000 });
  assert.equal(q.lease('w'), null);
  clock.t += 1000;
  const j = q.lease('w');
  assert.equal(j.id, id);
  assert.equal(j.status, 'running');
  assert.equal(j.attempts, 1);
  assert.equal(j.worker, 'w');
  assert.equal(j.lease_until, clock.t + DEFAULT_LEASE_MS);
});

test('complete: stores the result and frees the agent', () => {
  const { q } = setup();
  const { id } = q.enqueue({ agent: 'a', kind: 'k' });
  q.lease('w');
  q.complete(id, { text: 'done' });
  const j = q.get(id);
  assert.equal(j.status, 'done');
  assert.deepEqual(j.result, { text: 'done' });
  assert.equal(j.worker, null);
});

test('fail: retries with backoff 1, 5, 25 min, then dead', () => {
  const { q, clock } = setup();
  const { id } = q.enqueue({ agent: 'a', kind: 'k', maxAttempts: 3 });
  for (const wait of BACKOFF_MS.slice(0, 2)) {
    q.lease('w');
    assert.equal(q.fail(id, new Error('boom')), 'queued');
    assert.equal(q.get(id).next_run, clock.t + wait);
    assert.equal(q.lease('w'), null, 'not before the backoff');
    clock.t += wait;
  }
  q.lease('w');
  assert.equal(q.fail(id, 'third'), 'dead');
  assert.equal(q.get(id).error, 'third');
  assert.deepEqual(q.stats(), { dead: 1 });
});

test('heartbeat: extends only the holder\'s lease', () => {
  const { q, clock } = setup();
  const { id } = q.enqueue({ agent: 'a', kind: 'k' });
  q.lease('w1');
  clock.t += 1000;
  assert.equal(q.heartbeat(id, 'w1'), true);
  assert.equal(q.get(id).lease_until, clock.t + DEFAULT_LEASE_MS);
  assert.equal(q.heartbeat(id, 'intruder'), false);
});

test('recover: expired leases go back to the queue; out of attempts goes dead', () => {
  const { q, clock } = setup();
  const keep = q.enqueue({ agent: 'a', kind: 'k', maxAttempts: 3 }).id;
  const last = q.enqueue({ agent: 'b', kind: 'k', maxAttempts: 1 }).id;
  const live = q.enqueue({ agent: 'c', kind: 'k' }).id;
  q.lease('w'); q.lease('w');
  clock.t += DEFAULT_LEASE_MS + 1;
  q.lease('w', { leaseMs: 10 * DEFAULT_LEASE_MS }); // c: still inside its lease
  assert.deepEqual(q.recover(), { requeued: 1, dead: 1 });
  assert.equal(q.get(keep).status, 'queued');
  assert.equal(q.get(last).status, 'dead');
  assert.equal(q.get(live).status, 'running');
  assert.equal(q.heartbeat(keep, 'w'), false, 'old worker lost the lease');
});

test('approvals: park, resume, or reject a running job', () => {
  const { q } = setup();
  const a = q.enqueue({ agent: 'pippa', kind: 'post' }).id;
  q.lease('w');
  assert.equal(q.awaitApproval(a), true);
  assert.equal(q.get(a).status, 'waiting_approval');
  assert.equal(q.lease('w'), null, 'parked jobs are not leased');
  assert.equal(q.resumeApproved(a), true);
  assert.equal(q.lease('w').id, a);
  assert.equal(q.awaitApproval(a), true);
  q.reject(a, 'user said no');
  assert.equal(q.get(a).status, 'failed');
  assert.equal(q.resumeApproved(a), false);
});
