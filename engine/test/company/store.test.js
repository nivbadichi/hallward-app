'use strict';
// The company's data file and its folders: made private, opened again as they were, and no path
// that leads out of a project's own documents.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { openStore, nextNumber, readDocFile, writeDocFile, listDocs, SCHEMA_VERSION, MAX_DOC } = require('../../src/company/store');

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hw-company-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function repoIn(t) {
  const base = folder(t);
  const repo = path.join(base, 'repo');
  fs.mkdirSync(repo);
  return { base, repo };
}

test('the folders and the file are made, in WAL, and open again with what was in them', (t) => {
  const base = path.join(folder(t), 'company');
  let db = openStore(base);
  assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, SCHEMA_VERSION);
  assert.deepEqual([nextNumber(db, 'run'), nextNumber(db, 'run'), nextNumber(db, 'unit')], [1, 2, 1]);
  db.close();
  for (const dir of ['clients', 'runs', 'backups']) assert.ok(fs.statSync(path.join(base, dir)).isDirectory());
  db = openStore(base);
  assert.equal(nextNumber(db, 'run'), 3, 'a number is never given twice');
  db.close();
});

test('a file of a newer engine is refused and left as it is', (t) => {
  const base = folder(t);
  openStore(base).close();
  const db = new DatabaseSync(path.join(base, 'company.db'));
  db.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
  db.close();
  assert.throws(() => openStore(base), /newer engine/);
});

test('a document is written and read by its short and its full name', (t) => {
  const { repo } = repoIn(t);
  assert.equal(writeDocFile(repo, 'reviews/prd-qa.md', 'שלום').path, 'docs/hallward/reviews/prd-qa.md');
  assert.equal(readDocFile(repo, 'docs/hallward/reviews/prd-qa.md').bytes.toString(), 'שלום');
  writeDocFile(repo, 'reviews/prd-qa.md', 'new');
  assert.equal(readDocFile(repo, 'reviews/prd-qa.md').bytes.toString(), 'new');
  assert.deepEqual(listDocs(repo).map((d) => d.path), ['docs/hallward/reviews/prd-qa.md']);
});

const OUTSIDE = [
  '../x.md', 'docs/hallward/../../x.md', '..\\x.md', 'a\\b.md', '/etc/x.md', 'C:/x.md', 'C:x.md', 'x.md:hidden', '//server/x.md', './x.md', 'a//b.md',
  '.git/config', 'reviews/.x.md', 'CON', 'nul.md', 'x.md.', 'x.md ', 'x\0.md', 'CLAUDE.md', 'reviews/claude.md', 'PROGRA~1.md', '', 'docs/hallward/', null, 7,
];
test('a path that is not a plain name below the documents is refused, for reading and for writing', (t) => {
  const { base, repo } = repoIn(t);
  fs.writeFileSync(path.join(base, 'x.md'), 'outside');
  for (const bad of OUTSIDE) {
    assert.equal(writeDocFile(repo, bad, 'x').ok, false, `wrote ${JSON.stringify(bad)}`);
    assert.equal(readDocFile(repo, bad).ok, false, `read ${JSON.stringify(bad)}`);
  }
  assert.equal(fs.readFileSync(path.join(base, 'x.md'), 'utf8'), 'outside');
});

test('a link on the way is never followed, to a folder or to a file', (t) => {
  const { base, repo } = repoIn(t);
  const other = path.join(base, 'other');
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(other, 'secret.md'), 'secret');
  writeDocFile(repo, 'prd.md', 'x');
  const docs = path.join(repo, 'docs', 'hallward');
  fs.symlinkSync(other, path.join(docs, 'reviews'), 'junction');
  fs.linkSync(path.join(other, 'secret.md'), path.join(docs, 'hard.md'));
  for (const bad of ['reviews/secret.md', 'hard.md']) {
    assert.equal(readDocFile(repo, bad).ok, false, bad);
    assert.equal(writeDocFile(repo, bad, 'x').ok, false, bad);
  }
  assert.equal(fs.readFileSync(path.join(other, 'secret.md'), 'utf8'), 'secret');
  assert.ok(!listDocs(repo).some((d) => d.path.includes('secret')));
});

test('a document over the limit is not read', (t) => {
  const { repo } = repoIn(t);
  writeDocFile(repo, 'big.md', Buffer.alloc(MAX_DOC + 1, 97));
  assert.equal(readDocFile(repo, 'big.md').why, 'too-big');
});
