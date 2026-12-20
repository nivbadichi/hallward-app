'use strict';
// A user for each project (docs/adr/0035). The costly faults first: two projects given the same
// user, a project whose user changes, a run as a project's user that is handed a sign-in or left
// without a gatekeeper. The tests cannot become another user, so the wall between two projects
// itself is proven where a run can be started as one: sh scripts/real-run-in-container.sh
// projects-rehearse. What is held here is everything up to that step.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createClaudeBody, projectUser, folderFor, USERS_FILE, HOMES_FOLDER, KEY_PLACEHOLDER } = require('../src/body-claude');
const { sampleTown, recordOf, tempFolder, townWithFiles, run } = require('./helpers');

const FAKE = path.join(__dirname, 'fake-claude.js');
const GATE = 'http://gatekeeper:8080';

function call(overrides = {}) {
  const town = sampleTown();
  const record = recordOf(town, 'prudence');
  return {
    agent: { id: 'prudence', version: 1, record, persona: town.readText(record.persona), instructions: town.readText(record.instructions) },
    job: { id: 7, kind: 'triage_email', payload: { id: 'message-1' }, attempt: 1, project: 'owner:fair' },
    tools: ['read', 'search'],
    level: 'alone',
    ...overrides,
  };
}

function setup(t, options = {}) {
  const home = tempFolder(t, 'hallward-users-');
  const logFile = path.join(home, 'calls.jsonl');
  const work = path.join(home, 'work');
  const env = { ...process.env, FAKE_CLAUDE_LOG: logFile, FAKE_CLAUDE_MODE: 'ok', ANTHROPIC_API_KEY: 'a-key-of-the-engines-own' };
  const body = createClaudeBody({ bin: FAKE, workDir: work, env, gate: GATE, ...options });
  const calls = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []);
  return { body, calls, home, work };
}

// ---------- which project is which user ----------

test('every project folder gets a user number of its own, and keeps it', (t) => {
  const work = tempFolder(t, 'hallward-users-');
  assert.equal(projectUser(work, 'project-fair', 20000), 20001);
  assert.equal(projectUser(work, 'project-garden', 20000), 20002);
  assert.equal(projectUser(work, 'project-library', 20000), 20003);
  assert.equal(projectUser(work, 'project-fair', 20000), 20001, 'asked again, it is who it was');
  assert.equal(projectUser(work, 'project-garden', 20000), 20002);
  assert.equal(projectUser(work, null, 20000), 20000, 'a job of no project runs as the first number itself, which no project gets');
  const kept = JSON.parse(fs.readFileSync(path.join(work, USERS_FILE), 'utf8'));
  assert.deepEqual(kept, { first: 20000, folders: ['project-fair', 'project-garden', 'project-library'] });
  assert.deepEqual(fs.readdirSync(work), [USERS_FILE], 'no half-written list is left');
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(work, USERS_FILE)).mode & 0o077, 0, 'the list is the engine\'s alone');
});

test('a project\'s user never changes: another first number is refused, and a list that cannot be read is never guessed', (t) => {
  const work = tempFolder(t, 'hallward-users-');
  projectUser(work, 'project-fair', 20000);
  const before = fs.readFileSync(path.join(work, USERS_FILE), 'utf8');
  assert.throws(() => projectUser(work, 'project-fair', 30000), /were numbered from 20000, and the user of a project never changes/);
  assert.throws(() => projectUser(work, 'project-new', 30000), /were numbered from 20000/);
  assert.equal(fs.readFileSync(path.join(work, USERS_FILE), 'utf8'), before);

  for (const broken of ['not json', '[]', '{"first": 20000}', '{"first": "20000", "folders": []}', '{"first": 20000, "folders": ["a", "a"]}', '{"first": 20000, "folders": [7]}']) {
    const other = tempFolder(t, 'hallward-users-');
    fs.writeFileSync(path.join(other, USERS_FILE), broken);
    assert.throws(() => projectUser(other, 'project-fair', 20000), /could not be read, and a user is never guessed/, broken);
    assert.equal(fs.readFileSync(path.join(other, USERS_FILE), 'utf8'), broken, 'and it is left as it was');
  }
  for (const first of [0, -1, 1.5, '20000', null, 3000000000]) assert.throws(() => projectUser(work, 'project-fair', first), /whole number from 1/);
});

// ---------- only behind the gatekeeper ----------

test('a user for each project goes only with a gatekeeper, never with one user for all, and never from the all-powerful user', () => {
  const base = { bin: 'claude', workDir: 'x' };
  assert.throws(() => createClaudeBody({ ...base, runAsFrom: 20000 }), /needs a gatekeeper/);
  assert.throws(() => createClaudeBody({ ...base, runAsFrom: 20000, gate: GATE, runAs: { uid: 1000, gid: 1000 } }), /does not go with one user for every run/);
  assert.throws(() => createClaudeBody({ ...base, runAsFrom: 0, gate: GATE }), /never the all-powerful user 0/);
  assert.throws(() => createClaudeBody({ ...base, runAsFrom: '20000', gate: GATE }), /whole number from 1/);
  assert.equal(typeof createClaudeBody({ ...base, runAsFrom: 20000, gate: GATE }), 'function');
});

// ---------- one run as a project's user ----------

test('a run as its project\'s user: a home and a scratch folder of its own, both closed, and no key', async (t) => {
  const me = process.getuid();
  // The tests cannot become another user, so this project is numbered to come out as the tests'
  // own user. That needs a user whose group has the same number, and who is not the first.
  if (me !== process.getgid() || me < 2) { t.skip('needs a user whose group has the same number'); return; }
  const s = setup(t, { runAsFrom: me - 1 });
  const report = await s.body(call());
  assert.equal(report.outcome, 'result', JSON.stringify(report));
  const [seen] = s.calls();
  const folder = path.join(s.work, folderFor('owner:fair'));
  const home = path.join(s.work, HOMES_FOLDER, folderFor('owner:fair'));
  assert.equal(seen.uid, me);
  assert.equal(seen.cwd, folder);
  assert.equal(seen.home, home);
  assert.equal(seen.tmp, path.join(home, 'tmp'));
  assert.equal(fs.existsSync(seen.tmp), true);
  assert.equal(fs.statSync(folder).mode & 0o777, 0o700, 'the project\'s folder is closed to everybody else');
  assert.equal(fs.statSync(home).mode & 0o777, 0o700, 'and so is its home');
  assert.equal(fs.statSync(path.join(s.work, HOMES_FOLDER)).mode & 0o777, 0o711, 'the homes can be passed through, not listed');
  assert.equal(seen.key, KEY_PLACEHOLDER, 'the run was handed a placeholder, never the engine\'s key');
  assert.equal(seen.baseUrl, GATE);
  assert.deepEqual(seen.hallward, []);
  // A second run of the same project is the same user in the same places.
  assert.equal((await s.body(call({ job: { ...call().job, id: 8 } }))).outcome, 'result');
  assert.deepEqual([s.calls()[1].uid, s.calls()[1].home, s.calls()[1].cwd], [me, home, folder]);
});

test('a run is not started as a project\'s user who could read what is guarded, or when its user cannot be told', async (t) => {
  const home = tempFolder(t, 'hallward-users-');
  const data = path.join(home, 'data');
  fs.mkdirSync(data);
  fs.chmodSync(home, 0o755);
  fs.chmodSync(data, 0o755);
  const open = setup(t, { runAsFrom: 20000, guarded: [{ path: data, what: 'the town\'s data' }] });
  const refused = await open.body(call());
  assert.equal(refused.outcome, 'failed');
  assert.match(refused.error, /^not started: the run could read the town's data/);
  assert.equal(open.calls().length, 0);

  const s = setup(t, { runAsFrom: 20000 });
  fs.mkdirSync(s.work, { recursive: true });
  fs.writeFileSync(path.join(s.work, USERS_FILE), 'not json');
  const unknown = await s.body(call());
  assert.equal(unknown.outcome, 'failed');
  assert.match(unknown.error, /^not started: the list of which project runs as which user could not be read/);
  assert.equal(s.calls().length, 0, 'no program was started');
});

// ---------- the command ----------

test('the command: --run-as-from needs the gatekeeper and the real body, and does not go with --run-as', async (t) => {
  const place = townWithFiles(t);
  const home = tempFolder(t, 'hallward-users-');
  const logFile = path.join(home, 'calls.jsonl');
  process.env.FAKE_CLAUDE_LOG = logFile;
  t.after(() => { delete process.env.FAKE_CLAUDE_LOG; });
  const tail = ['--data', place.data];
  const claude = ['--body', 'claude', '--claude', FAKE, '--work', path.join(home, 'work'), ...tail];
  const misused = async (...words) => { const done = await run(['start', place.dir, '1', ...words]); assert.equal(done.code, 2, words.join(' ')); return done.err; };
  assert.match(await misused(...claude, '--run-as-from', '20000'), /--run-as-from needs --gate/);
  assert.match(await misused(...claude, '--run-as-from', '20000', '--gate', GATE, '--run-as', '1000:1000'), /does not go with --run-as/);
  assert.match(await misused(...claude, '--run-as-from', '0', '--gate', GATE), /never the all-powerful user 0/);
  assert.match(await misused(...claude, '--run-as-from', '20000:20000', '--gate', GATE), /first user number/);
  assert.match(await misused(...claude, '--run-as-from', '99999999999', '--gate', GATE), /first user number/);
  assert.match(await misused('--run-as-from', '20000', ...tail), /go with --body claude/);
  assert.equal(fs.existsSync(logFile), false, 'no program was started');
});
