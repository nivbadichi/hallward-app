'use strict';
// The one change: the owner's sentence for the lead. One sentence makes one event and, by the
// town's own trigger, one job for the lead; a repeated click makes nothing more. Then one waking,
// with the stand-in; the line of changes hears of the write and of the end of the waking.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { placeFor, openWithMoney, doorFor, ask, openLine, fromData } = require('./helpers');
const { openData } = require('../../engine/src/data-folder');
const { JOURNAL } = require('../../engine/src/transaction');
const { createEvents } = require('../../engine/src/events');
const { createQueue } = require('../../engine/src/jobs');
const { createRuns } = require('../../engine/src/runs');
const { awakeState } = require('../../engine/src/awake');

const counts = (place) => fromData(place, (db) => ({
  events: db.prepare('SELECT COUNT(*) AS n FROM events').get().n,
  jobs: db.prepare('SELECT COUNT(*) AS n FROM jobs').get().n,
}));

test('one sentence makes exactly one event and one job for the lead; a repeated click makes no second', async (t) => {
  const place = placeFor(t);
  const { door, token } = await doorFor(t, place);
  const sentence = { key: 'click-7f3a', text: 'Plan the spring fair in the old station hall.' };

  const first = await ask(door, { method: 'POST', path: '/sentence', token, body: sentence });
  assert.equal(first.status, 201);
  assert.equal(first.body.created, true);
  assert.equal(first.body.jobs.length, 1);
  assert.deepEqual(
    { agent: first.body.jobs[0].agent, kind: first.body.jobs[0].kind, trigger: first.body.jobs[0].trigger },
    { agent: 'douglas', kind: 'answer_owner', trigger: 'owner-message' },
  );
  await door.settled();

  const second = await ask(door, { method: 'POST', path: '/sentence', token, body: sentence });
  assert.equal(second.status, 200);
  assert.equal(second.body.created, false);
  assert.equal(second.body.event, first.body.event);
  assert.deepEqual(second.body.jobs, []);
  await door.settled();

  assert.deepEqual(counts(place), { events: 1, jobs: 1 });
  const [event] = fromData(place, (db) => createEvents(db).recent(10));
  // Written as the owner: the event's source is the owner, and it carries his words and nothing else.
  assert.deepEqual({ source: event.source, type: event.type, key: event.key, payload: event.payload },
    { source: 'owner', type: 'message', key: 'click-7f3a', payload: { text: sentence.text } });
  const [job] = fromData(place, (db) => createQueue(db).list());
  assert.deepEqual({ agent: job.agent, kind: job.kind, event: job.event_id, payload: job.payload },
    { agent: 'douglas', kind: 'answer_owner', event: event.id, payload: { text: sentence.text } });

  // A new click is a new sentence.
  const third = await ask(door, { method: 'POST', path: '/sentence', token, body: { key: 'click-8b21', text: sentence.text } });
  assert.equal(third.status, 201);
  await door.settled();
  assert.deepEqual(counts(place), { events: 2, jobs: 2 });
});

test('a sentence without words, without a key, or not as JSON is refused, and nothing is stored', async (t) => {
  const place = placeFor(t);
  const { door, token } = await doorFor(t, place);
  const tries = [
    [{ key: 'k1', text: '   ' }, 'sentence-empty'],
    [{ key: 'k2' }, 'sentence-empty'],
    [{ text: 'no key' }, 'event-not-understood'],
    [{ key: '', text: 'blank key' }, 'event-not-understood'],
    [{ key: 42, text: 'a number for a key' }, 'event-not-understood'],
    [['a', 'list'], 'not-understood'],
    ['{ not json', 'not-json'],
  ];
  for (const [body, rule] of tries) {
    const seen = await ask(door, { method: 'POST', path: '/sentence', token, body });
    assert.equal(seen.status, 400, JSON.stringify(body));
    assert.equal(seen.body.refused[0].rule, rule, JSON.stringify(body));
  }
  const plain = await ask(door, { method: 'POST', path: '/sentence', token, body: 'key=a&text=b', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(plain.status, 400);
  assert.equal(plain.body.refused[0].rule, 'not-json');
  const big = await ask(door, { method: 'POST', path: '/sentence', token, body: { key: 'k3', text: 'x'.repeat(40 * 1024) } });
  assert.equal(big.status, 413);
  await door.settled();
  assert.deepEqual(counts(place), { events: 0, jobs: 0 });
});

test('in the frozen sample town the job waits: the waking starts nothing and the town is dormant again', async (t) => {
  const place = placeFor(t);
  const { door, token } = await doorFor(t, place);
  await ask(door, { method: 'POST', path: '/sentence', token, body: { key: 'k', text: 'Hello.' } });
  await door.settled();
  const [job] = fromData(place, (db) => createQueue(db).list());
  assert.equal(job.status, 'queued');
  // The engine records once that it did not run, and why; nothing was started.
  const runs = fromData(place, (db) => createRuns(db).list());
  assert.deepEqual(runs.map((r) => [r.job_id, r.outcome, r.reason]), [[job.id, 'not_run', 'the town is frozen']]);
  assert.equal(fromData(place, (db) => awakeState(db, Date.now()).awake), false);
  const timeline = fromData(place, (db) => db.prepare("SELECT kind FROM timeline WHERE kind IN ('awake', 'dormant') ORDER BY id").all().map((r) => r.kind));
  assert.deepEqual(timeline, ['awake', 'dormant']);
});

test('in an open town with money the waking has the stand-in do the lead\'s job, and the town goes dormant', async (t) => {
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place);
  await ask(door, { method: 'POST', path: '/sentence', token, body: { key: 'k', text: 'Hello.' } });
  await door.settled();
  const [job] = fromData(place, (db) => createQueue(db).list());
  assert.equal(job.status, 'done');
  const [run] = fromData(place, (db) => createRuns(db).list());
  assert.deepEqual({ job: run.job_id, agent: run.agent, outcome: run.outcome }, { job: job.id, agent: 'douglas', outcome: 'nothing' });
  // The stand-in's own words: no Claude, no program played the lead.
  assert.deepEqual(run.checked, ['the stand-in agent looked and found nothing to do']);
  assert.equal(fromData(place, (db) => awakeState(db, Date.now()).awake), false);
  assert.equal((await ask(door, { path: '/town', token })).body.awake, 'dormant');
});

test('the line of changes hears the door\'s own write, then the end of the waking; nothing by the clock', async (t) => {
  const place = placeFor(t);
  const { door, token } = await doorFor(t, place);
  const line = await openLine(door, token);
  t.after(() => line.close());
  assert.equal(line.status, 200);
  assert.match(line.headers['content-type'], /^text\/event-stream/);
  await line.next('open');

  await ask(door, { method: 'POST', path: '/sentence', token, body: { key: 'k', text: 'Hello.' } });
  const written = await line.next('changed');
  assert.equal(written.data.what, 'written');
  const ended = await line.next('changed');
  assert.equal(ended.data.what, 'waking-ended');
  await door.settled();

  // A repeat writes nothing but still calls one waking (ADR-0037 decision 7): the line hears only
  // that the waking ended. A refusal and a read call nothing: the line stays quiet.
  await ask(door, { method: 'POST', path: '/sentence', token, body: { key: 'k', text: 'Hello.' } });
  const again = await line.next('changed');
  assert.equal(again.data.what, 'waking-ended');
  await door.settled();
  await ask(door, { method: 'POST', path: '/sentence', token, body: { key: 'k2', text: '' } });
  await ask(door, { path: '/jobs', token });
  await door.settled();
  assert.deepEqual(line.events(), []);
  // Two wakings in all, and each went dormant again.
  const wakings = fromData(place, (db) => db.prepare("SELECT kind FROM timeline WHERE kind IN ('awake', 'dormant') ORDER BY id").all().map((r) => r.kind));
  assert.deepEqual(wakings, ['awake', 'dormant', 'awake', 'dormant']);
});

test('a sentence to a town with an operation cut short is refused with 409, and nothing is stored', async (t) => {
  const place = placeFor(t);
  const { door, token } = await doorFor(t, place);
  fs.writeFileSync(path.join(place.dir, JOURNAL), '{}');
  const seen = await ask(door, { method: 'POST', path: '/sentence', token, body: { key: 'k', text: 'Hello.' } });
  assert.equal(seen.status, 409);
  assert.equal(seen.body.refused[0].rule, 'town-interrupted');
  await door.settled();
  fs.rmSync(path.join(place.dir, JOURNAL));
  assert.deepEqual(counts(place), { events: 0, jobs: 0 });
});

test('a sentence while another program holds the town is refused with 503, and can be sent again', async (t) => {
  const place = placeFor(t);
  const { door, token } = await doorFor(t, place, { busyMs: 50 });
  // Another program holds the town: a second connection to the data file with its write lock taken.
  const other = openData(place.data);
  other.exec('BEGIN IMMEDIATE');
  let seen;
  try {
    seen = await ask(door, { method: 'POST', path: '/sentence', token, body: { key: 'k', text: 'Hello.' } });
  } finally {
    other.exec('ROLLBACK');
    other.close();
  }
  assert.equal(seen.status, 503);
  assert.equal(seen.body.refused[0].rule, 'town-busy');
  await door.settled();
  assert.deepEqual(counts(place), { events: 0, jobs: 0 });
  // Let go, the same sentence is taken.
  assert.equal((await ask(door, { method: 'POST', path: '/sentence', token, body: { key: 'k', text: 'Hello.' } })).status, 201);
  await door.settled();
  assert.deepEqual(counts(place), { events: 1, jobs: 1 });
});

test('close() closes the door without waiting for a waking that is still at work', async (t) => {
  const place = placeFor(t);
  // A waking that only ends when the test lets it: no sleeping, no clock.
  let letGo;
  const held = new Promise((resolve) => { letGo = resolve; });
  const handed = [];
  const { door, token } = await doorFor(t, place, {
    wakeWith: (call) => { handed.push(call.body.label); return held.then(() => ({ ok: true })); },
  });
  assert.equal((await ask(door, { method: 'POST', path: '/sentence', token, body: { key: 'k', text: 'Hello.' } })).status, 201);
  let settled = false;
  const waiting = door.settled().then(() => { settled = true; });
  await door.close();
  assert.equal(settled, false, 'the waking is still at work after close() returned');
  // The waking was handed the stand-in, and nothing else.
  assert.deepEqual(handed, ['the stand-in agent']);
  // The door is closed: nothing answers any more.
  await assert.rejects(ask(door, { path: '/town', token }), { code: 'ECONNREFUSED' });
  letGo();
  await waiting;
  assert.equal(settled, true);
});
