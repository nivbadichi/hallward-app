'use strict';
// A sealed copy of the town's data, and bringing one back (docs/adr/0033; the security review's
// finding 5). Everything the town knows and did is one file in one folder on one machine. This
// makes a copy of it that can be kept in a second place:
// - whole: the copy is taken by the data file itself in one step, so it is right even while the
//   town works, and it is checked before it is sealed;
// - sealed: it is locked with a key that only the owner holds (a file he keeps apart). Without
//   the key the copy says nothing; with a wrong key, or after a single changed byte, it does
//   not open at all;
// - never written over: a copy gets a new name each time, and bringing one back is done only
//   into a folder that holds no data yet.
// Node's own parts only (crypto, sqlite). Nothing here deletes a copy or sends one anywhere.

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { openData, DATA_FILE } = require('./data-folder');
const { SCHEMA_VERSION } = require('./store');

const MAGIC = Buffer.from('HALLWARD SEALED COPY 1\n');
const IV_BYTES = 12;
const TAG_BYTES = 16;
const real = (target) => { try { return fs.realpathSync(target); } catch { return path.resolve(target); } };
const inside = (parent, child) => { const rel = path.relative(real(parent), real(child)); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)); };

// Makes the key: 32 bytes of chance, written as one line to a file only its owner may read.
// An existing file is never written over: a key that is replaced opens none of the old copies.
function makeKey(file) {
  if (typeof file !== 'string' || !file) throw new Error('name the file the key goes into');
  try {
    fs.writeFileSync(file, `${crypto.randomBytes(32).toString('hex')}\n`, { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('that file is already there, and a key is never written over');
    throw new Error('the key could not be written there');
  }
  return file;
}

function readKey(file) {
  if (typeof file !== 'string' || !file) throw new Error('a copy is sealed with a key: name its file with --seal');
  let text;
  try { text = fs.readFileSync(file, 'utf8').trim(); } catch { throw new Error('the key\'s file could not be read'); }
  if (!/^[0-9a-f]{64}$/.test(text)) throw new Error('that file does not hold a key made by backup-key');
  return Buffer.from(text, 'hex');
}

// What a data file holds, table by table, and whether it is sound.
function lookInto(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const sound = db.prepare('PRAGMA integrity_check').get().integrity_check === 'ok';
    const step = db.prepare('PRAGMA user_version').get().user_version;
    const tables = {};
    for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()) {
      tables[name] = db.prepare(`SELECT COUNT(*) AS n FROM "${name}"`).get().n;
    }
    return { sound, step, tables };
  } finally { db.close(); }
}

const seal = (key, plain) => {
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(MAGIC);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), body]);
};
function unseal(key, sealed) {
  const head = MAGIC.length + IV_BYTES + TAG_BYTES;
  if (sealed.length < head || !sealed.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('that file is not a sealed copy of a town\'s data');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, sealed.subarray(MAGIC.length, MAGIC.length + IV_BYTES), { authTagLength: TAG_BYTES });
  decipher.setAAD(MAGIC);
  decipher.setAuthTag(sealed.subarray(MAGIC.length + IV_BYTES, head));
  try { return Buffer.concat([decipher.update(sealed.subarray(head)), decipher.final()]); } catch {
    throw new Error('the copy did not open: it was sealed with another key, or it was changed since');
  }
}

// A private folder for a moment's work, taken away again afterwards.
function inScratch(work) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hallward-copy-'));
  try { return work(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

const stamp = (now) => new Date(now).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z').replace('T', '-');

// Makes one sealed copy of the town's data in `toDir`. Returns { file, bytes, step, tables }.
function backUp({ dataDir, toDir, keyFile, now = new Date() }) {
  const key = readKey(keyFile);
  if (typeof toDir !== 'string' || !toDir) throw new Error('name the folder the copy goes into with --to');
  if (!fs.existsSync(path.join(path.resolve(dataDir), DATA_FILE))) throw new Error('there is no data in that data folder yet, so there is nothing to copy');
  if (inside(dataDir, toDir)) throw new Error('the copy must go to another place than the data folder: a copy beside the original is lost with it');
  if (inside(path.dirname(real(keyFile)), toDir) || inside(toDir, keyFile)) throw new Error('the copy and its key must be kept apart: whoever finds both can read the copy');
  fs.mkdirSync(toDir, { recursive: true, mode: 0o700 });
  return inScratch((scratch) => {
    const plainFile = path.join(scratch, 'copy.db');
    const db = openData(dataDir);
    // One step of the data file itself: a whole, tidy copy, right even while the town works.
    try { db.exec(`VACUUM INTO '${plainFile.replace(/'/g, "''")}'`); } finally { db.close(); }
    const seen = lookInto(plainFile);
    if (!seen.sound) throw new Error('the copy that was just made is not sound; nothing was kept');
    const file = path.join(toDir, `hallward-data-${stamp(now)}.sealed`);
    try { fs.writeFileSync(file, seal(key, fs.readFileSync(plainFile)), { flag: 'wx', mode: 0o600 }); } catch (error) {
      if (error.code === 'EEXIST') throw new Error('a copy with this moment\'s name is already there, and a copy is never written over');
      throw error;
    }
    // The sealed file is opened once more before it is called a copy.
    if (!unseal(key, fs.readFileSync(file)).equals(fs.readFileSync(plainFile))) throw new Error('the sealed copy does not open to what was sealed');
    return { file, bytes: fs.statSync(file).size, step: seen.step, tables: seen.tables };
  });
}

// Opens a sealed copy and says what is in it, without bringing it back. Returns { sound, step, tables }.
function lookAtCopy({ file, keyFile }) {
  const key = readKey(keyFile);
  let sealed;
  try { sealed = fs.readFileSync(file); } catch { throw new Error('the copy could not be read'); }
  const plain = unseal(key, sealed);
  return inScratch((scratch) => {
    const plainFile = path.join(scratch, 'copy.db');
    fs.writeFileSync(plainFile, plain, { mode: 0o600 });
    return lookInto(plainFile);
  });
}

// Brings a sealed copy back as the data of a town. Only into a folder that holds no data yet:
// nothing that is there is ever written over. Returns { step, tables }.
function bringBack({ file, keyFile, dataDir }) {
  const key = readKey(keyFile);
  const target = path.join(path.resolve(dataDir), DATA_FILE);
  if (fs.existsSync(target)) throw new Error('that data folder already holds a town\'s data, and nothing is written over: bring the copy back into an empty folder');
  let sealed;
  try { sealed = fs.readFileSync(file); } catch { throw new Error('the copy could not be read'); }
  const plain = unseal(key, sealed);
  const seen = inScratch((scratch) => {
    const plainFile = path.join(scratch, 'copy.db');
    fs.writeFileSync(plainFile, plain, { mode: 0o600 });
    return lookInto(plainFile);
  });
  if (!seen.sound) throw new Error('the copy opened, but what is in it is not sound; nothing was brought back');
  if (seen.step > SCHEMA_VERSION) throw new Error(`the copy was made by a newer engine (its tables are at step ${seen.step}, this engine knows ${SCHEMA_VERSION}); nothing was brought back`);
  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  fs.writeFileSync(target, plain, { flag: 'wx', mode: 0o600 });
  return { step: seen.step, tables: seen.tables };
}

module.exports = { makeKey, readKey, backUp, lookAtCopy, bringBack, lookInto, MAGIC };
