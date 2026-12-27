'use strict';
// The old towns, kept before the company takes their place (docs/plan/company-app.md, section 11).
//
//   backUpOldTowns({ townsDir, base, now }) -> { found, copied, files, at, ok, why, backup }
//   await backUpOldTownsInPieces({ townsDir, base, now, signal }) -> the same
//   restoreCopy({ backup, to }) -> { ok, files, why }
//
// A few thousand files take longer than the app waits for its door (30 seconds), so the work is
// written once as small steps (the functions with a star). The first way does them in one go; the
// second lets whatever else waits have its turn between any two, and stops when `signal` says so.
//
// The whole folder is copied to <base>/backups/town-<time>/files/ and every file is compared by its
// sha256; manifest.json beside it says what was copied. The original is only ever read: its data
// files are never opened as data files, since opening one can already change it. A copy that is
// not whole keeps the ending .partial, is never called a backup, and is taken away by the next copy.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const MANIFEST = 'manifest.json';
const FILES = 'files';
const TRIES = 4;
const SQLITE = Buffer.from('SQLite format 3\0', 'latin1');
const BACKUP = /^town-\d{8}T\d{9}Z(-\d+)?$/;
const CUT_OFF = /^town-\d{8}T\d{9}Z(-\d+)?\.partial$/;

const inside = (parent, child) => {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};
const at = (root, rel) => path.join(root, ...rel.split('/'));
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// What a step gives between two pieces of work is how many milliseconds to wait, or nothing.
function inOneGo(steps) {
  for (;;) {
    const { value, done } = steps.next();
    if (done) return value;
    if (value) pause(value);
  }
}

function* hashOf(file) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  try {
    const part = Buffer.alloc(1024 * 1024);
    for (let n = fs.readSync(fd, part); n > 0; n = fs.readSync(fd, part)) { hash.update(part.subarray(0, n)); yield; }
  } finally { fs.closeSync(fd); }
  return hash.digest('hex');
}

// Everything in a folder, without following a link: files, folders, and what was left out.
function* listing(root) {
  const files = []; const folders = []; const skipped = [];
  const look = function* look(dir, rel) {
    yield;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const name = rel ? `${rel}/${e.name}` : e.name;
      // Asked of the disk and not of the listing: a junction is a link too.
      const st = fs.lstatSync(path.join(dir, e.name));
      if (st.isSymbolicLink()) skipped.push(name);
      else if (st.isDirectory()) { folders.push(name); yield* look(path.join(dir, e.name), name); }
      else if (st.isFile()) files.push(name);
      else skipped.push(name);
    }
  };
  yield* look(root, '');
  return { files: files.sort(), folders: folders.sort(), skipped: skipped.sort() };
}

function isSqlite(file) {
  const head = Buffer.alloc(SQLITE.length);
  const fd = fs.openSync(file, 'r');
  try { return fs.readSync(fd, head) === head.length && head.equals(SQLITE); } finally { fs.closeSync(fd); }
}
// A file that cannot be read now is met again when it is copied, and said there.
const maybeSqlite = (file) => { try { return isSqlite(file); } catch { return false; } };
// A data file and the two files SQLite keeps beside it while it is in use are one thing.
const SIDES = ['', '-wal', '-shm'];
// -shm is only an index of -wal; SQLite makes it again, and a program at work changes it at will.
const isShm = (name, set) => name.endsWith('-shm') && set.has(name.slice(0, -4));

// Copies a group of files that belong together and compares each with what it was copied from,
// before and after. When one moved meanwhile the whole group is copied again.
function* copyGroup(from, to, names, shm) {
  let why = '';
  for (let tried = 0; tried < TRIES; tried += 1) {
    if (tried) yield 50 * tried;
    const out = [];
    try {
      for (const name of names) {
        if (shm.has(name)) {
          // Locked by the program that uses it, or gone: the copy is whole without it.
          try { fs.copyFileSync(at(from, name), at(to, name)); } catch { fs.rmSync(at(to, name), { force: true }); }
          continue;
        }
        const before = yield* hashOf(at(from, name));
        fs.copyFileSync(at(from, name), at(to, name));
        out.push({ path: name, bytes: fs.statSync(at(to, name)).size, sha256: yield* hashOf(at(to, name)), before });
      }
      let moved = null;
      for (const f of out) if (!moved && (f.sha256 !== f.before || (yield* hashOf(at(from, f.path))) !== f.before)) moved = f;
      if (!moved) return { ok: true, files: out.map(({ before, ...f }) => f) };
      why = `${moved.path} changed while it was copied`;
    } catch (error) { why = `${names[0]}: ${error.code || error.message}`; }
  }
  return { ok: false, why };
}

// Asks a data file's copy whether it is whole. The question is put to a copy of the copy, because
// opening it writes beside it. The -shm is left out, so SQLite builds it from the -wal again.
function integrity(copy, scratch) {
  fs.mkdirSync(scratch, { recursive: true, mode: 0o700 });
  const file = path.join(scratch, 'check.db');
  try {
    for (const side of ['', '-wal']) if (fs.existsSync(`${copy}${side}`)) fs.copyFileSync(`${copy}${side}`, `${file}${side}`);
    const db = new DatabaseSync(file, { readOnly: true });
    try { return db.prepare('PRAGMA integrity_check').get().integrity_check === 'ok'; } finally { db.close(); }
  } catch { return false; } finally { fs.rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); }
}

const fingerprint = (files, folders) => crypto.createHash('sha256')
  .update(JSON.stringify([files.map((f) => [f.path, f.sha256]), folders])).digest('hex');

// Whether a backup still holds exactly what its manifest says. Returns the manifest, or null.
function* readBackup(dir) {
  let m;
  try { m = JSON.parse(fs.readFileSync(path.join(dir, MANIFEST), 'utf8')); } catch { return null; }
  const plain = (p) => typeof p === 'string' && p !== '' && !/[\\:\0]/.test(p) && p.split('/').every((x) => x && x !== '.' && x !== '..');
  if (!m || m.complete !== true || !Array.isArray(m.files) || !Array.isArray(m.folders)) return null;
  if (!m.folders.every(plain) || !m.files.every((f) => f && plain(f.path) && typeof f.sha256 === 'string')) return null;
  if (m.fingerprint !== fingerprint(m.files, m.folders)) return null;
  try {
    const root = path.join(dir, FILES);
    const there = yield* listing(root);
    if (there.skipped.length) return null;
    // Nothing missing and nothing changed; the only file that may stand there unlisted is a -shm.
    const listed = new Set(m.files.map((f) => f.path));
    if (there.files.some((f) => !listed.has(f) && !isShm(f, listed))) return null;
    for (const f of m.files) if ((yield* hashOf(at(root, f.path))) !== f.sha256) return null;
  } catch { return null; }
  return m;
}

// Takes away a copy that is not whole, file by file. Only what this file made is ever given to it.
function* clear(dir) {
  try {
    for (const name of (yield* listing(dir)).files) { fs.rmSync(at(dir, name), { force: true }); yield; }
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  } catch { /* it keeps the ending .partial, and the next copy tries again */ }
}

function* copySteps({ townsDir, base, now = () => Date.now() }) {
  const none = { found: false, copied: false, files: 0, at: null, ok: false, why: 'there are no old towns', backup: null };
  let st;
  try { st = fs.lstatSync(townsDir); } catch (error) { if (error.code === 'ENOENT') return none; throw error; }
  const bad = (why) => ({ ...none, found: true, ok: false, why });
  if (st.isSymbolicLink() || !st.isDirectory()) return bad('the towns folder is a link or not a folder');
  const from = fs.realpathSync.native(townsDir);
  const backups = path.join(path.resolve(base), 'backups');
  fs.mkdirSync(backups, { recursive: true, mode: 0o700 });
  if (inside(from, fs.realpathSync.native(backups))) return bad('the backup would be written inside the towns folder');

  // Left by an app that was closed in the middle of a copy.
  for (const e of fs.readdirSync(backups, { withFileTypes: true })) if (e.isDirectory() && CUT_OFF.test(e.name)) yield* clear(path.join(backups, e.name));

  const seen = yield* listing(from);
  if (!seen.files.length && !seen.folders.length && !seen.skipped.length) return none;
  const set = new Set(seen.files);
  const shm = new Set(seen.files.filter((f) => isShm(f, set) && maybeSqlite(at(from, f.slice(0, -4)))));

  // The same content was already kept: that backup is used again, after it is compared once more.
  try {
    const current = [];
    for (const f of seen.files) if (!shm.has(f)) current.push({ path: f, sha256: yield* hashOf(at(from, f)) });
    const mark = fingerprint(current, seen.folders);
    for (const name of fs.readdirSync(backups).filter((n) => BACKUP.test(n)).sort().reverse()) {
      const dir = path.join(backups, name);
      const m = yield* readBackup(dir);
      if (m && m.fingerprint === mark) return { found: true, copied: false, files: m.files.length, at: m.at, ok: true, why: null, backup: dir };
    }
  } catch { /* a file that cannot be read now is met again below, and said */ }

  const time = new Date(now()).toISOString();
  const name = `town-${time.replace(/[-:.]/g, '')}`;
  let dir = path.join(backups, name);
  for (let n = 2; fs.existsSync(dir) || fs.existsSync(`${dir}.partial`); n += 1) dir = path.join(backups, `${name}-${n}`);
  const partial = `${dir}.partial`;
  const to = path.join(partial, FILES);
  try {
    fs.mkdirSync(to, { recursive: true, mode: 0o700 });
    for (const folder of seen.folders) fs.mkdirSync(at(to, folder), { mode: 0o700 });
    const files = [];
    const taken = new Set();
    // Data files first with what stands beside them, so that a -wal is never copied on its own.
    const bases = seen.files.filter((f) => isSqlite(at(from, f)));
    for (const names of [...bases.map((f) => SIDES.map((s) => f + s).filter((x) => set.has(x))), ...seen.files.map((f) => [f])]) {
      if (names.some((x) => taken.has(x))) continue;
      names.forEach((x) => taken.add(x));
      const group = yield* copyGroup(from, to, names, shm);
      if (!group.ok) throw new Error(group.why);
      files.push(...group.files);
      if (bases.includes(names[0]) && !integrity(at(to, names[0]), path.join(partial, 'check'))) throw new Error(`the copy of ${names[0]} is not a whole data file`);
    }
    // A file that came or went meanwhile means that the copy is of no one moment.
    const after = yield* listing(from);
    const lasting = (l) => JSON.stringify([l.files.filter((f) => !f.endsWith('-shm')), l.folders]);
    if (lasting(after) !== lasting(seen)) throw new Error('the towns folder changed while it was copied');
    files.sort((a, b) => (a.path < b.path ? -1 : 1));
    const manifest = { complete: true, at: time, fingerprint: fingerprint(files, seen.folders), files, folders: seen.folders, skipped: seen.skipped };
    fs.writeFileSync(path.join(partial, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    if (!(yield* readBackup(partial))) throw new Error('the copy is not what was read');
    fs.renameSync(partial, dir);
    return { found: true, copied: true, files: files.length, at: time, ok: true, why: null, backup: dir };
  } catch (error) {
    // Only what this call made is taken away.
    yield* clear(partial);
    return bad(error.message);
  }
}

const backUpOldTowns = (given) => inOneGo(copySteps(given));

async function backUpOldTownsInPieces({ signal = null, ...given }) {
  const steps = copySteps(given);
  for (;;) {
    await new Promise((resolve) => { setImmediate(resolve); });
    if (signal && signal.aborted) {
      // Files that are open are closed; what was copied so far keeps the ending .partial, so that closing is quick.
      steps.return();
      return { found: true, copied: false, files: 0, at: null, ok: false, why: 'the app was closed before the copy was whole', backup: null };
    }
    const { value, done } = steps.next();
    if (done) return value;
    if (value) await new Promise((resolve) => { setTimeout(resolve, value); });
  }
}

// Puts a backup into a new folder. A folder that is already there is never touched.
function restoreCopy({ backup, to }) {
  const m = inOneGo(readBackup(backup));
  if (!m) return { ok: false, files: 0, why: 'the backup is not whole' };
  const target = path.resolve(to);
  if (inside(path.resolve(backup), target)) return { ok: false, files: 0, why: 'a backup is not restored into itself' };
  try { fs.mkdirSync(target, { mode: 0o700 }); } catch (error) {
    return { ok: false, files: 0, why: error.code === 'EEXIST' ? 'the folder is already there; choose a new one' : `the folder could not be made (${error.code})` };
  }
  try {
    for (const folder of m.folders) fs.mkdirSync(at(target, folder), { recursive: true, mode: 0o700 });
    for (const f of m.files) {
      fs.copyFileSync(at(path.join(backup, FILES), f.path), at(target, f.path), fs.constants.COPYFILE_EXCL);
      if (inOneGo(hashOf(at(target, f.path))) !== f.sha256) throw new Error(`${f.path} did not arrive whole`);
    }
    return { ok: true, files: m.files.length, why: null };
  } catch (error) {
    fs.rmSync(target, { recursive: true, force: true });
    return { ok: false, files: 0, why: error.message };
  }
}

module.exports = { backUpOldTowns, backUpOldTownsInPieces, restoreCopy };
