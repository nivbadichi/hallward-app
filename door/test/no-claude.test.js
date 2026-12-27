'use strict';
// Nothing in the door can start Claude, or any other program. The door requires only Node's own
// modules and the engine's src/ files, never the file that starts Claude (engine/src/body-claude.js)
// nor the command that can (engine/bin/hallward.js); it starts no program; it takes no body from
// anybody: the stand-in is the only body it hands a waking. And it looks at nothing by the clock.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { placeFor, openWithMoney, doorFor, ask, fromData } = require('./helpers');
const { openDoor } = require('../src/door');
const { createRuns } = require('../../engine/src/runs');

const DOOR = path.join(__dirname, '..');
const sources = () => ['src', 'bin'].flatMap((folder) => fs.readdirSync(path.join(DOOR, folder)).filter((name) => name.endsWith('.js')).map((name) => path.join(folder, name)));

// Every use of the word require in a source, and how many of them are require('<a plain name>').
// The one other use allowed is the starting command asking whether it was started itself.
function requiresIn(source) {
  const every = [...source.matchAll(/\brequire\b/g)].length - [...source.matchAll(/\brequire\.main === module\b/g)].length;
  const plain = [...source.matchAll(/\brequire\('[^'"`\\$]+'\)/g)].length;
  return [every, plain];
}

// What the door may require, and nothing else.
const NODE_MODULES = ['node:crypto', 'node:fs', 'node:http', 'node:path'];
// `company` is loaded only by a door opened for the company (docs/adr/0054), never by a town's door.
const ENGINE_FILES = ['awake', 'checker', 'company', 'data-folder', 'events', 'guard', 'jobs', 'limits', 'operations', 'questions', 'real-run', 'record', 'runs', 'stand-in', 'starter-pack', 'town', 'transaction', 'usage', 'usage-log', 'worker'];
// real-run.js is the one engine file the door reaches for to make a real run, and only in the
// setting of the person's own computer (docs/adr/0040). It names the program that starts Claude
// in a require made at the moment a real run is first needed, so the door's own files never name
// it, and a door that is not asked for a real run never loads it (the test below proves it).

test('the door requires only Node\'s own modules, its own files and the listed engine src/ files, none of which names the program that starts Claude', () => {
  for (const file of sources()) {
    const source = fs.readFileSync(path.join(DOOR, file), 'utf8');
    // Every require is a plain single-quoted name: one in double quotes, in backquotes or computed
    // from a value could load anything, so it is refused outright. So is any other way to load code.
    const [every, plain] = requiresIn(source);
    assert.equal(plain, every, `${file}: every require must be require('<a plain name>')`);
    assert.doesNotMatch(source, /createRequire|module\.require|\bimport\s*\(|process\.dlopen|mainModule/, file);
    for (const [, name] of source.matchAll(/require\('([^']+)'\)/g)) {
      const allowed = NODE_MODULES.includes(name)
        || /^\.\.?\/(src\/)?[a-z-]+$/.test(name)
        || ENGINE_FILES.some((engine) => name === `../../engine/src/${engine}`);
      assert.ok(allowed, `${file} requires "${name}"`);
    }
    assert.doesNotMatch(source, /child_process|worker_threads|body-claude|createClaudeBody|bin\/hallward/, file);
    assert.doesNotMatch(source, /\b(spawn|spawnSync|execFile|execSync|fork)\s*\(|process\.binding|\beval\s*\(|new Function/, file);
    // No look by the clock: the door has no timer of its own.
    assert.doesNotMatch(source, /\bset(Interval|Timeout|Immediate)\s*\(/, file);
  }
  // The seam the tests use to hold a waking is never set by the starting command.
  assert.doesNotMatch(fs.readFileSync(path.join(DOOR, 'bin', 'door.js'), 'utf8'), /wakeWith/);
});

test('the check of requires itself catches a require in double quotes, in backquotes, or computed', () => {
  const count = requiresIn;
  for (const sneaky of ['require("node:child_process")', 'require(`node:child_process`)', "require('node:' + 'child_process')", 'const r = require; r(x)', "require(['a'][0])"]) {
    const [every, plain] = count(sneaky);
    assert.notEqual(plain, every, sneaky);
  }
  const [every, plain] = count("const fs = require('node:fs');");
  assert.equal(plain, every);
});

test('no file the door loads, even through the engine, is the one that starts Claude', async (t) => {
  const place = placeFor(t);
  openWithMoney(place);
  const { door, token } = await doorFor(t, place);
  require('../bin/door');
  await ask(door, { method: 'POST', path: '/sentence', token, body: { key: 'k', text: 'Hello.' } });
  await door.settled();
  for (const where of ['/town', '/agents', '/jobs', '/runs', '/questions', '/change-log', '/money', '/starter']) await ask(door, { path: where, token });
  const loaded = Object.keys(require.cache);
  assert.ok(loaded.some((file) => file.endsWith(path.join('engine', 'src', 'awake.js'))), 'the waking was loaded');
  assert.deepEqual(loaded.filter((file) => /body-claude\.js$|[\\/]bin[\\/]hallward\.js$|gatekeeper\.js$/.test(file)), []);
  // The job was done, and by the stand-in.
  const [run] = fromData(place, (db) => createRuns(db).list());
  assert.deepEqual(run.checked, ['the stand-in agent looked and found nothing to do']);
});

test('the door takes no body from anybody: one handed in is refused and nothing opens', async (t) => {
  const place = placeFor(t);
  const opened = await openDoor({ townDir: place.dir, dataDir: place.data, port: 0, body: async () => ({ outcome: 'result' }) });
  assert.equal(opened.ok, false);
  assert.equal(opened.refused[0].rule, 'no-body');
  assert.equal(fs.existsSync(place.data), false);
});
