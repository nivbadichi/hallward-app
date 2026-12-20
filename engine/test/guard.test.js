'use strict';
// The guard and the worker: what must be true before a job starts, and one agent doing one job
// from start to finish with a stand-in playing the agent. No test here starts Claude or any
// other program: the stand-in is a function inside this one.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startNext, startJob, WORK_REFUSALS } = require('../src/worker');
const { standIn } = require('../src/stand-in');
const { judge, isQuiet, townDay, timeSettingsProblem } = require('../src/guard');
const { takeEvent } = require('../src/events');
const { openData } = require('../src/data-folder');
const { loadTown } = require('../src/town');
const { checkTown } = require('../src/checker');
const { Killed } = require('../src/transaction');
const { REFUSALS } = require('../src/operations');
const {
  NOW, townWithFiles, operateOn, everything, run, readRecord,
} = require('./helpers');

const HOUR = 60 * 60 * 1000;
const NOW_MS = new Date(NOW).getTime();
const must = (result) => {
  assert.equal(result.ok, true, JSON.stringify(result.refused || result));
  return result;
};
const rulesOf = (result) => result.refused.map((r) => r.rule);

// A town where work can start: open, with money for the town, for planning and for Prudence.
function openTown(t, { open = true } = {}) {
  const place = townWithFiles(t);
  must(operateOn(place, 'budget', { scope: 'town', id: null, amount: 10 }));
  must(operateOn(place, 'budget', { scope: 'district', id: 'planning', amount: 4 }));
  must(operateOn(place, 'budget', { scope: 'agent', id: 'prudence', amount: 2 }));
  if (open) must(operateOn(place, 'open', {}));
  return place;
}
const fund = (place, district, agent) => {
  must(operateOn(place, 'budget', { scope: 'district', id: district, amount: 2 }));
  must(operateOn(place, 'budget', { scope: 'agent', id: agent, amount: 1 }));
};
const event = (place, source, type, key, payload = {}) => must(takeEvent({ townDir: place.dir, dataDir: place.data, event: { source, type, key, payload }, now: NOW })).jobs[0];
const mail = (place, key) => event(place, 'mail', 'new', key, { id: key });
const next = (place, body, extra = {}) => startNext({ townDir: place.dir, dataDir: place.data, body, now: NOW, ...extra });
const byOwner = (place, body, jobId, extra = {}) => startJob({ townDir: place.dir, dataDir: place.data, body, now: NOW, jobId, ...extra });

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
const notices = (place) => dataOf(place).timeline.filter((line) => line.kind === 'budget_notice');

// ---------- one job, from start to finish ----------

test('one agent runs one job from start to finish, with the stand-in playing the agent', async (t) => {
  const place = openTown(t);
  const job = mail(place, 'message-1');
  const body = standIn({ triage_email: { outcome: 'result', result: { tasks: 2 }, checked: ['two tasks are in the list'], cost: 0.03 } });
  const before = everything(place);

  const done = must(await next(place, body));
  assert.deepEqual(done.started, {
    job: job.id, run: 1, agent: 'prudence', version: 2, kind: 'triage_email', level: 'alone',
    tools: ['read', 'search', 'write_files'], outcome: 'result', lost: false, jobNow: 'done', cost: 0.03,
  });
  assert.deepEqual(done.held, []);

  // What the agent was handed: itself as pinned, the job, and only the tools the guard allowed.
  assert.deepEqual(body.calls, [{
    agent: 'prudence', version: 2, level: 'alone', tools: ['read', 'search', 'write_files'],
    job: { id: job.id, kind: 'triage_email', payload: { id: 'message-1' }, attempt: 1, project: 'mail:message-1', parent: null },
  }]);

  const data = dataOf(place);
  assert.deepEqual([data.jobs[0].status, JSON.parse(data.jobs[0].result_json)], ['done', { tasks: 2 }]);
  assert.deepEqual([data.runs[0].outcome, data.runs[0].agent_version, data.runs[0].cost_usd, JSON.parse(data.runs[0].checked_json)], ['result', 2, 0.03, ['two tasks are in the list']]);
  assert.deepEqual(data.budget.map((row) => [row.day, row.agent, row.usd]), [['2026-11-26', 'prudence', 0.03]]);
  assert.deepEqual(data.timeline.map((line) => line.kind), ['job_made', 'run_opened', 'run_closed']);
  assert.deepEqual(everything(place), before, 'running a job changes no file of the town and no agent file');

  assert.deepEqual(must(await next(place, body)).started, null, 'nothing is left to do');
  assert.equal(body.calls.length, 1);
});

test('at most one job starts per call, agents one after another; an agent never works two jobs at once', async (t) => {
  const place = openTown(t);
  fund(place, 'town-hall', 'douglas');
  mail(place, 'message-1');
  mail(place, 'message-2');
  event(place, 'owner', 'message', 'chat-1', { text: 'hello' });
  const body = standIn();
  const order = [];
  for (let n = 0; n < 4; n += 1) {
    const result = must(await next(place, body));
    order.push(result.started ? `${result.started.agent}:${result.started.job}` : 'nothing');
  }
  assert.deepEqual(order, ['douglas:3', 'prudence:1', 'prudence:2', 'nothing'], 'priority first, then the oldest');
});

test('the town is not held while an agent works: an event can arrive in the middle of a job', async (t) => {
  const place = openTown(t);
  mail(place, 'message-1');
  let arrived = null;
  const body = standIn({ triage_email: () => { arrived = mail(place, 'message-2'); return { outcome: 'nothing', checked: ['looked'] }; } });
  must(await next(place, body));
  assert.equal(arrived.id, 2);
  assert.deepEqual(dataOf(place).jobs.map((job) => job.status), ['done', 'queued']);
});

// ---------- the switch ----------

test('with the town frozen, nothing starts except what the owner started himself', async (t) => {
  const place = openTown(t, { open: false });
  const job = mail(place, 'message-1');
  const body = standIn();

  for (let n = 0; n < 3; n += 1) {
    const result = must(await next(place, body));
    assert.equal(result.started, null);
    assert.deepEqual(result.held, [{ job: job.id, agent: 'prudence', kind: 'triage_email', hold: 'waits', reason: 'the town is frozen' }]);
  }
  assert.equal(body.calls.length, 0);
  const waiting = dataOf(place);
  assert.deepEqual([waiting.jobs[0].status, waiting.jobs[0].attempts], ['queued', 0]);
  assert.deepEqual(waiting.runs.map((r) => [r.outcome, r.reason]), [['not_run', 'the town is frozen']], 'marked once, not at every look');

  const started = must(await byOwner(place, body, job.id)).started;
  assert.deepEqual([started.job, started.outcome, started.jobNow], [job.id, 'nothing', 'done']);
  assert.match(dataOf(place).timeline.find((line) => line.kind === 'run_opened').text, /started by the owner$/);
});

test('a town whose switch is "paused" starts nothing by itself either', async (t) => {
  const place = openTown(t);
  mail(place, 'message-1');
  const file = path.join(place.dir, 'town.json');
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), switch: 'paused' }, null, 2));
  const result = must(await next(place, standIn()));
  assert.deepEqual([result.started, result.held[0].reason], [null, 'the town is paused']);
});

// ---------- the agent ----------

test('a paused agent\'s job waits, for the owner too; resumed, it runs on the version it was made for', async (t) => {
  const place = openTown(t);
  const job = mail(place, 'message-1');
  must(operateOn(place, 'pause', { id: 'prudence' }));
  const body = standIn();

  assert.deepEqual(must(await next(place, body)).held.map((h) => [h.hold, h.reason]), [['waits', 'prudence is paused']]);
  assert.deepEqual(must(await byOwner(place, body, job.id)).held.map((h) => h.reason), ['prudence is paused']);
  assert.equal(body.calls.length, 0);
  assert.equal(dataOf(place).jobs[0].status, 'queued');

  must(operateOn(place, 'resume', { id: 'prudence' }));
  const started = must(await next(place, body)).started;
  assert.deepEqual([started.version, readRecord(place.dir, 'prudence').version], [2, 4]);
});

test('a job whose agent is retired, is a draft, or no longer holds that kind of work cannot run, and says why once', async (t) => {
  const place = openTown(t);
  const job = mail(place, 'message-1');
  const prudence = readRecord(place.dir, 'prudence');
  must(operateOn(place, 'trigger-close', { id: 'mail-triage' }));
  must(operateOn(place, 'edit', { id: 'nigel', fields: { job_kinds: [...readRecord(place.dir, 'nigel').job_kinds, 'triage_email'] } }));
  must(operateOn(place, 'edit', { id: 'prudence', fields: { job_kinds: prudence.job_kinds.filter((kind) => kind !== 'triage_email') } }));
  const body = standIn();

  for (let n = 0; n < 2; n += 1) {
    const result = must(await next(place, body));
    assert.deepEqual(result.held.map((h) => [h.job, h.hold, h.reason]), [[job.id, 'cannot', 'prudence no longer holds the kind of job "triage_email"']]);
  }
  assert.deepEqual(must(await byOwner(place, body, job.id)).held.map((h) => h.hold), ['cannot']);
  assert.equal(body.calls.length, 0);
  assert.deepEqual([dataOf(place).jobs[0].status, dataOf(place).runs.length], ['queued', 1]);
});

// ---------- the tools ----------

test('a job at level ask is parked for the owner\'s yes and reaches no body, so it holds no tool at all; a job at level tell gets the agent\'s own', async (t) => {
  const place = openTown(t);
  fund(place, 'people', 'pippa');
  must(operateOn(place, 'trigger-add', { id: 'post', fields: { source: 'owner', type: 'post', kind: 'send_or_post', agent: 'pippa' } }));
  must(operateOn(place, 'trigger-add', { id: 'draft', fields: { source: 'owner', type: 'draft', kind: 'draft_post', agent: 'pippa', priority: 9 } }));
  event(place, 'owner', 'post', 'post-1');
  event(place, 'owner', 'draft', 'draft-1');
  const body = standIn();
  // Since slice 6 (docs/adr/0030) the ask job is parked, not started with fewer tools: the same
  // look goes on to the next job that may start.
  const first = must(await next(place, body));
  assert.deepEqual(first.held.map((h) => [h.kind, h.hold]), [['send_or_post', 'yes']]);
  assert.equal(must(await next(place, body)).started, null);
  assert.deepEqual(body.calls.map((call) => [call.job.kind, call.level, call.tools]), [
    ['draft_post', 'tell', ['read', 'search', 'write_files']],
  ]);
  assert.deepEqual(readRecord(place.dir, 'pippa').tools, ['read', 'search', 'write_files']);
});

test('the tools are never more than the agent may use now, and never more than the pinned version had', async (t) => {
  const place = openTown(t);
  fund(place, 'code', 'nigel');
  must(operateOn(place, 'trigger-add', { id: 'review', fields: { source: 'owner', type: 'review', kind: 'code_review', agent: 'nigel' } }));

  // Made while Nigel could run commands; by the time it starts the owner has taken that away.
  event(place, 'owner', 'review', 'review-1');
  must(operateOn(place, 'edit', { id: 'nigel', fields: { tools: ['read', 'search', 'write_files'] } }));
  const body = standIn();
  must(await next(place, body));
  assert.deepEqual(body.calls[0].tools, ['read', 'search', 'write_files'], 'the old version had more; the record as it is now decides');

  // Made while Nigel could not; by the time it starts he can again. The job keeps what it was made with.
  event(place, 'owner', 'review', 'review-2');
  must(operateOn(place, 'edit', { id: 'nigel', fields: { tools: ['read', 'search', 'write_files', 'run_commands'] } }));
  must(await next(place, body));
  assert.deepEqual(body.calls[1].tools, ['read', 'search', 'write_files']);
  assert.ok(body.calls[1].version < readRecord(place.dir, 'nigel').version);
});

test('judge: a level above what the agent may do now, an unknown kind and a missing pin are each refused', () => {
  const town = loadTown(path.join(__dirname, '..', 'sample-town'));
  town.settings = { ...town.settings, switch: 'open', budget_per_day: 10 };
  town.districts = town.districts.map((d) => ({ ...d, budget_per_day: 5 }));
  for (const entry of town.agents) entry.record.budget_per_day = 1;
  const pippa = town.agents.find((entry) => entry.record.id === 'pippa').record;
  const pinned = { record: structuredClone(pippa) };
  const ask = (job, extra = {}) => judge({ town, job, pinned, spent: {}, at: new Date(NOW), ...extra });

  assert.deepEqual(ask({ agent: 'pippa', kind: 'draft_post' }), { start: true, level: 'tell', tools: ['read', 'search', 'write_files'] });
  pippa.max_level = 'tell';
  assert.match(ask({ agent: 'pippa', kind: 'send_or_post' }).reason, /at level ask, above what pippa may do now \(tell\)/);
  assert.match(ask({ agent: 'pippa', kind: 'delete' }).reason, /never a job/);
  assert.match(ask({ agent: 'pippa', kind: 'water_the_plants' }).reason, /not in the engine's table/);
  assert.match(ask({ agent: 'nobody', kind: 'research' }).reason, /no agent "nobody"/);
  assert.deepEqual(judge({ town, job: { agent: 'pippa', kind: 'draft_post' }, pinned: { why: 'version 9 is not kept' }, spent: {}, at: new Date(NOW) }),
    { start: false, hold: 'cannot', reason: 'version 9 is not kept' });
});

// ---------- the money ----------

test('a job over budget waits for budget, and one notice is written, not many', async (t) => {
  const place = openTown(t);
  must(operateOn(place, 'budget', { scope: 'agent', id: 'prudence', amount: 0.05 }));
  mail(place, 'message-1');
  mail(place, 'message-2');
  mail(place, 'message-3');
  const body = standIn({ triage_email: { outcome: 'nothing', checked: ['looked'], cost: 0.05 } });

  assert.equal(must(await next(place, body)).started.job, 1, 'the first job runs and uses the day\'s money up');
  for (let n = 0; n < 4; n += 1) {
    const result = must(await next(place, body));
    assert.equal(result.started, null);
    assert.deepEqual(result.held.map((h) => [h.job, h.hold]), [[2, 'budget'], [3, 'budget']]);
    assert.match(result.held[0].reason, /prudence has used up today's budget \(0\.05 of 0\.05\)/);
  }
  assert.equal(body.calls.length, 1);
  assert.deepEqual(dataOf(place).jobs.map((job) => job.status), ['done', 'waiting_budget', 'waiting_budget']);
  assert.equal(notices(place).length, 1, 'one notice, however many jobs wait and however often the guard looks');
  assert.match(notices(place)[0].text, /^2026-11-26: prudence has used up today's budget \(0\.05 of 0\.05\)\. Jobs wait until there is money/);
  assert.deepEqual(dataOf(place).runs.filter((r) => r.outcome === 'not_run').map((r) => r.job_id), [2, 3], 'each waiting job is marked once');

  // The owner's own start does not get past an empty purse.
  assert.deepEqual(must(await byOwner(place, body, 2)).held.map((h) => h.hold), ['budget']);
  assert.equal(body.calls.length, 1);

  // A raised budget lets the next one through; so does a new day.
  must(operateOn(place, 'budget', { scope: 'agent', id: 'prudence', amount: 0.1 }));
  assert.equal(must(await next(place, body)).started.job, 2);
  assert.equal(must(await next(place, body)).started, null);
  const tomorrow = new Date(NOW_MS + 24 * HOUR).toISOString();
  assert.equal(must(await next(place, body, { now: tomorrow })).started.job, 3);
  assert.deepEqual(dataOf(place).budget.map((row) => [row.day, row.usd]), [['2026-11-26', 0.1], ['2026-11-27', 0.05]]);
});

test('no budget set means nothing to spend, and a budget used up stops the next job', async (t) => {
  const place = townWithFiles(t);
  must(operateOn(place, 'open', {}));
  const job = mail(place, 'message-1');
  const body = standIn({ triage_email: { outcome: 'nothing', checked: ['looked'], cost: 1 } });
  const held = async () => must(await next(place, body)).held[0].reason;

  assert.equal(await held(), 'prudence has no daily budget, so there is nothing to spend');
  must(operateOn(place, 'budget', { scope: 'town', id: null, amount: 3 }));
  must(operateOn(place, 'budget', { scope: 'district', id: 'planning', amount: 1 }));
  must(operateOn(place, 'budget', { scope: 'agent', id: 'prudence', amount: 1 }));
  assert.equal(must(await next(place, body)).started.job, job.id);

  mail(place, 'message-2');
  assert.match(await held(), /^prudence has used up today's budget \(1 of 1\)$/);
  assert.equal(body.calls.length, 1);
  assert.equal(notices(place).length, 2, 'another reason is another notice: first no budget, then a budget used up');
});

test('each purse stops on its own: the agent\'s, its district\'s and the town\'s', () => {
  const town = loadTown(path.join(__dirname, '..', 'sample-town'));
  town.settings = { ...town.settings, switch: 'open', budget_per_day: 3 };
  town.districts = town.districts.map((d) => ({ ...d, budget_per_day: 2 }));
  for (const entry of town.agents) entry.record.budget_per_day = 1;
  const prudence = town.agents.find((entry) => entry.record.id === 'prudence').record;
  const ask = (spent) => judge({ town, job: { agent: 'prudence', kind: 'research' }, pinned: { record: prudence }, spent, at: new Date(NOW) });
  assert.equal(ask({ agent: 0.5, district: 0.5, town: 2.5 }).start, true);
  assert.deepEqual([ask({ agent: 0, district: 0, town: 3 }).hold, ask({ agent: 0, district: 0, town: 3 }).scope], ['budget', 'the town']);
  assert.deepEqual([ask({ agent: 0, district: 2, town: 2 }).hold, ask({ agent: 0, district: 2, town: 2 }).scope], ['budget', 'the district planning']);
  assert.deepEqual([ask({ agent: 1, district: 1, town: 1 }).hold, ask({ agent: 1, district: 1, town: 1 }).scope], ['budget', 'prudence']);
});

test('what a run cost is written to the day it ran on; a cost that was not reported adds nothing', async (t) => {
  const place = openTown(t);
  mail(place, 'message-1');
  mail(place, 'message-2');
  must(await next(place, standIn()));
  assert.deepEqual(dataOf(place).budget, []);
  must(await next(place, standIn({ triage_email: { outcome: 'failed', error: 'the mail app did not answer', cost: 0.2 } })));
  assert.deepEqual(dataOf(place).budget.map((row) => [row.agent, row.usd]), [['prudence', 0.2]], 'a failed run still cost what it cost');
});

// ---------- the hours ----------

test('in quiet hours nothing starts by itself; the owner\'s own start still does', async (t) => {
  const place = openTown(t);
  must(operateOn(place, 'quiet-hours', { from: '22:00', to: '07:00', zone: 'Europe/Athens' }));
  const job = mail(place, 'message-1');
  const body = standIn();
  const night = new Date(NOW_MS + 9.5 * HOUR).toISOString(); // 21:30 UTC is 23:30 in Athens

  assert.deepEqual(must(await next(place, body, { now: night })).held.map((h) => [h.hold, h.reason]), [['waits', 'it is quiet hours']]);
  assert.equal(body.calls.length, 0);
  assert.equal(must(await byOwner(place, body, job.id, { now: night })).started.job, job.id);

  mail(place, 'message-2');
  assert.equal(must(await next(place, body)).started.job, 2, 'at 14:00 in Athens the town works');
});

test('quiet hours and the town\'s day are counted in the town\'s own time zone', () => {
  const settings = { time_zone: 'Europe/Athens', quiet_hours: { from: '22:00', to: '07:00' } };
  const at = (iso) => new Date(iso);
  assert.equal(isQuiet(settings, at('2026-11-26T19:59:00Z')), false); // 21:59
  assert.equal(isQuiet(settings, at('2026-11-26T20:00:00Z')), true); // 22:00
  assert.equal(isQuiet(settings, at('2026-11-27T04:59:00Z')), true); // 06:59
  assert.equal(isQuiet(settings, at('2026-11-27T05:00:00Z')), false); // 07:00
  assert.equal(isQuiet({ time_zone: 'Europe/Athens', quiet_hours: { from: '13:00', to: '15:00' } }, at('2026-11-26T12:00:00Z')), true); // 14:00
  assert.equal(isQuiet({ time_zone: 'UTC', quiet_hours: { from: '13:00', to: '15:00' } }, at('2026-11-26T12:00:00Z')), false);
  assert.equal(isQuiet({ time_zone: 'Europe/Athens', quiet_hours: null }, at('2026-11-26T22:00:00Z')), false);
  assert.equal(isQuiet({}, at('2026-11-26T22:00:00Z')), false);
  // Summer time: the same clock time is another moment.
  assert.equal(isQuiet(settings, at('2026-07-01T19:30:00Z')), true); // 22:30 in summer

  assert.equal(townDay(settings, at('2026-11-26T21:59:00Z')), '2026-11-26');
  assert.equal(townDay(settings, at('2026-11-26T22:00:00Z')), '2026-11-27');
  assert.equal(townDay({}, at('2026-11-26T23:59:00Z')), '2026-11-26', 'a town with no time zone counts its days in UTC');
});

test('time settings that make no sense are refused, by the operation and by the check', (t) => {
  assert.equal(timeSettingsProblem({}), null);
  assert.equal(timeSettingsProblem({ time_zone: 'Europe/Athens', quiet_hours: null }), null);
  for (const settings of [
    { time_zone: 'Mars/Olympus' },
    { time_zone: 'Europe/Athens', quiet_hours: { from: '22:00', to: '22:00' } },
    { time_zone: 'Europe/Athens', quiet_hours: { from: '25:00', to: '07:00' } },
    { time_zone: 'Europe/Athens', quiet_hours: { from: '22:00' } },
    { time_zone: 'Europe/Athens', quiet_hours: '22-7' },
    { quiet_hours: { from: '22:00', to: '07:00' } },
  ]) assert.equal(typeof timeSettingsProblem(settings), 'string', JSON.stringify(settings));

  const place = townWithFiles(t);
  const before = everything(place);
  assert.deepEqual(rulesOf(operateOn(place, 'quiet-hours', { from: '22:00', to: '07:00' })), [REFUSALS.input], 'no time zone');
  assert.deepEqual(rulesOf(operateOn(place, 'quiet-hours', { from: '22:00', to: '07:00', zone: 'Mars/Olympus' })), [REFUSALS.input]);
  assert.deepEqual(rulesOf(operateOn(place, 'quiet-hours', { from: '22', to: '7', zone: 'Europe/Athens' })), [REFUSALS.input]);
  assert.deepEqual(rulesOf(operateOn(place, 'quiet-hours', {}, { who: 'engine', why: 'a test' })), [REFUSALS.who]);
  assert.deepEqual(everything(place), before);

  must(operateOn(place, 'quiet-hours', { from: '22:00', to: '07:00', zone: 'Europe/Athens' }));
  must(operateOn(place, 'quiet-hours', {}));
  const settings = JSON.parse(fs.readFileSync(path.join(place.dir, 'town.json'), 'utf8'));
  assert.deepEqual([settings.time_zone, settings.quiet_hours], ['Europe/Athens', null]);

  fs.writeFileSync(path.join(place.dir, 'town.json'), JSON.stringify({ ...settings, time_zone: 'Mars/Olympus' }));
  const report = checkTown(loadTown(place.dir));
  assert.equal(report.ok, false);
  assert.match(report.town.map((f) => f.message).join('\n'), /time_zone must be the name of a time zone/);
});

// ---------- a body that goes wrong ----------

test('a body that fails, stops, or reports nothing proper leaves a failed run, and the job is tried again later', async (t) => {
  const bad = [
    [{ outcome: 'failed', error: 'the mail app did not answer' }, /the mail app did not answer/],
    [() => { throw new Error('out of memory'); }, /the body stopped: out of memory/],
    [() => 'all good', /gave no proper report/],
    [{ outcome: 'not_run', reason: 'I did not feel like it' }, /gave no proper report/],
    [{ outcome: 'done' }, /gave no proper report/],
    [{ outcome: 'result', result: { tasks: 2 } }, /the report was not accepted: .*says what it checked/],
    [{ outcome: 'nothing', checked: [] }, /the report was not accepted/],
  ];
  for (const [line, why] of bad) {
    const place = openTown(t);
    const job = mail(place, 'message-1');
    const started = must(await next(place, standIn({ triage_email: line }))).started;
    assert.deepEqual([started.outcome, started.jobNow], ['failed', 'queued'], String(why));
    const data = dataOf(place);
    assert.match(data.runs[0].error, why);
    assert.deepEqual([data.jobs[0].id, data.jobs[0].status, data.jobs[0].attempts], [job.id, 'queued', 1]);
    const wait = data.jobs[0].next_run - NOW_MS;
    assert.ok(wait >= 60 * 1000 && wait < 61 * 1000, `tried again a minute after it ended: ${wait}`);
    assert.equal(must(await next(place, standIn())).started, null, 'not before its wait is over');
    assert.equal(must(await next(place, standIn(), { now: new Date(NOW_MS + 61 * 1000).toISOString() })).started.outcome, 'nothing');
  }
});

// ---------- towns no job may start on ----------

test('no job starts on a town with an operation cut short, on a town the check refuses, or while another program holds the town', async (t) => {
  const place = openTown(t);
  const job = mail(place, 'message-1');
  const body = standIn();

  const other = openData(place.data);
  other.exec('BEGIN IMMEDIATE');
  try {
    assert.deepEqual(rulesOf(await next(place, body, { busyMs: 0 })), [WORK_REFUSALS.busy]);
  } finally { other.exec('ROLLBACK'); other.close(); }

  const stop = (step) => { if (step.startsWith('add the line')) throw new Killed(step); };
  assert.throws(() => operateOn(place, 'pause', { id: 'nigel' }, { interrupt: stop }), (error) => error.killed === true);
  assert.deepEqual(rulesOf(await next(place, body)), [WORK_REFUSALS.interrupted]);
  assert.deepEqual(rulesOf(await byOwner(place, body, job.id)), [WORK_REFUSALS.interrupted]);
  assert.equal(run(['recover', place.dir, '--data', place.data]).code, 0);

  const record = readRecord(place.dir, 'douglas');
  fs.writeFileSync(path.join(place.dir, 'agents', 'douglas.json'), JSON.stringify({ ...record, tools: [...record.tools, 'run_commands'] }, null, 2));
  assert.deepEqual(rulesOf(await next(place, body)), [WORK_REFUSALS.town]);
  fs.writeFileSync(path.join(place.dir, 'agents', 'douglas.json'), JSON.stringify(record, null, 2));

  assert.deepEqual(rulesOf(await next({ ...place, data: path.join(place.dir, 'data') }, body)), [WORK_REFUSALS.data]);
  assert.equal(body.calls.length, 0);
  assert.deepEqual([dataOf(place).jobs[0].status, dataOf(place).runs.length], ['queued', 0]);

  assert.deepEqual(rulesOf(await byOwner(place, body, 99)), [WORK_REFUSALS.job]);
  must(await next(place, body));
  assert.deepEqual(rulesOf(await byOwner(place, body, job.id)), [WORK_REFUSALS.job], 'a job that is done cannot be started again');
  await assert.rejects(async () => startJob({ townDir: place.dir, dataDir: place.data, body, now: NOW }), /name the job by its number/);
  await assert.rejects(async () => next(place, null), /needs a body/);
  await assert.rejects(async () => startNext({ townDir: place.dir, dataDir: place.data, body }), /needs the time/);
});

// ---------- only the worker takes a job ----------

test('only the worker takes a job out of the queue, and it asks the guard first', () => {
  const engine = path.join(__dirname, '..');
  const taking = ['.lea' + 'se(', '.ta' + 'ke(', '.resume' + 'Approved('];
  for (const folder of ['src', 'bin', 'scripts']) {
    for (const name of fs.readdirSync(path.join(engine, folder)).filter((n) => n.endsWith('.js'))) {
      if (folder === 'src' && ['jobs.js', 'worker.js'].includes(name)) continue;
      const text = fs.readFileSync(path.join(engine, folder, name), 'utf8');
      // Since slice 6 the owner's answer puts a parked job back in the queue (questions.js). It
      // takes no job: the guard is still asked before the job starts.
      const allowed = folder === 'src' && name === 'questions.js' ? ['.resume' + 'Approved('] : [];
      for (const word of taking.filter((w) => !allowed.includes(w))) assert.ok(!text.includes(word), `${folder}/${name} uses ${word}`);
    }
  }
  const worker = fs.readFileSync(path.join(engine, 'src', 'worker.js'), 'utf8');
  assert.ok(!worker.includes('.lea' + 'se('), 'the worker never takes "whatever is next" without the guard');
  assert.ok(worker.indexOf('judge(') > 0 && worker.indexOf('judge(') < worker.indexOf('queue.ta' + 'ke('), 'the guard is asked before a job is taken');
});

// ---------- the commands ----------

test('the start, work and quiet commands', async (t) => {
  const place = openTown(t, { open: false });
  const tail = ['--data', place.data];
  mail(place, 'message-1');
  mail(place, 'message-2');

  const frozen = await run(['work', place.dir, ...tail]);
  assert.equal(frozen.code, 0);
  assert.deepEqual(frozen.out.split('\n'), [
    '  waits  job 1 (triage_email for prudence): the town is frozen',
    '  waits  job 2 (triage_email for prudence): the town is frozen',
    'No job was started.',
    '0 job(s) started.',
  ]);

  const owner = await run(['start', place.dir, '1', ...tail]);
  assert.equal(owner.code, 0, owner.out + owner.err);
  assert.deepEqual(owner.out.split('\n'), [
    'Job 1 (triage_email) was done by the stand-in agent as prudence at version 2, level alone, with the tools: read, search, write_files.',
    '  run 3: ran and found nothing. The job is now done. Cost: not reported.',
  ]);

  assert.equal(run(['open', place.dir, '--out', place.out, ...tail]).code, 0);
  const working = await run(['work', place.dir, ...tail]);
  assert.match(working.out, /Job 2 \(triage_email\) was done by the stand-in agent as prudence/);
  assert.match(working.out, /\n1 job\(s\) started\.$/);

  const quiet = run(['quiet', place.dir, '22:00', '07:00', '--zone', 'Europe/Athens', '--out', place.out, ...tail]);
  assert.equal(quiet.code, 0, quiet.out + quiet.err);
  assert.match(quiet.out, /Quiet hours are from 22:00 to 07:00 \(Europe\/Athens\): nothing starts by itself then\./);
  assert.match(run(['quiet', place.dir, 'none', '--out', place.out, ...tail]).out, /The town has no quiet hours\./);

  assert.equal((await run(['start', place.dir, '1', ...tail])).code, 1, 'job 1 is done');
  assert.equal(run(['start', place.dir, 'one', ...tail]).code, 2);
  assert.equal(run(['start', place.dir, ...tail]).code, 2);
  assert.equal(run(['work', place.dir, 'now', ...tail]).code, 2);
  assert.equal(run(['quiet', place.dir, '22:00', '--out', place.out, ...tail]).code, 2);
  assert.equal(run(['quiet', place.dir, '22:00', '07:00', '--zone', 'Mars/Olympus', '--out', place.out, ...tail]).code, 1);
});
