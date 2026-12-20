'use strict';
// The page's own gear logic (app/design/arena.src.html, the starter pack block), run in a plain sandbox with
// stand-ins for the page. It reads the page's source text; where that file is not beside the door (the sealed
// container copies only gateway, engine and door) the tests skip, and say so.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PAGE = path.join(__dirname, '..', '..', 'app', 'design', 'arena.src.html');
const HAVE = fs.existsSync(PAGE);
const skip = HAVE ? false : 'the page source is not beside the door here';

function block() {
  const s = fs.readFileSync(PAGE, 'utf8').replace(/\r\n/g, '\n');
  const a = s.indexOf('var GEARTXT=');
  const b = s.indexOf('/* signs drawn as square pixels');
  assert.ok(a > 0 && b > a, 'the starter pack block is in the page');
  return s.slice(a, b);
}

// A page with the given town answer (null: the browser stand-in) and a stored list (or none).
function page({ starter, town = 'T1', stored, agents }) {
  const said = [];
  const store = new Map();
  if (stored !== undefined) store.set('hallward.gear', stored);
  const ctx = {
    DM: starter === null ? null : { app: true, data: { starter } },
    AG: agents,
    FS: { fin: false },
    said,
    fsTown: () => town,
    announce: (t) => said.push(t),
    esc: (x) => String(x),
    hwSvg: () => '',
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v) },
    store,
  };
  vm.createContext(ctx);
  vm.runInContext(block(), ctx);
  return ctx;
}

const names = ['douglas', 'prudence', 'pippa', 'nigel', 'rupert', 'sterling', 'ambrose'];
const AGENTS = names.map((id) => ({ id, name: id[0].toUpperCase() + id.slice(1), done: 0 }));
// A town older than a week: every agent has four slots and the fourth is open already.
const oldTown = () => ({
  days: 30,
  agents: names.map((id) => ({
    id,
    gear: [
      { skill: 'a-' + id, state: 'hand' },
      { skill: 'b-' + id, state: 'hand' },
      { skill: 'c-' + id, state: 'open', rule: 'jobs', need: 3, have: 3 },
      { skill: 'd-' + id, state: 'open', rule: 'days', need: 7, have: 7 },
    ],
  })),
});

test('first load of a town older than a week: no announcement and no "Open, new" for any agent', { skip }, () => {
  const p = page({ starter: oldTown(), agents: AGENTS });
  vm.runInContext('gearAll()', p);
  assert.deepEqual(p.said, []);
  for (const a of AGENTS) {
    p.a = a;
    const html = vm.runInContext('hwGearHtml(a)', p);
    assert.match(html, /Open</, a.id + ' shows its open slots');
    assert.doesNotMatch(html, /Open, new/, a.id + ' has nothing new');
  }
  assert.deepEqual(p.said, []);
});

test('the same holds when only one card is opened first, then the others one by one', { skip }, () => {
  const p = page({ starter: oldTown(), agents: AGENTS });
  for (const a of AGENTS) {
    p.a = a;
    const html = vm.runInContext('hwGearHtml(a)', p);
    assert.doesNotMatch(html, /Open, new/, a.id);
  }
  assert.deepEqual(p.said, []);
});

test('the browser stand-in has no news on a first look either', { skip }, () => {
  const p = page({ starter: null, town: '', agents: AGENTS });
  for (const a of AGENTS) {
    p.a = a;
    assert.doesNotMatch(vm.runInContext('hwGearHtml(a)', p), /Open, new/, a.id);
  }
  assert.deepEqual(p.said, []);
});

test('a slot that opens after the first look is news once, and is kept open', { skip }, () => {
  const first = oldTown();
  first.agents[2].gear[3] = { skill: 'd-pippa', state: 'locked', rule: 'days', need: 7, have: 3 };
  const p = page({ starter: first, agents: AGENTS });
  vm.runInContext('gearAll()', p);
  assert.deepEqual(p.said, []);
  p.DM.data.starter = oldTown(); // a week passes: Pippa's fourth slot opens
  vm.runInContext('gearAll()', p);
  assert.equal(p.said.length, 1);
  assert.match(p.said[0], /Pippa/);
  p.a = AGENTS[2];
  assert.match(vm.runInContext('hwGearHtml(a)', p), /Open, new/);
  assert.doesNotMatch(vm.runInContext('hwGearHtml(a)', p), /Open, new/); // once only
  // the count falls back: the slot stays open
  p.DM.data.starter = first;
  assert.doesNotMatch(vm.runInContext('hwGearHtml(a)', p), /Locked/);
});

test('a town that has not answered sets no baseline', { skip }, () => {
  const p = page({ starter: undefined, agents: AGENTS });
  p.a = AGENTS[0];
  vm.runInContext('hwGearHtml(a)', p);
  assert.equal(p.store.has('hallward.gear'), false);
});

test('a list made over another town is not this town\'s, whenever a town is set', { skip }, () => {
  const mine = JSON.stringify({ town: 'T1', open: ['x:y'] });
  const other = JSON.stringify({ town: 'T2', open: ['x:y'] });
  const noTown = JSON.stringify({ open: ['x:y'] });
  assert.equal(JSON.stringify(vm.runInContext('gearLoad()', page({ starter: oldTown(), agents: AGENTS, stored: mine }))), '["x:y"]');
  assert.equal(vm.runInContext('gearLoad()', page({ starter: oldTown(), agents: AGENTS, stored: other })), null);
  assert.equal(vm.runInContext('gearLoad()', page({ starter: oldTown(), agents: AGENTS, stored: noTown })), null);
});

test('while the app town has no name yet, no stored list is used and nothing is saved', { skip }, () => {
  const other = JSON.stringify({ town: 'T2', open: ['douglas:c-douglas'] });
  const p = page({ starter: oldTown(), town: '', agents: AGENTS, stored: other });
  assert.equal(vm.runInContext('gearLoad()', p), null);
  vm.runInContext('gearAll()', p);
  p.a = AGENTS[0];
  vm.runInContext('hwGearHtml(a)', p);
  assert.equal(p.store.get('hallward.gear'), other, 'the stored list is left as it was');
  assert.deepEqual(p.said, []);
});

test('a skill with no words, or named like an object method, shows under its own id', { skip }, () => {
  const p = page({ starter: oldTown(), agents: AGENTS });
  const one = { id: 'douglas', name: 'Douglas', done: 0 };
  p.DM.data.starter.agents[0].gear[0] = { skill: 'constructor', state: 'hand' };
  p.DM.data.starter.agents[0].gear[1] = { skill: 'toString', state: 'hand' };
  p.a = one;
  const html = vm.runInContext('hwGearHtml(a)', p);
  assert.match(html, /<b>constructor<\/b>/);
  assert.match(html, /<b>toString<\/b>/);
});
