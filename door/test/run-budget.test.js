'use strict';
// The owner's cap on one run, set through the door (the engine's own "budget" operation, scope "run"),
// and the two caps and where today stands against the day's, as the money read shows them: the one
// place the page reads them from. Half dollars from 0.5 to 20; nothing else is taken.

const test = require('node:test');
const assert = require('node:assert/strict');
const { placeFor, openWithMoney, doorFor, ask, fromData } = require('./helpers');
const { loadTown } = require('../../engine/src/town');
const { townDay } = require('../../engine/src/guard');

const SET = (token, body, extra = {}) => ({ method: 'POST', path: '/run-budget', token, body, ...extra });
const money = async (door, token) => (await ask(door, { path: '/money', token })).body;

test('the caps are read with their defaults and range: one dollar a run, and a day that is as the owner set it', async (t) => {
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place);
  const { caps } = await money(door, token);
  assert.equal(caps.per_run_usd, 1);
  assert.equal(caps.per_day_usd, 20, 'the day the owner set, not a number of the engine\'s');
  assert.deepEqual(caps.defaults, { per_run_usd: 1, per_day_usd: 3 });
  assert.deepEqual(caps.range, { per_run_usd: { min: 0.5, max: 20, step: 0.5 }, per_day_usd: { min: 1, max: 20, step: 1 } });
  assert.equal(caps.today, 'ok');
  assert.equal(caps.warn_at, 0.8);
});

test('a day with no limit is read as no limit, never as a number', async (t) => {
  const place = placeFor(t);
  const { door, token } = await doorFor(t, place);
  const { caps } = await money(door, token);
  assert.equal(caps.per_day_usd, 'not recorded');
  assert.equal(caps.today, 'no-limit');
});

test('2.5 is set: the answer says so, the money read shows it, and the day\'s ceiling is untouched', async (t) => {
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place);
  const before = await money(door, token);
  const seen = await ask(door, SET(token, { amount: 2.5 }));
  assert.equal(seen.status, 200);
  assert.equal(seen.body.set, true);
  assert.equal(seen.body.cap, 2.5);
  assert.equal(typeof seen.body.said, 'string');
  await door.settled();
  const after = await money(door, token);
  assert.equal(after.caps.per_run_usd, 2.5);
  assert.equal(after.town.ceiling, before.town.ceiling);
  assert.deepEqual(after.districts, before.districts);
  assert.deepEqual(after.agents, before.agents);
  // It is the town's own settings, written by the engine's operation as the owner.
  assert.equal(loadTown(place.dir).settings.limits.max_usd_per_run, 2.5);
  const log = (await ask(door, { path: '/change-log', token })).body.changes;
  assert.match(JSON.stringify(log[log.length - 1]), /max_usd_per_run/);
});

test('the ends of the range are taken, and the same cap again changes nothing', async (t) => {
  const place = placeFor(t);
  const { door, token } = await doorFor(t, place);
  for (const amount of [0.5, 20, 1]) {
    const seen = await ask(door, SET(token, { amount }));
    assert.equal(seen.status, 200, String(amount));
    assert.equal((await money(door, token)).caps.per_run_usd, amount);
  }
  const again = await ask(door, SET(token, { amount: 1 }));
  assert.equal(again.status, 200);
  assert.equal(again.body.set, false);
  await door.settled();
});

test('what is outside the range, off a half step, or not a plain number is refused, and nothing is written', async (t) => {
  const place = placeFor(t);
  const { door, token } = await doorFor(t, place);
  const before = loadTown(place.dir).settings;
  for (const body of [{ amount: 0 }, { amount: 0.25 }, { amount: 0.49 }, { amount: 1.3 }, { amount: 20.5 }, { amount: 21 }, { amount: -1 }, { amount: '2' }, { amount: null }, { amount: 2, extra: 1 }, {}, [], 2, 'two']) {
    const seen = await ask(door, SET(token, body));
    assert.equal(seen.status, 400, JSON.stringify(body));
    // A body that is not an object at all is the door's own "not json" of every route; the rest are this route's.
    if (body !== null && typeof body === 'object' && !Array.isArray(body)) assert.equal(seen.body.refused[0].rule, 'run-budget-not-understood');
    else assert.ok(['run-budget-not-understood', 'not-json'].includes(seen.body.refused[0].rule), seen.body.refused[0].rule);
  }
  assert.deepEqual(loadTown(place.dir).settings, before);
  assert.equal((await money(door, token)).caps.per_run_usd, 1);
});

test('the route takes a token and a POST like the others', async (t) => {
  const place = placeFor(t);
  const { door, token } = await doorFor(t, place);
  assert.equal((await ask(door, SET(null, { amount: 2 }))).status, 401);
  assert.equal((await ask(door, { path: '/run-budget', token })).status, 405);
});

test('today against the day: ok below four fifths, near from four fifths, stopped when all of it is used', async (t) => {
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place);
  const day = townDay(loadTown(place.dir).settings, new Date());
  const spend = (usd) => fromData(place, (db) => db.prepare('INSERT INTO budget (day, agent, usd) VALUES (?, ?, ?) ON CONFLICT (day, agent) DO UPDATE SET usd = excluded.usd').run(day, 'douglas', usd));
  const today = async () => (await money(door, token)).caps.today;
  spend(15.9);
  assert.equal(await today(), 'ok', '15.9 of 20 is under four fifths');
  spend(16);
  assert.equal(await today(), 'near', '16 of 20 is four fifths');
  spend(19.99);
  assert.equal(await today(), 'near');
  spend(20);
  assert.equal(await today(), 'stopped');
  spend(25);
  assert.equal(await today(), 'stopped', 'a run may pass its ceiling by what its last step cost');
});

test('the page: a row for the cap on a run that goes through the core, the cap shown beside the money, and the 80% and 100% notes in English and Hebrew, right to left', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const page = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'design', 'arena.src.html'), 'utf8');
  assert.ok(page.includes("invoke('set_run_budget',{dollars:n})"), 'the row writes through the core');
  assert.ok(page.includes('The most one run may cost'));
  assert.ok(page.includes('One run may cost up to '), 'the cap is shown with the money');
  assert.ok(page.includes("t==='near'") && page.includes("t==='stopped'"));
  assert.ok(page.includes('dir="rtl" lang="he"'), 'the Hebrew notes are right to left');
  assert.ok(page.includes('היום הגיע ל-80% מהתקרה היומית') && page.includes('התקרה היומית נוצלה במלואה'));
  // The page counts nothing itself: the word comes from the money read.
  assert.ok(page.includes('DM.data.money.caps'));
});
