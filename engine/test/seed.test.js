'use strict';
// Seeding: bringing notes of an older memory into the town's archive. Only what the owner's list
// names comes in, private parts are left out before anything is kept, every note says where it
// came from, it is all or nothing, and what was brought in can be taken back without deleting.
// The old memory here is a made-up folder written by the test; nothing of anybody's real notes.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { seed, listProblem, prepared, SOURCE_PREFIX, LEFT_OUT } = require('../src/seed');
const { createArchive, OWNER } = require('../src/archive');
const { openDb } = require('../src/store');
const { NOW, sampleTown, recordOf, tempFolder, townWithFiles, snapshot, run } = require('./helpers');

const START = Date.parse(NOW);
const must = (result) => {
  assert.equal(result.ok, true, JSON.stringify(result.refused || result));
  return result;
};

// A made-up older memory: three notes worth keeping, one with private things in it, and others.
function oldMemory(t) {
  const dir = tempFolder(t, 'hallward-old-memory-');
  const put = (file, text) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); };
  put('shared/user.md', '# User\n\nA student. Likes short answers.\n');
  put('shared/people.md', '# People\n\n- A lecturer (lecturer@example.org), room 12.\n- A friend, phone 03-5551234.\n');
  put('money/decisions.md', '# Decisions\r\n\r\n- Card ending 4321 pays the hosting.\r\n');
  put('briefs/2026-10-28.md', '# Daily brief\n\nOld news.\n');
  put('big.md', 'x'.repeat(20000));
  return dir;
}
const LIST = [
  { file: 'shared/user.md', scope: 'owner', standing: true },
  { file: 'shared/people.md', scope: 'owner', leave_out: ['[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[a-z]{2,}', '\\b0\\d{1,2}-\\d{7}\\b'] },
  { file: 'money/decisions.md', scope: 'district:money', leave_out: ['ending \\d{4}'] },
];
function fresh() {
  const db = openDb(':memory:');
  return { db, archive: createArchive(db, { now: () => START }), all: () => db.prepare('SELECT * FROM notes ORDER BY id').all() };
}

// ---------- the plan's proof ----------

test('each approved note is found in its scope, and only what the list names comes in', (t) => {
  const { db, archive, all } = fresh();
  const town = sampleTown();
  const source = oldMemory(t);
  const before = snapshot(source);

  const done = must(seed({ db, town, sourceDir: source, list: LIST, now: () => START }));
  assert.deepEqual(done.seeded.map((s) => [s.file, s.scope, s.standing, s.leftOut]), [
    ['shared/user.md', 'owner', true, 0],
    ['shared/people.md', 'owner', false, 2],
    ['money/decisions.md', 'district:money', false, 1],
  ]);
  assert.deepEqual(all().map((n) => [n.scope, n.kind, n.author, n.status, n.source]), [
    ['owner', 'standing', 'owner', 'live', 'seed:shared/user.md'],
    ['owner', 'note', 'owner', 'live', 'seed:shared/people.md'],
    ['district:money', 'note', 'owner', 'live', 'seed:money/decisions.md'],
  ]);
  // Found where they belong: the agents who may read a place get it, and no others.
  const rupert = recordOf(town, 'rupert');
  const nigel = recordOf(town, 'nigel');
  assert.deepEqual(must(archive.search({ who: rupert, words: 'hosting' })).notes.map((n) => n.scope), ['district:money']);
  assert.deepEqual(must(archive.search({ who: nigel, words: 'hosting' })).notes, []);
  assert.deepEqual(archive.standingFor({ who: nigel }).map((n) => n.scope), ['owner']);
  assert.match(archive.standingFor({ who: nigel })[0].text, /^\[Brought in from the older memory: shared\/user\.md\]\n# User\n\nA student\. Likes short answers\.\n$/);
  // What was not on the list did not come in, and the old folder is exactly as it was.
  assert.equal(all().some((n) => n.text.includes('Old news')), false);
  assert.deepEqual(snapshot(source), before, 'no file of the old memory is changed');
  assert.equal(db.prepare("SELECT text FROM timeline WHERE kind = 'seeded'").get().text, '3 note(s) were brought in from an older memory by the owner; 3 private piece(s) were left out');
});

test('the private parts are left out before anything is kept', (t) => {
  const { db, all } = fresh();
  must(seed({ db, town: sampleTown(), sourceDir: oldMemory(t), list: LIST, now: () => START }));
  const kept = all().map((n) => n.text).join('\n');
  for (const secret of ['lecturer@example.org', '03-5551234', '4321']) assert.equal(kept.includes(secret), false, secret);
  assert.match(kept, /A lecturer \(\[left out\]\), room 12\./);
  assert.match(kept, /A friend, phone \[left out\]\./);
  assert.match(kept, /- Card \[left out\] pays the hosting\./);
  assert.equal(kept.includes('\r'), false, 'line ends are made plain');

  assert.deepEqual(prepared('﻿a@b.org and c@d.org\r\n', { file: 'x.md', leave_out: ['[a-z]@[a-z]\\.org'] }), { text: `[Brought in from the older memory: x.md]\n${LEFT_OUT} and ${LEFT_OUT}\n`, leftOut: 2 });
});

test('looking first writes nothing and shows exactly what would be kept', (t) => {
  const { db, all } = fresh();
  const seen = must(seed({ db, town: sampleTown(), sourceDir: oldMemory(t), list: LIST, now: () => START, look: true }));
  assert.equal(seen.look, true);
  assert.deepEqual(seen.would.map((w) => [w.file, w.scope, w.standing, w.leftOut]), [['shared/user.md', 'owner', true, 0], ['shared/people.md', 'owner', false, 2], ['money/decisions.md', 'district:money', false, 1]]);
  assert.ok(seen.would[1].text.includes('[left out]') && !seen.would[1].text.includes('example.org'));
  assert.equal(all().length, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM timeline').get().n, 0);
});

// ---------- all or nothing, once, and taken back ----------

test('it is all or nothing: one line that cannot be brought in, and nothing is', (t) => {
  const town = sampleTown();
  const source = oldMemory(t);
  const tryList = (extra) => { const { db, all } = fresh(); const result = seed({ db, town, sourceDir: source, list: [...LIST, extra], now: () => START }); return { result, kept: all().length }; };

  for (const [extra, reason] of [
    [{ file: 'missing.md', scope: 'town' }, /^missing\.md: there is no such file in the source folder$/],
    [{ file: 'briefs', scope: 'town' }, /^briefs: there is no such file in the source folder$/],
    [{ file: 'briefs/2026-10-28.md', scope: 'district:nowhere' }, /this town has no district "nowhere"/],
    [{ file: 'briefs/2026-10-28.md', scope: 'agent:nobody' }, /this town has no agent "nobody"/],
    [{ file: 'big.md', scope: 'town' }, /^big\.md: a note may be at most 16384 bytes/],
    [{ file: 'big.md', scope: 'town', standing: true }, /^big\.md: the standing note of a scope may be at most 4096 bytes/],
  ]) {
    const { result, kept } = tryList(extra);
    assert.equal(result.ok, false, JSON.stringify(extra));
    assert.match(result.refused.join(' | '), reason);
    assert.equal(kept, 0, `nothing was kept when ${extra.file} could not be`);
  }
  // A file outside the source folder is never read, however it is named.
  const outside = path.join(tempFolder(t, 'hallward-outside-'), 'secret.md');
  fs.writeFileSync(outside, 'not yours to bring in');
  for (const file of [outside, path.relative(source, outside), '../' + path.basename(path.dirname(outside)) + '/secret.md']) {
    const { result, kept } = tryList({ file, scope: 'town' });
    assert.equal(result.ok, false, file);
    assert.match(result.refused.join(' | '), /it is not inside the source folder/);
    assert.equal(kept, 0);
  }
});

test('the list itself is checked before any file is opened', () => {
  assert.equal(listProblem(LIST), null);
  assert.equal(listProblem([]), 'the list names at least one file');
  assert.equal(listProblem('everything'), 'the list names at least one file');
  assert.match(listProblem([{ file: 'a.md', scope: 'project' }]), /"project" is not a scope/);
  assert.match(listProblem([{ scope: 'town' }]), /names no file/);
  assert.match(listProblem([{ file: 'a.md', scope: 'town', standing: 'yes' }]), /standing is true or false/);
  assert.match(listProblem([{ file: 'a.md', scope: 'town', leave_out: '@' }]), /leave_out is a list of patterns/);
  assert.match(listProblem([{ file: 'a.md', scope: 'town', leave_out: ['('] }]), /is not a pattern that can be read/);
  assert.match(listProblem([{ file: 'a.md', scope: 'town', author: 'nigel' }]), /holds "author", which is not known/);
  assert.match(listProblem([{ file: 'a.md', scope: 'town' }, { file: 'a.md', scope: 'owner' }]), /a\.md is on the list twice/);
  const { db } = fresh();
  assert.deepEqual(seed({ db, town: sampleTown(), sourceDir: __dirname, list: [], now: () => START }), { ok: false, refused: ['the list names at least one file'] });
});

test('bringing the same file in twice does nothing the second time, and what was brought in can be taken back without deleting', (t) => {
  const { db, archive, all } = fresh();
  const town = sampleTown();
  const source = oldMemory(t);
  must(seed({ db, town, sourceDir: source, list: LIST, now: () => START }));
  const again = must(seed({ db, town, sourceDir: source, list: LIST, now: () => START }));
  assert.deepEqual([again.seeded, again.skipped.map((s) => [s.file, s.why])], [[], LIST.map((line) => [line.file, 'already brought in'])]);
  assert.equal(all().length, 3);
  must(archive.write({ who: OWNER, scope: 'owner', text: 'A note he wrote himself.' }));

  // One file taken back.
  assert.deepEqual(archive.takeBack({ source: `${SOURCE_PREFIX}shared/people.md` }).moved.map((m) => m.source), ['seed:shared/people.md']);
  assert.deepEqual(must(archive.search({ who: OWNER, words: 'lecturer' })).notes.map((n) => n.archived), [true], 'it is in the archive, not gone');
  // All of them taken back, the standing note too. His own note is not touched.
  assert.deepEqual(archive.takeBack({ prefix: SOURCE_PREFIX }).moved.map((m) => m.source), ['seed:shared/user.md', 'seed:money/decisions.md']);
  assert.deepEqual(all().map((n) => [n.source, n.status]), [
    ['seed:shared/user.md', 'archived'], ['seed:shared/people.md', 'archived'], ['seed:money/decisions.md', 'archived'], [null, 'live'],
  ]);
  assert.deepEqual(archive.standingFor({ who: recordOf(town, 'nigel') }), [], 'a standing note that was taken back is no longer handed out');
  assert.deepEqual(archive.takeBack({ prefix: SOURCE_PREFIX }).moved, []);
  assert.throws(() => archive.takeBack({}), /name the source/);
  // Taken back and brought in again: a new note, the old one stays in the archive.
  assert.equal(must(seed({ db, town, sourceDir: source, list: LIST, now: () => START })).seeded.length, 3);
  assert.equal(all().length, 7);
});

test('only the owner gives a note a source: an agent cannot make a note look brought in', () => {
  const { archive, all } = fresh();
  const town = sampleTown();
  must(archive.write({ who: recordOf(town, 'nigel'), scope: 'agent:nigel', text: 'x', source: 'seed:shared/user.md' }));
  must(archive.write({ who: OWNER, scope: 'town', text: 'y', source: 'seed:a.md' }));
  assert.deepEqual(all().map((n) => n.source), [null, 'seed:a.md']);
  // A source name with the marks a search treats specially is matched as written.
  must(archive.write({ who: OWNER, scope: 'town', text: 'z', source: 'other_%thing' }));
  assert.deepEqual(archive.takeBack({ prefix: 'other_%' }).moved.map((m) => m.source), ['other_%thing']);
  assert.deepEqual(archive.takeBack({ prefix: 'se_d' }).moved, []);
});

// ---------- the commands ----------

test('the commands: look, bring in, look through, take back', async (t) => {
  const place = townWithFiles(t);
  const source = oldMemory(t);
  const listFile = path.join(tempFolder(t, 'hallward-list-'), 'list.json');
  fs.writeFileSync(listFile, JSON.stringify(LIST));
  const tail = ['--from', listFile, '--source', source, '--data', place.data];

  const looked = await run(['seed-look', place.dir, ...tail]);
  assert.equal(looked.code, 0, looked.out);
  assert.match(looked.out, /===== shared\/people\.md -> owner, \d+ bytes, 2 piece\(s\) left out/);
  assert.match(looked.out, /3 note\(s\) would be brought in\. Nothing was written\.$/);
  assert.match((await run(['notes', place.dir, '--data', place.data])).out, /No note was found\./);

  const brought = await run(['seed', place.dir, ...tail]);
  assert.equal(brought.code, 0, brought.out);
  assert.match(brought.out, /kept {2}note 1 in owner \(standing note\): shared\/user\.md\n {2}kept {2}note 2 in owner: shared\/people\.md, 2 piece\(s\) left out/);
  assert.match(brought.out, /3 note\(s\) were brought in\.$/);
  assert.match((await run(['seed', place.dir, ...tail])).out, /skipped {2}shared\/user\.md: already brought in[\s\S]*0 note\(s\) were brought in\.$/);
  assert.match((await run(['notes', place.dir, '--scope', 'district:money', '--data', place.data])).out, /Card \[left out\] pays the hosting/);

  assert.equal((await run(['seed-back', place.dir, '--file', 'shared/people.md', '--data', place.data])).out, '1 note(s) that had been brought in were moved to the archive. Nothing was deleted.');
  assert.equal((await run(['seed-back', place.dir, '--data', place.data])).out, '2 note(s) that had been brought in were moved to the archive. Nothing was deleted.');
  assert.equal((await run(['seed-back', place.dir, '--data', place.data])).out, 'Nothing to take back.');

  const bad = path.join(path.dirname(listFile), 'bad.json');
  fs.writeFileSync(bad, JSON.stringify([{ file: 'missing.md', scope: 'town' }]));
  const refused = await run(['seed', place.dir, '--from', bad, '--source', source, '--data', place.data]);
  assert.deepEqual([refused.code, refused.out], [1, 'Nothing was brought in:\n  missing.md: there is no such file in the source folder']);
  assert.equal((await run(['seed', place.dir, '--source', source, '--data', place.data])).code, 2, 'the list is needed');
  assert.equal((await run(['seed', place.dir, '--from', path.join(source, 'nope.json'), '--source', source, '--data', place.data])).code, 2);
  assert.equal((await run(['seed', place.dir, '--from', listFile, '--source', path.join(source, 'nope'), '--data', place.data])).code, 2);
});
