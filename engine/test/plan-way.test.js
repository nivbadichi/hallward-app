'use strict';
// A real job on the person's own Claude plan (docs/adr/0045), and the money rule that holds for
// both ways of the person's own computer, the plan and the key. Nothing real happens here: the
// program that stands in for Claude (test/fake-claude.js) runs inside the sealed container, and
// the key the surroundings hold is the made-up `fake-key-for-tests-0001`. What it holds to:
//   - the plan way is asked for by name ({ plan: true }), never with a gatekeeper, never as another user
//   - no name a key or a sign-in goes by reaches a run of the plan way, whatever the surroundings hold
//   - no --bare, no key helper, and the look before every act exactly as in the key way
//   - a run is told the smallest of one dollar and what is left today in each of its purses and in
//     the day of the person's own computer, which is the lower of three dollars and the town's own limit
//   - a job with less than one cent left does not start
//   - what a run may spend is held from its start until its cost is known, so runs that overlap
//     never spend the same remainder twice

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createClaudeBody, KEY_NAMES, TAKEN_OFF_NAMES } = require('../src/body-claude');
const { startNext } = require('../src/worker');
const { takeEvent } = require('../src/events');
const { openData } = require('../src/data-folder');
const { createQueue } = require('../src/jobs');
const { loadTown } = require('../src/town');
const { townDay, judge } = require('../src/guard');
const { centsDown } = require('../src/own-computer');
const { budgetCapsOf } = require('../src/limits');
const { NOW, sampleTown, recordOf, tempFolder, townWithFiles, operateOn } = require('./helpers');

const FAKE = path.join(__dirname, 'fake-claude.js');
const THE_KEY = 'fake-key-for-tests-0001';
const SECRET = 'launch-secret-0123456789abcdefghijklmnopqrstuvwxyz';
const GATE = 'http://127.0.0.1:45555';
const must = (result) => { assert.equal(result.ok, true, JSON.stringify(result.refused || result)); return result; };

// A body of the person's own computer with the stand-in program behind it: the plan way, or the key way.
function body(t, way, { mode = 'ok', engineEnv = {}, price, options = {} } = {}) {
  const home = tempFolder(t, 'hallward-plan-');
  const logFile = path.join(home, 'calls.jsonl');
  const env = {
    ...process.env, FAKE_CLAUDE_LOG: logFile, FAKE_CLAUDE_MODE: mode, MCP_CONNECTION_NONBLOCKING: '', ...engineEnv,
    ...(price !== undefined ? { FAKE_CLAUDE_PRICE: String(price) } : {}),
  };
  const how = way === 'plan' ? { ownComputer: { plan: true } } : { gate: GATE, ownComputer: { secret: SECRET } };
  const made = createClaudeBody({ bin: FAKE, workDir: path.join(home, 'work'), retryDelayMs: 10, env, ...how, ...options });
  const calls = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []);
  return { body: made, calls, home };
}
const toldUsd = (made) => made.args[made.args.indexOf('--max-budget-usd') + 1];

function call(overrides = {}) {
  const town = sampleTown();
  const record = recordOf(town, 'prudence');
  return {
    agent: { id: 'prudence', version: 1, record, persona: town.readText(record.persona), instructions: town.readText(record.instructions) },
    job: { id: 7, kind: 'triage_email', payload: { id: 'message-1' }, attempt: 1 },
    tools: ['read', 'search', 'run_commands'],
    level: 'alone',
    ...overrides,
  };
}

// A town where work can start: ten dollars for the town, four for each district, two for Prudence and
// Pippa. A town with less gives each of its two districts no more than half of it.
// The town's own day is what the owner set: three dollars unless a test says otherwise. Its shares add up to it.
function openTown(t, { town = 3 } = {}) {
  const place = townWithFiles(t);
  const half = (usd) => Math.min(usd, town / 2);
  const [planning, prudence, people, pippa] = town >= 3 ? [2, 2, 1, 1] : [half(4), half(2), half(4), half(2)];
  for (const [scope, id, amount] of [['town', null, town], ['district', 'planning', planning], ['agent', 'prudence', prudence], ['district', 'people', people], ['agent', 'pippa', pippa]]) must(operateOn(place, 'budget', { scope, id, amount }));
  must(operateOn(place, 'open', {}));
  return place;
}
const mail = (place, key) => must(takeEvent({ townDir: place.dir, dataDir: place.data, event: { source: 'mail', type: 'new', key, payload: { id: key } }, now: NOW })).jobs[0];
const next = (place, made) => startNext({ townDir: place.dir, dataDir: place.data, body: made, now: NOW });
function read(place, ask) {
  const db = openData(place.data);
  try { return ask(db); } finally { db.close(); }
}
const spend = (place, agent, usd) => read(place, (db) => {
  const day = townDay(loadTown(place.dir).settings, new Date(NOW));
  db.prepare('INSERT INTO budget (day, agent, usd) VALUES (?, ?, ?) ON CONFLICT (day, agent) DO UPDATE SET usd = usd + excluded.usd').run(day, agent, usd);
});
const chargedToday = (place) => read(place, (db) => db.prepare('SELECT COALESCE(SUM(usd), 0) AS usd FROM budget').get().usd);
const cents = (usd) => Math.round(usd * 100) / 100;

// ---------- decision 2: the plan way in the engine ----------

test('the plan way is { plan: true } and nothing else: never with a gatekeeper, a secret, another user or a wall', () => {
  const make = (extra) => () => createClaudeBody({ bin: FAKE, workDir: os.tmpdir(), ...extra });
  assert.equal(make({ ownComputer: { plan: true } })().ownComputer, true);
  assert.throws(make({ ownComputer: { plan: true }, gate: GATE }), /plan.*no gatekeeper|gatekeeper.*plan/i, 'a gatekeeper with the plan way is an error');
  assert.throws(make({ ownComputer: { plan: true, secret: SECRET }, gate: GATE }), /\{ plan: true \}|\{ secret \}/);
  for (const wrong of [{ plan: false }, { plan: 'yes' }, { plan: 1 }, { plan: true, extra: 1 }]) assert.throws(make({ ownComputer: wrong }), /\{ plan: true \}/, JSON.stringify(wrong));
  assert.throws(make({ ownComputer: { plan: true }, runAs: { uid: 4242, gid: 4242 } }), /person's own user/);
  // The key way is as it was.
  assert.equal(make({ ownComputer: { secret: SECRET }, gate: GATE })().ownComputer, true);
  assert.throws(make({ ownComputer: { secret: SECRET } }), /needs a gatekeeper/);
});

test('the plan way on Windows starts Claude from an .exe only, as the key way does', (t) => {
  const home = tempFolder(t, 'hallward-plan-');
  const make = (bin) => createClaudeBody({ bin, workDir: path.join(home, 'work'), ownComputer: { plan: true }, platform: 'win32' });
  assert.throws(() => make('C:\\Tools\\claude.cmd'), /\.exe/);
  assert.equal(typeof make('C:\\Tools\\claude.exe'), 'function');
});

test('a run of the plan way is handed no key or sign-in under any name, even when the surroundings hold every one of them', async (t) => {
  const engineEnv = Object.fromEntries(KEY_NAMES.map((name) => [name, name === 'ANTHROPIC_BASE_URL' ? 'http://127.0.0.1:9' : THE_KEY]));
  assert.deepEqual([...KEY_NAMES].sort(), ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_CUSTOM_HEADERS', 'CLAUDE_CODE_OAUTH_TOKEN']);
  const s = body(t, 'plan', { engineEnv });
  const report = await s.body(call());
  assert.equal(report.outcome, 'result', JSON.stringify(report));
  const [made] = s.calls();
  assert.deepEqual(made.keyNames, [], 'a name a key or a sign-in goes by reached the run');
  assert.equal(made.foundTheKey, false);
  assert.equal(made.baseUrl, undefined, 'the run is told no address: it goes to Claude as the person signed in');
  assert.equal(made.key, undefined);
});

test('names are taken off without regard to case, and the switches to another provider go with them, in both ways', async (t) => {
  assert.deepEqual([...TAKEN_OFF_NAMES].sort(), [...KEY_NAMES, 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_FOUNDRY', 'CLAUDE_CODE_USE_VERTEX'].sort());
  // Windows reads a name without regard to case: Anthropic_Api_Key is ANTHROPIC_API_KEY to Claude there.
  const engineEnv = {
    Anthropic_Api_Key: THE_KEY, anthropic_auth_token: THE_KEY, Claude_Code_OAuth_Token: THE_KEY, anthropic_base_url: 'http://127.0.0.1:9',
    Anthropic_Custom_Headers: `x-api-key: ${THE_KEY}`, CLAUDE_CODE_USE_BEDROCK: '1', claude_code_use_vertex: '1', Claude_Code_Use_Foundry: '1', hallward_data: '/somewhere',
  };
  for (const [way, left] of [['plan', []], ['key', ['ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL']]]) {
    const s = body(t, way, { engineEnv });
    const report = await s.body(call());
    assert.equal(report.outcome, 'result', JSON.stringify(report));
    const [made] = s.calls();
    assert.deepEqual(made.anyCase.sort(), left, `${way} way: a name reached the run in another case`);
    assert.equal(made.foundTheKey, false, `${way} way`);
  }
});

test('a run of the plan way: no --bare, no key helper, none of the person\'s settings, and the look before every act as in the key way', async (t) => {
  const plan = body(t, 'plan');
  const key = body(t, 'key');
  await plan.body(call());
  await key.body(call());
  const [p] = plan.calls();
  const [k] = key.calls();
  assert.ok(!p.args.includes('--bare'), 'the plan login is not used with --bare');
  assert.ok(!JSON.stringify(p.args).includes('apiKeyHelper'), 'no key helper is named');
  assert.ok(p.args.includes('--setting-sources='), 'no settings of the person are loaded, so no key helper of his either');
  for (const flag of ['--strict-mcp-config', '--disable-slash-commands', '--settings']) assert.ok(p.args.includes(flag), flag);
  const settingsOf = (made) => JSON.parse(made.args[made.args.indexOf('--settings') + 1]);
  // The same look and the same deny list as the key way (only the file it writes to differs).
  assert.deepEqual(settingsOf(p).permissions, settingsOf(k).permissions);
  assert.equal(settingsOf(p).hooks.PreToolUse[0].matcher, '*');
  assert.deepEqual(Object.keys(settingsOf(p)).sort(), ['hooks', 'permissions']);
  assert.equal(toldUsd(p), '1', 'one dollar at most, as in the key way');
  assert.equal(p.uid, k.uid, 'the person\'s own user in both ways');
  assert.equal(p.lessTraffic, '1', 'nothing Claude does not need to think');
});

test('a run of the plan way: every act is looked at first, a delete is stopped, and the report says it is not walled off', async (t) => {
  const acts = [{ tool: 'Bash', input: { command: 'rm -rf notes' } }, { tool: 'Read', input: { file_path: 'notes.md' } }];
  const s = body(t, 'plan', { mode: 'acts', engineEnv: { FAKE_CLAUDE_ACTS: JSON.stringify(acts) } });
  const report = await s.body(call());
  assert.equal(report.result.text, 'ACTS: Bash STOPPED; Read DONE');
  assert.equal(report.result.walled_off, false);
  assert.equal(report.stopped_acts.length, 1);
});

// ---------- decision 3: the money, a ceiling on estimated use, for both ways ----------

test('the day of the person\'s own computer is the town\'s own limit, whatever it is, and nothing lowers it', () => {
  assert.equal(budgetCapsOf({ budget_per_day: 1 }).perDayUsd, 1);
  assert.equal(budgetCapsOf({ budget_per_day: 2.5 }).perDayUsd, 2.5);
  assert.equal(budgetCapsOf({ budget_per_day: 3 }).perDayUsd, 3);
  assert.equal(budgetCapsOf({ budget_per_day: 20 }).perDayUsd, 20, 'a limit of twenty is twenty, not three');
  assert.equal(budgetCapsOf({}).perDayUsd, null, 'no limit set is no money to spend, not a number made up');
  assert.equal(centsDown(0.19999999999999996), 0.2, 'a float a hair under is the cent it means');
  assert.equal(centsDown(0.199), 0.19);
  assert.equal(centsDown(0.005), 0);
});

test('the guard alone: the run is told the smallest of what is left, and a town limit of 1 makes the day 1', () => {
  const town = sampleTown();
  const record = recordOf(town, 'prudence');
  town.settings.switch = 'open';
  town.settings.budget_per_day = 1;
  town.districts.find((d) => d.id === 'planning').budget_per_day = 4;
  record.budget_per_day = 2;
  const base = { town, job: { kind: 'triage_email', agent: 'prudence' }, pinned: { record, version: 1 }, at: new Date(NOW), ownComputer: true };
  const said = judge({ ...base, spent: { agent: 0, district: 0, town: 0.6 } });
  assert.equal(said.start, true);
  assert.equal(said.usd, 0.4, 'the town\'s own limit of 1, not three dollars, bounds the day');
  const full = judge({ ...base, spent: { agent: 0, district: 0, town: 1 } });
  assert.equal(full.start, false);
  assert.equal(full.hold, 'budget');
  // With the town's limit at three the day of the computer is three.
  town.settings.budget_per_day = 3;
  assert.equal(judge({ ...base, spent: { agent: 0, district: 0, town: 2.6 } }).usd, 0.4);
  assert.equal(judge({ ...base, spent: { agent: 1.8, district: 1.8, town: 1.8 } }).usd, 0.2, 'the agent\'s 20 cents left');
  assert.equal(judge({ ...base, spent: { agent: 0, district: 3.75, town: 0 } }).usd, 0.25, 'the district\'s 25 cents left');
  assert.equal(judge({ ...base, spent: { agent: 0, district: 0, town: 0 } }).usd, 1, 'never more than a dollar');
  // Outside the person's own computer nothing of this is asked: no ceiling is set here.
  assert.equal(judge({ ...base, ownComputer: false, spent: { agent: 1.8, district: 0, town: 0 } }).usd, undefined);
});

test('the guard alone: a job with less than one cent left does not start; one with one cent does', () => {
  const town = sampleTown();
  const record = recordOf(town, 'prudence');
  town.settings.switch = 'open';
  town.settings.budget_per_day = 10;
  town.districts.find((d) => d.id === 'planning').budget_per_day = 4;
  record.budget_per_day = 2;
  const base = { town, job: { kind: 'triage_email', agent: 'prudence' }, pinned: { record, version: 1 }, at: new Date(NOW), ownComputer: true };
  const short = judge({ ...base, spent: { agent: 1.995, district: 1.995, town: 1.995 } });
  assert.equal(short.start, false);
  assert.equal(short.hold, 'budget');
  assert.match(short.reason, /less than one cent/);
  const cent = judge({ ...base, spent: { agent: 1.99, district: 1.99, town: 1.99 } });
  assert.equal(cent.start, true);
  assert.equal(cent.usd, 0.01);
  // The day is the town's own limit: at three dollars the town's purse is what runs out.
  town.settings.budget_per_day = 3;
  const day = judge({ ...base, spent: { agent: 0, district: 0, town: 2.996 } });
  assert.equal(day.start, false);
  assert.equal(day.scope, 'the town');
  assert.match(day.reason, /the town has less than one cent left of today's budget \(3 of 3\)/);
  // With a limit the owner raised to twenty the same spending leaves room: nothing stops it at three.
  town.settings.budget_per_day = 20;
  assert.equal(judge({ ...base, spent: { agent: 0, district: 0, town: 2.996 } }).start, true);
});

for (const way of ['plan', 'key']) {
  test(`through the worker (${way} way): with 20 cents left in a purse the run is told 0.2, not a dollar`, async (t) => {
    const place = openTown(t);
    spend(place, 'prudence', 1.8);
    mail(place, 'm-1');
    const s = body(t, way, { price: 0.05 });
    const done = await next(place, s.body);
    assert.equal(done.started.outcome, 'result', JSON.stringify(done));
    assert.equal(toldUsd(s.calls()[0]), '0.2');
    assert.equal(cents(chargedToday(place)), 1.85, 'what it cost is charged, and what was held for it is given back');
  });

  test(`through the worker (${way} way): a town limit of 1 makes the day of the computer 1`, async (t) => {
    const place = openTown(t, { town: 1 });
    spend(place, 'rupert', 0.7);
    mail(place, 'm-1');
    const s = body(t, way);
    await next(place, s.body);
    assert.equal(toldUsd(s.calls()[0]), '0.3');
    // With the day used up the next job waits for money, and nothing is started.
    spend(place, 'rupert', 0.3);
    mail(place, 'm-2');
    const again = body(t, way);
    const held = await next(place, again.body);
    assert.equal(held.started, null);
    assert.equal(held.held[0].hold, 'budget');
    assert.equal(again.calls().length, 0);
  });

  test(`through the worker (${way} way): one cent left is not enough to start`, async (t) => {
    const place = openTown(t);
    spend(place, 'prudence', 1.995);
    mail(place, 'm-1');
    const s = body(t, way);
    const held = await next(place, s.body);
    assert.equal(held.started, null);
    assert.equal(held.held[0].hold, 'budget');
    assert.equal(s.calls().length, 0, 'no program was started');
    assert.equal(read(place, (db) => createQueue(db).get(1).status), 'waiting_budget');
  });

  test(`through the worker (${way} way): runs that overlap never spend the same remainder: the first run's ceiling is held until its cost is known`, async (t) => {
    const place = openTown(t);
    // The town's day on this computer: three dollars, of which 1.5 are spent.
    spend(place, 'rupert', 1.5);
    mail(place, 'm-1');
    const slow = body(t, way, { mode: 'slow', price: 0.04 });
    // The first run is chosen, held and started; it works for two seconds.
    const first = next(place, slow.body);
    assert.equal(cents(chargedToday(place)), 2.5, 'its whole ceiling is held from the moment it starts');
    // While it works, a job of another agent is started on the same day.
    read(place, (db) => createQueue(db, { now: () => new Date(NOW).getTime() }).enqueue({ agent: 'pippa', kind: 'draft_post', agentVersion: 1, payload: { topic: 'launch' } }));
    const quick = body(t, way, { price: 0.04 });
    const second = await next(place, quick.body);
    assert.equal(second.started.agent, 'pippa');
    assert.equal(toldUsd(quick.calls()[0]), '0.5', 'the second run may spend only what the first did not hold');
    const done = await first;
    assert.equal(done.started.outcome, 'result');
    assert.equal(toldUsd(slow.calls()[0]), '1');
    assert.equal(cents(chargedToday(place)), 1.58, 'each run is charged what it cost once its cost is known');
  });

  test(`through the worker (${way} way): a run told less than its full ceiling that stops at it is not lost: the job waits for money`, async (t) => {
    const place = openTown(t);
    spend(place, 'prudence', 1.8);
    mail(place, 'm-1');
    const short = body(t, way, { mode: 'overbudget' });
    const done = await next(place, short.body);
    assert.equal(toldUsd(short.calls()[0]), '0.2');
    assert.equal(done.started.outcome, 'failed');
    assert.equal(read(place, (db) => createQueue(db).get(1).status), 'waiting_budget', 'the work is kept and waits for money, not closed for good');
    assert.equal(cents(chargedToday(place)), 2, 'what the stopped run spent is charged');
    // Stopped at the full ceiling of a run, the job is final, as before (docs/adr/0031).
    const whole = openTown(t);
    mail(whole, 'm-1');
    const full = body(t, way, { mode: 'overbudget' });
    await next(whole, full.body);
    assert.equal(toldUsd(full.calls()[0]), '1');
    assert.equal(read(whole, (db) => createQueue(db).get(1).status), 'dead');
  });

  test(`through the worker (${way} way): a purse whose whole day is less than a dollar does not keep a job that stops at it waiting for ever`, async (t) => {
    const place = openTown(t);
    must(operateOn(place, 'budget', { scope: 'agent', id: 'prudence', amount: 0.3 }));
    mail(place, 'm-1');
    const s = body(t, way, { mode: 'overbudget' });
    await next(place, s.body);
    assert.equal(toldUsd(s.calls()[0]), '0.3', 'told the whole of the purse\'s day');
    assert.equal(read(place, (db) => createQueue(db).get(1).status), 'dead', 'a fresh day could give it no more, so the stop is final');
  });

  // (Until round 3 a short stop used up a try, and a job with one try ended. On the coordinator's
  // order of round 3 it gives the try back, and the once-a-day start below keeps it from looping.)
  test(`through the worker (${way} way): a short stop gives its try back, and the job starts again at most once a fresh day, only with money`, async (t) => {
    const DAY = 24 * 60 * 60 * 1000;
    const after = (ms) => new Date(new Date(NOW).getTime() + ms).toISOString();
    const place = openTown(t);
    mail(place, 'm-1');
    // One try only: a short stop must not use it up.
    read(place, (db) => db.prepare('UPDATE jobs SET max_attempts = 1 WHERE id = 1').run());
    const spendOn = (at, agent, usd) => read(place, (db) => {
      const day = townDay(loadTown(place.dir).settings, new Date(at));
      db.prepare('INSERT INTO budget (day, agent, usd) VALUES (?, ?, ?) ON CONFLICT (day, agent) DO UPDATE SET usd = usd + excluded.usd').run(day, agent, usd);
    });
    const on = (at, made) => startNext({ townDir: place.dir, dataDir: place.data, body: made, now: at });
    const job = () => read(place, (db) => createQueue(db).get(1));

    // Day 1: 20 cents left, the run is told 0.2 and stops at it. The job keeps its try and waits.
    spendOn(NOW, 'prudence', 1.8);
    const first = body(t, way, { mode: 'overbudget' });
    await on(NOW, first.body);
    assert.equal(toldUsd(first.calls()[0]), '0.2');
    assert.equal(job().status, 'waiting_budget');
    assert.equal(job().attempts, 0, 'the try was given back');
    // Later on day 1 money comes back (the owner raises the purses): the job still does not start today.
    must(operateOn(place, 'budget', { scope: 'town', id: null, amount: 4 }));
    must(operateOn(place, 'budget', { scope: 'district', id: 'planning', amount: 3 }));
    must(operateOn(place, 'budget', { scope: 'agent', id: 'prudence', amount: 3 }));
    const sameDay = body(t, way, { mode: 'overbudget' });
    const held = await on(after(60 * 1000), sameDay.body);
    assert.equal(held.started, null, JSON.stringify(held));
    assert.equal(held.held[0].hold, 'budget');
    assert.match(held.held[0].reason, /fresh day/);
    assert.equal(sameDay.calls().length, 0, 'nothing was started again on the day of the short stop');
    // Asked again the same day, no second line of the same reason is written.
    await on(after(2 * 60 * 1000), sameDay.body);
    assert.equal(read(place, (db) => db.prepare("SELECT COUNT(*) AS n FROM runs WHERE job_id = 1 AND outcome = 'not_run'").get().n), 1);

    // Day 2: other work has used most of the day again, and it stops short once more: held again.
    spendOn(after(DAY), 'rupert', 3.7);
    const second = body(t, way, { mode: 'overbudget' });
    const again = await on(after(DAY), second.body);
    assert.equal(again.started && again.started.job, 1, JSON.stringify(again));
    assert.equal(toldUsd(second.calls()[0]), '0.3');
    assert.equal(job().status, 'waiting_budget');
    assert.equal(job().attempts, 0);
    const laterDay2 = body(t, way);
    assert.equal((await on(after(DAY + 60 * 1000), laterDay2.body)).started, null);
    assert.equal(laterDay2.calls().length, 0, 'once a day, however the day goes');

    // Day 3: with money it starts once, and its one try is still there to finish with.
    const third = body(t, way, { price: 0.05 });
    const done = await on(after(2 * DAY), third.body);
    assert.equal(done.started.outcome, 'result', JSON.stringify(done));
    assert.equal(toldUsd(third.calls()[0]), '1');
    assert.equal(job().status, 'done');
    assert.equal(job().attempts, 1);
    // Every run of the job is in the ledger, the two short ones with no try of their own.
    const ran = read(place, (db) => db.prepare("SELECT attempt, outcome FROM runs WHERE job_id = 1 AND outcome != 'not_run' ORDER BY id").all());
    assert.deepEqual(ran.map((r) => [r.attempt, r.outcome]), [[null, 'failed'], [null, 'failed'], [1, 'result']]);
  });

  test(`through the worker (${way} way): a short run that crosses midnight counts for the day it started, the day its money was charged to`, async (t) => {
    const DAY = 24 * 60 * 60 * 1000;
    const after = (ms) => new Date(new Date(NOW).getTime() + ms).toISOString();
    const place = openTown(t);
    mail(place, 'm-1');
    spend(place, 'prudence', 1.8);
    const first = body(t, way, { mode: 'overbudget' });
    await next(place, first.body);
    assert.equal(read(place, (db) => createQueue(db).get(1).status), 'waiting_budget');
    // The run began on day 1 and ended on day 2.
    read(place, (db) => db.prepare("UPDATE runs SET ended = ? WHERE job_id = 1 AND outcome = 'failed'").run(new Date(after(DAY)).getTime()));
    const second = body(t, way, { price: 0.05 });
    const done = await startNext({ townDir: place.dir, dataDir: place.data, body: second.body, now: after(DAY + 60 * 1000) });
    assert.equal(done.started && done.started.outcome, 'result', JSON.stringify(done));
    assert.equal(second.calls().length, 1, 'day 2 is a fresh day for it: its short stop was charged to day 1');
  });

  test(`through the worker (${way} way): a job stopped short of money three times ends, and says what would let it run`, async (t) => {
    const DAY = 24 * 60 * 60 * 1000;
    const after = (ms) => new Date(new Date(NOW).getTime() + ms).toISOString();
    const place = openTown(t);
    mail(place, 'm-1');
    const spendOn = (at, agent, usd) => read(place, (db) => {
      const day = townDay(loadTown(place.dir).settings, new Date(at));
      db.prepare('INSERT INTO budget (day, agent, usd) VALUES (?, ?, ?) ON CONFLICT (day, agent) DO UPDATE SET usd = usd + excluded.usd').run(day, agent, usd);
    });
    const on = (at, made) => startNext({ townDir: place.dir, dataDir: place.data, body: made, now: at });
    const job = () => read(place, (db) => createQueue(db).get(1));
    for (const d of [0, 1, 2]) {
      spendOn(after(d * DAY), 'prudence', 1.8);
      const short = body(t, way, { mode: 'overbudget' });
      const ran = await on(after(d * DAY), short.body);
      assert.equal(ran.started && ran.started.job, 1, `day ${d + 1}: ${JSON.stringify(ran)}`);
      assert.equal(toldUsd(short.calls()[0]), '0.2');
      if (d < 2) {
        assert.equal(job().status, 'waiting_budget', `day ${d + 1}`);
        // Held for the rest of its day, the job is said to wait for the next day: a budget raised today does not start it.
        const held = await on(after(d * DAY + 60 * 1000), body(t, way).body);
        assert.equal(held.started, null);
        const notice = read(place, (db) => db.prepare("SELECT text FROM timeline WHERE kind = 'budget_notice' AND job_id = 1 ORDER BY id DESC LIMIT 1").get());
        assert.ok(notice, `day ${d + 1}: a notice is written`);
        assert.match(notice.text, /waits for the next day/);
        assert.doesNotMatch(notice.text, /a budget you raise/);
      }
    }
    assert.equal(job().status, 'dead', 'the third short stop ends the job');
    assert.equal(job().error, 'stopped short of money three times; raise the day\'s budget or the run ceiling and send it again');
    const fourth = body(t, way);
    assert.equal((await on(after(3 * DAY), fourth.body)).started, null);
    assert.equal(fourth.calls().length, 0, 'an ended job is not started again');
  });

  test(`through the worker (${way} way): when the record of a run cannot be written, the hold beyond its known cost is given back`, async (t) => {
    const place = openTown(t);
    spend(place, 'rupert', 1.5);
    mail(place, 'm-1');
    // A report whose record breaks while it is written: the ledger cannot take it.
    const breaking = async () => ({ outcome: 'failed', error: 'it did not go', cost: 0.04, stopped_acts: [{ category: 'delete', why: 'a test', get what() { throw new Error('the ledger broke'); } }] });
    breaking.ownComputer = true;
    await assert.rejects(next(place, breaking), /the ledger broke/);
    assert.equal(cents(chargedToday(place)), 1.54, 'the day keeps what the run cost, not the whole dollar held for it');
  });

  test(`through the worker (${way} way): a job held only because another run holds the rest starts once that run gives the difference back`, async (t) => {
    const place = openTown(t);
    // Two of the day's three dollars are spent; the first run holds the last dollar.
    spend(place, 'rupert', 2);
    mail(place, 'm-1');
    const slow = body(t, way, { mode: 'slow', price: 0.04 });
    const first = next(place, slow.body);
    read(place, (db) => createQueue(db, { now: () => new Date(NOW).getTime() }).enqueue({ agent: 'pippa', kind: 'draft_post', agentVersion: 1, payload: { topic: 'launch' } }));
    const later = body(t, way, { price: 0.04 });
    const held = await next(place, later.body);
    assert.equal(held.started, null);
    assert.equal(held.held[0].hold, 'budget');
    assert.equal(later.calls().length, 0, 'nothing started while the first run holds the rest of the day');
    await first;
    // The first run cost 0.04 and gave 0.96 back: the held job is looked at again and starts.
    const again = await next(place, later.body);
    assert.equal(again.started && again.started.agent, 'pippa', JSON.stringify(again));
    assert.equal(toldUsd(later.calls()[0]), '0.96');
  });
}

test('the proof that runs overlap: the worker lets up to max_running jobs work at once and lets the town go while a body works', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'worker.js'), 'utf8');
  assert.match(source, /const DEFAULT_MAX_RUNNING = 3;/);
  assert.match(source, /---- 2\. The body works, with the town let go\./);
});

test('outside the person\'s own computer nothing is held: the day is charged what the run reported, as before', async (t) => {
  const place = openTown(t);
  mail(place, 'm-1');
  const home = tempFolder(t, 'hallward-plan-');
  const logFile = path.join(home, 'calls.jsonl');
  const plain = createClaudeBody({ bin: FAKE, workDir: path.join(home, 'work'), env: { ...process.env, FAKE_CLAUDE_LOG: logFile, FAKE_CLAUDE_MODE: 'ok', FAKE_CLAUDE_PRICE: '0.04' } });
  const done = await next(place, plain);
  assert.equal(done.started.outcome, 'result');
  assert.equal(chargedToday(place), 0.04);
});
