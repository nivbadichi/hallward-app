'use strict';
// The old towns are copied whole, compared, and left exactly as they were; a copy that is not
// whole is never called one, and a copy goes back only into a new folder.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { openDb } = require('../../src/store');
const { backUpOldTowns, restoreCopy } = require('../../src/company/migrate-town');

const SAMPLE = path.join(__dirname, '..', '..', 'sample-town');
const NOW = () => Date.UTC(2026, 11, 27, 9);

// Every file's bytes and time, read without opening anything as a data file. A -shm that is in
// use is changed by its own program, so it is left out while one is at work.
function printOf(dir, { shm = true } = {}) {
  return Object.fromEntries(fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && (shm || !e.name.endsWith('-shm'))).map((e) => {
    const file = path.join(e.parentPath, e.name);
    return [path.relative(dir, file).split(path.sep).join('/'), [crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'), fs.statSync(file).mtimeMs]];
  }).sort());
}
const hashes = (print) => Object.fromEntries(Object.entries(print).map(([k, v]) => [k, v[0]]));

function madeTown(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hw-towns-'));
  const open = [];
  t.after(() => { for (const db of open) db.close(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });
  const townsDir = path.join(root, 'towns');
  fs.cpSync(SAMPLE, path.join(townsDir, 'first', 'town'), { recursive: true });
  fs.mkdirSync(path.join(townsDir, 'first', 'empty'));
  fs.writeFileSync(path.join(townsDir, 'first', 'town', 'manifest.json'), '{"mine":true}');
  const file = path.join(townsDir, 'first', 'data', 'hallward.db');
  const db = openDb(file);
  open.push(db);
  const add = (n) => db.prepare("INSERT INTO timeline (ts, kind, text) VALUES (?, 'x', ?)").run(n, `line ${n}`);
  for (let n = 0; n < 50; n += 1) add(n);
  const close = () => { open.pop().close(); };
  return { root, townsDir, base: path.join(root, 'company'), file, db, add, close };
}
const linesIn = (file) => { const db = new DatabaseSync(file); try { return db.prepare('SELECT COUNT(*) AS n FROM timeline').get().n; } finally { db.close(); } };

test('a closed town is copied whole, the original is untouched, and it comes back in a new folder', (t) => {
  const town = madeTown(t);
  town.close();
  const before = printOf(town.townsDir);
  const made = backUpOldTowns({ townsDir: town.townsDir, base: town.base, now: NOW });
  assert.deepEqual([made.found, made.copied, made.ok, made.at, made.files], [true, true, true, '2026-12-27T09:00:00.000Z', Object.keys(before).length]);
  assert.deepEqual(printOf(town.townsDir), before, 'bytes and times of the original');
  assert.deepEqual(hashes(printOf(path.join(made.backup, 'files'))), hashes(before));
  assert.deepEqual(fs.readdirSync(path.join(town.base, 'backups')), [path.basename(made.backup)], 'no leftovers');

  const to = path.join(town.root, 'restored');
  assert.deepEqual(restoreCopy({ backup: made.backup, to }), { ok: true, files: made.files, why: null });
  assert.deepEqual(hashes(printOf(to)), hashes(before));
  assert.ok(fs.statSync(path.join(to, 'first', 'empty')).isDirectory());
  assert.equal(linesIn(path.join(to, 'first', 'data', 'hallward.db')), 50);
  assert.equal(restoreCopy({ backup: made.backup, to }).ok, false, 'an existing folder is never written into');
  assert.equal(restoreCopy({ backup: made.backup, to: path.join(made.backup, 'x') }).ok, false);
  assert.deepEqual(printOf(town.townsDir), before);
});

test('a town whose data file is in use is copied with what is not yet written into it', (t) => {
  const town = madeTown(t);
  assert.ok(fs.statSync(`${town.file}-wal`).size > 0, 'the rows are still in the -wal');
  town.db.exec('BEGIN IMMEDIATE');
  town.add(999);
  const before = printOf(town.townsDir, { shm: false });
  const made = backUpOldTowns({ townsDir: town.townsDir, base: town.base, now: NOW });
  assert.equal(made.ok, true, made.why);
  assert.deepEqual(printOf(town.townsDir, { shm: false }), before);
  town.db.exec('ROLLBACK');
  const to = path.join(town.root, 'restored');
  assert.equal(restoreCopy({ backup: made.backup, to }).ok, true);
  assert.equal(linesIn(path.join(to, 'first', 'data', 'hallward.db')), 50, 'all that was saved, and nothing half done');
});

test('it is done once; a changed town is kept anew; a damaged backup is not used again', (t) => {
  const town = madeTown(t);
  town.close();
  const keep = (hour) => backUpOldTowns({ townsDir: town.townsDir, base: town.base, now: () => NOW() + hour * 3600000 });
  const first = keep(0);
  const again = keep(1);
  assert.deepEqual([again.copied, again.ok, again.backup, again.at, again.files], [false, true, first.backup, first.at, first.files]);
  fs.writeFileSync(path.join(town.townsDir, 'new.txt'), 'x');
  const second = keep(2);
  assert.deepEqual([second.copied, second.files], [true, first.files + 1]);
  fs.appendFileSync(path.join(second.backup, 'files', 'new.txt'), 'damage');
  assert.equal(restoreCopy({ backup: second.backup, to: path.join(town.root, 'r') }).ok, false);
  assert.ok(!fs.existsSync(path.join(town.root, 'r')));
  const third = keep(3);
  assert.equal(third.copied, true);
  assert.notEqual(third.backup, second.backup);
});

test('a copy that could not be made whole is not ok and leaves no backup behind', (t) => {
  const town = madeTown(t);
  town.close();
  // A data file that is broken: its copy is equal byte for byte and still not a whole data file.
  const bytes = fs.readFileSync(town.file);
  bytes.fill(0xff, 4096, 12288);
  fs.writeFileSync(town.file, bytes);
  const before = printOf(town.townsDir);
  const made = backUpOldTowns({ townsDir: town.townsDir, base: town.base, now: NOW });
  assert.deepEqual([made.found, made.copied, made.ok, made.backup, made.at], [true, false, false, null, null]);
  assert.match(made.why, /hallward\.db/);
  assert.deepEqual(fs.readdirSync(path.join(town.base, 'backups')), []);
  assert.deepEqual(printOf(town.townsDir), before);
});

test('a copy cut off in the middle is not found as a backup', (t) => {
  const town = madeTown(t);
  town.close();
  const made = backUpOldTowns({ townsDir: town.townsDir, base: town.base, now: NOW });
  fs.renameSync(made.backup, `${made.backup}.partial`);
  const next = backUpOldTowns({ townsDir: town.townsDir, base: town.base, now: NOW });
  assert.deepEqual([next.copied, next.ok], [true, true]);
  fs.rmSync(path.join(next.backup, 'manifest.json'));
  assert.equal(restoreCopy({ backup: next.backup, to: path.join(town.root, 'r') }).ok, false);
});

test('a link is not followed: what it leads to is not copied, and the manifest names it', (t) => {
  const town = madeTown(t);
  town.close();
  const other = path.join(town.root, 'private');
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(other, 'secret.txt'), 'secret');
  fs.symlinkSync(other, path.join(town.townsDir, 'first', 'link'), 'junction');
  const made = backUpOldTowns({ townsDir: town.townsDir, base: town.base, now: NOW });
  assert.equal(made.ok, true, made.why);
  assert.ok(!fs.existsSync(path.join(made.backup, 'files', 'first', 'link')));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(made.backup, 'manifest.json'), 'utf8')).skipped, ['first/link']);
  fs.symlinkSync(town.townsDir, path.join(town.root, 'towns-link'), 'junction');
  assert.equal(backUpOldTowns({ townsDir: path.join(town.root, 'towns-link'), base: town.base, now: NOW }).ok, false);
});

test('no towns, an empty folder, and a backup that would land inside the towns', (t) => {
  const town = madeTown(t);
  town.close();
  const missing = backUpOldTowns({ townsDir: path.join(town.root, 'none'), base: town.base, now: NOW });
  assert.deepEqual([missing.found, missing.copied, missing.ok], [false, false, false]);
  fs.mkdirSync(path.join(town.root, 'bare'));
  assert.equal(backUpOldTowns({ townsDir: path.join(town.root, 'bare'), base: town.base, now: NOW }).found, false);
  assert.equal(backUpOldTowns({ townsDir: town.townsDir, base: path.join(town.townsDir, 'company'), now: NOW }).ok, false);
});

test('a manifest that points outside the backup restores nothing', (t) => {
  const town = madeTown(t);
  town.close();
  const made = backUpOldTowns({ townsDir: town.townsDir, base: town.base, now: NOW });
  const file = path.join(made.backup, 'manifest.json');
  const m = JSON.parse(fs.readFileSync(file, 'utf8'));
  m.files[0].path = '../../outside.txt';
  m.fingerprint = crypto.createHash('sha256').update(JSON.stringify([m.files.map((f) => [f.path, f.sha256]), m.folders])).digest('hex');
  fs.writeFileSync(file, JSON.stringify(m));
  assert.equal(restoreCopy({ backup: made.backup, to: path.join(town.root, 'r') }).ok, false);
});
