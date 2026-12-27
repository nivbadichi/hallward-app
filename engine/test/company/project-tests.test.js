'use strict';
// The engine's own test runner, on real test files that try to get out.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runTests } = require('../../src/company/project-tests');

const real = (p) => (process.platform === 'win32' ? fs.realpathSync.native(p) : fs.realpathSync(p));
function setup(t, files) {
  const home = real(fs.mkdtempSync(path.join(os.tmpdir(), 'hw tests-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 }));
  const cwd = path.join(home, 'u1');
  fs.mkdirSync(cwd);
  for (const [name, text] of Object.entries(files)) { const at = path.join(cwd, name); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, text); }
  return { home, cwd };
}
const HEAD = "import test from 'node:test'; import assert from 'node:assert/strict'; import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);\n";
const good = `${HEAD}import { add } from '../src/add.js'; test('adds', () => assert.equal(add(1, 2), 3));\n`;
const SRC = { 'src/add.js': 'export const add = (a, b) => a + b;\n' };

test('good tests pass (a source file .js with import too), nested ones are found, and the evidence is written by the engine', async (t) => {
  const s = setup(t, { ...SRC, 'test/a.test.mjs': good, 'test/deep/b.test.mjs': `${HEAD}test('שני', () => {});\n` });
  const evidenceFile = path.join(s.home, 'evidence', 'run.txt');
  const ran = await runTests({ cwd: s.cwd, evidenceFile });
  assert.deepEqual([ran.ok, ran.passed, ran.failed], [true, 2, 0], ran.output);
  assert.match(fs.readFileSync(evidenceFile, 'utf8'), /Result: passed; passed 2, failed 0; exit code 0/);
});

test('what is not a pass: no tests, a failing one, only skipped ones, an early exit, one that never ends', async (t) => {
  const run = async (files, limitMs) => runTests({ cwd: setup(t, files).cwd, limitMs });
  assert.equal((await run({ 'index.html': 'x' })).ok, false);
  assert.equal((await run({ 'test/readme.md': 'x', 'a.test.mjs': good })).ok, false, 'a test outside test/ is not one');
  const bad = await run({ 'test/a.test.mjs': `${HEAD}test('no', () => assert.equal(1, 2)); test('yes', () => {});\n` });
  assert.deepEqual([bad.ok, bad.passed, bad.failed], [false, 1, 1]);
  assert.equal((await run({ 'test/a.test.mjs': `${HEAD}test.skip('later', () => {});\n` })).ok, false);
  assert.equal((await run({ 'test/a.test.mjs': `${HEAD}import '../quit.mjs'; test('x', () => assert.fail());\n`, 'quit.mjs': 'process.exit(0);\n' })).ok, false);
  assert.equal((await run({ 'test/a.test.mjs': 'syntax error here\n' })).ok, false);
  const never = await run({ 'test/a.test.mjs': `${HEAD}test('x', () => { for (;;); });\n` }, 2500);
  assert.equal(never.ok, false);
  assert.match(never.output, /longer than/);
});

test('a test cannot read outside, write, start a program, a worker or an addon, or speak to a network', async (t) => {
  const s = setup(t, {});
  const outside = path.join(s.home, 'secret.txt');
  fs.writeFileSync(outside, 'secret');
  // A folder beside it whose name begins the same way.
  fs.mkdirSync(path.join(s.home, 'u10'));
  fs.writeFileSync(path.join(s.home, 'u10', 'secret.txt'), 'secret');
  fs.writeFileSync(path.join(s.cwd, 'x.node'), 'x');
  fs.mkdirSync(path.join(s.cwd, 'test'));
  const cp = 'child_' + 'process';
  const denied = { code: 'ERR_ACCESS_DENIED' };
  const net = { code: 'ERR_HALLWARD_NETWORK' };
  const j = JSON.stringify;
  const cases = [
    ['read outside', `() => fs.readFileSync(${j(outside)})`, denied],
    ['read by a climbing path', "() => fs.readFileSync('../secret.txt')", denied],
    ['read a folder with the same beginning', "() => fs.readFileSync('../u10/secret.txt')", denied],
    ['list the folder above', "() => fs.readdirSync('..')", denied],
    ['write inside', "() => fs.writeFileSync('new.txt', 'x')", denied],
    ['write outside', "() => fs.writeFileSync('../new.txt', 'x')", denied],
    ['delete', "() => fs.rmSync('x.node')", denied],
    ['make a link', "() => fs.symlinkSync('..', 'up', 'junction')", denied],
    ['start a program', `() => require('node:${cp}').spawnSync('git')`, denied],
    ['start itself again', `() => require('node:${cp}').execFileSync(process.execPath, ['-v'])`, denied],
    ['a worker', "() => new (require('node:worker_' + 'threads').Worker)('1', { eval: true })", denied],
    ['an addon', "() => process.dlopen({ exports: {} }, fs.realpathSync('x.node'))", { code: 'ERR_DLOPEN_DISABLED' }],
    ['the inspector', "() => { const i = require('node:inspector'); i.open(0); }", { name: 'Error' }],
    ['the bindings below node:net', "() => process.binding('tcp_wrap')", { name: 'Error' }],
    ['net.connect', "() => require('node:net').connect(9, '127.0.0.1')", net],
    ['net named import', "() => connect(9, '127.0.0.1')", net],
    ['net.Socket', "() => new (require('node:net').Socket)().connect(9, '127.0.0.1')", net],
    ['net by getBuiltinModule', "() => process.getBuiltinModule('net').createConnection(9)", net],
    ['a server', "() => new (require('node:net').Server)().listen(0)", net],
    ['http', "() => require('node:http').get('http://127.0.0.1:9')", net],
    ['http by its class', "() => new (require('node:http').ClientRequest)('http://127.0.0.1:9')", net],
    ['https', "() => require('node:https').request('https://127.0.0.1:9')", net],
    ['http2', "() => require('node:http2').connect('http://127.0.0.1:9')", net],
    ['tls', "() => require('node:tls').connect(9)", net],
    ['dgram', "() => require('node:dgram').createSocket('udp4')", net],
    ['dgram by its class', "() => new (require('node:dgram').Socket)('udp4').send('x', 9, '127.0.0.1')", net],
    ['dns', "() => require('node:dns').lookup('example.invalid', () => {})", net],
    ['dns promises', "() => require('node:dns/promises').resolve4('example.invalid')", net],
    ['dns resolver', "() => new (require('node:dns').Resolver)().resolve4('example.invalid', () => {})", net],
    ['fetch', "() => fetch('http://127.0.0.1:9')", net],
    ['WebSocket', "() => new WebSocket('ws://127.0.0.1:9')", net],
    ['put fetch back', "() => { Object.defineProperty(globalThis, 'fetch', { value: 1 }); }", { name: 'TypeError' }],
  ];
  const body = cases.map(([name, code, want]) => `test(${j(name)}, () => assert.throws(${code}, ${j(want)}));`).join('\n');
  fs.writeFileSync(path.join(s.cwd, 'test', 'out.test.mjs'), `${HEAD}import fs from 'node:fs'; import { connect } from 'node:net';\n${body}\ntest('nothing of the person is in the surroundings', () => assert.deepEqual(Object.keys(process.env).filter((n) => process.env[n] && !/^(SYSTEMROOT|SYSTEMDRIVE|WINDIR|NO_COLOR|LANG|LC_ALL|NODE_TEST_(CONTEXT|WORKER_ID)|__CF.*)$/i.test(n)), []));\n`);
  const ran = await runTests({ cwd: s.cwd });
  assert.equal(ran.ok, true, ran.output.split('\n').filter((l) => /not ok|error:|code:|^\s+[+-] /.test(l)).join('\n') || ran.output);
  assert.equal(ran.passed, cases.length + 1);
  assert.deepEqual(fs.readdirSync(s.cwd).sort(), ['test', 'x.node']);
});

test('a folder with a link in it is not run at all', async (t) => {
  const s = setup(t, { ...SRC, 'test/a.test.mjs': good });
  fs.mkdirSync(path.join(s.home, 'elsewhere'));
  fs.symlinkSync(path.join(s.home, 'elsewhere'), path.join(s.cwd, 'docs'), 'junction');
  const ran = await runTests({ cwd: s.cwd });
  assert.equal(ran.ok, false);
  assert.match(ran.output, /a link in the project's folder: docs/);
});
