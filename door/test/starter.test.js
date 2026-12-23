'use strict';
// The starter read (docs/adr/0046): the gear, the safe settings and the starter jobs of the town the
// door was opened on, held against the town's own record. And each starter job, handed over as a
// sentence the way the owner's own words are, makes one job for the lead and asks no yes.

const test = require('node:test');
const assert = require('node:assert/strict');
const { placeFor, asOwner, openWithMoney, doorFor, ask, fromData } = require('./helpers');
const { loadTown } = require('../../engine/src/town');
const { createQueue } = require('../../engine/src/jobs');
const { openQuestions } = require('../../engine/src/questions');
const { STARTER_JOBS } = require('../../engine/src/starter-pack');
const { ASKS_TO_SEND } = require('../src/stand-in-lead');

const records = (place) => loadTown(place.dir).agents.map((e) => e.record);
const gearOf = (body, id) => body.agents.find((a) => a.id === id).gear;

test('the starter read: every agent\'s first four skills, two in hand and two locked, in the town\'s own order', async (t) => {
  const place = placeFor(t);
  const { door, token } = await doorFor(t, place);
  const seen = await ask(door, { path: '/starter', token });
  assert.equal(seen.status, 200);
  assert.equal(seen.body.agents.length, 7);
  for (const r of records(place)) {
    const gear = gearOf(seen.body, r.id);
    assert.deepEqual(gear.map((g) => g.skill), r.skills.slice(0, 4), r.id);
    assert.deepEqual(gear.map((g) => g.state), ['hand', 'hand', 'locked', 'locked'], r.id);
    assert.deepEqual(gear.slice(2).map((g) => [g.rule, g.need, g.have]), [['jobs', 3, 0], ['days', 7, null]], r.id);
  }
  // The sample town has no change on record: its days are not known, and nothing is made up.
  assert.equal(seen.body.days, null);
});

test('the starter read: the days a town has stood come from its first change, and the slot opens after a week', async (t) => {
  const place = placeFor(t);
  asOwner(place, 'pause', { id: 'nigel', reason: 'owner' });
  asOwner(place, 'resume', { id: 'nigel' });
  const { door, token } = await doorFor(t, place);
  const seen = (await ask(door, { path: '/starter', token })).body;
  assert.equal(seen.days, 0);
  assert.deepEqual(gearOf(seen, 'prudence')[3], { skill: 'inbox-triage', state: 'locked', rule: 'days', need: 7, have: 0 });
});

test('the starter read: a locked slot\'s progress moves after finished jobs and is never taken back', async (t) => {
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place);
  assert.equal(gearOf((await ask(door, { path: '/starter', token })).body, 'douglas')[2].have, 0);

  for (let n = 1; n <= 3; n += 1) {
    const said = await ask(door, { method: 'POST', path: '/sentence', token, body: { key: `starter-${n}`, text: `Douglas, a small thing, number ${n}.` } });
    assert.equal(said.status, 201);
    await door.settled();
    const gear = gearOf((await ask(door, { path: '/starter', token })).body, 'douglas');
    const done = fromData(place, (db) => createQueue(db).list().filter((j) => j.agent === 'douglas' && j.status === 'done').length);
    assert.equal(done, n);
    assert.equal(gear[2].have, n, 'the slot shows the jobs the town finished');
    assert.equal(gear[2].state, n >= 3 ? 'open' : 'locked');
  }
  // More work later does not close it.
  await ask(door, { method: 'POST', path: '/sentence', token, body: { key: 'starter-4', text: 'Douglas, one more.' } });
  await door.settled();
  assert.equal(gearOf((await ask(door, { path: '/starter', token })).body, 'douglas')[2].state, 'open');
  // Another agent's slot has not moved.
  assert.equal(gearOf((await ask(door, { path: '/starter', token })).body, 'prudence')[2].have, 0);
});

test('the starter read: the safe settings are the town\'s own values, and the daily limit follows the town', async (t) => {
  const place = placeFor(t);
  const { door, token } = await doorFor(t, place);
  const rows = (await ask(door, { path: '/starter', token })).body.defaults;
  assert.deepEqual(rows.map((r) => [r.key, r.value]), [['limit', '90% of your Claude limits'], ['send', 'Ask first'], ['delete', 'Never'], ['money', 'Never']], 'on the owner\'s own plan the setting that holds is where HallWard pauses (ADR-0050)');

  openWithMoney(place);
  const open = (await ask(door, { path: '/starter', token })).body.defaults;
  assert.equal(open[0].value, '90% of your Claude limits');
  assert.equal(loadTown(place.dir).settings.budget_per_day, 20);
});

test('each starter job, handed over as a sentence, makes one job for the lead and asks for no yes', async (t) => {
  const place = placeFor(t);
  openWithMoney(place, { pippa: true });
  const { door, token } = await doorFor(t, place);
  const listed = (await ask(door, { path: '/starter', token })).body.jobs;
  assert.deepEqual(listed.map((j) => j.agent).sort(), STARTER_JOBS.map((j) => j.agent).sort());
  for (const job of listed) {
    assert.ok(!ASKS_TO_SEND.test(job.sentence), `${job.agent}: the lead's script would hand it on as a send`);
    const said = await ask(door, { method: 'POST', path: '/sentence', token, body: { key: `starter-${job.agent}`, text: job.sentence } });
    assert.equal(said.status, 201, job.agent);
    assert.equal(said.body.jobs.length, 1, job.agent);
    assert.equal(said.body.jobs[0].kind, 'answer_owner');
    assert.equal(said.body.jobs[0].agent, 'douglas');
    await door.settled();
  }
  const all = fromData(place, (db) => createQueue(db).list());
  assert.deepEqual([...new Set(all.map((j) => j.kind))], ['answer_owner'], 'no job of another kind, so nothing was handed on to be sent or posted');
  assert.ok(all.every((j) => j.status === 'done'));
  assert.deepEqual(fromData(place, (db) => openQuestions(db)), []);
});
