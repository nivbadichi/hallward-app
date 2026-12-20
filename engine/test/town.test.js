'use strict';
// The whole town, with stand-ins: seven agents, hand-overs along roads, the checker who is never
// the maker, a refused hand-over that reaches the lead, and a cap on how many work at once.
// The stand-in is a function inside this program: no Claude and no other program is started.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { startNext } = require('../src/worker');
const { standIn } = require('../src/stand-in');
const { judgeHandOver, leadOf, makerFor, isCheckKind } = require('../src/hand-overs');
const { judge } = require('../src/guard');
const { takeEvent } = require('../src/events');
const { openData } = require('../src/data-folder');
const { loadTown } = require('../src/town');
const { NOW, sampleTown, recordOf, townWithFiles, operateOn, everything } = require('./helpers');

const AGENTS = { douglas: 'town-hall', prudence: 'planning', nigel: 'code', rupert: 'money', pippa: 'people', sterling: 'risk', ambrose: 'learning' };
const CHECKED = ['looked'];
const must = (result) => {
  assert.equal(result.ok, true, JSON.stringify(result.refused || result));
  return result;
};

// A town where all seven can work: open, with money for the town, every district and every agent.
function workingTown(t) {
  const place = townWithFiles(t);
  must(operateOn(place, 'budget', { scope: 'town', id: null, amount: 20 }));
  for (const [agent, district] of Object.entries(AGENTS)) {
    must(operateOn(place, 'budget', { scope: 'district', id: district, amount: 2 }));
    must(operateOn(place, 'budget', { scope: 'agent', id: agent, amount: 1 }));
  }
  must(operateOn(place, 'trigger-add', { id: 'project', fields: { source: 'owner', type: 'project', kind: 'intake', agent: 'douglas', pass: ['sentence'] } }));
  must(operateOn(place, 'open', {}));
  return place;
}
const sentence = (place, key, text = 'Give the town a page that shows what each agent did today.') => must(takeEvent({
  townDir: place.dir, dataDir: place.data, event: { source: 'owner', type: 'project', key, payload: { sentence: text } }, now: NOW,
})).jobs[0];
const next = (place, body, extra = {}) => startNext({ townDir: place.dir, dataDir: place.data, body, now: NOW, ...extra });
const done = (handOvers = [], result = {}) => ({ outcome: 'result', result, checked: CHECKED, hand_overs: handOvers });

function dataOf(place) {
  const db = openData(place.data);
  try {
    return {
      jobs: db.prepare('SELECT * FROM jobs ORDER BY id').all(),
      runs: db.prepare('SELECT * FROM runs ORDER BY id').all(),
      timeline: db.prepare('SELECT * FROM timeline ORDER BY id').all(),
    };
  } finally {
    db.close();
  }
}
// Works the town until nothing more starts; returns who did what, in order.
async function workThrough(place, body) {
  const order = [];
  for (let n = 0; n < 30; n += 1) {
    const result = must(await next(place, body));
    if (!result.started) break;
    order.push(`${result.started.agent}:${result.started.kind}`);
  }
  return order;
}

// ---------- the scripted project ----------

test('a scripted project goes from the sentence to the lead, a specialist, a checker and the lead\'s last check', async (t) => {
  const place = workingTown(t);
  const first = sentence(place, 'page-of-today');
  const before = everything(place);
  const body = standIn({
    intake: (call) => done([{ to: 'nigel', kind: 'build_slice', payload: { plan: `build: ${call.job.payload.sentence}` } }]),
    build_slice: () => done([{ to: 'rupert', kind: 'check_cost', payload: { built: 'the page' } }], { built: 'the page' }),
    check_cost: () => done([{ to: 'douglas', kind: 'last_check', payload: { cost: 'within budget' } }], { verdict: 'within budget' }),
    last_check: () => done([], { verdict: 'fits what was asked' }),
  });

  assert.deepEqual(await workThrough(place, body), ['douglas:intake', 'nigel:build_slice', 'rupert:check_cost', 'douglas:last_check']);

  const { jobs, runs, timeline } = dataOf(place);
  assert.deepEqual(jobs.map((j) => [j.id, j.agent, j.kind, j.status, j.parent_job, j.maker, j.project]), [
    [first.id, 'douglas', 'intake', 'done', null, null, 'owner:page-of-today'],
    [2, 'nigel', 'build_slice', 'done', 1, 'douglas', 'owner:page-of-today'],
    [3, 'rupert', 'check_cost', 'done', 2, 'nigel', 'owner:page-of-today'],
    [4, 'douglas', 'last_check', 'done', 3, 'nigel', 'owner:page-of-today'],
  ]);
  assert.deepEqual(runs.map((r) => [r.agent, r.outcome]), [['douglas', 'result'], ['nigel', 'result'], ['rupert', 'result'], ['douglas', 'result']]);
  // The checker is never the maker, at every check in the chain.
  for (const job of jobs.filter((j) => isCheckKind(j.kind))) assert.notEqual(job.agent, job.maker, `${job.kind} of ${job.maker}'s work`);
  // Each job is pinned to its agent as it was when the job was made, and carries only what was handed.
  assert.deepEqual(jobs.map((j) => j.agent_version), [2, 2, 2, 2]);
  assert.deepEqual(JSON.parse(jobs[1].payload_json), { plan: 'build: Give the town a page that shows what each agent did today.' });
  assert.deepEqual(body.calls.map((c) => c.agent), ['douglas', 'nigel', 'rupert', 'douglas']);
  assert.ok(body.calls.filter((c) => c.agent === 'douglas').every((c) => !c.tools.includes('write_files') && !c.tools.includes('run_commands')), 'the lead held no acting tool');
  assert.ok(body.calls.find((c) => c.agent === 'nigel').tools.includes('write_files'));
  assert.deepEqual(timeline.filter((l) => l.kind === 'hand_over').map((l) => l.text), [
    'douglas handed build_slice to nigel (job 2, out of job 1)',
    'nigel handed check_cost to rupert (job 3, out of job 2)',
    'rupert handed last_check to douglas (job 4, out of job 3)',
  ]);
  assert.deepEqual(everything(place), before, 'a whole project changes no file of the town');
});

test('through the lead the maker stays who it was: the lead cannot send a check back to the one who made the work', async (t) => {
  const place = workingTown(t);
  sentence(place, 'p1');
  const body = standIn({
    intake: () => done([{ to: 'nigel', kind: 'build_slice' }]),
    build_slice: () => done([{ to: 'douglas', kind: 'hand_out', payload: { built: 'the page' } }]),
    hand_out: () => done([{ to: 'nigel', kind: 'check_feasibility' }, { to: 'rupert', kind: 'check_cost' }]),
    unstick: () => done(),
    check_cost: () => done(),
  });
  const order = await workThrough(place, body);
  assert.deepEqual(order, ['douglas:intake', 'nigel:build_slice', 'douglas:hand_out', 'douglas:unstick', 'rupert:check_cost']);

  const { jobs, timeline } = dataOf(place);
  assert.deepEqual(jobs.map((j) => [j.agent, j.kind, j.maker]), [
    ['douglas', 'intake', null], ['nigel', 'build_slice', 'douglas'], ['douglas', 'hand_out', 'nigel'],
    ['douglas', 'unstick', 'nigel'], ['rupert', 'check_cost', 'nigel'],
  ]);
  assert.equal(jobs.some((j) => j.agent === 'nigel' && j.kind === 'check_feasibility'), false, 'no check job was made for the maker');
  assert.deepEqual(JSON.parse(jobs[3].payload_json), {
    refused_hand_over: { from: 'douglas', to: 'nigel', kind: 'check_feasibility' },
    reason: 'nigel made this work, and the checker is never the maker',
  });
  assert.match(timeline.find((l) => l.kind === 'hand_over_refused').text, /refused: nigel made this work, and the checker is never the maker\. It went to douglas to sort out \(job 4\)/);
});

// ---------- hand-overs that are refused ----------

test('a checker can be asked to check the same work again, and is still never handed the check of what it wrote', async (t) => {
  // What the first real project showed (docs/adr/0025): the checker said "I cannot check this
  // yet", the lead sorted it out and asked the same checker again, and the engine refused,
  // because it had written the checker down as the maker.
  const place = workingTown(t);
  sentence(place, 'p1');
  const body = standIn({
    intake: () => done([{ to: 'pippa', kind: 'draft_post' }]),
    draft_post: () => done([{ to: 'douglas', kind: 'hand_out' }]),
    hand_out: () => done([{ to: 'ambrose', kind: 'check_facts' }]),
    check_facts: (call) => done(call.job.payload.again ? [{ to: 'douglas', kind: 'last_check' }] : [{ to: 'douglas', kind: 'unstick' }]),
    unstick: () => done([{ to: 'ambrose', kind: 'check_facts', payload: { again: true } }, { to: 'pippa', kind: 'check_reception' }]),
    last_check: () => done(),
  });
  const order = await workThrough(place, body);
  assert.deepEqual(order, ['douglas:intake', 'pippa:draft_post', 'douglas:hand_out', 'ambrose:check_facts', 'douglas:unstick', 'ambrose:check_facts', 'douglas:last_check']);
  const { jobs, timeline } = dataOf(place);
  assert.ok(jobs.filter((j) => j.id > 1 && j.kind !== 'unstick').every((j) => j.maker === (j.kind === 'draft_post' ? 'douglas' : 'pippa')), 'the work stayed Pippa\'s all the way');
  assert.equal(jobs.filter((j) => j.agent === 'ambrose' && j.kind === 'check_facts').length, 2, 'the same checker checked twice');
  assert.equal(jobs.some((j) => j.agent === 'pippa' && j.kind === 'check_reception'), false, 'the writer was not handed a check of her own work');
  assert.match(timeline.find((l) => l.kind === 'hand_over_refused').text, /pippa made this work, and the checker is never the maker/);
});

test('a hand-over with no road is refused: the giver may be set up for it, the road decides', () => {
  // The check refuses a town where an agent is set up to hand work along a closed road, so on disk
  // this cannot be. The hand-over is judged all the same, in case a town is changed while a job runs.
  const town = sampleTown();
  const spec = { to: 'rupert', kind: 'check_cost' };
  const ask = () => judgeHandOver({ town, giver: recordOf(town, 'nigel'), parentJob: { maker: 'douglas' }, spec });
  assert.deepEqual([ask().ok, ask().maker], [true, 'nigel']);
  town.roads = town.roads.map((road) => (road.from === 'code' && road.to === 'money' ? { ...road, open: false } : road));
  assert.deepEqual(ask(), { ok: false, reason: 'there is no open road from code to money' });
  town.roads = town.roads.filter((road) => !(road.from === 'code' && road.to === 'money'));
  assert.equal(ask().reason, 'there is no open road from code to money');
});

test('a hand-over that may not be is refused and reaches the lead; one that may goes through', async (t) => {
  const place = workingTown(t);
  sentence(place, 'p1');
  const asked = [
    { to: 'sterling', kind: 'check_risk' }, // Nigel is not set up to hand work to Sterling
    { to: 'pippa', kind: 'build_slice' }, // Pippa does not hold that kind of job
    { to: 'pippa', kind: 'delete' }, // never a job
    { to: 'pippa', kind: 'water_the_plants' }, // not a kind at all
    { to: 'nobody', kind: 'research' },
    { to: 'nigel', kind: 'research' }, // to itself
    { kind: 'research' },
    'do it',
    { to: 'pippa', kind: 'draft_post', payload: 'now' },
    { to: 'pippa', kind: 'draft_post', payload: { about: 'the page' } }, // this one may be
  ];
  const body = standIn({ intake: () => done([{ to: 'nigel', kind: 'build_slice' }]), build_slice: () => done(asked), unstick: () => done(), draft_post: () => done() });

  must(await next(place, body));
  const built = must(await next(place, body));
  assert.deepEqual(built.handed, [{ job: 12, to: 'pippa', kind: 'draft_post' }]);
  assert.deepEqual(built.refusedHandOvers.map((r) => r.reason), [
    'nigel is not set up to hand work to sterling',
    'pippa does not hold the kind of job "build_slice"',
    '"delete" is never a job: the engine does not do it for anyone',
    '"water_the_plants" is not in the engine\'s table of job kinds',
    'there is no agent "nobody" in this town',
    'an agent cannot hand work to itself',
    'a hand-over names who it goes to and the kind of job',
    'a hand-over names who it goes to and the kind of job',
    'what a hand-over carries must be given by name',
  ]);
  const { jobs } = dataOf(place);
  const sortOut = jobs.filter((j) => j.kind === 'unstick');
  assert.equal(sortOut.length, 9, 'every refused hand-over reached the lead');
  assert.ok(sortOut.every((j) => j.agent === 'douglas' && j.parent_job === 2 && j.project === 'owner:p1' && j.priority === 3));
  assert.deepEqual(JSON.parse(sortOut[0].payload_json), { refused_hand_over: { from: 'nigel', to: 'sterling', kind: 'check_risk' }, reason: 'nigel is not set up to hand work to sterling' });
  assert.equal(jobs.filter((j) => j.kind === 'check_cost' || j.kind === 'check_risk').length, 0);
});

test('a refused hand-over out of the lead\'s own sorting job is written down and does not loop', async (t) => {
  const place = workingTown(t);
  sentence(place, 'p1');
  const body = standIn({
    intake: () => done([{ to: 'nobody', kind: 'research' }]),
    unstick: () => done([{ to: 'nobody', kind: 'research' }]),
  });
  assert.deepEqual(await workThrough(place, body), ['douglas:intake', 'douglas:unstick']);
  const { jobs, timeline } = dataOf(place);
  assert.equal(jobs.length, 2);
  assert.equal(timeline.filter((l) => l.kind === 'hand_over_refused').length, 2);
  // It cannot go back to the lead, and it is not dropped: it is one question for the owner.
  const db = openData(place.data);
  t.after(() => db.close());
  const questions = db.prepare('SELECT * FROM questions ORDER BY id').all();
  assert.equal(questions.length, 1, 'the first refusal went to the lead, the second to the owner');
  assert.deepEqual([questions[0].job_id, questions[0].agent, questions[0].status], [2, 'douglas', 'open']);
  assert.equal(questions[0].text, 'In job 2 (unstick), douglas asked to hand on research for nobody, and it was refused: there is no agent "nobody" in this town. Nobody is left to sort it out. What should happen to that piece of work?');
  assert.equal(timeline.filter((l) => l.kind === 'question').length, 1);
});

test('only a run that ran hands work on, at most ten of them, and a retired or draft agent takes none', async (t) => {
  const place = workingTown(t);
  sentence(place, 'p1');
  const failing = standIn({ intake: { outcome: 'failed', error: 'no', hand_overs: [{ to: 'nigel', kind: 'build_slice' }] } });
  must(await next(place, failing));
  assert.equal(dataOf(place).jobs.length, 1, 'a failed run hands nothing on');

  const many = standIn({ intake: () => done(Array.from({ length: 12 }, () => ({ to: 'nigel', kind: 'research' }))) });
  const result = must(await next(place, many, { now: new Date(new Date(NOW).getTime() + 61 * 1000).toISOString() }));
  assert.equal(result.handed.length, 10);
  assert.match(dataOf(place).timeline.at(-1).text, /asked for 12 hand-overs; only the first 10 were looked at/);

  const town = sampleTown();
  const giver = recordOf(town, 'douglas');
  for (const status of ['retired', 'draft']) {
    recordOf(town, 'ambrose').status = status;
    assert.match(judgeHandOver({ town, giver, parentJob: { maker: null }, spec: { to: 'ambrose', kind: 'explain' } }).reason, /takes no work/);
  }
  recordOf(town, 'ambrose').status = 'paused';
  assert.equal(judgeHandOver({ town, giver, parentJob: { maker: null }, spec: { to: 'ambrose', kind: 'explain' } }).ok, true, 'a paused agent\'s job is made and waits');
});

test('a hand-over carries a name for the thing, not the thing: too much is refused', () => {
  const town = sampleTown();
  const ask = (payload) => judgeHandOver({ town, giver: recordOf(town, 'nigel'), parentJob: { maker: 'douglas' }, spec: { to: 'rupert', kind: 'check_cost', payload } });
  assert.equal(ask({ note: 'x'.repeat(1000) }).ok, true);
  assert.match(ask({ note: 'x'.repeat(70 * 1024) }).reason, /may be at most 65536 bytes/);
  const loop = {};
  loop.self = loop;
  assert.equal(ask(loop).reason, 'what a hand-over carries must be plain data');
});

test('who the maker is, who the lead is, and which kinds are a check', () => {
  const town = sampleTown();
  assert.equal(leadOf(town).id, 'douglas');
  assert.equal(makerFor(recordOf(town, 'nigel'), { maker: 'douglas' }), 'nigel');
  assert.equal(makerFor(recordOf(town, 'douglas'), { maker: 'nigel' }), 'nigel');
  assert.equal(makerFor(recordOf(town, 'douglas'), { maker: null }), 'douglas');
  // A checker hands back a verdict on somebody else's work: it does not become the maker.
  assert.equal(makerFor(recordOf(town, 'ambrose'), { kind: 'check_facts', maker: 'pippa' }), 'pippa');
  assert.equal(makerFor(recordOf(town, 'ambrose'), { kind: 'explain', maker: 'douglas' }), 'ambrose');
  assert.equal(makerFor(recordOf(town, 'ambrose'), { kind: 'check_facts', maker: null }), 'ambrose');
  for (const kind of ['check_cost', 'check_dates', 'last_check', 'code_review', 'voice_check']) assert.equal(isCheckKind(kind), true, kind);
  for (const kind of ['build_slice', 'research', 'intake', undefined]) assert.equal(isCheckKind(kind), false, String(kind));
  recordOf(town, 'douglas').status = 'retired';
  assert.equal(leadOf(town), null);
});

// ---------- the lead ----------

test('the lead cannot be given a tool that edits or runs, whatever its record says', () => {
  const town = loadTown(path.join(__dirname, '..', 'sample-town'));
  town.settings = { ...town.settings, switch: 'open', budget_per_day: 10 };
  town.districts = town.districts.map((d) => ({ ...d, budget_per_day: 5 }));
  const douglas = town.agents.find((entry) => entry.record.id === 'douglas').record;
  douglas.budget_per_day = 1;
  douglas.tools = ['read', 'search', 'write_files', 'run_commands'];
  const verdict = judge({ town, job: { agent: 'douglas', kind: 'intake' }, pinned: { record: structuredClone(douglas) }, spent: {}, at: new Date(NOW) });
  assert.deepEqual([verdict.start, verdict.tools], [true, ['read', 'search']]);
});

// ---------- one after another, and never too many ----------

test('agents start one after another, and the town works on no more jobs at once than its cap', async (t) => {
  const place = workingTown(t);
  sentence(place, 'p1');
  const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
  const slow = (handOvers) => async () => { await sleep(300); return done(handOvers); };
  must(await next(place, standIn({ intake: () => done([{ to: 'nigel', kind: 'research' }, { to: 'rupert', kind: 'research' }, { to: 'pippa', kind: 'research' }, { to: 'sterling', kind: 'research' }]) })));

  // Three workers start, one call after another; the fourth finds the town full.
  const body = standIn({ research: slow([]) });
  const working = [];
  for (const worker of ['worker-1', 'worker-2', 'worker-3']) working.push(next(place, body, { worker }));
  await sleep(50);
  assert.deepEqual(dataOf(place).jobs.filter((j) => j.status === 'running').map((j) => j.agent), ['nigel', 'rupert', 'pippa']);
  const fourth = must(await next(place, body, { worker: 'worker-4' }));
  assert.equal(fourth.started, null);
  assert.equal(fourth.full, '3 job(s) are being worked on, and this town works on at most 3 at once');
  assert.equal(body.calls.length, 3);

  const finished = await Promise.all(working);
  assert.deepEqual(finished.map((r) => r.started.outcome), ['result', 'result', 'result']);
  assert.equal(must(await next(place, body, { worker: 'worker-4' })).started.agent, 'sterling', 'with room again, the next one starts');
});

test('the cap is the town\'s own setting when it has one', async (t) => {
  const place = workingTown(t);
  const fs = require('node:fs');
  const file = path.join(place.dir, 'town.json');
  const settings = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({ ...settings, limits: { ...settings.limits, max_running: 1 } }, null, 2));
  sentence(place, 'p1');
  sentence(place, 'p2');
  must(operateOn(place, 'trigger-add', { id: 'mail2', fields: { source: 'mail', type: 'urgent', kind: 'triage_email', agent: 'prudence' } }));
  must(takeEvent({ townDir: place.dir, dataDir: place.data, event: { source: 'mail', type: 'urgent', key: 'm1' }, now: NOW }));
  const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
  const body = standIn({ intake: async () => { await sleep(200); return done(); }, triage_email: () => done() });
  const first = next(place, body);
  await sleep(40);
  assert.match(must(await next(place, body, { worker: 'worker-2' })).full, /at most 1 at once/);
  must(await first);

  fs.writeFileSync(file, JSON.stringify({ ...settings, limits: { ...settings.limits, max_running: 0 } }, null, 2));
  assert.equal((await next(place, body)).ok, false, 'a cap that is not a whole number from 1 is refused by the town\'s own check');
});
