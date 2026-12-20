'use strict';
// Every read, against a throwaway copy of the engine's sample town. Each is held against the
// engine's own read of the same files and the same data folder: the door shows the record, and
// adds nothing of its own.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { placeFor, asOwner, openWithMoney, doorFor, ask, fromData } = require('./helpers');
const { loadTown } = require('../../engine/src/town');
const { createQueue } = require('../../engine/src/jobs');
const { createRuns } = require('../../engine/src/runs');
const { openQuestions, askOwner } = require('../../engine/src/questions');
const { readChanges } = require('../../engine/src/operations');
const { townDay } = require('../../engine/src/guard');
const { JOURNAL } = require('../../engine/src/transaction');
const { NOT_RECORDED } = require('../src/reads');

const records = (place) => loadTown(place.dir).agents.map((e) => e.record);

test('the town: its name, its switch and whether it is awake, as the town and its data say', async (t) => {
  const place = placeFor(t);
  const { door, token } = await doorFor(t, place);
  const seen = await ask(door, { path: '/town', token });
  assert.equal(seen.status, 200);
  assert.deepEqual(seen.body, { name: 'Sample town', switch: 'frozen', awake: 'dormant', awake_since: null, accepted: true });

  asOwner(place, 'open', {});
  assert.equal((await ask(door, { path: '/town', token })).body.switch, 'open');
});

test('the agents: id, name, role, district and status of every record, as the records say now', async (t) => {
  const place = placeFor(t);
  const { door, token } = await doorFor(t, place);
  const expected = () => records(place).map((r) => ({ id: r.id, name: r.name, role: r.role, district: r.district, status: r.status }));
  const seen = await ask(door, { path: '/agents', token });
  assert.equal(seen.status, 200);
  assert.equal(seen.body.agents.length, 7);
  assert.deepEqual(seen.body.agents, expected());

  asOwner(place, 'pause', { id: 'nigel', reason: 'owner' });
  const after = await ask(door, { path: '/agents', token });
  assert.equal(after.body.agents.find((a) => a.id === 'nigel').status, 'paused');
  assert.deepEqual(after.body.agents, expected());
});

test('the jobs, the runs and the open questions are the engine\'s own lists of the same data folder', async (t) => {
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place);
  for (const where of ['/jobs', '/runs', '/questions']) {
    const empty = await ask(door, { path: where, token });
    assert.equal(empty.status, 200, where);
  }
  assert.deepEqual((await ask(door, { path: '/jobs', token })).body.jobs, []);
  assert.deepEqual((await ask(door, { path: '/runs', token })).body.runs, []);
  assert.deepEqual((await ask(door, { path: '/questions', token })).body.questions, []);

  // The sentence makes a job; the waking does it with the stand-in, and its run is on record.
  const said = await ask(door, { method: 'POST', path: '/sentence', token, body: { key: 'click-1', text: 'Plan the spring fair.' } });
  assert.equal(said.status, 201);
  await door.settled();
  fromData(place, (db) => askOwner(db, { ts: Date.now(), key: 'test:a-question', text: 'Is the hall booked?', answers: ['yes', 'no'] }));

  const jobs = (await ask(door, { path: '/jobs', token })).body.jobs;
  const engineJobs = fromData(place, (db) => createQueue(db).list());
  assert.deepEqual(jobs.map((j) => [j.id, j.status, j.kind, j.agent, j.agent_version, j.event_id, j.project]),
    engineJobs.map((j) => [j.id, j.status, j.kind, j.agent, j.agent_version, j.event_id, j.project]));
  assert.deepEqual(jobs[0].payload, { text: 'Plan the spring fair.' });
  assert.equal(jobs[0].created, new Date(engineJobs[0].created).toISOString());

  const runs = (await ask(door, { path: '/runs', token })).body;
  const engineRuns = fromData(place, (db) => ({ list: createRuns(db).list(), ledger: createRuns(db).ledger() }));
  assert.deepEqual(runs.runs.map((r) => [r.id, r.job, r.agent, r.outcome, r.ledger]), engineRuns.list.map((r) => [r.id, r.job_id, r.agent, r.outcome, r.ledger]));
  assert.deepEqual(runs.ledger, engineRuns.ledger);
  assert.equal(runs.runs[0].ledger, 'ran and found nothing');
  // The stand-in reports no cost: it is said so, never shown as zero.
  assert.equal(runs.runs[0].cost_usd, NOT_RECORDED);
  // Douglas's only run today had no cost: his spent, his district's and the town's are not known.
  const money = (await ask(door, { path: '/money', token })).body;
  assert.deepEqual(money.town, { spent: NOT_RECORDED, runs_without_a_reported_cost: 1, ceiling: 20 });
  assert.deepEqual(money.agents.find((a) => a.id === 'douglas'), { id: 'douglas', district: 'town-hall', spent: NOT_RECORDED, runs_without_a_reported_cost: 1, ceiling: 2 });
  assert.deepEqual(money.districts.find((d) => d.id === 'town-hall'), { id: 'town-hall', spent: NOT_RECORDED, runs_without_a_reported_cost: 1, ceiling: 4 });
  assert.deepEqual(money.agents.find((a) => a.id === 'pippa'), { id: 'pippa', district: 'people', spent: 0, runs_without_a_reported_cost: 0, ceiling: NOT_RECORDED });

  const questions = (await ask(door, { path: '/questions', token })).body.questions;
  const engineQuestions = fromData(place, (db) => openQuestions(db));
  assert.deepEqual(questions.map((q) => [q.id, q.text, q.kind, q.answers]), engineQuestions.map((q) => [q.id, q.text, q.kind, q.answers]));
  assert.deepEqual(questions[0].answers, ['yes', 'no']);
});

test('the change log is the registry\'s own, oldest first', async (t) => {
  const place = placeFor(t);
  const { door, token } = await doorFor(t, place);
  assert.deepEqual((await ask(door, { path: '/change-log', token })).body, { changes: [] });
  asOwner(place, 'pause', { id: 'nigel', reason: 'owner' });
  asOwner(place, 'resume', { id: 'nigel' });
  const seen = (await ask(door, { path: '/change-log', token })).body.changes;
  assert.equal(seen.length, 2);
  assert.deepEqual(seen, readChanges(place.dir));
  assert.deepEqual(seen.map((line) => [line.who, line.operation]), [['owner', 'pause'], ['owner', 'resume']]);
});

test('money: a ceiling the town never set is "not recorded", never a number; spent is counted from the record', async (t) => {
  const place = placeFor(t);
  const { door, token } = await doorFor(t, place);
  const bare = (await ask(door, { path: '/money', token })).body;
  assert.equal(bare.town.ceiling, NOT_RECORDED);
  assert.equal(bare.town.spent, 0);
  assert.equal(bare.agents.length, 7);
  for (const purse of [...bare.agents, ...bare.districts]) assert.equal(purse.ceiling, NOT_RECORDED, purse.id);

  // Ceilings as the owner set them, and what the record holds as spent today.
  asOwner(place, 'budget', { scope: 'town', id: null, amount: 20 });
  asOwner(place, 'budget', { scope: 'district', id: 'town-hall', amount: 4 });
  asOwner(place, 'budget', { scope: 'agent', id: 'douglas', amount: 2 });
  const town = loadTown(place.dir);
  const day = townDay(town.settings, new Date());
  fromData(place, (db) => {
    db.prepare('INSERT INTO budget (day, agent, usd) VALUES (?, ?, ?)').run(day, 'douglas', 0.75);
    db.prepare('INSERT INTO budget (day, agent, usd) VALUES (?, ?, ?)').run(day, 'nigel', 0.5);
    db.prepare('INSERT INTO budget (day, agent, usd) VALUES (?, ?, ?)').run('2000-01-01', 'douglas', 99);
  });
  const money = (await ask(door, { path: '/money', token })).body;
  assert.equal(money.day, day);
  assert.deepEqual(money.town, { spent: 1.25, runs_without_a_reported_cost: 0, ceiling: 20 });
  assert.deepEqual(money.districts.find((d) => d.id === 'town-hall'), { id: 'town-hall', spent: 0.75, runs_without_a_reported_cost: 0, ceiling: 4 });
  assert.deepEqual(money.districts.find((d) => d.id === 'code'), { id: 'code', spent: 0.5, runs_without_a_reported_cost: 0, ceiling: NOT_RECORDED });
  assert.deepEqual(money.agents.find((a) => a.id === 'douglas'), { id: 'douglas', district: 'town-hall', spent: 0.75, runs_without_a_reported_cost: 0, ceiling: 2 });
  assert.deepEqual(money.agents.find((a) => a.id === 'pippa'), { id: 'pippa', district: 'people', spent: 0, runs_without_a_reported_cost: 0, ceiling: NOT_RECORDED });

  // Runs of today with no cost reported, as the ledger holds them: counted per purse. Where a
  // cost is also on record the sum stands; where none is, spent is "not recorded"; a run that did
  // not run spent nothing and is not counted.
  fromData(place, (db) => {
    const queue = createQueue(db);
    const runOf = (agent, outcome) => {
      const { id } = queue.enqueue({ agent, kind: agent === 'douglas' ? 'answer_owner' : 'research', agentVersion: 1 });
      db.prepare('INSERT INTO runs (job_id, attempt, agent, agent_version, worker, started, ended, outcome, cost_usd) VALUES (?, NULL, ?, 1, NULL, ?, ?, ?, NULL)')
        .run(id, agent, Date.now(), Date.now(), outcome);
    };
    runOf('douglas', 'nothing');
    runOf('pippa', 'result');
    runOf('rupert', 'not_run');
  });
  const later = (await ask(door, { path: '/money', token })).body;
  assert.deepEqual(later.agents.find((a) => a.id === 'douglas'), { id: 'douglas', district: 'town-hall', spent: 0.75, runs_without_a_reported_cost: 1, ceiling: 2 });
  assert.deepEqual(later.agents.find((a) => a.id === 'pippa'), { id: 'pippa', district: 'people', spent: NOT_RECORDED, runs_without_a_reported_cost: 1, ceiling: NOT_RECORDED });
  assert.deepEqual(later.districts.find((d) => d.id === 'people'), { id: 'people', spent: NOT_RECORDED, runs_without_a_reported_cost: 1, ceiling: NOT_RECORDED });
  assert.deepEqual(later.agents.find((a) => a.id === 'rupert'), { id: 'rupert', district: 'money', spent: 0, runs_without_a_reported_cost: 0, ceiling: NOT_RECORDED });
  assert.deepEqual(later.town, { spent: 1.25, runs_without_a_reported_cost: 2, ceiling: 20 });
});

test('a town with an operation cut short is not read: the door says so, as the engine\'s commands do', async (t) => {
  const place = placeFor(t);
  const { door, token } = await doorFor(t, place);
  fs.writeFileSync(path.join(place.dir, JOURNAL), '{}');
  for (const where of ['/town', '/agents', '/change-log', '/money']) {
    const seen = await ask(door, { path: where, token });
    assert.equal(seen.status, 409, where);
    assert.equal(seen.body.refused[0].rule, 'town-interrupted', where);
  }
});

test('a path the door does not have is refused, and a read does not take POST', async (t) => {
  const place = placeFor(t);
  const { door, token } = await doorFor(t, place);
  assert.equal((await ask(door, { path: '/secrets', token })).status, 404);
  assert.equal((await ask(door, { method: 'POST', path: '/town', token, body: {} })).status, 405);
  assert.equal((await ask(door, { method: 'GET', path: '/sentence', token })).status, 405);
});
