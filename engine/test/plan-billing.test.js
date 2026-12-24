'use strict';
// Paid for by the owner's own Claude plan (docs/adr/0050). What it holds to:
//   - the two windows of the plan (the 5-hour session and the week) are read from what Claude itself
//     states, never guessed; a reading is only as fresh as its time says
//   - the guard stands on those windows, not on dollars: a window at the owner's pause line holds new
//     work, a window past the warning line is spoken of once, a reading that cannot be had never stops work
//   - no dollar is counted for a real run on the plan: no ceiling in dollars is passed to Claude and
//     nothing is charged to the day
//   - the dollar caps of the key way are untouched: a town paid for by a key keeps them as they were
//   - what the owner sets (how the town is paid for, where the guard pauses) is kept in the town's own settings

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const usage = require('../src/usage');
const usageLog = require('../src/usage-log');
const { createClaudeBody } = require('../src/body-claude');
const { startNext } = require('../src/worker');
const { takeEvent } = require('../src/events');
const { openData } = require('../src/data-folder');
const { loadTown } = require('../src/town');
const { judge } = require('../src/guard');
const { billingOf, BILLING_MODES } = require('../src/limits');
const { NOW, sampleTown, recordOf, tempFolder, townWithFiles, operateOn } = require('./helpers');

const FAKE = path.join(__dirname, 'fake-claude.js');
const AT = Date.parse(NOW);
const HOUR = 3600 * 1000;
const must = (result) => { assert.equal(result.ok, true, JSON.stringify(result.refused || result)); return result; };
const reading = (session, week, at = AT) => ({
  session: session === null ? null : { pct: session, resetsAt: AT + 3 * HOUR },
  week: week === null ? null : { pct: week, resetsAt: AT + 40 * HOUR },
  at,
});

// ---------- reading Claude's own words ----------

const PROBE_LINE = JSON.stringify({
  type: 'assistant',
  usage_report: {
    session: { total_cost_usd: 0 },
    rate_limits: {
      limits: [
        { kind: 'session', group: 'session', percent: 79, resets_at: '2026-12-23T17:10:00+00:00', scope: null, severity: 'warning', is_active: false },
        { kind: 'weekly_all', group: 'weekly', percent: 87, resets_at: '2026-12-25T21:00:00+00:00', scope: null, severity: 'warning', is_active: true },
        { kind: 'weekly_scoped', group: 'weekly', percent: 0, resets_at: '2026-12-25T21:00:00+00:00', scope: { model: { display_name: 'X' } }, severity: 'normal', is_active: false },
      ],
    },
  },
});

test('the answer to /usage gives the session and the week for all models, and no model\'s own limit', () => {
  const got = usage.parseProbe(`{"type":"system"}\n${PROBE_LINE}\n{"type":"result"}\n`, AT);
  assert.deepEqual(got.session, { pct: 79, resetsAt: Date.parse('2026-12-23T17:10:00Z') });
  assert.deepEqual(got.week, { pct: 87, resetsAt: Date.parse('2026-12-25T21:00:00Z') });
  assert.equal(got.at, AT);
});

test('a cold answer (limits null) still gives both percents from its words, with the reset times unknown', () => {
  const text = 'You are using your plan\\n\\nCurrent session: 8% used \u00b7 resets later\\nCurrent week (all models): 3% used \u00b7 resets later\\nCurrent week (X): 90% used';
  const out = `{"type":"assistant","usage_report":{"rate_limits":{"limits":null}},"message":{"content":[{"type":"text","text":"${text}"}]}}\n`;
  assert.deepEqual(usage.parseProbe(out, AT), { session: { pct: 8, resetsAt: null }, week: { pct: 3, resetsAt: null }, at: AT });
  assert.equal(usage.parseProbe('{"type":"result","result":"Current session: 120% used"}', AT), null);
});

test('an answer with no usage report, or with garbage, is no reading', () => {
  assert.equal(usage.parseProbe('', AT), null);
  assert.equal(usage.parseProbe('not json at all\n{"usage_report":', AT), null);
  assert.equal(usage.parseProbe('{"type":"result","result":"hello"}\n', AT), null);
  assert.equal(usage.parseProbe('{"usage_report":{"rate_limits":null}}\n', AT), null);
});

test('a run\'s own rate_limit_event gives the windows it names, and the last one wins', () => {
  const event = (five, week) => JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', unifiedWindows: { five_hour: { utilization: five, resetsAt: 1798045800 }, seven_day: { utilization: week, resetsAt: 1798232400 } } } });
  const got = usage.parseEvents(`${event(0.5, 0.6)}\n{"type":"x"}\n${event(0.791, 0.86)}\n`, AT);
  assert.equal(got.session.pct, 79.1);
  assert.equal(got.week.pct, 86);
  assert.equal(got.session.resetsAt, 1798045800 * 1000, 'seconds are read as seconds');
  assert.equal(usage.parseEvents('{"type":"result"}', AT), null);
  const lone = JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed_warning', rateLimitType: 'seven_day', utilization: 0.9, resetsAt: 1798232400 } });
  assert.equal(usage.parseEvents(lone, AT).week.pct, 90);
});

test('a percent that is not a percent is no window', () => {
  const bad = JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { unifiedWindows: { five_hour: { utilization: 7, resetsAt: 1 }, seven_day: { utilization: 'lots' } } } });
  assert.equal(usage.parseEvents(bad, AT), null);
});

// ---------- where the owner's limits stand against his guard ----------

test('the guard is 90 percent to pause and 80 to speak, until the owner moves it; it has a floor and a ceiling', () => {
  assert.deepEqual(usage.usageCapsOf({}), { pausePct: 90, warnPct: 80 });
  assert.deepEqual(usage.usageCapsOf({ usage_guard: { pause_pct: 70 } }), { pausePct: 70, warnPct: 60 });
  assert.deepEqual(usage.usageCapsOf({ usage_guard: { pause_pct: 100 } }), { pausePct: 90, warnPct: 80 }, 'a number outside the range is not used');
  assert.equal(usage.pauseProblem(50), null);
  assert.equal(usage.pauseProblem(95), null);
  for (const bad of [49, 96, 100, 92, '90', NaN, null, undefined]) assert.match(usage.pauseProblem(bad), /50 to 95 percent/, String(bad));
});

test('standing: ok, near, paused by the worse window, and a window that has reset is empty again', () => {
  const caps = usage.usageCapsOf({});
  assert.equal(usage.standingOf(reading(30, 40), caps, AT).state, 'ok');
  const near = usage.standingOf(reading(30, 82), caps, AT);
  assert.equal(near.state, 'near');
  assert.equal(near.window, 'week');
  const paused = usage.standingOf(reading(91, 40), caps, AT);
  assert.equal(paused.state, 'paused');
  assert.equal(paused.window, 'session');
  assert.equal(paused.resetsAt, AT + 3 * HOUR);
  assert.equal(usage.standingOf(reading(90, 0), caps, AT).state, 'paused', 'the line itself is paused');
  // Four hours later the session window has reset: it is empty and the week decides.
  const later = usage.standingOf({ ...reading(95, 40), at: AT + 4 * HOUR - 1000 }, caps, AT + 4 * HOUR);
  assert.equal(later.state, 'ok');
  assert.equal(later.session, 0);
});

test('standing: nothing read, or read long ago, is unknown and never a stop', () => {
  const caps = usage.usageCapsOf({});
  assert.equal(usage.standingOf(null, caps, AT).state, 'unknown');
  assert.equal(usage.standingOf(reading(null, null), caps, AT).state, 'unknown');
  const old = usage.standingOf(reading(95, 95, AT - 30 * 60 * 1000), caps, AT);
  assert.equal(old.state, 'unknown');
  assert.equal(old.stale, true);
});

test('what a run usually takes: nothing below three measured runs, then the middle, by kind when there are enough', () => {
  assert.equal(usage.estimateShare([]), null);
  assert.equal(usage.estimateShare([{ kind: 'a', session: 1, week: 0.2 }, { kind: 'a', session: 2, week: 0.4 }]), null);
  const list = [{ kind: 'a', session: 1, week: 0.1 }, { kind: 'a', session: 3, week: 0.3 }, { kind: 'a', session: 2, week: 0.2 }, { kind: 'b', session: 9, week: 1 }];
  const all = usage.estimateShare(list);
  assert.equal(all.runs, 4);
  assert.equal(all.session, 2.5);
  const byKind = usage.estimateShare(list, 'a');
  assert.equal(byKind.forKind, true);
  assert.equal(byKind.session, 2);
  assert.equal(usage.estimateShare(list, 'b').forKind, false, 'one run of a kind is not enough to speak of that kind');
});

test('Claude\'s own words for a stop at a limit are known', () => {
  assert.equal(usage.limitHitIn("You've hit your session limit · resets 3:45pm"), true);
  assert.equal(usage.limitHitIn("You've hit your weekly limit · resets Mon 12:00am"), true);
  assert.equal(usage.limitHitIn('All done, nothing wrong'), false);
});

test('the owner is told in English and in Hebrew, the Hebrew as its own right-to-left line, and the words do not carry a moving number', () => {
  for (const kind of ['near', 'paused']) {
    const words = usage.usageWords(kind, { window: 'week', resets: '25 Dec, 23:00', pausePct: 90, warnPct: 80 });
    assert.match(words.en, /weekly Claude limit/);
    assert.match(words.he, /^\u2067.*\u2069$/s);
    assert.match(words.he, /[א-ת]/);
    assert.match(words.en, /25 Dec, 23:00/);
    assert.match(words.he, /25 Dec, 23:00/);
  }
  assert.doesNotMatch(usage.usageWords('near', { window: 'session', resets: 'x', pausePct: 90, warnPct: 80 }).en, /87|79/);
});

// ---------- the guard ----------

function guardBase() {
  const town = sampleTown();
  const record = recordOf(town, 'prudence');
  town.settings.switch = 'open';
  return { town, record, base: { town, job: { kind: 'triage_email', agent: 'prudence' }, pinned: { record, version: 1 }, at: new Date(NOW), ownComputer: true } };
}

test('on the plan the day\'s dollars are not asked, not even when no budget was ever set', () => {
  const { town, base } = guardBase();
  town.settings.budget_per_day = null;
  const dollars = judge({ ...base });
  assert.equal(dollars.start, false);
  assert.equal(dollars.hold, 'budget', 'the key way, as it was');
  const plan = judge({ ...base, planBilling: true, usage: { state: 'ok' } });
  assert.equal(plan.start, true);
  assert.equal(plan.usd, undefined, 'no dollar is told to the run');
  assert.equal(plan.full, undefined);
});

test('on the plan a window at the pause line holds the job, for the owner\'s own start too, and a reading that is unknown does not', () => {
  const { base } = guardBase();
  const paused = { state: 'paused', window: 'session', pct: 91, resetsAt: AT + HOUR };
  for (const startedBy of ['engine', 'owner']) {
    const held = judge({ ...base, planBilling: true, usage: paused, startedBy });
    assert.equal(held.start, false);
    assert.equal(held.hold, 'waits');
    assert.equal(held.scope, 'usage');
    assert.match(held.reason, /5-hour limit is 91 percent used/);
  }
  assert.equal(judge({ ...base, planBilling: true, usage: { state: 'unknown' } }).start, true);
  assert.equal(judge({ ...base, planBilling: true, usage: { state: 'near', window: 'week', pct: 85 } }).start, true, 'near is spoken of, not stopped');
  assert.equal(judge({ ...base, planBilling: true, usage: null }).start, true);
});

// ---------- what the owner sets ----------

test('how the town is paid for starts as the plan, and is the owner\'s to change', (t) => {
  const place = townWithFiles(t);
  assert.equal(billingOf(loadTown(place.dir).settings), 'plan');
  assert.deepEqual([...BILLING_MODES], ['plan', 'key']);
  must(operateOn(place, 'budget', { scope: 'mode', id: 'key', amount: null }));
  assert.equal(billingOf(loadTown(place.dir).settings), 'key');
  assert.equal(loadTown(place.dir).settings.billing_mode, 'key');
  must(operateOn(place, 'budget', { scope: 'mode', id: 'plan', amount: null }));
  assert.equal(billingOf(loadTown(place.dir).settings), 'plan');
  const bad = operateOn(place, 'budget', { scope: 'mode', id: 'gold', amount: null });
  assert.equal(bad.ok, false);
  assert.match(JSON.stringify(bad.refused), /plan or key/);
});

test('the pause line is the owner\'s, from 50 to 95 in fives, and is kept in the town\'s own settings', (t) => {
  const place = townWithFiles(t);
  must(operateOn(place, 'budget', { scope: 'usage', id: null, amount: 75 }));
  assert.equal(loadTown(place.dir).settings.usage_guard.pause_pct, 75);
  assert.deepEqual(usage.usageCapsOf(loadTown(place.dir).settings), { pausePct: 75, warnPct: 65 });
  for (const wrong of [100, 40, 92, 0]) {
    const refused = operateOn(place, 'budget', { scope: 'usage', id: null, amount: wrong });
    assert.equal(refused.ok, false, String(wrong));
    assert.match(JSON.stringify(refused.refused), /50 to 95 percent/);
  }
  assert.equal(loadTown(place.dir).settings.usage_guard.pause_pct, 75, 'a refused change changes nothing');
});

test('a town file with a pause line or a way of paying that cannot be read is refused by the check, not silently mended', (t) => {
  const place = townWithFiles(t);
  const file = path.join(place.dir, 'town.json');
  const settings = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({ ...settings, billing_mode: 'free' }));
  assert.ok(loadTown(place.dir).problems.some((p) => /town\.json/.test(p.message)), 'an unknown way of paying');
  fs.writeFileSync(file, JSON.stringify({ ...settings, usage_guard: { pause_pct: 99 } }));
  assert.ok(loadTown(place.dir).problems.some((p) => /town\.json/.test(p.message)), 'a pause line out of its range');
});

// ---------- through the worker ----------

function openTown(t) {
  const place = townWithFiles(t);
  must(operateOn(place, 'open', {}));
  return place;
}
const mail = (place, key) => must(takeEvent({ townDir: place.dir, dataDir: place.data, event: { source: 'mail', type: 'new', key, payload: { id: key } }, now: NOW })).jobs[0];
const readDb = (place, ask) => { const db = openData(place.data); try { return ask(db); } finally { db.close(); } };

function planBody(t, { util = '0.31,0.52', seen = null, mode = 'ok' } = {}) {
  const home = tempFolder(t, 'hallward-planbill-');
  const logFile = path.join(home, 'calls.jsonl');
  const env = { ...process.env, FAKE_CLAUDE_LOG: logFile, FAKE_CLAUDE_MODE: mode, MCP_CONNECTION_NONBLOCKING: '', FAKE_CLAUDE_UTIL: util };
  const made = createClaudeBody({ bin: FAKE, workDir: path.join(home, 'work'), retryDelayMs: 10, env, ownComputer: { plan: true }, platform: 'linux' });
  // What the door says of a run on the owner's own plan (door/src/door.js).
  made.planWay = true;
  made.usageReading = () => seen;
  const calls = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []);
  return { body: made, calls };
}

test('a run on the plan: no dollar ceiling is told to Claude, the output is a stream, and nothing is charged to the day', async (t) => {
  const place = openTown(t);
  mail(place, 'm-1');
  const s = planBody(t, { seen: reading(20, 30) });
  const done = await startNext({ townDir: place.dir, dataDir: place.data, body: s.body, now: NOW });
  assert.equal(done.started.outcome, 'result', JSON.stringify(done));
  const [made] = s.calls();
  assert.ok(!made.args.includes('--max-budget-usd'), 'no dollar ceiling');
  assert.equal(made.format, 'stream-json');
  assert.ok(made.args.includes('--verbose'));
  assert.ok(made.args.includes('--max-turns'), 'the steps of the run are still counted');
  assert.equal(readDb(place, (db) => db.prepare('SELECT COALESCE(SUM(usd), 0) AS usd FROM budget').get().usd), 0);
  assert.equal(done.started.charged, 0);
  // The run's own cost is still written down, as Claude's estimate, for the owner to look at.
  assert.ok(readDb(place, (db) => db.prepare('SELECT cost_usd FROM runs').get().cost_usd) > 0);
});

test('a run on the plan with no dollar budget set anywhere still starts: no money is asked', async (t) => {
  const place = openTown(t);
  assert.equal(loadTown(place.dir).settings.budget_per_day, null, 'the town starts with no day budget in dollars');
  mail(place, 'm-1');
  const s = planBody(t, { seen: reading(20, 30) });
  const done = await startNext({ townDir: place.dir, dataDir: place.data, body: s.body, now: NOW });
  assert.equal(done.started.outcome, 'result', JSON.stringify(done));
});

test('the same town paid for by a key keeps its dollar caps, even in the plan way', async (t) => {
  const place = openTown(t);
  must(operateOn(place, 'budget', { scope: 'mode', id: 'key', amount: null }));
  for (const [scope, id, amount] of [['town', null, 3], ['district', 'planning', 2], ['agent', 'prudence', 2]]) must(operateOn(place, 'budget', { scope, id, amount }));
  mail(place, 'm-1');
  const s = planBody(t, { seen: reading(20, 30) });
  const done = await startNext({ townDir: place.dir, dataDir: place.data, body: s.body, now: NOW });
  assert.equal(done.started.outcome, 'result', JSON.stringify(done));
  const [made] = s.calls();
  assert.ok(made.args.includes('--max-budget-usd'), 'the dollar ceiling holds under a key');
  assert.equal(made.format, 'json');
});

test('a run on the plan writes where his limits stood when it ended and how far it moved them', async (t) => {
  const place = openTown(t);
  mail(place, 'm-1');
  const s = planBody(t, { util: '0.31,0.52', seen: reading(30, 50) });
  await startNext({ townDir: place.dir, dataDir: place.data, body: s.body, now: NOW });
  // Both readings must be of the same window: the stand-in states its own far reset time, so the run's
  // change is only worked out when the reset times match.
  const rows = readDb(place, (db) => db.prepare('SELECT source, run_id, kind, session_pct, week_pct, delta_session FROM usage_log ORDER BY id').all());
  assert.equal(rows.length, 2);
  assert.equal(rows[0].source, 'probe');
  assert.equal(rows[0].session_pct, 30);
  assert.equal(rows[1].source, 'run');
  assert.equal(rows[1].kind, 'triage_email');
  assert.equal(rows[1].session_pct, 31);
  assert.equal(rows[1].week_pct, 52);
  assert.equal(rows[1].delta_session, null, 'different reset times are not the same window: nothing is guessed');
});

test('the change a run made is worked out when the same window is read twice', (t) => {
  const place = openTown(t);
  readDb(place, (db) => {
    const before = reading(30, 50);
    usageLog.record(db, { ts: AT, source: 'probe', reading: before });
    usageLog.record(db, { ts: AT + 1000, source: 'run', runId: 1, kind: 'triage_email', reading: { session: { pct: 33.5, resetsAt: before.session.resetsAt }, week: { pct: 50.4, resetsAt: before.week.resetsAt }, at: AT + 1000 }, before });
    usageLog.record(db, { ts: AT + 2000, source: 'run', runId: 2, kind: 'triage_email', reading: { session: { pct: 1, resetsAt: AT + 9 * HOUR }, week: null, at: AT + 2000 }, before: reading(99, null) });
    const found = usageLog.samples(db);
    assert.deepEqual(JSON.parse(JSON.stringify(found)), [{ kind: 'triage_email', session: 3.5, week: 0.4 }], 'a window that started again is not a change of the old one');
    assert.deepEqual(usageLog.latest(db).session, { pct: 1, resetsAt: AT + 9 * HOUR });
  });
});

test('a window at the pause line holds the job, says so once on its window in both languages, and starts nothing', async (t) => {
  const place = openTown(t);
  mail(place, 'm-1');
  const s = planBody(t, { seen: reading(93, 40) });
  const held = await startNext({ townDir: place.dir, dataDir: place.data, body: s.body, now: NOW });
  assert.equal(held.started, null);
  assert.equal(held.held[0].hold, 'waits');
  assert.match(held.held[0].reason, /5-hour limit is 93 percent used/);
  assert.equal(s.calls().length, 0, 'Claude was not started');
  await startNext({ townDir: place.dir, dataDir: place.data, body: s.body, now: NOW });
  const notices = readDb(place, (db) => db.prepare("SELECT text FROM timeline WHERE kind = 'usage_notice'").all());
  assert.equal(notices.length, 1, 'said once');
  assert.match(notices[0].text, /5-hour Claude limit/);
  assert.match(notices[0].text, /[א-ת]/);
  assert.equal(readDb(place, (db) => db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE status = 'queued'").get().n), 1, 'the job waits, not lost');
});

test('past the warning line the owner is spoken to once and the job still starts', async (t) => {
  const place = openTown(t);
  mail(place, 'm-1');
  const s = planBody(t, { seen: reading(30, 83) });
  const done = await startNext({ townDir: place.dir, dataDir: place.data, body: s.body, now: NOW });
  assert.equal(done.started.outcome, 'result');
  const warnings = readDb(place, (db) => db.prepare("SELECT text FROM timeline WHERE kind = 'usage_warning'").all());
  assert.equal(warnings.length, 1);
  assert.match(warnings[0].text, /weekly Claude limit/);
  assert.match(warnings[0].text, /90 percent/);
});

test('the owner who moves the pause line down is stopped sooner', async (t) => {
  const place = openTown(t);
  must(operateOn(place, 'budget', { scope: 'usage', id: null, amount: 60 }));
  mail(place, 'm-1');
  const s = planBody(t, { seen: reading(65, 10) });
  const held = await startNext({ townDir: place.dir, dataDir: place.data, body: s.body, now: NOW });
  assert.equal(held.started, null);
  assert.match(held.held[0].reason, /65 percent used/);
});

test('a run that Claude ended at a limit says so in its own failure, and does not claim a money ceiling', async (t) => {
  const place = openTown(t);
  mail(place, 'm-1');
  const s = planBody(t, { seen: reading(20, 20), mode: 'limit' });
  const done = await startNext({ townDir: place.dir, dataDir: place.data, body: s.body, now: NOW });
  assert.equal(done.started.outcome, 'failed');
  assert.match(readDb(place, (db) => db.prepare('SELECT error FROM runs').get().error), /hit your session limit/);
});
