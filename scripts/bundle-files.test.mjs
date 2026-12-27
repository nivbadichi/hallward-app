// What the install file carries (app/shell/installer.conf.json) against what the app needs when it runs
// (docs/adr/0048, 0054). The needed files are found by following the programs the app starts, not by a list
// kept by hand. Then the carried files alone are laid out as an installed copy, in a folder whose name has
// a space and Hebrew letters in it, and started there.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { builtinModules } from 'node:module';
import { spawn, spawnSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const shell = path.join(root, 'app', 'shell');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const { resources } = JSON.parse(read('app/shell/installer.conf.json')).bundle;
const slashes = (p) => p.split(path.sep).join('/');
const withoutNotes = (text) => text.replace(/^\s*\/\/.*$/gm, '');

// The files a list of resources puts beside the program: { 'engine/src/x.js': '<file on disk>' }. As the packager
// reads it: a folder goes whole, a file as it is. What is fetched only for a packing (target/) is named and not read.
function carried(list) {
  const out = {};
  for (const [from, to] of Object.entries(list)) {
    const source = path.join(shell, from);
    if (from.startsWith('target/')) { out[to] = null; continue; }
    if (!fs.statSync(source).isDirectory()) { out[to] = source; continue; }
    for (const e of fs.readdirSync(source, { recursive: true, withFileTypes: true })) {
      const file = path.join(e.parentPath, e.name);
      if (e.isFile()) out[path.posix.join(to, slashes(path.relative(source, file)))] = file;
    }
  }
  return out;
}

// The programs that are started by their file, and the files the core looks for beside itself (src/place.rs, src/team.rs).
const STARTED = ['door/bin/door.js', 'engine/bin/hallward.js', 'engine/gatekeeper/gatekeeper.js', 'engine/src/act-hook.js', 'engine/src/company/build-hook.js', 'engine/src/company/test-preload.js'];
const LOOKED_FOR = ['engine/sample-town/town.json', 'node/node.exe', 'node/LICENSE'];

// Every file reached from those programs: what they require, and what they name beside themselves.
function needed() {
  const found = new Set(LOOKED_FOR);
  const follow = (file) => {
    if (found.has(file)) return;
    found.add(file);
    if (!file.endsWith('.js')) return;
    const text = withoutNotes(read(file));
    const dir = path.posix.dirname(file);
    for (const [, name] of text.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      if (!name.startsWith('.')) { assert.ok(name.startsWith('node:') || builtinModules.includes(name), `${file} requires ${name}, which nothing carries`); continue; }
      const at = path.posix.join(dir, name);
      const full = ['', '.js', '.json', '/index.js'].map((end) => at + end).find((p) => fs.existsSync(path.join(root, p)) && fs.statSync(path.join(root, p)).isFile());
      assert.ok(full, `${file} requires ${name}, which is not there`);
      follow(full);
    }
    // path.join(__dirname, 'a', 'b'), and path.join(NAME, 'c') where NAME was made that way.
    const places = { __dirname: dir };
    for (const [, name, of, words] of text.matchAll(/(?:const (\w+) = )?path\.join\((\w+)((?:, '[^']+')+)\)/g)) {
      if (!Object.hasOwn(places, of)) continue;
      const at = path.posix.join(places[of], ...[...words.matchAll(/'([^']+)'/g)].map((m) => m[1]));
      if (name) places[name] = at;
      assert.ok(fs.existsSync(path.join(root, at)), `${file} names ${at}, which is not there`);
      if (fs.statSync(path.join(root, at)).isFile()) follow(at);
    }
  };
  STARTED.forEach(follow);
  return found;
}
const missingFrom = (list) => { const there = carried(list); return [...needed()].filter((f) => !Object.hasOwn(there, f)).sort(); };

test('every file the app needs when it runs is carried, at the place it is looked for', () => {
  const all = needed();
  // The ones that are easy to lose are really found by following, so that this test cannot pass by finding little.
  for (const file of ['engine/company/company.json', 'engine/package.json', 'engine/src/company/git-off/empty.gitconfig', 'engine/src/company/test-preload.js', 'engine/src/company/build-hook.js', 'engine/src/company/store-backup.js', 'engine/src/company/migrate-town.js', 'engine/src/company/project-tests.js', 'engine/src/company/web-read.js', 'door/src/company.js', 'door/src/preview.js']) assert.ok(all.has(file), `not followed to ${file}`);
  assert.deepEqual(missingFrom(resources), []);
});

test('a list with one of its lines taken away, or without a folder inside another, is caught', () => {
  for (const line of Object.keys(resources)) {
    if (line === '../../door/package.json') continue; // carried for its version; nothing reads it
    const { [line]: gone, ...less } = resources;
    assert.ok(missingFrom(less).length > 0, `nothing misses ${line}`);
  }
  const { '../../engine/src/': gone, ...less } = resources;
  const flat = Object.fromEntries(fs.readdirSync(path.join(root, 'engine', 'src'), { withFileTypes: true }).filter((e) => e.isFile()).map((e) => [`../../engine/src/${e.name}`, `engine/src/${e.name}`]));
  assert.ok(missingFrom({ ...less, ...flat }).includes('engine/src/company/git-off/empty.gitconfig'));
});

test('no carried file is empty, since a packer may drop one; no tests are carried', () => {
  for (const [to, file] of Object.entries(carried(resources))) {
    if (file) assert.ok(fs.statSync(file).size > 0, `${to} is empty`);
    assert.doesNotMatch(to, /(^|\/)(test|node_modules)\//);
  }
});

// Which carried files come from engine/not-shipped, or bear the name of a file there (docs/adr/0055).
const HELD_BACK = path.join(root, 'engine', 'not-shipped');
function heldBackIn(list) {
  const names = new Set(fs.existsSync(HELD_BACK) ? fs.readdirSync(HELD_BACK, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name) : []);
  return Object.entries(carried(list)).filter(([to, file]) => file && (/(^|\/)not-shipped\//.test(to) || !path.relative(HELD_BACK, file).startsWith('..') || names.has(path.posix.basename(to)))).map(([to]) => to);
}

test('nothing from engine/not-shipped is carried, and nothing that is carried reaches for it', () => {
  assert.deepEqual(heldBackIn(resources), []);
  for (const [to, file] of Object.entries(carried(resources))) {
    if (file && /\.[cm]?js$/.test(to)) assert.doesNotMatch(withoutNotes(fs.readFileSync(file, 'utf8')), /not-shipped|web-look|allowLook\s*:/, to);
  }
  if (fs.existsSync(HELD_BACK)) {
    assert.ok(heldBackIn({ ...resources, '../../engine/not-shipped/': 'engine/extra/' }).length > 0, 'the check itself catches the folder under another name');
    assert.ok(heldBackIn({ '../../engine/': 'engine/' }).length > 0, 'and the whole engine folder');
  }
});

test('the built page is what goes into the program', () => {
  const build = read('app/shell/build.rs');
  assert.match(build, /Path::new\("\.\.\/company\/company\.html"\)/);
  assert.match(build, /fs::copy\(page, "dist\/index\.html"\)\.expect\(/, 'a build without the page stops');
  assert.equal(JSON.parse(read('app/shell/tauri.conf.json')).build.frontendDist, './dist');
});

// ---- An installed copy: the carried files and nothing else.
const ends = []; // what is ended before the folder of a test is taken away
function installed(t) {
  const home = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hw bundle ')));
  t.after(async () => { for (const end of ends.splice(0)) await end(); fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const app = path.join(home, 'התוכנה שלי', 'HallWard');
  for (const [to, file] of Object.entries(carried(resources))) {
    if (!file) continue;
    fs.mkdirSync(path.dirname(path.join(app, to)), { recursive: true });
    fs.copyFileSync(file, path.join(app, to));
  }
  return { home, app };
}

test('from the carried files alone, the door says its port and answers while thousands of old files wait to be copied', { timeout: 180000 }, async (t) => {
  const { home, app } = installed(t);
  const base = path.join(home, 'הנתונים שלי', 'company');
  const towns = path.join(home, 'הנתונים שלי', 'towns');
  for (let n = 0; n < 3000; n += 1) {
    if (n % 100 === 0) fs.mkdirSync(path.join(towns, `sample-${n / 100}`), { recursive: true });
    fs.writeFileSync(path.join(towns, `sample-${Math.floor(n / 100)}`, `${n}.json`), `{"n":${n}}`);
  }
  const started = Date.now();
  const door = spawn(process.execPath, [path.join(app, 'door', 'bin', 'door.js'), '--company', base, '--towns', towns, '--claude', path.join(home, 'no-claude-here'), '--plan', '--token-from-stdin'], { cwd: app, stdio: ['pipe', 'pipe', 'pipe'] });
  const over = new Promise((resolve) => { door.on('close', resolve); });
  ends.push(async () => { door.stdin.end(); const late = setTimeout(() => door.kill(), 10000); await over; clearTimeout(late); });
  let said = '';
  door.stderr.setEncoding('utf8').on('data', (d) => { said += d; });
  const token = 'k'.repeat(64);
  door.stdin.write(`${token}\n`);
  const first = await new Promise((resolve) => {
    let out = '';
    door.stdout.setEncoding('utf8').on('data', (d) => { out += d; if (out.includes('\n')) resolve(out.split('\n')[0].trim()); });
    over.then(() => resolve(`ended: ${out}${said}`));
  });
  assert.match(first, /^HALLWARD_DOOR_PORT=\d+$/, said);
  const took = Date.now() - started;
  assert.ok(took < 20000, `the port came after ${took} ms; the core waits 30 seconds`);
  const answer = await fetch(`http://127.0.0.1:${first.split('=')[1]}/company`, { headers: { authorization: `Bearer ${token}` } });
  assert.equal(answer.status, 200);
  const { engine, roles } = await answer.json();
  assert.deepEqual(engine.old_town, { found: true, backup: null }, 'answered before the copy was whole');
  assert.ok(roles.length > 10);
  t.diagnostic(`port after ${took} ms, first answer after ${Date.now() - started} ms`);
});

test('git, the tests of a project and the look before an act work from an installed copy with a space and Hebrew letters in its path', { timeout: 300000 }, (t) => {
  const { app } = installed(t);
  // The engine's own tests of the three, put beside the carried files: they then use those and no others.
  fs.cpSync(path.join(root, 'engine', 'test'), path.join(app, 'engine', 'test'), { recursive: true });
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT; // set by the runner of this file; with it the inner one reports to nobody
  const ran = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...['project-git', 'project-tests', 'run-role'].map((n) => `engine/test/company/${n}.test.js`)], { cwd: app, env, encoding: 'utf8', windowsHide: true });
  assert.equal(ran.status, 0, ran.stdout.split('\n').filter((l) => /not ok|error:|ENOENT/.test(l)).join('\n') + ran.stderr);
  assert.ok(Number(/^# pass (\d+)/m.exec(ran.stdout)?.[1]) > 10, ran.stdout.slice(-400));
});
