'use strict';
// Awake and dormant (docs/adr/0036): one waking does what may start and then lets go; a job
// with a known moment keeps the town awake until that moment; a job that waits for the owner
// keeps nobody awake; nothing that arrives while the waker decides is lost; a waker that died
// is taken over from.
// The stand-in is a function inside this program: no Claude and no other program is started.
// No test waits for a real clock: the time and the sleeping are passed in.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { stayAwake, awakeState, claim, renew, nextMoment } = require('../src/awake');
const { standIn } = require('../src/stand-in');
const { createQueue, BACKOFF_MS } = require('../src/jobs');
const { createRuns } = require('../src/runs');
const { takeEvent } = require('../src/events');
const { answerQuestion } = require('../src/questions');
const { loadTown } = require('../src/town');
const { openData } = require('../src/data-folder');
const { openDb, SCHEMA_VERSION } = require('../src/store');
const { NOW, townWithFiles, operateOn, everything, tempFolder, run } = require('./helpers');

const START = Date.parse(NOW);
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const must = (result) => {
  assert.equal(result.ok, true, JSON.stringify(result.refused || result.reason || result));
  return result;
};
const DONE = { outcome: 'result', result: {}, checked: ['looked'] };

// A town where Prudence and Pippa can work. It is open unless the test says otherwise.
function townFor(t, { open = true } = {}) {
  const place = townWithFiles(t);
  for (const [scope, id, amount] of [['town', null, 20], ['district', 'planning', 4], ['agent', 'prudence', 2], ['district', 'people', 4], ['agent', 'pippa', 2], ['district', 'town-hall', 4], ['agent', 'douglas', 2]]) must(operateOn(place, 'budget', { scope, id, amount }));
  must(operateOn(place, 'trigger-add', { id: 'post', fields: { source: 'owner', type: 'post', kind: 'send_or_post', agent: 'pippa', pass: ['text'] } }));
  if (open) must(operateOn(place, 'open', {}));
  return place;
}
// A clock the test moves, and a sleep that moves it instead of waiting.
function timeFor(place, at = START) {
  const time = { t: at, slept: [], during: null };
  time.clock = () => time.t;
  time.sleep = async (ms) => {
    time.slept.push(ms);
    time.t += ms;
    if (time.during) await time.during(time);
  };
  time.iso = () => new Date(time.t).toISOString();
  return time;
}
const arrive = (place, time, source, type, key, payload = {}) => must(takeEvent({ townDir: place.dir, dataDir: place.data, event: { source, type, key, payload: { id: key, ...payload } }, now: time.iso() })).jobs[0];
const mail = (place, time, key) => arrive(place, time, 'mail', 'new', key);
// One waking, with the time passed in. The hold on being awake is renewed by hand in the loop:
// no timer of this program's own runs beside it (beatMs is only how long one piece of a wait is).
const wake = (place, time, body, extra = {}) => stayAwake({ townDir: place.dir, dataDir: place.data, body, clock: time.clock, sleep: time.sleep, leaseMs: 30 * MIN, beatMs: 10 * MIN, ...extra });
function withData(place, fn) {
  const db = openData(place.data);
  try { return fn(db); } finally { db.close(); }
}
const dataOf = (place) => withData(place, (db) => ({
  jobs: db.prepare('SELECT * FROM jobs ORDER BY id').all(),
  runs: db.prepare('SELECT * FROM runs ORDER BY id').all(),
  questions: db.prepare('SELECT * FROM questions ORDER BY id').all(),
  timeline: db.prepare('SELECT * FROM timeline ORDER BY id').all(),
  awake: db.prepare('SELECT * FROM awake').all(),
}));
const stateOf = (place, time) => withData(place, (db) => awakeState(db, time.t));
const statuses = (place) => dataOf(place).jobs.map((j) => j.status);
const lines = (place, kind) => dataOf(place).timeline.filter((l) => l.kind === kind).map((l) => l.text);

// ---------- the ruling: awake while a job is active, dormant otherwise ----------

test('a job arrives in a dormant town: one waking does it, and the town is dormant again with nothing held', async (t) => {
  const place = townFor(t);
  const time = timeFor(place);
  assert.deepEqual(stateOf(place, time), { awake: false, holder: null, since: null, left: false }, 'before anything arrives, nobody is awake');
  const job = mail(place, time, 'm1');
  const before = everything(place);
  const body = standIn({ triage_email: DONE });

  const done = must(await wake(place, time, body));
  assert.deepEqual([done.woke, done.dormant, done.started], [true, true, 1]);
  assert.deepEqual(time.slept, [], 'it waited for nothing');
  assert.equal(body.calls.length, 1);
  const data = dataOf(place);
  assert.deepEqual([data.jobs[0].id, data.jobs[0].status], [job.id, 'done']);
  assert.deepEqual(data.runs.map((r) => r.outcome), ['result'], 'done and recorded once');
  assert.deepEqual(data.awake.map((a) => [a.holder, a.lease_until, a.since]), [[null, null, null]], 'nothing is held when it is dormant');
  assert.deepEqual(stateOf(place, time).awake, false);
  assert.deepEqual(lines(place, 'awake'), ['the town woke']);
  assert.match(lines(place, 'dormant')[0], /^the town went dormant: 1 job\(s\) were started in this waking; 0 wait for the owner's yes, 0 for money, 0 for something he must change$/);
  assert.deepEqual(everything(place), before, 'a waking changes no file of the town');
});

test('a waking with nothing to do ends at once and starts nothing', async (t) => {
  const place = townFor(t);
  const time = timeFor(place);
  const body = standIn();
  const done = must(await wake(place, time, body));
  assert.deepEqual([done.dormant, done.started, body.calls.length, time.slept.length], [true, 0, 0, 0]);
  assert.equal(stateOf(place, time).awake, false);
});

test('work that one job hands on is done in the same waking', async (t) => {
  const place = townFor(t);
  const time = timeFor(place);
  arrive(place, time, 'owner', 'message', 'hello', { text: 'Please look at my mail.' });
  const body = standIn({
    answer_owner: { outcome: 'result', result: {}, checked: ['read it'], hand_overs: [{ to: 'prudence', kind: 'triage_email', payload: { id: 'x' } }] },
    triage_email: DONE,
  });
  const done = must(await wake(place, time, body));
  const data = dataOf(place);
  assert.equal(done.started, data.jobs.length, 'every job that was made was started');
  assert.ok(data.jobs.length >= 2, 'the hand-over became a job');
  assert.ok(data.jobs.every((j) => j.status === 'done'), JSON.stringify(data.jobs.map((j) => [j.kind, j.status])));
  assert.equal(stateOf(place, time).awake, false);
});

test('a job that failed keeps the town awake until its next try, with one wait and no look in between', async (t) => {
  const place = townFor(t);
  const time = timeFor(place);
  mail(place, time, 'm1');
  let tries = 0;
  const body = standIn({ triage_email: () => { tries += 1; return tries === 1 ? { outcome: 'failed', error: 'the mail app did not answer' } : DONE; } });
  const said = [];

  const done = must(await wake(place, time, body, { say: (e) => { if (e.what === 'waits') said.push(e); } }));
  assert.deepEqual([done.dormant, done.started, tries], [true, 2, 2]);
  assert.equal(said.length, 1);
  assert.match(said[0].why, /^job 1 is tried again at /);
  const waited = time.slept.reduce((sum, ms) => sum + ms, 0);
  assert.ok(waited >= BACKOFF_MS[0] - 1000 && waited <= BACKOFF_MS[0] + 1000, `it waited the one minute to the next try (${waited} ms)`);
  assert.equal(time.slept.length, 1, 'one wait to the known moment, not a look every so often');
  assert.deepEqual(dataOf(place).runs.map((r) => [r.attempt, r.outcome]), [[1, 'failed'], [2, 'result']]);
  assert.equal(stateOf(place, time).awake, false);
});

test('a job that waits for the owner\'s yes keeps nobody awake; his answer and one more waking do it', async (t) => {
  const place = townFor(t);
  const time = timeFor(place);
  const job = arrive(place, time, 'owner', 'post', 'post-1', { text: 'We are open on Friday.' });
  const body = standIn({ send_or_post: DONE });

  const first = must(await wake(place, time, body));
  assert.deepEqual([first.dormant, first.started, first.waits.yes], [true, 0, 1]);
  assert.deepEqual(time.slept, [], 'it did not stay up waiting for him');
  assert.equal(body.calls.length, 0);
  assert.deepEqual(statuses(place), ['waiting_approval']);
  assert.equal(stateOf(place, time).awake, false);
  const asked = dataOf(place).questions;
  assert.equal(asked.length, 1);

  time.t += 9 * HOUR;
  must(withData(place, (db) => answerQuestion(db, { id: asked[0].id, answer: 'yes', now: time.clock })));
  const second = must(await wake(place, time, body));
  assert.deepEqual([second.dormant, second.started], [true, 1]);
  assert.deepEqual(dataOf(place).jobs.map((j) => [j.id, j.status]), [[job.id, 'done']]);
});

test('in a frozen town a waking starts nothing and does not wait for the clock', async (t) => {
  const place = townFor(t, { open: false });
  const time = timeFor(place);
  mail(place, time, 'm1');
  const body = standIn({ triage_email: DONE });
  const done = must(await wake(place, time, body));
  assert.deepEqual([done.dormant, done.started, done.waits.queued, body.calls.length], [true, 0, 1, 0]);
  assert.deepEqual(time.slept, []);
  assert.deepEqual(statuses(place), ['queued']);

  // The owner opens the town: that is what arrives, and the next waking does the job.
  must(operateOn(place, 'open', {}));
  assert.equal(must(await wake(place, time, body)).started, 1);
});

test('in quiet hours the town stays awake for the job and does it when they end', async (t) => {
  const place = townFor(t);
  must(operateOn(place, 'quiet-hours', { from: '22:00', to: '07:00', zone: 'UTC' }));
  const night = Date.parse('2026-11-26T23:30:00.000Z');
  const time = timeFor(place, night);
  mail(place, time, 'm1');
  const body = standIn({ triage_email: DONE });
  const said = [];
  const done = must(await wake(place, time, body, { say: (e) => { if (e.what === 'waits') said.push(e); } }));
  assert.deepEqual([done.dormant, done.started], [true, 1]);
  assert.deepEqual(said.map((e) => [new Date(e.until).toISOString(), e.why]), [['2026-11-27T07:00:00.000Z', 'quiet hours end at 07:00']]);
  assert.ok(time.t >= Date.parse('2026-11-27T07:00:00.000Z') && time.t < Date.parse('2026-11-27T07:11:00.000Z'), time.iso());
  assert.equal(dataOf(place).runs.filter((r) => r.outcome === 'result').length, 1);
});

test('money used up: the town waits for the new day; a purse that was never given a budget keeps nobody awake', async (t) => {
  const place = townFor(t);
  const time = timeFor(place);
  mail(place, time, 'm1');
  mail(place, time, 'm2');
  const body = standIn({ triage_email: { ...DONE, cost: 2 } });
  const said = [];
  const done = must(await wake(place, time, body, { say: (e) => { if (e.what === 'waits') said.push(e); } }));
  assert.deepEqual([done.dormant, done.started], [true, 2]);
  assert.deepEqual(said.map((e) => [new Date(e.until).toISOString(), e.why]), [['2026-11-27T00:00:00.000Z', 'today\'s money is used up; a new day brings more']]);
  assert.deepEqual(statuses(place), ['done', 'done']);

  // No budget at all: nothing was spent, so no new day will help. The jobs wait for him.
  const bare = townWithFiles(t);
  must(operateOn(bare, 'open', {}));
  const clock = timeFor(bare);
  mail(bare, clock, 'm1');
  const none = must(await wake(bare, clock, standIn({ triage_email: DONE })));
  assert.deepEqual([none.dormant, none.started, none.waits.money], [true, 0, 1]);
  assert.deepEqual(clock.slept, []);
});

test('a job another program is working on keeps the town awake until it ends', async (t) => {
  const place = townFor(t);
  const time = timeFor(place);
  const job = mail(place, time, 'm1');
  // The owner started this job himself, in another program, and it is still at work.
  const runId = withData(place, (db) => {
    assert.ok(createQueue(db, { now: time.clock }).take(job.id, 'the-owners-start', { leaseMs: 6 * HOUR }));
    return createRuns(db, { now: time.clock }).open(job.id, 'the-owners-start');
  });
  time.during = (now) => {
    if (now.slept.length !== 2) return;
    withData(place, (db) => createRuns(db, { now: now.clock }).close(runId, { outcome: 'result', result: {}, checked: ['looked'], cost: null }));
  };
  const said = [];
  const done = must(await wake(place, time, standIn(), { say: (e) => { if (e.what === 'waits') said.push(e.why); } }));
  assert.deepEqual([done.dormant, done.started], [true, 0]);
  assert.equal(time.slept.length, 2, 'it stayed up while the job was at work, and no longer');
  assert.deepEqual([...new Set(said)], ['a job is being worked on by another program']);
  assert.deepEqual(statuses(place), ['done']);
});

// ---------- nothing that arrives is lost ----------

test('claim: one waker at a time; a second call leaves a knock and is told who is awake', () => {
  const db = openDb(':memory:');
  assert.deepEqual(claim(db, { holder: 'a', now: 1000, leaseMs: 500 }), { mine: true, knocks: 0, tookOver: false });
  assert.deepEqual(claim(db, { holder: 'b', now: 1200, leaseMs: 500 }), { mine: false, holder: 'a', since: 1000 });
  assert.deepEqual(claim(db, { holder: 'b', now: 1500, leaseMs: 500 }), { mine: false, holder: 'a', since: 1000 }, 'at the very end of the hold it still counts');
  assert.deepEqual(renew(db, { holder: 'a', now: 1400, leaseMs: 500 }), { mine: true, knocks: 2 });
  assert.deepEqual(awakeState(db, 1900), { awake: true, holder: 'a', since: 1000, left: false });
  assert.deepEqual(awakeState(db, 1901), { awake: false, holder: null, since: null, left: true }, 'a hold that ran out is nobody');
  assert.deepEqual(claim(db, { holder: 'b', now: 1901, leaseMs: 500 }), { mine: true, knocks: 2, tookOver: true });
  assert.deepEqual(renew(db, { holder: 'a', now: 1950, leaseMs: 500 }), { mine: false, knocks: 2 }, 'the one that was taken over from is told so');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM awake').get().n, 1);
});

test('a second waking while the town is awake starts nothing of its own and ends at once', async (t) => {
  const place = townFor(t);
  const time = timeFor(place);
  mail(place, time, 'm1');
  let second = null;
  const body = standIn({
    triage_email: async () => {
      // While the first waker's agent works, something else arrives and wake is called again.
      if (!second) {
        mail(place, time, 'm2');
        second = await wake(place, time, standIn({ triage_email: DONE }), { holder: 'second' });
      }
      return DONE;
    },
  });
  const done = must(await wake(place, time, body, { holder: 'first' }));
  assert.deepEqual(second, { ok: true, woke: false, already: true, since: START });
  assert.deepEqual([done.dormant, done.started], [true, 2], 'the waker that was at work did the job that arrived');
  assert.equal(body.calls.length, 2);
  assert.deepEqual(statuses(place), ['done', 'done']);
});

test('a job that arrives after the waker\'s last look and before it lets go is still done by it', async (t) => {
  for (const knock of [true, false]) {
    const place = townFor(t);
    const time = timeFor(place);
    mail(place, time, 'm1');
    const body = standIn({ triage_email: DONE });
    let arrived = false;
    const say = (e) => {
      // The waker has just looked and found nothing more to start. Exactly here the next job arrives.
      if (e.what !== 'attempt' || e.result.started || arrived) return;
      arrived = true;
      mail(place, time, 'm2');
      // With the knock: the arrival called wake, as it should. Without: it forgot to.
      if (knock) withData(place, (db) => assert.equal(claim(db, { holder: 'the-arrival', now: time.t }).mine, false));
    };
    const done = must(await wake(place, time, body, { say }));
    assert.equal(arrived, true);
    assert.deepEqual([done.dormant, done.started, done.passes], [true, 2, 3], knock ? 'with a knock' : 'without a knock');
    assert.deepEqual(statuses(place), ['done', 'done']);
    assert.equal(stateOf(place, time).awake, false);
  }
});

test('a knock alone brings one more pass, though no job changed', async (t) => {
  const place = townFor(t, { open: false });
  const time = timeFor(place);
  mail(place, time, 'm1');
  const body = standIn({ triage_email: DONE });
  let knocked = false;
  const say = (e) => {
    if (e.what !== 'attempt' || e.result.started || knocked) return;
    knocked = true;
    // The owner opens the town while the waker is about to let go, and wake is called.
    must(operateOn(place, 'open', {}));
    withData(place, (db) => claim(db, { holder: 'after-the-opening', now: time.t }));
  };
  const done = must(await wake(place, time, body, { say }));
  assert.deepEqual([done.dormant, done.started], [true, 1], 'the job that could not start in the frozen town was done after the knock');
});

test('a knock ends a wait early: what arrives during quiet hours is not left to wait behind a sleeping waker', async (t) => {
  const place = townFor(t);
  const time = timeFor(place);
  mail(place, time, 'm1');
  let tries = 0;
  // The first job fails and is tried again in a minute; meanwhile the town is awake and waiting.
  const body = standIn({ triage_email: () => { tries += 1; return tries === 1 ? { outcome: 'failed', error: 'no answer' } : DONE; }, send_or_post: DONE });
  time.sleep = async (ms) => {
    time.slept.push(ms);
    // Ten seconds into the wait something arrives, and wake is called for it.
    time.t += Math.min(ms, 10 * 1000);
    if (time.slept.length === 1) {
      arrive(place, time, 'owner', 'post', 'post-1', { text: 'x' });
      withData(place, (db) => claim(db, { holder: 'the-arrival', now: time.t }));
    }
  };
  const done = must(await wake(place, time, body, { beatMs: 10 * 1000 }));
  assert.equal(done.dormant, true);
  const asked = dataOf(place).questions;
  assert.equal(asked.length, 1, 'the job that arrived was looked at');
  assert.ok(asked[0].ts < START + BACKOFF_MS[0], `and it was looked at during the wait, not after it (${asked[0].ts - START} ms in)`);
  assert.deepEqual(statuses(place), ['done', 'waiting_approval']);
});

// ---------- a waker that died, and a town that cannot be worked on ----------

test('a waker that died is taken over from once its hold ran out, and what it left is put back and done', async (t) => {
  const place = townFor(t);
  const time = timeFor(place);
  const job = mail(place, time, 'm1');
  // A waker took the town and the job, and died: nothing renews either hold.
  withData(place, (db) => {
    assert.equal(claim(db, { holder: 'dead', now: time.t, leaseMs: 2 * MIN }).mine, true);
    assert.ok(createQueue(db, { now: time.clock }).take(job.id, 'dead', { leaseMs: 2 * MIN }));
    createRuns(db, { now: time.clock }).open(job.id, 'dead');
  });
  const body = standIn({ triage_email: DONE });

  time.t += MIN;
  assert.deepEqual(await wake(place, time, body), { ok: true, woke: false, already: true, since: START }, 'while its hold still counts, it is taken for alive');
  assert.equal(body.calls.length, 0);

  time.t += 2 * MIN;
  assert.equal(stateOf(place, time).left, true);
  const done = must(await wake(place, time, body));
  assert.deepEqual([done.dormant, done.started], [true, 1]);
  assert.deepEqual(lines(place, 'awake'), ['the town woke; the waker before this one had stopped without letting go']);
  assert.deepEqual(dataOf(place).runs.map((r) => [r.attempt, r.outcome]), [[1, 'failed'], [2, 'result']], 'the try the dead one left is closed as failed, and the job was done once');
  assert.equal(stateOf(place, time).awake, false);
});

test('a town that cannot be worked on is refused, and the waker lets go', async (t) => {
  const place = townFor(t);
  const time = timeFor(place);
  mail(place, time, 'm1');
  // An operation was cut short: the town has to be put back before any work.
  const { isInterrupted, JOURNAL } = require('../src/transaction');
  fs.writeFileSync(path.join(place.dir, JOURNAL), '{}');
  if (!isInterrupted(place.dir)) { t.skip('this engine marks a cut-short operation another way'); return; }
  const done = await wake(place, time, standIn({ triage_email: DONE }));
  assert.equal(done.ok, false);
  assert.deepEqual(done.refused.map((r) => r.rule), ['town-interrupted']);
  assert.equal(stateOf(place, time).awake, false, 'a refused waker does not go on looking awake');
  assert.deepEqual(statuses(place), ['queued']);
});

test('the data folder is refused where it may not be, before anything is claimed', async (t) => {
  const place = townFor(t);
  const done = await stayAwake({ townDir: place.dir, dataDir: path.join(place.dir, 'data'), body: standIn() });
  assert.deepEqual(done.refused.map((r) => r.rule), ['data-folder']);
  await assert.rejects(stayAwake({ townDir: place.dir, dataDir: place.data }), /needs a body/);
});

// ---------- the known moment ----------

test('nextMoment: the earliest known moment, or none', (t) => {
  const place = townFor(t);
  const town = loadTown(place.dir);
  withData(place, (db) => {
    const queue = createQueue(db, { now: () => START });
    assert.equal(nextMoment(db, town, START, { beatMs: 5000 }), null, 'an empty town waits for nothing');
    const soon = queue.enqueue({ agent: 'prudence', kind: 'triage_email', runAt: START + 5 * MIN });
    queue.enqueue({ agent: 'prudence', kind: 'triage_email', runAt: START + 9 * MIN });
    assert.deepEqual(nextMoment(db, town, START, { beatMs: 5000 }), { at: START + 5 * MIN, why: `job ${soon.id} is tried again at ${new Date(START + 5 * MIN).toISOString()}` });
    // A frozen town still waits for a try that has its own moment: that job is active.
    const frozen = { ...town, settings: { ...town.settings, switch: 'frozen' } };
    assert.equal(nextMoment(db, frozen, START, { beatMs: 5000 }).at, START + 5 * MIN);
    // Past both moments the jobs are due: in an open town outside quiet hours that is no wait.
    assert.equal(nextMoment(db, town, START + 10 * MIN, { beatMs: 5000 }), null);
    const quiet = { ...town, settings: { ...town.settings, time_zone: 'Europe/Athens', quiet_hours: { from: '13:00', to: '15:30' } } };
    // 12:10 UTC is 14:10 in Athens: 80 minutes to the end of quiet hours.
    assert.deepEqual(nextMoment(db, quiet, START + 10 * MIN, { beatMs: 5000 }), { at: START + 90 * MIN, why: 'quiet hours end at 15:30' });
    assert.equal(nextMoment(db, { ...quiet, settings: { ...quiet.settings, switch: 'paused' } }, START + 10 * MIN, { beatMs: 5000 }), null, 'in a paused town the hour changes nothing');
  });
});

// ---------- the store and the command ----------

test('store: step 11 keeps who is awake, in one row', () => {
  assert.ok(SCHEMA_VERSION >= 11);
  const db = openDb(':memory:');
  awakeState(db, 0);
  awakeState(db, 0);
  assert.deepEqual(db.prepare('SELECT * FROM awake').all().map((r) => ({ ...r })), [{ id: 1, holder: null, since: null, lease_until: null, knocks: 0 }]);
  assert.throws(() => db.prepare('INSERT INTO awake (id) VALUES (2)').run(), /constraint/i);
});

test('the command: wake does what is due and says the town is dormant again; awake tells which it is', async (t) => {
  const place = townFor(t);
  const data = ['--data', place.data];
  assert.deepEqual(run(['awake', place.dir, ...data]), { code: 0, out: 'The town is dormant: no program is at work for it.', err: '' });
  assert.equal(run(['event', place.dir, 'mail', 'new', '--key', 'm1', ...data]).code, 0);
  assert.equal(run(['event', place.dir, 'owner', 'post', '--key', 'p1', ...data]).code, 0);

  const box = tempFolder(t, 'hallward-letters-');
  const woke = await run(['wake', place.dir, '--to', box, ...data]);
  assert.equal(woke.code, 0, woke.out + woke.err);
  const said = woke.out.split('\n');
  assert.equal(said[0], 'The town woke.');
  assert.match(woke.out, /Job 1 \(triage_email\) was done by the stand-in agent as prudence/);
  assert.match(woke.out, /1 letter\(s\) for you were put in the letterbox\./);
  assert.match(woke.out, /waits for your yes {2}job 2 \(send_or_post for pippa\)/);
  assert.equal(said.at(-1), 'The town is dormant again. 1 job(s) were started in this waking.');
  assert.equal(fs.readdirSync(box).length, 1, 'the question for him is in the letterbox');
  assert.equal(run(['awake', place.dir, ...data]).out, 'The town is dormant: no program is at work for it.');

  const again = await run(['wake', place.dir, ...data]);
  assert.deepEqual([again.code, again.out.split('\n').at(-1)], [0, 'The town is dormant again. 0 job(s) were started in this waking.']);
});

test('the command: wake while the town is awake only tells the waker; wake is refused its wrong words', async (t) => {
  const place = townFor(t);
  const data = ['--data', place.data];
  withData(place, (db) => claim(db, { holder: 'at-work', now: START, leaseMs: 5 * MIN }));
  const told = await run(['wake', place.dir, ...data]);
  assert.deepEqual([told.code, told.out], [0, `The town is already awake (since ${NOW}). It was told that something arrived; nothing more is needed.`]);
  assert.equal(run(['awake', place.dir, ...data]).out, `The town is awake, since ${NOW}.`);
  assert.equal(withData(place, (db) => db.prepare('SELECT knocks FROM awake').get().knocks), 1);

  assert.equal(run(['wake', place.dir, '7', ...data]).code, 2, 'wake takes no job number');
  assert.equal(run(['wake', place.dir, '--body', 'claude', ...data]).code, 2, 'the real body needs its folder, as for start');
  assert.equal(run(['wake', place.dir, '--work', '/tmp/x', ...data]).code, 2, 'the real body\'s words go with --body claude');
  assert.equal(run(['wake', place.dir, '--to', path.join(place.dir, 'letters'), ...data]).code, 2, 'the letterbox may not be inside the town');
});
