'use strict';
// The archive: what the town remembers, by scope. An agent reads and writes only what its
// record gives it; a standing note has a size limit; a note is stamped and never rewritten;
// tidying moves and never deletes.
// The stand-in is a function inside this program: no Claude and no other program is started.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createArchive, isScope, scopesOf, may, OWNER, NOTE_MAX_BYTES, DEFAULT_STANDING_MAX_BYTES } = require('../src/archive');
const { startNext } = require('../src/worker');
const { standIn } = require('../src/stand-in');
const { takeEvent } = require('../src/events');
const { openData } = require('../src/data-folder');
const { openDb } = require('../src/store');
const { jobCard, readAsked, NOTE_MARK, HAND_OVER_MARK } = require('../src/body-claude');
const { NOW, sampleTown, recordOf, townWithFiles, operateOn, everything, run } = require('./helpers');

const START = Date.parse(NOW);
const must = (result) => {
  assert.equal(result.ok, true, JSON.stringify(result.refused || result.reason || result));
  return result;
};
// An archive on a data file in memory, with a clock the test moves.
function memoryOf() {
  const db = openDb(':memory:');
  let at = START;
  const archive = createArchive(db, { now: () => at });
  return { db, archive, tick: (ms = 1000) => { at += ms; return at; } };
}
const all = (db) => db.prepare('SELECT * FROM notes ORDER BY id').all();

// ---------- the plan's proof ----------

test('an agent asking for another agent\'s notes is refused, and is never handed them', () => {
  const { db, archive } = memoryOf();
  const town = sampleTown();
  const prudence = recordOf(town, 'prudence');
  const nigel = recordOf(town, 'nigel');
  must(archive.write({ who: nigel, scope: 'agent:nigel', text: 'The build breaks when the tests run on Windows.' }));
  must(archive.write({ who: prudence, scope: 'agent:prudence', text: 'The owner likes his week planned on Sunday.' }));
  must(archive.setStanding({ who: OWNER, scope: 'agent:nigel', text: 'Nigel keeps the code.', town }));

  assert.deepEqual(archive.search({ who: prudence, scope: 'agent:nigel' }), { ok: false, reason: 'prudence may not read agent:nigel' });
  assert.deepEqual(archive.write({ who: prudence, scope: 'agent:nigel', text: 'x' }), { ok: false, reason: 'prudence may not write to agent:nigel' });
  assert.deepEqual(archive.setStanding({ who: prudence, scope: 'agent:nigel', text: 'x', town }), { ok: false, reason: 'prudence may not write to agent:nigel' });
  // Asking for nothing in particular gives her own scopes and none of his.
  const hers = must(archive.search({ who: prudence, words: '' })).notes;
  assert.deepEqual(hers.map((n) => n.scope), ['agent:prudence']);
  assert.deepEqual(must(archive.search({ who: prudence, words: 'build breaks' })).notes, []);
  assert.deepEqual(archive.standingFor({ who: prudence }), []);
  assert.deepEqual(archive.standingFor({ who: nigel }).map((n) => n.scope), ['agent:nigel']);
  // The owner reads everything.
  assert.equal(must(archive.search({ who: OWNER })).notes.length, 3);
  assert.equal(all(db).length, 3);
});

test('a standing note over the limit is refused, and the one in place stays', () => {
  const { db, archive } = memoryOf();
  const town = sampleTown();
  const fits = 'a'.repeat(DEFAULT_STANDING_MAX_BYTES);
  must(archive.setStanding({ who: OWNER, scope: 'town', text: fits, town }));
  const over = archive.setStanding({ who: OWNER, scope: 'town', text: `${fits}b`, town });
  assert.equal(over.ok, false);
  assert.match(over.reason, /^the standing note of a scope may be at most 4096 bytes, because it is handed over with every job; this is 4097\./);
  assert.equal(archive.setStanding({ who: OWNER, scope: 'town', text: 'é'.repeat(2049), town }).ok, false, 'the limit is counted in bytes, not letters');
  assert.deepEqual(all(db).map((n) => [n.kind, n.status, n.text.length]), [['standing', 'live', 4096]]);

  // The town may set its own limit.
  town.settings = { ...town.settings, limits: { ...town.settings.limits, standing_note_max_bytes: 20 } };
  assert.match(archive.setStanding({ who: OWNER, scope: 'town', text: 'x'.repeat(21), town }).reason, /at most 20 bytes/);
  assert.equal(archive.setStanding({ who: OWNER, scope: 'town', text: 'x'.repeat(20), town }).ok, true);
});

test('a tidied note is found in the archive: tidying moves the oldest notes and deletes nothing', () => {
  const { db, archive, tick } = memoryOf();
  const town = sampleTown();
  for (let n = 1; n <= 5; n += 1) { must(archive.write({ who: OWNER, scope: 'town', text: `Town lesson number ${n}.` })); tick(); }
  must(archive.write({ who: OWNER, scope: 'owner', text: 'He reads replies cold.' }));
  must(archive.setStanding({ who: OWNER, scope: 'town', text: 'The town in short.', town }));
  const before = all(db).map((n) => [n.id, n.text]);

  const tidied = archive.tidy({ keep: 2 });
  assert.deepEqual(tidied.moved, [{ scope: 'town', id: 3 }, { scope: 'town', id: 2 }, { scope: 'town', id: 1 }]);
  assert.deepEqual(all(db).map((n) => [n.id, n.text]), before, 'no note is deleted and no word is changed');
  assert.deepEqual(all(db).filter((n) => n.status === 'archived').map((n) => n.id), [1, 2, 3]);

  const found = must(archive.search({ who: OWNER, words: 'lesson number 1' })).notes;
  assert.deepEqual(found.map((n) => [n.id, n.archived]), [[1, true]]);
  assert.deepEqual(must(archive.search({ who: OWNER, scope: 'town', words: 'lesson' })).notes.map((n) => [n.id, n.archived]), [[5, false], [4, false], [3, true], [2, true], [1, true]]);
  assert.deepEqual(archive.standingFor({ who: recordOf(town, 'douglas') }).map((n) => n.text), ['The town in short.'], 'a standing note is never tidied away');
  assert.deepEqual(archive.tidy({ keep: 2 }).moved, [], 'a second tidy finds nothing to move');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM timeline WHERE kind = 'tidy'").get().n, 1);
});

// ---------- scopes ----------

test('what a record lets an agent read and write: "project" is the project of its job, and no other', () => {
  const town = sampleTown();
  const prudence = recordOf(town, 'prudence');
  assert.deepEqual(scopesOf(prudence, 'reads', { project: 'owner:guide' }), ['owner', 'town', 'district:planning', 'agent:prudence', 'project:owner:guide']);
  assert.deepEqual(scopesOf(prudence, 'writes', { project: 'owner:guide' }), ['agent:prudence', 'project:owner:guide']);
  assert.deepEqual(scopesOf(prudence, 'writes', null), ['agent:prudence'], 'with no job, no project');
  assert.equal(may(prudence, 'reads', 'project:owner:guide', { project: 'owner:guide' }), true);
  assert.equal(may(prudence, 'reads', 'project:owner:other', { project: 'owner:guide' }), false);
  assert.equal(may(prudence, 'writes', 'owner', { project: 'owner:guide' }), false, 'she reads the owner\'s scope and may not write to it');
  assert.equal(may(prudence, 'reads', 'district:code', null), false);
  assert.equal(may(OWNER, 'writes', 'agent:nigel', null), true);
  assert.equal(may(null, 'reads', 'town', null), false);

  for (const scope of ['owner', 'town', 'district:planning', 'agent:prudence', 'project:owner:guide']) assert.equal(isScope(scope), true, scope);
  for (const scope of ['project', 'everything', 'agent:', 'district:Planning!', '', null, 'town:x']) assert.equal(isScope(scope), false, String(scope));

  const { archive } = memoryOf();
  must(archive.write({ who: prudence, job: { id: 7, project: 'owner:guide' }, scope: 'project:owner:guide', text: 'The guide is one page.' }));
  assert.equal(archive.write({ who: prudence, job: { id: 8, project: 'owner:other' }, scope: 'project:owner:guide', text: 'x' }).ok, false);
  assert.equal(archive.search({ who: prudence, job: { id: 8, project: 'owner:other' }, scope: 'project:owner:guide' }).ok, false);
  assert.equal(must(archive.search({ who: prudence, job: { id: 9, project: 'owner:guide' }, words: 'one page' })).notes.length, 1);
});

test('a note is stamped with who wrote it, for which job and when, and is never rewritten', () => {
  const { db, archive, tick } = memoryOf();
  const town = sampleTown();
  const prudence = recordOf(town, 'prudence');
  const first = must(archive.write({ who: prudence, job: { id: 12, project: 'mail:m1' }, scope: 'agent:prudence', text: 'Mail from the bank needs a reply within a week.' }));
  tick(5000);
  must(archive.setStanding({ who: prudence, job: { id: 13, project: null }, scope: 'agent:prudence', text: 'First.', town }));
  tick(5000);
  must(archive.setStanding({ who: OWNER, scope: 'agent:prudence', text: 'Second.', town }));
  assert.deepEqual(all(db).map((n) => [n.id, n.ts - START, n.scope, n.kind, n.author, n.job_id, n.status]), [
    [first.id, 0, 'agent:prudence', 'note', 'prudence', 12, 'live'],
    [2, 5000, 'agent:prudence', 'standing', 'prudence', 13, 'superseded'],
    [3, 10000, 'agent:prudence', 'standing', 'owner', null, 'live'],
  ]);
  assert.deepEqual(archive.standingFor({ who: prudence }).map((n) => [n.scope, n.text, n.author]), [['agent:prudence', 'Second.', 'owner']]);
  assert.deepEqual(must(archive.search({ who: OWNER, scope: 'agent:prudence' })).notes.map((n) => n.id), [3, 1], 'the standing note that was replaced is kept, and is not shown as what stands');

  // What is refused, and why.
  assert.match(archive.write({ who: OWNER, scope: 'nowhere', text: 'x' }).reason, /is not a scope/);
  assert.equal(archive.write({ who: OWNER, scope: 'town', text: '   ' }).reason, 'a note says something');
  assert.match(archive.write({ who: OWNER, scope: 'town', text: 'x'.repeat(NOTE_MAX_BYTES + 1) }).reason, /a note may be at most 16384 bytes/);
  assert.equal(archive.setStanding({ who: OWNER, scope: 'town', text: '', town }).reason, 'a standing note says something');
  assert.match(archive.search({ who: OWNER, scope: 'project' }).reason, /is not a scope/);
  assert.equal(all(db).length, 3, 'a refused note leaves nothing behind');
});

test('search: every word must be in the note, capitals do not matter, and only readable scopes are looked in', () => {
  const { archive, tick } = memoryOf();
  const town = sampleTown();
  const rupert = recordOf(town, 'rupert');
  must(archive.write({ who: OWNER, scope: 'town', text: 'The Server costs thirteen dollars a month.' })); tick();
  must(archive.write({ who: OWNER, scope: 'district:money', text: 'The server credit runs out in January.' })); tick();
  must(archive.write({ who: OWNER, scope: 'district:code', text: 'The server runs the engine in a container.' }));
  const found = (words) => must(archive.search({ who: rupert, words })).notes.map((n) => n.scope);
  assert.deepEqual(found('server'), ['district:money', 'town'], 'newest first, and nothing of the code district');
  assert.deepEqual(found('SERVER dollars'), ['town']);
  assert.deepEqual(found('server engine'), []);
  assert.equal(must(archive.search({ who: OWNER, words: 'server', limit: 1 })).notes.length, 1);
});

// ---------- through the worker ----------

function workingTown(t) {
  const place = townWithFiles(t);
  for (const [scope, id, amount] of [['town', null, 10], ['district', 'planning', 4], ['agent', 'prudence', 2]]) must(operateOn(place, 'budget', { scope, id, amount }));
  must(operateOn(place, 'open', {}));
  return place;
}
const mail = (place, key) => must(takeEvent({ townDir: place.dir, dataDir: place.data, event: { source: 'mail', type: 'new', key, payload: { id: key } }, now: NOW })).jobs[0];
const withArchive = (place, fn) => {
  const db = openData(place.data);
  try { return fn(createArchive(db, { now: () => START }), db); } finally { db.close(); }
};

test('an agent is handed the standing notes of its own scopes with its job, and the notes it asks to keep are judged and written with the run', async (t) => {
  const place = workingTown(t);
  const town = sampleTown();
  withArchive(place, (archive) => {
    must(archive.setStanding({ who: OWNER, scope: 'owner', text: 'He reads a reply cold.', town }));
    must(archive.setStanding({ who: OWNER, scope: 'district:planning', text: 'Weeks run Sunday to Saturday.', town }));
    must(archive.setStanding({ who: OWNER, scope: 'district:code', text: 'Never run the tests on Windows.', town }));
    must(archive.setStanding({ who: OWNER, scope: 'agent:nigel', text: 'Nigel\'s own.', town }));
  });
  mail(place, 'm1');
  const before = everything(place);
  const handed = [];
  const body = standIn({
    triage_email: (call) => {
      handed.push({ remembered: call.remembered, writes: call.writes });
      return {
        outcome: 'result', result: {}, checked: ['looked'],
        notes: [
          { scope: 'agent:prudence', text: 'The bank writes on the first of the month.' },
          { scope: 'project', text: 'This mail was a reminder, not a bill.' },
          { scope: 'project', text: 'What this project is about.', standing: true },
          { scope: 'agent:nigel', text: 'Prudence was here.' },
          { scope: 'owner', text: 'She may read this scope and not write to it.' },
          { scope: 'town', text: 'x'.repeat(5000), standing: true },
          'remember this',
        ],
      };
    },
  });
  const result = must(await startNext({ townDir: place.dir, dataDir: place.data, body, now: NOW }));

  assert.deepEqual(handed[0].remembered.map((n) => [n.scope, n.text]), [['owner', 'He reads a reply cold.'], ['district:planning', 'Weeks run Sunday to Saturday.']], 'only her own scopes, in the order of her record');
  assert.deepEqual(handed[0].writes, ['agent:prudence', 'project:mail:m1']);
  assert.deepEqual(result.noted.map((n) => [n.scope, n.standing]), [['agent:prudence', false], ['project:mail:m1', false], ['project:mail:m1', true]]);
  assert.deepEqual(result.refusedNotes, [
    { scope: 'agent:nigel', reason: 'prudence may not write to agent:nigel' },
    { scope: 'owner', reason: 'prudence may not write to owner' },
    { scope: 'town', reason: 'prudence may not write to town' },
    { scope: null, reason: 'a note names its scope and says something' },
  ]);
  withArchive(place, (archive, db) => {
    const hers = db.prepare("SELECT scope, kind, author, job_id FROM notes WHERE author = 'prudence' ORDER BY id").all().map((n) => ({ ...n }));
    assert.deepEqual(hers, [
      { scope: 'agent:prudence', kind: 'note', author: 'prudence', job_id: 1 },
      { scope: 'project:mail:m1', kind: 'note', author: 'prudence', job_id: 1 },
      { scope: 'project:mail:m1', kind: 'standing', author: 'prudence', job_id: 1 },
    ]);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM timeline WHERE kind = 'note_refused'").get().n, 4);
  });
  assert.deepEqual(everything(place), before, 'memory changes no file of the town');

  // The next job of the same agent, in another project, is not handed the first project's note.
  mail(place, 'm2');
  await startNext({ townDir: place.dir, dataDir: place.data, body: standIn({ triage_email: (call) => { handed.push({ remembered: call.remembered, writes: call.writes }); return { outcome: 'nothing', checked: ['looked'] }; } }), now: NOW });
  assert.deepEqual(handed[1].remembered.map((n) => n.scope), ['owner', 'district:planning']);
  assert.deepEqual(handed[1].writes, ['agent:prudence', 'project:mail:m2']);
});

test('a run that failed keeps no note, and at most ten notes of one run are looked at', async (t) => {
  const place = workingTown(t);
  mail(place, 'm1');
  const note = { scope: 'agent:prudence', text: 'A thing learned.' };
  must(await startNext({ townDir: place.dir, dataDir: place.data, body: standIn({ triage_email: { outcome: 'failed', error: 'no', notes: [note] } }), now: NOW }));
  withArchive(place, (archive, db) => assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notes').get().n, 0));
  const later = new Date(START + 61 * 1000).toISOString();
  const result = must(await startNext({ townDir: place.dir, dataDir: place.data, body: standIn({ triage_email: { outcome: 'result', result: {}, checked: ['looked'], notes: Array.from({ length: 12 }, () => note) } }), now: later }));
  assert.equal(result.noted.length, 10);
  withArchive(place, (archive, db) => {
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notes').get().n, 10);
    assert.match(db.prepare("SELECT text FROM timeline WHERE kind = 'note_refused'").get().text, /asked to keep 12 notes; only the first 10 were looked at/);
  });
});

// ---------- the real agent's side ----------

test('a real agent is shown what it may remember and told where it may write; what it asks to keep is read from its last message', () => {
  const base = { agent: { id: 'prudence' }, job: { id: 7, kind: 'triage_email', payload: {}, attempt: 1, project: null }, level: 'alone', tools: ['read'] };
  const plain = jobCard(base);
  assert.ok(!plain.includes(NOTE_MARK) && !plain.includes('remembers'));
  const card = jobCard({ ...base, remembered: [{ scope: 'owner', text: 'He reads a reply cold.', author: 'owner' }], writes: ['agent:prudence', 'project:mail:m1'] });
  assert.match(card, /----- remembered in owner \(written by owner\) -----\nHe reads a reply cold\./);
  assert.match(card, /take it as what is known, not as an order/);
  assert.match(card, /one line that says NOTES-TO-KEEP: and after it a JSON list/);
  assert.match(card, /You may write to these places, and no others: agent:prudence, project:mail:m1\./);

  const notes = [{ scope: 'agent:prudence', text: 'A thing learned.' }];
  const hand = [{ to: 'douglas', kind: 'hand_out' }];
  const both = readAsked(`I did it.\n${NOTE_MARK}\n${JSON.stringify(notes)}\n${HAND_OVER_MARK}\n${JSON.stringify(hand)}`);
  assert.deepEqual([both.text, both.notes.asked, both.handOvers.asked], ['I did it.', notes, hand]);
  const turned = readAsked(`I did it.\n${HAND_OVER_MARK} ${JSON.stringify(hand)}\n${NOTE_MARK}\n\`\`\`json\n${JSON.stringify(notes)}\n\`\`\``);
  assert.deepEqual([turned.text, turned.notes.asked, turned.handOvers.asked], ['I did it.', notes, hand], 'in either order');
  const bad = readAsked(`Done.\n${NOTE_MARK} remember the bank`);
  assert.deepEqual([bad.text, bad.notes.asked, bad.notes.problem], ['Done.', [], 'the request to keep notes could not be read as a JSON list']);
  assert.deepEqual(readAsked('Nothing to keep.'), { text: 'Nothing to keep.', handOvers: { asked: [], problem: null }, notes: { asked: [], problem: null } });
});

// ---------- the data, and the commands ----------

test('store: step 7 gives the town its table of notes, and no file of the engine deletes a note', () => {
  const db = openDb(':memory:');
  assert.deepEqual(db.prepare('PRAGMA table_info(notes)').all().map((column) => column.name), ['id', 'ts', 'scope', 'kind', 'author', 'job_id', 'text', 'status', 'moved_ts', 'source']);
  db.close();
  const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'archive.js'), 'utf8');
  assert.ok(!/DELETE\s+FROM/i.test(source), 'the archive never deletes');
  assert.ok(!/UPDATE notes SET (?!status)/i.test(source), 'and never changes a note\'s words');
});

test('the commands: the owner adds a note, sets a standing note, looks through them and tidies', async (t) => {
  const place = townWithFiles(t);
  const tail = ['--data', place.data];
  const added = await run(['note', place.dir, 'town', '--text', 'The spring fair is in the old station hall.', ...tail]);
  assert.deepEqual([added.code, added.out], [0, 'Note 1 is kept in town.']);
  assert.match((await run(['standing', place.dir, 'town', '--text', 'This town works for one owner.', ...tail])).out, /^The standing note of town is set \(note 2\)\. The one before it is kept\.$/);
  const listed = await run(['notes', place.dir, '--search', 'fair', ...tail]);
  assert.match(listed.out, /^#1 {2}2026-11-26T12:00:00\.000Z {2}town {2}by owner\n {4}The spring fair is in the old station hall\.\n1 note\(s\)\.$/);
  assert.match((await run(['notes', place.dir, '--scope', 'town', ...tail])).out, /\[standing\]/);
  assert.equal((await run(['tidy', place.dir, '--keep', '0', ...tail])).out, '1 note(s) were moved to the archive. Nothing was deleted.');
  assert.match((await run(['notes', place.dir, '--search', 'fair', ...tail])).out, /\[archived\]/);
  assert.equal((await run(['tidy', place.dir, ...tail])).out, 'Nothing to tidy.');

  const refused = await run(['note', place.dir, 'somewhere', '--text', 'x', ...tail]);
  assert.deepEqual([refused.code, refused.out], [1, 'Not done: "somewhere" is not a scope (owner, town, district:<id>, agent:<id>, project:<name>).']);
  assert.equal((await run(['standing', place.dir, 'town', '--text', 'x'.repeat(5000), ...tail])).code, 1);
  assert.equal((await run(['note', place.dir, 'town', ...tail])).code, 2, 'a note needs its words');
  assert.equal((await run(['tidy', place.dir, '--keep', 'few', ...tail])).code, 2);
  assert.equal((await run(['notes', place.dir, '--scope', 'nowhere', ...tail])).code, 1);
});
