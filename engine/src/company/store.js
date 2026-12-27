'use strict';
// The company's data (docs/plan/company-app.md, sections 2 and 3): one SQLite file in the
// company's own folder, and the folders of clients and projects beside it. What the records mean
// is in projects.js; this file opens the tables and keeps every path inside its own place.
//
// Changes to the tables are numbered migrations, counted in PRAGMA user_version.
// A migration that has shipped is never edited: a new one is added after it.

const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const { tx, DEFAULT_BUSY_MS } = require('../store');

const DATA_FILE = 'company.db';
const DOCS = 'docs/hallward';
const MAX_DOC = 1024 * 1024;

// Ids shown to people and used as folder names are made here (p-1, c-1, r-1), never from a
// person's words. A counter only goes up, so an id is never given twice.
const MIGRATIONS = [
  // 1: the company as it was first built.
  `CREATE TABLE counters (kind TEXT PRIMARY KEY, n INTEGER NOT NULL);
   CREATE TABLE clients (
     n INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, name TEXT NOT NULL UNIQUE, language TEXT NOT NULL, created INTEGER NOT NULL);
   CREATE TABLE projects (
     n INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, client_id TEXT NOT NULL REFERENCES clients(id), key TEXT NOT NULL UNIQUE,
     title TEXT NOT NULL, request TEXT NOT NULL, language TEXT NOT NULL, size TEXT, playbook TEXT,
     state TEXT NOT NULL DEFAULT 'active', stage TEXT NOT NULL DEFAULT 'S0', step TEXT,
     lock_json TEXT, lock_hash TEXT, hold_reason TEXT, result_json TEXT, package_json TEXT, journey_json TEXT,
     opening_json TEXT NOT NULL, spec_json TEXT NOT NULL, budget_share_pct INTEGER NOT NULL DEFAULT 40,
     created INTEGER NOT NULL, updated INTEGER NOT NULL);
   CREATE TABLE stages (
     project_id TEXT NOT NULL REFERENCES projects(id), stage TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'todo',
     started INTEGER, ended INTEGER, PRIMARY KEY (project_id, stage));
   CREATE TABLE units (
     n INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, project_id TEXT NOT NULL REFERENCES projects(id), ref TEXT NOT NULL,
     title TEXT NOT NULL, spec_json TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'todo', rounds INTEGER NOT NULL DEFAULT 0,
     branch TEXT, commit_hash TEXT, tests_json TEXT, reviews_json TEXT NOT NULL DEFAULT '[]', UNIQUE (project_id, ref));
   CREATE TABLE runs (
     n INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, project_id TEXT NOT NULL REFERENCES projects(id), unit_id TEXT,
     stage TEXT NOT NULL, step TEXT NOT NULL, role TEXT NOT NULL, mode TEXT NOT NULL, round INTEGER NOT NULL, attempt INTEGER NOT NULL,
     status TEXT NOT NULL DEFAULT 'running', started INTEGER NOT NULL, ended INTEGER, session TEXT, model TEXT,
     usage_json TEXT, result_json TEXT, error TEXT);
   CREATE UNIQUE INDEX runs_one ON runs(project_id) WHERE status = 'running';
   CREATE INDEX runs_project ON runs(project_id, n);
   CREATE TABLE gates (
     id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL REFERENCES projects(id), gate TEXT NOT NULL, n INTEGER NOT NULL,
     package_json TEXT NOT NULL, checks_json TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', decision TEXT, conditions TEXT,
     seat TEXT NOT NULL, seat_kind TEXT, decided INTEGER, opened INTEGER NOT NULL);
   CREATE UNIQUE INDEX gates_one ON gates(project_id) WHERE status = 'open';
   CREATE TABLE gate_decisions (
     id INTEGER PRIMARY KEY AUTOINCREMENT, gate_id INTEGER NOT NULL REFERENCES gates(id), project_id TEXT NOT NULL REFERENCES projects(id),
     gate TEXT NOT NULL, n INTEGER NOT NULL, decision TEXT NOT NULL, conditions TEXT, seat TEXT NOT NULL, seat_kind TEXT NOT NULL,
     decided INTEGER NOT NULL, UNIQUE (project_id, gate, n));
   CREATE TABLE questions (
     id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL REFERENCES projects(id), stage TEXT NOT NULL, items_json TEXT NOT NULL,
     answers_json TEXT, status TEXT NOT NULL DEFAULT 'open', created INTEGER NOT NULL, answered INTEGER);
   CREATE UNIQUE INDEX questions_one ON questions(project_id) WHERE status = 'open';
   CREATE TABLE rounds (
     project_id TEXT NOT NULL REFERENCES projects(id), n INTEGER NOT NULL, intro TEXT NOT NULL, items_json TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'open', asked INTEGER NOT NULL, answered INTEGER, PRIMARY KEY (project_id, n));
   CREATE UNIQUE INDEX rounds_one ON rounds(project_id) WHERE status = 'open';
   CREATE TABLE playbacks (
     project_id TEXT NOT NULL REFERENCES projects(id), n INTEGER NOT NULL, sections_json TEXT NOT NULL, assumptions_json TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'open', correction TEXT, asked INTEGER NOT NULL, answered INTEGER, PRIMARY KEY (project_id, n));
   CREATE UNIQUE INDEX playbacks_one ON playbacks(project_id) WHERE status = 'open';
   CREATE TABLE changes (
     id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL REFERENCES projects(id), text TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'new', created INTEGER NOT NULL);
   CREATE TABLE messages (
     id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT REFERENCES projects(id), key TEXT UNIQUE, who TEXT NOT NULL,
     text TEXT NOT NULL, created INTEGER NOT NULL);
   CREATE TABLE log (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, project_id TEXT, kind TEXT NOT NULL, text TEXT NOT NULL);
   CREATE TABLE usage (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, reading_json TEXT NOT NULL);
   CREATE TABLE settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL);`,
  // 2: the sites read before the questions (plan section 15). The text of their pages is not here:
  //    it is kept as files in the project's evidence folder.
  `CREATE TABLE refs (
     project_id TEXT NOT NULL REFERENCES projects(id), n INTEGER NOT NULL, url TEXT NOT NULL, origin TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'queued', reason TEXT, read_at INTEGER, pages_json TEXT NOT NULL DEFAULT '[]',
     look_seen INTEGER NOT NULL DEFAULT 0, look_from TEXT, design_json TEXT, breakdown_json TEXT, points_json TEXT NOT NULL DEFAULT '[]', PRIMARY KEY (project_id, n));`,
];

function openStore(base, { busyMs = DEFAULT_BUSY_MS } = {}) {
  // The folders are made for their owner alone: what is in them is personal.
  for (const dir of ['', 'clients', 'runs', 'backups']) fs.mkdirSync(path.join(base, dir), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(base, DATA_FILE));
  try {
    db.exec(`PRAGMA foreign_keys = ON; PRAGMA busy_timeout = ${busyMs}; PRAGMA journal_mode = WAL;`);
    migrate(db);
  } catch (error) {
    db.close();
    throw error;
  }
  return db;
}

function migrate(db) {
  tx(db, () => {
    const current = db.prepare('PRAGMA user_version').get().user_version;
    if (current > MIGRATIONS.length) {
      throw new Error(`this company file was made by a newer engine (its tables are at step ${current}, this engine knows ${MIGRATIONS.length})`);
    }
    for (let v = current; v < MIGRATIONS.length; v += 1) {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    }
  });
}

function nextNumber(db, kind) {
  return db.prepare('INSERT INTO counters (kind, n) VALUES (?, 1) ON CONFLICT (kind) DO UPDATE SET n = n + 1 RETURNING n').get(kind).n;
}

// ---- Paths. A name is one plain word of a path: no drive, stream, dot name, 8.3 short name or
// device name, and none of the files Claude reads by itself as instructions.
const NAME = /^[\p{L}\p{N}_](?:[\p{L}\p{N}\p{M}_ .+-]*[\p{L}\p{N}\p{M}_-])?$/u;
const DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;
const INSTRUCTIONS = /^(claude|claude\.local|agents|gemini)(\.md)?$/i;
const plainName = (name) => name.length <= 120 && NAME.test(name) && !DEVICE.test(name) && !INSTRUCTIONS.test(name);

// The parts of a document's path below the repository, or null. Both `docs/hallward/prd.md` (as
// the views write it) and `prd.md` mean the same document.
function docParts(relPath) {
  if (typeof relPath !== 'string' || relPath.length > 400) return null;
  const parts = relPath.split('/');
  const below = relPath.startsWith(`${DOCS}/`) ? parts.slice(2) : parts;
  if (!below.length || !below.every(plainName)) return null;
  return [...DOCS.split('/'), ...below];
}

// Walks down from `root` one folder at a time and refuses a link anywhere on the way (a symbolic
// link or a junction; Node reports both as links). `make` creates the folders that are missing.
// Returns the full path of the last part, or null.
function walkDown(root, parts, { make = false } = {}) {
  let here = root;
  for (const [i, part] of ['', ...parts].entries()) {
    here = part ? path.join(here, part) : here;
    const last = i === parts.length;
    let st = null;
    try { st = fs.lstatSync(here); } catch (error) { if (error.code !== 'ENOENT') return null; }
    if (!st) {
      if (!make) return null;
      if (last) return here;
      fs.mkdirSync(here, { mode: 0o700 });
    } else if (st.isSymbolicLink() || (last ? !st.isFile() || st.nlink > 1 : !st.isDirectory())) return null;
  }
  // The same question asked of the disk itself, for anything the walk could not see.
  const real = fs.realpathSync.native(here);
  const rel = path.relative(fs.realpathSync.native(root), real);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? here : null;
}

// Reads one document of a repository: { ok, bytes, updated } or { ok: false, why }.
function readDocFile(repo, relPath) {
  const parts = docParts(relPath);
  const file = parts && walkDown(repo, parts);
  if (!file) return { ok: false, why: 'missing' };
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch { return { ok: false, why: 'missing' }; }
  try {
    // The open file is the one that is measured and read, so it cannot be swapped in between.
    const st = fs.fstatSync(fd);
    const seen = fs.lstatSync(file);
    if (!st.isFile() || st.nlink > 1 || st.ino !== seen.ino) return { ok: false, why: 'missing' };
    if (st.size > MAX_DOC) return { ok: false, why: 'too-big' };
    const bytes = Buffer.alloc(st.size);
    let got = 0;
    while (got < st.size) {
      const n = fs.readSync(fd, bytes, got, st.size - got, got);
      if (!n) break;
      got += n;
    }
    return { ok: true, path: parts.join('/'), bytes: bytes.subarray(0, got), updated: st.mtimeMs };
  } finally { fs.closeSync(fd); }
}

// Writes one document whole or not at all; the old one stays until the new one is complete.
function writeDocFile(repo, relPath, bytes) {
  const parts = docParts(relPath);
  if (!parts) return { ok: false, why: 'path' };
  const file = walkDown(repo, parts, { make: true });
  if (!file) return { ok: false, why: 'path' };
  const fresh = `${file}.new-${process.pid}`;
  try {
    fs.writeFileSync(fresh, bytes, { flag: 'wx', mode: 0o600 });
    fs.renameSync(fresh, file);
  } catch (error) {
    fs.rmSync(fresh, { force: true });
    throw error;
  }
  return { ok: true, path: parts.join('/') };
}

// The written documents of a repository (.md), without the person's own files and without links.
function listDocs(repo) {
  const out = [];
  const look = (dir, rel, depth) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (!plainName(e.name)) continue;
      const at = `${rel}/${e.name}`;
      if (e.isDirectory() && depth < 4 && at !== `${DOCS}/intake/files`) look(path.join(dir, e.name), at, depth + 1);
      else if (e.isFile() && e.name.endsWith('.md')) {
        try { out.push({ path: at, updated: fs.statSync(path.join(dir, e.name)).mtimeMs }); } catch { /* gone since */ }
      }
    }
  };
  let root = repo;
  for (const part of DOCS.split('/')) {
    root = path.join(root, part);
    try { if (!fs.lstatSync(root).isDirectory()) return out; } catch { return out; }
  }
  look(root, DOCS, 0);
  return out.sort((a, b) => a.updated - b.updated || a.path.localeCompare(b.path));
}

module.exports = {
  openStore, nextNumber, tx, plainName, readDocFile, writeDocFile, listDocs, DATA_FILE, DOCS, MAX_DOC, SCHEMA_VERSION: MIGRATIONS.length,
};
