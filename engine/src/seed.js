'use strict';
// Seeding: bringing notes of an older memory into the town's archive (docs/adr/0029).
//
//   seed({ db, town, sourceDir, list, now, look })
//
// The owner decides what comes in. He gives a list, one line per file he approved:
//   { file, scope, standing, leave_out }
//     file       a file under the source folder
//     scope      the place its text becomes a note in
//     standing   true when it is to be that place's standing note
//     leave_out  patterns (regular expressions); every match is replaced by "[left out]"
//                before anything is kept, so a private address or number never enters the archive
// It is all or nothing: one line that cannot be brought in, and nothing is.
// Each note says where it came from, in its first line and in its `source`, so that what was
// brought in can be found and taken back as one set. Bringing the same file in twice does
// nothing the second time. The source folder is only read: no file in it is changed.
// With look: true nothing is written; the texts that would be kept are given back to be read.

const fs = require('node:fs');
const path = require('node:path');
const { createArchive, isScope, OWNER } = require('./archive');
const { isPlainObject } = require('./record');

const SOURCE_PREFIX = 'seed:';
const LEFT_OUT = '[left out]';
const LIST_KEYS = ['file', 'scope', 'standing', 'leave_out'];

// What is wrong with the owner's list, or null.
function listProblem(list) {
  if (!Array.isArray(list) || !list.length) return 'the list names at least one file';
  const seen = new Set();
  for (const [i, line] of list.entries()) {
    const where = `line ${i + 1} of the list`;
    if (!isPlainObject(line)) return `${where} is not a line of the list`;
    const unknown = Object.keys(line).filter((key) => !LIST_KEYS.includes(key));
    if (unknown.length) return `${where} holds "${unknown[0]}", which is not known (file, scope, standing, leave_out)`;
    if (typeof line.file !== 'string' || !line.file.trim()) return `${where} names no file`;
    if (!isScope(line.scope)) return `${where} (${line.file}): "${String(line.scope)}" is not a scope (owner, town, district:<id>, agent:<id>, project:<name>)`;
    if (line.standing !== undefined && typeof line.standing !== 'boolean') return `${where} (${line.file}): standing is true or false`;
    if (line.leave_out !== undefined) {
      if (!Array.isArray(line.leave_out) || !line.leave_out.every((p) => typeof p === 'string' && p)) return `${where} (${line.file}): leave_out is a list of patterns`;
      for (const pattern of line.leave_out) {
        try { new RegExp(pattern, 'giu'); } catch { return `${where} (${line.file}): "${pattern}" is not a pattern that can be read`; }
      }
    }
    if (seen.has(line.file)) return `${where}: ${line.file} is on the list twice`;
    seen.add(line.file);
  }
  return null;
}

// The scope must be a real place of this town: a district or an agent it has.
function placeProblem(town, scope) {
  const [kind, name] = scope.split(':');
  if (kind === 'district' && !town.districts.some((d) => d.id === name)) return `this town has no district "${name}"`;
  if (kind === 'agent' && !town.agents.some((entry) => isPlainObject(entry.record) && entry.record.id === name)) return `this town has no agent "${name}"`;
  return null;
}

// The text of one file as it would be kept: the private parts left out, and a first line that
// says where it came from. Returns { text, leftOut: how many pieces were left out }.
function prepared(raw, line) {
  let leftOut = 0;
  let text = raw.replace(/^﻿/, '').replace(/\r\n/g, '\n');
  for (const pattern of line.leave_out || []) {
    text = text.replace(new RegExp(pattern, 'giu'), () => { leftOut += 1; return LEFT_OUT; });
  }
  return { text: `[Brought in from the older memory: ${line.file}]\n${text.trim()}\n`, leftOut };
}

function seed({ db, town, sourceDir, list, now, look = false }) {
  const refused = (reasons) => ({ ok: false, refused: reasons });
  const wrong = listProblem(list);
  if (wrong) return refused([wrong]);
  const root = fs.realpathSync(sourceDir);
  const archive = createArchive(db, { now });
  const reasons = [];
  const ready = [];
  const skipped = [];

  for (const line of list) {
    const full = path.resolve(root, line.file);
    // A file is named under the source folder, and nowhere else.
    let real = null;
    try { real = fs.realpathSync(full); } catch { /* not there */ }
    if (real === null || !fs.statSync(real).isFile()) { reasons.push(`${line.file}: there is no such file in the source folder`); continue; }
    if (real !== root && !real.startsWith(root + path.sep)) { reasons.push(`${line.file}: it is not inside the source folder`); continue; }
    const place = placeProblem(town, line.scope);
    if (place) { reasons.push(`${line.file}: ${place}`); continue; }
    const source = `${SOURCE_PREFIX}${line.file}`;
    if (archive.broughtIn({ source }).length) { skipped.push({ file: line.file, scope: line.scope, why: 'already brought in' }); continue; }
    const { text, leftOut } = prepared(fs.readFileSync(real, 'utf8'), line);
    ready.push({ line, source, text, leftOut });
  }
  if (reasons.length) return refused(reasons);
  if (look) {
    return { ok: true, look: true, would: ready.map((r) => ({ file: r.line.file, scope: r.line.scope, standing: r.line.standing === true, leftOut: r.leftOut, bytes: Buffer.byteLength(r.text, 'utf8'), text: r.text })), skipped };
  }

  // All or nothing: one note the archive refuses, and none is kept.
  db.exec('SAVEPOINT seeding');
  const seeded = [];
  try {
    for (const r of ready) {
      const kept = r.line.standing === true
        ? archive.setStanding({ who: OWNER, scope: r.line.scope, text: r.text, town, source: r.source })
        : archive.write({ who: OWNER, scope: r.line.scope, text: r.text, source: r.source });
      if (!kept.ok) reasons.push(`${r.line.file}: ${kept.reason}`);
      else seeded.push({ file: r.line.file, scope: r.line.scope, id: kept.id, standing: r.line.standing === true, leftOut: r.leftOut });
    }
    if (reasons.length) {
      db.exec('ROLLBACK TO seeding; RELEASE seeding');
      return refused(reasons);
    }
    if (seeded.length) {
      db.prepare('INSERT INTO timeline (ts, agent, job_id, kind, text) VALUES (?, ?, ?, ?, ?)').run(now(), null, null, 'seeded',
        `${seeded.length} note(s) were brought in from an older memory by the owner; ${seeded.reduce((sum, s) => sum + s.leftOut, 0)} private piece(s) were left out`);
    }
    db.exec('RELEASE seeding');
  } catch (error) {
    db.exec('ROLLBACK TO seeding; RELEASE seeding');
    throw error;
  }
  return { ok: true, seeded, skipped };
}

module.exports = { seed, listProblem, prepared, SOURCE_PREFIX, LEFT_OUT };
