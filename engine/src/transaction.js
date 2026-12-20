'use strict';
// All or nothing, for a set of files in more than one folder.
//
// One operation on a town changes several files together: a record, perhaps a face file, a kept
// version, the compiled agent files in another folder, and one line of the change log. If the
// program stops in the middle, the town must be either fully as it was or fully changed.
//
// The method is the rollback journal (SQLite's own, read from its page; docs/adr/0010):
//   1. Before anything is touched, the original bytes of every file about to change are written
//      to one file inside the town: operation-in-progress.json. It is written whole under another
//      name and moved into place, so it either exists complete or does not exist.
//   2. The changes are made, each new file written whole under another name and moved into place.
//   3. The line is added to the change log.
//   4. The journal is removed. That one act is the moment the operation counts as done.
// While the journal exists the town is "interrupted": nothing may read it as a town until
// recover() has put every file back from the journal. Putting back can itself be cut short and
// started again any number of times; it ends by removing the journal.

const fs = require('node:fs');
const path = require('node:path');

const JOURNAL = 'operation-in-progress.json';
const DRAFT = '.writing';

// Thrown by a test's `interrupt` to stand in for the program being stopped at that step:
// nothing is tidied, exactly as when a real program is killed.
class Killed extends Error {
  constructor(step) {
    super(`stopped before: ${step}`);
    this.killed = true;
  }
}

const journalPath = (townDir) => path.join(path.resolve(townDir), JOURNAL);

function isInterrupted(townDir) {
  return fs.existsSync(journalPath(townDir));
}

function writeWhole(file, bytes) {
  const fd = fs.openSync(file, 'w');
  try {
    fs.writeSync(fd, bytes);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

const bytesOrNull = (file) => {
  try {
    return fs.readFileSync(file);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
};

// The folders that do not exist yet on the way to these files, shallowest first.
function missingFolders(files) {
  const missing = new Set();
  for (const file of files) {
    let dir = path.dirname(file);
    const chain = [];
    while (!fs.existsSync(dir) && path.dirname(dir) !== dir) {
      chain.push(dir);
      dir = path.dirname(dir);
    }
    for (const one of chain) missing.add(one);
  }
  return [...missing].sort((a, b) => a.length - b.length);
}

// Carries out one set of changes, all or nothing.
//   writes   [{ file, text }]   absolute paths; each file is replaced or created
//   removes  [file]             absolute paths; each file is removed
//   append   { file, line }     one line added to the end of a file (the change log), or null
//   interrupt(step)             called before every step; only tests pass it
// When a step fails by itself (a folder that may not be written, a full disk), everything is put
// back before the error is passed on. When `interrupt` throws Killed, nothing is put back: that
// is the program being stopped, and recover() is what the next start runs.
function commit(townDir, { writes = [], removes = [], append = null }, { interrupt = () => {} } = {}) {
  const journal = journalPath(townDir);
  if (fs.existsSync(journal)) throw new Error('an earlier operation was cut short; recover the town first');

  const touched = [...writes.map((w) => w.file), ...removes];
  if (new Set(touched).size !== touched.length) throw new Error('one operation may not change the same file twice');

  const record = {
    note: 'An operation on this town was cut short. Run: hallward recover <town folder>. Do not edit by hand.',
    files: touched.map((file) => {
      const bytes = bytesOrNull(file);
      return { file, before: bytes === null ? null : bytes.toString('base64') };
    }),
    folders: missingFolders([...writes.map((w) => w.file), ...(append ? [append.file] : [])]),
    log: append ? { file: append.file, size: fs.existsSync(append.file) ? fs.statSync(append.file).size : null } : null,
  };

  try {
    interrupt('write the journal under another name');
    writeWhole(journal + DRAFT, JSON.stringify(record));
    interrupt('move the journal into place');
    fs.renameSync(journal + DRAFT, journal);

    for (const file of removes) {
      interrupt(`remove ${path.basename(file)}`);
      fs.rmSync(file, { force: true });
    }
    for (const { file, text } of writes) {
      interrupt(`write ${path.basename(file)} under another name`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      writeWhole(file + DRAFT, text);
      interrupt(`move ${path.basename(file)} into place`);
      fs.renameSync(file + DRAFT, file);
    }
    if (append) {
      interrupt('add the line to the change log');
      fs.mkdirSync(path.dirname(append.file), { recursive: true });
      const fd = fs.openSync(append.file, 'a');
      try {
        fs.writeSync(fd, append.line);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
    }
    interrupt('remove the journal: the operation is done');
    fs.rmSync(journal);
  } catch (error) {
    if (!error.killed) recover(townDir);
    throw error;
  }
}

// Puts a town back to how it was before an operation that was cut short. Safe to run at any
// time and any number of times. Returns true when there was something to put back.
function recover(townDir) {
  const journal = journalPath(townDir);
  // A journal still under its other name was never moved into place: nothing had been touched.
  fs.rmSync(journal + DRAFT, { force: true });
  if (!fs.existsSync(journal)) return false;

  const record = JSON.parse(fs.readFileSync(journal, 'utf8'));
  for (const { file, before } of record.files) {
    fs.rmSync(file + DRAFT, { force: true });
    if (before === null) {
      fs.rmSync(file, { force: true });
    } else {
      const bytes = Buffer.from(before, 'base64');
      const now = bytesOrNull(file);
      if (now === null || !now.equals(bytes)) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        writeWhole(file, bytes);
      }
    }
  }
  if (record.log) {
    if (record.log.size === null) fs.rmSync(record.log.file, { force: true });
    else if (fs.existsSync(record.log.file)) fs.truncateSync(record.log.file, record.log.size);
  }
  // Folders the operation made go last and deepest first, and only when nothing is left in them.
  for (const dir of [...record.folders].reverse()) {
    try {
      fs.rmdirSync(dir);
    } catch (error) {
      if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error;
    }
  }
  fs.rmSync(journal);
  return true;
}

module.exports = { commit, recover, isInterrupted, Killed, JOURNAL };
