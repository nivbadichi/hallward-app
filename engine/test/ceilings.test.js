'use strict';
// The ceilings on one run (what it may cost, how many steps it may take), and the word that
// comes before a purse is empty (docs/adr/0031). The costly faults come first: a run with no
// ceiling, a run stopped at its ceiling that is tried again and spends the same once more, and
// spending that is not put on record. Claude is never started here: the real body is tested
// against the stand-in program test/fake-claude.js, and the worker against plain functions.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createClaudeBody } = require('../src/body-claude');
const { startNext } = require('../src/worker');
const { supervise } = require('../src/supervisor');
const { takeEvent } = require('../src/events');
const { openData } = require('../src/data-folder');
const { loadTown } = require('../src/town');
const { checkTown } = require('../src/checker');
const { nearlyUsed, pursesOf } = require('../src/guard');
const {
  maxTurnsOf, maxUsdPerRunOf, DEFAULT_MAX_TURNS, DEFAULT_MAX_USD_PER_RUN, WARN_AT,
} = require('../src/limits');
const { NOW, sampleTown, recordOf, tempFolder, townWithFiles, operateOn } = require('./helpers');

const FAKE = path.join(__dirname, 'fake-claude.js');
const NOW_MS = new Date(NOW).getTime();
const later = (minutes) => new Date(NOW_MS + minutes * 60 * 1000).toISOString();
const must = (result) => {
  assert.equal(result.ok, true, JSON.stringify(result.refused || result));
  return result;
};

// The real body with the stand-in program behind it.
function realBody(t, mode) {
  const home = tempFolder(t, 'hallward-ceiling-');
  const logFile = path.join(home, 'calls.jsonl');
  const env = { ...process.env, FAKE_CLAUDE_LOG: logFile, FAKE_CLAUDE_MODE: mode, MCP_CONNECTION_NONBLOCKING: '' };
  const body = createClaudeBody({ bin: FAKE, workDir: path.join(home, 'work'), retryDelayMs: 10, env });
  const calls = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []);
  return { body, calls };
}

// A call as the worker makes it, for Prudence.
function call(overrides = {}) {
  const town = sampleTown();
  const record = recordOf(town, 'prudence');
  return {
    agent: { id: 'prudence', version: 1, record, persona: town.readText(record.persona), instructions: town.readText(record.instructions) },
    job: { id: 7, kind: 'triage_email', payload: { id: 'message-1' }, attempt: 1 },
    tools: ['read', 'search'],
    level: 'alone',
    ...overrides,
  };
}

// A town where work can start: open, with money for the town, for planning and for Prudence.
function openTown(t, { prudence = 2 } = {}) {
  const place = townWithFiles(t);
  must(operateOn(place, 'budget', { scope: 'town', id: null, amount: 10 }));
  must(operateOn(place, 'budget', { scope: 'district', id: 'planning', amount: 4 }));
  must(operateOn(place, 'budget', { scope: 'agent', id: 'prudence', amount: prudence }));
  must(operateOn(place, 'open', {}));
  return place;
}
const mail = (place, key) => must(takeEvent({ townDir: place.dir, dataDir: place.data, event: { source: 'mail', type: 'new', key, payload: { id: key } }, now: NOW })).jobs[0];
const next = (place, body, extra = {}) => startNext({ townDir: place.dir, dataDir: place.data, body, now: NOW, ...extra });

function dataOf(place) {
  const db = openData(place.data);
  try {
    return {
      jobs: db.prepare('SELECT * FROM jobs ORDER BY id').all(),
      runs: db.prepare('SELECT * FROM runs ORDER BY id').all(),
      timeline: db.prepare('SELECT * FROM timeline ORDER BY id').all(),
      budget: db.prepare('SELECT * FROM budget ORDER BY day, agent').all(),
    };
  } finally {
    db.close();
  }
}
const lines = (place, kind) => dataOf(place).timeline.filter((line) => line.kind === kind);

// Writes one limit into the town's own settings file.
function setTownLimit(place, name, value) {
  const file = path.join(place.dir, 'town.json');
  const settings = JSON.parse(fs.readFileSync(file, 'utf8'));
  settings.limits[name] = value;
  fs.writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
}

// ---------- the ceiling reaches the program ----------

test('the real body tells the program the most the run may cost, and writes the most steps into the agent file', async (t) => {
  const s = realBody(t, 'ok');
  const report = await s.body(call({ ceilings: { usd: 0.5, turns: 12 } }));
  assert.equal(report.outcome, 'result');
  const [made] = s.calls();
  const at = made.args.indexOf('--max-budget-usd');
  assert.notEqual(at, -1, 'the ceiling on money is passed to the program');
  assert.equal(made.args[at + 1], '0.5');
  assert.ok(at < made.args.indexOf('--allowedTools'), 'it stands before the list of tools, which takes every word after it');
  assert.deepEqual(made.tools, ['Read', 'Grep', 'Glob'], 'the ceiling is not read as a tool: the list is the reading tools and nothing else');
  assert.match(made.agentFile, /^maxTurns: 12$/m);
});

test('a resumed second try is held to the same ceiling on money', async (t) => {
  const s = realBody(t, 'cold');
  await s.body(call({ ceilings: { usd: 0.5, turns: 12 } }));
  const calls = s.calls();
  assert.equal(calls.length, 2);
  for (const made of calls) assert.equal(made.args[made.args.indexOf('--max-budget-usd') + 1], '0.5');
});

test('without a ceiling from the worker the body passes none, and the record\'s own steps hold', async (t) => {
  const s = realBody(t, 'ok');
  await s.body(call());
  assert.equal(s.calls()[0].args.includes('--max-budget-usd'), false);
  assert.doesNotMatch(s.calls()[0].agentFile, /^maxTurns:/m, 'the sample record names no number of steps');
  // A ceiling that is no amount is not passed on as one.
  for (const bad of [0, -1, Number.NaN, '1', null]) {
    const again = realBody(t, 'ok');
    await again.body(call({ ceilings: { usd: bad, turns: bad } }));
    assert.equal(again.calls()[0].args.includes('--max-budget-usd'), false, `${String(bad)} is no ceiling`);
  }
});

// ---------- a run stopped at its ceiling ----------

test('a run that Claude stops at the ceiling on money is a failed run, says so, keeps its cost, and is final', async (t) => {
  const s = realBody(t, 'overbudget');
  const report = await s.body(call({ ceilings: { usd: 0.5, turns: 12 } }));
  assert.equal(report.outcome, 'failed');
  assert.equal(report.final, true);
  assert.match(report.error, /reached its ceiling of 0\.5 US dollar\(s\) and was stopped; it is not tried again by itself/);
  assert.equal(report.cost, 0.5, 'what was spent up to the ceiling is reported, so it is put on record');
  assert.equal(s.calls().length, 1);
});

test('a run that Claude stops at the ceiling on steps is a failed run, says so, and is final', async (t) => {
  const s = realBody(t, 'overturns');
  const report = await s.body(call({ ceilings: { usd: 0.5, turns: 12 } }));
  assert.equal(report.outcome, 'failed');
  assert.equal(report.final, true);
  assert.match(report.error, /reached its ceiling of 12 step\(s\) and was stopped/);
});

test('an ordinary error of Claude is not final: it is tried again as before', async (t) => {
  const s = realBody(t, 'error');
  const report = await s.body(call({ ceilings: { usd: 0.5, turns: 12 } }));
  assert.equal(report.outcome, 'failed');
  assert.notEqual(report.final, true);
  assert.equal(report.error, 'Claude reported an error');
});

// ---------- the worker ----------

test('the worker gives every run both ceilings: the engine\'s own numbers when the town and the record name none', async (t) => {
  const place = openTown(t);
  mail(place, 'message-1');
  const seen = [];
  const body = async (given) => { seen.push(given.ceilings); return { outcome: 'nothing', checked: ['looked'], cost: 0.01 }; };
  must(await next(place, body));
  assert.deepEqual(seen, [{ usd: DEFAULT_MAX_USD_PER_RUN, turns: DEFAULT_MAX_TURNS }]);
  assert.equal(DEFAULT_MAX_USD_PER_RUN, 1);
  assert.equal(DEFAULT_MAX_TURNS, 40);
});

test('the town\'s own ceiling on one run is the one the worker passes, down to the program', async (t) => {
  const place = openTown(t);
  setTownLimit(place, 'max_usd_per_run', 0.25);
  assert.equal(checkTown(loadTown(place.dir)).ok, true);
  mail(place, 'message-1');
  const s = realBody(t, 'ok');
  must(await next(place, s.body));
  const [made] = s.calls();
  assert.equal(made.args[made.args.indexOf('--max-budget-usd') + 1], '0.25');
  assert.match(made.agentFile, new RegExp(`^maxTurns: ${DEFAULT_MAX_TURNS}$`, 'm'));
});

test('a ceiling that is not an amount above nothing is refused when the town is read', (t) => {
  for (const bad of [0, -1, 'one', null, true]) {
    const place = townWithFiles(t);
    setTownLimit(place, 'max_usd_per_run', bad);
    const town = loadTown(place.dir);
    assert.equal(checkTown(town).ok, false, `${JSON.stringify(bad)} is refused`);
  }
});

test('a run stopped at its ceiling is given up at once, its money is on record, and the owner hears of it once', async (t) => {
  const place = openTown(t);
  setTownLimit(place, 'max_usd_per_run', 0.5);
  mail(place, 'message-1');
  const s = realBody(t, 'overbudget');

  const first = must(await next(place, s.body));
  assert.equal(first.started.outcome, 'failed');
  assert.equal(first.started.jobNow, 'dead', 'not put back for a second try, though two tries were left');
  assert.equal(first.started.cost, 0.5);

  // However often the town looks again, the program is not started a second time.
  for (const minutes of [5, 30, 120]) assert.equal(must(await next(place, s.body, { now: later(minutes) })).started, null);
  assert.equal(s.calls().length, 1, 'the same money is not spent again');

  const data = dataOf(place);
  assert.deepEqual(data.jobs.map((job) => [job.status, job.attempts]), [['dead', 1]]);
  assert.deepEqual(data.budget.map((row) => [row.agent, row.usd]), [['prudence', 0.5]]);
  assert.match(data.runs[0].error, /reached its ceiling of 0\.5 US dollar\(s\)/);

  must(supervise({ townDir: place.dir, dataDir: place.data, now: later(10) }));
  must(supervise({ townDir: place.dir, dataDir: place.data, now: later(20) }));
  const gaveUp = lines(place, 'gave_up');
  assert.equal(gaveUp.length, 1, 'reported once');
  assert.match(gaveUp[0].text, /was tried 1 time\(s\) and is given up: the run reached its ceiling of 0\.5 US dollar\(s\)/);
});

test('only a body that says so ends a job at once: an ordinary failure waits and is tried again', async (t) => {
  const place = openTown(t);
  mail(place, 'message-1');
  mail(place, 'message-2');
  const plain = async () => ({ outcome: 'failed', error: 'the connection dropped', cost: 0.02 });
  const final = async () => ({ outcome: 'failed', error: 'stopped at its ceiling', cost: 0.02, final: true });
  assert.equal(must(await next(place, plain)).started.jobNow, 'queued');
  assert.equal(must(await next(place, final)).started.jobNow, 'dead');
  // A "final" on a run that did not fail means nothing.
  mail(place, 'message-3');
  const fine = async () => ({ outcome: 'nothing', checked: ['looked'], cost: 0.01, final: true });
  assert.equal(must(await next(place, fine)).started.jobNow, 'done');
});

// ---------- the word before a purse is empty ----------

test('a purse four fifths used is spoken of once on its day, before the jobs wait', async (t) => {
  const place = openTown(t, { prudence: 0.1 });
  mail(place, 'message-1');
  mail(place, 'message-2');
  mail(place, 'message-3');
  const body = async () => ({ outcome: 'nothing', checked: ['looked'], cost: 0.085 });

  must(await next(place, body));
  assert.equal(lines(place, 'budget_warning').length, 0, 'nothing was used when the first job was looked at');

  const second = must(await next(place, body));
  assert.equal(second.started.job, 2, 'the job still runs: the purse is not empty');
  const warnings = lines(place, 'budget_warning');
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].text.split('\n')[0], '2026-11-26: prudence has used more than four fifths of today\'s budget of 0.1. When it is used up, jobs wait until a new day or a budget you raise.');
  assert.match(warnings[0].text.split('\n')[1], /^\u2067prudence: נוצלו יותר מארבע חמישיות מהתקציב של היום \(0\.1 דולר\)\./, 'and the same in Hebrew, on its own line, right to left');

  // Now the purse is empty: the third job waits, with the notice that was always there, and
  // no second warning however often the town looks.
  for (let n = 0; n < 3; n += 1) assert.deepEqual(must(await next(place, body)).held.map((h) => h.hold), ['budget']);
  assert.equal(lines(place, 'budget_warning').length, 1);
  assert.equal(lines(place, 'budget_notice').length, 1);
});

test('the warning is for the purse that is nearly used, and a new day warns afresh', async (t) => {
  const place = openTown(t, { prudence: 1 });
  for (const key of ['a', 'b', 'c', 'd']) mail(place, key);
  const body = async () => ({ outcome: 'nothing', checked: ['looked'], cost: 0.45 });
  must(await next(place, body));
  must(await next(place, body));
  assert.equal(lines(place, 'budget_warning').length, 0, '0.45 of 1 is under four fifths');
  // 0.9 of 1 is used: the third look warns for Prudence, not for the district (4) or the town (10).
  must(await next(place, body));
  assert.deepEqual(lines(place, 'budget_warning').map((line) => line.text.split(' has used')[0]), ['2026-11-26: prudence']);
});

test('which purses are nearly used: from four fifths up to, not including, the whole', () => {
  const town = sampleTown();
  const record = { ...recordOf(town, 'prudence'), budget_per_day: 1 };
  const withTown = { ...town, settings: { ...town.settings, budget_per_day: 10 }, districts: town.districts.map((d) => ({ ...d, budget_per_day: d.id === record.district ? 4 : d.budget_per_day })) };
  const near = (spent) => nearlyUsed(withTown, record, spent, WARN_AT).map((purse) => purse.whose);
  assert.equal(WARN_AT, 0.8);
  assert.deepEqual(near({ agent: 0.79, district: 0.79, town: 0.79 }), []);
  assert.deepEqual(near({ agent: 0.8, district: 0.8, town: 0.8 }), ['prudence']);
  assert.deepEqual(near({ agent: 1, district: 3.2, town: 3.2 }), [`the district ${record.district}`], 'a purse that is used up is the guard\'s no, not a warning');
  assert.deepEqual(near({ agent: 0.9, district: 3.9, town: 9.9 }), ['prudence', `the district ${record.district}`, 'the town']);
  // A purse with no budget, or a budget of nothing, has no four fifths.
  const none = { ...withTown, settings: { ...withTown.settings, budget_per_day: null } };
  assert.deepEqual(nearlyUsed(none, { ...record, budget_per_day: 0 }, { agent: 5, district: 0, town: 5 }, WARN_AT), []);
  assert.equal(pursesOf(withTown, record, {}).length, 3);
});

// ---------- the numbers ----------

test('the steps of a run: the smaller of the record and the pinned version, and the engine\'s own when neither names one', () => {
  const limits = (max_turns) => ({ limits: { max_turns, max_tries: null, max_minutes: null } });
  assert.equal(maxTurnsOf(limits(null)), DEFAULT_MAX_TURNS);
  assert.equal(maxTurnsOf(limits(12)), 12);
  assert.equal(maxTurnsOf(limits(12), limits(30)), 12);
  assert.equal(maxTurnsOf(limits(30), limits(12)), 12, 'a pin never widens what an agent may do');
  assert.equal(maxTurnsOf(limits(null), limits(8)), 8);
  assert.equal(maxTurnsOf(null), DEFAULT_MAX_TURNS);
  assert.equal(maxTurnsOf(limits(0)), DEFAULT_MAX_TURNS, 'a number that is no count is not a limit');
});

test('the money of a run: the town\'s own number, and the engine\'s when the town names none or names nonsense', () => {
  assert.equal(maxUsdPerRunOf({ limits: { max_usd_per_run: 0.25 } }), 0.25);
  assert.equal(maxUsdPerRunOf({ limits: {} }), DEFAULT_MAX_USD_PER_RUN);
  for (const bad of [0, -3, 'one', null, Number.POSITIVE_INFINITY, Number.NaN]) {
    assert.equal(maxUsdPerRunOf({ limits: { max_usd_per_run: bad } }), DEFAULT_MAX_USD_PER_RUN);
  }
  assert.equal(maxUsdPerRunOf(null), DEFAULT_MAX_USD_PER_RUN);
});
