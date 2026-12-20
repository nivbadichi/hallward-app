'use strict';
// Parking and answering: a job that needs the owner's yes is parked before it reaches any body,
// the question goes out with its ready answers, only his answer to that very question moves the
// job, and a question that stays open is reminded of a set number of times and then no more.
// The stand-in is a function inside this program: no Claude and no other program is started.

const test = require('node:test');
const assert = require('node:assert/strict');
const { startNext, startJob } = require('../src/worker');
const { standIn } = require('../src/stand-in');
const { judge } = require('../src/guard');
const { supervise } = require('../src/supervisor');
const { askOwner, openQuestions, approvedByOwner, answerQuestion, remindOpen, yesKey, DEFAULT_MAX_REMINDERS, DEFAULT_REMIND_EVERY_MS } = require('../src/questions');
const { createQueue } = require('../src/jobs');
const { takeEvent } = require('../src/events');
const { openData } = require('../src/data-folder');
const { openDb } = require('../src/store');
const { NOW, sampleTown, townWithFiles, operateOn, everything, run } = require('./helpers');

const START = Date.parse(NOW);
const HOUR = 60 * 60 * 1000;
const later = (minutes) => new Date(START + minutes * 60 * 1000).toISOString();
const must = (result) => {
  assert.equal(result.ok, true, JSON.stringify(result.refused || result.reason || result));
  return result;
};
const DONE = { outcome: 'result', result: {}, checked: ['looked'] };

// A town where Pippa can work, with a rule that makes a job only done on the owner's yes
// (posting something), and one that needs no yes (drafting it).
function townWithAsk(t) {
  const place = townWithFiles(t);
  for (const [scope, id, amount] of [['town', null, 10], ['district', 'people', 4], ['agent', 'pippa', 2]]) must(operateOn(place, 'budget', { scope, id, amount }));
  must(operateOn(place, 'trigger-add', { id: 'post', fields: { source: 'owner', type: 'post', kind: 'send_or_post', agent: 'pippa', pass: ['text'] } }));
  must(operateOn(place, 'trigger-add', { id: 'draft', fields: { source: 'owner', type: 'draft', kind: 'draft_post', agent: 'pippa' } }));
  must(operateOn(place, 'open', {}));
  return place;
}
const event = (place, type, key, payload = {}) => must(takeEvent({ townDir: place.dir, dataDir: place.data, event: { source: 'owner', type, key, payload }, now: NOW })).jobs[0];
const next = (place, body, extra = {}) => startNext({ townDir: place.dir, dataDir: place.data, body, now: NOW, ...extra });
function withData(place, fn, at = START) {
  const db = openData(place.data);
  try { return fn(db, () => at); } finally { db.close(); }
}
const dataOf = (place) => withData(place, (db) => ({
  jobs: db.prepare('SELECT * FROM jobs ORDER BY id').all(),
  runs: db.prepare('SELECT * FROM runs ORDER BY id').all(),
  questions: db.prepare('SELECT * FROM questions ORDER BY id').all(),
  timeline: db.prepare('SELECT * FROM timeline ORDER BY id').all(),
}));
const answer = (place, id, words, at = START) => withData(place, (db, now) => answerQuestion(db, { id, answer: words, now }), at);

// ---------- the plan's proof ----------

test('a parked job holds no acting tool: it reaches no body at all until the owner says yes', async (t) => {
  const place = townWithAsk(t);
  const job = event(place, 'post', 'post-1', { text: 'We are open on Friday.' });
  const before = everything(place);
  const body = standIn({ send_or_post: DONE });

  // The town doing what is due, and the owner starting the job himself: neither starts it.
  const looked = must(await next(place, body));
  assert.equal(looked.started, null);
  assert.deepEqual(looked.held, [{ job: job.id, agent: 'pippa', kind: 'send_or_post', hold: 'yes', reason: '"send_or_post" is done only on the owner\'s yes' }]);
  const mine = await startJob({ townDir: place.dir, dataDir: place.data, body, now: NOW, jobId: job.id });
  assert.equal(mine.ok, false, 'a parked job is not waiting in the queue: his own start does not stand in for the yes');
  assert.equal(must(await next(place, body)).started, null);
  assert.equal(body.calls.length, 0, 'no body was called, so no tool of any kind was handed out');

  let data = dataOf(place);
  assert.deepEqual([data.jobs[0].status, data.jobs[0].attempts, data.jobs[0].worker], ['waiting_approval', 0, null]);
  assert.equal(data.questions.length, 1, 'asked once, however often the town looks');
  assert.deepEqual([data.questions[0].key, data.questions[0].kind, data.questions[0].job_id, data.questions[0].agent, data.questions[0].status, data.questions[0].answers_json],
    ['yes:1', 'yes', job.id, 'pippa', 'open', '["yes","no"]']);
  assert.equal(data.questions[0].text, 'pippa is asked to do "send_or_post" (job 1, project owner:post-1). This kind of job is done only on your yes. What came with the job: {"text":"We are open on Friday."} May it be done?');
  assert.deepEqual(data.runs.map((r) => [r.outcome, r.reason]), [['not_run', '"send_or_post" is done only on the owner\'s yes']]);

  // His yes, through the engine. Then the job runs, with the tools the agent's record gives it.
  assert.deepEqual(answer(place, 1, 'Yes'), { ok: true, question: 1, kind: 'yes', answer: 'yes', job: 'queued', jobId: job.id });
  const ran = must(await next(place, body));
  assert.deepEqual([ran.started.kind, ran.started.level, ran.started.tools, ran.started.outcome], ['send_or_post', 'ask', ['read', 'search', 'write_files'], 'result']);
  assert.deepEqual(body.calls.map((c) => c.tools), [['read', 'search', 'write_files']]);
  data = dataOf(place);
  assert.deepEqual([data.jobs[0].status, data.questions[0].status, data.questions[0].answer], ['done', 'answered', 'yes']);
  assert.deepEqual(everything(place), before, 'none of it changes a file of the town');
});

test('an answer to one question does not release another', async (t) => {
  const place = townWithAsk(t);
  const first = event(place, 'post', 'post-1');
  const second = event(place, 'post', 'post-2');
  const body = standIn({ send_or_post: DONE });
  must(await next(place, body));
  let data = dataOf(place);
  assert.deepEqual(data.jobs.map((j) => j.status), ['waiting_approval', 'waiting_approval'], 'one look parks both');
  assert.deepEqual(data.questions.map((q) => [q.id, q.job_id]), [[1, first.id], [2, second.id]]);

  must(answer(place, 2, 'yes'));
  data = dataOf(place);
  assert.deepEqual(data.jobs.map((j) => j.status), ['waiting_approval', 'queued'], 'the first still waits');
  assert.deepEqual(withData(place, (db) => [approvedByOwner(db, first.id), approvedByOwner(db, second.id)]), [false, true]);
  const ran = must(await next(place, body));
  assert.equal(ran.started.job, second.id);
  assert.equal(must(await next(place, body)).started, null);
  assert.deepEqual(body.calls.map((c) => c.job.id), [second.id]);
  assert.deepEqual(dataOf(place).jobs.map((j) => j.status), ['waiting_approval', 'done']);

  // A no ends the job it was asked about, and only that one.
  assert.deepEqual(answer(place, 1, 'no'), { ok: true, question: 1, kind: 'yes', answer: 'no', job: 'failed', jobId: first.id });
  data = dataOf(place);
  assert.deepEqual([data.jobs[0].status, data.jobs[0].error], ['failed', 'the owner said no']);
  assert.equal(must(await next(place, body)).started, null);
  assert.equal(body.calls.length, 1, 'a job he said no to is never done');
});

test('after the set number of reminders none is sent', () => {
  const db = openDb(':memory:');
  let at = START;
  const now = () => at;
  askOwner(db, { ts: START, key: 'late:7', job: null, agent: 'prudence', text: 'A job is late. What now?' });
  const look = () => remindOpen(db, { now });
  const lines = () => db.prepare("SELECT text FROM timeline WHERE kind = 'reminder' ORDER BY id").all().map((l) => l.text);

  assert.deepEqual(look(), { reminded: [], silent: 0 }, 'not before a day has passed');
  at += DEFAULT_REMIND_EVERY_MS;
  assert.deepEqual(look().reminded, [{ id: 1, times: 1, last: false }]);
  assert.deepEqual(look().reminded, [], 'and not twice in one day');
  at += DEFAULT_REMIND_EVERY_MS;
  assert.deepEqual(look().reminded, [{ id: 1, times: 2, last: false }]);
  at += DEFAULT_REMIND_EVERY_MS;
  assert.deepEqual(look().reminded, [{ id: 1, times: 3, last: true }]);
  for (let day = 0; day < 30; day += 1) {
    at += DEFAULT_REMIND_EVERY_MS;
    assert.deepEqual(look(), { reminded: [], silent: 1 }, 'after the last reminder it stays open and is not mentioned again');
  }
  assert.equal(DEFAULT_MAX_REMINDERS, 3);
  assert.equal(lines().length, 3);
  assert.equal(lines()[2], 'reminder 3 of 3: question 1 still waits for the owner: A job is late. What now? (this is the last reminder)');
  assert.equal(openQuestions(db).length, 1, 'the question is still his to answer');

  // An answered question is never reminded of.
  askOwner(db, { ts: at, key: 'late:8', text: 'Another one?' });
  must(answerQuestion(db, { id: 2, answer: 'Drop it.', now }));
  at += 10 * DEFAULT_REMIND_EVERY_MS;
  assert.deepEqual(look(), { reminded: [], silent: 1 });
  // A town may be given other numbers.
  askOwner(db, { ts: at, key: 'late:9', text: 'A third?' });
  at += HOUR;
  assert.deepEqual(remindOpen(db, { now, max: 1, everyMs: HOUR }).reminded, [{ id: 3, times: 1, last: true }]);
  at += HOUR;
  assert.deepEqual(remindOpen(db, { now, max: 1, everyMs: HOUR }).reminded, []);
});

// ---------- only his answer, and only once ----------

test('only the owner\'s own answer to the job\'s own question counts as a yes', async (t) => {
  const place = townWithAsk(t);
  const job = event(place, 'post', 'post-1');
  // What an agent says, or what a job carries, is not a yes: the guard hears it only from the worker.
  const town = sampleTown();
  town.settings = { ...town.settings, switch: 'open', budget_per_day: 10 };
  town.districts = town.districts.map((d) => ({ ...d, budget_per_day: 5 }));
  const pippa = town.agents.find((entry) => entry.record.id === 'pippa').record;
  pippa.budget_per_day = 1;
  const ask = (extra) => judge({ town, job: { agent: 'pippa', kind: 'send_or_post', payload: { approved: true, yes: 'yes' }, approved: true }, pinned: { record: structuredClone(pippa) }, spent: {}, at: new Date(NOW), ...extra });
  assert.deepEqual([ask({}).start, ask({}).hold], [false, 'yes']);
  assert.equal(ask({ approved: 'yes' }).start, false, 'only a plain true from the worker');
  assert.deepEqual([ask({ approved: true }).start, ask({ approved: true }).tools], [true, ['read', 'search', 'write_files']]);
  assert.equal(ask({ startedBy: 'owner' }).hold, 'yes', 'his own start is not the yes');
  // With no money the owner is not asked at all: the job could not start anyway.
  pippa.budget_per_day = null;
  assert.equal(ask({}).hold, 'budget');

  // A stand-in that claims a yes in its report, and another question's yes, change nothing.
  must(await next(place, standIn()));
  withData(place, (db) => {
    askOwner(db, { ts: START, key: 'other', job: job.id, agent: 'pippa', text: 'Something else about this job?', answers: ['yes', 'no'] });
    must(answerQuestion(db, { id: 2, answer: 'yes', now: () => START }));
    assert.equal(approvedByOwner(db, job.id), false, 'a yes to another question about the same job is not the yes');
    askOwner(db, { ts: START, key: yesKey(999), job: 999, agent: 'pippa', text: 'A yes for a job that is not there?', kind: 'yes' });
    assert.deepEqual(answerQuestion(db, { id: 3, answer: 'yes', now: () => START }).job, null);
  });
  assert.equal(dataOf(place).jobs[0].status, 'waiting_approval');
});

test('a question is answered once, by its number, and a yes-question takes only yes or no', async (t) => {
  const place = townWithAsk(t);
  event(place, 'post', 'post-1');
  must(await next(place, standIn()));
  assert.deepEqual(answer(place, 1, 'maybe later'), { ok: false, reason: 'question 1 asks for a yes or a no; a job waits on it, and nothing else moves that job' });
  assert.deepEqual(answer(place, 1, '   '), { ok: false, reason: 'an answer says something' });
  assert.deepEqual(answer(place, 7, 'yes'), { ok: false, reason: 'there is no question 7' });
  assert.equal(answer(place, '1', 'yes').reason, 'name the question by its number');
  assert.equal(answer(place, 1, 'x'.repeat(5000)).reason, 'an answer may be at most 4096 bytes');
  assert.equal(dataOf(place).jobs[0].status, 'waiting_approval', 'a refused answer moves nothing');

  must(answer(place, 1, ' NO '));
  assert.deepEqual(answer(place, 1, 'yes'), { ok: false, reason: 'question 1 was already answered (no)' });
  const { jobs, questions, timeline } = dataOf(place);
  assert.deepEqual([jobs[0].status, questions[0].answer, questions[0].answered_ts], ['failed', 'no', START]);
  assert.deepEqual(timeline.filter((l) => l.kind === 'answer').map((l) => l.text), ['the owner answered question 1: no. Job 1 will not be done']);
});

test('a question nothing waits on is answered in his own words, and the answer is kept', () => {
  const db = openDb(':memory:');
  askOwner(db, { ts: START, key: 'pile:2026-11-26', agent: 'douglas', text: '11 things wait for douglas to sort out.' });
  askOwner(db, { ts: START, key: 'choice', text: 'Which day?', answers: ['Monday', 'Tuesday'] });
  assert.deepEqual(openQuestions(db).map((q) => [q.id, q.kind, q.answers]), [[1, 'info', null], [2, 'info', ['Monday', 'Tuesday']]]);
  assert.deepEqual(answerQuestion(db, { id: 1, answer: 'Leave them, I will look on Sunday.', now: () => START + 5 }), { ok: true, question: 1, kind: 'info', answer: 'Leave them, I will look on Sunday.', job: null, jobId: null });
  assert.deepEqual({ ...db.prepare('SELECT status, answer, answered_ts FROM questions WHERE id = 1').get() }, { status: 'answered', answer: 'Leave them, I will look on Sunday.', answered_ts: START + 5 });
  assert.deepEqual(openQuestions(db).map((q) => q.id), [2]);
  assert.equal(askOwner(db, { ts: START, key: 'choice', text: 'Which day?' }), false, 'the same thing is not asked twice');
  assert.throws(() => askOwner(db, { ts: START, key: 'k', text: 'x', kind: 'order' }), /of the kind info or yes/);
});

// ---------- with the rest of the engine ----------

test('the supervisor\'s look reminds, and a parked job that is late still becomes one question, not two yes-questions', async (t) => {
  const place = townWithAsk(t);
  event(place, 'post', 'post-1');
  must(await next(place, standIn()));
  const look = (minutes) => must(supervise({ townDir: place.dir, dataDir: place.data, now: later(minutes) }));
  assert.deepEqual(look(60).reminded, []);
  assert.deepEqual(look(24 * 60).reminded, [{ id: 1, times: 1, last: false }]);
  assert.deepEqual(look(24 * 60 + 1).reminded, []);
  assert.deepEqual(look(48 * 60).reminded, [{ id: 1, times: 2, last: false }]);
  assert.deepEqual(look(72 * 60).reminded, [{ id: 1, times: 3, last: true }]);
  assert.deepEqual(look(200 * 60).reminded, []);
  const { questions, jobs, timeline } = dataOf(place);
  assert.deepEqual([questions.length, questions[0].reminders, jobs[0].status], [1, 3, 'waiting_approval']);
  assert.equal(timeline.filter((l) => l.kind === 'reminder').length, 3);
  // Days later his yes still works: a parked job does not expire.
  must(answer(place, 1, 'yes', START + 300 * 60 * 60 * 1000));
  assert.equal(dataOf(place).jobs[0].status, 'queued');
});

test('a job that needs no yes is never parked, and a town with no money asks nothing', async (t) => {
  const place = townWithAsk(t);
  event(place, 'draft', 'draft-1');
  const body = standIn({ draft_post: DONE });
  assert.equal(must(await next(place, body)).started.kind, 'draft_post');
  assert.equal(dataOf(place).questions.length, 0);

  // A second town where Pippa has no budget: her job waits for money, and nothing is asked.
  const poor = townWithFiles(t);
  must(operateOn(poor, 'budget', { scope: 'town', id: null, amount: 10 }));
  must(operateOn(poor, 'trigger-add', { id: 'post', fields: { source: 'owner', type: 'post', kind: 'send_or_post', agent: 'pippa' } }));
  must(operateOn(poor, 'open', {}));
  event(poor, 'post', 'post-1');
  const held = must(await next(poor, body));
  assert.deepEqual(held.held.map((h) => h.hold), ['budget']);
  assert.equal(dataOf(poor).questions.length, 0, 'he is asked only about a job that could otherwise start');
});

test('store: step 9 lets a question carry its ready answers, his answer and its reminders', () => {
  const db = openDb(':memory:');
  assert.deepEqual(db.prepare('PRAGMA table_info(questions)').all().map((column) => column.name),
    ['id', 'ts', 'key', 'job_id', 'agent', 'text', 'status', 'kind', 'answers_json', 'answer', 'answered_ts', 'reminders', 'last_reminder_ts']);
  const queue = createQueue(db, { now: () => START });
  const made = queue.enqueue({ agent: 'pippa', kind: 'send_or_post', agentVersion: 1 });
  assert.equal(queue.parkForYes(made.id), true);
  assert.equal(queue.parkForYes(made.id), false, 'only a job waiting in the queue is parked');
  assert.equal(queue.get(made.id).status, 'waiting_approval');
  assert.deepEqual(queue.due(), [], 'a parked job is not among those that could be taken');
  assert.equal(queue.take(made.id, 'worker-1'), null);
});

// ---------- the commands ----------

test('the commands: work parks the job, questions shows it with its ready answers, answer lets it go on', async (t) => {
  const place = townWithAsk(t);
  event(place, 'post', 'post-1', { text: 'We are open on Friday.' });
  event(place, 'post', 'post-2');
  const tail = ['--data', place.data];
  const worked = await run(['work', place.dir, ...tail]);
  assert.match(worked.out, /waits for your yes {2}job 1 \(send_or_post for pippa\): "send_or_post" is done only on the owner's yes/);
  assert.match(worked.out, /No job was started\./);

  const listed = await run(['questions', place.dir, ...tail]);
  assert.match(listed.out, /#1 .*pippa is asked to do "send_or_post" \(job 1, project owner:post-1\)\..*May it be done\?\n {4}answer with: yes or no \(job 1 waits on it\)/);
  assert.match(listed.out, /2 question\(s\) wait for you\. Answer one with: hallward answer <town> <its number> <your answer>$/);

  assert.equal((await run(['answer', place.dir, '1', 'perhaps', ...tail])).code, 1);
  const yes = await run(['answer', place.dir, '1', 'yes', ...tail]);
  assert.deepEqual([yes.code, yes.out], [0, 'Question 1 is answered: yes. Job 1 is back in the queue; nothing else was released.']);
  assert.equal((await run(['answer', place.dir, '2', 'no', ...tail])).out, 'Question 2 is answered: no. Job 2 will not be done.');
  assert.equal((await run(['answer', place.dir, '1', 'yes', ...tail])).out, 'Not answered: question 1 was already answered (yes).');
  assert.equal((await run(['answer', place.dir, 'one', 'yes', ...tail])).code, 2);
  assert.equal((await run(['answer', place.dir, '1', ...tail])).code, 2, 'an answer is needed');

  const done = await run(['work', place.dir, ...tail]);
  assert.match(done.out, /Job 1 \(send_or_post\) was done by the stand-in agent as pippa at version \d+, level ask, with the tools: read, search, write_files\./);
  assert.match((await run(['questions', place.dir, ...tail])).out, /No question waits for you\./);
  assert.match((await run(['jobs', place.dir, ...tail])).out, /#2 {2}failed/);
});
