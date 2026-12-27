'use strict';
// The company's records are copied when the app opens, before their tables are changed; a copy goes
// back only where no records are. And the old towns are copied while the company is already open.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { openStore, SCHEMA_VERSION } = require('../../src/company/store');
const { keepStoreCopy, restoreStoreCopy } = require('../../src/company/store-backup');
const { restoreCopy } = require('../../src/company/migrate-town');
const { openCompanyDoor } = require('../../src/company');

const START = Date.UTC(2026, 11, 27, 9);
// A name with a space, Hebrew letters and a quote mark: the company lies under the person's own folder.
const ends = []; // what is closed before the folder of a test is taken away
function folder(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hw-copy-'));
  t.after(async () => { for (const end of ends.splice(0)) await end(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });
  return path.join(root, "החברה של ש'");
}
const put = (db, key) => db.prepare('INSERT INTO settings (key, value_json) VALUES (?, ?)').run(key, '1');
const keysIn = (file) => { const db = new DatabaseSync(file, { readOnly: true }); try { return db.prepare('SELECT key FROM settings ORDER BY key').all().map((r) => r.key); } finally { db.close(); } };
const copiesIn = (base) => fs.readdirSync(path.join(base, 'backups')).filter((n) => n.startsWith('company-')).sort();
const seams = { runRole: async () => ({ ok: false, why: 'nothing runs in this test' }), readUsage: async () => null };

test('a copy holds what still stood in the -wal, and goes back only where no records are', (t) => {
  const base = folder(t);
  assert.deepEqual(keepStoreCopy({ base }), { made: false, file: null, why: null }, 'nothing to copy yet');
  const db = openStore(base);
  put(db, 'one');
  assert.ok(fs.statSync(path.join(base, 'company.db-wal')).size > 0);
  const made = keepStoreCopy({ base, now: () => START });
  assert.deepEqual([made.made, made.why, path.basename(made.file)], [true, null, 'company-20261227T090000000Z.db']);
  put(db, 'two');
  assert.match(restoreStoreCopy({ copy: made.file, base }).why, /company\.db is still in/);
  db.close();

  for (const side of ['-wal', '-shm']) {
    const other = path.join(base, `beside${side}`);
    fs.mkdirSync(other);
    fs.writeFileSync(path.join(other, `company.db${side}`), 'x');
    assert.equal(restoreStoreCopy({ copy: made.file, base: other }).ok, false, `a ${side} of other records`);
  }
  fs.renameSync(path.join(base, 'company.db'), path.join(base, 'moved.db'));
  assert.deepEqual(restoreStoreCopy({ copy: made.file, base }), { ok: true, step: SCHEMA_VERSION, why: null });
  const again = openStore(base);
  assert.deepEqual(again.prepare('SELECT key FROM settings').all().map((r) => r.key), ['one']);
  put(again, 'three');
  again.close();
  assert.deepEqual(keysIn(path.join(base, 'moved.db')), ['one', 'two'], 'what was moved away is as it was');
  assert.deepEqual(keysIn(made.file), ['one'], 'and so is the copy');
});

test('the last five are kept, the same content is not copied twice, and a damaged file pushes none out', (t) => {
  const base = folder(t);
  const db = openStore(base);
  for (let n = 0; n < 7; n += 1) {
    put(db, `k${n}`);
    assert.equal(keepStoreCopy({ base, now: () => START + n * 1000 }).made, true);
    assert.equal(keepStoreCopy({ base, now: () => START + n * 1000 + 1 }).made, false, 'nothing new');
  }
  const kept = copiesIn(base);
  assert.equal(kept.length, 5);
  assert.equal(keysIn(path.join(base, 'backups', kept.at(-1))).length, 7);
  put(db, 'late');
  const early = keepStoreCopy({ base, now: () => START - 1000 });
  assert.ok(early.made && fs.existsSync(early.file), 'a clock that went back does not lose the new copy');
  db.close();

  fs.writeFileSync(path.join(base, 'backups', 'company-20261227T090000000Z.db.partial'), 'cut off');
  const before = copiesIn(base).filter((n) => !n.endsWith('.partial'));
  const bytes = fs.readFileSync(path.join(base, 'company.db'));
  bytes.fill(0xff, 4096);
  fs.writeFileSync(path.join(base, 'company.db'), bytes);
  const bad = keepStoreCopy({ base, now: () => START + 99000 });
  assert.equal(bad.made, false);
  assert.ok(bad.why);
  assert.deepEqual(copiesIn(base), before, 'the good copies stay and nothing half made is left');
  assert.equal(restoreStoreCopy({ copy: path.join(base, 'company.db'), base: path.join(base, 'new') }).ok, false, 'a damaged file is not put back');
});

test('opening the company copies its records before their tables are changed', async (t) => {
  const base = folder(t);
  fs.mkdirSync(base);
  openStore(base).close();
  const old = new DatabaseSync(path.join(base, 'company.db'));
  old.exec('DROP TABLE refs; PRAGMA user_version = 1;');
  put(old, 'from-before');
  old.close();
  const opened = openCompanyDoor({ base, seams, now: () => START });
  await opened.close();
  const [name] = copiesIn(base);
  const look = new DatabaseSync(path.join(base, 'backups', name), { readOnly: true });
  assert.equal(look.prepare('PRAGMA user_version').get().user_version, 1);
  look.close();
  assert.deepEqual(keysIn(path.join(base, 'backups', name)), ['from-before']);
  const target = path.join(base, 'put back');
  assert.deepEqual(restoreStoreCopy({ copy: path.join(base, 'backups', name), base: target }), { ok: true, step: 1, why: null });
  const again = openStore(target);
  assert.equal(again.prepare('PRAGMA user_version').get().user_version, SCHEMA_VERSION);
  again.close();
});

function townsWith(base, files) {
  const townsDir = path.join(path.dirname(base), 'towns');
  for (let n = 0; n < files; n += 1) {
    fs.mkdirSync(path.join(townsDir, `sample-${n % 5}`), { recursive: true });
    fs.writeFileSync(path.join(townsDir, `sample-${n % 5}`, `${n}.json`), `{"n":${n}}`);
  }
  return townsDir;
}

test('the old towns are copied after the company is open, the page is told, and the copy can be put back', async (t) => {
  const base = folder(t);
  const townsDir = townsWith(base, 20);
  const told = [];
  const opened = openCompanyDoor({ base, townsDir, seams, onChange: (project) => told.push(project) });
  ends.push(() => opened.close());
  assert.deepEqual(opened.company.home().engine.old_town, { found: true, backup: null });
  opened.wake();
  opened.wake();
  await opened.settled();
  const { backup } = opened.company.home().engine.old_town;
  assert.equal(backup.files, 20);
  assert.deepEqual(told.filter((p) => p === null), [null], 'told once');
  const [name, ...more] = fs.readdirSync(path.join(base, 'backups'));
  assert.deepEqual(more, []);
  const to = path.join(path.dirname(base), 'put back');
  assert.deepEqual(restoreCopy({ backup: path.join(base, 'backups', name), to }), { ok: true, files: 20, why: null });
  assert.equal(fs.readFileSync(path.join(to, 'sample-2', '17.json'), 'utf8'), '{"n":17}');
});

test('with many files everything else keeps its turn; closing in the middle leaves no backup, and the next start clears what was cut off', async (t) => {
  const base = folder(t);
  const townsDir = townsWith(base, 1200);
  const said = [];
  const first = openCompanyDoor({ base, townsDir, seams, say: (line) => said.push(line) });
  first.wake();
  const backups = path.join(base, 'backups');
  // Turns of the event loop go on while files are copied: that is what lets the door answer.
  let turns = 0;
  while (!fs.readdirSync(backups).some((n) => n.endsWith('.partial') && fs.existsSync(path.join(backups, n, 'files', 'sample-0', '0.json')))) {
    turns += 1;
    await new Promise((resolve) => { setImmediate(resolve); });
  }
  assert.ok(turns > 100, `only ${turns} turns`);
  assert.equal(first.company.home().engine.old_town.backup, null);
  await first.close();
  assert.deepEqual(fs.readdirSync(backups).map((n) => n.endsWith('.partial')), [true], 'never called a backup');
  assert.deepEqual(said, []);

  // The next start, with little left to copy.
  for (const name of fs.readdirSync(townsDir)) if (name !== 'sample-0') fs.rmSync(path.join(townsDir, name), { recursive: true });
  for (const name of fs.readdirSync(path.join(townsDir, 'sample-0')).slice(5)) fs.rmSync(path.join(townsDir, 'sample-0', name));
  const second = openCompanyDoor({ base, townsDir, seams });
  second.wake();
  await second.settled();
  assert.equal(second.company.home().engine.old_town.backup.files, 5);
  await second.close();
  assert.deepEqual(fs.readdirSync(backups).filter((n) => n.endsWith('.partial')), []);
});
