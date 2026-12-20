'use strict';
// The archive: what the town remembers, kept by scope (docs/adr/0028).
//
// A scope is one of:  owner   town   district:<id>   agent:<id>   project:<name>
// An agent's record says which scopes it reads and which it writes. In a record the word
// "project" stands for the project of the job the agent is doing, and for no other project.
// The engine decides every read and every write from the record as it is now; an agent is never
// handed a scope its record does not give it, and cannot name its way into one.
//
// Two kinds of note:
//   note       added, stamped with its author, its job and the time, never rewritten
//   standing   the one short note of a scope that is always handed to whoever may read the
//              scope; it has a size limit, and a new one takes the place of the old one, which
//              is kept
// Nothing is ever deleted. Tidying moves the oldest notes of a scope to the archive, where a
// search still finds them.
//
// The notes live in the town's data, which no run can read (docs/adr/0027): an agent sees a note
// only when the engine hands it over.

const { isPlainObject } = require('./record');

const NOTE_MAX_BYTES = 16 * 1024;
const DEFAULT_STANDING_MAX_BYTES = 4096;
// How many live notes a scope keeps before the oldest are moved to the archive.
const DEFAULT_KEEP_LIVE = 50;
const OWNER = 'owner';
const SCOPE = /^(owner|town|district:[a-z0-9][a-z0-9_-]*|agent:[a-z0-9][a-z0-9_-]*|project:.{1,200})$/;

const isScope = (scope) => typeof scope === 'string' && SCOPE.test(scope);
const bytes = (text) => Buffer.byteLength(text, 'utf8');
const standingLimit = (town) => (isPlainObject(town.settings.limits) && Number.isInteger(town.settings.limits.standing_note_max_bytes)
  ? town.settings.limits.standing_note_max_bytes : DEFAULT_STANDING_MAX_BYTES);

// The scopes a record gives, with "project" turned into the project of this job (or left out
// when the job has none). field is 'reads' or 'writes'.
function scopesOf(record, field, job) {
  const project = job && job.project ? `project:${job.project}` : null;
  return record[field].map((scope) => (scope === 'project' ? project : scope)).filter((scope) => scope !== null);
}

// Whether somebody may read or write a scope. `who` is the owner, or an agent's record with the job it is doing.
function may(who, field, scope, job) {
  if (who === OWNER) return true;
  return isPlainObject(who) && scopesOf(who, field, job).includes(scope);
}

function createArchive(db, { now = () => Date.now() } = {}) {
  const q = {
    insert: db.prepare('INSERT INTO notes (ts, scope, kind, author, job_id, text, source) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    fromSource: db.prepare("SELECT * FROM notes WHERE source = ? AND status = 'live' ORDER BY id ASC"),
    bySourcePrefix: db.prepare("SELECT * FROM notes WHERE source LIKE ? ESCAPE '!' AND status = 'live' ORDER BY id ASC"),
    standing: db.prepare("SELECT * FROM notes WHERE scope = ? AND kind = 'standing' AND status = 'live' ORDER BY id DESC LIMIT 1"),
    replace: db.prepare("UPDATE notes SET status = 'superseded', moved_ts = ? WHERE scope = ? AND kind = 'standing' AND status = 'live'"),
    live: db.prepare("SELECT * FROM notes WHERE scope = ? AND kind = 'note' AND status = 'live' ORDER BY id DESC"),
    scopes: db.prepare("SELECT DISTINCT scope FROM notes WHERE kind = 'note' AND status = 'live' ORDER BY scope"),
    move: db.prepare("UPDATE notes SET status = 'archived', moved_ts = ? WHERE id = ? AND status = 'live'"),
    line: db.prepare('INSERT INTO timeline (ts, agent, job_id, kind, text) VALUES (?, ?, ?, ?, ?)'),
  };
  const no = (reason) => ({ ok: false, reason });
  const nameOf = (who) => (who === OWNER ? OWNER : who.id);
  // Only the owner brings notes in from elsewhere; an agent cannot give a note a source.
  const sourceOf = (who, source) => (who === OWNER && typeof source === 'string' && source ? source : null);

  // Adds a note. Returns { ok: true, id } or { ok: false, reason }.
  function write({ who, job = null, scope, text, source = null }) {
    if (!isScope(scope)) return no(`"${String(scope)}" is not a scope (owner, town, district:<id>, agent:<id>, project:<name>)`);
    // Whether it may is asked first: somebody who may not write here learns nothing else.
    if (!may(who, 'writes', scope, job)) return no(`${nameOf(who)} may not write to ${scope}`);
    if (typeof text !== 'string' || !text.trim()) return no('a note says something');
    if (bytes(text) > NOTE_MAX_BYTES) return no(`a note may be at most ${NOTE_MAX_BYTES} bytes; this is ${bytes(text)}`);
    const made = q.insert.run(now(), scope, 'note', nameOf(who), job ? job.id : null, text, sourceOf(who, source));
    return { ok: true, id: Number(made.lastInsertRowid) };
  }

  // Sets the standing note of a scope. The old one is kept, as superseded.
  function setStanding({ who, job = null, scope, text, town, source = null }) {
    if (!isScope(scope)) return no(`"${String(scope)}" is not a scope (owner, town, district:<id>, agent:<id>, project:<name>)`);
    if (!may(who, 'writes', scope, job)) return no(`${nameOf(who)} may not write to ${scope}`);
    if (typeof text !== 'string' || !text.trim()) return no('a standing note says something');
    const limit = standingLimit(town);
    if (bytes(text) > limit) return no(`the standing note of a scope may be at most ${limit} bytes, because it is handed over with every job; this is ${bytes(text)}. Say it shorter, and keep the rest as ordinary notes`);
    const t = now();
    db.exec('SAVEPOINT standing');
    try {
      q.replace.run(t, scope);
      const made = q.insert.run(t, scope, 'standing', nameOf(who), job ? job.id : null, text, sourceOf(who, source));
      db.exec('RELEASE standing');
      return { ok: true, id: Number(made.lastInsertRowid) };
    } catch (error) {
      db.exec('ROLLBACK TO standing; RELEASE standing');
      throw error;
    }
  }

  // What is always handed to an agent with a job: the standing note of every scope it may read,
  // in the order its record lists them. Scopes with no standing note are left out.
  function standingFor({ who, job = null }) {
    const scopes = who === OWNER ? [] : scopesOf(who, 'reads', job);
    return scopes.map((scope) => q.standing.get(scope)).filter(Boolean).map((n) => ({ scope: n.scope, text: n.text, author: n.author, ts: n.ts }));
  }

  // Looks for notes. Only in scopes the asker may read; asking for a scope it may not read is
  // refused, never answered with "nothing found". Every word must be in the note. Archived
  // notes are found too, and say that they are archived.
  // Returns { ok: true, notes } or { ok: false, reason }.
  function search({ who, job = null, words = '', scope = null, limit = 20 }) {
    if (scope !== null && !isScope(scope)) return no(`"${String(scope)}" is not a scope (owner, town, district:<id>, agent:<id>, project:<name>)`);
    if (scope !== null && !may(who, 'reads', scope, job)) return no(`${nameOf(who)} may not read ${scope}`);
    const wanted = String(words).toLowerCase().split(/\s+/).filter(Boolean).slice(0, 12);
    const many = Math.min(Math.max(Number.isInteger(limit) ? limit : 20, 1), 200);
    let rows;
    if (scope !== null) rows = db.prepare("SELECT * FROM notes WHERE scope = ? AND status != 'superseded' ORDER BY id DESC").all(scope);
    else if (who === OWNER) rows = db.prepare("SELECT * FROM notes WHERE status != 'superseded' ORDER BY id DESC").all();
    else {
      const scopes = scopesOf(who, 'reads', job);
      rows = scopes.length ? db.prepare(`SELECT * FROM notes WHERE status != 'superseded' AND scope IN (${scopes.map(() => '?').join(', ')}) ORDER BY id DESC`).all(...scopes) : [];
    }
    const found = rows.filter((n) => wanted.every((word) => n.text.toLowerCase().includes(word))).slice(0, many);
    return { ok: true, notes: found.map((n) => ({ id: n.id, scope: n.scope, kind: n.kind, author: n.author, job: n.job_id, ts: n.ts, text: n.text, archived: n.status === 'archived' })) };
  }

  // Tidies: in every scope the newest `keep` notes stay live, and the older ones are moved to
  // the archive. Nothing is deleted and no word is changed. Returns { moved: [{ scope, id }] }.
  function tidy({ keep = DEFAULT_KEEP_LIVE } = {}) {
    if (!Number.isInteger(keep) || keep < 0) throw new Error('tidy: how many notes a scope keeps is a whole number from 0');
    const t = now();
    const moved = [];
    for (const { scope } of q.scopes.all()) {
      for (const note of q.live.all(scope).slice(keep)) {
        if (q.move.run(t, note.id).changes === 1) moved.push({ scope, id: note.id });
      }
    }
    if (moved.length) q.line.run(t, null, null, 'tidy', `${moved.length} note(s) were moved to the archive; nothing was deleted`);
    return { moved };
  }

  // The live notes that were brought in from one source, or from every source whose name starts
  // with `prefix` (docs/adr/0029).
  const likeOf = (prefix) => `${String(prefix).replace(/[!%_]/g, '!$&')}%`;
  const broughtIn = ({ source = null, prefix = null }) => (source !== null ? q.fromSource.all(source) : q.bySourcePrefix.all(likeOf(prefix)));

  // Takes back what was brought in: those notes are moved to the archive, a standing note among
  // them included. Nothing is deleted; a search still finds them, marked as archived.
  // Returns { moved: [{ scope, id, source }] }.
  function takeBack({ source = null, prefix = null }) {
    if (source === null && (typeof prefix !== 'string' || !prefix)) throw new Error('takeBack: name the source, or the start of its name');
    const t = now();
    const moved = [];
    for (const note of broughtIn({ source, prefix })) {
      if (q.move.run(t, note.id).changes === 1) moved.push({ scope: note.scope, id: note.id, source: note.source });
    }
    if (moved.length) q.line.run(t, null, null, 'taken_back', `${moved.length} note(s) that had been brought in were moved to the archive; nothing was deleted`);
    return { moved };
  }

  return { write, setStanding, standingFor, search, tidy, broughtIn, takeBack };
}

module.exports = { createArchive, isScope, scopesOf, may, OWNER, NOTE_MAX_BYTES, DEFAULT_STANDING_MAX_BYTES, DEFAULT_KEEP_LIVE };
