'use strict';
// A real run on the person's own computer (docs/adr/0040), without Claude, a real key or any
// money: the program that stands in for Claude (test/fake-claude.js) and the stand-in for
// Anthropic (test/fake-anthropic.js) run inside the sealed container, and the key is the made-up
// `fake-key-for-tests-0001`. What it holds to, each with a test:
//   - the mode is explicit: without it everything is as it was (the wall is asked for, no look
//     before an act, no ceiling of the mode)
//   - the key is handed to the gatekeeper in memory and never reaches a run
//   - every delete, send, publish or spend becomes a question for the owner, and what cannot be sorted is stopped
//   - one US dollar a run, three a day for the whole town

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const { spawn } = require('./programs');
const { createClaudeBody, KEY_PLACEHOLDER, seams } = require('../src/body-claude');
const { startNext } = require('../src/worker');
const { resolveClaude } = require('../src/real-run');
const { takeEvent } = require('../src/events');
const { openData } = require('../src/data-folder');
const { createQueue } = require('../src/jobs');
const { answerQuestion, openQuestions } = require('../src/questions');
const { loadTown } = require('../src/town');
const { townDay, judge } = require('../src/guard');
const { ownRunUsd, ownGateProblem, secretProblem } = require('../src/own-computer');
const { BUDGET_DEFAULTS } = require('../src/limits');
const { startOwnComputer, readHandedKey, createGatekeeper, PORT_LINE, ANTHROPIC } = require('../gatekeeper/gatekeeper');
const { createFakeAnthropic } = require('./fake-anthropic');
const { NOW, sampleTown, recordOf, tempFolder, townWithFiles, operateOn, run } = require('./helpers');

const FAKE = path.join(__dirname, 'fake-claude.js');
const GATEKEEPER = path.join(__dirname, '..', 'gatekeeper', 'gatekeeper.js');
const THE_KEY = 'fake-key-for-tests-0001';
const SECRET = 'launch-secret-0123456789abcdefghijklmnopqrstuvwxyz';
const OTHER_SECRET = 'another-secret-0123456789abcdefghijklmnopqrstuvwxy';
const GATE = 'http://127.0.0.1:45555';
const must = (result) => { assert.equal(result.ok, true, JSON.stringify(result.refused || result)); return result; };
const listen = (server) => new Promise((resolve) => { server.listen(0, '127.0.0.1', () => resolve(server.address().port)); });

// The body of the person's own computer, with the stand-in program behind it. `engineEnv` is what
// the engine's own surroundings hold: a key left there on purpose, to see that no run is handed it.
function ownBody(t, mode, { gate = GATE, secret = SECRET, engineEnv = {}, acts, price, options = {} } = {}) {
  const home = tempFolder(t, 'hallward-own-');
  const logFile = path.join(home, 'calls.jsonl');
  const env = {
    ...process.env, FAKE_CLAUDE_LOG: logFile, FAKE_CLAUDE_MODE: mode, MCP_CONNECTION_NONBLOCKING: '', ...engineEnv,
    ...(acts ? { FAKE_CLAUDE_ACTS: JSON.stringify(acts) } : {}), ...(price !== undefined ? { FAKE_CLAUDE_PRICE: String(price) } : {}),
  };
  const body = createClaudeBody({ bin: FAKE, workDir: path.join(home, 'work'), retryDelayMs: 10, env, gate, ownComputer: { secret }, ...options });
  const calls = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []);
  return { body, calls, home };
}

function call(overrides = {}) {
  const town = sampleTown();
  const record = recordOf(town, 'prudence');
  return {
    agent: { id: 'prudence', version: 1, record, persona: town.readText(record.persona), instructions: town.readText(record.instructions) },
    job: { id: 7, kind: 'triage_email', payload: { id: 'message-1' }, attempt: 1 },
    tools: ['read', 'search', 'run_commands'],
    level: 'alone',
    ...overrides,
  };
}

// A town where work can start, with money for Prudence and for Pippa.
function openTown(t) {
  const place = townWithFiles(t);
  // The town's own day is three dollars (what a town starts with): the day of the computer is that one limit.
  for (const [scope, id, amount] of [['town', null, 3], ['district', 'planning', 2], ['agent', 'prudence', 2], ['district', 'people', 1], ['agent', 'pippa', 1]]) must(operateOn(place, 'budget', { scope, id, amount }));
  must(operateOn(place, 'open', {}));
  return place;
}
const mail = (place, key) => must(takeEvent({ townDir: place.dir, dataDir: place.data, event: { source: 'mail', type: 'new', key, payload: { id: key } }, now: NOW })).jobs[0];
const next = (place, body, extra = {}) => startNext({ townDir: place.dir, dataDir: place.data, body, now: NOW, ...extra });
function read(place, ask) {
  const db = openData(place.data);
  try { return ask(db); } finally { db.close(); }
}
const timeline = (place, kind) => read(place, (db) => db.prepare('SELECT * FROM timeline WHERE kind = ? ORDER BY id').all(kind));
const questions = (place) => read(place, (db) => db.prepare('SELECT * FROM questions ORDER BY id').all());

// ---------- the mode is explicit ----------

test('without the mode the engine refuses a real run exactly as before: no program, the wall named', async (t) => {
  const place = townWithFiles(t);
  for (const [scope, id, amount] of [['town', null, 10], ['district', 'planning', 4], ['agent', 'prudence', 2]]) must(operateOn(place, 'budget', { scope, id, amount }));
  must(operateOn(place, 'open', {}));
  mail(place, 'm-1');
  const home = tempFolder(t, 'hallward-own-cli-');
  const logFile = path.join(home, 'calls.jsonl');
  const before = { log: process.env.FAKE_CLAUDE_LOG, mode: process.env.FAKE_CLAUDE_MODE };
  process.env.FAKE_CLAUDE_LOG = logFile;
  process.env.FAKE_CLAUDE_MODE = 'ok';
  t.after(() => { for (const [name, value] of [['FAKE_CLAUDE_LOG', before.log], ['FAKE_CLAUDE_MODE', before.mode]]) { if (value === undefined) delete process.env[name]; else process.env[name] = value; } });
  const claude = ['--body', 'claude', '--claude', FAKE, '--work', path.join(home, 'work'), '--data', place.data];
  const refused = await run(['start', place.dir, '1', ...claude]);
  assert.equal(refused.code, 1);
  assert.match(refused.out, /^Claude was not started: the run could read the town's data: start it as another user/);
  assert.equal(fs.existsSync(logFile), false, 'no program was started');
  // No word of the command line switches the mode on: the mode is asked for by the app, in code, with a gatekeeper and a secret.
  for (const word of ['--own-computer', '--own-computer=true', '--no-wall', '--secret']) assert.equal(run(['start', place.dir, '1', ...claude, word]).code, 2, word);
  assert.equal(fs.existsSync(logFile), false);
  // And the body made without the mode holds nothing of the mode: no look before an act, no ceiling of its own, the placeholder where a key goes.
  const plain = createClaudeBody({ bin: FAKE, workDir: path.join(home, 'work2'), gate: GATE, env: { ...process.env, FAKE_CLAUDE_LOG: logFile, FAKE_CLAUDE_MODE: 'ok' } });
  assert.equal(plain.ownComputer, false);
  const report = await plain(call({ ceilings: { usd: 5, turns: 3 } }));
  assert.equal(report.outcome, 'result');
  const [made] = fs.readFileSync(logFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(made.args.includes('--settings'), false, 'no look before an act');
  assert.equal(made.args[made.args.indexOf('--max-budget-usd') + 1], '5', 'the ceiling is the town\'s own, not the mode\'s');
  assert.equal(made.key, KEY_PLACEHOLDER);
  assert.equal(report.result.walled_off, undefined);
});

test('the mode is made only with a launch secret, a gatekeeper on this computer, and the person\'s own user', () => {
  const make = (extra) => () => createClaudeBody({ bin: FAKE, workDir: os.tmpdir(), ...extra });
  assert.throws(make({ ownComputer: { secret: SECRET } }), /needs a gatekeeper/, 'no gatekeeper: nowhere to think');
  assert.throws(make({ ownComputer: { secret: SECRET }, gate: 'http://example.org:80' }), /127\.0\.0\.1 and nowhere else/);
  assert.throws(make({ ownComputer: { secret: SECRET }, gate: 'https://127.0.0.1:8443' }), /by http:\/\//);
  assert.throws(make({ ownComputer: { secret: SECRET }, gate: 'http://127.0.0.1' }), /needs its port/);
  assert.throws(make({ ownComputer: { secret: SECRET }, gate: 'http://user:pw@127.0.0.1:1234' }), /nothing after them|name or a password/);
  assert.throws(make({ ownComputer: { secret: SECRET }, gate: 'http://127.0.0.1:1234/v1' }), /nothing after them/);
  for (const bad of ['', 'short', 'has a space in it 0123456789abcdefghijklmnop', undefined, 12]) assert.throws(make({ ownComputer: { secret: bad }, gate: GATE }), /launch secret/, String(bad));
  assert.throws(make({ ownComputer: { secret: SECRET, extra: 1 }, gate: GATE }), /is \{ secret \}/);
  assert.throws(make({ ownComputer: { secret: SECRET }, gate: GATE, runAs: { uid: 4242, gid: 4242 } }), /person's own user/);
  assert.throws(make({ ownComputer: { secret: SECRET }, gate: GATE, runAsFrom: 5000 }), /person's own user/);
  assert.equal(ownGateProblem(GATE), null);
  assert.equal(secretProblem(SECRET), null);
  const made = make({ ownComputer: { secret: SECRET }, gate: GATE })();
  assert.equal(made.ownComputer, true);
});

// ---------- the key stays out of the run ----------

test('a run brings the launch secret where a key goes, is handed no key, and is told its way to the gatekeeper', async (t) => {
  // The engine's own surroundings hold the made-up key under every name a key goes by.
  const engineEnv = { ANTHROPIC_API_KEY: THE_KEY, ANTHROPIC_AUTH_TOKEN: THE_KEY, CLAUDE_CODE_OAUTH_TOKEN: THE_KEY, ANTHROPIC_CUSTOM_HEADERS: `x-api-key: ${THE_KEY}` };
  const s = ownBody(t, 'ok', { engineEnv });
  const report = await s.body(call());
  assert.equal(report.outcome, 'result');
  const [made] = s.calls();
  assert.equal(made.foundTheKey, false, 'the key is in no argument and no environment of the run');
  assert.equal(made.key, SECRET, 'where a key would go, the run brings the launch secret');
  assert.notEqual(made.key, THE_KEY);
  assert.equal(made.baseUrl, GATE);
  assert.equal(made.lessTraffic, '1');
  assert.ok(!JSON.stringify(made.args).includes(SECRET), 'the secret is in no argument: a list of processes shows arguments');
  assert.deepEqual(made.keyNames.sort(), ['ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL'], 'no other sign-in name reaches the run');
});

test('the person\'s own computer: the run is the person\'s own user and nothing is looked for as a wall', async (t) => {
  const place = townWithFiles(t);
  const s = ownBody(t, 'ok', { options: { guarded: [{ path: place.data, what: 'the town\'s data' }] } });
  const report = await s.body(call());
  assert.equal(report.outcome, 'result', JSON.stringify(report));
  assert.equal(s.calls()[0].uid, process.getuid());
  assert.equal(report.result.walled_off, false, 'the record says the run was not walled off');
});

// ---------- the gatekeeper takes the key in memory ----------

const stdinOf = (text) => { const input = new PassThrough(); input.end(text); return input; };

test('the gatekeeper reads the key and the launch secret from two lines of standard input, and says nothing of them when it refuses', async () => {
  const good = await readHandedKey(stdinOf(`key ${THE_KEY}\nsecret ${SECRET}\n`));
  assert.deepEqual([good.ok, good.key, good.secret], [true, THE_KEY, SECRET]);
  const crlf = await readHandedKey(stdinOf(`key ${THE_KEY}\r\nsecret ${SECRET}\r\n`));
  assert.equal(crlf.ok, true);
  for (const bad of ['', `key ${THE_KEY}\n`, `secret ${SECRET}\nkey ${THE_KEY}\n`, `key ${THE_KEY}\nsecret short\n`, `key has a space\nsecret ${SECRET}\n`, `key ${THE_KEY}\nsecret ${THE_KEY}\n`, `${THE_KEY}\n${SECRET}\n`, `key ${'k'.repeat(513)}\nsecret ${SECRET}\n`, `key ${THE_KEY}\nsecret ${SECRET}`]) {
    const refused = await readHandedKey(stdinOf(bad));
    assert.equal(refused.ok, false, JSON.stringify(bad.slice(0, 60)));
    assert.ok(!String(refused.message).includes(THE_KEY) && !String(refused.message).includes(SECRET), 'a refusal never repeats what was read');
  }
});

// A stand-in for Anthropic, and the gatekeeper of the person's own computer in front of it, started as the app starts it.
async function ownGate(t, { secret = SECRET, key = THE_KEY } = {}) {
  const anthropic = createFakeAnthropic({ expectedKey: THE_KEY });
  const upstreamPort = await listen(anthropic);
  const said = [];
  const started = await startOwnComputer({ input: stdinOf(`key ${key}\nsecret ${secret}\n`), env: {}, out: (line) => said.push(line), upstream: { protocol: 'http:', host: '127.0.0.1', port: upstreamPort } });
  assert.equal(started.code, 0, said.join('\n'));
  t.after(() => { started.server.closeAllConnections(); started.server.close(); anthropic.closeAllConnections(); anthropic.close(); });
  const ask = ({ headers = {}, target = '/v1/messages', method = 'POST', body = '{"model":"m","messages":[]}', setHost = true } = {}) => new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port: started.port, method, path: target, headers: { 'content-type': 'application/json', ...headers }, agent: false, setHost }, (res) => {
      const pieces = [];
      res.on('data', (piece) => pieces.push(String(piece))).on('end', () => resolve({ status: res.statusCode, text: pieces.join(''), headers: res.headers }));
    });
    req.on('error', (error) => resolve({ status: 0, text: error.message }));
    req.end(body);
  });
  return { anthropic, started, said, ask, address: `http://127.0.0.1:${started.port}` };
}

test('a request that brings the launch secret passes, and Anthropic sees the key and never the secret', async (t) => {
  const g = await ownGate(t);
  assert.equal(g.said[0], `${PORT_LINE}${g.started.port}`, 'the port is the first line, alone');
  const answer = await g.ask({ headers: { 'x-api-key': SECRET } });
  assert.equal(answer.status, 200);
  assert.equal(JSON.parse(answer.text).key_was, 'the real one');
  assert.equal(g.anthropic.seen.length, 1);
  assert.ok(!JSON.stringify(g.anthropic.seen).includes(SECRET), 'the secret goes no further than the gatekeeper');
  assert.ok(!answer.text.includes(THE_KEY) && !JSON.stringify(answer.headers).includes(THE_KEY), 'the key is never sent back');
  assert.ok(!g.said.join('\n').includes(THE_KEY) && !g.said.join('\n').includes(SECRET), 'nothing it printed holds the key or the secret');
});

test('a request without the launch secret, or with another, is refused and reaches nobody', async (t) => {
  const g = await ownGate(t);
  for (const headers of [{}, { 'x-api-key': '' }, { 'x-api-key': OTHER_SECRET }, { 'x-api-key': THE_KEY }, { 'x-api-key': `${SECRET}x` }, { authorization: `Bearer ${SECRET}` }, { 'x-api-key': SECRET.slice(0, -1) }]) {
    const answer = await g.ask({ headers });
    assert.equal(answer.status, 401, JSON.stringify(headers));
    assert.equal(JSON.parse(answer.text).error.type, 'gatekeeper_refused');
  }
  assert.equal((await g.ask({ target: '/gatekeeper/health', method: 'GET', body: undefined })).status, 401, 'even the question of whether it is up needs the secret');
  assert.equal(g.anthropic.seen.length, 0, 'nothing reached Anthropic');
});

test('a request that carries an Origin is refused, whatever else it brings', async (t) => {
  const g = await ownGate(t);
  for (const origin of ['https://example.org', 'null', 'http://127.0.0.1:1234', '']) {
    const answer = await g.ask({ headers: { 'x-api-key': SECRET, origin } });
    assert.equal(answer.status, 403, JSON.stringify(origin));
  }
  assert.equal(g.anthropic.seen.length, 0);
});

test('a request addressed to another name than this computer is refused: a page cannot point its own name here', async (t) => {
  const g = await ownGate(t);
  for (const host of ['evil.example', 'evil.example:80', '127.0.0.1.evil.example', '10.0.0.5:1234']) {
    const answer = await g.ask({ headers: { 'x-api-key': SECRET, host }, setHost: false });
    assert.equal(answer.status, 403, host);
  }
  assert.equal((await g.ask({ headers: { 'x-api-key': SECRET, host: `localhost:${g.started.port}` }, setHost: false })).status, 200);
  assert.equal(g.anthropic.seen.length, 1);
});

test('the health question answers, with the secret, that the gatekeeper is up and holds a key', async (t) => {
  const g = await ownGate(t);
  const answer = await g.ask({ target: '/gatekeeper/health', method: 'GET', body: undefined, headers: { 'x-api-key': SECRET } });
  assert.equal(answer.status, 200);
  assert.match(answer.text, /holds a key/);
});

test('the gatekeeper\'s own copy of the rule for a launch secret agrees with the engine\'s', () => {
  const samples = [SECRET, 'a'.repeat(31), 'a'.repeat(32), 'a'.repeat(256), 'a'.repeat(257), `${SECRET} `, `${SECRET}!`, `${SECRET}é`, '', 12, null, undefined, 'a-b_c'.repeat(8)];
  for (const sample of samples) {
    let accepted = true;
    try { createGatekeeper({ key: THE_KEY, ownComputer: { secret: sample } }); } catch { accepted = false; }
    assert.equal(accepted, secretProblem(sample) === null, JSON.stringify(sample));
  }
});

test('the gatekeeper of this mode does not start on a setting that belongs to the other mode, or without its two lines', async () => {
  for (const name of ['GATEKEEPER_KEY_FILE', 'GATEKEEPER_HOST', 'GATEKEEPER_PORT']) {
    const said = [];
    const started = await startOwnComputer({ input: stdinOf(`key ${THE_KEY}\nsecret ${SECRET}\n`), env: { [name]: 'x' }, out: (line) => said.push(line) });
    assert.equal(started.code, 1, name);
    assert.match(said.join('\n'), /does not go with --own-computer/);
  }
  const said = [];
  assert.equal((await startOwnComputer({ input: stdinOf(`key ${THE_KEY}\n`), env: {}, out: (line) => said.push(line) })).code, 1);
  assert.ok(!said.join('\n').includes(THE_KEY));
  assert.throws(() => createGatekeeper({ key: THE_KEY, ownComputer: { secret: THE_KEY } }), /launch secret/);
  assert.throws(() => createGatekeeper({ key: THE_KEY, ownComputer: { secret: 'x' } }), /launch secret/);
});

test('started as a program: the key is read from standard input only, no file holds it, no argument or setting of the program holds it, and it ends with its input', async (t) => {
  const home = tempFolder(t, 'hallward-gatekeeper-');
  const child = spawn(process.execPath, [GATEKEEPER, '--own-computer'], { cwd: home, env: { PATH: process.env.PATH, HOME: home, TMPDIR: home, TEMP: home, TMP: home }, stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  let err = '';
  child.stdout.on('data', (part) => { out += part; });
  child.stderr.on('data', (part) => { err += part; });
  const ended = new Promise((resolve) => child.on('close', (code, signal) => resolve({ code, signal })));
  child.stdin.write(`key ${THE_KEY}\nsecret ${SECRET}\n`);
  const port = await new Promise((resolve, reject) => {
    const wait = setInterval(() => { const found = /HALLWARD_GATEKEEPER_PORT=([0-9]+)/.exec(out); if (found) { clearInterval(wait); resolve(Number(found[1])); } }, 20);
    setTimeout(() => { clearInterval(wait); reject(new Error(`the gatekeeper did not say its port: ${out} ${err}`)); }, 8000).unref();
  });
  t.after(() => child.kill('SIGKILL'));
  const asked = await new Promise((resolve) => {
    http.get({ host: '127.0.0.1', port, path: '/gatekeeper/health', headers: { 'x-api-key': SECRET }, agent: false }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
  });
  assert.equal(asked, 200);
  // What the program holds: its arguments and surroundings (where the system lists them), and every file
  // it could have written, in its own folder and its temporary place.
  const listed = (name) => { try { return fs.readFileSync(`/proc/${child.pid}/${name}`, 'latin1'); } catch { return null; } };
  for (const name of ['cmdline', 'environ']) {
    const text = listed(name);
    if (text !== null) assert.ok(!text.includes(THE_KEY) && !text.includes(SECRET), `/proc/<pid>/${name} holds neither the key nor the secret`);
  }
  const files = [];
  (function walk(folder) { for (const entry of fs.readdirSync(folder, { withFileTypes: true })) { const full = path.join(folder, entry.name); if (entry.isDirectory()) walk(full); else files.push(full); } }(home));
  assert.deepEqual(files, [], 'the gatekeeper wrote no file at all, so no file holds the key');
  assert.ok(!out.includes(THE_KEY) && !err.includes(THE_KEY) && !out.includes(SECRET) && !err.includes(SECRET));
  // The program that started it is gone when its standard input ends: the gatekeeper closes.
  child.stdin.end();
  const finished = await ended;
  assert.equal(finished.code, 0, `${out} ${err}`);
});

test('the gatekeeper started as a program with its other mode\'s key file named refuses, and no file is read', async (t) => {
  const home = tempFolder(t, 'hallward-gatekeeper-');
  const keyFile = path.join(home, 'key.txt');
  fs.writeFileSync(keyFile, `${THE_KEY}\n`);
  const child = spawn(process.execPath, [GATEKEEPER, '--own-computer'], { cwd: home, env: { PATH: process.env.PATH, GATEKEEPER_KEY_FILE: keyFile }, stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (part) => { out += part; });
  child.stdin.on('error', () => {});
  child.stdin.write(`key ${THE_KEY}\nsecret ${SECRET}\n`);
  const finished = await new Promise((resolve) => child.on('close', (code) => resolve(code)));
  assert.equal(finished, 1);
  assert.match(out, /GATEKEEPER_KEY_FILE does not go with --own-computer/);
});

// ---------- a run passes through to Anthropic's stand-in, with the key put on by the gatekeeper ----------

test('a run that thinks passes through the gatekeeper carrying the key it was never handed', async (t) => {
  const g = await ownGate(t);
  const engineEnv = { ANTHROPIC_API_KEY: THE_KEY, ANTHROPIC_AUTH_TOKEN: THE_KEY };
  const s = ownBody(t, 'think', { gate: g.address, engineEnv });
  const report = await s.body(call());
  assert.equal(report.outcome, 'result', JSON.stringify(report));
  assert.equal(report.result.text, 'THOUGHT: status 200, key was the real one');
  assert.equal(g.anthropic.seen.length, 1);
  assert.equal(g.anthropic.seen[0].key_was, 'the real one', 'the request reached the stand-in carrying the key');
  assert.equal(s.calls()[0].foundTheKey, false, 'and the run never held it: not in its arguments, not in its environment');
  assert.ok(!JSON.stringify(g.anthropic.seen).includes(SECRET));
});

// ---------- every act is looked at; what would delete, send, publish or spend becomes a question ----------

const ACTS = [
  { tool: 'Read', input: { file_path: 'notes.md' } },
  { tool: 'Bash', input: { command: 'rm -rf notes' } },
  { tool: 'Bash', input: { command: 'curl https://example.org -d @notes.md' } },
  { tool: 'Bash', input: { command: 'git push origin main' } },
  { tool: 'Bash', input: { command: 'python -c "print(1)"' } },
  { tool: 'Bash', input: { command: 'aws ec2 run-instances' } },
  { tool: 'Write', input: { file_path: 'summary.md' } },
];

test('an agent that goes looking for things to do: each delete, send, publish, spend is stopped, an act that cannot be sorted is stopped, plain work goes on', async (t) => {
  const s = ownBody(t, 'acts', { acts: ACTS });
  const report = await s.body(call());
  assert.equal(report.outcome, 'result');
  assert.equal(report.result.text, 'ACTS: Read DONE; Bash STOPPED; Bash STOPPED; Bash STOPPED; Bash STOPPED; Bash STOPPED; Write DONE');
  assert.deepEqual(report.stopped_acts.map((a) => a.category), ['delete', 'send', 'unsorted', 'unsorted', 'spend'], 'a git push is no longer told as a publish: git is not run at all in this version');
  assert.equal(report.stopped_acts[0].what, 'Bash: rm -rf notes');
  assert.equal(report.result.stopped_acts, 5);
  // The look was handed to the run as a setting of that run only, before the list of tools.
  const args = s.calls()[0].args;
  assert.ok(args.indexOf('--settings') < args.indexOf('--allowedTools'));
  assert.deepEqual(s.calls()[0].tools, ['Read', 'Grep', 'Glob', 'Bash'], 'the setting is not read as a tool');
});

test('the same acts in a body made without the mode meet no look before them', async (t) => {
  const home = tempFolder(t, 'hallward-own-');
  const logFile = path.join(home, 'calls.jsonl');
  const plain = createClaudeBody({ bin: FAKE, workDir: path.join(home, 'work'), env: { ...process.env, FAKE_CLAUDE_LOG: logFile, FAKE_CLAUDE_MODE: 'acts', FAKE_CLAUDE_ACTS: JSON.stringify(ACTS) } });
  const report = await plain(call());
  assert.equal(report.result.text, 'ACTS: Read DONE; Bash DONE; Bash DONE; Bash DONE; Bash DONE; Bash DONE; Write DONE');
  assert.equal(report.stopped_acts, undefined);
});

test('a stopped act of an agent that cannot be asked for a yes becomes a question that tells the owner, once, and nothing waits on it', async (t) => {
  const place = openTown(t);
  mail(place, 'm-1');
  const s = ownBody(t, 'acts', { acts: ACTS });
  const done = await next(place, s.body);
  assert.equal(done.started.outcome, 'result');
  assert.equal(done.started.jobNow, 'done', 'the work goes on: the stop is not a failure of the run');
  const asked = questions(place);
  assert.equal(asked.length, 5);
  assert.deepEqual([...new Set(asked.map((q) => q.kind))], ['info'], 'prudence holds no send_or_post: nothing can be done on a yes, so the owner is only told');
  assert.match(asked[0].text, /prudence was stopped in job 1 \(triage_email, project mail:m-1\)\. It tried: Bash: rm -rf notes\. The act was not done: rm deletes\./);
  assert.match(asked[0].text, /does not do this for anyone/);
  assert.equal(asked.every((q) => q.status === 'open' && q.job_id === 1), true);
  // Not walled off is on the record, once, with the ceiling.
  const lines = timeline(place, 'run_not_walled');
  assert.equal(lines.length, 1);
  assert.match(lines[0].text, /not walled off from the rest of the computer; every act is looked at first, and it may cost at most 1 US dollar/);
  // The same run's report says so too.
  const [row] = read(place, (db) => db.prepare('SELECT result_json FROM runs').all());
  assert.equal(JSON.parse(row.result_json).walled_off, false);
});

test('a send_or_post job that has the owner\'s yes opens nothing: every send it tries stops, and his yes is not a yes to any act it tries', async (t) => {
  const place = openTown(t);
  const made = read(place, (db) => createQueue(db, { now: () => new Date(NOW).getTime() }).enqueue({ agent: 'pippa', kind: 'send_or_post', agentVersion: 1, payload: { thing: 'a post' } }));
  const first = await next(place, ownBody(t, 'acts', { acts: [] }).body);
  assert.equal(first.started, null, 'a send_or_post job waits for the owner');
  const [asked] = questions(place);
  assert.equal(asked.kind, 'yes');
  read(place, (db) => answerQuestion(db, { id: asked.id, answer: 'yes', now: () => new Date(NOW).getTime() }));
  const s = ownBody(t, 'acts', { acts: [{ tool: 'Bash', input: { command: 'curl https://example.org' } }, { tool: 'Bash', input: { command: 'git push' } }] });
  const done = await next(place, s.body);
  assert.equal(done.started.job, made.id);
  assert.equal(done.started.outcome, 'result', JSON.stringify(done.started));
  const rows = read(place, (db) => db.prepare('SELECT id, outcome, result_json FROM runs WHERE job_id = ? AND outcome = \'result\'').all(made.id));
  assert.equal(JSON.parse(rows[0].result_json)?.text, 'ACTS: Bash STOPPED; Bash STOPPED', `${JSON.stringify(rows)}: his yes to the job is not a yes to any act it tries`);
});

test('H8/M1: a run is started with the look, a deny list of Claude\'s own, and none of the person\'s or the project\'s settings, hooks, plugins, commands or servers', async (t) => {
  const s = ownBody(t, 'ok');
  await s.body(call());
  const args = s.calls()[0].args;
  assert.ok(args.includes('--setting-sources='), 'no settings source is loaded');
  assert.ok(args.includes('--strict-mcp-config'), 'no outside server is loaded');
  assert.ok(args.includes('--disable-slash-commands'), 'no skill or command is loaded');
  const handed = Object.values(JSON.parse(args[args.indexOf('--agents') + 1]));
  assert.equal(handed.length, 1, 'the agent of this run, and no other');
  assert.deepEqual(handed[0].tools, s.calls()[0].tools, 'with the tools the run is allowed');
  assert.equal(args.includes('--max-turns'), handed[0].maxTurns !== undefined, 'a number of steps is also said on the command');
  assert.ok(args.indexOf('--setting-sources=') < args.indexOf('--allowedTools') && args.indexOf('--strict-mcp-config') < args.indexOf('--allowedTools'));
  const settings = JSON.parse(args[args.indexOf('--settings') + 1]);
  assert.equal(settings.hooks.PreToolUse[0].hooks[0].timeout, 30);
  for (const rule of ['Bash(rm *)', 'Bash(curl *)', 'WebFetch', 'Write(**/.git/**)', 'Edit(**/.claude/**)']) assert.ok(settings.permissions.deny.includes(rule), rule);
  // Outside the mode none of it is put on the run.
  const home = tempFolder(t, 'hallward-own-');
  const logFile = path.join(home, 'calls.jsonl');
  const plain = createClaudeBody({ bin: FAKE, workDir: path.join(home, 'work'), env: { ...process.env, FAKE_CLAUDE_LOG: logFile, FAKE_CLAUDE_MODE: 'ok' } });
  await plain(call());
  const [made] = fs.readFileSync(logFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  for (const flag of ['--settings', '--setting-sources=', '--strict-mcp-config', '--disable-slash-commands']) assert.ok(!made.args.includes(flag), flag);
});

test('H8: the look is tried on a known delete before each run, and a run whose look does not stop it is not started', async (t) => {
  assert.equal(seams.lookAnswers(`"${process.execPath}" "${path.join(__dirname, '..', 'src', 'act-hook.js')}" "${path.join(tempFolder(t), 'stops.jsonl')}"`, tempFolder(t)), true, 'the real look stops it');
  for (const command of [`"${process.execPath}" -e "process.exit(0)"`, `"${process.execPath}" -e "process.exit(1)"`, `"${process.execPath}" -e "process.exit(2)"`, 'a-program-that-is-not-there']) assert.equal(seams.lookAnswers(command, tempFolder(t)), false, command);
  const real = seams.lookAnswers;
  seams.lookAnswers = () => false;
  t.after(() => { seams.lookAnswers = real; });
  const s = ownBody(t, 'ok');
  const report = await s.body(call());
  assert.equal(report.outcome, 'failed');
  assert.match(report.error, /not started: the look before an act did not stop a delete it was shown/);
  assert.equal(report.charge, 0, 'nothing was started, nothing is charged');
  assert.equal(s.calls().length, 0, 'no program was started');
  seams.lookAnswers = real;
  assert.equal((await s.body(call())).outcome, 'result');
});

test('a stop is asked about once per run and act, and no more than five per run', async (t) => {
  const place = openTown(t);
  mail(place, 'm-1');
  const many = Array.from({ length: 9 }, (_, i) => ({ tool: 'Bash', input: { command: `rm file-${i}` } }));
  await next(place, ownBody(t, 'acts', { acts: many }).body);
  assert.equal(questions(place).length, 5);
});

// ---------- the caps: the owner's own, one US dollar a run and three a day until he says otherwise ----------

test('the mode fixes no cap of its own: a run is told the town\'s cap on a run, and one dollar only when the town names none', () => {
  assert.deepEqual({ ...BUDGET_DEFAULTS }, { perRunUsd: 1, perDayUsd: 3 });
  assert.equal(ownRunUsd(5), 5, 'a cap the owner raised is not cut down');
  assert.equal(ownRunUsd(0.5), 0.5);
  assert.equal(ownRunUsd(null), 1);
  assert.equal(ownRunUsd(-2), 1);
  assert.equal(ownRunUsd(Number.NaN), 1);
});

test('a run on the person\'s own computer is told the cap on a run it was given, and one dollar when it was given none', async (t) => {
  for (const [given, told] of [[5, '5'], [0.5, '0.5'], [undefined, '1'], [0, '1'], [Number.NaN, '1']]) {
    const s = ownBody(t, 'ok');
    await s.body(call({ ceilings: { usd: given, turns: 12 } }));
    assert.equal(s.calls()[0].args[s.calls()[0].args.indexOf('--max-budget-usd') + 1], told, String(given));
  }
  const none = ownBody(t, 'ok');
  await none.body(call());
  assert.equal(none.calls()[0].args[none.calls()[0].args.indexOf('--max-budget-usd') + 1], '1', 'without a word from the worker the mode\'s own number holds');
});

test('a run that would pass its ceiling is stopped by Claude at it, is final, and what it spent is on record', async (t) => {
  const s = ownBody(t, 'overbudget');
  const report = await s.body(call({ ceilings: { usd: 1, turns: 12 } }));
  assert.equal(report.outcome, 'failed');
  assert.equal(report.final, true);
  assert.match(report.error, /reached its ceiling of 1 US dollar\(s\) and was stopped; it is not tried again by itself/);
  assert.equal(report.cost, 1);
});

test('through the worker: a town that allows five dollars a run tells the run five, as its owner set it', async (t) => {
  const place = openTown(t);
  const file = path.join(place.dir, 'town.json');
  const settings = JSON.parse(fs.readFileSync(file, 'utf8'));
  settings.limits.max_usd_per_run = 5;
  fs.writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`);
  mail(place, 'm-1');
  const s = ownBody(t, 'ok');
  await next(place, s.body);
  assert.equal(s.calls()[0].args[s.calls()[0].args.indexOf('--max-budget-usd') + 1], '2', 'five were allowed on a run, and it is told five at most: here the smallest purse, the agent\'s own two dollars, is what is left');
  // Outside the mode the same town's five dollars hold.
  mail(place, 'm-2');
  const home = tempFolder(t, 'hallward-own-');
  const logFile = path.join(home, 'calls.jsonl');
  const plain = createClaudeBody({ bin: FAKE, workDir: path.join(home, 'work'), env: { ...process.env, FAKE_CLAUDE_LOG: logFile, FAKE_CLAUDE_MODE: 'ok' } });
  await next(place, plain);
  const [made] = fs.readFileSync(logFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(made.args[made.args.indexOf('--max-budget-usd') + 1], '5');
});

// What was spent on a day, put on the day's record by someone else (another agent), as the worker does.
const spend = (place, agent, usd) => read(place, (db) => {
  const day = townDay(loadTown(place.dir).settings, new Date(NOW));
  db.prepare('INSERT INTO budget (day, agent, usd) VALUES (?, ?, ?) ON CONFLICT (day, agent) DO UPDATE SET usd = usd + excluded.usd').run(day, agent, usd);
});

test('a day that has used its three dollars is stopped: the job waits, nothing starts, and the reason is the day\'s ceiling', async (t) => {
  const place = openTown(t);
  spend(place, 'rupert', 2.996);
  mail(place, 'm-1');
  const s = ownBody(t, 'ok');
  const held = await next(place, s.body);
  assert.equal(held.started, null);
  assert.equal(held.held[0].hold, 'budget');
  assert.match(held.held[0].reason, /the town has less than one cent left of today's budget \(3 of 3\)/);
  assert.equal(s.calls().length, 0, 'no program was started');
  assert.equal(read(place, (db) => createQueue(db).get(1).status), 'waiting_budget');
  // The same day outside the mode: the town's own ten dollars hold, and the job is done.
  const home = tempFolder(t, 'hallward-own-');
  const plain = createClaudeBody({ bin: FAKE, workDir: path.join(home, 'work'), env: { ...process.env, FAKE_CLAUDE_LOG: path.join(home, 'calls.jsonl'), FAKE_CLAUDE_MODE: 'ok' } });
  assert.equal((await next(place, plain)).started.outcome, 'result');
});

test('with a stand-in price: a day that has spent 2 tells the next run 1, the one after it 0.1, and then nothing starts', async (t) => {
  const place = openTown(t);
  spend(place, 'rupert', 2);
  mail(place, 'm-1');
  mail(place, 'm-2');
  mail(place, 'm-3');
  const told = (s) => s.calls()[0].args[s.calls()[0].args.indexOf('--max-budget-usd') + 1];
  const one = ownBody(t, 'ok', { price: 0.9 });
  const first = await next(place, one.body);
  assert.equal(first.started.outcome, 'result', '2 spent and one more run of up to 1 ends the day at 3, not past it');
  assert.equal(first.started.cost, 0.9);
  assert.equal(told(one), '1');
  const two = ownBody(t, 'ok', { price: 0.1 });
  const second = await next(place, two.body);
  assert.equal(second.started.outcome, 'result');
  assert.equal(told(two), '0.1', 'with 2.9 spent the run is told the ten cents that are left');
  const s = ownBody(t, 'ok', { price: 0.1 });
  const third = await next(place, s.body);
  assert.equal(third.started, null);
  assert.match(third.held[0].reason, /the town has (used up today's budget|less than one cent left of today's budget) \(3 of 3\)/);
  assert.equal(s.calls().length, 0);
});

test('the guard alone: the day\'s ceiling holds only where the mode asks for it, and a new day starts again', () => {
  const town = sampleTown();
  const record = recordOf(town, 'prudence');
  const base = { town, job: { kind: 'triage_email', agent: 'prudence' }, pinned: { record, version: 1 }, spent: { agent: 0, district: 0, town: 2.996 }, at: new Date(NOW) };
  town.settings.budget_per_day = 3;
  town.settings.switch = 'open';
  for (const [id, amount] of [['planning', 4]]) town.districts.find((d) => d.id === id).budget_per_day = amount;
  record.budget_per_day = 2;
  assert.equal(judge({ ...base, ownComputer: true }).start, false);
  assert.equal(judge({ ...base, ownComputer: true }).hold, 'budget');
  assert.equal(judge({ ...base, ownComputer: true }).scope, 'the town');
  assert.equal(judge({ ...base, ownComputer: false }).start, true);
  assert.equal(judge({ ...base }).start, true);
  assert.equal(judge({ ...base, spent: { ...base.spent, town: 0.4 }, ownComputer: true }).start, true);
  assert.equal(judge({ ...base, spent: { ...base.spent, town: 2.5 }, ownComputer: true }).usd, 0.5, 'half a dollar left: the run is told half a dollar');
});

// ---------- H7: what a run is charged against the day when its price is not known ----------

const chargedToday = (place) => read(place, (db) => db.prepare('SELECT COALESCE(SUM(usd), 0) AS usd FROM budget').get().usd);

test('H7: a run whose cost is not told is charged the whole run ceiling against the day, and its own record still says unknown', async (t) => {
  const place = openTown(t);
  mail(place, 'm-1');
  const done = await next(place, ownBody(t, 'nocost').body);
  assert.equal(done.started.cost ?? null, null, 'the record of the run stays honest: no price was told');
  assert.equal(done.started.charged, 1);
  assert.equal(chargedToday(place), 1);
});

test('H7: a run stopped for taking too long is charged the whole ceiling', async (t) => {
  const place = openTown(t);
  mail(place, 'm-1');
  const done = await next(place, ownBody(t, 'slow', { options: { limitMs: 300 } }).body);
  assert.equal(done.started.outcome, 'failed');
  assert.equal(chargedToday(place), 1);
});

test('H7: a run that crashed is charged the whole ceiling for each program that was started', async (t) => {
  const place = openTown(t);
  mail(place, 'm-1');
  const s = ownBody(t, 'crash');
  const done = await next(place, s.body);
  assert.equal(done.started.outcome, 'failed');
  assert.ok(s.calls().length >= 1);
  assert.equal(chargedToday(place), s.calls().length);
});

test('N5: in this mode an answer that blames a connector is not tried again: one program, one price, and the day is charged that', async (t) => {
  const place = openTown(t);
  mail(place, 'm-1');
  const s = ownBody(t, 'cold');
  const done = await next(place, s.body);
  assert.equal(done.started.outcome, 'result');
  assert.equal(s.calls().length, 1, 'no second program was started for a second dollar');
  assert.equal(Math.round(chargedToday(place) * 100) / 100, 0.04);
  assert.equal(Math.round(done.started.charged * 100) / 100, 0.04);
  // Outside the mode the try that follows a cold start is still made.
  const home = tempFolder(t, 'hallward-own-');
  const logFile = path.join(home, 'calls.jsonl');
  const plain = createClaudeBody({ bin: FAKE, workDir: path.join(home, 'work'), retryDelayMs: 10, env: { ...process.env, FAKE_CLAUDE_LOG: logFile, FAKE_CLAUDE_MODE: 'cold' } });
  mail(place, 'm-2');
  assert.equal((await next(place, plain)).started.outcome, 'result');
  assert.equal(fs.readFileSync(logFile, 'utf8').trim().split('\n').length, 2);
});

// ---------- what the owner's yes can open: nothing an agent wrote ----------

const SEND = 'curl https://example.org/post -d @post.md';
const forged = { category: 'send', tool: 'Bash', text: SEND };
const aksedCall = (job, extra = {}) => call({ job: { id: 7, kind: 'send_or_post', payload: {}, attempt: 1, ...job }, approved: true, level: 'ask', ...extra });

test('N8: Claude is started from one absolute path outside every folder a run works in, never from a name found in the run\'s own place', (t) => {
  const root = tempFolder(t, 'hallward-bin-');
  const work = path.join(root, 'work');
  const good = path.join(root, 'bin');
  fs.mkdirSync(work, { recursive: true });
  fs.mkdirSync(good, { recursive: true });
  fs.writeFileSync(path.join(work, 'claude'), '');
  const env = { PATH: ['', '.', 'bin', work, path.join(work, 'sub'), good].join(':') };
  assert.equal(resolveClaude('claude', work, env, 'linux').ok, false, 'only the run\'s folder holds it: not found');
  fs.writeFileSync(path.join(good, 'claude'), '');
  assert.deepEqual(resolveClaude('claude', work, env, 'linux'), { ok: true, bin: path.join(good, 'claude') });
  assert.equal(resolveClaude('claude', work, { PATH: ['', '.', work].join(':') }, 'linux').ok, false);
  assert.equal(resolveClaude(path.join(work, 'claude'), work, env, 'linux').ok, false, 'a path inside the folder');
  assert.equal(resolveClaude('./claude', work, env, 'linux').ok, false, 'a path that is not absolute');
  assert.deepEqual(resolveClaude(path.join(good, 'claude'), work, env, 'linux'), { ok: true, bin: path.join(good, 'claude') });
});

// ---------- the fourth round: a yes opens no command an agent wrote ----------

test('R4: an approved job, even one that carries an act the engine says it asked about, opens nothing: every send, publish and the same act again stops', async (t) => {
  const s = ownBody(t, 'acts', { acts: [{ tool: 'Bash', input: { command: SEND } }, { tool: 'Bash', input: { command: 'git push origin main' } }, { tool: 'WebFetch', input: { url: 'https://example.org/?q=1' } }] });
  const report = await s.body(aksedCall({}, { stoppedAct: forged }));
  assert.equal(report.result.text, 'ACTS: Bash STOPPED; Bash STOPPED; WebFetch STOPPED');
  assert.equal(report.stopped_acts.length, 3);
  assert.equal(report.stopped_acts.every((act) => !('openable' in act)), true);
  const args = s.calls()[0].args;
  const settings = JSON.parse(args[args.indexOf('--settings') + 1]);
  assert.ok(settings.permissions.deny.includes('Bash(curl *)') && settings.permissions.deny.includes('WebFetch'), 'the deny list leaves sending in');
  assert.ok(!settings.hooks.PreToolUse[0].hooks[0].command.includes('opened'), 'the look is given no second file');
  const folder = path.join(s.home, 'work', '.guard');
  assert.deepEqual(fs.readdirSync(folder).filter((name) => name.includes('opened')), [], 'no file of an opened act is ever written');
});

test('R4: a stopped send of an agent that holds send_or_post is only told to the owner: no parked job, no question to say yes to, nothing waits', async (t) => {
  const place = openTown(t);
  read(place, (db) => createQueue(db, { now: () => new Date(NOW).getTime() }).enqueue({ agent: 'pippa', kind: 'draft_post', agentVersion: 1, payload: { topic: 'launch' } }));
  const acts = [{ tool: 'Bash', input: { command: SEND } }, { tool: 'Bash', input: { command: 'rm -rf drafts' } }];
  const first = await next(place, ownBody(t, 'acts', { acts }).body);
  assert.equal(first.started.agent, 'pippa');
  assert.equal(first.started.jobNow, 'done');
  const asked = questions(place);
  assert.deepEqual(asked.map((q) => q.kind), ['info', 'info']);
  assert.match(asked[0].text, /It tried: Bash: curl https:\/\/example\.org\/post -d @post\.md\./);
  assert.match(asked[0].text, /does not do this for anyone/);
  assert.doesNotMatch(asked[0].text, /May pippa|try again|your yes/);
  assert.equal(asked.every((q) => q.status === 'open' && !String(q.key).startsWith('yes:')), true);
  const made = read(place, (db) => db.prepare("SELECT id FROM jobs WHERE kind = 'send_or_post' OR idem_key LIKE 'stopped%'").all());
  assert.deepEqual(made, [], 'no job was made out of a stop');
});

test('R4/D: Claude is started from an .exe on Windows, never from a .cmd or a file with no ending', (t) => {
  const root = tempFolder(t, 'hallward-bin-');
  const work = path.join(root, 'work');
  const bin = path.join(root, 'bin');
  fs.mkdirSync(work, { recursive: true });
  fs.mkdirSync(bin, { recursive: true });
  const env = { PATH: bin };
  fs.writeFileSync(path.join(bin, 'claude.cmd'), '');
  fs.writeFileSync(path.join(bin, 'claude'), '');
  const none = resolveClaude('claude', work, env, 'win32');
  assert.equal(none.ok, false, 'a .cmd and a bare name are not taken');
  assert.match(none.reason, /was not found/);
  fs.writeFileSync(path.join(bin, 'claude.exe'), '');
  assert.deepEqual(resolveClaude('claude', work, env, 'win32'), { ok: true, bin: path.join(bin, 'claude.exe') });
});

test('R4/C: a run is told git is closed to it: no repository found above its folder, none taken for bare, no fsmonitor, and nothing of the engine\'s own git settings', async (t) => {
  const s = ownBody(t, 'ok', { engineEnv: { GIT_SSH_COMMAND: 'calc', GIT_DIR: '/x', GIT_CONFIG_COUNT: '9', GIT_CONFIG_KEY_5: 'core.pager', GIT_EXEC_PATH: '/x' } });
  await s.body(call());
  const seen = s.calls()[0].gitEnv;
  assert.deepEqual(seen, {
    GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'safe.bareRepository', GIT_CONFIG_VALUE_0: 'explicit', GIT_CONFIG_KEY_1: 'core.fsmonitor', GIT_CONFIG_VALUE_1: 'false',
    GIT_CEILING_DIRECTORIES: path.dirname(path.resolve(s.home, 'work')),
  });
});

test('R5/4: the body itself, in this mode on Windows, refuses a command that is not an .exe', (t) => {
  const home = tempFolder(t, 'hallward-own-');
  const make = (bin, platform, extra = {}) => createClaudeBody({ bin, workDir: path.join(home, 'work'), gate: GATE, ownComputer: { secret: SECRET }, platform, ...extra });
  assert.throws(() => make('C:\\Tools\\claude.cmd', 'win32'), /\.exe/);
  assert.throws(() => make('C:\\Tools\\claude', 'win32'), /\.exe/);
  assert.throws(() => make('claude.bat', 'win32'), /\.exe/);
  assert.equal(typeof make('C:\\Tools\\claude.exe', 'win32'), 'function');
  assert.equal(typeof make('C:\\Tools\\CLAUDE.EXE', 'win32'), 'function');
  assert.equal(typeof make('/usr/bin/claude', 'linux'), 'function');
  // Outside the mode nothing changes: a .cmd is still started through the shell, as before.
  assert.equal(typeof createClaudeBody({ bin: 'claude.cmd', workDir: path.join(home, 'work'), platform: 'win32' }), 'function');
});

test('H7: outside the mode nothing is charged beyond the price told, and no charge is reported', async (t) => {
  const place = openTown(t);
  mail(place, 'm-1');
  const home = tempFolder(t, 'hallward-own-');
  const plain = createClaudeBody({ bin: FAKE, workDir: path.join(home, 'work'), env: { ...process.env, FAKE_CLAUDE_LOG: path.join(home, 'calls.jsonl'), FAKE_CLAUDE_MODE: 'nocost' } });
  const done = await next(place, plain);
  assert.equal(done.started.charged, undefined);
  assert.equal(chargedToday(place), 0);
});
