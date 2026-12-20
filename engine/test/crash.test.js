'use strict';
// Surviving a crash: a worker that dies in the middle of a job, a job that takes longer than one
// lease, and the watchdog's look. A "kill" here is a body that throws an error marked `killed`:
// the worker then records nothing and tidies nothing, as when a real program dies. No test here
// starts Claude or any other program.

const test = require('node:test');
const assert = require('node:assert/strict');
const { startNext, startJob } = require('../src/worker');
const { standIn } = require('../src/stand-in');
const { lookAfter } = require('../src/watchdog');
const { takeEvent } = require('../src/events');
const { openData } = require('../src/data-folder');
const { DEFAULT_LEASE_MS } = require('../src/jobs');
const { NOW, townWithFiles, operateOn, everything, run } = require('./helpers');

const NOW_MS = new Date(NOW).getTime();
const later = (ms) => new Date(NOW_MS + ms).toISOString();
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const must = (result) => {
  assert.equal(result.ok, true, JSON.stringify(result.refused || result));
  return result;
};
const killed = () => { const error = new Error('the program was killed'); error.killed = true; throw error; };

function openTown(t) {
  const place = townWithFiles(t);
  must(operateOn(place, 'budget', { scope: 'town', id: null, amount: 10 }));
  must(operateOn(place, 'budget', { scope: 'district', id: 'planning', amount: 4 }));
  must(operateOn(place, 'budget', { scope: 'agent', id: 'prudence', amount: 2 }));
  must(operateOn(place, 'open', {}));
  return place;
}
const mail = (place, key) => must(takeEvent({ townDir: place.dir, dataDir: place.data, event: { source: 'mail', type: 'new', key, payload: { id: key } }, now: NOW })).jobs[0];
const next = (place, body, extra = {}) => startNext({ townDir: place.dir, dataDir: place.data, body, now: NOW, ...extra });

function dataOf(place) {
  const db = openData(place.data);
  try {
    return {
      jobs: db.prepare('SELECT * FROM jobs ORDER BY id').all(),
      runs: db.prepare('SELECT * FROM runs ORDER BY id').all(),
      timeline: db.prepare('SELECT * FROM timeline ORDER BY id').all(),
    };
  } finally {
    db.close();
  }
}

test('the engine is killed in the middle of a job: after the restart the job runs once more and is recorded once', async (t) => {
  const place = openTown(t);
  const job = mail(place, 'message-1');
  const before = everything(place);

  await assert.rejects(() => next(place, standIn({ triage_email: killed })), (error) => error.killed === true);
  const dead = dataOf(place);
  assert.deepEqual([dead.jobs[0].status, dead.jobs[0].attempts, dead.jobs[0].worker], ['running', 1, 'worker-1'], 'the job is left as the dead worker held it');
  assert.deepEqual(dead.runs.map((r) => r.outcome), [null], 'its run is left open');

  // A restart right away finds the job still held: the dead worker's lease has not run out yet.
  const tooSoon = must(await next(place, standIn(), { now: later(1000) }));
  assert.equal(tooSoon.started, null);

  // Once the lease has run out, the next start puts the job back and runs it again.
  const body = standIn({ triage_email: { outcome: 'result', result: { tasks: 2 }, checked: ['two tasks are in the list'] } });
  const again = must(await next(place, body, { now: later(DEFAULT_LEASE_MS + 1) })).started;
  assert.deepEqual([again.job, again.outcome, again.jobNow, again.lost], [job.id, 'result', 'done', false]);
  assert.equal(body.calls.length, 1);
  assert.equal(body.calls[0].job.attempt, 2);

  const after = dataOf(place);
  assert.deepEqual(after.jobs.map((j) => [j.status, j.attempts, JSON.parse(j.result_json)]), [['done', 2, { tasks: 2 }]]);
  assert.deepEqual(after.runs.map((r) => [r.attempt, r.outcome, r.reason]), [
    [1, 'failed', 'the worker stopped before it reported'],
    [2, 'result', null],
  ]);
  assert.equal(after.runs.filter((r) => r.outcome === 'result').length, 1, 'recorded once');
  assert.equal(must(await next(place, body, { now: later(2 * DEFAULT_LEASE_MS) })).started, null, 'and never a third time');
  assert.deepEqual(everything(place), before);
});

test('a job killed on every try is given up after its last try, with every try on record', async (t) => {
  const place = openTown(t);
  mail(place, 'message-1');
  for (let n = 0; n < 3; n += 1) {
    await assert.rejects(() => next(place, standIn({ triage_email: killed }), { now: later(n * (DEFAULT_LEASE_MS + 1)) }), (error) => error.killed === true);
  }
  assert.equal(must(await next(place, standIn(), { now: later(3 * (DEFAULT_LEASE_MS + 1)) })).started, null);
  const data = dataOf(place);
  assert.deepEqual([data.jobs[0].status, data.jobs[0].attempts, data.jobs[0].error], ['dead', 3, 'lease expired']);
  assert.deepEqual(data.runs.map((r) => [r.attempt, r.outcome]), [[1, 'failed'], [2, 'failed'], [3, 'failed']]);
});

test('a body that works longer than one lease is not taken for dead: its hold is renewed while it works', async (t) => {
  const place = openTown(t);
  const job = mail(place, 'message-1');
  const slow = standIn({ triage_email: async () => { await sleep(400); return { outcome: 'result', result: { slow: true }, checked: ['it took its time'] }; } });

  // A lease of 120 ms, renewed every 30 ms, for a job that takes 400 ms.
  const working = next(place, slow, { leaseMs: 120, beatMs: 30 });
  await sleep(250);
  // Another worker comes by, well after the first lease would have run out.
  const other = must(await next(place, standIn(), { now: later(250), worker: 'worker-2' }));
  assert.equal(other.started, null, 'the job is still held, so nobody else takes it');
  assert.deepEqual(dataOf(place).runs.map((r) => r.outcome), [null], 'and its run was not closed under it');

  const done = must(await working).started;
  assert.deepEqual([done.job, done.outcome, done.lost, done.jobNow], [job.id, 'result', false, 'done']);
  const data = dataOf(place);
  assert.deepEqual(data.runs.map((r) => [r.attempt, r.outcome]), [[1, 'result']]);
  assert.ok(data.runs[0].ended - data.runs[0].started >= 350, 'the run is stamped with how long it really took');
});

test('without renewing, the same slow job is taken for dead, done by another worker, and the late report is not used', async (t) => {
  const place = openTown(t);
  const job = mail(place, 'message-1');
  const slow = standIn({ triage_email: async () => { await sleep(300); return { outcome: 'result', result: { by: 'the slow one' }, checked: ['looked'] }; } });

  const working = next(place, slow, { leaseMs: 100, beatMs: 0 });
  await sleep(50);
  const quick = standIn({ triage_email: { outcome: 'result', result: { by: 'the quick one' }, checked: ['looked'] } });
  const other = must(await next(place, quick, { now: later(200), worker: 'worker-2' })).started;
  assert.deepEqual([other.job, other.outcome, other.jobNow], [job.id, 'result', 'done']);

  const late = must(await working).started;
  assert.deepEqual([late.lost, late.jobNow], [true, null]);
  const data = dataOf(place);
  assert.deepEqual(JSON.parse(data.jobs[0].result_json), { by: 'the quick one' }, 'the job was finished once, by the worker that held it');
  assert.equal(data.runs.filter((r) => r.outcome === 'result').length, 1);
});

test('the watchdog puts back only what died, says so once, and starts nothing', async (t) => {
  const place = openTown(t);
  must(operateOn(place, 'budget', { scope: 'district', id: 'town-hall', amount: 2 }));
  must(operateOn(place, 'budget', { scope: 'agent', id: 'douglas', amount: 1 }));
  mail(place, 'message-1');
  must(takeEvent({ townDir: place.dir, dataDir: place.data, event: { source: 'owner', type: 'message', key: 'chat-1' }, now: NOW }));

  // Douglas's worker dies; Prudence's is alive and working when the watchdog looks.
  await assert.rejects(() => next(place, standIn({ answer_owner: killed })), (error) => error.killed === true);
  const alive = next(place, standIn({ triage_email: async () => { await sleep(300); return { outcome: 'nothing', checked: ['looked'] }; } }),
    { now: later(DEFAULT_LEASE_MS), worker: 'worker-2' });
  await sleep(50);

  const at = { townDir: place.dir, dataDir: place.data, now: later(DEFAULT_LEASE_MS + 10) };
  assert.deepEqual(lookAfter(at), { ok: true, requeued: 1, dead: 0, closed: 1, alive: 1 });
  const seen = dataOf(place);
  assert.deepEqual(seen.jobs.map((j) => [j.agent, j.status]), [['prudence', 'running'], ['douglas', 'queued']]);
  assert.equal(seen.timeline.filter((line) => line.kind === 'watchdog').length, 1);
  assert.match(seen.timeline.find((line) => line.kind === 'watchdog').text, /1 job\(s\) put back in the queue, 0 out of tries, 1 run\(s\) closed as failed/);

  assert.deepEqual(lookAfter(at), { ok: true, requeued: 0, dead: 0, closed: 0, alive: 1 }, 'a second look finds nothing and says nothing');
  assert.equal(dataOf(place).timeline.filter((line) => line.kind === 'watchdog').length, 1);
  assert.equal(dataOf(place).runs.filter((r) => r.outcome === 'result' || r.outcome === 'nothing').length, 0, 'the watchdog ran no job');

  assert.equal(must(await alive).started.outcome, 'nothing');
  assert.throws(() => lookAfter({ townDir: place.dir, dataDir: place.data }), /needs the time/);
  assert.equal(lookAfter({ townDir: place.dir, dataDir: place.dir, now: NOW }).ok, false);
});

test('the watch command: one look, in plain words', async (t) => {
  const place = openTown(t);
  const tail = ['--data', place.data];
  assert.deepEqual(run(['watch', place.dir, ...tail]).out.split('\n'), ['Nothing was left behind by a stopped worker.', '0 job(s) are being worked on now.']);

  const job = mail(place, 'message-1');
  await assert.rejects(() => startJob({ townDir: place.dir, dataDir: place.data, body: standIn({ triage_email: killed }), now: later(-DEFAULT_LEASE_MS - 1), jobId: job.id }), (error) => error.killed === true);
  const seen = run(['watch', place.dir, ...tail]);
  assert.equal(seen.code, 0);
  assert.deepEqual(seen.out.split('\n'), [
    'A worker stopped in the middle: 1 job(s) put back in the queue, 0 out of tries, 1 run(s) closed as failed. Nothing was started.',
    '0 job(s) are being worked on now.',
  ]);
  assert.equal(run(['watch', place.dir, 'now', ...tail]).code, 2);
});
