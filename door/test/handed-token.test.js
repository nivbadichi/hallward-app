'use strict';
// The door for the app on the person's own computer (docs/adr/0039 decision 3): the program that
// starts it hands it the token as the first line of standard input. In that mode the door writes
// no token file, takes a free port on 127.0.0.1 and prints it first, allows no page origin, never
// says the token, and closes when its standard input ends.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { PassThrough } = require('node:stream');
const crypto = require('node:crypto');
const { placeFor, openWithMoney, ask, openLine } = require('./helpers');
const { main, STDIN_FLAG, PORT_LINE, KEY_LINE } = require('../bin/door');
const { openDoor } = require('../src/door');
const { TOKEN_FILE } = require('../src/proof');

const HANDED = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
const everyFileIn = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map(String) : []);

// Starts the door through its command, with the given lines as its standard input. `told` is what
// the door said on standard error.
async function started(t, place, { lines = [`${HANDED}\n`], flags = [], end = false } = {}) {
  const said = [];
  const told = [];
  const input = new PassThrough();
  for (const line of lines) input.write(line);
  if (end) input.end();
  const result = await main([place.dir, '--data', place.data, STDIN_FLAG, ...flags], { out: (line) => said.push(line), err: (line) => told.push(line), env: {}, input });
  if (result.door) t.after(async () => { await result.door.close(); await result.door.settled(); });
  return { ...result, said, told, input };
}

test('a handed token: the port is printed first, the token opens the door, and no token file is written', async (t) => {
  const place = placeFor(t);
  openWithMoney(place);
  const { code, door, said } = await started(t, place);
  assert.equal(code, 0);
  assert.equal(said[0], `${PORT_LINE}${door.port}`, 'the first line is the port alone');
  assert.match(said[0], /^HALLWARD_DOOR_PORT=[0-9]{1,5}$/);
  assert.notEqual(door.port, 0);
  assert.equal(door.host, '127.0.0.1');
  assert.equal(door.tokenFile, null);

  assert.equal((await ask(door, { token: HANDED })).status, 200);
  const line = await openLine(door, HANDED);
  assert.equal(line.status, 200);
  await line.next('open');
  const sent = await ask(door, { method: 'POST', path: '/sentence', token: HANDED, body: { key: 'handed-1', text: 'Hello from the app.' } });
  assert.equal(sent.status, 201);
  await line.next('changed');
  line.close();
  await door.settled();

  // Nothing the door wrote or said holds the token, and no token file exists anywhere it could be.
  assert.ok(!everyFileIn(place.data).some((name) => path.basename(name) === TOKEN_FILE || name.includes(TOKEN_FILE)), 'a token file was written');
  for (const name of everyFileIn(place.data)) {
    const file = path.join(place.data, name);
    if (fs.statSync(file).isFile()) assert.ok(!fs.readFileSync(file).includes(HANDED), `${name} holds the token`);
  }
  assert.ok(!said.join('\n').includes(HANDED), 'the door said the token');
});

test('a handed token: any other token, no token, and every request with an origin are refused', async (t) => {
  const place = placeFor(t);
  const { door } = await started(t, place);
  assert.equal((await ask(door, {})).status, 401);
  assert.equal((await ask(door, { token: HANDED.replace(/.$/, '1') })).status, 401);
  for (const origin of ['http://127.0.0.1:5173', 'http://tauri.localhost', 'null']) {
    const seen = await ask(door, { token: HANDED, headers: { origin } });
    assert.equal(seen.status, 403, origin);
    assert.equal(seen.body.refused[0].rule, 'origin-not-allowed', origin);
    assert.equal((await ask(door, { method: 'OPTIONS', headers: { origin } })).status, 403, origin);
  }
});

test('a handed token: the mode takes no address, port, origin or reach of its own', async (t) => {
  const place = placeFor(t);
  for (const flags of [['--port', '4790'], ['--host', '127.0.0.1'], ['--allow-origin', 'http://127.0.0.1:5173'], ['--beyond-this-computer']]) {
    const { code, door, said } = await started(t, place, { flags });
    if (door) await door.close();
    assert.equal(code, 2, flags.join(' '));
    assert.equal(door, undefined);
    assert.ok(!said.join('\n').includes(HANDED));
  }
});

test('a handed token: a line that is no token opens nothing, and its words are not repeated', async (t) => {
  const place = placeFor(t);
  const wrong = ['short\n', `${HANDED.slice(0, 31)}\n`, `${HANDED} ${HANDED}\n`, `${HANDED}"\n`, '\n', `${'a'.repeat(513)}\n`, 'b'.repeat(2000)];
  for (const line of wrong) {
    const { code, door, said } = await started(t, place, { lines: [line], end: true });
    if (door) await door.close();
    assert.equal(code, 1, JSON.stringify(line.slice(0, 20)));
    assert.equal(door, undefined);
    assert.ok(!said.join('\n').includes(line.trim().slice(0, 31) || 'no words at all'), 'the refused line was repeated');
    assert.ok(!said.some((s) => s.startsWith(PORT_LINE)), 'a port was printed');
  }
  assert.equal(fs.existsSync(path.join(place.data, TOKEN_FILE)), false);
});

test('a handed token: after a line that is no token the input is let go, though it was left open', async (t) => {
  const place = placeFor(t);
  const { code, door, input } = await started(t, place, { lines: ['short\n'] });
  if (door) await door.close();
  assert.equal(code, 1);
  assert.equal(input.destroyed, true, 'the input was kept, and would keep the program alive');
});

test('a handed token: when the input ends before a token came, nothing is opened', async (t) => {
  const place = placeFor(t);
  const { code, door, said } = await started(t, place, { lines: [], end: true });
  assert.equal(code, 1);
  assert.equal(door, undefined);
  assert.match(said.join('\n'), /no token came/);
});

test('a handed token: the token is the first line only, also when it arrives in pieces', async (t) => {
  const place = placeFor(t);
  const { code, door } = await started(t, place, { lines: [HANDED.slice(0, 10), `${HANDED.slice(10)}\r\nanother-line-that-is-not-a-token-at-all-000000\n`] });
  assert.equal(code, 0);
  assert.equal((await ask(door, { token: HANDED })).status, 200);
  assert.equal((await ask(door, { token: 'another-line-that-is-not-a-token-at-all-000000' })).status, 401);
});

test('a handed token: the end of the input is told, so the command can close the door', async (t) => {
  const place = placeFor(t);
  const { ended, input } = await started(t, place);
  let over = false;
  ended.then(() => { over = true; });
  await new Promise((r) => setImmediate(r));
  assert.equal(over, false, 'the input is still open');
  input.end();
  await ended;
});

test('openDoor: a token that is too short or holds other characters is refused and nothing listens', async (t) => {
  const place = placeFor(t);
  for (const token of ['', 'short', `${HANDED}\n`, `${HANDED} `, 42, null, undefined]) {
    const opened = await openDoor({ townDir: place.dir, dataDir: place.data, port: 0, token });
    if (opened.ok) await opened.door.close();   // a door that opened by mistake must not keep the suite waiting
    assert.equal(opened.ok, false, String(token));
    assert.equal(opened.refused[0].rule, 'token');
    assert.ok(!opened.refused[0].message.includes(HANDED));
  }
});

test('the command itself, started as the app starts it: port first, answers, and ends when its input ends', async (t) => {
  const place = placeFor(t);
  openWithMoney(place);
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'bin', 'door.js'), place.dir, '--data', place.data, STDIN_FLAG], { stdio: ['pipe', 'pipe', 'pipe'] });
  t.after(() => { child.kill('SIGKILL'); });
  let out = '';
  let err = '';
  child.stdout.setEncoding('utf8').on('data', (part) => { out += part; });
  child.stderr.setEncoding('utf8').on('data', (part) => { err += part; });
  const exited = new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));

  child.stdin.write(`${HANDED}\n`);
  while (!/\n/.test(out)) {
    if (child.exitCode !== null) assert.fail(`the door ended before it said its port: ${out}${err}`);
    await new Promise((r) => setTimeout(r, 20));
  }
  const first = /^HALLWARD_DOOR_PORT=([0-9]{1,5})\r?\n/.exec(out);
  assert.ok(first, `the first line is not the port: ${JSON.stringify(out.slice(0, 80))}`);
  const door = { host: '127.0.0.1', port: Number(first[1]) };
  assert.equal((await ask(door, { token: HANDED })).status, 200);
  assert.equal((await ask(door, {})).status, 401);

  child.stdin.end();
  const { code } = await exited;
  assert.equal(code, 0, err);
  assert.match(out, /The door is closed\./);
  assert.ok(!out.includes(HANDED) && !err.includes(HANDED), 'the door said the token');
  assert.equal(fs.existsSync(path.join(place.data, TOKEN_FILE)), false);
  await assert.rejects(ask(door, { token: HANDED }), 'the door still answers after its input ended');
});

// ---- the owner's key on the input (docs/adr/0039 decision 4) ----

const RSA = (bits = 2048) => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: bits });
  const { n, e } = publicKey.export({ format: 'jwk' });
  return { n, e, privateKey, line: `owner-key ${n} ${e}` };
};
const OWNER = RSA();
const OTHER = RSA();
const SMALL = RSA(1024);
const keyLines = (said) => said.filter((line) => line.startsWith(KEY_LINE));
const until = async (check) => {
  for (let i = 0; i < 300; i += 1) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail('what was waited for did not come');
};

// Makes one open yes question through the handed door and says which rule a yes with a slip and
// a bad signature meets: no-owner-key when the door holds no key, slip-not-signed when it does.
async function ruleOfAYes(t, place, door) {
  const sent = await ask(door, { method: 'POST', path: '/sentence', token: HANDED, body: { key: 'k', text: 'Please post the reply.' } });
  assert.equal(sent.status, 201);
  await door.settled();
  const [question] = (await ask(door, { path: '/questions', token: HANDED })).body.questions;
  const slip = (await ask(door, { method: 'POST', path: '/slip', token: HANDED, body: { question: question.id } })).body.slip;
  const seen = await ask(door, { method: 'POST', path: '/answer', token: HANDED, body: { question: question.id, answer: 'yes', slip, signature: 'AAAA' } });
  return seen.body.refused[0].rule;
}

test('an owner key in the same write as the token is taken, said on standard output, and works', async (t) => {
  const place = placeFor(t);
  openWithMoney(place, { pippa: true });
  const { code, door, said, told } = await started(t, place, { lines: [`${HANDED}\n${OWNER.line}\n`] });
  assert.equal(code, 0);
  assert.match(said[0], /^HALLWARD_DOOR_PORT=[0-9]{1,5}$/, 'the port is still first');
  await until(() => keyLines(said).length === 1);
  assert.deepEqual(keyLines(said), ['HALLWARD_OWNER_KEY=taken']);
  assert.equal(await ruleOfAYes(t, place, door), 'slip-not-signed');
  assert.deepEqual(told, []);
});

test('without an owner key the door says so: a yes meets no-owner-key', async (t) => {
  const place = placeFor(t);
  openWithMoney(place, { pippa: true });
  const { door, said } = await started(t, place);
  assert.equal(await ruleOfAYes(t, place, door), 'no-owner-key');
  assert.deepEqual(keyLines(said), []);
});

test('an owner key that comes while the door is opening, or any time later, is taken', async (t) => {
  const place = placeFor(t);
  openWithMoney(place, { pippa: true });
  const said = [];
  const input = new PassThrough();
  const opening = main([place.dir, '--data', place.data, STDIN_FLAG], { out: (line) => said.push(line), err: () => {}, env: {}, input });
  input.write(`${HANDED}\n`);
  await new Promise((resolve) => setImmediate(resolve));
  input.write(`${OWNER.line}\n`);
  const { door } = await opening;
  t.after(async () => { await door.close(); await door.settled(); });
  await until(() => keyLines(said).length === 1);
  assert.deepEqual(keyLines(said), ['HALLWARD_OWNER_KEY=taken']);
  assert.ok(said.findIndex((line) => line.startsWith(PORT_LINE)) < said.indexOf('HALLWARD_OWNER_KEY=taken'), 'the port comes first');

  // Later: the same key again is taken again, and the key is that one.
  input.write(`${OWNER.line}\n`);
  await until(() => keyLines(said).length === 2);
  assert.deepEqual(keyLines(said), ['HALLWARD_OWNER_KEY=taken', 'HALLWARD_OWNER_KEY=taken']);
  assert.equal(await ruleOfAYes(t, place, door), 'slip-not-signed');
});

test('an owner key line that is no key, another key after the first, and loose lines: refused or ignored, never repeated', async (t) => {
  const place = placeFor(t);
  const { door, said, told, input } = await started(t, place, { lines: [`${HANDED}\n`, `${OWNER.line}\n`] });
  await until(() => keyLines(said).length === 1);
  const loose = `owner-key ${OWNER.n.slice(0, -1)}= ${OWNER.e}`;
  const wrong = [OTHER.line, SMALL.line, 'owner-key onlyone', 'owner-key', loose, `owner-key ${OWNER.n} ${OWNER.e} extra`, `owner-key ${OWNER.n}  ${OWNER.e}`, `owner-key ${OTHER.n} AQAA`];
  for (const line of wrong) input.write(`${line}\n`);
  // Lines that are not owner-key lines mean nothing.
  for (const line of ['hello', '', 'owner-keys a b', ' owner-key a b', 'OWNER-KEY a b', 'token again']) input.write(`${line}\n`);
  input.write(`${OWNER.line}\r\n`);
  await until(() => keyLines(said).length === 1 + wrong.length + 1);
  assert.deepEqual(keyLines(said), ['HALLWARD_OWNER_KEY=taken', ...wrong.map(() => 'HALLWARD_OWNER_KEY=refused'), 'HALLWARD_OWNER_KEY=taken']);
  assert.equal(told.length, wrong.length, 'one reason for each refusal');
  const everything = `${said.join('\n')}\n${told.join('\n')}`;
  for (const secret of [HANDED, OWNER.n, OTHER.n, SMALL.n]) assert.ok(!everything.includes(secret), 'a key or the token was said');
  assert.ok(!everything.includes('onlyone'));
  // The first key is still the one that counts.
  assert.equal(door.setOwnerKey({ n: OTHER.n, e: OTHER.e }).ok, false);
  assert.equal(door.setOwnerKey({ n: OWNER.n, e: OWNER.e }).ok, true);
});

test('a line after the token that is over 2048 characters is dropped whole, said without repeating it, and the lines after it still count', async (t) => {
  const place = placeFor(t);
  const { said, told, input } = await started(t, place);
  const long = `owner-key ${'A'.repeat(3000)} ${'B'.repeat(10)}`;
  input.write(`${long}\n`);
  // A long line that comes in pieces, one of which ends with a key-looking tail.
  input.write('x'.repeat(1500));
  input.write('y'.repeat(1500));
  input.write(`\n${OWNER.line}\n`);
  await until(() => keyLines(said).length === 1);
  assert.deepEqual(keyLines(said), ['HALLWARD_OWNER_KEY=taken']);
  assert.equal(told.length, 2, 'once for each line that was too long');
  assert.ok(told.every((line) => /too long/.test(line)));
  assert.ok(!told.join('\n').includes('xxxx') && !told.join('\n').includes('AAAA'));
  // A line of exactly 2048 characters is read, not dropped.
  const exact = `owner-key ${'A'.repeat(2048 - 'owner-key  B'.length)} B`;
  assert.equal(exact.length, 2048);
  input.write(`${exact}\n`);
  await until(() => keyLines(said).length === 2);
  assert.equal(keyLines(said)[1], 'HALLWARD_OWNER_KEY=refused');
  assert.equal(told.length, 3);
});

test('without --token-from-stdin there is no way to hand the door a key', async (t) => {
  const place = placeFor(t);
  const said = [];
  const input = new PassThrough();
  input.write(`${OWNER.line}\n`);
  const { code, door } = await main([place.dir, '--data', place.data, '--port', '0'], { out: (line) => said.push(line), err: () => {}, env: {}, input });
  assert.equal(code, 0);
  t.after(async () => { await door.close(); await door.settled(); });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(keyLines(said), []);
  assert.equal(input.readableFlowing, null, 'the input was never read');
});

test('the command itself: the key is answered on standard output, the reason on standard error, and neither says the token or the key', async (t) => {
  const place = placeFor(t);
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'bin', 'door.js'), place.dir, '--data', place.data, STDIN_FLAG], { stdio: ['pipe', 'pipe', 'pipe'] });
  t.after(() => { child.kill('SIGKILL'); });
  let out = '';
  let err = '';
  child.stdout.setEncoding('utf8').on('data', (part) => { out += part; });
  child.stderr.setEncoding('utf8').on('data', (part) => { err += part; });
  const exited = new Promise((resolve) => child.once('exit', (code) => resolve(code)));

  child.stdin.write(`${HANDED}\n${OWNER.line}\n`);
  await until(() => out.includes('HALLWARD_OWNER_KEY=taken'));
  child.stdin.write(`${OTHER.line}\n`);
  await until(() => out.includes('HALLWARD_OWNER_KEY=refused'));
  assert.match(err, /different owner key/);
  assert.ok(!err.includes('HALLWARD_OWNER_KEY'), 'the line for the program is on standard output only');
  child.stdin.end();
  assert.equal(await exited, 0);
  for (const secret of [HANDED, OWNER.n, OTHER.n]) assert.ok(!out.includes(secret) && !err.includes(secret));
});
