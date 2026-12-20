'use strict';
// A real run through the door (docs/adr/0040 decision 5): the door may ask for one only in the
// setting of the person's own computer, and only when a gatekeeper that holds a key answers.
// Nothing real happens here: the program that stands in for Claude, a stand-in for Anthropic and
// the made-up key `fake-key-for-tests-0001`, all inside the sealed container.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const { placeFor, openWithMoney, doorFor, ask, fromData, tempFolder } = require('./helpers');
const { main, STDIN_FLAG, GATE_LINE } = require('../bin/door');
const { openDoor } = require('../src/door');
const { startOwnComputer } = require('../../engine/gatekeeper/gatekeeper');
const { createFakeAnthropic } = require('../../engine/test/fake-anthropic');

const FAKE = path.join(__dirname, '..', '..', 'engine', 'test', 'fake-claude.js');
const THE_KEY = 'fake-key-for-tests-0001';
const SECRET = 'launch-secret-0123456789abcdefghijklmnopqrstuvwxyz';
const HANDED = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
const listen = (server) => new Promise((resolve) => { server.listen(0, '127.0.0.1', () => resolve(server.address().port)); });
const events = (place) => fromData(place, (db) => db.prepare('SELECT COUNT(*) AS n FROM events').get().n);
const sentence = (door, token, body) => ask(door, { method: 'POST', path: '/sentence', token, body: { key: 'k1', text: 'Hello from the app.', ...body } });
const ownSettings = (t) => ({ ownComputer: { work: path.join(tempFolder(t, 'hallward-work-'), 'work'), claude: FAKE } });

// What the stand-in program records, read from the environment the door's body is started with.
function fakeClaude(t, mode) {
  const home = tempFolder(t, 'hallward-fake-');
  const logFile = path.join(home, 'calls.jsonl');
  const before = { log: process.env.FAKE_CLAUDE_LOG, mode: process.env.FAKE_CLAUDE_MODE };
  process.env.FAKE_CLAUDE_LOG = logFile;
  process.env.FAKE_CLAUDE_MODE = mode;
  t.after(() => { for (const [name, value] of [['FAKE_CLAUDE_LOG', before.log], ['FAKE_CLAUDE_MODE', before.mode]]) { if (value === undefined) delete process.env[name]; else process.env[name] = value; } });
  return () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []);
}

// A gatekeeper as the app starts it, in front of a stand-in for Anthropic.
async function gatekeeperUp(t) {
  const anthropic = createFakeAnthropic({ expectedKey: THE_KEY });
  const upstreamPort = await listen(anthropic);
  const input = new PassThrough();
  input.end(`key ${THE_KEY}\nsecret ${SECRET}\n`);
  const said = [];
  const started = await startOwnComputer({ input, env: {}, out: (line) => said.push(line), upstream: { protocol: 'http:', host: '127.0.0.1', port: upstreamPort } });
  assert.equal(started.code, 0, said.join('\n'));
  const down = () => { started.server.closeAllConnections(); started.server.close(); };
  t.after(() => { down(); anthropic.closeAllConnections(); anthropic.close(); });
  return { anthropic, address: `http://127.0.0.1:${started.port}`, down, port: started.port };
}

// ---------- without a real run asked for, the door is what it was ----------

test('in the setting of the person\'s own computer a sentence that asks for no real run is still done by the stand-in, and the program that starts Claude is never loaded', async (t) => {
  const calls = fakeClaude(t, 'ok');
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place, ownSettings(t));
  assert.equal((await sentence(door, token, {})).status, 201);
  await door.settled();
  assert.equal(calls().length, 0, 'no program was started');
  assert.deepEqual(Object.keys(require.cache).filter((file) => /body-claude\.js$/.test(file)), [], 'the file that starts Claude was never loaded');
  const [run] = fromData(place, (db) => db.prepare('SELECT result_json, checked_json FROM runs').all());
  assert.deepEqual(JSON.parse(run.checked_json), ['the stand-in agent looked and found nothing to do']);
});

// ---------- outside the mode ----------

test('a real run asked for outside the setting of the person\'s own computer is refused by name, and the sentence is not taken', async (t) => {
  const calls = fakeClaude(t, 'ok');
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place);
  const seen = await sentence(door, token, { real: true });
  assert.equal(seen.status, 409);
  assert.equal(seen.body.refused[0].rule, 'real-run-outside-own-computer');
  assert.equal(events(place), 0, 'nothing was made in the town');
  assert.equal(calls().length, 0);
  // And the door has no way to be handed a gatekeeper outside the mode.
  assert.deepEqual(door.setGatekeeper({ address: 'http://127.0.0.1:4000', secret: SECRET }), { ok: false, reason: 'this door was not opened in the setting of the person\'s own computer' });
});

test('"real" is true or false', async (t) => {
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place, ownSettings(t));
  for (const real of ['yes', 1, null, {}, []]) {
    const seen = await sentence(door, token, { real });
    assert.equal(seen.status, 400, JSON.stringify(real));
    assert.equal(seen.body.refused[0].rule, 'not-understood');
  }
  assert.equal(events(place), 0);
});

test('the setting itself is checked: a work folder inside the town, or no folder, opens no door', async (t) => {
  const place = placeFor(t);
  for (const ownComputer of [{ work: path.join(place.dir, 'work') }, {}, null, 'work', { work: '' }, { work: tempFolder(t), claude: '' }]) {
    const opened = await openDoor({ townDir: place.dir, dataDir: place.data, port: 0, ownComputer });
    if (ownComputer === null) { assert.equal(opened.ok, true); await opened.door.close(); continue; }
    assert.equal(opened.ok, false, JSON.stringify(ownComputer));
    assert.equal(opened.refused[0].rule, 'own-computer');
  }
});

// ---------- without a gatekeeper that holds a key ----------

test('a real run asked for before any gatekeeper was named is refused by name, and the sentence is not taken', async (t) => {
  const calls = fakeClaude(t, 'ok');
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place, ownSettings(t));
  const seen = await sentence(door, token, { real: true });
  assert.equal(seen.status, 409);
  assert.equal(seen.body.refused[0].rule, 'real-run-needs-a-gatekeeper');
  assert.equal(events(place), 0);
  assert.equal(calls().length, 0);
});

test('a gatekeeper that is named but is not there, or does not hold a key, or is not the gatekeeper, does not count', async (t) => {
  const calls = fakeClaude(t, 'ok');
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place, ownSettings(t));
  // Nothing listens at the address.
  const empty = http.createServer();
  const closedPort = await listen(empty);
  await new Promise((resolve) => empty.close(resolve));
  assert.deepEqual(door.setGatekeeper({ address: `http://127.0.0.1:${closedPort}`, secret: SECRET }), { ok: true });
  assert.equal((await sentence(door, token, { real: true })).body.refused[0].rule, 'real-run-needs-a-gatekeeper');

  for (const answer of [{ status: 200, text: 'the gatekeeper is up\n' }, { status: 401, text: 'holds a key' }, { status: 200, text: '' }, { status: 500, text: 'the gatekeeper is up and holds a key' }]) {
    const place2 = placeFor(t);
    openWithMoney(place2);
    const other = await doorFor(t, place2, ownSettings(t));
    const impostor = http.createServer((req, res) => { res.writeHead(answer.status); res.end(answer.text); });
    const port = await listen(impostor);
    t.after(() => { impostor.closeAllConnections(); impostor.close(); });
    assert.equal(other.door.setGatekeeper({ address: `http://127.0.0.1:${port}`, secret: SECRET }).ok, true);
    const seen = await sentence(other.door, other.token, { real: true });
    assert.equal(seen.body.refused[0].rule, 'real-run-needs-a-gatekeeper', JSON.stringify(answer));
    assert.equal(events(place2), 0);
  }
  assert.equal(events(place), 0);
  assert.equal(calls().length, 0, 'no program was started');
});

test('the gatekeeper is named once, on this computer, with a secret that could be one; the same again is taken, another is refused', async (t) => {
  const place = placeFor(t);
  const { door } = await doorFor(t, place, ownSettings(t));
  for (const bad of [
    { address: 'http://example.org:4000', secret: SECRET }, { address: 'https://127.0.0.1:4000', secret: SECRET }, { address: 'http://127.0.0.1', secret: SECRET },
    { address: 'http://127.0.0.1:4000/x', secret: SECRET }, { address: 'http://127.0.0.1:4000', secret: 'short' }, { address: 'http://127.0.0.1:4000', secret: undefined }, {}, undefined,
  ]) {
    const refused = door.setGatekeeper(bad);
    assert.equal(refused.ok, false, JSON.stringify(bad));
    assert.ok(!String(refused.reason).includes(SECRET), 'a refusal never says the secret');
  }
  assert.deepEqual(door.setGatekeeper({ address: 'http://127.0.0.1:4000', secret: SECRET }), { ok: true });
  assert.deepEqual(door.setGatekeeper({ address: 'http://127.0.0.1:4000', secret: SECRET }), { ok: true });
  assert.equal(door.setGatekeeper({ address: 'http://127.0.0.1:4001', secret: SECRET }).ok, false);
  assert.equal(door.setGatekeeper({ address: 'http://127.0.0.1:4000', secret: `${SECRET}x` }).ok, false);
});

// ---------- a real run through the door ----------

test('a real run: the sentence is taken, the program is started as the person\'s own user without a wall, thinks through the gatekeeper, and never holds the key', async (t) => {
  const calls = fakeClaude(t, 'think');
  const place = placeFor(t);
  openWithMoney(place);
  const g = await gatekeeperUp(t);
  const { door, token } = await doorFor(t, place, ownSettings(t));
  assert.equal(door.setGatekeeper({ address: g.address, secret: SECRET }).ok, true);
  const seen = await sentence(door, token, { real: true });
  assert.equal(seen.status, 201, seen.raw);
  await door.settled();

  assert.equal(calls().length, 1);
  const [made] = calls();
  assert.equal(made.agent, 'douglas');
  assert.equal(made.baseUrl, g.address);
  assert.equal(made.key, SECRET, 'the run brings the launch secret where a key goes');
  assert.equal(made.foundTheKey, false, 'it was never handed the key');
  assert.ok(made.args.includes('--settings'), 'every act of the run is looked at first');
  assert.equal(made.args[made.args.indexOf('--max-budget-usd') + 1], '1');
  assert.equal(g.anthropic.seen.length, 1);
  assert.equal(g.anthropic.seen[0].key_was, 'the real one');

  const [run] = fromData(place, (db) => db.prepare('SELECT outcome, result_json FROM runs').all());
  assert.equal(run.outcome, 'result');
  const result = JSON.parse(run.result_json);
  assert.equal(result.text, 'THOUGHT: status 200, key was the real one');
  assert.equal(result.walled_off, false);
  const lines = fromData(place, (db) => db.prepare("SELECT text FROM timeline WHERE kind = 'run_not_walled'").all());
  assert.equal(lines.length, 1);
  assert.match(lines[0].text, /not walled off/);
});

test('once a real run was asked for, a gatekeeper that has gone leaves the next sentence refused and nothing taken', async (t) => {
  const calls = fakeClaude(t, 'think');
  const place = placeFor(t);
  openWithMoney(place);
  const g = await gatekeeperUp(t);
  const { door, token } = await doorFor(t, place, ownSettings(t));
  door.setGatekeeper({ address: g.address, secret: SECRET });
  assert.equal((await sentence(door, token, { real: true })).status, 201);
  await door.settled();
  const before = events(place);
  g.down();
  const seen = await sentence(door, token, { key: 'k2', real: true });
  assert.equal(seen.status, 409);
  assert.equal(seen.body.refused[0].rule, 'real-run-needs-a-gatekeeper');
  assert.equal(events(place), before);
  assert.equal(calls().length, 1);
});

test('M8: a real run is asked for per sentence: a sentence with real false after a real one wakes no real program, and is done by the stand-in', async (t) => {
  const calls = fakeClaude(t, 'think');
  const place = placeFor(t);
  openWithMoney(place);
  const g = await gatekeeperUp(t);
  const { door, token } = await doorFor(t, place, ownSettings(t));
  door.setGatekeeper({ address: g.address, secret: SECRET });
  assert.equal((await sentence(door, token, { real: true })).status, 201);
  await door.settled();
  assert.equal(calls().length, 1);
  const second = await sentence(door, token, { key: 'k2', text: 'Another one, no real run.', real: false });
  assert.equal(second.status, 201, second.raw);
  await door.settled();
  assert.equal(calls().length, 1, 'the real program was not started again for a sentence that did not ask for it');
  assert.equal(g.anthropic.seen.length, 1, 'nothing more went to the model through the gatekeeper');
  const runs = fromData(place, (db) => db.prepare('SELECT outcome FROM runs ORDER BY id').all());
  assert.equal(runs.length, 2);
  assert.ok(runs.every((run) => run.outcome === 'result' || run.outcome === 'answered' || run.outcome), 'the second job was done');
});

// ---------- the command ----------

test('the door\'s command: --own-computer takes the gatekeeper from a line of standard input, answers taken or refused, and never says the secret', async (t) => {
  const place = placeFor(t);
  openWithMoney(place);
  const work = path.join(tempFolder(t, 'hallward-work-'), 'work');
  const said = [];
  const told = [];
  const input = new PassThrough();
  input.write(`${HANDED}\n`);
  const opened = await main([place.dir, '--data', place.data, STDIN_FLAG, '--own-computer', '--work', work, '--claude', FAKE], { out: (line) => said.push(line), err: (line) => told.push(line), env: {}, input });
  assert.equal(opened.code, 0, said.join('\n'));
  t.after(async () => { await opened.door.close(); await opened.door.settled(); });
  for (const line of ['gatekeeper http://127.0.0.1:4000 short', `gatekeeper http://example.org:4000 ${SECRET}`, 'gatekeeper', `gatekeeper http://127.0.0.1:4000 ${SECRET} extra`]) input.write(`${line}\n`);
  input.write(`gatekeeper http://127.0.0.1:4000 ${SECRET}\n`);
  input.write(`gatekeeper http://127.0.0.1:4000 ${SECRET}\n`);
  input.write(`gatekeeper http://127.0.0.1:4001 ${SECRET}\n`);
  await new Promise((resolve) => setTimeout(resolve, 100));
  const word = (taken) => `${GATE_LINE}${taken ? 'taken' : 'refused'}`;
  assert.deepEqual(said.filter((line) => line.startsWith(GATE_LINE)), [false, false, false, false, true, true, false].map(word));
  assert.ok(!said.concat(told).join('\n').includes(SECRET), 'the secret was never said');
});

test('the door\'s command: the setting goes with the handed token and a work folder, and nothing else switches it on', async (t) => {
  const place = placeFor(t);
  const work = path.join(tempFolder(t, 'hallward-work-'), 'work');
  const said = [];
  const run = (flags, extra = {}) => main([place.dir, '--data', place.data, ...flags], { out: (line) => said.push(line), err: () => {}, env: {}, input: new PassThrough(), ...extra });
  assert.equal((await run(['--own-computer', '--work', work])).code, 2, 'without the handed token');
  assert.equal((await run([STDIN_FLAG, '--own-computer'])).code, 2, 'without a work folder');
  assert.equal((await run([STDIN_FLAG, '--work', work])).code, 2, 'a work folder alone does not switch it on');
  assert.equal((await run([STDIN_FLAG, '--claude', FAKE])).code, 2);
  // Without the setting the door takes no gatekeeper line: it is ignored like any other.
  const input = new PassThrough();
  input.write(`${HANDED}\n`);
  const told = [];
  const plain = await main([place.dir, '--data', place.data, STDIN_FLAG], { out: (line) => said.push(line), err: (line) => told.push(line), env: {}, input });
  t.after(async () => { await plain.door.close(); await plain.door.settled(); });
  input.write(`gatekeeper http://127.0.0.1:4000 ${SECRET}\n`);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.ok(said.some((line) => line === `${GATE_LINE}refused`));
  assert.ok(told.some((line) => /not opened in the setting of the person's own computer/.test(line)));
  assert.ok(!said.concat(told).join('\n').includes(SECRET));
});
