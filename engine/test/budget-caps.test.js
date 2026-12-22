'use strict';
// The owner's two caps on money: what one run may cost and what the town may spend in a day.
// They are the owner's, kept in the town's own settings, and nothing else in the engine fixes a
// number of its own (the one place a number is named is limits.js, as what a town starts with).
// Here: the defaults and the range, the operation and the command that set the run cap, a raised
// cap being honoured everywhere it is read, the word at four fifths of the day, and the stop at
// the whole day, said in English and in Hebrew and never silently.
// Claude is never started here: the worker is tested against plain functions.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startNext } = require('../src/worker');
const { takeEvent } = require('../src/events');
const { openData } = require('../src/data-folder');
const { loadTown } = require('../src/town');
const { judge, nearlyUsed } = require('../src/guard');
const { ownRunUsd } = require('../src/own-computer');
const {
  budgetCapsOf, dayStanding, capProblem, budgetWords, maxUsdPerRunOf, BUDGET_DEFAULTS, BUDGET_RANGE, DEFAULT_MAX_USD_PER_RUN, WARN_AT,
} = require('../src/limits');
const { NOW, sampleTown, recordOf, townWithFiles, operateOn, run } = require('./helpers');

const must = (result) => { assert.equal(result.ok, true, JSON.stringify(result.refused || result)); return result; };
const mail = (place, key) => must(takeEvent({ townDir: place.dir, dataDir: place.data, event: { source: 'mail', type: 'new', key, payload: { id: key } }, now: NOW })).jobs[0];
const next = (place, body) => startNext({ townDir: place.dir, dataDir: place.data, body, now: NOW });
const timeline = (place, kind) => {
  const db = openData(place.data);
  try { return db.prepare('SELECT * FROM timeline WHERE kind = ? ORDER BY id').all(kind); } finally { db.close(); }
};

// A town where work can start, with the day's limit the owner chose and Prudence's share of it.
function openTown(t, { day = 3, prudence = 1 } = {}) {
  const place = townWithFiles(t);
  must(operateOn(place, 'budget', { scope: 'town', id: null, amount: day }));
  must(operateOn(place, 'budget', { scope: 'district', id: 'planning', amount: day }));
  must(operateOn(place, 'budget', { scope: 'agent', id: 'prudence', amount: prudence }));
  must(operateOn(place, 'open', {}));
  return place;
}
const worked = (cost) => async () => ({ outcome: 'nothing', checked: ['looked'], cost });

// ---------- the defaults, the range and what is read ----------

test('a town starts with one dollar a run and three a day, and the range the owner may set is on the same list', () => {
  assert.deepEqual({ ...BUDGET_DEFAULTS }, { perRunUsd: 1, perDayUsd: 3 });
  assert.equal(DEFAULT_MAX_USD_PER_RUN, BUDGET_DEFAULTS.perRunUsd, 'one number for the default of a run');
  assert.deepEqual(JSON.parse(JSON.stringify(BUDGET_RANGE)), {
    perRunUsd: { min: 0.5, max: 20, step: 0.5 },
    perDayUsd: { min: 1, max: 20, step: 1 },
  });
});

test('the caps are read from the town\'s settings: a run falls back to its default, a day with no limit is no money', () => {
  assert.deepEqual(budgetCapsOf({}), { perRunUsd: 1, perDayUsd: null });
  assert.deepEqual(budgetCapsOf({ budget_per_day: 7, limits: { max_usd_per_run: 2.5 } }), { perRunUsd: 2.5, perDayUsd: 7 });
  assert.deepEqual(budgetCapsOf({ budget_per_day: 20, limits: { max_usd_per_run: 20 } }), { perRunUsd: 20, perDayUsd: 20 }, 'twenty is twenty: no number of the engine lowers it');
  for (const bad of [0, -1, Number.NaN, '3', null, undefined]) {
    assert.equal(budgetCapsOf({ budget_per_day: bad }).perDayUsd, null, `a day of ${String(bad)} is no limit`);
    assert.equal(budgetCapsOf({ limits: { max_usd_per_run: bad } }).perRunUsd, 1, `a run of ${String(bad)} is the default`);
  }
  assert.equal(budgetCapsOf(null).perRunUsd, 1);
});

test('what an owner may set is checked: both ends of each range, steps, and what is not a number', () => {
  for (const ok of [0.5, 1, 1.5, 2.5, 20]) assert.equal(capProblem('perRunUsd', ok), null, `${ok} a run`);
  for (const bad of [0, 0.25, 0.49, 0.75, 1.3, 20.5, 21, -1, Number.NaN, Infinity, '1', null, undefined]) {
    assert.match(capProblem('perRunUsd', bad), /from 0\.5 to 20, in steps of 0\.5/, `${String(bad)} a run`);
  }
  for (const ok of [1, 2, 3, 20]) assert.equal(capProblem('perDayUsd', ok), null, `${ok} a day`);
  for (const bad of [0, 0.5, 1.5, 21, -3, Number.NaN, '3', null]) {
    assert.match(capProblem('perDayUsd', bad), /from 1 to 20, in steps of 1/, `${String(bad)} a day`);
  }
  assert.match(capProblem('nothing', 1), /no cap called/);
});

// ---------- the one place the owner writes the run cap ----------

test('the operation "budget run" writes the cap on a run into the town\'s settings, and the engine reads it from there', (t) => {
  const place = townWithFiles(t);
  assert.equal(maxUsdPerRunOf(loadTown(place.dir).settings), 1, 'a town that names none has the default');
  const done = must(operateOn(place, 'budget', { scope: 'run', id: null, amount: 2.5 }));
  assert.match(done.said, /2\.5 US dollar/);
  const settings = loadTown(place.dir).settings;
  assert.equal(settings.limits.max_usd_per_run, 2.5);
  assert.equal(maxUsdPerRunOf(settings), 2.5);
  assert.equal(budgetCapsOf(settings).perRunUsd, 2.5);
  assert.equal(ownRunUsd(maxUsdPerRunOf(settings)), 2.5, 'the person\'s own computer is told what the owner set');
  // Nothing else of the settings moved.
  assert.equal(settings.limits.persona_max_bytes > 0, true);
});

test('the operation "budget run" refuses what is outside the range, and the same cap again changes nothing', (t) => {
  const place = townWithFiles(t);
  for (const amount of [0.25, 21, 1.3, null, -1, Number.NaN]) {
    const refused = operateOn(place, 'budget', { scope: 'run', id: null, amount });
    assert.equal(refused.ok, false, String(amount));
    assert.equal(maxUsdPerRunOf(loadTown(place.dir).settings), 1, 'nothing was written');
  }
  must(operateOn(place, 'budget', { scope: 'run', id: null, amount: 4 }));
  const same = operateOn(place, 'budget', { scope: 'run', id: null, amount: 4 });
  assert.equal(same.ok, false);
  assert.equal(same.refused[0].rule, 'nothing-to-change');
});

test('the command line sets the cap on a run: hallward budget <town> run <amount>', (t) => {
  const place = townWithFiles(t);
  const tail = ['--out', place.out, '--data', place.data];
  const done = run(['budget', place.dir, 'run', '3', ...tail]);
  assert.equal(done.code, 0, done.out);
  assert.equal(loadTown(place.dir).settings.limits.max_usd_per_run, 3);
  const bad = run(['budget', place.dir, 'run', '99', ...tail]);
  assert.notEqual(bad.code, 0);
  const none = run(['budget', place.dir, 'run', 'none', ...tail]);
  assert.notEqual(none.code, 0, 'a cap on a run is never "none"');
  assert.equal(loadTown(place.dir).settings.limits.max_usd_per_run, 3);
});

// ---------- a cap the owner raised is honoured: nothing lowers it ----------

test('the guard: a day of twenty is twenty and a run cap of five is five on the person\'s own computer', () => {
  const town = sampleTown();
  const record = recordOf(town, 'prudence');
  town.settings.switch = 'open';
  town.settings.budget_per_day = 20;
  town.settings.limits = { ...town.settings.limits, max_usd_per_run: 5 };
  town.districts.find((d) => d.id === 'planning').budget_per_day = 20;
  record.budget_per_day = 20;
  const base = { town, job: { kind: 'triage_email', agent: 'prudence' }, pinned: { record, version: 1 }, at: new Date(NOW), ownComputer: true };
  // Ten dollars are spent: the old hidden day of three would have stopped here.
  const rich = judge({ ...base, spent: { agent: 0, district: 0, town: 10 } });
  assert.equal(rich.start, true);
  assert.equal(rich.usd, 5, 'told the owner\'s five a run');
  assert.equal(rich.full, 5);
  // Eighteen spent: told what is left of the day.
  assert.equal(judge({ ...base, spent: { agent: 0, district: 0, town: 18 } }).usd, 2);
  // And the day does stop, at the owner's twenty.
  const stopped = judge({ ...base, spent: { agent: 0, district: 0, town: 20 } });
  assert.equal(stopped.start, false);
  assert.equal(stopped.hold, 'budget');
  assert.equal(stopped.scope, 'the town');
});

test('the guard: the defaults still hold when nothing was set: one dollar a run, three a day', () => {
  const town = sampleTown();
  const record = recordOf(town, 'prudence');
  town.settings.switch = 'open';
  town.settings.budget_per_day = BUDGET_DEFAULTS.perDayUsd;
  town.districts.find((d) => d.id === 'planning').budget_per_day = 3;
  record.budget_per_day = 3;
  const base = { town, job: { kind: 'triage_email', agent: 'prudence' }, pinned: { record, version: 1 }, at: new Date(NOW), ownComputer: true };
  assert.equal(judge({ ...base, spent: { agent: 0, district: 0, town: 0 } }).usd, 1);
  assert.equal(judge({ ...base, spent: { agent: 0, district: 0, town: 2.5 } }).usd, 0.5);
  assert.equal(judge({ ...base, spent: { agent: 0, district: 0, town: 3 } }).start, false);
});

// ---------- the word at four fifths, and the stop at the whole day ----------

test('the warning begins at 80% of the day and not before, and the whole day is the guard\'s stop, not a warning', () => {
  const town = sampleTown();
  const record = { ...recordOf(town, 'prudence'), budget_per_day: null };
  const day = { ...town, settings: { ...town.settings, budget_per_day: 3 }, districts: town.districts.map((d) => ({ ...d, budget_per_day: null })) };
  const near = (spent) => nearlyUsed(day, record, { agent: 0, district: 0, town: spent }, WARN_AT).map((purse) => purse.whose);
  assert.equal(WARN_AT, 0.8);
  assert.deepEqual(near(2.39), []);
  assert.deepEqual(near(2.4), ['the town'], '80% of three dollars');
  assert.deepEqual(near(2.99), ['the town']);
  assert.deepEqual(near(3), [], 'all of it is used: that is the stop');
  // A raised day moves the line with it.
  day.settings.budget_per_day = 20;
  assert.deepEqual(near(10), []);
  assert.deepEqual(near(16), ['the town']);
});

test('where today stands: ok, near from four fifths, stopped at the whole, and no-limit when none is set', () => {
  assert.equal(dayStanding(0, 3), 'ok');
  assert.equal(dayStanding(2.39, 3), 'ok');
  assert.equal(dayStanding(2.4, 3), 'near', 'a hair of float is not held against the owner');
  assert.equal(dayStanding(2.99, 3), 'near');
  assert.equal(dayStanding(3, 3), 'stopped');
  assert.equal(dayStanding(4, 3), 'stopped', 'a run may pass its ceiling by what its last step cost');
  assert.equal(dayStanding(16, 20), 'near');
  assert.equal(dayStanding(15.9, 20), 'ok');
  for (const cap of [null, undefined, 0, -1, Number.NaN]) assert.equal(dayStanding(1, cap), 'no-limit');
  assert.equal(dayStanding(undefined, 3), 'ok');
});

test('the words are said in English and in Hebrew, the Hebrew on its own line, right to left, with no amount that changes between looks', () => {
  for (const kind of ['near', 'stop']) {
    const words = budgetWords(kind, { whose: 'the town', cap: 3 });
    assert.match(words.en, /[a-z]/);
    assert.match(words.he, /[א-ת]/);
    assert.ok(words.he.startsWith('\u2067') && words.he.endsWith('\u2069'), 'wrapped as a right-to-left isolate');
    assert.equal(words.he.includes('\n'), false, 'one line');
    assert.equal(words.he.includes('המחוז') || words.he.includes('העיירה'), true, 'who it is about, in Hebrew');
  }
  assert.match(budgetWords('near', { whose: 'the town', cap: 3 }).he, /\(3 דולר\)/);
  assert.match(budgetWords('near', { whose: 'the district planning', cap: 2 }).he, /המחוז planning/);
  assert.match(budgetWords('stop', { whose: 'prudence' }).he, /^\u2067prudence:/);
  // The same words twice: one notice a day, not one a look.
  assert.deepEqual(budgetWords('near', { whose: 'the town', cap: 3 }), budgetWords('near', { whose: 'the town', cap: 3 }));
});

test('through the worker: at 80% the owner hears it once, in both languages; at 100% jobs wait and the owner hears that, once, in both', async (t) => {
  const place = openTown(t, { day: 3, prudence: 3 });
  for (const key of ['a', 'b', 'c', 'd', 'e']) mail(place, key);
  // 1.2 + 1.2 = 2.4 is 80% of three dollars: the third look speaks.
  must(await next(place, worked(1.2)));
  assert.equal(timeline(place, 'budget_warning').length, 0, 'nothing is said before four fifths');
  must(await next(place, worked(1.2)));
  assert.equal(timeline(place, 'budget_warning').length, 0, 'the look before the second job saw 1.2 of 3');
  must(await next(place, worked(0.6)));
  const warned = timeline(place, 'budget_warning');
  assert.ok(warned.length >= 1, 'four fifths is spoken of');
  for (const line of warned) {
    const [en, he] = line.text.split('\n');
    assert.match(en, /has used more than four fifths of today's budget of 3/);
    assert.match(he, /[א-ת]/);
    assert.ok(he.startsWith('\u2067'));
  }
  // 2.4 + 0.6 = 3: the whole day is spent. The next job does not start, and the owner is told, never silently.
  const spoken = timeline(place, 'budget_warning').length;
  const held = must(await next(place, worked(0.6)));
  assert.equal(held.started, null);
  assert.equal(held.held[0].hold, 'budget');
  assert.equal(timeline(place, 'budget_warning').length, spoken, 'a purse that is used up is not warned about again: the stop speaks');
  const notices = timeline(place, 'budget_notice');
  assert.equal(notices.length, 1);
  const [stopEn, stopHe] = notices[0].text.split('\n');
  assert.match(stopEn, /used up today's budget \(3 of 3\)/);
  assert.match(stopEn, /Jobs wait until there is money/);
  assert.match(stopHe, /[א-ת]/);
  assert.ok(stopHe.startsWith('\u2067') && stopHe.endsWith('\u2069'));
  // The same stop looked at again is the same notice, not another.
  must(await next(place, worked(0.6)));
  assert.equal(timeline(place, 'budget_notice').length, 1);
});

test('through the worker: a day the owner raised to twenty does not stop at three', async (t) => {
  const place = openTown(t, { day: 20, prudence: 20 });
  for (const key of ['a', 'b', 'c', 'd']) mail(place, key);
  for (let n = 0; n < 4; n += 1) assert.notEqual(must(await next(place, worked(1))).started, null, `job ${n + 1}`);
  assert.equal(timeline(place, 'budget_notice').length, 0);
});

test('nothing in the engine\'s source fixes a day of three or a run of one outside the one list of defaults', () => {
  const src = path.join(__dirname, '..', 'src');
  const found = [];
  for (const file of fs.readdirSync(src).filter((name) => name.endsWith('.js'))) {
    const text = fs.readFileSync(path.join(src, file), 'utf8');
    if (/OWN_COMPUTER_CEILINGS|perDayUsd:\s*3|ownDayUsd/.test(text)) found.push(file);
  }
  assert.deepEqual(found, ['limits.js'], 'perDayUsd: 3 is named once, in limits.js, as what a town starts with');
});
