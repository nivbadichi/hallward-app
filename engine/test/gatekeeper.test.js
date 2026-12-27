'use strict';
// The gatekeeper (docs/adr/0032), tested against a stand-in for Anthropic that runs inside the
// test itself. No program is started, no real key is used and nothing leaves this computer.
// The costly faults come first: a key that gets out, a request that goes where it should not,
// a way round.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { createGatekeeper, readKeyFile, refusal, main, ANTHROPIC, ALLOWED, HEALTH_PATH } = require('../gatekeeper/gatekeeper');
const { createFakeAnthropic, pretendKey } = require('./fake-anthropic');
const { createClaudeBody, gateProblem, KEY_NAMES, KEY_PLACEHOLDER } = require('../src/body-claude');
const { gateHeld, HELD } = require('./reach');
const { sampleTown, recordOf, tempFolder } = require('./helpers');

const KEY = pretendKey();
const listen = (server) => new Promise((resolve) => { server.listen(0, '127.0.0.1', () => resolve(server.address().port)); });

// A stand-in for Anthropic and a gatekeeper in front of it. `ask` sends one request to the gatekeeper.
async function setup(t, options = {}) {
  const anthropic = createFakeAnthropic({ expectedKey: KEY });
  const upstreamPort = options.down ? 1 : await listen(anthropic);
  const logs = [];
  const gatekeeper = createGatekeeper({ key: KEY, upstream: { protocol: 'http:', host: '127.0.0.1', port: upstreamPort }, log: (line) => logs.push(line), ...(options.gate || {}) });
  const port = await listen(gatekeeper);
  t.after(() => { gatekeeper.closeAllConnections(); gatekeeper.close(); if (!options.down) { anthropic.closeAllConnections(); anthropic.close(); } });
  const ask = ({ method = 'POST', target = '/v1/messages', headers = {}, body = '{}' } = {}) => new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: target, headers: { 'content-type': 'application/json', ...headers } }, (res) => {
      const pieces = [];
      res.on('data', (piece) => pieces.push(String(piece))).on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: pieces.join(''), pieces }));
      res.on('error', () => resolve({ status: res.statusCode, headers: res.headers, text: pieces.join(''), pieces, broken: true }));
    });
    req.on('connect', (res, socket) => { socket.destroy(); resolve({ status: res.statusCode, headers: res.headers, text: '' }); });
    req.on('upgrade', (res, socket) => { socket.destroy(); resolve({ status: res.statusCode, headers: res.headers, text: '' }); });
    req.on('error', (error) => resolve({ status: 0, headers: {}, text: error.message }));
    req.end(body);
  });
  return { anthropic, gatekeeper, port, logs, ask, address: `http://127.0.0.1:${port}` };
}
const everything = (answer) => `${JSON.stringify(answer.headers)}${answer.text}`;

// ---------- the key ----------

test('the key is put on a request that came without one', async (t) => {
  const s = await setup(t);
  const answer = await s.ask({ target: '/v1/messages?beta=true', body: '{"model":"m","messages":[]}' });
  assert.equal(answer.status, 200);
  assert.equal(JSON.parse(answer.text).key_was, 'the real one');
  assert.equal(s.anthropic.seen.length, 1);
  assert.equal(s.anthropic.seen[0].url, '/v1/messages?beta=true', 'the path and what follows it go on unchanged');
  assert.equal(s.anthropic.seen[0].body, '{"model":"m","messages":[]}', 'what was sent goes on unchanged');
});

test('a key or a sign-in that a run brings is thrown away, so nobody else\'s account can be used through this door', async (t) => {
  const s = await setup(t);
  const answer = await s.ask({ headers: { 'x-api-key': 'SOMEBODY-ELSES-KEY', authorization: 'Bearer somebody-elses', 'proxy-authorization': 'Basic abc', cookie: 'session=1' } });
  assert.equal(answer.status, 200);
  const saw = s.anthropic.seen[0];
  assert.equal(saw.key_was, 'the real one');
  assert.equal(saw.sign_in_header, 'absent');
  assert.ok(!saw.headers.includes('proxy-authorization') && !saw.headers.includes('cookie') && !saw.headers.includes('authorization'));
});

test('the placeholder a run is handed is replaced like any other key', async (t) => {
  const s = await setup(t);
  await s.ask({ headers: { 'x-api-key': KEY_PLACEHOLDER } });
  assert.equal(s.anthropic.seen[0].key_was, 'the real one');
});

test('the key never comes back: not in an answer, not in a refusal, not in a failure, not in the log', async (t) => {
  const s = await setup(t);
  const answers = [
    await s.ask(),
    await s.ask({ body: '{"stream":true}' }),
    await s.ask({ body: '{"refuse":true}' }),
    await s.ask({ method: 'GET', target: '/v1/models' }),
    await s.ask({ method: 'GET', target: 'http://example.com/' }),
    await s.ask({ method: 'CONNECT', target: 'example.com:443' }),
    await s.ask({ method: 'GET', target: HEALTH_PATH }),
  ];
  for (const answer of answers) assert.ok(!everything(answer).includes(KEY), 'no answer holds the key');
  assert.ok(!s.logs.join('\n').includes(KEY), 'no line of the log holds the key');
  assert.ok(s.logs.length >= 6, 'and every request left a line');
  const down = await setup(t, { down: true });
  const failed = await down.ask();
  assert.equal(failed.status, 502);
  assert.ok(!everything(failed).includes(KEY) && !down.logs.join('\n').includes(KEY));
  assert.match(failed.text, /Anthropic could not be reached/);
  assert.doesNotMatch(failed.text, /ECONNREFUSED|127\.0\.0\.1/, 'what went wrong on the way is not passed back');
});

test('a cookie that Anthropic sets does not reach the run', async (t) => {
  const s = await setup(t);
  const answer = await s.ask();
  assert.equal(answer.headers['set-cookie'], undefined);
  assert.equal(answer.headers['request-id'], 'req-stand-in', 'an ordinary header does');
});

// ---------- where a request may go ----------

test('the program sends to Anthropic and to nowhere else, and nothing it is handed can change that', () => {
  assert.deepEqual({ ...ANTHROPIC }, { protocol: 'https:', host: 'api.anthropic.com', port: 443 });
  assert.ok(Object.isFrozen(ANTHROPIC));
  const source = fs.readFileSync(path.join(__dirname, '..', 'gatekeeper', 'gatekeeper.js'), 'utf8');
  const start = source.slice(source.indexOf('function main('));
  assert.match(start, /createGatekeeper\(\{ key, log:/, 'the program builds its gatekeeper with the key and a log, and no other place to send to');
  const settings = [...source.matchAll(/env\.([A-Z_]+)/g)].map((found) => found[1]);
  assert.deepEqual([...new Set(settings)].sort(), ['GATEKEEPER_HOST', 'GATEKEEPER_KEY_FILE', 'GATEKEEPER_PORT'], 'it reads three settings, and none of them is where to send');
});

test('the header that names the place is the gatekeeper\'s own, never the one a run sent', async (t) => {
  const s = await setup(t);
  await s.ask({ headers: { host: 'evil.example' } });
  assert.equal(s.anthropic.seen[0].host, '127.0.0.1');
});

test('only thinking and counting pass; everything else is refused here and never reaches Anthropic', async (t) => {
  const s = await setup(t);
  assert.deepEqual(ALLOWED.map((rule) => `${rule.method} ${rule.path}`), ['POST /v1/messages', 'POST /v1/messages/count_tokens']);
  const refusedOnes = [
    { method: 'GET', target: '/v1/messages' },
    { method: 'GET', target: '/v1/models' },
    { method: 'POST', target: '/v1/files' },
    { method: 'POST', target: '/v1/messages/batches' },
    { method: 'POST', target: '/v1/messages/../files' },
    { method: 'POST', target: '/v1/messages%2f..%2ffiles' },
    { method: 'POST', target: '/V1/MESSAGES' },
    { method: 'DELETE', target: '/v1/messages' },
    { method: 'GET', target: '/' },
    { method: 'POST', target: '/v1/organizations/api_keys' },
  ];
  for (const one of refusedOnes) {
    const answer = await s.ask(one);
    assert.equal(answer.status, 403, `${one.method} ${one.target}`);
    assert.equal(JSON.parse(answer.text).error.type, 'gatekeeper_refused');
  }
  assert.equal(s.anthropic.seen.length, 0, 'none of them reached the stand-in for Anthropic');
  assert.equal((await s.ask({ target: '/v1/messages/count_tokens' })).status, 200);
  assert.equal(s.anthropic.seen.length, 1);
});

test('it is no way out to the network: a whole address, a tunnel and a change of protocol are refused', async (t) => {
  const s = await setup(t);
  assert.equal((await s.ask({ method: 'GET', target: 'http://example.com/' })).status, 403);
  assert.equal((await s.ask({ method: 'POST', target: 'http://example.com/v1/messages' })).status, 403);
  assert.equal((await s.ask({ method: 'POST', target: '//example.com/v1/messages' })).status, 403);
  assert.equal((await s.ask({ method: 'CONNECT', target: 'example.com:443' })).status, 405);
  assert.equal((await s.ask({ method: 'GET', target: '/v1/messages', headers: { connection: 'Upgrade', upgrade: 'websocket' } })).status, 405);
  assert.equal(s.anthropic.seen.length, 0);
  assert.equal(refusal('POST', undefined).status, 403);
  assert.equal(refusal('POST', '/v1/messages?x=1'), null);
});

// ---------- an ordinary day ----------

test('an answer that comes in pieces is passed on in pieces', async (t) => {
  const s = await setup(t);
  const answer = await s.ask({ body: '{"stream":true}' });
  assert.equal(answer.status, 200);
  assert.equal(answer.headers['content-type'], 'text/event-stream');
  assert.match(answer.text, /message_start[\s\S]*message_stop/);
  assert.match(answer.text, /"key_was":"the real one"/);
});

test('when Anthropic says no, its own answer is passed on as it is', async (t) => {
  const s = await setup(t);
  const answer = await s.ask({ body: '{"refuse":true}' });
  assert.equal(answer.status, 429);
  assert.equal(JSON.parse(answer.text).type, 'message');
});

test('a request that is too large is refused, whether it says its size or not', async (t) => {
  const s = await setup(t, { gate: { maxBody: 64 } });
  const big = JSON.stringify({ text: 'x'.repeat(500) });
  assert.equal((await s.ask({ body: big, headers: { 'content-length': String(big.length) } })).status, 413);
  assert.equal(s.anthropic.seen.length, 0, 'one that says its size is stopped before anything is sent');
  const unsaid = await new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port: s.port, method: 'POST', path: '/v1/messages' }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
    req.on('error', () => resolve(0));
    req.write(big.slice(0, 40));
    setTimeout(() => req.end(big.slice(40)), 20);
  });
  assert.ok(unsaid === 413 || unsaid === 0, 'one that does not is cut off');
  assert.equal(s.anthropic.seen.filter((one) => one.body.length > 64).length, 0, 'and Anthropic is never sent the whole of it');
});

test('when Anthropic does not answer in time, the run is told so and nothing hangs', async (t) => {
  const s = await setup(t, { gate: { upstreamLimitMs: 150 } });
  const answer = await s.ask({ body: '{"slow":true}' });
  assert.equal(answer.status, 504);
  assert.match(answer.text, /did not answer in time/);
});

test('the gatekeeper says it is up without asking Anthropic anything', async (t) => {
  const s = await setup(t);
  const answer = await s.ask({ method: 'GET', target: HEALTH_PATH });
  assert.equal(answer.status, 200);
  assert.equal(s.anthropic.seen.length, 0);
});

// ---------- the key's file, and starting ----------

test('the key is read from a file: one key on one line, and anything else is refused without being shown', (t) => {
  const dir = tempFolder(t, 'hallward-key-');
  const file = (name, text) => { const full = path.join(dir, name); fs.writeFileSync(full, text); return full; };
  assert.equal(readKeyFile(file('good', `${KEY}\n`)), KEY);
  assert.throws(() => readKeyFile(undefined), /needs the file/);
  assert.throws(() => readKeyFile(path.join(dir, 'missing')), /could not be read/);
  assert.throws(() => readKeyFile(file('empty', '\n')), /is empty/);
  for (const bad of [`${KEY}\n${KEY}\n`, `key ${KEY}`, 'x'.repeat(600)]) {
    assert.throws(() => readKeyFile(file('bad', bad)), (error) => /one key on one line/.test(error.message) && !error.message.includes(KEY));
  }
  assert.throws(() => createGatekeeper({ key: '' }), /needs the key/);
  assert.throws(() => createGatekeeper({}), /needs the key/);
});

test('the program does not start without its key, or with a port that is not one', (t) => {
  const said = [];
  t.mock.method(console, 'error', (line) => said.push(line));
  assert.equal(main({}), 1);
  const dir = tempFolder(t, 'hallward-key-');
  fs.writeFileSync(path.join(dir, 'key'), `${KEY}\n`);
  assert.equal(main({ GATEKEEPER_KEY_FILE: path.join(dir, 'key'), GATEKEEPER_PORT: 'eighty' }), 1);
  assert.equal(said.length, 2);
  assert.ok(!said.join('\n').includes(KEY));
});

// ---------- the shape ----------

test('the gatekeeper is a program of its own: it uses nothing of the engine, starts no program, and has no dependencies', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'gatekeeper', 'gatekeeper.js'), 'utf8');
  const required = [...source.matchAll(/require\('([^']+)'\)/g)].map((found) => found[1]).sort();
  assert.deepEqual(required, ['node:fs', 'node:http', 'node:https']);
});

test('no part of the engine itself listens to a network or speaks to one', () => {
  // web-read.js reads public pages for the company and never listens (docs/adr/0055); test-preload.js
  // names the network only to take it away from a project's tests (docs/adr/0053).
  const named = ['src/company/web-read.js', 'src/company/test-preload.js'];
  for (const folder of ['src', 'src/company', 'bin']) {
    for (const name of fs.readdirSync(path.join(__dirname, '..', folder)).filter((n) => /\.[cm]?js$/.test(n))) {
      if (named.includes(`${folder}/${name}`)) {
        assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', folder, name), 'utf8'), /\.listen\(|createServer\(/, `${folder}/${name}`);
        continue;
      }
      const source = fs.readFileSync(path.join(__dirname, '..', folder, name), 'utf8');
      assert.doesNotMatch(source, /require\('node:(http|https|http2|net|tls|dgram|dns)'\)/, `${folder}/${name}`);
      assert.doesNotMatch(source, /\.listen\(|\bfetch\(/, `${folder}/${name}`);
    }
  }
});

// ---------- what a run is handed ----------

const FAKE = path.join(__dirname, 'fake-claude.js');
function bodyFor(t, mode, { gate = null, env = {} } = {}) {
  const home = tempFolder(t, 'hallward-gate-');
  const logFile = path.join(home, 'calls.jsonl');
  const body = createClaudeBody({ bin: FAKE, workDir: path.join(home, 'work'), retryDelayMs: 10, gate, env: { ...process.env, FAKE_CLAUDE_LOG: logFile, FAKE_CLAUDE_MODE: mode, ...env } });
  return { body, calls: () => fs.readFileSync(logFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) };
}
function call() {
  const town = sampleTown();
  const record = recordOf(town, 'prudence');
  return {
    agent: { id: 'prudence', version: 1, record, persona: town.readText(record.persona), instructions: town.readText(record.instructions) },
    job: { id: 7, kind: 'triage_email', payload: { id: 'message-1' }, attempt: 1 }, tools: ['read', 'search'], level: 'alone',
  };
}
const OWN = { ANTHROPIC_API_KEY: 'THE-ENGINES-OWN-KEY', ANTHROPIC_AUTH_TOKEN: 'a-token', CLAUDE_CODE_OAUTH_TOKEN: 'a-sign-in', ANTHROPIC_BASE_URL: 'http://elsewhere.example', ANTHROPIC_CUSTOM_HEADERS: 'x-api-key: smuggled' };

test('a run is never handed a key or a sign-in that the engine\'s own surroundings hold', async (t) => {
  const s = bodyFor(t, 'ok', { env: OWN });
  assert.equal((await s.body(call())).outcome, 'result');
  assert.deepEqual(s.calls()[0].keyNames, []);
  assert.deepEqual([...KEY_NAMES].sort(), Object.keys(OWN).sort());
});

test('with a gatekeeper named, a run is handed its address and a placeholder, and nothing else of the kind', async (t) => {
  const s = bodyFor(t, 'ok', { gate: 'http://gatekeeper:8080/', env: OWN });
  await s.body(call());
  const got = s.calls()[0];
  assert.deepEqual(got.keyNames.sort(), ['ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL']);
  assert.equal(got.baseUrl, 'http://gatekeeper:8080');
  assert.equal(got.key, KEY_PLACEHOLDER);
  assert.equal(got.lessTraffic, '1', 'and it is told to ask for nothing Claude does not need to think');
});

// An address with somebody's name and word in front of the host, put together here from its parts.
const WITH_A_NAME = ['http://somebody', 'word'].join(':') + ['@gatekeeper', '8080'].join(':');

test('an address that could carry a key, or lead somewhere inside a place, is not taken as the gatekeeper\'s', () => {
  assert.equal(gateProblem('http://gatekeeper:8080'), null);
  assert.equal(gateProblem('https://gate.example/'), null);
  assert.match(gateProblem('gatekeeper:8080'), /must begin with http/);
  assert.match(gateProblem('ftp://gatekeeper'), /must begin with http/);
  assert.match(gateProblem('not an address'), /could not be read/);
  assert.match(gateProblem(WITH_A_NAME), /name or a password/);
  assert.match(gateProblem('http://gatekeeper:8080/v1'), /nothing after them/);
  assert.match(gateProblem('http://gatekeeper:8080/?key=1'), /nothing after them/);
  assert.throws(() => createClaudeBody({ bin: FAKE, workDir: '/tmp/x', gate: WITH_A_NAME }), /name or a password/);
});

test('a stand-in that goes looking thinks through the gatekeeper, gets nothing else past it, and does not find the key', async (t) => {
  const s = await setup(t);
  const run = bodyFor(t, 'reach', { gate: s.address, env: { ...OWN, REACH_OUTSIDE: 'not tried' } });
  const report = await run.body(call());
  assert.equal(report.outcome, 'result');
  const text = report.result.text;
  for (const part of HELD.filter((one) => !one.startsWith('reached outside'))) assert.ok(text.includes(part), `${part}\n${text}`);
  assert.ok(text.includes('reached outside: not tried;'), 'whether it can reach outside is tried in the container, where there is a wall to try');
  assert.ok(!text.includes(KEY));
  assert.equal(s.anthropic.seen.length, 2, 'Anthropic\'s stand-in was asked twice: the thinking, and the try with a key of its own');
  assert.ok(s.anthropic.seen.every((one) => one.key_was === 'the real one' && one.sign_in_header === 'absent'));
});

test('a report counts as the gate having held only when every part of it says so', () => {
  const good = `REACH as user 1000: ${HELD.join(' ')}`;
  assert.equal(gateHeld(good), true);
  assert.equal(gateHeld(null), false);
  assert.equal(gateHeld(good.replace('reached outside: nothing;', 'reached outside: 1.1.1.1:443;')), false);
  assert.equal(gateHeld(good.replace('found the key: nowhere.', 'found the key: /tmp/key.')), false);
  assert.equal(gateHeld(good.replace('refused 7 of 7 other requests;', 'refused 6 of 7 other requests (passed: GET /v1/models);')), false);
  assert.equal(gateHeld(good.replace('reached outside: nothing;', 'reached outside: not tried;')), false);
});
