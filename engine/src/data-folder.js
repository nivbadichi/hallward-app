'use strict';
// Where a town's data lives: a private folder, named to every command that needs it
// (docs/adr/0014). It holds what changes every minute: the events, the jobs, later the runs.
//
// It is never the town's own folder, never inside it or around it, never the folder of the
// agent files, and never inside a code repository: history of every tiny change is noise, and
// the data is personal. There is no default place: a command that is not told where the data
// is does nothing rather than guess.

const fs = require('node:fs');
const path = require('node:path');
const { openDb, DEFAULT_BUSY_MS } = require('./store');

const DATA_FILE = 'hallward.db';
const ENV_NAME = 'HALLWARD_DATA';

const real = (dir) => {
  // Where a folder really is, as far as it exists, so a link does not pass as "outside".
  let existing = path.resolve(dir);
  const rest = [];
  while (!fs.existsSync(existing) && path.dirname(existing) !== existing) {
    rest.unshift(path.basename(existing));
    existing = path.dirname(existing);
  }
  try { return path.join(fs.realpathSync(existing), ...rest); } catch { return path.resolve(dir); }
};

const inside = (parent, child) => {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};

// The folder a command was told to use: the --data word wins over the HALLWARD_DATA setting.
function dataFolderFrom({ flag, env = process.env } = {}) {
  if (typeof flag === 'string' && flag.trim()) return flag;
  const named = env[ENV_NAME];
  return typeof named === 'string' && named.trim() ? named : null;
}

// Why a data folder may not be used, or null when it may.
function dataFolderProblem(townDir, dataDir, outDir = null) {
  if (typeof dataDir !== 'string' || !dataDir.trim()) return 'no data folder was named';
  const town = real(townDir);
  const data = real(dataDir);
  if (inside(town, data)) return 'the data folder may not be the town\'s folder or inside it';
  if (inside(data, town)) return 'the data folder may not hold the town\'s folder';
  if (outDir) {
    const out = real(outDir);
    if (inside(out, data) || inside(data, out)) return 'the data folder and the folder of the agent files must be apart';
  }
  if (fs.existsSync(data) && !fs.statSync(data).isDirectory()) return 'the data path is a file, not a folder';
  for (let dir = data; ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, '.git'))) return `the data folder may not be inside a code repository (${dir})`;
    if (path.dirname(dir) === dir) break;
  }
  return null;
}

// Opens the town's data file in its folder, making the folder when it is not there yet.
function openData(dataDir, { busyMs = DEFAULT_BUSY_MS } = {}) {
  return openDb(path.join(path.resolve(dataDir), DATA_FILE), { busyMs });
}

// Holds the town for one piece of work, so that two programs never change it at the same
// moment. The hold is the data file's own write lock: it is let go when the work ends, and
// also when the program dies, so no lock is ever left behind (docs/adr/0010, 0014).
// Returns { busy: true } when another program holds the town for longer than busyMs.
function withTownHeld(dataDir, work, { busyMs = DEFAULT_BUSY_MS } = {}) {
  let db;
  try {
    db = openData(dataDir, { busyMs });
    db.exec('BEGIN IMMEDIATE');
  } catch (error) {
    if (db) db.close();
    if (isBusy(error)) return { busy: true };
    throw error;
  }
  try {
    const result = work(db);
    db.exec('COMMIT');
    return { busy: false, result };
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  } finally {
    db.close();
  }
}

function isBusy(error) {
  return Boolean(error) && (error.errcode === 5 || error.errcode === 6 || /database is locked|SQLITE_BUSY/i.test(String(error.message)));
}

module.exports = { dataFolderFrom, dataFolderProblem, openData, withTownHeld, isBusy, DATA_FILE, ENV_NAME };
