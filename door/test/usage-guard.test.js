'use strict';
// Where HallWard pauses on the owner's own Claude plan, and how the Budget tool reads his limits
// (docs/adr/0050): set through the door as the engine's own "budget" operation for the scope "usage";
// read with how the town is paid for. In a door with no Claude program nothing is read, and the
// answer says so instead of making up a number.

const test = require('node:test');
const assert = require('node:assert/strict');
const { placeFor, openWithMoney, doorFor, ask } = require('./helpers');
const { loadTown } = require('../../engine/src/town');

const SET = (token, body, extra = {}) => ({ method: 'POST', path: '/usage-guard', token, body, ...extra });
const money = async (door, token) => (await ask(door, { path: '/money', token })).body;

test('the money read says how the town is paid for, and the guard with its range', async (t) => {
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place);
  const read = await money(door, token);
  assert.equal(read.mode, 'plan', 'a town starts paid for by the owner\'s own plan');
  assert.deepEqual(read.usage_guard, { pause_pct: 90, warn_pct: 80, default_pause_pct: 90, range: { min: 50, max: 95, step: 5 } });
});

test('the usage read, in a door with no Claude: nothing readable, nothing made up, the guard as it stands', async (t) => {
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place);
  const seen = await ask(door, { path: '/usage', token });
  assert.equal(seen.status, 200);
  assert.equal(seen.body.mode, 'plan');
  assert.equal(seen.body.way, 'stand-in');
  assert.equal(seen.body.readable, false);
  assert.equal(seen.body.reading, null);
  assert.equal(seen.body.standing.state, 'unknown');
  assert.equal(seen.body.estimate, null, 'no estimate before runs were measured');
  assert.equal(seen.body.guard.pause_pct, 90);
});

test('75 is set: the answer says so, the money read shows it, and it is the town\'s own settings', async (t) => {
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place);
  const seen = await ask(door, SET(token, { pause: 75 }));
  assert.equal(seen.status, 200);
  assert.equal(seen.body.set, true);
  assert.equal(seen.body.pause, 75);
  await door.settled();
  const read = await money(door, token);
  assert.equal(read.usage_guard.pause_pct, 75);
  assert.equal(read.usage_guard.warn_pct, 65);
  assert.equal(loadTown(place.dir).settings.usage_guard.pause_pct, 75);
  const again = await ask(door, SET(token, { pause: 75 }));
  assert.equal(again.status, 200);
  assert.equal(again.body.set, false);
});

test('the ends of the range are taken; nothing outside it is, and nothing is changed by a refusal', async (t) => {
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place);
  for (const pause of [50, 95]) assert.equal((await ask(door, SET(token, { pause }))).status, 200, String(pause));
  await door.settled();
  for (const wrong of [100, 49, 96, 92, 0, -5, '90', null, NaN, true]) {
    const refused = await ask(door, SET(token, { pause: wrong }));
    assert.equal(refused.status, 400, String(wrong));
    assert.equal(refused.body.refused[0].rule, 'usage-guard-not-understood');
  }
  for (const body of [{}, { pause: 80, extra: 1 }, { amount: 80 }, [80], 80]) {
    const refused = await ask(door, SET(token, body));
    assert.equal(refused.status, 400, JSON.stringify(body));
  }
  assert.equal((await money(door, token)).usage_guard.pause_pct, 95);
});

test('the guard cannot be switched off from the door: no value means no guard', async (t) => {
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place);
  for (const body of [{ pause: 100 }, { pause: 'off' }, { pause: null }, { pause: 'none' }]) {
    assert.equal((await ask(door, SET(token, body))).status, 400, JSON.stringify(body));
  }
  assert.equal(loadTown(place.dir).settings.usage_guard, undefined);
});

test('a change needs the token, like every change through the door', async (t) => {
  const place = placeFor(t);
  const { door } = await doorFor(t, place);
  const seen = await ask(door, SET(null, { pause: 80 }));
  assert.ok([401, 403].includes(seen.status), String(seen.status));
});
