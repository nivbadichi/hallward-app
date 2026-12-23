'use strict';
// Runs, the version pin and the ledger. The attempts here are scripted: the test itself takes a
// job out of the queue and says how the attempt ended. Nothing in the engine does that before
// slice 3, and no test here starts Claude or any other program.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { openDb, SCHEMA_VERSION } = require('../src/store');
const { createQueue, DEFAULT_LEASE_MS, BACKOFF_MS } = require('../src/jobs');
const { createRuns, OUTCOMES, LEDGER_WORDS } = require('../src/runs');
const { pinnedAgent } = require('../src/pinned-agent');
const { takeEvent } = require('../src/events');
const { openData } = require('../src/data-folder');
const { Killed } = require('../src/transaction');
const {
  NOW, townWithFiles, operateOn, everything, run, readRecord,
} = require('./helpers');

const NOW_MS = new Date(NOW).getTime();
const CHECKED = ['the inbox was read to its end'];
const must = (result) => {
  assert.equal(result.ok, true, JSON.stringify(result.refused || result));
  return result;
};
const mail = (place, key) => must(takeEvent({ townDir: place.dir, dataDir: place.data, event: { source: 'mail', type: 'new', key, payload: { id: key } }, now: NOW }));

// A queue and its runs in memory, with a clock the test moves, and jobs that are pinned.
function yard() {
  const clock = { t: 1_000_000 };
  const db = openDb(':memory:');
  const now = () => clock.t;
  const queue = createQueue(db, { now });
  const runs = createRuns(db, { now });
  const job = (agent = 'prudence', extra = {}) => queue.enqueue({ agent, kind: 'research', agentVersion: 1, ...extra }).id;
  return { db, clock, queue, runs, job };
}

// The data of a town on disk, for the tests that go through real events.
function onDisk(t, place) {
  const db = openData(place.data);
  t.after(() => { try { db.close(); } catch { /* already closed */ } });
  const now = () => NOW_MS;
  return { db, queue: createQueue(db, { now }), runs: createRuns(db, { now }) };
}

// ---------- the ledger ----------

test('three scripted jobs land in the three ledger states, and a fourth has a result', () => {
  const { queue, runs, job, clock } = yard();
  const ids = { nothing: job('prudence'), failed: job('nigel'), notRun: job('rupert'), result: job('pippa') };
  const taken = {};
  for (let i = 0; i < 4; i += 1) { const j = queue.lease('worker-1'); taken[j.id] = runs.open(j.id, 'worker-1'); }

  assert.deepEqual(runs.ledger(), { result: 0, nothing: 0, failed: 0, not_run: 0, open: 4 });
  assert.deepEqual(runs.close(taken[ids.nothing], { outcome: 'nothing', checked: CHECKED }), { ok: true, job: 'done' });
  assert.deepEqual(runs.close(taken[ids.failed], { outcome: 'failed', error: 'the mail app did not answer' }), { ok: true, job: 'queued' });
  assert.deepEqual(runs.close(taken[ids.notRun], { outcome: 'not_run', reason: 'the town is frozen' }), { ok: true, job: 'queued' });
  assert.deepEqual(runs.close(taken[ids.result], { outcome: 'result', result: { note: 'three tasks made' }, checked: ['the three tasks are in the list'], cost: 0.04 }), { ok: true, job: 'done' });

  assert.deepEqual(runs.ledger(), { result: 1, nothing: 1, failed: 1, not_run: 1, open: 0 });
  assert.deepEqual(runs.list().map((r) => [r.job_id, r.outcome, r.ledger]), [
    [ids.nothing, 'nothing', 'ran and found nothing'],
    [ids.failed, 'failed', 'ran and failed'],
    [ids.notRun, 'not_run', 'did not run'],
    [ids.result, 'result', 'ran, with a result'],
  ]);

  // And the queue agrees with the ledger, job by job.
  assert.deepEqual([queue.get(ids.nothing).status, queue.get(ids.nothing).result], ['done', null]);
  assert.deepEqual([queue.get(ids.result).status, queue.get(ids.result).result], ['done', { note: 'three tasks made' }]);
  const failed = queue.get(ids.failed);
  assert.deepEqual([failed.status, failed.attempts, failed.next_run, failed.error], ['queued', 1, clock.t + BACKOFF_MS[0], 'the mail app did not answer']);
  const notRun = queue.get(ids.notRun);
  assert.deepEqual([notRun.status, notRun.attempts, notRun.next_run, notRun.error], ['queued', 0, clock.t, null], 'nothing was tried: no attempt counted, no wait');

  assert.deepEqual(runs.get(taken[ids.result]).checked, ['the three tasks are in the list']);
  assert.equal(runs.get(taken[ids.result]).cost_usd, 0.04);
  assert.equal(runs.get(taken[ids.nothing]).cost_usd, null, 'a cost that was not reported stays empty, never zero');
  assert.deepEqual([...OUTCOMES], ['result', 'nothing', 'failed', 'not_run']);
  assert.equal(new Set(Object.values(LEDGER_WORDS)).size, 5);
});

test('a job that fails three times has three runs and is dead; every attempt is on record with its number', () => {
  const { queue, runs, job, clock } = yard();
  const id = job();
  for (const wait of [...BACKOFF_MS.slice(0, 2), 0]) {
    const taken = queue.lease('worker-1');
    const runId = runs.open(taken.id, 'worker-1');
    runs.close(runId, { outcome: 'failed', error: `boom ${taken.attempts}` });
    clock.t += wait;
  }
  assert.equal(queue.get(id).status, 'dead');
  assert.deepEqual(runs.forJob(id).map((r) => [r.attempt, r.outcome, r.error]), [[1, 'failed', 'boom 1'], [2, 'failed', 'boom 2'], [3, 'failed', 'boom 3']]);
});

test('a job that did not run and then ran: the attempt that never happened is not counted', () => {
  const { queue, runs, job } = yard();
  const id = job();
  runs.close(runs.open(queue.lease('worker-1').id, 'worker-1'), { outcome: 'not_run', reason: 'quiet hours' });
  runs.close(runs.open(queue.lease('worker-1').id, 'worker-1'), { outcome: 'not_run', reason: 'quiet hours' });
  const taken = queue.lease('worker-1');
  assert.equal(taken.attempts, 1);
  runs.close(runs.open(taken.id, 'worker-1'), { outcome: 'result', result: {}, checked: CHECKED });
  assert.deepEqual(runs.forJob(id).map((r) => [r.attempt, r.outcome]), [[null, 'not_run'], [null, 'not_run'], [1, 'result']]);
  assert.equal(queue.get(id).status, 'done');
});

test('a job nobody took can be marked as not run: it stays in the queue exactly as it was', () => {
  const { queue, runs, job } = yard();
  const id = job();
  const before = queue.get(id);
  const first = runs.skip(id, 'the agent is paused');
  runs.skip(id, 'the agent is paused');
  assert.deepEqual(queue.get(id), before);
  assert.deepEqual(runs.forJob(id).map((r) => [r.attempt, r.worker, r.outcome, r.reason]), [[null, null, 'not_run', 'the agent is paused'], [null, null, 'not_run', 'the agent is paused']]);
  assert.equal(runs.get(first).ended, runs.get(first).started);
  assert.throws(() => runs.skip(id, ''), /says why/);
  assert.throws(() => runs.skip(999, 'x'), /no job 999/);
  queue.lease('worker-1');
  assert.throws(() => runs.skip(id, 'too late'), /only a job waiting in the queue/);
});

// ---------- recorded once ----------

test('a run is recorded once: it cannot be closed twice, and one attempt cannot have two runs', () => {
  const { queue, runs, job } = yard();
  const id = job();
  const taken = queue.lease('worker-1');
  const runId = runs.open(taken.id, 'worker-1');
  assert.throws(() => runs.open(taken.id, 'worker-1'), /UNIQUE/);
  runs.close(runId, { outcome: 'nothing', checked: CHECKED });
  const closed = runs.get(runId);
  assert.throws(() => runs.close(runId, { outcome: 'failed', error: 'second thoughts' }), /already closed \(nothing\); a run is recorded once/);
  assert.deepEqual(runs.get(runId), closed);
  assert.equal(queue.get(id).status, 'done');
  assert.equal(runs.list().length, 1);
});

test('a late report from a worker that lost the job is not used: the job is done once, by the worker that holds it', () => {
  const { queue, runs, job, clock } = yard();
  const id = job();
  const slow = runs.open(queue.lease('slow-worker').id, 'slow-worker');
  clock.t += DEFAULT_LEASE_MS + 1;
  assert.deepEqual(queue.recover(), { requeued: 1, dead: 0 });
  const second = queue.lease('quick-worker');
  assert.equal(second.attempts, 2);
  const quick = runs.open(second.id, 'quick-worker');

  // The slow worker comes back and says it finished.
  assert.deepEqual(runs.close(slow, { outcome: 'result', result: { note: 'done, I think' }, checked: CHECKED }), { ok: false, lost: true });
  assert.deepEqual([queue.get(id).status, queue.get(id).worker, queue.get(id).result], ['running', 'quick-worker', null], 'the job is untouched');
  assert.deepEqual([runs.get(slow).outcome, runs.get(slow).result], ['failed', null]);
  assert.match(runs.get(slow).reason, /lost its hold/);

  assert.deepEqual(runs.close(quick, { outcome: 'result', result: { note: 'done' }, checked: CHECKED }), { ok: true, job: 'done' });
  assert.deepEqual(queue.get(id).result, { note: 'done' });
  assert.deepEqual(runs.ledger(), { result: 1, nothing: 0, failed: 1, not_run: 0, open: 0 });
});

test('after a stop, no run stays open for ever: the job goes back, and the run it left is closed as failed', () => {
  const { queue, runs, job, clock } = yard();
  const stopped = job('prudence');
  const alive = job('nigel');
  const a = runs.open(queue.lease('worker-1').id, 'worker-1');
  clock.t += DEFAULT_LEASE_MS + 1;
  const b = runs.open(queue.lease('worker-2', { leaseMs: 10 * DEFAULT_LEASE_MS }).id, 'worker-2');

  assert.deepEqual(runs.closeAbandoned(), { requeued: 1, dead: 0, closed: 1 });
  assert.deepEqual([runs.get(a).outcome, runs.get(a).reason], ['failed', 'the worker stopped before it reported']);
  assert.equal(runs.get(b).outcome, null, 'a worker still inside its lease keeps its run');
  assert.deepEqual([queue.get(stopped).status, queue.get(alive).status], ['queued', 'running']);
  assert.deepEqual(runs.closeAbandoned(), { requeued: 0, dead: 0, closed: 0 }, 'doing it again changes nothing');
});

// ---------- what a run must say ----------

test('a run that ran says what it checked; one that failed says what went wrong; one that did not run says why', () => {
  const { queue, runs, job } = yard();
  job();
  const runId = runs.open(queue.lease('worker-1').id, 'worker-1');
  const refusedClose = [
    [{ outcome: 'result', result: {} }, /says what it checked/],
    [{ outcome: 'result', result: {}, checked: [] }, /says what it checked/],
    [{ outcome: 'result', result: {}, checked: 'everything' }, /says what it checked/],
    [{ outcome: 'nothing' }, /says what it checked/],
    [{ outcome: 'failed' }, /says what went wrong/],
    [{ outcome: 'failed', error: '  ' }, /says what went wrong/],
    [{ outcome: 'not_run' }, /says why/],
    [{ outcome: 'done', checked: CHECKED }, /one of result, nothing, failed, not_run/],
    [{}, /one of result, nothing, failed, not_run/],
    [{ outcome: 'nothing', checked: CHECKED, cost: -1 }, /cost is an amount from 0/],
    [{ outcome: 'nothing', checked: CHECKED, cost: '0.04' }, /cost is an amount from 0/],
  ];
  for (const [how, why] of refusedClose) assert.throws(() => runs.close(runId, how), why, JSON.stringify(how));
  assert.equal(runs.get(runId).outcome, null, 'none of them closed the run');
  assert.throws(() => runs.close(999, { outcome: 'nothing', checked: CHECKED }), /no run 999/);
});

test('a run is opened only by the worker that holds the job, and only for a job pinned to a version', () => {
  const { queue, runs, job } = yard();
  const id = job();
  assert.throws(() => runs.open(id, 'worker-1'), /not held by "worker-1" \(it is queued\)/);
  queue.lease('worker-1');
  assert.throws(() => runs.open(id, 'worker-2'), /not held by "worker-2"/);
  assert.throws(() => runs.open(id, ''), /name of its worker/);
  assert.throws(() => runs.open(999, 'worker-1'), /no job 999/);

  const unpinned = queue.enqueue({ agent: 'nigel', kind: 'research' }).id;
  assert.equal(queue.lease('worker-1').id, unpinned);
  assert.throws(() => runs.open(unpinned, 'worker-1'), /was not pinned to a version/);
  assert.equal(runs.list().length, 0);
});

test('closing a run and moving its job are one step: when the job cannot be moved, the run stays open', () => {
  const { db, queue, runs, job } = yard();
  const id = job();
  const runId = runs.open(queue.lease('worker-1').id, 'worker-1');
  db.exec("CREATE TRIGGER stop_timeline BEFORE INSERT ON timeline BEGIN SELECT RAISE(ABORT, 'stopped in the middle'); END;");
  assert.throws(() => runs.close(runId, { outcome: 'result', result: {}, checked: CHECKED }), /stopped in the middle/);
  assert.deepEqual([runs.get(runId).outcome, queue.get(id).status], [null, 'running'], 'neither half happened');
  db.exec('DROP TRIGGER stop_timeline');
  assert.deepEqual(runs.close(runId, { outcome: 'result', result: {}, checked: CHECKED }), { ok: true, job: 'done' });
});

test('the ledger only grows: no file of the engine deletes a run, an event, a job or a timeline line', () => {
  const engine = path.join(__dirname, '..');
  for (const folder of ['src', 'bin', 'scripts']) {
    for (const name of fs.readdirSync(path.join(engine, folder)).filter((n) => n.endsWith('.js'))) {
      const text = fs.readFileSync(path.join(engine, folder, name), 'utf8');
      assert.ok(!/DELETE\s+FROM|DROP\s+TABLE/i.test(text), `${folder}/${name} removes rows`);
    }
  }
});

// ---------- the version pin ----------

test('an agent edited while its job is queued: that job stays on the old version, and the next job is on the new', (t) => {
  const place = townWithFiles(t);
  const oldGoal = readRecord(place.dir, 'prudence').goal;
  const oldInstructions = fs.readFileSync(path.join(place.dir, 'instructions', 'prudence.md'), 'utf8');

  const first = mail(place, 'message-1').jobs[0];
  must(operateOn(place, 'edit', { id: 'prudence', fields: { goal: 'A new goal' }, instructions: 'New instructions.\n', persona: 'A new face.\n' }));
  const second = mail(place, 'message-2').jobs[0];

  const { queue, runs } = onDisk(t, place);
  assert.deepEqual([queue.get(first.id).agent_version, queue.get(second.id).agent_version], [1, 2]);

  const old = pinnedAgent(place.dir, queue.get(first.id));
  assert.deepEqual([old.version, old.record.goal, old.instructions, old.from], [1, oldGoal, oldInstructions, 'a kept version']);
  assert.notEqual(old.persona, 'A new face.\n');
  const fresh = pinnedAgent(place.dir, queue.get(second.id));
  assert.deepEqual([fresh.version, fresh.record.goal, fresh.instructions, fresh.persona, fresh.from], [2, 'A new goal', 'New instructions.\n', 'A new face.\n', 'the town']);

  // Scripted attempts: each run is on record with the version its job was pinned to.
  for (const worker of ['worker-1', 'worker-1']) {
    const taken = queue.lease(worker);
    runs.close(runs.open(taken.id, worker), { outcome: 'nothing', checked: CHECKED });
  }
  assert.deepEqual(runs.list().map((r) => [r.job_id, r.agent, r.agent_version]), [[first.id, 'prudence', 1], [second.id, 'prudence', 2]]);
});

test('the pin follows every kind of change: a roll back is a new version, a pause is one too, and an agent never touched is read from the town', (t) => {
  const place = townWithFiles(t);
  const untouched = mail(place, 'message-1').jobs[0];
  const { queue } = onDisk(t, place);
  const asMade = pinnedAgent(place.dir, queue.get(untouched.id));
  assert.deepEqual([asMade.version, asMade.from, asMade.record.goal], [1, 'the town', readRecord(place.dir, 'prudence').goal]);

  must(operateOn(place, 'edit', { id: 'prudence', fields: { goal: 'Goal two' } }));
  must(operateOn(place, 'rollback', { id: 'prudence', to: 1 }));
  must(operateOn(place, 'pause', { id: 'prudence' }));
  const late = mail(place, 'message-2').jobs[0];
  assert.equal(queue.get(late.id).agent_version, 4);
  assert.deepEqual([pinnedAgent(place.dir, queue.get(late.id)).record.status, pinnedAgent(place.dir, queue.get(late.id)).from], ['paused', 'the town']);
  for (const version of [1, 2, 3]) {
    const then = pinnedAgent(place.dir, { agent: 'prudence', agent_version: version });
    assert.deepEqual([then.version, then.from, then.record.goal], [version, 'a kept version', version === 2 ? 'Goal two' : asMade.record.goal]);
  }
});

test('a job made for a district is pinned to the version of the agent who got it', (t) => {
  const place = townWithFiles(t);
  must(operateOn(place, 'edit', { id: 'douglas', fields: { goal: 'A new goal for the lead' } }));
  const made = must(takeEvent({ townDir: place.dir, dataDir: place.data, event: { source: 'owner', type: 'message', key: 'chat-1' }, now: NOW })).jobs[0];
  const { queue } = onDisk(t, place);
  assert.deepEqual([queue.get(made.id).agent, queue.get(made.id).agent_version], ['douglas', 2]);
});

test('when the pinned version cannot be found, nothing else is chosen in its place', (t) => {
  const place = townWithFiles(t);
  const first = mail(place, 'message-1').jobs[0];
  must(operateOn(place, 'edit', { id: 'prudence', fields: { goal: 'A new goal' } }));
  const { queue } = onDisk(t, place);
  const job = queue.get(first.id);
  assert.equal(pinnedAgent(place.dir, job).version, 1);

  fs.rmSync(path.join(place.dir, 'registry', 'versions', 'prudence', '1'), { recursive: true });
  assert.match(pinnedAgent(place.dir, job).why, /version 1 of "prudence" is not among the versions the town keeps \(it is at version 2 now\)/);

  const bad = [
    [{ agent: 'prudence', agent_version: null }, /not pinned to a version/],
    [{ agent: 'prudence', agent_version: 0 }, /not pinned to a version/],
    [{ agent: 'prudence', agent_version: 7 }, /version 7 of "prudence" is not among/],
    [{ agent: 'nobody', agent_version: 1 }, /version 1 of "nobody" is not among/],
    [{ agent: '../town', agent_version: 1 }, /is not the id of an agent/],
    [{ agent: 'prudence/../nigel', agent_version: 1 }, /is not the id of an agent/],
    [null, /is not the id of an agent/],
  ];
  for (const [which, why] of bad) assert.match(pinnedAgent(place.dir, which).why, why, JSON.stringify(which));

  // A kept version that was tampered with to hold another agent's record is not believed.
  const kept = path.join(place.dir, 'registry', 'versions', 'prudence', '2', 'record.json');
  fs.writeFileSync(kept, JSON.stringify({ ...readRecord(place.dir, 'nigel'), version: 2 }));
  must(operateOn(place, 'edit', { id: 'prudence', fields: { goal: 'A third goal' } }));
  assert.match(pinnedAgent(place.dir, { agent: 'prudence', agent_version: 2 }).why, /does not hold that version/);
});

test('reading the pinned agent changes nothing, and is refused for a town with an operation cut short', (t) => {
  const place = townWithFiles(t);
  const first = mail(place, 'message-1').jobs[0];
  must(operateOn(place, 'edit', { id: 'prudence', fields: { goal: 'A new goal' } }));
  const before = everything(place);
  assert.equal(pinnedAgent(place.dir, { agent: 'prudence', agent_version: 1 }).from, 'a kept version');
  assert.equal(pinnedAgent(place.dir, { agent: 'prudence', agent_version: 2 }).from, 'the town');
  assert.deepEqual(everything(place), before);

  const stop = (step) => { if (step.startsWith('add the line')) throw new Killed(step); };
  assert.throws(() => operateOn(place, 'pause', { id: 'nigel' }, { interrupt: stop }), (error) => error.killed === true);
  assert.match(pinnedAgent(place.dir, { agent: 'prudence', agent_version: 1 }).why, /cut short/);
  assert.equal(first.agent, 'prudence');
});

// ---------- the store and the commands ----------

test('store: step 4 gives a job its pinned version and the town its table of runs', () => {
  const db = openDb(':memory:');
  assert.ok(SCHEMA_VERSION >= 4);
  assert.ok(db.prepare('PRAGMA table_info(jobs)').all().some((column) => column.name === 'agent_version'));
  assert.deepEqual(db.prepare('PRAGMA table_info(runs)').all().map((column) => column.name), [
    'id', 'job_id', 'attempt', 'agent', 'agent_version', 'worker', 'started', 'ended',
    'outcome', 'reason', 'result_json', 'checked_json', 'error', 'cost_usd',
  ]);
});

test('a data file from slice 2a is brought up to date without losing a job: old jobs simply have no pin', (t) => {
  const place = townWithFiles(t);
  const made = mail(place, 'message-1').jobs[0];
  // Put the file back to how slice 2a left it: step 3, no runs, no pin.
  const old = openData(place.data);
  old.exec('DROP INDEX runs_job_attempt; DROP INDEX runs_job; DROP TABLE runs; ALTER TABLE jobs DROP COLUMN agent_version; ALTER TABLE jobs DROP COLUMN project; ALTER TABLE jobs DROP COLUMN parent_job; ALTER TABLE jobs DROP COLUMN maker; DROP TABLE questions; DROP TABLE letterbox; DROP TABLE awake; DROP TABLE usage_log; DROP INDEX notes_scope; DROP TABLE notes; PRAGMA user_version = 3;');
  old.close();

  const { queue, runs } = onDisk(t, place);
  assert.deepEqual([queue.get(made.id).status, queue.get(made.id).agent, queue.get(made.id).agent_version], ['queued', 'prudence', null]);
  assert.equal(queue.lease('worker-1').id, made.id);
  assert.throws(() => runs.open(made.id, 'worker-1'), /was not pinned to a version/);
});

test('the runs and jobs commands show the ledger and the pin, and change nothing', (t) => {
  const place = townWithFiles(t);
  const tail = ['--data', place.data];
  assert.equal(run(['runs', place.dir, ...tail]).out, 'No job has been attempted yet.');

  mail(place, 'message-1');
  must(operateOn(place, 'edit', { id: 'prudence', fields: { goal: 'A new goal' } }));
  mail(place, 'message-2');
  mail(place, 'message-3');
  const scripted = onDisk(t, place);
  const end = [
    { outcome: 'nothing', checked: CHECKED },
    { outcome: 'failed', error: 'the mail app did not answer', cost: 0.02 },
    { outcome: 'not_run', reason: 'the town is frozen' },
  ];
  for (const how of end) scripted.runs.close(scripted.runs.open(scripted.queue.lease('worker-1').id, 'worker-1'), how);
  scripted.db.close();

  const before = everything(place);
  const shown = run(['runs', place.dir, ...tail]);
  assert.equal(shown.code, 0);
  assert.deepEqual(shown.out.split('\n'), [
    '#1  job 1  prudence at version 1  ran and found nothing, cost not reported',
    '#2  job 2  prudence at version 2  ran and failed (the mail app did not answer), cost 0.02',
    '#3  job 3  prudence at version 2  did not run (the town is frozen), cost not reported',
    '3 run(s): 0 ran, with a result; 1 ran and found nothing; 1 ran and failed; 1 did not run; 0 running now.',
  ]);
  const jobs = run(['jobs', place.dir, ...tail]).out.split('\n');
  assert.match(jobs[0], /^#1 {2}done {6}triage_email for prudence at version 1, /);
  assert.match(jobs[1], /^#2 {2}queued {4}triage_email for prudence at version 2, /);
  assert.deepEqual(everything(place), before);

  assert.equal(run(['runs', place.dir, 'extra', ...tail]).code, 2);
  assert.equal(run(['runs', place.dir, '--out', place.out, ...tail]).code, 2);
});
