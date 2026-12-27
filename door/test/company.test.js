'use strict';
// The company's part of the door (docs/adr/0054), against a stand-in company that hands out the
// frozen shapes (engine/test/company/fixtures). No program is started. The keys are throwaway ones.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const { tempFolder, placeFor, doorFor, ask, openLine } = require('./helpers');
const { openDoor } = require('../src/door');
const { main } = require('../bin/door');
const { statusOf } = require('../src/company');

const FIXTURES = path.join(__dirname, '..', '..', 'engine', 'test', 'company', 'fixtures');
const fixture = (name) => JSON.parse(fs.readFileSync(path.join(FIXTURES, `${name}.json`), 'utf8'));
const requests = fixture('requests');
const TOKEN = 't'.repeat(64);

function makeKey() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const { n, e } = publicKey.export({ format: 'jwk' });
  return { privateKey, n, e };
}
const OWNER = makeKey();
const OTHER = makeKey();
const sign = (wire, key = OWNER) => crypto.sign('sha256', Buffer.from(wire, 'base64url'), key.privateKey).toString('base64url');

// A company that keeps what it was asked and answers with the fixtures.
function standInCompany() {
  const calls = [];
  const opened = { given: null, wakes: 0, closed: 0 };
  const said = (name, answer) => (value) => { calls.push([name, value]); return answer; };
  const open = new Set([7, 8]);
  const company = {
    calls, open,
    home: () => fixture('home'),
    project: (id) => (id === 'p-1' ? fixture('project-gate') : id === 'p-4' ? { ...fixture('project-done'), id } : null),
    doc: (project, where) => { calls.push(['doc', project, where]); return where === 'docs/hallward/prd.md' ? { path: where, title: 'PRD', text: '# x' } : null; },
    openProject: (value) => { calls.push(['openProject', value]); return { ok: true, created: value.key !== 'again', project: 'p-9' }; },
    answerRound: said('answerRound', { ok: true }),
    changeAnswer: (value) => { calls.push(['changeAnswer', value]); return { ok: true, ...fixture('effect'), changed: value.preview !== true }; },
    answerPlayback: said('answerPlayback', { ok: true }),
    say: said('say', { ok: true }),
    answerQuestions: said('answerQuestions', { ok: true }),
    requestChange: said('requestChange', { ok: true }),
    addLink: said('addLink', { ok: true }),
    correctReference: said('correctReference', { ok: true }),
    hold: said('hold', { ok: true }),
    resume: said('resume', { ok: false, refused: [{ rule: 'not-on-hold', message: 'This project is not on hold.' }] }),
    setSettings: said('setSettings', { ok: true }),
    gateSlipFacts: (gate) => (open.has(gate) ? { ok: true, project: 'p-1', seat: 'client' } : gate > 90 ? null : { ok: false, ...fixture('refused') }),
    decideGate: (value) => { calls.push(['decideGate', value]); open.delete(value.gate); return { ok: true }; },
  };
  const makeCompany = (given) => { opened.given = given; return { company, wake: () => { opened.wakes += 1; }, settled: async () => {}, close: async () => { opened.closed += 1; }, usage: async () => null }; };
  return { company, opened, makeCompany };
}

async function companyDoor(t, { testSeat, owner = true, clock = { skew: 0 }, more = {} } = {}) {
  const base = path.join(tempFolder(t, 'hallward-company-'), 'company');
  const made = standInCompany();
  const opened = await openDoor({
    company: { base, townsDir: path.join(base, '..', 'towns'), claude: 'claude', plan: true, ...(testSeat === undefined ? {} : { testSeat }) },
    token: TOKEN, port: 0, now: () => new Date(Date.now() + clock.skew), makeCompany: made.makeCompany,
    ...(owner ? { ownerKey: { n: OWNER.n, e: OWNER.e } } : {}), ...more,
  });
  assert.equal(opened.ok, true, JSON.stringify(opened.refused));
  t.after(() => opened.door.close());
  const get = (where) => ask(opened.door, { path: where, token: TOKEN });
  const post = (where, body) => ask(opened.door, { method: 'POST', path: `/company/${where}`, token: TOKEN, body });
  return { door: opened.door, base, clock, get, post, ...made };
}
function refusedAs(seen, status, rule) {
  assert.equal(seen.body.refused && seen.body.refused[0].rule, rule, seen.raw);
  assert.equal(seen.status, status, seen.raw);
}
const settle = () => new Promise((resolve) => { setImmediate(resolve); });

test('the reads are the store\'s own shapes, and what is not there is 404', async (t) => {
  const { get, company } = await companyDoor(t);
  assert.deepEqual((await get('/company')).body, fixture('home'));
  assert.deepEqual((await get('/company/project?id=p-1')).body, fixture('project-gate'));
  assert.deepEqual((await get('/company/doc?project=p-1&path=docs%2Fhallward%2Fprd.md')).body, { path: 'docs/hallward/prd.md', title: 'PRD', text: '# x' });
  for (const id of ['p-404', '..%2Fp-1', '', 'p%201']) refusedAs(await get(`/company/project?id=${id}`), 404, 'no-such-project');
  refusedAs(await get('/company/project'), 404, 'no-such-project');
  company.calls.length = 0;
  for (const where of ['../company.db', 'docs/../../x.md', '/etc/passwd', 'C:/x.md', 'docs\\hallward\\prd.md', '.git/config', 'docs//x.md', 'a\u0000.md', '']) refusedAs(await get(`/company/doc?project=p-1&path=${encodeURIComponent(where)}`), 404, 'no-such-document');
  assert.deepEqual(company.calls, [], 'the store was asked for a path that is not plain');
});

test('every address of the company asks for the token, this computer and no foreign page', async (t) => {
  const { door, company } = await companyDoor(t);
  const all = [['GET', '/company'], ['GET', '/company/project?id=p-1'], ['GET', '/company/doc?project=p-1&path=x.md'],
    ...['open', 'round', 'change-answer', 'playback', 'say', 'answers', 'change', 'add-link', 'correct-reference', 'hold', 'resume', 'settings', 'gate-slip', 'gate', 'preview'].map((name) => ['POST', `/company/${name}`])];
  for (const [method, where] of all) {
    const body = method === 'POST' ? {} : undefined;
    refusedAs(await ask(door, { method, path: where, body }), 401, 'no-token');
    refusedAs(await ask(door, { method, path: where, body, token: 'x'.repeat(64) }), 401, 'wrong-token');
    refusedAs(await ask(door, { method, path: where, body, token: TOKEN, headers: { origin: 'http://evil.example' } }), 403, 'origin-not-allowed');
    refusedAs(await ask(door, { method, path: where, body, token: TOKEN, setHost: false, headers: { host: 'evil.example' } }), 403, 'host-not-this-computer');
    refusedAs(await ask(door, { method: method === 'GET' ? 'POST' : 'GET', path: where, token: TOKEN }), 405, 'wrong-method');
  }
  assert.deepEqual(company.calls, []);
});

test('what the window sends reaches the store as it is, is told on the line, and wakes the company', async (t) => {
  const { door, post, company, opened } = await companyDoor(t);
  const line = await openLine(door, TOKEN);
  t.after(() => line.close());
  await settle();
  const names = { round: 'answerRound', playback: 'answerPlayback', answers: 'answerQuestions', change: 'requestChange', 'add-link': 'addLink', 'correct-reference': 'correctReference', hold: 'hold', settings: 'setSettings' };
  for (const [where, method] of Object.entries(names)) {
    company.calls.length = 0;
    const before = opened.wakes;
    const project = requests[where].project || null;
    const seen = await post(where, { ...requests[where], extra: 'never handed on' });
    assert.equal(seen.status, 200, seen.raw);
    assert.deepEqual(seen.body, { done: true, project });
    assert.deepEqual(company.calls, [[method, requests[where]]]);
    const { data } = await line.next('changed');
    assert.equal(data.what, 'company');
    assert.equal(data.project, project);
    await settle();
    assert.equal(opened.wakes, before + 1, where);
  }
  assert.equal((await post('say', requests.say)).status, 200);
  assert.deepEqual(company.calls.at(-1), ['say', { ...requests.say, who: 'person' }]);
  // Words with no project make no project.
  refusedAs(await post('say', { ...requests.say, project: null }), 400, 'not-understood');
  await line.next('changed');
  // The store's own refusal, with nothing told and nobody woken.
  const wakes = opened.wakes;
  refusedAs(await post('resume', requests.resume), 409, 'not-on-hold');
  await settle();
  assert.equal(opened.wakes, wakes);
  assert.equal(line.events().length, 1, 'only the line\'s own opening is left'); // "open"
});

test('a project is opened from the form; the same press twice makes one', async (t) => {
  const { post, company, opened } = await companyDoor(t);
  const made = await post('open', requests.open);
  assert.equal(made.status, 201, made.raw);
  assert.deepEqual(made.body, { created: true, project: 'p-9' });
  assert.deepEqual(company.calls, [['openProject', requests.open]]);
  const again = await post('open', { ...requests.open, key: 'again' });
  assert.equal(again.status, 200);
  assert.deepEqual(again.body, { created: false, project: 'p-9' });
  for (const wrong of [{ need: 5 }, { files: [{ name: 'x.png' }] }, { files: 'x' }, { links: [1] }]) refusedAs(await post('open', { ...requests.open, ...wrong }), 400, 'not-understood');
  assert.equal(company.calls.length, 2);
  await settle();
  assert.equal(opened.given.claude, 'claude');
});

test('the opening form may be 8 MB and everything else 32 KB', async (t) => {
  const { post, company } = await companyDoor(t);
  const big = await post('open', { ...requests.open, files: [{ name: 'a.png', base64: 'A'.repeat(7 * 1024 * 1024) }] });
  assert.equal(big.status, 201, big.raw.slice(0, 200));
  assert.equal(company.calls.at(-1)[1].files[0].base64.length, 7 * 1024 * 1024);
  company.calls.length = 0;
  refusedAs(await post('change', { project: 'p-1', text: 'x'.repeat(33 * 1024) }), 413, 'too-big');
  assert.deepEqual(company.calls, []);
});

test('an opening form past 8 MB is refused and never reaches the store', async (t) => {
  const { door, company } = await companyDoor(t);
  // The door answers before the whole of it was sent and then cuts: either is a refusal.
  const seen = await ask(door, { method: 'POST', path: '/company/open', token: TOKEN, body: { ...requests.open, need: 'x'.repeat(9 * 1024 * 1024) } }).catch((error) => error);
  if (!(seen instanceof Error)) refusedAs(seen, 413, 'too-big');
  assert.deepEqual(company.calls, []);
});

test('looking at what a changed answer would touch changes nothing; doing it does', async (t) => {
  const { post, opened } = await companyDoor(t);
  await settle();
  const wakes = opened.wakes;
  const looked = await post('change-answer', requests['change-answer']);
  assert.equal(looked.status, 200);
  assert.deepEqual(looked.body, fixture('effect'));
  await settle();
  assert.equal(opened.wakes, wakes, 'a look woke the company');
  const done = await post('change-answer', { ...requests['change-answer'], preview: false });
  assert.deepEqual(done.body, { ...fixture('effect'), changed: true });
  await settle();
  assert.equal(opened.wakes, wakes + 1);
});

// ---- the answer at a gate ----

const GATE = { gate: 7, decision: 'go_with_change', text: 'בלי עיגול' };
async function slipFor(post, what = GATE) {
  const made = await post('gate-slip', what);
  assert.equal(made.status, 201, made.raw);
  return made.body.slip;
}

test('the slip says which gate, which decision, which project and which words, and is first in the answer', async (t) => {
  const { post } = await companyDoor(t);
  const made = await post('gate-slip', GATE);
  assert.ok(made.raw.startsWith('{"slip":"'));
  const lines = Buffer.from(made.body.slip, 'base64url').toString('utf8').split('\n');
  assert.deepEqual(lines.slice(0, 6), ['HallWard gate slip 1', 'gate: 7', 'decision: go_with_change', 'project: p-1', 'seat: client', `text: ${crypto.createHash('sha256').update(GATE.text).digest('hex')}`]);
  assert.deepEqual(lines.slice(6).map((l) => l.split(': ')[0]), ['issued', 'expires', 'nonce']);
  assert.equal(new Date(made.body.expires) - new Date(lines[6].slice(8)), 120000);
});

test('each of the five decisions is taken with its signed slip, for the gate\'s own seat, as a person\'s', async (t) => {
  for (const decision of ['go', 'go_with_change', 'recycle', 'hold', 'kill']) {
    const { post, company } = await companyDoor(t);
    const what = { gate: 7, decision, text: 'words' };
    refusedAs(await post('gate', what), 403, 'gate-needs-a-slip');
    const slip = await slipFor(post, what);
    const seen = await post('gate', { ...what, slip, signature: sign(slip), seat: 'owner', seat_kind: 'engine' });
    assert.equal(seen.status, 200, seen.raw);
    assert.deepEqual(company.calls, [['decideGate', { ...what, seat: 'client', seat_kind: 'person' }]]);
    refusedAs(await post('gate', { ...what, slip, signature: sign(slip) }), 409, 'gate-closed');
  }
});

test('a store that does not say the seat with the gate has it read from the gate itself', async (t) => {
  const { post, company } = await companyDoor(t);
  company.gateSlipFacts = () => ({ ok: true, project: 'p-1' });
  const slip = await slipFor(post);
  assert.equal((await post('gate', { ...GATE, slip, signature: sign(slip) })).status, 200);
  assert.equal(company.calls[0][1].seat, 'client');
  refusedAs(await post('gate-slip', { ...GATE, gate: 8 }), 409, 'slip-not-plain'); // the project shows gate 7 only
});

test('a slip answers nothing but the gate, the decision and the words it was made for', async (t) => {
  const { post, company } = await companyDoor(t);
  const slip = await slipFor(post);
  const signature = sign(slip);
  for (const other of [{ gate: 8 }, { decision: 'go' }, { decision: 'kill' }, { text: 'עם עיגול' }, { text: '' }, { text: `${GATE.text} ` }]) refusedAs(await post('gate', { ...GATE, ...other, slip, signature }), 409, 'slip-for-another-gate');
  refusedAs(await post('gate', { ...GATE, slip, signature: sign(slip, OTHER) }), 403, 'slip-not-signed');
  refusedAs(await post('gate', { ...GATE, slip, signature: 'AAAA' }), 403, 'slip-not-signed');
  refusedAs(await post('gate', { ...GATE, slip }), 403, 'gate-needs-a-slip');
  // Words the owner's key signed, but that this door never made.
  const forged = Buffer.from(Buffer.from(slip, 'base64url').toString('utf8').replace('gate: 7', 'gate: 8')).toString('base64url');
  refusedAs(await post('gate', { ...GATE, gate: 8, slip: forged, signature: sign(forged) }), 403, 'slip-unknown');
  // A newer slip of the same gate replaces the older one.
  const newer = await slipFor(post);
  refusedAs(await post('gate', { ...GATE, slip, signature }), 403, 'slip-unknown');
  assert.deepEqual(company.calls, []);
  assert.equal((await post('gate', { ...GATE, slip: newer, signature: sign(newer) })).status, 200);
});

test('a slip is good for two minutes, once, and only with the owner\'s key in the door', async (t) => {
  const old = await companyDoor(t);
  const slip = await slipFor(old.post);
  old.clock.skew = 121 * 1000;
  refusedAs(await old.post('gate', { ...GATE, slip, signature: sign(slip) }), 409, 'slip-too-old');

  const twice = await companyDoor(t);
  // The store refuses after the slip was spent: the same slip is still never good again.
  twice.company.decideGate = () => ({ ok: false, refused: [{ rule: 'store-busy', message: 'busy' }] });
  const once = await slipFor(twice.post);
  refusedAs(await twice.post('gate', { ...GATE, slip: once, signature: sign(once) }), 503, 'store-busy');
  refusedAs(await twice.post('gate', { ...GATE, slip: once, signature: sign(once) }), 409, 'slip-used');

  const both = await companyDoor(t);
  const one = await slipFor(both.post);
  const seen = await Promise.all([1, 2].map(() => both.post('gate', { ...GATE, slip: one, signature: sign(one) })));
  assert.deepEqual(seen.map((s) => s.status).sort(), [200, 409]);
  assert.equal(both.company.calls.length, 1);

  const keyless = await companyDoor(t, { owner: false });
  const unsigned = await slipFor(keyless.post);
  refusedAs(await keyless.post('gate', { ...GATE, slip: unsigned, signature: sign(unsigned) }), 409, 'no-owner-key');
  assert.deepEqual(keyless.company.calls, []);
});

test('a gate that is closed, unknown or misread gives no slip', async (t) => {
  const { post } = await companyDoor(t);
  refusedAs(await post('gate-slip', { ...GATE, gate: 3 }), 409, 'gate-closed');
  refusedAs(await post('gate-slip', { ...GATE, gate: 99 }), 404, 'no-such-gate');
  for (const wrong of [{ gate: '7' }, { gate: 0 }, { decision: 'yes' }, { decision: null }, { text: 5 }]) refusedAs(await post('gate-slip', { ...GATE, ...wrong }), 400, 'not-understood');
});

test('only a door opened with a test seat takes an answer with no slip, and records it as a test\'s', async (t) => {
  for (const testSeat of [undefined, false]) {
    const { post, company } = await companyDoor(t, { testSeat });
    refusedAs(await post('gate', { ...GATE, seat_kind: 'test', testSeat: true }), 403, 'gate-needs-a-slip');
    assert.deepEqual(company.calls, []);
  }
  const seat = await companyDoor(t, { testSeat: true });
  const slip = await slipFor(seat.post);
  // Half a slip, or a wrong signature, is refused there too.
  refusedAs(await seat.post('gate', { ...GATE, slip }), 403, 'gate-needs-a-slip');
  refusedAs(await seat.post('gate', { ...GATE, slip, signature: sign(slip, OTHER) }), 403, 'slip-not-signed');
  assert.equal((await seat.post('gate', GATE)).status, 200);
  assert.equal(seat.company.calls[0][1].seat_kind, 'test');
  const what = { ...GATE, gate: 8 };
  const signed = await slipFor(seat.post, what);
  assert.equal((await seat.post('gate', { ...what, slip: signed, signature: sign(signed) })).status, 200);
  assert.equal(seat.company.calls[1][1].seat_kind, 'test', 'a signed answer on a test door is a test too');
});

// ---- the door around it ----

test('the engine\'s own changes are told on the line, and the company is woken when the door opens and closed with it', async (t) => {
  const { door, opened } = await companyDoor(t);
  await settle();
  assert.equal(opened.wakes, 1);
  const line = await openLine(door, TOKEN);
  opened.given.onChange('p-1');
  assert.equal((await line.next('changed')).data.project, 'p-1');
  line.close();
  await door.close();
  assert.equal(opened.closed, 1);
});

test('a door opens the company or a town, never both, and each has only its own addresses', async (t) => {
  const { get, door, post } = await companyDoor(t);
  for (const where of ['/town', '/jobs', '/usage', '/money', '/company/nothing', '/companyx']) refusedAs(await get(where), 404, 'not-a-door');
  refusedAs(await ask(door, { method: 'POST', path: '/sentence', token: TOKEN, body: { key: 'k', text: 'x' } }), 404, 'not-a-door');
  refusedAs(await ask(door, { method: 'POST', path: '/line', token: TOKEN, body: {} }), 405, 'wrong-method');
  assert.equal(door.realRuns, 'plan');
  refusedAs(await post('hold', '[]'), 400, 'not-understood');
  refusedAs(await post('hold', '{'), 400, 'not-json');

  const place = placeFor(t);
  const old = await doorFor(t, place);
  refusedAs(await ask(old.door, { path: '/company', token: old.token }), 404, 'not-a-door');
  assert.ok(!Object.keys(require.cache).some((file) => file.includes(path.join('engine', 'src', 'company'))), 'a door of a town loaded the company');

  const base = path.join(tempFolder(t), 'company');
  const setting = { base, claude: 'claude', plan: true };
  const { makeCompany } = standInCompany();
  for (const wrong of [{ company: { ...setting, plan: false } }, { company: { ...setting, base: 'here' } }, { company: { ...setting, claude: '' } }, { company: { ...setting, body: 1 } }, { company: { ...setting, testSeat: 'yes' } },
    { company: setting, townDir: place.dir }, { company: setting, dataDir: place.data }, { company: setting, ownComputer: {} }, { company: setting, beyond: true }]) {
    const seen = await openDoor({ token: TOKEN, port: 0, makeCompany, ...wrong });
    assert.equal(seen.ok, false);
    assert.equal(seen.refused[0].rule, 'company');
  }
  assert.equal((await openDoor({ company: setting, port: 0, makeCompany })).refused[0].rule, 'company', 'a company with no token handed in');
  const failing = await openDoor({ company: setting, token: TOKEN, port: 0, makeCompany: () => { throw new Error('the file is newer'); } });
  assert.match(failing.refused[0].message, /the file is newer/);
});

test('the start command reads the words of the company, and refuses them mixed with a town\'s', async () => {
  const words = ['--company', path.resolve('/x/company'), '--claude', 'claude', '--plan', '--token-from-stdin'];
  const run = async (argv) => { const out = []; const seen = await main(argv, { out: (l) => out.push(l), err: () => {}, env: {}, input: new PassThrough() }); return { ...seen, out }; };
  const without = (word, n = 1) => { const copy = [...words]; copy.splice(copy.indexOf(word), n); return copy; };
  for (const wrong of [without('--plan'), without('--claude', 2), without('--token-from-stdin'), ['town', ...words], [...words, '--data', 'd'], [...words, '--own-computer'], [...words, '--work', 'w'], [...words, '--port', '1'],
    ['town', '--data', 'd', '--test-seat'], ['town', '--data', 'd', '--towns', 't']]) assert.equal((await run(wrong)).code, 2, wrong.join(' '));
  // The seam that hands in another company is the tests' alone.
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', 'bin', 'door.js'), 'utf8'), /makeCompany/);
});

test('a refusal the store names itself gets a status a page understands', () => {
  for (const [rule, status] of [['no-such-project', 404], ['gate-closed', 409], ['spec-not-complete', 409], ['text-empty', 400], ['need-too-long', 400], ['files-too-big', 413], ['store-busy', 503], ['no-project', 404], ['no-gate', 404], ['no-doc', 404], ['no-owner-key', 409], ['answers', 400], ['shape', 400], ['busy', 503], [undefined, 409]]) assert.equal(statusOf(rule), status, rule);
});
