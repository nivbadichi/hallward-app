'use strict';
// Copies of the company's records (company.db), made each time the app opens and before the tables are changed.
//
//   keepStoreCopy({ base, now, keep }) -> { made, file, why }
//   restoreStoreCopy({ copy, base }) -> { ok, step, why }
//
// To go back to a copy: close the app; move company.db, company.db-wal and company.db-shm out of the
// company's folder, all three that are there; then restoreStoreCopy with one of backups/company-<time>.db
// (or copy that file to company.db by hand). Nothing is ever written over, so what was moved can come back.
// A copy holds the records only: the projects' own files, under clients/, are not in it.
//
// SQLite makes the copy itself (VACUUM INTO), with what still stands in the -wal. It is checked before it
// is called a copy, and only then are the oldest ones taken away, so a damaged file never pushes out a good copy.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { DATA_FILE, SCHEMA_VERSION } = require('./store');

const KEEP = 5;
const COPY = /^company-\d{8}T\d{9}Z\.db$/;
const CUT_OFF = /^company-\d{8}T\d{9}Z\.db\.partial(-journal|-wal|-shm)?$/;

const hashOf = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const nameAt = (ms) => `company-${new Date(ms).toISOString().replace(/[-:.]/g, '')}.db`;

// The step its tables are at. Throws when the file is not a whole data file.
function stepOf(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('the copy is not a whole data file');
    return db.prepare('PRAGMA user_version').get().user_version;
  } finally { db.close(); }
}

function keepStoreCopy({ base, now = () => Date.now(), keep = KEEP }) {
  const source = path.join(base, DATA_FILE);
  const backups = path.join(base, 'backups');
  if (!fs.existsSync(source)) return { made: false, file: null, why: null };
  let partial = null;
  try {
    fs.mkdirSync(backups, { recursive: true, mode: 0o700 });
    for (const name of fs.readdirSync(backups)) if (CUT_OFF.test(name)) fs.rmSync(path.join(backups, name), { force: true });
    let ms = now();
    while (fs.existsSync(path.join(backups, nameAt(ms)))) ms += 1;
    const file = path.join(backups, nameAt(ms));
    partial = `${file}.partial`;
    const db = new DatabaseSync(source, { readOnly: true });
    try { db.exec('PRAGMA busy_timeout = 5000'); db.exec(`VACUUM INTO '${partial.replace(/'/g, "''")}'`); } finally { db.close(); }
    stepOf(partial);
    const copies = () => fs.readdirSync(backups).filter((name) => COPY.test(name)).sort();
    // Opening the app many times with nothing new in it does not push the older copies out.
    const last = copies().at(-1);
    if (last && hashOf(path.join(backups, last)) === hashOf(partial)) {
      fs.rmSync(partial, { force: true });
      return { made: false, file: path.join(backups, last), why: null };
    }
    const fd = fs.openSync(partial, 'r+');
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(partial, file);
    // The one just made always stays, also when the computer's clock went back.
    const others = copies().filter((name) => name !== path.basename(file));
    for (const name of others.slice(0, Math.max(0, others.length - (keep - 1)))) fs.rmSync(path.join(backups, name), { force: true });
    return { made: true, file, why: null };
  } catch (error) {
    if (partial) { try { fs.rmSync(partial, { force: true }); } catch { /* taken away at the next start */ } }
    return { made: false, file: null, why: error.message };
  }
}

function restoreStoreCopy({ copy, base }) {
  const no = (why) => ({ ok: false, step: null, why });
  const target = path.join(base, DATA_FILE);
  // A -wal of other records beside a file that was put back would be read into it.
  const there = ['', '-wal', '-shm'].find((side) => fs.existsSync(target + side));
  if (there !== undefined) return no(`${DATA_FILE}${there} is still in the company's folder; move it away first`);
  const fresh = `${target}.restoring`;
  try {
    const step = stepOf(copy);
    if (step > SCHEMA_VERSION) return no('the copy was made by a newer version of the app');
    fs.mkdirSync(base, { recursive: true, mode: 0o700 });
    fs.copyFileSync(copy, fresh);
    if (hashOf(fresh) !== hashOf(copy)) throw new Error('the copy did not arrive whole');
    fs.renameSync(fresh, target);
    return { ok: true, step, why: null };
  } catch (error) {
    fs.rmSync(fresh, { force: true });
    return no(error.message);
  }
}

module.exports = { keepStoreCopy, restoreStoreCopy };
