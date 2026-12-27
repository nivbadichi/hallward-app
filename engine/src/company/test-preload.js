'use strict';
// Loaded by the engine before the tests of a project (docs/adr/0053). A rule and not a wall: the project's
// code runs in the same process. It does two things.
//
// 1. It closes what Node's permission model leaves open. That model holds files, programs, workers, addons,
//    reports and the inspector; it does not hold the network, node:sqlite, V8's own flags, or a signal to another
//    program. So a project may load only the parts of Node named in OPEN, and the rest is closed besides.
// 2. It counts the results itself and signs the count with a secret of this run, which it reads from
//    standard input before any file of the project is loaded. What the project prints is never believed. The
//    parts a project could change to turn a red test green (assert, node:test, the events the count
//    comes from) are locked first.

const fs = require('node:fs');
const Module = require('node:module');

// What is needed later is taken now, before anybody can put something else in its place.
const { defineProperty, getOwnPropertyDescriptor, getOwnPropertyNames, getPrototypeOf, preventExtensions, freeze, prototype: ofAll } = Object;
const { apply, ownKeys } = Reflect;
const { writeSync } = fs;

// ---- The secret: read whole, in a buffer of its own (small ones share memory that anybody may look at), and wiped.
let secret = '';
{
  const bytes = Buffer.alloc(64);
  let had = 0;
  try { while (had < 64) { const n = fs.readSync(0, bytes, had, 64 - had, null); if (n === 0) break; had += n; } } catch { /* no secret: nothing will be signed, and the run is red */ }
  if (had === 64) secret = bytes.toString('latin1');
  bytes.fill(0);
}

// ---- What a project may load. A list of what is open: a new part of Node is closed until somebody looks at it.
// Left out on purpose: async_hooks and diagnostics_channel (they hand out the runner's own objects), vm, v8,
// os (it can slow other programs down), and all that speaks or starts.
const OPEN = { __proto__: null };
const isOpen = (name) => OPEN[name] === true;
for (const name of [
  'assert', 'assert/strict', 'buffer', 'console', 'crypto', 'events', 'fs', 'fs/promises', 'module', 'path', 'path/posix', 'path/win32', 'perf_hooks', 'process',
  'punycode', 'querystring', 'readline', 'readline/promises', 'stream', 'stream/consumers', 'stream/promises', 'stream/web', 'string_decoder', 'test',
  'timers', 'timers/promises', 'url', 'util', 'util/types', 'zlib',
]) OPEN[name] = true;

function closed(name) {
  const error = new Error(`${name} is closed to the tests of a project`);
  error.code = 'ERR_HALLWARD_CLOSED';
  return error;
}
const shut = new WeakSet();
const refuse = (name) => { const refused = function refused() { throw closed(name); }; shut.add(refused); return refused; };
const put = (holder, name, value) => {
  const had = getOwnPropertyDescriptor(holder, name);
  defineProperty(holder, name, { value, writable: false, configurable: false, enumerable: had ? had.enumerable : false });
};
// Two holders may share one prototype: what is closed already stays as it is.
const isShut = (holder, name) => { const had = getOwnPropertyDescriptor(holder, name); return had !== undefined && typeof had.value === 'function' && shut.has(had.value); };
const close = (holder, names, label) => { for (const name of names) if (name in holder && !isShut(holder, name)) put(holder, name, refuse(`${label}.${name}`)); };
const closeAll = (holder, label, but = []) => { for (const name of getOwnPropertyNames(holder)) if (name !== 'constructor' && !but.includes(name) && typeof getOwnPropertyDescriptor(holder, name).value === 'function') put(holder, name, refuse(`${label}.${name}`)); };
// Nobody changes the functions of `holder` itself; an object made from it may still have its own of the same name.
const lock = (holder) => {
  for (const name of ownKeys(holder)) {
    const had = getOwnPropertyDescriptor(holder, name);
    if (name === 'constructor' || !had.configurable) continue;
    if (typeof had.value !== 'function') { if (had.get) defineProperty(holder, name, { configurable: false }); continue; }
    const { value } = had;
    defineProperty(holder, name, {
      configurable: false, enumerable: had.enumerable, get: () => value,
      set(other) { if (this === holder) throw new TypeError(`${String(name)} is locked while tests run`); defineProperty(this, name, { value: other, writable: true, configurable: true, enumerable: true }); },
    });
  }
  preventExtensions(holder);
};

// The runner writes through pipes, which Node makes out of node:net the first time they are used: made now.
const pipes = [process.stdout, process.stderr];
// So are the parts behind these names, which change `process` when they are first used.
for (const name of ['WebSocket', 'EventSource', 'Response']) void globalThis[name];

// ---- Closed by name too, for whoever reaches them by a way that is not a load.
const net = require('node:net');
const tls = require('node:tls');
const dgram = require('node:dgram');
const dns = require('node:dns');
close(net.Socket.prototype, ['connect'], 'net.Socket');
close(net.Server.prototype, ['listen'], 'net.Server');
close(dgram.Socket.prototype, ['bind', 'connect', 'send'], 'dgram.Socket');
close(net, ['connect', 'createConnection', 'createServer'], 'net');
close(tls, ['connect', 'createServer'], 'tls');
close(dgram, ['createSocket'], 'dgram');
for (const own of [dns, dns.promises, dns.Resolver.prototype, dns.promises.Resolver.prototype, getPrototypeOf(dns.Resolver.prototype), getPrototypeOf(dns.promises.Resolver.prototype)]) {
  if (own !== ofAll) close(own, getOwnPropertyNames(own).filter((name) => /^(lookup|resolve|reverse|query)/.test(name)), 'dns');
}
close(require('node:http2'), ['connect', 'createServer', 'createSecureServer', 'performServerHandshake'], 'http2');
for (const label of ['http', 'https']) close(require(`node:${label}`), ['request', 'get', 'createServer'], label);
// The pipe below standard output can open any other pipe of the computer.
for (const pipe of pipes) for (let at = pipe._handle && getPrototypeOf(pipe._handle); at && at !== ofAll; at = getPrototypeOf(at)) close(at, ['connect', 'bind', 'listen', 'open', 'fchmod', 'setPendingInstances'].filter((name) => getOwnPropertyDescriptor(at, name)), 'pipe');
closeAll(require('node:v8'), 'v8', ['serialize', 'deserialize']);
close(require('node:crypto'), ['setEngine', 'setFips'], 'crypto');
close(process, [
  'binding', '_linkedBinding', 'dlopen', 'execve', 'kill', '_kill', '_debugProcess', '_debugEnd', '_startProfilerIdleNotifier', '_stopProfilerIdleNotifier', 'abort', 'chdir', 'loadEnvFile',
  '_getActiveHandles', '_getActiveRequests', 'setUncaughtExceptionCaptureCallback', 'setuid', 'setgid', 'seteuid', 'setegid', 'setgroups', 'initgroups',
], 'process');
// Node refuses to write a report here by itself. Closed too, since it also tells what is in this process.
defineProperty(process, 'report', { value: undefined, writable: false, configurable: false, enumerable: false });
for (const name of ['fetch', 'WebSocket', 'EventSource', 'localStorage', 'sessionStorage', 'Storage']) if (name in globalThis) put(globalThis, name, refuse(name));

// ---- What judges the project is not the project's to change.
const assert = require('node:assert');
const nodeTest = require('node:test');
close(nodeTest, ['run'], 'test');
if (assert.Assert) freeze(assert.Assert.prototype);
freeze(assert.AssertionError);
freeze(assert.AssertionError.prototype);
freeze(assert.strict);
freeze(assert);
if (nodeTest.assert) close(nodeTest.assert, ['register'], 'test.assert');
const stream = require('node:stream');
for (const holder of [require('node:events').prototype, stream.prototype, stream.Readable.prototype, stream.Writable.prototype, stream.Duplex.prototype, stream.Transform.prototype, stream.PassThrough.prototype]) lock(holder);

// ---- The loads themselves.
const { slice, startsWith } = String.prototype;
const nameOf = (id) => (typeof id !== 'string' ? '' : apply(startsWith, id, ['node:']) ? apply(slice, id, [5]) : id);
const { getBuiltinModule } = process;
put(process, 'getBuiltinModule', function getBuiltin(id) {
  if (!isOpen(nameOf(id)) || nameOf(id) === 'test') throw closed(`node:${nameOf(id)}`);
  return getBuiltinModule(id);
});
const { isBuiltin } = Module;
// node:test is for the .mjs files under test/ alone, by import: the code they judge could otherwise skip, narrow
// or replace them. Those files are read here, before any code of the project runs, and only what was read is ever
// run under their addresses: a project can change the functions that read files, and could name its own text a test.
const path = require('node:path');
const { pathToFileURL } = require('node:url');
// An address is made of a file name with these, so they are not the project's to change.
lock(path.win32);
lock(path.posix);
const { indexOf } = String.prototype;
const bare = (url) => {
  for (const sign of ['#', '?']) { const at = apply(indexOf, url, [sign]); if (at !== -1) url = apply(slice, url, [0, at]); }
  return url;
};
const addressOf = (file) => { const { href } = pathToFileURL(file); return href; };
const texts = { __proto__: null };
const waiting = { __proto__: null };
(function read(folder) {
  let entries = [];
  try { entries = fs.readdirSync(folder, { withFileTypes: true }); } catch { /* no tests here: nothing is signed as passed */ }
  for (const entry of entries) {
    const at = path.join(folder, entry.name);
    if (entry.isDirectory()) read(at);
    else if (entry.name.endsWith('.mjs')) {
      texts[addressOf(at)] = fs.readFileSync(at, 'utf8');
      if (entry.name.endsWith('.test.mjs')) waiting[addressOf(at)] = true;
    }
  }
}(path.join(process.cwd(), 'test')));
const isTest = (url) => typeof url === 'string' && texts[bare(url)] !== undefined;
const { _compile } = Module.prototype;
put(Module.prototype, '_compile', function compile(content, file, ...more) {
  const name = `${file}`;
  if (isTest(addressOf(name))) throw closed('the name of a test');
  return apply(_compile, this, [content, name, ...more]);
});
Module.registerHooks({
  resolve(specifier, context, next) {
    if (isBuiltin(specifier) && !isOpen(nameOf(specifier))) throw closed(specifier);
    if (isBuiltin(specifier) && nameOf(specifier) === 'test') {
      const { parentURL, conditions } = context;
      let byImport = false;
      for (let i = 0; i < conditions.length; i += 1) if (conditions[i] === 'import') byImport = true;
      if (!byImport || !isTest(parentURL)) throw closed('node:test, outside an .mjs file of test/ that imports it,');
    }
    const found = next(specifier, context);
    if (apply(startsWith, found.url, ['node:']) && !isOpen(nameOf(found.url))) throw closed(found.url);
    return found;
  },
  load(url, context, next) {
    if (!isTest(url)) return next(url, context);
    const address = bare(url);
    delete waiting[address];
    return { format: 'module', source: texts[address], shortCircuit: true };
  },
});
// A CommonJS file reaches Module by module.constructor: it may load with it, and change nothing in how files load.
close(Module, ['register', 'registerHooks', 'enableCompileCache', 'runMain', '_initPaths', 'setSourceMapsSupport'], 'module');

// ---- The count. Node makes the reporter once, before it loads any file of the project. The project can load this
// file too, so whoever asks a second time gets a stream that counts nothing. The count is written straight to a
// pipe of its own, with nothing on the way that a project can put itself into.
let red = false;
function countOf(event) {
  if (event.type === 'test:fail') red = true;
  if (event.type !== 'test:summary' || event.data.file !== undefined || secret === '') return;
  const { counts, success } = event.data;
  // A test marked "todo" that fails is no failure in Node's own count. Here it is.
  // A test file that was never loaded is one too.
  for (const file in waiting) if (waiting[file]) red = true;
  const failed = counts.failed || (red || success !== true ? 1 : 0);
  const line = `\n${secret} ${counts.tests} ${counts.passed} ${failed} ${counts.cancelled}\n`;
  secret = '';
  writeSync(3, line);
}
const make = (hear) => new stream.Transform({ writableObjectMode: true, transform(event, encoding, done) { hear(event); done(); } });
const counting = make(countOf);
let taken = false;
module.exports = function Count() {
  if (taken) return make(() => {});
  taken = true;
  return counting;
};

// No new name on what every object inherits: Node's own runner would read it as one of its own.
for (const base of [ofAll, Array.prototype, Function.prototype, Error.prototype, Promise.prototype]) preventExtensions(base);

// The same doors for "import { connect } from 'node:net'". Last, and then closed itself.
Module.syncBuiltinESMExports();
freeze(nodeTest);
put(Module, 'syncBuiltinESMExports', refuse('module.syncBuiltinESMExports'));
for (const name of ownKeys(Module)) { const had = getOwnPropertyDescriptor(Module, name); if (had.configurable && typeof had.value === 'function') defineProperty(Module, name, { writable: false, configurable: false }); }
freeze(Module._extensions);
