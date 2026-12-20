'use strict';
// Stuck work: a run that takes too long is stopped, a job is tried a set number of times and then
// given up and reported once, a silent worker is noticed by the supervisor's look, an item late
// twice becomes one question, and work that waits for nobody reaches the lead.
// The stand-in is a function inside this program: no Claude and no other program is started.

const test = require('node:test');
const assert = require('node:assert/strict');
const { startNext } = require('../src/worker');
const { standIn } = require('../src/stand-in');
const { supervise, PILE } = require('../src/supervisor');
const { lookAfter } = require('../src/watchdog');
const { maxMinutesOf, maxTriesOf, DEFAULT_MAX_MINUTES, DEFAULT_MAX_TRIES } = require('../src/limits');
const { createQueue } = require('../src/jobs');
const { createRuns } = require('../src/runs');
const { takeEvent } = require('../src/events');
const { openData } = require('../src/data-folder');
const { openDb } = require('../src/store');
const { NOW, townWithFiles, operateOn, everything, editRecord, run, variants } = require('./helpers');

const START = Date.parse(NOW);
const later = (minutes) => new Date(START + minutes * 60 * 1000).toISOString();
const must = (result) => {
  assert.equal(result.ok, true, JSON.stringify(result.refused || result));
  return result;
};
const DONE = { outcome: 'result', result: {}, checked: ['looked'] };
const never = () => new Promise(() => {});

function openTown(t) {
  const place = townWithFiles(t);
  must(operateOn(place, 'budget', { scope: 'town', id: null, amount: 10 }));
  must(operateOn(place, 'budget', { scope: 'district', id: 'planning', amount: 4 }));
  must(operateOn(place, 'budget', { scope: 'agent', id: 'prudence', amount: 2 }));
  must(operateOn(place, 'open', {}));
  return place;
}
const event = (place, source, type, key, now = NOW) => must(takeEvent({ townDir: place.dir, dataDir: place.data, event: { source, type, key, payload: { id: key } }, now })).jobs[0];
const mail = (place, key) => event(place, 'mail', 'new', key);
const next = (place, body, extra = {}) => startNext({ townDir: place.dir, dataDir: place.data, body, now: NOW, ...extra });
const look = (place, minutes) => must(supervise({ townDir: place.dir, dataDir: place.data, now: later(minutes) }));

function dataOf(place) {
  const db = openData(place.data);
  try {
    const all = (table) => db.prepare(`SELECT * FROM ${table} ORDER BY id`).all();
    return { jobs: all('jobs'), runs: all('runs'), timeline: all('timeline'), questions: all('questions') };
  } finally {
    db.close();
  }
}
// With the town's data open at one moment: for playing a worker in another program.
function withData(place, minutes, fn) {
  const db = openData(place.data);
  const clock = () => START + minutes * 60 * 1000;
  try {
    return fn({ db, queue: createQueue(db, { now: clock }), runs: createRuns(db, { now: clock }) });
  } finally {
    db.close();
  }
}
// A worker in another program takes the job, keeps renewing its hold, and never reports.
const hang = (place, jobId) => withData(place, 0, ({ queue, runs }) => {
  assert.ok(queue.take(jobId, 'hung-worker', { leaseMs: 24 * 60 * 60 * 1000 }));
  return runs.open(jobId, 'hung-worker');
});

// ---------- the plan's proof ----------

test('a stand-in that never finishes is stopped at its limit, tried three times, given up, and reported once', async (t) => {
  const place = openTown(t);
  const job = mail(place, 'm1');
  const before = everything(place);
  const signals = [];
  const body = standIn({ triage_email: (call) => { signals.push(call.signal); return never(); } });

  for (const minutes of [0, 2, 10]) {
    const result = must(await next(place, body, { now: later(minutes), maxRunMs: 30 }));
    assert.equal(result.started.outcome, 'failed');
  }
  assert.equal(signals.length, 3);
  assert.ok(signals.every((signal) => signal.aborted), 'each run was told to stop');
  let data = dataOf(place);
  assert.deepEqual([data.jobs[0].status, data.jobs[0].attempts], ['dead', 3]);
  assert.deepEqual(data.runs.map((r) => [r.attempt, r.outcome]), [[1, 'failed'], [2, 'failed'], [3, 'failed']]);
  assert.match(data.runs[0].error, /took longer than its limit of 30 ms and was stopped/);
  assert.equal(must(await next(place, body, { now: later(60) })).started, null, 'a job that was given up is not started again');

  const first = look(place, 61);
  assert.deepEqual(first.gaveUp, [{ job: job.id, agent: 'prudence', kind: 'triage_email', tries: 3 }]);
  assert.equal(first.told.length, 1);
  assert.deepEqual([first.stuck, first.late, first.questions], [[], [], []]);
  const second = look(place, 62);
  assert.deepEqual([second.gaveUp, second.told, second.questions], [[], [], []], 'it is reported once');

  data = dataOf(place);
  assert.equal(data.timeline.filter((l) => l.kind === 'gave_up').length, 1);
  assert.match(data.timeline.find((l) => l.kind === 'gave_up').text, /job 1 \(triage_email for prudence\) was tried 3 time\(s\) and is given up/);
  assert.equal(data.jobs.length, 2);
  const told = data.jobs[1];
  assert.deepEqual([told.agent, told.kind, told.status, told.parent_job, told.priority, told.project], ['douglas', 'unstick', 'queued', job.id, 3, 'mail:m1']);
  assert.deepEqual(JSON.parse(told.payload_json).stuck, { job: job.id, agent: 'prudence', kind: 'triage_email' });
  assert.deepEqual(everything(place), before, 'none of it changes a file of the town');
});

test('a worker that hangs without dying is noticed by the supervisor: its job is taken away once and tried again', async (t) => {
  const place = openTown(t);
  const job = mail(place, 'm1');
  const runId = hang(place, job.id);

  // The watchdog only finds a worker that died. This one still holds its job.
  const watched = must(lookAfter({ townDir: place.dir, dataDir: place.data, now: later(DEFAULT_MAX_MINUTES + 2) }));
  assert.deepEqual([watched.requeued, watched.dead, watched.closed, watched.alive], [0, 0, 0, 1]);

  assert.deepEqual(look(place, DEFAULT_MAX_MINUTES).stuck, [], 'within its limit, and a minute of grace, it is left alone');
  const seen = look(place, DEFAULT_MAX_MINUTES + 2);
  assert.deepEqual(seen.stuck, [{ job: job.id, run: runId, agent: 'prudence', kind: 'triage_email', jobNow: 'queued' }]);
  assert.equal(seen.alive, 0);
  assert.deepEqual(look(place, DEFAULT_MAX_MINUTES + 3).stuck, []);

  const { jobs, runs, timeline } = dataOf(place);
  assert.deepEqual([jobs[0].status, jobs[0].attempts, jobs[0].worker], ['queued', 1, null]);
  assert.equal(runs[0].outcome, 'failed');
  assert.match(runs[0].error, /no report after 32 minutes \(the limit is 30\); the supervisor took the job away/);
  assert.equal(timeline.filter((l) => l.kind === 'stuck').length, 1);

  // What the hung worker says afterwards is not used, and the job runs again as a second try.
  withData(place, 33, ({ runs: theirs }) => assert.throws(() => theirs.close(runId, DONE), /already closed/));
  const again = must(await next(place, standIn({ triage_email: DONE }), { now: later(40) }));
  assert.deepEqual([again.started.outcome, again.started.jobNow], ['result', 'done']);
  assert.deepEqual(dataOf(place).runs.map((r) => [r.attempt, r.outcome]), [[1, 'failed'], [2, 'result']]);
});

test('a slow worker whose job the supervisor took away reports too late, and its report is not used', async (t) => {
  const place = openTown(t);
  mail(place, 'm1');
  const slow = standIn({ triage_email: async () => { await new Promise((resolve) => { setTimeout(resolve, 200); }); return DONE; } });
  // A long hold: this worker is alive and keeps its job, so only the supervisor can take it.
  const working = next(place, slow, { leaseMs: 24 * 60 * 60 * 1000 });
  await new Promise((resolve) => { setTimeout(resolve, 40); });
  assert.equal(look(place, DEFAULT_MAX_MINUTES + 2).stuck.length, 1);
  const result = must(await working);
  assert.equal(result.started.lost, true);
  const { jobs, runs } = dataOf(place);
  assert.deepEqual([jobs[0].status, jobs[0].attempts, runs.length, runs[0].outcome], ['queued', 1, 1, 'failed']);
});

// ---------- the limits are the agent's own ----------

test('how long a run may take and how often a job is tried come from the agent\'s record', (t) => {
  assert.equal(maxMinutesOf({ limits: { max_minutes: null } }), DEFAULT_MAX_MINUTES);
  assert.equal(maxMinutesOf(null), DEFAULT_MAX_MINUTES);
  assert.equal(maxMinutesOf({ limits: { max_minutes: 10 } }), 10);
  assert.equal(maxMinutesOf({ limits: { max_minutes: 10 } }, { limits: { max_minutes: 5 } }), 5);
  assert.equal(maxMinutesOf({ limits: { max_minutes: 5 } }, { limits: { max_minutes: 10 } }), 5, 'the pin never widens the limit');
  assert.equal(maxMinutesOf({ limits: { max_minutes: 0 } }), DEFAULT_MAX_MINUTES, 'no run is without a limit');
  assert.equal(maxTriesOf({ limits: { max_tries: null } }), DEFAULT_MAX_TRIES);
  assert.equal(maxTriesOf({ limits: { max_tries: 2 } }), 2);

  const place = openTown(t);
  must(operateOn(place, 'edit', { id: 'prudence', fields: { limits: { max_turns: null, max_tries: 2, max_minutes: 5 } } }));
  const job = mail(place, 'm1');
  assert.equal(dataOf(place).jobs[0].max_attempts, 2);
  hang(place, job.id);
  assert.deepEqual(look(place, 5).stuck, []);
  assert.equal(look(place, 7).stuck.length, 1, 'with a limit of five minutes it is taken away after six');
});

test('a job handed on is tried as often as the agent it goes to allows', async (t) => {
  const place = openTown(t);
  for (const [scope, id] of [['district', 'town-hall'], ['agent', 'douglas']]) must(operateOn(place, 'budget', { scope, id, amount: 1 }));
  must(operateOn(place, 'edit', { id: 'nigel', fields: { limits: { max_turns: null, max_tries: 1, max_minutes: null } } }));
  must(operateOn(place, 'trigger-add', { id: 'project', fields: { source: 'owner', type: 'project', kind: 'intake', agent: 'douglas' } }));
  event(place, 'owner', 'project', 'p1');
  must(await next(place, standIn({ intake: { ...DONE, hand_overs: [{ to: 'nigel', kind: 'research' }] } })));
  assert.deepEqual(dataOf(place).jobs.map((j) => [j.agent, j.max_attempts]), [['douglas', 3], ['nigel', 1]]);
});

// ---------- late twice, one question ----------

test('a job late twice becomes one question for the owner, and is never asked about again', (t) => {
  const place = openTown(t);
  must(operateOn(place, 'trigger-add', { id: 'chase', fields: { source: 'owner', type: 'chase', kind: 'triage_email', agent: 'prudence', due_in_minutes: 5 } }));
  const job = event(place, 'owner', 'chase', 'c1');

  assert.deepEqual(look(place, 4).late, [], 'not late yet');
  const first = look(place, 10);
  assert.deepEqual(first.late, [{ job: job.id, agent: 'prudence', kind: 'triage_email', times: 1 }]);
  assert.deepEqual(first.questions, []);
  assert.deepEqual(look(place, 30).late, [], 'the second note waits an hour after the first');
  const second = look(place, 75);
  assert.deepEqual(second.late, [{ job: job.id, agent: 'prudence', kind: 'triage_email', times: 2 }]);
  assert.equal(second.questions.length, 1);
  assert.equal(second.questions[0].key, `late:${job.id}`);
  const third = look(place, 300);
  assert.deepEqual([third.late, third.questions], [[], []]);

  const { questions, timeline, jobs } = dataOf(place);
  assert.equal(questions.length, 1);
  assert.deepEqual([questions[0].status, questions[0].job_id, questions[0].agent], ['open', job.id, 'prudence']);
  assert.match(questions[0].text, /Job 1 \(triage_email for prudence\) is late for the second time, by 70 minute\(s\), and is queued/);
  assert.equal(timeline.filter((l) => l.kind === 'late').length, 2);
  assert.equal(jobs[0].status, 'queued', 'the job itself is not touched');
});

test('a job that was done in time, or done after one note, is never asked about', async (t) => {
  const place = openTown(t);
  must(operateOn(place, 'trigger-add', { id: 'chase', fields: { source: 'owner', type: 'chase', kind: 'triage_email', agent: 'prudence', due_in_minutes: 5 } }));
  event(place, 'owner', 'chase', 'c1');
  assert.equal(look(place, 10).late.length, 1);
  must(await next(place, standIn({ triage_email: DONE }), { now: later(11) }));
  assert.deepEqual(look(place, 100).late, []);
  assert.equal(dataOf(place).questions.length, 0);
});

// ---------- work that waits for nobody ----------

test('the lead is told once when a paused agent has work that could be done; a paused lead goes to the owner', (t) => {
  const place = openTown(t);
  must(operateOn(place, 'pause', { id: 'prudence' }));
  mail(place, 'm1');
  mail(place, 'm2');
  const first = look(place, 1);
  assert.equal(first.told.length, 1);
  assert.match(first.told[0].text, /^prudence is paused and has 2 job\(s\) waiting that could be done now$/);
  assert.deepEqual(look(place, 2).told, []);
  const toldJob = dataOf(place).jobs.at(-1);
  assert.deepEqual([toldJob.agent, toldJob.kind, toldJob.maker], ['douglas', 'unstick', 'prudence']);

  // Resumed and paused again is a new pause: the lead is told again.
  must(operateOn(place, 'resume', { id: 'prudence' }));
  must(operateOn(place, 'pause', { id: 'prudence' }));
  assert.equal(look(place, 3).told.length, 1);

  // The lead itself paused, with its own work waiting: nobody is above it but the owner.
  must(operateOn(place, 'pause', { id: 'douglas' }));
  const asked = look(place, 4);
  assert.deepEqual(asked.told, []);
  assert.equal(asked.questions.length, 1);
  assert.match(asked.questions[0].text, /^douglas is paused and has 2 job\(s\) waiting/);
  assert.deepEqual(look(place, 5).questions, []);
});

test('a retired agent\'s waiting job reaches the lead, once, and stays on record', (t) => {
  const place = openTown(t);
  must(operateOn(place, 'trigger-add', { id: 'learn', fields: { source: 'owner', type: 'learn', kind: 'explain', agent: 'ambrose' } }));
  const job = event(place, 'owner', 'learn', 'l1');
  must(operateOn(place, 'trigger-close', { id: 'learn' }));
  variants.retired(place.dir);

  const first = look(place, 1);
  assert.equal(first.told.length, 1);
  assert.match(first.told[0].text, /^job 1 \(explain\) waits for ambrose, who is retired and will never take it$/);
  assert.deepEqual(look(place, 2).told, []);
  const { jobs } = dataOf(place);
  assert.deepEqual([jobs[0].id, jobs[0].agent, jobs[0].status], [job.id, 'ambrose', 'queued'], 'nothing is deleted or moved');
  assert.deepEqual([jobs[1].agent, jobs[1].kind, jobs[1].parent_job], ['douglas', 'unstick', job.id]);
});

test('when more than ten things wait for the lead to sort out, the owner is asked once a day', (t) => {
  const place = openTown(t);
  withData(place, 0, ({ queue }) => {
    for (let n = 0; n <= PILE; n += 1) queue.enqueue({ agent: 'douglas', kind: 'unstick', agentVersion: 2, idemKey: `test:${n}` });
  });
  const first = look(place, 1);
  assert.equal(first.questions.length, 1);
  assert.match(first.questions[0].text, /^11 things wait for douglas to sort out, more than 10\./);
  assert.deepEqual(look(place, 2).questions, []);
  assert.equal(look(place, 24 * 60).questions.length, 1, 'a new day, and the pile is still there');
});

test('the lead\'s own sorting job that is given up goes to the owner, not back to the lead', (t) => {
  const place = openTown(t);
  const id = withData(place, 0, ({ queue }) => {
    const made = queue.enqueue({ agent: 'douglas', kind: 'unstick', agentVersion: 2, maxAttempts: 1 });
    queue.take(made.id, 'worker-1');
    assert.equal(queue.fail(made.id, 'could not sort it out'), 'dead');
    return made.id;
  });
  const seen = look(place, 1);
  assert.deepEqual(seen.gaveUp, [{ job: id, agent: 'douglas', kind: 'unstick', tries: 1 }]);
  assert.deepEqual(seen.told, []);
  assert.equal(seen.questions.length, 1);
  assert.equal(dataOf(place).jobs.length, 1);
  assert.deepEqual(look(place, 2).questions, []);
});

// ---------- what the look never does ----------

test('the supervisor starts nothing, and refuses a town it cannot read', (t) => {
  const place = openTown(t);
  mail(place, 'm1');
  const seen = look(place, 1);
  assert.deepEqual([seen.stuck, seen.gaveUp, seen.late, seen.told, seen.questions, seen.alive], [[], [], [], [], [], 0]);
  const { jobs, runs } = dataOf(place);
  assert.deepEqual([jobs.length, jobs[0].status, runs.length], [1, 'queued', 0]);

  assert.throws(() => supervise({ townDir: place.dir, dataDir: place.data }), /needs the time/);
  assert.equal(supervise({ townDir: place.dir, dataDir: place.dir, now: NOW }).refused[0].rule, 'data-folder');
  editRecord(place.dir, 'douglas', (record) => { record.tools.push('run_commands'); });
  assert.equal(supervise({ townDir: place.dir, dataDir: place.data, now: NOW }).refused[0].rule, 'town-refused');
});

test('store: step 6 gives the town its table of questions, one row per thing asked', () => {
  const db = openDb(':memory:');
  assert.deepEqual(db.prepare('PRAGMA table_info(questions)').all().map((column) => column.name).slice(0, 7), ['id', 'ts', 'key', 'job_id', 'agent', 'text', 'status']);
  const ask = db.prepare('INSERT OR IGNORE INTO questions (ts, key, text) VALUES (?, ?, ?)');
  assert.equal(ask.run(1, 'late:1', 'first').changes, 1);
  assert.equal(ask.run(2, 'late:1', 'again').changes, 0);
  db.close();
});

// ---------- the commands ----------

test('the commands: supervise says what it found, questions lists what waits for the owner', async (t) => {
  const place = openTown(t);
  const quiet = await run(['supervise', place.dir, '--data', place.data]);
  assert.equal(quiet.code, 0);
  assert.match(quiet.out, /Nothing is stuck\.\n0 job\(s\) are being worked on now\./);
  assert.match((await run(['questions', place.dir, '--data', place.data])).out, /No question waits for you\./);

  const job = mail(place, 'm1');
  hang(place, job.id);
  withData(place, 0, ({ db }) => db.prepare('UPDATE runs SET started = started - ?').run(40 * 60 * 1000));
  withData(place, 0, ({ queue }) => {
    for (let n = 0; n <= PILE; n += 1) queue.enqueue({ agent: 'douglas', kind: 'unstick', agentVersion: 2, idemKey: `test:${n}` });
  });
  const found = await run(['supervise', place.dir, '--data', place.data]);
  assert.match(found.out, /stuck {5}prudence gave no report on job 1 \(triage_email\) for too long; it was taken away and is now queued/);
  assert.match(found.out, /a question for you: 11 things wait for douglas to sort out/);
  assert.match(found.out, /Nothing was started\./);
  const listed = await run(['questions', place.dir, '--data', place.data]);
  assert.match(listed.out, /#1 .*11 things wait for douglas/);
  assert.match(listed.out, /1 question\(s\) wait for you\./);
});
