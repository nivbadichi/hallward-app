'use strict';
// The town's data: one SQLite file in a private folder (docs/adr/0013, 0014).
// Copied from the old gateway's engine/db.js with its tests. It uses Node's own node:sqlite,
// so the engine still has no dependencies.
//
// Changes to the tables are numbered migrations, counted in PRAGMA user_version.
// A migration that has shipped is never edited: a new one is added after it.

const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const MIGRATIONS = [
  // 1: events, jobs, approvals, timeline, budget (as the old gateway shipped it)
  `CREATE TABLE events (
     id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, source TEXT NOT NULL, type TEXT NOT NULL,
     key TEXT, payload_json TEXT NOT NULL DEFAULT '{}');
   CREATE INDEX events_ts ON events(ts);
   CREATE TABLE jobs (
     id INTEGER PRIMARY KEY, created INTEGER NOT NULL, agent TEXT NOT NULL, kind TEXT NOT NULL,
     priority INTEGER NOT NULL DEFAULT 5, status TEXT NOT NULL DEFAULT 'queued',
     due INTEGER, next_run INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
     max_attempts INTEGER NOT NULL DEFAULT 3, lease_until INTEGER, worker TEXT,
     idem_key TEXT UNIQUE, payload_json TEXT NOT NULL DEFAULT '{}', result_json TEXT, error TEXT,
     event_id INTEGER REFERENCES events(id), finished INTEGER);
   CREATE INDEX jobs_pick ON jobs(status, next_run, priority);
   CREATE TABLE approvals (
     n INTEGER PRIMARY KEY, job_id INTEGER NOT NULL REFERENCES jobs(id), created INTEGER NOT NULL,
     expires INTEGER NOT NULL, prompt TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
     decided_by TEXT, decided_at INTEGER);
   CREATE TABLE timeline (
     id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, agent TEXT, job_id INTEGER, kind TEXT NOT NULL, text TEXT NOT NULL);
   CREATE INDEX timeline_ts ON timeline(ts);
   CREATE TABLE budget (
     day TEXT NOT NULL, agent TEXT NOT NULL, tokens INTEGER NOT NULL DEFAULT 0, usd REAL NOT NULL DEFAULT 0,
     PRIMARY KEY (day, agent));`,
  // 2: one event per (source, key), held by the database itself as well as by the code
  'CREATE UNIQUE INDEX events_source_key ON events(source, key) WHERE key IS NOT NULL;',
  // 3: a job remembers which trigger made it
  'ALTER TABLE jobs ADD COLUMN trigger TEXT;',
  // 4: a job remembers the version of its agent; one row for every attempt at a job (docs/adr/0017).
  //    A run with no outcome yet is open. A run that never took the job (did not run) has no attempt number.
  `ALTER TABLE jobs ADD COLUMN agent_version INTEGER;
   CREATE TABLE runs (
     id INTEGER PRIMARY KEY, job_id INTEGER NOT NULL REFERENCES jobs(id), attempt INTEGER,
     agent TEXT NOT NULL, agent_version INTEGER, worker TEXT, started INTEGER NOT NULL, ended INTEGER,
     outcome TEXT, reason TEXT, result_json TEXT, checked_json TEXT, error TEXT, cost_usd REAL);
   CREATE UNIQUE INDEX runs_job_attempt ON runs(job_id, attempt) WHERE attempt IS NOT NULL;
   CREATE INDEX runs_job ON runs(job_id);`,
  // 5: a job knows the project it belongs to, the job it grew out of, and whose work it is
  //    about (the maker: the one agent who may not be given the check of it) (docs/adr/0022).
  `ALTER TABLE jobs ADD COLUMN project TEXT;
   ALTER TABLE jobs ADD COLUMN parent_job INTEGER;
   ALTER TABLE jobs ADD COLUMN maker TEXT;`,
  // 6: questions for the owner. One row per thing asked; the key holds it to one, however often
  //    the same thing is noticed. Answering them is slice 6 (docs/adr/0023).
  `CREATE TABLE questions (
     id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, key TEXT NOT NULL UNIQUE, job_id INTEGER, agent TEXT,
     text TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open');`,
  // 7: the archive: what the town remembers (docs/adr/0028). One row per note, stamped with who
  //    wrote it, for which job and when. A note is never rewritten and never deleted: tidying
  //    moves it to the archive (status), and a new standing note takes the place of the old one.
  `CREATE TABLE notes (
     id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, scope TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'note',
     author TEXT NOT NULL, job_id INTEGER, text TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'live', moved_ts INTEGER);
   CREATE INDEX notes_scope ON notes(scope, status, id);`,
  // 8: a note may say where it was brought in from (a file of an older memory), so that what was
  //    brought in can be found and taken back as one set (docs/adr/0029).
  'ALTER TABLE notes ADD COLUMN source TEXT;',
  // 9: a question can be answered (docs/adr/0030). It carries its ready answers, the answer the
  //    owner gave and when, what kind it is ("yes": a job waits on it; "info": nothing waits), and
  //    how often he was reminded of it.
  `ALTER TABLE questions ADD COLUMN kind TEXT NOT NULL DEFAULT 'info';
   ALTER TABLE questions ADD COLUMN answers_json TEXT;
   ALTER TABLE questions ADD COLUMN answer TEXT;
   ALTER TABLE questions ADD COLUMN answered_ts INTEGER;
   ALTER TABLE questions ADD COLUMN reminders INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE questions ADD COLUMN last_reminder_ts INTEGER;`,
  // 10: the letterbox (docs/adr/0034): how far down the timeline the words for the owner were
  //     already written out as letters. One row, so a word is written once.
  'CREATE TABLE letterbox (id INTEGER PRIMARY KEY CHECK (id = 1), last_line INTEGER NOT NULL DEFAULT 0);',
  // 11: awake or dormant (docs/adr/0036): who is the town's one waker now, until when its hold
  //     counts, and how many arrivals knocked while it was at work. One row.
  'CREATE TABLE awake (id INTEGER PRIMARY KEY CHECK (id = 1), holder TEXT, since INTEGER, lease_until INTEGER, knocks INTEGER NOT NULL DEFAULT 0);',
  // 12: what was read of the owner's own Claude limits, and how far each measured run moved them
  //     (docs/adr/0050). Numbers of Claude's own, about the whole plan; never a charge.
  `CREATE TABLE usage_log (
     id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, source TEXT NOT NULL, run_id INTEGER, kind TEXT,
     session_pct REAL, session_resets INTEGER, week_pct REAL, week_resets INTEGER,
     delta_session REAL, delta_week REAL);`,
];

const DEFAULT_BUSY_MS = 5000;

// Opens the database and brings its tables up to date. ':memory:' is for tests.
// busyMs is how long a write waits for another program's write to end before it gives up.
function openDb(file, { busyMs = DEFAULT_BUSY_MS } = {}) {
  if (!Number.isInteger(busyMs) || busyMs < 0) throw new Error('openDb: busyMs must be a whole number from 0');
  // The folder is made for its owner alone: what is in it is personal.
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA foreign_keys = ON; PRAGMA busy_timeout = ${busyMs};`);
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  migrate(db);
  return db;
}

function migrate(db) {
  const current = db.prepare('PRAGMA user_version').get().user_version;
  if (current > MIGRATIONS.length) {
    throw new Error(`this data file was made by a newer engine (its tables are at step ${current}, this engine knows ${MIGRATIONS.length})`);
  }
  for (let v = current; v < MIGRATIONS.length; v += 1) {
    tx(db, () => {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }
  return db.prepare('PRAGMA user_version').get().user_version;
}

// Runs fn inside BEGIN IMMEDIATE ... COMMIT and takes everything back when fn throws.
// Inside a transaction that is already open, fn simply joins it: the outer one decides.
// IMMEDIATE takes the write lock at the start, so the wait for another writer happens there
// and never in the middle (SQLite's page on transactions, section 2.2).
function tx(db, fn) {
  if (db.isTransaction) return fn();
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

module.exports = { openDb, migrate, tx, SCHEMA_VERSION: MIGRATIONS.length, DEFAULT_BUSY_MS };
