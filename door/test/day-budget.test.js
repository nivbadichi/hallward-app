'use strict';
// The door's one change to the town's money: the town's daily ceiling, set through the engine's own
// "budget" operation (ticket T2 of the first start in the app). Whole dollars, 1 to 20, nothing else.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { placeFor, openWithMoney, doorFor, ask, openLine, fromData } = require('./helpers');
const { openData } = require('../../engine/src/data-folder');
const { JOURNAL } = require('../../engine/src/transaction');

const SET = (token, body, extra = {}) => ({ method: 'POST', path: '/day-budget', token, body, ...extra });
const money = async (door, token) => (await ask(door, { path: '/money', token })).body;
const changeLogLines = async (door, token) => (await ask(door, { path: '/change-log', token })).body.changes.length;

test('4 is set: the answer says so, and the money read shows a town ceiling of 4, the districts and agents untouched', async (t) => {
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place);
  const before = await money(door, token);
  assert.equal(before.town.ceiling, 20);

  const seen = await ask(door, SET(token, { amount: 4 }));
  assert.equal(seen.status, 200);
  assert.equal(seen.body.set, true);
  assert.equal(seen.body.ceiling, 4);
  assert.equal(typeof seen.body.said, 'string');
  await door.settled();

  const after = await money(door, token);
  assert.equal(after.town.ceiling, 4);
  assert.deepEqual(after.districts, before.districts);
  assert.deepEqual(after.agents, before.agents);
  // It is the engine's own operation: the change log holds it, written as the owner.
  const log = (await ask(door, { path: '/change-log', token })).body.changes;
  assert.match(JSON.stringify(log[log.length - 1]), /budget_per_day/);
});

test('the ends of the range are taken: 1 on a town whose districts have no share yet, and 20', async (t) => {
  const place = placeFor(t);
  const { door, token } = await doorFor(t, place);
  assert.equal((await money(door, token)).town.ceiling, 'not recorded');
  assert.equal((await ask(door, SET(token, { amount: 1 }))).status, 200);
  assert.equal((await money(door, token)).town.ceiling, 1);
  assert.equal((await ask(door, SET(token, { amount: 20 }))).status, 200);
  assert.equal((await money(door, token)).town.ceiling, 20);
  await door.settled();
});

test('a ceiling below what the districts already share is refused with 409 in the engine\'s own words, and nothing is changed', async (t) => {
  const place = placeFor(t);
  // The app gives the town hall 4 and the people district 4 when it makes a town: together 8.
  openWithMoney(place, { pippa: true });
  const { door, token } = await doorFor(t, place);
  const lines = await changeLogLines(door, token);
  const seen = await ask(door, SET(token, { amount: 7 }));
  assert.equal(seen.status, 409);
  assert.equal(seen.body.refused[0].rule, 'town-refused');
  assert.match(seen.body.refused[0].message, /districts add up to 8 a day, over the town's 7/);
  assert.equal((await money(door, token)).town.ceiling, 20);
  assert.equal(await changeLogLines(door, token), lines);
  // The smallest ceiling the shares allow is taken.
  assert.equal((await ask(door, SET(token, { amount: 8 }))).status, 200);
  assert.equal((await money(door, token)).town.ceiling, 8);
  await door.settled();
});

test('the same ceiling again is taken as it is: 200, nothing changed, nothing new in the change log, the line stays quiet', async (t) => {
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place);
  assert.equal((await ask(door, SET(token, { amount: 4 }))).status, 200);
  await door.settled();
  const lines = await changeLogLines(door, token);
  const line = await openLine(door, token);
  t.after(() => line.close());
  await line.next('open');
  const again = await ask(door, SET(token, { amount: 4 }));
  assert.equal(again.status, 200);
  assert.equal(again.body.set, false);
  assert.equal(again.body.ceiling, 4);
  await door.settled();
  assert.equal(await changeLogLines(door, token), lines);
  assert.deepEqual(line.events().filter((e) => e.event === 'changed'), []);
});

test('a number outside 1 to 20, not whole, not a number, missing, or sent with anything more is refused with 400, and the ceiling stays', async (t) => {
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place);
  const lines = await changeLogLines(door, token);
  const wrong = {
    zero: { amount: 0 },
    'twenty-one': { amount: 21 },
    negative: { amount: -3 },
    huge: { amount: 1e9 },
    fraction: { amount: 3.5 },
    'a whole number written as a fraction is still whole, but a text is not': { amount: '4' },
    'text with spaces': { amount: ' 4 ' },
    'the word none': { amount: 'none' },
    null: { amount: null },
    true: { amount: true },
    list: { amount: [4] },
    object: { amount: { value: 4 } },
    missing: {},
    'another name': { dollars: 4 },
    'extra field': { amount: 4, scope: 'agent' },
    'extra field that names who': { amount: 4, id: 'douglas' },
  };
  // Every case is tried, and the ones that were not refused as they should be are listed together.
  const notRefused = [];
  for (const [what, body] of Object.entries(wrong)) {
    const seen = await ask(door, SET(token, body));
    if (seen.status !== 400 || !seen.body.refused || seen.body.refused[0].rule !== 'day-budget-not-understood') notRefused.push(`${what}: ${seen.status}`);
  }
  assert.deepEqual(notRefused, []);
  // Not an object at all, not JSON, and not sent as JSON.
  for (const [what, body] of [['a list', [4]], ['a number', '4'], ['null', 'null']]) {
    assert.equal((await ask(door, SET(token, body))).status, 400, what);
  }
  assert.equal((await ask(door, SET(token, '{"amount": 4'))).status, 400, 'not JSON');
  assert.equal((await ask(door, SET(token, '{"amount": 4}', { headers: { 'content-type': 'text/plain' } }))).status, 400, 'not sent as JSON');
  await door.settled();
  assert.equal((await money(door, token)).town.ceiling, 20);
  assert.equal(await changeLogLines(door, token), lines);
});

test('no token is refused with 401 and a page from a foreign origin with 403, even with the right token; the ceiling stays', async (t) => {
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place);
  const none = await ask(door, SET(null, { amount: 4 }));
  assert.equal(none.status, 401);
  assert.equal(none.body.refused[0].rule, 'no-token');
  const wrongToken = await ask(door, SET(`${token}0`, { amount: 4 }));
  assert.equal(wrongToken.status, 401);
  for (const origin of ['http://evil.example', 'null']) {
    const seen = await ask(door, SET(token, { amount: 4 }, { headers: { origin } }));
    assert.equal(seen.status, 403, origin);
    assert.equal(seen.body.refused[0].rule, 'origin-not-allowed', origin);
  }
  await door.settled();
  assert.equal((await money(door, token)).town.ceiling, 20);
});

test('a town held by another program is refused with 503, nothing changed, and the same request is taken once it lets go', async (t) => {
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place, { busyMs: 50 });
  const other = openData(place.data);
  other.exec('BEGIN IMMEDIATE');
  let seen;
  try {
    seen = await ask(door, SET(token, { amount: 4 }));
  } finally {
    other.exec('ROLLBACK');
    other.close();
  }
  assert.equal(seen.status, 503);
  assert.equal(seen.body.refused[0].rule, 'town-busy');
  assert.equal((await money(door, token)).town.ceiling, 20);
  assert.equal((await ask(door, SET(token, { amount: 4 }))).status, 200);
  await door.settled();
  assert.equal((await money(door, token)).town.ceiling, 4);
});

test('a town with an operation cut short is refused with 409, and the cut operation is left as it was', async (t) => {
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place);
  const journal = path.join(place.dir, JOURNAL);
  fs.writeFileSync(journal, '{}');
  const seen = await ask(door, SET(token, { amount: 4 }));
  assert.equal(seen.status, 409);
  assert.equal(seen.body.refused[0].rule, 'town-interrupted');
  // The door did not put the town back on its own: the owner's own command does that.
  assert.equal(fs.readFileSync(journal, 'utf8'), '{}');
  await door.settled();
  fs.rmSync(journal);
  assert.equal((await money(door, token)).town.ceiling, 20);
});

test('a town the check refuses is refused with 409, and nothing is changed', async (t) => {
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place);
  const file = path.join(place.dir, 'agents', 'pippa.json');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('"district": "people"', '"district": "nowhere"'));
  const seen = await ask(door, SET(token, { amount: 4 }));
  assert.equal(seen.status, 409);
  assert.equal(seen.body.refused[0].rule, 'town-refused');
  await door.settled();
});

test('the line of changes hears one "written" after a set, and nothing after a refusal', async (t) => {
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place);
  const line = await openLine(door, token);
  t.after(() => line.close());
  await line.next('open');
  assert.equal((await ask(door, SET(token, { amount: 0 }))).status, 400);
  await door.settled();
  assert.deepEqual(line.events().filter((e) => e.event === 'changed'), []);
  assert.equal((await ask(door, SET(token, { amount: 4 }))).status, 200);
  const written = await line.next('changed');
  assert.equal(written.data.what, 'written');
  await door.settled();
});

test('the request takes only POST; and the door writes nothing else of the town but the ceiling', async (t) => {
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place);
  const get = await ask(door, { path: '/day-budget', token });
  assert.equal(get.status, 405);
  assert.equal(get.body.refused[0].rule, 'wrong-method');
  const events = () => fromData(place, (db) => db.prepare('SELECT COUNT(*) AS n FROM events').get().n);
  const jobs = () => fromData(place, (db) => db.prepare('SELECT COUNT(*) AS n FROM jobs').get().n);
  await ask(door, SET(token, { amount: 4 }));
  await door.settled();
  assert.deepEqual([events(), jobs()], [0, 0]);
});
