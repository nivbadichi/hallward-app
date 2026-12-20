'use strict';
// The letterbox: how a word from the town reaches the owner (docs/adr/0034). The costly faults
// first: a word that never becomes a letter, a word that becomes a letter twice, a letter that
// is half written, a letterbox in a place it must not be.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { post, letterboxProblem, FOR_THE_OWNER } = require('../src/letterbox');
const { openData } = require('../src/data-folder');
const { askOwner, remindOpen } = require('../src/questions');
const { NOW, tempFolder, townWithFiles, run, snapshot } = require('./helpers');

const T0 = new Date(NOW).getTime();
const DAY = 24 * 60 * 60 * 1000;

// A town with data, a letterbox apart from both, and the data open.
function setup(t) {
  const place = townWithFiles(t);
  const box = path.join(tempFolder(t, 'hallward-box-'), 'letterbox');
  const db = openData(place.data);
  t.after(() => { try { db.close(); } catch { /* closed by the test */ } });
  const line = (kind, text, ts = T0) => db.prepare('INSERT INTO timeline (ts, agent, job_id, kind, text) VALUES (?, ?, ?, ?, ?)').run(ts, null, null, kind, text);
  const letters = () => fs.readdirSync(box).sort().map((name) => JSON.parse(fs.readFileSync(path.join(box, name), 'utf8')));
  return { place, box, db, line, letters };
}

// ---------- every word for the owner, once ----------

test('every kind of word for the owner becomes one letter, and a second look writes nothing new', (t) => {
  const s = setup(t);
  askOwner(s.db, { ts: T0, key: 'colour', text: 'which colour for the fair?', answers: ['red', 'blue'] });
  s.line('budget_warning', 'four fifths of the purse of the town is used');
  s.line('budget_notice', 'the purse of the town is empty for today');
  s.line('gave_up', 'job 7 was given up after its last try');
  const first = post(s.db, { boxDir: s.box });
  assert.equal(first.posted.length, 4);
  assert.equal(first.waiting, 0);
  assert.deepEqual(s.letters().map((letter) => letter.kind), ['question', 'budget_warning', 'budget_notice', 'gave_up']);
  const before = snapshot(s.box);
  const second = post(s.db, { boxDir: s.box });
  assert.deepEqual(second, { posted: [], waiting: 0 });
  assert.deepEqual(snapshot(s.box), before);
});

test('a word that came after the last look is the only one written by the next', (t) => {
  const s = setup(t);
  s.line('gave_up', 'job 1 was given up');
  post(s.db, { boxDir: s.box });
  s.line('gave_up', 'job 2 was given up');
  const next = post(s.db, { boxDir: s.box });
  assert.equal(next.posted.length, 1);
  assert.match(next.posted[0], /^letter-\d{8}-gave_up\.json$/);
  assert.equal(s.letters().length, 2);
});

test('a look that was cut short writes the same letters again: the same names, the same words', (t) => {
  const s = setup(t);
  askOwner(s.db, { ts: T0, key: 'colour', text: 'which colour for the fair?' });
  s.line('gave_up', 'job 7 was given up');
  post(s.db, { boxDir: s.box });
  const before = snapshot(s.box);
  // As if the files were written and the look ended before it could say how far it came.
  s.db.exec('UPDATE letterbox SET last_line = 0');
  const again = post(s.db, { boxDir: s.box });
  assert.equal(again.posted.length, 2);
  assert.deepEqual(snapshot(s.box), before);
});

test('lines that are not for the owner never become letters', (t) => {
  const s = setup(t);
  for (const kind of ['watchdog', 'seeded', 'run', 'note', 'answer']) s.line(kind, `a line of the kind ${kind}`);
  assert.deepEqual(post(s.db, { boxDir: s.box }), { posted: [], waiting: 0 });
  assert.deepEqual(fs.readdirSync(s.box), []);
  assert.ok(!FOR_THE_OWNER.includes('watchdog'));
});

// ---------- what a letter says ----------

test('the letter of a question carries its number and its ready answers; a reminder names the same question', (t) => {
  const s = setup(t);
  askOwner(s.db, { ts: T0, key: 'yes:5', text: 'may job 5 send the message?', kind: 'yes' });
  askOwner(s.db, { ts: T0 + 1, key: 'colour', text: 'which colour for the fair?' });
  remindOpen(s.db, { now: () => T0 + 2 * DAY });
  post(s.db, { boxDir: s.box });
  const [yes, open, ...reminders] = s.letters();
  assert.equal(yes.question.number, 1);
  assert.equal(yes.question.waits_on_it, 'a job');
  assert.ok(Array.isArray(yes.question.ready_answers) && yes.question.ready_answers.length >= 2);
  assert.equal(yes.question.still_open, true);
  assert.equal(yes.at, new Date(T0).toISOString());
  assert.deepEqual([open.question.number, open.question.waits_on_it, open.question.ready_answers], [2, 'nothing', null]);
  assert.equal(reminders.length, 2);
  assert.deepEqual(reminders.map((letter) => [letter.kind, letter.question.number]), [['reminder', 1], ['reminder', 2]]);
  assert.match(reminders[0].text, /question 1 still waits/);
});

test('a word that names no question is a letter with none', (t) => {
  const s = setup(t);
  s.line('gave_up', 'job 7 was given up');
  post(s.db, { boxDir: s.box });
  assert.equal(s.letters()[0].question, null);
});

// ---------- how letters are written ----------

test('no half letter is ever left in the box, and a letter is for its owner alone', (t) => {
  const s = setup(t);
  s.line('gave_up', 'job 7 was given up');
  const { posted } = post(s.db, { boxDir: s.box });
  assert.deepEqual(fs.readdirSync(s.box), posted);
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(path.join(s.box, posted[0])).mode & 0o077, 0);
    assert.equal(fs.statSync(s.box).mode & 0o077, 0);
  }
});

test('nothing is deleted: what lies in the box stays, and a letter the carrier took does not come back', (t) => {
  const s = setup(t);
  fs.mkdirSync(s.box, { recursive: true });
  fs.writeFileSync(path.join(s.box, 'left-by-the-carrier.txt'), 'not the engine\'s');
  s.line('gave_up', 'job 7 was given up');
  const { posted } = post(s.db, { boxDir: s.box });
  fs.rmSync(path.join(s.box, posted[0]));
  s.line('gave_up', 'job 8 was given up');
  post(s.db, { boxDir: s.box });
  const names = fs.readdirSync(s.box).sort();
  assert.equal(names.length, 2);
  assert.ok(names.includes('left-by-the-carrier.txt') && !names.includes(posted[0]));
});

test('one look writes at most so many letters, says how many wait, and the next looks bring the rest in order', (t) => {
  const s = setup(t);
  for (let n = 1; n <= 7; n += 1) s.line('gave_up', `job ${n} was given up`);
  assert.deepEqual([post(s.db, { boxDir: s.box, most: 3 }).posted.length, post(s.db, { boxDir: s.box, most: 3 }).waiting], [3, 1]);
  const last = post(s.db, { boxDir: s.box, most: 3 });
  assert.deepEqual([last.posted.length, last.waiting], [1, 0]);
  assert.deepEqual(s.letters().map((letter) => letter.text), [1, 2, 3, 4, 5, 6, 7].map((n) => `job ${n} was given up`));
  assert.throws(() => post(s.db, { boxDir: s.box, most: 0 }), /at least one/);
});

// ---------- where the letterbox may be ----------

test('the letterbox is kept apart from the town, its data and any code repository', (t) => {
  const s = setup(t);
  const { dir, data } = s.place;
  assert.equal(letterboxProblem(dir, data, s.box), null);
  assert.match(letterboxProblem(dir, data, undefined), /name the letterbox/);
  assert.match(letterboxProblem(dir, data, path.join(dir, 'letters')), /town's folder must be apart/);
  assert.match(letterboxProblem(dir, data, path.join(data, 'letters')), /data folder must be apart/);
  assert.match(letterboxProblem(dir, data, data), /data folder must be apart/);
  assert.match(letterboxProblem(dir, data, path.dirname(dir)), /must be apart/, 'nor a folder that holds the town or its data');
  const repo = tempFolder(t, 'hallward-repo-');
  fs.mkdirSync(path.join(repo, '.git'));
  assert.match(letterboxProblem(dir, data, path.join(repo, 'letters')), /code repository/);
  const file = path.join(tempFolder(t, 'hallward-file-'), 'a-file');
  fs.writeFileSync(file, 'x');
  assert.match(letterboxProblem(dir, data, file), /that is a file/);
});

// ---------- the command ----------

test('the command: one look, said in a line; a second look says nothing is new', async (t) => {
  const s = setup(t);
  askOwner(s.db, { ts: T0, key: 'colour', text: 'which colour for the fair?' });
  s.db.close();
  const first = await run(['post', s.place.dir, '--to', s.box, '--data', s.place.data]);
  assert.equal(first.code, 0, first.out + first.err);
  assert.match(first.out, /^1 letter\(s\) for you were put in the letterbox: letter-\d{8}-question\.json\.$/);
  const second = await run(['post', s.place.dir, '--to', s.box, '--data', s.place.data]);
  assert.equal(second.out, 'Nothing new for you: no letter was written.');
  assert.equal(fs.readdirSync(s.box).length, 1);
});

test('the command refuses a letterbox in the wrong place, or none, and writes nothing', async (t) => {
  const s = setup(t);
  s.line('gave_up', 'job 7 was given up');
  s.db.close();
  assert.equal((await run(['post', s.place.dir, '--data', s.place.data])).code, 2);
  const inTown = path.join(s.place.dir, 'letters');
  const refused = await run(['post', s.place.dir, '--to', inTown, '--data', s.place.data]);
  assert.equal(refused.code, 2);
  assert.match(refused.err, /must be apart/);
  assert.equal(fs.existsSync(inTown), false);
  assert.equal((await run(['post', s.place.dir, 'extra', '--to', s.box, '--data', s.place.data])).code, 2);
});

test('store: step 10 keeps where the last look stopped, in one row', (t) => {
  const s = setup(t);
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM letterbox').get().n, 0);
  s.line('gave_up', 'job 7 was given up');
  post(s.db, { boxDir: s.box });
  s.line('gave_up', 'job 8 was given up');
  post(s.db, { boxDir: s.box });
  const rows = s.db.prepare('SELECT * FROM letterbox').all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].last_line, s.db.prepare('SELECT MAX(id) AS id FROM timeline').get().id);
  assert.throws(() => s.db.exec('INSERT INTO letterbox (id, last_line) VALUES (2, 0)'));
});
