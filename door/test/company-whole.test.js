'use strict';
// One project from the opening form to its result, only through the door's own addresses, on the real
// store, process and orchestrator (engine/src/company). The roles, git and the test runner are the
// engine's stand-ins, so no Claude and no other program is started. Every gate is answered with a
// signed slip, as the app answers it.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { tempFolder, ask } = require('./helpers');
const { openDoor } = require('../src/door');

const ENGINE = path.join(__dirname, '..', '..', 'engine');
const STAND_INS = path.join(ENGINE, 'test', 'company', 'stand-ins.js');
const requests = JSON.parse(fs.readFileSync(path.join(ENGINE, 'test', 'company', 'fixtures', 'requests.json'), 'utf8'));
// The parts of the engine are joined one by one; until all are there, there is nothing whole to walk.
const missing = [STAND_INS, ...['orchestrator', 'projects', 'roles', 'process'].map((name) => path.join(ENGINE, 'src', 'company', `${name}.js`))].filter((file) => !fs.existsSync(file));

test('a project goes from the opening form to an opened result through the door alone', { skip: missing.length ? `not joined yet: ${missing.map((file) => path.basename(file)).join(', ')}` : false }, async (t) => {
  const { standInRunRole, standInGit, standInTests, HTML } = require(STAND_INS);
  const { openCompanyDoor } = require(path.join(ENGINE, 'src', 'company'));
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const { n, e } = publicKey.export({ format: 'jwk' });
  const token = 't'.repeat(64);
  const base = path.join(tempFolder(t, 'hallward-whole-'), 'company');
  const runner = standInRunRole({});
  const opened = await openDoor({
    company: { base, townsDir: path.join(base, '..', 'towns'), claude: 'nobody', plan: true }, token, ownerKey: { n, e }, port: 0,
    makeCompany: (given) => openCompanyDoor({ ...given, seams: { runRole: runner.runRole, git: standInGit(), tests: standInTests(), browsers: null } }),
  });
  assert.equal(opened.ok, true, JSON.stringify(opened.refused));
  const { door } = opened;
  let open = true;
  const close = async () => { if (open) { open = false; await door.close(); } };
  t.after(close);
  const get = async (where) => { const seen = await ask(door, { path: where, token }); assert.equal(seen.status, 200, `${where}: ${seen.raw}`); return seen.body; };
  const post = async (where, body, status = 200) => { const seen = await ask(door, { method: 'POST', path: `/company/${where}`, token, body }); assert.equal(seen.status, status, `${where}: ${seen.raw}`); return seen.body; };

  assert.deepEqual((await get('/company')).projects, []);
  const files = [{ name: 'notes.txt', base64: Buffer.from('שעות פתיחה').toString('base64') }];
  const { project } = await post('open', { ...requests.open, files }, 201);
  assert.deepEqual(await post('open', { ...requests.open, files }), { created: false, project });
  assert.equal((await ask(door, { path: '/company/project?id=p-404', token })).status, 404);

  const gates = [];
  let view;
  for (let i = 0; i < 40; i += 1) {
    await new Promise((resolve) => { setImmediate(resolve); });
    await door.settled();
    view = await get(`/company/project?id=${project}`);
    if (view.waits_for === 'interview') {
      const round = view.interview.rounds.at(-1);
      await post('round', { project, round: round.n, answers: round.items.map((item) => ({ id: item.id, choice: 0, text: '', delegated: false })) });
    } else if (view.waits_for === 'playback') {
      const looked = await post('change-answer', { project, round: 1, id: view.interview.rounds[0].items[0].id, choice: 1, text: '', delegated: false, preview: true });
      assert.equal(looked.changed, false);
      await post('playback', { project, n: view.playback.n, decision: 'confirm', text: '' });
    } else if (view.waits_for === 'gate') {
      const what = { gate: view.gate.id, decision: 'go', text: '' };
      await post('gate', what, 403);
      const { slip } = await post('gate-slip', what, 201);
      const done = await post('gate', { ...what, slip, signature: crypto.sign('sha256', Buffer.from(slip, 'base64url'), privateKey).toString('base64url') });
      assert.equal(done.seat_kind, 'person');
      gates.push(view.gate.gate);
      await post('gate-slip', what, 409);
    } else if (view.waits_for === 'questions') {
      await post('answers', { project, questions: view.questions.id, answers: view.questions.items.map((item) => ({ id: item.id, text: item.options[0] || 'כן' })) });
    } else break;
  }
  assert.equal(view.state, 'live', JSON.stringify({ state: view.state, stage: view.stage, waits: view.waits_for, hold: view.hold_reason, runs: view.runs.slice(-3) }));
  assert.ok(gates.length >= 2, String(gates));
  assert.ok(view.gates_done.filter((g) => g.seat !== 'company').every((g) => g.seat_kind === 'person'));

  const paper = view.documents.find((d) => d.path.endsWith('.md'));
  assert.equal((await get(`/company/doc?project=${project}&path=${encodeURIComponent(paper.path)}`)).path, paper.path);
  const url = new URL((await post('preview', { project })).url);
  const at = { host: url.hostname, port: Number(url.port) };
  assert.equal((await ask(at, { path: url.pathname })).raw, HTML);
  assert.equal((await ask(at, { path: url.pathname.replace('index.html', 'docs/hallward/prd.md') })).status, 404);

  await post('hold', { project: 'p-404' }, 404);
  await post('settings', { language: 'en' });
  assert.equal((await get('/company')).settings.language, 'en');
  await close();
});
