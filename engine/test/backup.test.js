'use strict';
// A sealed copy of the town's data, and bringing one back (docs/adr/0033). The costly faults
// first: a copy that does not come back whole, a copy that can be read without its key,
// something written over.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { makeKey, readKey, backUp, lookAtCopy, bringBack, MAGIC } = require('../src/backup');
const { openData, DATA_FILE } = require('../src/data-folder');
const { NOW, tempFolder, townWithFiles, run } = require('./helpers');

const SECRET_WORDS = 'the fair moves to the old station hall';

// A town with something in its data, a key, and a second place for copies.
async function setup(t) {
  const place = townWithFiles(t);
  const key = path.join(tempFolder(t, 'hallward-key-'), 'copies.key');
  const copies = tempFolder(t, 'hallward-copies-');
  makeKey(key);
  const say = async (...words) => { const done = await run([...words, '--data', place.data]); assert.equal(done.code, 0, done.out + done.err); return done.out; };
  await say('note', place.dir, 'town', '--text', SECRET_WORDS);
  await say('note', place.dir, 'owner', '--text', 'a second note');
  await say('standing', place.dir, 'town', '--text', 'the short standing note');
  return { place, key, copies, say };
}

// Every row of every table of a data file, as text.
function everything(dataDir) {
  const db = new DatabaseSync(path.join(dataDir, DATA_FILE), { readOnly: true });
  try {
    const out = {};
    for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()) {
      out[name] = db.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all();
    }
    out.step = db.prepare('PRAGMA user_version').get().user_version;
    return JSON.stringify(out);
  } finally { db.close(); }
}

// ---------- it comes back whole ----------

test('a copy brought back is the town\'s data as it was: every row of every table', async (t) => {
  const s = await setup(t);
  const made = backUp({ dataDir: s.place.data, toDir: s.copies, keyFile: s.key, now: new Date(NOW) });
  assert.ok(made.tables.notes >= 3 && made.bytes > 0);
  const elsewhere = path.join(tempFolder(t, 'hallward-back-'), 'data');
  const back = bringBack({ file: made.file, keyFile: s.key, dataDir: elsewhere });
  assert.deepEqual(back.tables, made.tables);
  assert.equal(everything(elsewhere), everything(s.place.data));
});

test('the town goes on working on what was brought back', async (t) => {
  const s = await setup(t);
  const made = backUp({ dataDir: s.place.data, toDir: s.copies, keyFile: s.key, now: new Date(NOW) });
  const elsewhere = path.join(tempFolder(t, 'hallward-back-'), 'data');
  bringBack({ file: made.file, keyFile: s.key, dataDir: elsewhere });
  const found = await run(['notes', s.place.dir, '--search', 'station hall', '--data', elsewhere]);
  assert.equal(found.code, 0);
  assert.match(found.out, /old station hall/);
  assert.equal((await run(['note', s.place.dir, 'town', '--text', 'written after coming back', '--data', elsewhere])).code, 0);
});

test('a copy made while the town is in the middle of a change holds the last whole state, and is sound', async (t) => {
  const s = await setup(t);
  const busy = openData(s.place.data);
  busy.exec('BEGIN IMMEDIATE');
  busy.prepare("INSERT INTO timeline (ts, kind, text) VALUES (1, 'half', 'a change that is not finished')").run();
  const made = backUp({ dataDir: s.place.data, toDir: s.copies, keyFile: s.key, now: new Date(NOW) });
  busy.exec('ROLLBACK');
  busy.close();
  const seen = lookAtCopy({ file: made.file, keyFile: s.key });
  assert.equal(seen.sound, true);
  const elsewhere = path.join(tempFolder(t, 'hallward-back-'), 'data');
  bringBack({ file: made.file, keyFile: s.key, dataDir: elsewhere });
  assert.ok(!everything(elsewhere).includes('a change that is not finished'));
});

// ---------- it says nothing without its key ----------

test('the sealed copy does not show what is in it', async (t) => {
  const s = await setup(t);
  const made = backUp({ dataDir: s.place.data, toDir: s.copies, keyFile: s.key, now: new Date(NOW) });
  const sealed = fs.readFileSync(made.file);
  assert.ok(!sealed.includes(SECRET_WORDS) && !sealed.includes('SQLite format 3'), 'neither a note nor the mark of a data file can be read in it');
  assert.ok(sealed.subarray(0, MAGIC.length).equals(MAGIC));
});

test('another key, one changed byte, a cut-off file or another kind of file: none of them opens', async (t) => {
  const s = await setup(t);
  const made = backUp({ dataDir: s.place.data, toDir: s.copies, keyFile: s.key, now: new Date(NOW) });
  const other = path.join(tempFolder(t, 'hallward-key-'), 'other.key');
  makeKey(other);
  assert.throws(() => lookAtCopy({ file: made.file, keyFile: other }), /did not open/);
  const sealed = fs.readFileSync(made.file);
  const scratch = tempFolder(t, 'hallward-bad-');
  const write = (name, bytes) => { const file = path.join(scratch, name); fs.writeFileSync(file, bytes); return file; };
  for (const at of [MAGIC.length + 2, MAGIC.length + 14, sealed.length - 5]) {
    const changed = Buffer.from(sealed);
    changed[at] ^= 1;
    assert.throws(() => lookAtCopy({ file: write(`changed-${at}`, changed), keyFile: s.key }), /did not open/, `byte ${at}`);
  }
  assert.throws(() => lookAtCopy({ file: write('cut', sealed.subarray(0, sealed.length - 100)), keyFile: s.key }), /did not open/);
  assert.throws(() => lookAtCopy({ file: write('short', sealed.subarray(0, 10)), keyFile: s.key }), /not a sealed copy/);
  assert.throws(() => lookAtCopy({ file: write('plain', fs.readFileSync(path.join(s.place.data, DATA_FILE))), keyFile: s.key }), /not a sealed copy/);
  assert.throws(() => lookAtCopy({ file: path.join(scratch, 'missing'), keyFile: s.key }), /could not be read/);
  const elsewhere = path.join(tempFolder(t, 'hallward-back-'), 'data');
  assert.throws(() => bringBack({ file: made.file, keyFile: other, dataDir: elsewhere }), /did not open/);
  assert.equal(fs.existsSync(path.join(elsewhere, DATA_FILE)), false, 'and nothing is left behind by a copy that did not open');
});

test('a copy is not made without a key, and the key is a file made for it', async (t) => {
  const s = await setup(t);
  assert.throws(() => backUp({ dataDir: s.place.data, toDir: s.copies, keyFile: undefined }), /sealed with a key/);
  const notAKey = path.join(tempFolder(t, 'hallward-key-'), 'words.txt');
  fs.writeFileSync(notAKey, 'my pass word\n');
  assert.throws(() => backUp({ dataDir: s.place.data, toDir: s.copies, keyFile: notAKey }), /does not hold a key/);
  assert.throws(() => readKey(path.join(s.copies, 'missing')), /could not be read/);
  assert.equal(fs.readdirSync(s.copies).length, 0);
  assert.equal(readKey(s.key).length, 32);
  if (process.platform !== 'win32') assert.equal(fs.statSync(s.key).mode & 0o077, 0, 'the key is for its owner alone');
});

// ---------- nothing is written over ----------

test('a copy is never brought back over a town\'s data, and the data stays as it was', async (t) => {
  const s = await setup(t);
  const made = backUp({ dataDir: s.place.data, toDir: s.copies, keyFile: s.key, now: new Date(NOW) });
  await s.say('note', s.place.dir, 'town', '--text', 'written after the copy');
  const before = everything(s.place.data);
  assert.throws(() => bringBack({ file: made.file, keyFile: s.key, dataDir: s.place.data }), /nothing is written over/);
  assert.equal(everything(s.place.data), before);
});

test('a key is never written over, and neither is a copy', async (t) => {
  const s = await setup(t);
  const was = fs.readFileSync(s.key, 'utf8');
  assert.throws(() => makeKey(s.key), /never written over/);
  assert.equal(fs.readFileSync(s.key, 'utf8'), was);
  const first = backUp({ dataDir: s.place.data, toDir: s.copies, keyFile: s.key, now: new Date(NOW) });
  const bytes = fs.readFileSync(first.file);
  assert.throws(() => backUp({ dataDir: s.place.data, toDir: s.copies, keyFile: s.key, now: new Date(NOW) }), /never written over/);
  assert.ok(fs.readFileSync(first.file).equals(bytes));
  const later = backUp({ dataDir: s.place.data, toDir: s.copies, keyFile: s.key, now: new Date(new Date(NOW).getTime() + 1000) });
  assert.notEqual(later.file, first.file, 'a copy a moment later has a name of its own');
  assert.equal(fs.readdirSync(s.copies).length, 2);
});

test('the copy goes to another place than the data, and never beside its key', async (t) => {
  const s = await setup(t);
  assert.throws(() => backUp({ dataDir: s.place.data, toDir: path.join(s.place.data, 'copies'), keyFile: s.key }), /another place than the data folder/);
  assert.throws(() => backUp({ dataDir: s.place.data, toDir: path.dirname(s.key), keyFile: s.key }), /must be kept apart/);
  assert.throws(() => backUp({ dataDir: s.place.data, toDir: path.join(path.dirname(s.key), 'copies'), keyFile: s.key }), /must be kept apart/);
  assert.throws(() => backUp({ dataDir: tempFolder(t, 'hallward-empty-'), toDir: s.copies, keyFile: s.key }), /nothing to copy/);
});

// ---------- the commands ----------

test('the commands: make a key, make a copy, look at it, bring it back', async (t) => {
  const s = await setup(t);
  const key = path.join(tempFolder(t, 'hallward-key-'), 'typed.key');
  const made = await run(['backup-key', key]);
  assert.equal(made.code, 0);
  assert.match(made.out, /Keep this file apart/);
  assert.equal((await run(['backup-key', key])).out, 'That file is already there, and a key is never written over.');

  const copy = await run(['backup', s.place.dir, '--to', s.copies, '--seal', key, '--data', s.place.data]);
  assert.equal(copy.code, 0, copy.out + copy.err);
  assert.match(copy.out, /A sealed copy was made: .*hallward-data-\d{8}-\d{6}Z\.sealed \(\d+ bytes\)\. It was opened again and is sound\. It holds: .*3 notes/);
  const file = path.join(s.copies, fs.readdirSync(s.copies)[0]);

  const look = await run(['backup-look', file, '--seal', key]);
  assert.equal(look.code, 0);
  assert.match(look.out, /The copy opens and is sound\. Its tables are at step \d+\. It holds: .*3 notes/);
  const wrong = await run(['backup-look', file, '--seal', s.key]);
  assert.equal(wrong.code, 1);
  assert.equal(wrong.out, 'The copy did not open: it was sealed with another key, or it was changed since.');

  const elsewhere = path.join(tempFolder(t, 'hallward-back-'), 'data');
  const back = await run(['restore', s.place.dir, '--from', file, '--seal', key, '--data', elsewhere]);
  assert.equal(back.code, 0, back.out + back.err);
  assert.match(back.out, /brought back into the data folder\. It holds: .*3 notes/);
  const again = await run(['restore', s.place.dir, '--from', file, '--seal', key, '--data', elsewhere]);
  assert.equal(again.code, 1);
  assert.match(again.out, /nothing is written over/);
});

test('the commands say what they need when it is left out', async (t) => {
  const s = await setup(t);
  assert.equal((await run(['backup', s.place.dir, '--to', s.copies, '--data', s.place.data])).code, 2);
  assert.equal((await run(['backup', s.place.dir, '--seal', s.key, '--data', s.place.data])).code, 2);
  assert.equal((await run(['restore', s.place.dir, '--seal', s.key, '--data', s.place.data])).code, 2);
  assert.equal((await run(['backup-look', path.join(s.copies, 'x')])).code, 2);
  assert.equal((await run(['backup-key', s.key, '--to', s.copies])).code, 2);
});
