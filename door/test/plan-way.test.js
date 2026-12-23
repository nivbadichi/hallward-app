'use strict';
// A real run through the door on the person's own Claude plan (docs/adr/0045). The door is opened
// with { work, claude, plan: true } (the command: --own-computer --plan): it takes no gatekeeper,
// and a sentence that asks for a real run is done by the person's own Claude program, signed in by
// him. Nothing real happens here: the program that stands in for Claude (engine/test/fake-claude.js)
// runs inside the sealed container, and the key the surroundings hold is the made-up
// `fake-key-for-tests-0001`.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const { placeFor, openWithMoney, doorFor, ask, fromData, tempFolder } = require('./helpers');
const { main, STDIN_FLAG, GATE_LINE, PORT_LINE, WAY_LINE } = require('../bin/door');
const { openDoor } = require('../src/door');

const FAKE = path.join(__dirname, '..', '..', 'engine', 'test', 'fake-claude.js');
const THE_KEY = 'fake-key-for-tests-0001';
const SECRET = 'launch-secret-0123456789abcdefghijklmnopqrstuvwxyz';
const HANDED = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
const KEY_NAMES = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_CUSTOM_HEADERS'];
const sentence = (door, token, body) => ask(door, { method: 'POST', path: '/sentence', token, body: { key: 'k1', text: 'Hello from the app.', ...body } });
const work = (t) => path.join(tempFolder(t, 'hallward-work-'), 'work');
const planSettings = (t) => ({ ownComputer: { work: work(t), claude: FAKE, plan: true } });

// Sets names in this process's surroundings for one test, and puts them back after it.
function surroundings(t, values) {
  const before = Object.fromEntries(Object.keys(values).map((name) => [name, process.env[name]]));
  Object.assign(process.env, values);
  t.after(() => { for (const [name, value] of Object.entries(before)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; } });
}

// What the stand-in program records, read from the surroundings the door's body is started with.
function fakeClaude(t, mode) {
  const logFile = path.join(tempFolder(t, 'hallward-fake-'), 'calls.jsonl');
  surroundings(t, { FAKE_CLAUDE_LOG: logFile, FAKE_CLAUDE_MODE: mode });
  return () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []);
}

test('the plan way through the door: a real run starts with no gatekeeper, as the person\'s own user, and is handed no key or sign-in under any name', async (t) => {
  const calls = fakeClaude(t, 'ok');
  // The surroundings of the door hold every name a key or a sign-in goes by: none may reach the run.
  surroundings(t, Object.fromEntries(KEY_NAMES.map((name) => [name, name === 'ANTHROPIC_BASE_URL' ? 'http://127.0.0.1:9' : THE_KEY])));
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place, planSettings(t));
  assert.equal(door.realRuns, 'plan');
  const seen = await sentence(door, token, { real: true });
  assert.equal(seen.status, 201, seen.raw);
  await door.settled();

  assert.equal(calls().length, 1);
  const [made] = calls();
  assert.equal(made.agent, 'douglas');
  assert.deepEqual(made.keyNames, [], 'a name a key or a sign-in goes by reached the run');
  assert.equal(made.baseUrl, undefined);
  assert.equal(made.key, undefined);
  assert.equal(made.foundTheKey, false);
  assert.ok(!made.args.includes('--bare'));
  assert.ok(made.args.includes('--settings'), 'every act of the run is looked at first');
  assert.ok(!made.args.includes('--max-budget-usd'), 'on the person\'s own plan no dollar cap is passed (ADR-0050)');

  const [run] = fromData(place, (db) => db.prepare('SELECT outcome, result_json FROM runs').all());
  assert.equal(run.outcome, 'result');
  assert.equal(JSON.parse(run.result_json).walled_off, false);
  const lines = fromData(place, (db) => db.prepare("SELECT text FROM timeline WHERE kind = 'run_not_walled'").all());
  assert.equal(lines.length, 1);
  assert.match(lines[0].text, /paid for by your own Claude plan/);
});

test('the plan way through the door takes no gatekeeper, and a sentence that asks for no real run is still done by the stand-in', async (t) => {
  const calls = fakeClaude(t, 'ok');
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place, planSettings(t));
  assert.deepEqual(door.setGatekeeper({ address: 'http://127.0.0.1:4000', secret: SECRET }), { ok: false, reason: 'this door runs on the person\'s own Claude plan and takes no gatekeeper' });
  assert.equal((await sentence(door, token, {})).status, 201);
  await door.settled();
  assert.equal(calls().length, 0, 'no program was started');
});

test('the setting of the plan way is checked: plan is true or absent, and nothing else rides along', async (t) => {
  const place = placeFor(t);
  for (const ownComputer of [{ work: work(t), claude: FAKE, plan: 'yes' }, { work: work(t), claude: FAKE, plan: 1 }, { work: work(t), claude: FAKE, plan: true, secret: SECRET }]) {
    const opened = await openDoor({ townDir: place.dir, dataDir: place.data, port: 0, ownComputer });
    assert.equal(opened.ok, false, JSON.stringify(ownComputer));
    assert.equal(opened.refused[0].rule, 'own-computer');
  }
  // The key way is as it was: the door says so, and waits for its gatekeeper.
  const { door } = await doorFor(t, place, { ownComputer: { work: work(t), claude: FAKE } });
  assert.equal(door.realRuns, 'key');
});

test('the door\'s command: --own-computer --plan says the way right after the port, takes no gatekeeper line, and never says a secret', async (t) => {
  const place = placeFor(t);
  openWithMoney(place);
  const said = [];
  const told = [];
  const input = new PassThrough();
  input.write(`${HANDED}\n`);
  const opened = await main([place.dir, '--data', place.data, STDIN_FLAG, '--own-computer', '--plan', '--work', work(t), '--claude', FAKE], { out: (line) => said.push(line), err: (line) => told.push(line), env: {}, input });
  assert.equal(opened.code, 0, said.join('\n'));
  t.after(async () => { await opened.door.close(); await opened.door.settled(); });
  assert.ok(said[0].startsWith(PORT_LINE), 'the port still comes first and alone');
  assert.equal(said[1], `${WAY_LINE}plan`);
  input.write(`gatekeeper http://127.0.0.1:4000 ${SECRET}\n`);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.deepEqual(said.filter((line) => line.startsWith(GATE_LINE)), [`${GATE_LINE}refused`]);
  assert.ok(told.some((line) => /takes no gatekeeper/.test(line)));
  assert.ok(!said.concat(told).join('\n').includes(SECRET), 'the secret was never said');
  assert.ok(!said.concat(told).join('\n').includes(HANDED), 'the token was never said');
});

test('the door\'s command: the key way says its way too; --plan goes with --own-computer only', async (t) => {
  const place = placeFor(t);
  const said = [];
  const input = new PassThrough();
  input.write(`${HANDED}\n`);
  const opened = await main([place.dir, '--data', place.data, STDIN_FLAG, '--own-computer', '--work', work(t), '--claude', FAKE], { out: (line) => said.push(line), err: () => {}, env: {}, input });
  assert.equal(opened.code, 0, said.join('\n'));
  t.after(async () => { await opened.door.close(); await opened.door.settled(); });
  assert.equal(said[1], `${WAY_LINE}key`);
  const run = (flags) => main([place.dir, '--data', place.data, ...flags], { out: () => {}, err: () => {}, env: {}, input: new PassThrough() });
  assert.equal((await run([STDIN_FLAG, '--plan'])).code, 2, 'a plan alone does not switch anything on');
  assert.equal((await run([STDIN_FLAG, '--plan', '--work', work(t)])).code, 2);
  // Without the setting the door says no way at all.
  const plainSaid = [];
  const plainInput = new PassThrough();
  plainInput.write(`${HANDED}\n`);
  const plain = await main([place.dir, '--data', place.data, STDIN_FLAG], { out: (line) => plainSaid.push(line), err: () => {}, env: {}, input: plainInput });
  t.after(async () => { await plain.door.close(); await plain.door.settled(); });
  assert.ok(!plainSaid.some((line) => line.startsWith(WAY_LINE)));
});
