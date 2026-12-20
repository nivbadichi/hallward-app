'use strict';
// A rehearsal of awake and dormant (docs/adr/0036), played by the stand-in program.
//   node engine/scripts/wake-rehearsal.js
// It is meant to run inside the container for real runs, sealed (no network), with the stand-in
// program as the command (HALLWARD_CLAUDE) and every run started as another user (HALLWARD_RUN_AS).
// No Claude is started. It works on a throwaway copy of the sample town.
//
// What it walks, through the engine's own command:
//   1. a frozen town: a job arrives, a waking starts nothing and the town is dormant;
//   2. the owner opens the town: the next waking does the job and the town is dormant again;
//   3. two jobs arrive and wake is called twice at once: one waker does both, the other only knocks;
//   4. a job that needs the owner's yes: the town does not stay up for him; his question is in
//      the letterbox; his answer and one more waking do the job;
//   5. at the end nobody is awake, nothing is held, and every job was done exactly once.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { main } = require('../bin/hallward');
const { openData } = require('../src/data-folder');
const { awakeState } = require('../src/awake');

const command = process.env.HALLWARD_CLAUDE;
const runAsUser = process.env.HALLWARD_RUN_AS;
if (!command || process.env.FAKE_CLAUDE_MODE !== 'ok' || !runAsUser) {
  console.error('The rehearsal is played by the stand-in program: HALLWARD_CLAUDE names it, FAKE_CLAUDE_MODE is ok, and HALLWARD_RUN_AS names the user every run is started as.');
  process.exit(2);
}

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hallward-wake-'));
const town = path.join(home, 'town');
const out = path.join(home, 'agent-files');
const data = path.join(home, 'data');
const box = path.join(home, 'letterbox');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'hallward-runs-'));
fs.chmodSync(work, 0o711);
process.env.HALLWARD_DATA = data;
fs.cpSync(path.join(__dirname, '..', 'sample-town'), town, { recursive: true });
const payload = path.join(home, 'note.json');
fs.writeFileSync(payload, JSON.stringify({ note: 'A short note, for the rehearsal.', ask: 'Say that you read it.', text: 'We are open on Friday.' }));
if (process.env.FAKE_CLAUDE_LOG) { fs.writeFileSync(process.env.FAKE_CLAUDE_LOG, ''); fs.chmodSync(process.env.FAKE_CLAUDE_LOG, 0o666); }
const body = ['--body', 'claude', '--claude', command, '--work', work, '--run-as', runAsUser, ...(process.env.HALLWARD_RUN_HOME ? ['--run-home', process.env.HALLWARD_RUN_HOME] : [])];
const waking = ['wake', town, '--to', box, ...body];

let surprises = 0;
const wrong = (words) => { surprises += 1; console.log(`  !! ${words}`); };
const shown = (words) => words.join(' ').replaceAll(home, '<throwaway>').replaceAll(work, '<work>');
async function type(expected, ...words) {
  console.log(`\n$ hallward ${shown(words)}`);
  const code = await main(words);
  if (code !== expected) wrong(`ended with ${code}, expected ${expected}`);
}
function read(fn) {
  const db = openData(data);
  try { return fn(db); } finally { db.close(); }
}
const jobs = () => read((db) => db.prepare('SELECT id, kind, status FROM jobs ORDER BY id').all());
const calls = () => (process.env.FAKE_CLAUDE_LOG ? fs.readFileSync(process.env.FAKE_CLAUDE_LOG, 'utf8').split('\n').filter(Boolean).length : null);
function expect(what, got, wanted) {
  const same = JSON.stringify(got) === JSON.stringify(wanted);
  console.log(`  ${same ? 'as expected' : '!! NOT as expected'}: ${what}: ${JSON.stringify(got)}${same ? '' : `, wanted ${JSON.stringify(wanted)}`}`);
  if (!same) surprises += 1;
}
const dormant = (when) => expect(`${when}, somebody is awake`, read((db) => awakeState(db, Date.now()).awake), false);

(async () => {
  console.log(`Awake and dormant, rehearsed. The program that plays the agent: ${command}, started as user ${runAsUser}.`);
  await type(0, 'compile', town, '--out', out);
  for (const [scope, id, amount] of [['town', null, '5'], ['district', 'planning', '2'], ['agent', 'prudence', '1'], ['district', 'people', '2'], ['agent', 'pippa', '1']]) {
    await type(0, 'budget', town, ...(id ? [scope, id] : [scope]), amount, '--out', out);
  }
  await type(0, 'trigger', town, 'add', 'note', '--on', 'owner/note', '--kind', 'research', '--agent', 'prudence', '--pass', 'note,ask', '--out', out);
  await type(0, 'trigger', town, 'add', 'post', '--on', 'owner/post', '--kind', 'send_or_post', '--agent', 'pippa', '--pass', 'text', '--out', out);

  console.log('\n---- 1. The town is frozen. A job arrives; a waking starts nothing and the town is dormant.');
  await type(0, 'awake', town);
  await type(0, 'event', town, 'owner', 'note', '--key', 'note-1', '--payload', payload);
  await type(0, ...waking);
  expect('the jobs', jobs().map((j) => j.status), ['queued']);
  expect('runs of the stand-in program so far', calls(), 0);
  dormant('after the waking in the frozen town');

  console.log('\n---- 2. The owner opens the town. The next waking does the job, and the town is dormant again.');
  await type(0, 'open', town, '--out', out);
  await type(0, ...waking);
  expect('the jobs', jobs().map((j) => j.status), ['done']);
  expect('runs of the stand-in program so far', calls(), 1);
  dormant('after the job was done');

  console.log('\n---- 3. Two jobs arrive, and wake is called twice at the same moment.');
  await type(0, 'event', town, 'owner', 'note', '--key', 'note-2', '--payload', payload);
  await type(0, 'event', town, 'owner', 'note', '--key', 'note-3', '--payload', payload);
  console.log(`\n$ hallward ${shown(waking)}      (twice, together)`);
  const codes = await Promise.all([main(waking), main(waking)]);
  expect('how the two calls ended', codes, [0, 0]);
  expect('the jobs', jobs().map((j) => j.status), ['done', 'done', 'done']);
  expect('runs of the stand-in program so far: each job once, by one waker', calls(), 3);
  expect('knocks left by the call that found the town awake', read((db) => db.prepare('SELECT knocks FROM awake').get().knocks), 1);
  dormant('after both calls');

  console.log('\n---- 4. A job that needs the owner\'s yes. The town does not stay up waiting for him.');
  await type(0, 'event', town, 'owner', 'post', '--key', 'post-1', '--payload', payload);
  await type(0, ...waking);
  expect('the jobs', jobs().map((j) => j.status), ['done', 'done', 'done', 'waiting_approval']);
  expect('letters for him in the letterbox', fs.existsSync(box) ? fs.readdirSync(box).length : 0, 1);
  dormant('while his question waits');
  await type(0, 'questions', town);
  const question = read((db) => db.prepare("SELECT id FROM questions WHERE status = 'open' ORDER BY id LIMIT 1").get());
  await type(0, 'answer', town, String(question ? question.id : 0), 'yes');
  await type(0, ...waking);
  expect('the jobs', jobs().map((j) => j.status), ['done', 'done', 'done', 'done']);

  console.log('\n---- 5. At the end.');
  await type(0, 'awake', town);
  await type(0, 'runs', town);
  expect('runs of the stand-in program in all: four jobs, each done once', calls(), 4);
  expect('what is held', read((db) => db.prepare('SELECT holder, since, lease_until FROM awake').all().map((r) => ({ ...r }))), [{ holder: null, since: null, lease_until: null }]);
  expect('jobs still being worked on', read((db) => db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE status = 'running'").get().n), 0);
  console.log('\nThe timeline of waking and going dormant:');
  for (const row of read((db) => db.prepare("SELECT ts, kind, text FROM timeline WHERE kind IN ('awake', 'dormant') ORDER BY id").all())) console.log(`  ${row.text}`);

  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(work, { recursive: true, force: true });
  console.log(surprises === 0 ? '\nWake rehearsal: everything was as expected.' : `\nWake rehearsal: ${surprises} thing(s) were NOT as expected.`);
  process.exitCode = surprises === 0 ? 0 : 1;
})();
