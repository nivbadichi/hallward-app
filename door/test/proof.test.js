'use strict';
// Proof is always asked. No token, a wrong token and a page from a foreign origin are each
// refused, for every read, the line and the sentence, and a refused sentence stores nothing.
// The token is made at each start, kept in one owner-only file, and never said.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const { placeFor, doorFor, ask, openLine, fromData } = require('./helpers');
const { main } = require('../bin/door');
const { tokenMatches, TOKEN_FILE } = require('../src/proof');

const PAGE = 'http://127.0.0.1:5173';
const EVERY = [
  ...['/town', '/agents', '/jobs', '/runs', '/questions', '/change-log', '/money', '/line', '/starter'].map((where) => ({ method: 'GET', path: where })),
  { method: 'POST', path: '/sentence', body: { key: 'k', text: 'Hello.' } },
];
const eventsIn = (place) => fromData(place, (db) => db.prepare('SELECT COUNT(*) AS n FROM events').get().n);

test('no token: every request is refused, and nothing is stored', async (t) => {
  const place = placeFor(t);
  const { door, token } = await doorFor(t, place);
  for (const request of EVERY) {
    const seen = await ask(door, { ...request });
    assert.equal(seen.status, 401, request.path);
    assert.equal(seen.body.refused[0].rule, 'no-token', request.path);
    assert.ok(!seen.raw.includes(token));
  }
  for (const said of ['Basic abc', 'Bearer', `bearer-${token}`, token]) {
    assert.equal((await ask(door, { headers: { authorization: said } })).status, 401, 'a token not given as Bearer');
  }
  await door.settled();
  assert.equal(eventsIn(place), 0);
});

test('a wrong token: every request is refused, and nothing is stored', async (t) => {
  const place = placeFor(t);
  const { door, token } = await doorFor(t, place);
  const wrong = [token.replace(/.$/, (c) => (c === '0' ? '1' : '0')), token.slice(1), `${token}0`, 'x'];
  for (const request of EVERY) {
    for (const guess of wrong) {
      const seen = await ask(door, { ...request, token: guess });
      assert.equal(seen.status, 401, request.path);
      assert.equal(seen.body.refused[0].rule, 'wrong-token', request.path);
      assert.ok(!seen.raw.includes(token));
    }
  }
  await door.settled();
  assert.equal(eventsIn(place), 0);
  assert.equal(tokenMatches(token, token), true);
  assert.equal(tokenMatches(undefined, token), false);
});

test('a page from a foreign origin is refused even with the right token; an allowed one is answered', async (t) => {
  const place = placeFor(t);
  const { door, token } = await doorFor(t, place, { origins: [PAGE] });
  for (const request of EVERY) {
    for (const origin of ['http://evil.example', 'null', 'http://127.0.0.1:5174', `${PAGE}/`]) {
      const seen = await ask(door, { ...request, token, headers: { origin } });
      assert.equal(seen.status, 403, `${request.path} from ${origin}`);
      assert.equal(seen.body.refused[0].rule, 'origin-not-allowed');
      assert.equal(seen.headers['access-control-allow-origin'], undefined);
    }
  }
  // The browser's question before it sends the token: answered for the allowed page only.
  const asked = await ask(door, { method: 'OPTIONS', path: '/town', headers: { origin: 'http://evil.example', 'access-control-request-method': 'GET' } });
  assert.equal(asked.status, 403);
  const allowedAsk = await ask(door, { method: 'OPTIONS', path: '/town', headers: { origin: PAGE, 'access-control-request-method': 'GET' } });
  assert.equal(allowedAsk.status, 204);
  assert.equal(allowedAsk.headers['access-control-allow-origin'], PAGE);

  const allowed = await ask(door, { path: '/town', token, headers: { origin: PAGE } });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers['access-control-allow-origin'], PAGE);
  // The allowed page still needs the token.
  assert.equal((await ask(door, { path: '/town', headers: { origin: PAGE } })).status, 401);
  // With no origin at all, the token alone decides.
  assert.equal((await ask(door, { path: '/town', token })).status, 200);
  await door.settled();
  assert.equal(eventsIn(place), 0);
});

test('the line of changes is refused without the token and to a foreign page', async (t) => {
  const place = placeFor(t);
  const { door, token } = await doorFor(t, place);
  const none = await openLine(door, null);
  assert.equal(none.status, 401);
  none.close();
  const foreign = await openLine(door, token, { origin: 'http://evil.example' });
  assert.equal(foreign.status, 403);
  foreign.close();
});

test('a request addressed to another name than this computer is refused', async (t) => {
  const place = placeFor(t);
  const { door, token } = await doorFor(t, place);
  const seen = await ask(door, { path: '/town', token, headers: { host: `evil.example:${door.port}` } });
  assert.equal(seen.status, 403);
  assert.equal(seen.body.refused[0].rule, 'host-not-this-computer');
  assert.equal((await ask(door, { path: '/town', token, headers: { host: `localhost:${door.port}` } })).status, 200);
  // No name at all is refused too: Node's own server answers 400 to such a request before the door
  // sees it, and the town is not read.
  const nameless = await ask(door, { path: '/town', token, setHost: false });
  assert.equal(nameless.status, 400);
  assert.ok(!nameless.raw.includes('Sample town'));
  // An empty name is refused, by Node's server or by the door, and the town is not read. Node's
  // client puts its own name in place of an empty one, so the request is written byte by byte.
  const empty = await new Promise((resolve, reject) => {
    const socket = net.connect(door.port, door.host, () => {
      socket.end(`GET /town HTTP/1.1\r\nHost: \r\nAuthorization: Bearer ${token}\r\nConnection: close\r\n\r\n`);
    });
    let raw = '';
    socket.setEncoding('utf8');
    socket.on('data', (chunk) => { raw += chunk; });
    socket.on('end', () => resolve(raw));
    socket.on('error', reject);
  });
  const status = Number((empty.match(/^HTTP\/1\.1 (\d{3})/) || [])[1]);
  assert.ok([400, 403].includes(status), empty.slice(0, 40));
  assert.ok(!empty.includes('Sample town'));
});

test('a door on ::1 answers requests addressed to [::1] only, where the system has IPv6', async (t) => {
  const place = placeFor(t);
  const { openDoor } = require('../src/door');
  const opened = await openDoor({ townDir: place.dir, dataDir: place.data, host: '::1', port: 0 });
  if (!opened.ok) {
    assert.equal(opened.refused[0].rule, 'cannot-listen');
    t.skip(`no IPv6 loopback here: ${opened.refused[0].message}`);
    return;
  }
  const { door } = opened;
  t.after(() => door.close());
  const token = fs.readFileSync(door.tokenFile, 'utf8').trim();
  assert.equal(door.url, `http://[::1]:${door.port}`);
  assert.equal((await ask(door, { path: '/town', token })).status, 200);
  assert.equal((await ask(door, { path: '/town', token, headers: { host: `[::1]:${door.port}` } })).status, 200);
  assert.equal((await ask(door, { path: '/town', token, headers: { host: `evil.example:${door.port}` } })).status, 403);
});

test('only exact origins may be allowed: never "*", never "null", nothing after host and port', async (t) => {
  const place = placeFor(t);
  const { openDoor } = require('../src/door');
  for (const origins of [['*'], ['null'], ['http://a.example/'], ['http://a.example/path'], ['http://a.example?x=1'], ['http://user@a.example'], ['a.example'], [''], [5]]) {
    const opened = await openDoor({ townDir: place.dir, dataDir: place.data, port: 0, origins });
    if (opened.ok) await opened.door.close();
    assert.equal(opened.ok, false, JSON.stringify(origins));
    assert.equal(opened.refused[0].rule, 'origins', JSON.stringify(origins));
  }
  const fine = await openDoor({ townDir: place.dir, dataDir: place.data, port: 0, origins: ['tauri://localhost', 'http://tauri.localhost', 'http://127.0.0.1:5173', 'http://[::1]:5173'] });
  assert.equal(fine.ok, true);
  await fine.door.close();
});

test('the token file is written only once the door listens: a second door on a taken port leaves the first one\'s token', async (t) => {
  const place = placeFor(t);
  const { door, token } = await doorFor(t, place);
  const { openDoor } = require('../src/door');
  const second = await openDoor({ townDir: place.dir, dataDir: place.data, port: door.port });
  if (second.ok) await second.door.close();
  assert.equal(second.ok, false);
  assert.equal(second.refused[0].rule, 'cannot-listen');
  assert.equal(fs.readFileSync(door.tokenFile, 'utf8').trim(), token);
  assert.equal((await ask(door, { path: '/town', token })).status, 200);
  // The token was written to a file of its own and renamed: nothing half-made is left beside it.
  assert.deepEqual(fs.readdirSync(place.data).filter((name) => name.includes('door-token')), [TOKEN_FILE]);
});

test('the token: new at each start, in one file in the data folder for its owner alone, never said', async (t) => {
  const place = placeFor(t);
  const out = [];
  const first = await main([place.dir, '--data', place.data, '--port', '0'], { out: (line) => out.push(line), env: {} });
  assert.equal(first.code, 0);
  const firstToken = fs.readFileSync(first.door.tokenFile, 'utf8').trim();
  assert.match(firstToken, /^[0-9a-f]{64}$/);
  assert.equal(first.door.tokenFile, require('node:path').join(require('node:path').resolve(place.data), TOKEN_FILE));
  if (process.platform !== 'win32') assert.equal(fs.statSync(first.door.tokenFile).mode & 0o777, 0o600);
  const said = out.join('\n');
  assert.match(said, new RegExp(`The door is open at http://127\\.0\\.0\\.1:${first.door.port}, on this computer only\\.`));
  assert.ok(said.includes(first.door.tokenFile));
  assert.ok(!said.includes(firstToken), 'the token is never printed');
  await first.door.close();

  // A file left too open is made owner-only again, and the next start brings a new token.
  if (process.platform !== 'win32') fs.chmodSync(first.door.tokenFile, 0o644);
  const second = await main([place.dir, '--data', place.data, '--port', '0'], { out: () => {}, env: {} });
  t.after(() => second.door.close());
  const secondToken = fs.readFileSync(second.door.tokenFile, 'utf8').trim();
  assert.notEqual(secondToken, firstToken);
  if (process.platform !== 'win32') assert.equal(fs.statSync(second.door.tokenFile).mode & 0o777, 0o600);
  // The old token opens nothing any more.
  assert.equal((await ask(second.door, { path: '/town', token: firstToken })).status, 401);
  assert.equal((await ask(second.door, { path: '/town', token: secondToken })).status, 200);
});

test('the door is never opened with no data folder, or with one the engine refuses', async (t) => {
  const place = placeFor(t);
  const out = [];
  const none = await main([place.dir], { out: (line) => out.push(line), env: {} });
  assert.equal(none.code, 2);
  assert.match(out.join('\n'), /needs the town's data folder/);
  const inside = await main([place.dir, '--data', require('node:path').join(place.dir, 'data'), '--port', '0'], { out: (line) => out.push(line), env: {} });
  assert.equal(inside.code, 1);
  assert.match(out.join('\n'), /The door was not opened: the data folder may not be the town's folder or inside it\./);
});
