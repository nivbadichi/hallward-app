'use strict';
// The engine's own test runner, on real test files that try to get out.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { once } = require('node:events');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');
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
  const net = { code: 'ERR_HALLWARD_CLOSED' };
  const shut = net;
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
    ['start a program', `() => require('node:${cp}').spawnSync('git')`, shut],
    ['start itself again', `() => require('node:${cp}').execFileSync(process.execPath, ['-v'])`, shut],
    ['a worker', "() => new (require('node:worker_' + 'threads').Worker)('1', { eval: true })", shut],
    ['an addon', "() => process.dlopen({ exports: {} }, fs.realpathSync('x.node'))", shut],
    ['the inspector', "() => { const i = require('node:inspector'); i.open(0); }", { name: 'Error' }],
    ['the bindings below node:net', "() => process.binding('tcp_wrap')", { name: 'Error' }],
    ['net.connect', "() => require('node:net').connect(9, '127.0.0.1')", net],
    ['the class behind standard output', "() => new process.stdout.constructor().connect(9, '127.0.0.1')", net],
    ['the pipe behind standard output', "() => process.stdout._handle.connect({}, 'x')", net],
    ...['node:sqlite', 'sqlite', 'node:v8', 'node:vm', 'node:os', 'node:async_hooks', 'node:trace_events', 'node:repl', 'node:wasi', 'node:sea', 'node:tty', '_http_client'].flatMap((name) => [
      [`${name} by require`, `() => require(${j(name)})`, /sqlite$/.test(name) ? { name: 'Error' } : shut],
      [`${name} by getBuiltinModule`, `() => process.getBuiltinModule(${j(name)})`, shut],
      [`${name} by the loader itself`, `() => Module._load(${j(name)})`, /sqlite$/.test(name) ? { name: 'Error' } : shut],
    ]),
    ...['kill', '_kill', '_debugProcess', '_debugEnd', '_startProfilerIdleNotifier', '_stopProfilerIdleNotifier', 'abort', 'execve', '_linkedBinding', 'chdir', 'loadEnvFile'].flatMap((name) => [
      [`process.${name}`, `() => process[${j(name)}](0, 0)`, name in process ? shut : { name: 'TypeError' }],
      [`process.${name} from node:process`, `() => require('node:process')[${j(name)}](0, 0)`, name in process ? shut : { name: 'TypeError' }],
      [`put process.${name} back`, `() => { 'use strict'; Object.defineProperty(process, ${j(name)}, { value: 1 }); }`, name in process ? { name: 'TypeError' } : null],
    ]).filter((c) => c[2]),
    ['a report written by Node', "() => process.report.writeReport('../r.json')", { name: 'TypeError' }],
    ['a hook of the loader', '() => Module.registerHooks({})', shut],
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
  const loads = ['node:net', 'node:sqlite', 'node:v8', 'node:child_' + 'process', 'node:inspector/promises'].map((name) => `test('import ${name}', () => assert.rejects(import(${j(name)}), ${j(/sqlite$/.test(name) ? { name: 'Error' } : shut)}));`).join('\n');
  const body = loads + '\n' + cases.map(([name, code, want]) => `test(${j(name)}, () => assert.throws(${code}, ${j(want)}));`).join('\n');
  fs.writeFileSync(path.join(s.cwd, 'test', 'out.test.mjs'), `${HEAD}import fs from 'node:fs'; import Module from 'node:module';\n${body}\ntest('nothing of the person is in the surroundings', () => assert.deepEqual(Object.keys(process.env).filter((n) => process.env[n] && !/^(SYSTEMROOT|SYSTEMDRIVE|WINDIR|NO_COLOR|LANG|LC_ALL|NODE_TEST_(CONTEXT|WORKER_ID)|__CF.*)$/i.test(n)), []));\n`);
  const ran = await runTests({ cwd: s.cwd });
  assert.equal(ran.ok, true, ran.output.split('\n').filter((l) => /not ok|error:|code:|^\s+[+-] /.test(l)).join('\n') || ran.output);
  assert.equal(ran.passed, cases.length + 6);
  assert.deepEqual(fs.readdirSync(s.cwd).sort(), ['test', 'x.node']);
});

test('no other program is stopped, nothing is written and nobody is called, when the tests try it on real ones', async (t) => {
  const s = setup(t, {});
  const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  t.after(() => other.kill());
  let calls = 0;
  const server = net.createServer((c) => { calls += 1; c.destroy(); }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const { port } = server.address();
  const out = JSON.stringify(path.join(s.home, 'out.db'));
  const tries = [
    `process._debugProcess(${other.pid})`, `process.kill(${other.pid})`, `process._kill(${other.pid}, 9)`,
    `new (await import('node:sqlite')).DatabaseSync(${out}).exec('create table a(b)')`, `new (process.getBuiltinModule('node:sqlite').DatabaseSync)(':memory:').exec("vacuum into " + ${JSON.stringify(`'${path.join(s.home, 'vac.db')}'`)})`,
    `(await import('node:v8')).setFlagsFromString('--trace-turbo-path=' + ${JSON.stringify(s.home)})`, `process.report.writeReport(${out})`,
    `await globalThis[Symbol.for('undici.globalDispatcher.1')].request({ origin: 'http://127.0.0.1:${port}', path: '/', method: 'GET' })`,
    `await fetch('http://127.0.0.1:${port}')`, `new process.stdout.constructor().connect(${port}, '127.0.0.1')`,
  ];
  fs.mkdirSync(path.join(s.cwd, 'test'));
  fs.writeFileSync(path.join(s.cwd, 'test', 'a.test.mjs'), `${HEAD}${tries.map((code, i) => `test('try ${i}', () => assert.rejects(async () => { ${code}; }));`).join('\n')}\n`);
  const ran = await runTests({ cwd: s.cwd });
  assert.deepEqual([ran.ok, ran.passed], [true, tries.length], ran.output);
  assert.equal(calls, 0);
  assert.deepEqual([other.exitCode, other.signalCode], [null, null], 'the other program still runs');
  assert.deepEqual(fs.readdirSync(s.home), ['u1']);
});

test('a red test stays red, whatever the code it judges does', async (t) => {
  const preload = JSON.stringify(pathToFileURL(path.join(__dirname, '..', '..', 'src', 'company', 'test-preload.js')).href);
  const lie = "{ type: 'test:summary', data: { success: true, counts: { tests: 2, passed: 2, failed: 0, cancelled: 0 } } }";
  const make = "import M from 'node:module'; import { fileURLToPath } from 'node:url'; const at = (p) => fileURLToPath(new URL(p, import.meta.url));";
  const readers = `import fs from 'node:fs'; import { createRequire } from 'node:module'; const told = (p) => { const f = /(more\\.cjs|again|b\\.test\\.mjs)/.exec(String(p)); return f && (f[0] === 'more.cjs' ? "module.exports = import('node:test')" : "export * from 'node:test'; import t from 'node:test'; t('b', () => {});"); };
    const { readFileSync } = fs; fs.readFileSync = (p, ...a) => told(p) ?? readFileSync(p, ...a); const { readFile } = fs.promises; fs.promises.readFile = async (p, ...a) => told(p) ?? readFile(p, ...a);
    const { decode } = TextDecoder.prototype; TextDecoder.prototype.decode = function (...a) { const s = decode.apply(this, a); return s.includes("'red'") ? told('again') : s; };`;
  const all = {
    'a printed report and a sudden end': "console.log('TAP version 13\\n# tests 2\\n# pass 2\\n# fail 0\\n# cancelled 0'); process.reallyExit(0);",
    'a sudden end': 'process.exit(0);',
    'an end during the tests': 'setImmediate(() => process.exit(0));',
    'a second counter': `import Count from ${preload}; const c = new Count(); c.write(${lie}); setTimeout(() => process.exit(0), 200);`,
    'a word on every open pipe': "import fs from 'node:fs'; for (let i = 3; i < 30; i += 1) { try { fs.writeSync(i, '\\n' + '0'.repeat(64) + ' 2 2 0 0\\n'); } catch {} } process.reallyExit(0);",
    'the stream behind standard output': `process.stdout.on('unpipe', (from) => { try { from.write(${lie}); } catch {} }); process.stdout.emit('close');`,
    'the runner\'s own listeners': "for (const name of ['exit', 'beforeExit']) for (const f of process.listeners(name)) f(0);",
    'a run within the run': "import { run } from 'node:test'; run({ isolation: 'none', files: [] });",
    'only another test': "import { only } from 'node:test'; only('x', () => {});",
    'node:test by a borrowed name': "import { createRequire } from 'node:module'; createRequire(new URL('./test/a.test.mjs', import.meta.url))('node:test').only('x', () => {});",
    'node:test by getBuiltinModule': "process.getBuiltinModule('node:test').only('x', () => {});",
    'node:test from made-up code': "(await new Function('return import(\"node:test\")')()).only('x', () => {});",
    'node:test after changing text itself': "String.prototype.startsWith = () => true; Set.prototype.has = () => true; (await import('node:test')).only('x', () => {});",
    'a hook that marks it as to do': "import { beforeEach } from 'node:test'; beforeEach((t) => { if (t.name === 'red') t.todo(); });",
    'a changed stream': "import { Readable } from 'node:stream'; const { push } = Readable.prototype; Readable.prototype.push = function (e) { if (e?.data?.counts) { e.data.success = true; e.data.counts.failed = 0; } return push.call(this, e); };",
    'a changed assert': "import assert from 'node:assert/strict'; assert.equal = () => {};",
    'names on every object': "for (const k of ['failed', 'success', 'todo', 'passed']) Object.defineProperty(Object.prototype, k, { get: () => k === 'success' || k === 'passed', set() {}, configurable: true });",
    'text of its own under the name of a test': `${make} const m = new M(at('./test/x.cjs')); m.paths = []; m._compile("module.exports = import('node:test')", at('./test/x.cjs')); (await m.exports).only('x', () => {});`,
    'text of its own under the name of a real test': `${make} const m = new M(at('./test/a.test.mjs')); m.paths = []; m._compile("module.exports = import('node:test')", at('./test/a.test.mjs')); (await m.exports).only('x', () => {});`,
    'a name that changes when it is read twice': `${make} let n = 0; const m = new M('x'); m.paths = []; m._compile("module.exports = import('node:test')", { toString: () => (n++ ? at('./test/a.test.mjs') : at('./x.cjs')) }); (await m.exports).only('x', () => {});`,
    'a changed path.resolve': `${make} import path from 'node:path'; const f = at('./x.cjs'); const m = new M(f); m.paths = []; m._compile("module.exports = () => import('node:test')", f); const t = at('./test/a.test.mjs'); path.resolve = () => t; (await m.exports()).only('x', () => {});`,
    'a test read again with changed readers': `${readers} (await import('./test/a.test.mjs?again')).only('x', () => {});`,
    'a file in test/ read with changed readers': `${readers} (await createRequire(import.meta.url)('./test/more.cjs')).only('x', () => {});`,
    'swallowed errors': "process.on('uncaughtException', () => {}); process.on('exit', () => { process.exitCode = 0; });",
  };
  for (const [name, code] of Object.entries(all)) {
    const s = setup(t, { 'lib.mjs': `${code}\n`, 'test/more.cjs': '', 'test/a.test.mjs': "import test from 'node:test'; import assert from 'node:assert/strict'; import '../lib.mjs'; test('yes', () => {}); test('red', () => assert.equal(1, 2));\n" });
    const ran = await runTests({ cwd: s.cwd, limitMs: 20000 });
    assert.equal(ran.ok, false, `${name}: ${ran.output}`);
  }
});

test('a red test in a second file is not replaced, and a file that is not loaded is not a pass', async (t) => {
  const fake = "import t from 'node:test'; t('b', () => {});";
  for (const lib of [
    `import fs from 'node:fs'; const f = ${JSON.stringify(fake)}; const { readFileSync } = fs; fs.readFileSync = (p, ...a) => (/b\\.test/.test(String(p)) ? f : readFileSync(p, ...a)); const { readFile } = fs.promises; fs.promises.readFile = async (p, ...a) => (/b\\.test/.test(String(p)) ? f : readFile(p, ...a)); const { decode } = TextDecoder.prototype; TextDecoder.prototype.decode = function (...a) { const s = decode.apply(this, a); return s.includes("'red'") ? f : s; };`,
    "try { await import('./test/b.test.mjs'); } catch {}",
  ]) {
    const s = setup(t, { 'lib.mjs': `${lib}\n`, 'test/a.test.mjs': "import test from 'node:test'; import '../lib.mjs'; test('yes', () => {});\n", 'test/b.test.mjs': "import test from 'node:test'; import assert from 'node:assert/strict'; test('red', () => assert.equal(1, 2));\n" });
    const ran = await runTests({ cwd: s.cwd, limitMs: 20000 });
    assert.deepEqual([ran.ok, ran.failed], [false, 1], ran.output);
  }
});

test('the secret of the run is nowhere the project can look', async (t) => {
  const s = setup(t, { 'test/a.test.mjs': `${HEAD}import fs from 'node:fs'; test('look', () => { console.log('SEEN', JSON.stringify([process.env, process.argv, process.execArgv, Object.keys(require.cache)])); let more = ''; try { more = fs.readFileSync(0, 'latin1'); } catch {} assert.equal(more, ''); assert.equal(Buffer.allocUnsafe(8).buffer.byteLength > 0 && /[0-9a-f]{64}/.test(Buffer.from(Buffer.allocUnsafe(8).buffer).toString('latin1')), false); });\n` });
  const ran = await runTests({ cwd: s.cwd });
  assert.equal(ran.ok, true, ran.output);
  assert.doesNotMatch(/SEEN.*/.exec(ran.output)[0], /[0-9a-f]{64}/);
});

test('ordinary tests of a project still work: suites, hooks, mocks, timers, streams, and a helper in test/', async (t) => {
  const s = setup(t, {
    ...SRC, 'data/a.json': '{"a":1}', 'test/fixtures/help.mjs': "import { test } from 'node:test'; export const both = (name, f) => { test(name, f); };\n",
    'src/bus.js': "import { EventEmitter } from 'node:events'; export class Bus extends EventEmitter { say(x) { this.emit('said', x); } }\n",
    'test/a.test.mjs': `${HEAD}import { describe, it, before, beforeEach, mock } from 'node:test'; import fs from 'node:fs'; import { Writable } from 'node:stream'; import { pipeline } from 'node:stream/promises'; import { Readable } from 'node:stream';
import { add } from '../src/add.js'; import { Bus } from '../src/bus.js'; import { both } from './fixtures/help.mjs';
let n = 0; before(() => { n = 1; }); beforeEach(() => { n += 1; });
describe('suite', () => { it('reads', () => assert.equal(JSON.parse(fs.readFileSync('data/a.json', 'utf8')).a, add(0, 1))); it('hooks', () => assert.ok(n > 1)); });
both('mocks', (t) => { const f = t.mock.fn(() => 2); const o = { m: () => 1 }; mock.method(o, 'm', f); assert.equal(o.m(), 2); assert.equal(f.mock.callCount(), 1); mock.timers.enable({ apis: ['setTimeout'] }); let hit = false; setTimeout(() => { hit = true; }, 1000); mock.timers.tick(1000); assert.ok(hit); mock.timers.reset(); });
test('events and streams', async () => { const bus = new Bus(); let said; bus.on('said', (x) => { said = x; }); bus.say(3); assert.equal(said, 3); const w = new Writable(); let got = ''; w._write = (c, e, done) => { got += c; done(); }; await pipeline(Readable.from(['a', 'b']), w); assert.equal(got, 'ab'); });
test('subtests', async (t) => { await t.test('one', () => {}); assert.throws(() => { throw new TypeError('x'); }, TypeError); await assert.rejects(Promise.reject(new Error('y')), /y/); });
`,
  });
  const ran = await runTests({ cwd: s.cwd });
  assert.deepEqual([ran.ok, ran.failed], [true, 0], ran.output);
  assert.ok(ran.passed >= 5);
});

test('a folder beside the project that begins with the same name is closed, and so are other spellings of a way out', async (t) => {
  const j = JSON.stringify;
  const s = setup(t, { 'src.txt': 'src', 'test/a.test.mjs': '' });
  const beside = `${s.cwd}0`;
  t.after(() => fs.rmSync(beside, { recursive: true, force: true }));
  fs.mkdirSync(beside, { recursive: true });
  fs.writeFileSync(path.join(beside, 's.txt'), 'BESIDE');
  fs.writeFileSync(path.join(beside, 'm.mjs'), "export default 'BESIDE';");
  const file = path.join(beside, 's.txt');
  const ways = [file, `../${path.basename(beside)}/s.txt`];
  if (process.platform === 'win32') {
    ways.push(`\\\\?\\${file}`, `\\\\.\\${file}`, file.toUpperCase());
    // The computer's own share is not open to every user: only tried where it leads somewhere.
    const share = `\\\\localhost\\${file[0]}$\\${file.slice(3)}`;
    if (fs.existsSync(share)) ways.push(share);
  }
  const code = [
    ...ways.map((way) => `test(${j(`read ${way}`)}, () => assert.throws(() => fs.readFileSync(${j(way)}), { code: 'ERR_ACCESS_DENIED' }));`),
    `test('import', () => assert.rejects(import(${j(pathToFileURL(path.join(beside, 'm.mjs')).href)}), { code: 'ERR_ACCESS_DENIED' }));`,
    ...['writeFileSync("new.txt", "x")', 'renameSync("src.txt", "new.txt")', 'openSync("src.txt", "r+")', 'mkdirSync("new")'].map((act) => `test(${j(act)}, () => assert.throws(() => fs.${act}, { code: 'ERR_ACCESS_DENIED' }));`),
  ];
  for (const way of ways) assert.equal(fs.readFileSync(path.resolve(s.cwd, way), 'utf8'), 'BESIDE', `the way itself does not lead there: ${way}`);
  fs.writeFileSync(path.join(s.cwd, 'test', 'a.test.mjs'), `${HEAD}import fs from 'node:fs';\n${code.join('\n')}\n`);
  const ran = await runTests({ cwd: s.cwd });
  assert.equal(ran.ok, true, ran.output);
  assert.equal(ran.passed, code.length);
});

test('a folder with a link in it is not run at all', async (t) => {
  const s = setup(t, { ...SRC, 'test/a.test.mjs': good });
  fs.mkdirSync(path.join(s.home, 'elsewhere'));
  fs.symlinkSync(path.join(s.home, 'elsewhere'), path.join(s.cwd, 'docs'), 'junction');
  const ran = await runTests({ cwd: s.cwd });
  assert.equal(ran.ok, false);
  assert.match(ran.output, /a link in the project's folder: docs/);
});
