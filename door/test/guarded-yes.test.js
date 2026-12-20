'use strict';
// The guarded yes (docs/adr/0039 decision 4): a question that needs the owner's yes is answered
// through the door only with a slip the door made and the owner's key signed. A no needs the token
// alone. Every refusal has its own name. The signatures here come from throwaway RSA keys made by
// Node's own crypto; nothing is ever the owner's real key.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { placeFor, openWithMoney, doorFor, ask, openLine, fromData } = require('./helpers');
const { openDoor } = require('../src/door');
const { openData } = require('../../engine/src/data-folder');
const { createQueue } = require('../../engine/src/jobs');
const { createRuns } = require('../../engine/src/runs');
const { askOwner } = require('../../engine/src/questions');
const { makeSlip, createSlipBook, canonicalBytes, SPENT_KEPT } = require('../src/slip');
const { ASKS_TO_SEND } = require('../src/stand-in-lead');

function makeKey(bits = 2048) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: bits });
  const { n, e } = publicKey.export({ format: 'jwk' });
  return { privateKey, n, e };
}
const OWNER = makeKey();
const OTHER = makeKey();
const SMALL = makeKey(1024);

const sign = (wire, key = OWNER) => crypto.sign('sha256', Buffer.from(wire, 'base64url'), key.privateKey).toString('base64url');
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
// The same bytes written in a way a lenient reader forgives and a canonical one does not.
const nonCanonical = (text) => text.slice(0, -1) + ALPHABET[ALPHABET.indexOf(text.at(-1)) ^ 1];

const questionRow = (place, id) => fromData(place, (db) => db.prepare('SELECT * FROM questions WHERE id = ?').get(id));
const jobRow = (place, id) => fromData(place, (db) => createQueue(db).get(id));
const timeline = (place, kind) => fromData(place, (db) => db.prepare('SELECT text FROM timeline WHERE kind = ? ORDER BY id').all(kind).map((r) => r.text));

// A town as the app makes it, plus budgets for Pippa and her district; one sentence per text, each
// one done by the stand-in lead. A sentence that asks to send or post makes one yes question.
async function town(t, { pippa = true, owner = true, sentences = ['Please post the reply.'], settings = {} } = {}) {
  const place = placeFor(t);
  openWithMoney(place, { pippa });
  const clock = { skew: 0 };
  const now = () => new Date(Date.now() + clock.skew);
  const { door, token } = await doorFor(t, place, { now, ...(owner ? { ownerKey: { n: OWNER.n, e: OWNER.e } } : {}), ...settings });
  for (const [i, text] of sentences.entries()) {
    const sent = await ask(door, { method: 'POST', path: '/sentence', token, body: { key: `s${i}`, text } });
    assert.equal(sent.status, 201);
    await door.settled();
  }
  const open = (await ask(door, { path: '/questions', token })).body.questions;
  return { place, door, token, clock, questions: open.map((q) => q.id), open };
}

async function slipOf(door, token, question) {
  const made = await ask(door, { method: 'POST', path: '/slip', token, body: { question } });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  return made.body;
}
const answer = (door, token, body) => ask(door, { method: 'POST', path: '/answer', token, body });
const yes = (door, token, question, wire, signature) => answer(door, token, { question, answer: 'yes', slip: wire, signature });

// A refusal: the status, the rule's own name, and nothing of what was sent is said back.
function refusedAs(seen, status, rule, said = []) {
  assert.equal(seen.status, status, seen.raw);
  assert.equal(seen.body.refused[0].rule, rule, seen.raw);
  for (const secret of said) assert.ok(!seen.raw.includes(secret), 'a refusal repeated what was sent');
}

// Nothing was recorded: the question is open, unanswered, its job still waits, and the timeline
// says nothing of an answer to it.
function untouched(place, id) {
  const q = questionRow(place, id);
  assert.equal(q.status, 'open');
  assert.equal(q.answer, null);
  assert.equal(jobRow(place, q.job_id).status, 'waiting_approval');
  assert.deepEqual(timeline(place, 'answer').filter((text) => text.includes(`answered question ${id}:`)), []);
}

// ---- the stand-in lead ----

test('the stand-in lead: a sentence that asks to post makes exactly one yes question for a send_or_post job of Pippa', async (t) => {
  const { place, door, token, questions, open } = await town(t, { sentences: ['Please post the reply to Dana.'] });
  assert.equal(questions.length, 1);
  const [q] = open;
  assert.equal(q.kind, 'yes');
  assert.deepEqual(q.answers, ['yes', 'no']);
  const jobs = (await ask(door, { path: '/jobs', token })).body.jobs;
  const lead = jobs.find((j) => j.agent === 'douglas');
  const hers = jobs.filter((j) => j.agent === 'pippa');
  assert.equal(hers.length, 1);
  assert.deepEqual({ kind: hers[0].kind, status: hers[0].status, parent: hers[0].parent_job, id: hers[0].id }, { kind: 'send_or_post', status: 'waiting_approval', parent: lead.id, id: q.job });
  assert.equal(lead.status, 'done');
  // The hand-over carries a short name of the thing, never the sentence.
  assert.ok(!JSON.stringify(hers[0].payload).includes('Dana'));
  assert.ok(!JSON.stringify(hers[0].payload).includes('reply to'));
});

test('the stand-in lead: a sentence that does not ask to send or post makes no question and no hand-over', async (t) => {
  for (const text of ['Hello.', 'Please clean the compost heap.', 'Whose outposted tent is that?']) {
    const { place, door, token, questions } = await town(t, { sentences: [text] });
    assert.deepEqual(questions, [], text);
    const jobs = fromData(place, (db) => createQueue(db).list());
    assert.deepEqual(jobs.map((j) => [j.agent, j.status]), [['douglas', 'done']], text);
    const [run] = fromData(place, (db) => createRuns(db).list());
    assert.deepEqual(run.checked, ['the stand-in agent looked and found nothing to do']);
    await door.close();
  }
  for (const yesText of ['send it', 'POST this', 'Publish the note.']) assert.match(yesText, ASKS_TO_SEND);
});

test('the stand-in lead: without budgets for Pippa and her district her job waits for money and no question is asked', async (t) => {
  const { place, questions } = await town(t, { pippa: false });
  assert.deepEqual(questions, []);
  const jobs = fromData(place, (db) => createQueue(db).list());
  const hers = jobs.find((j) => j.agent === 'pippa');
  assert.ok(hers, 'the hand-over was made');
  assert.equal(hers.status, 'waiting_budget');
  assert.equal(fromData(place, (db) => db.prepare('SELECT COUNT(*) AS n FROM questions').get().n), 0);
});

// ---- the slip ----

test('POST /slip: the slip is the exact text, made of the engine\'s own rows, with slip as the first key', async (t) => {
  const { place, door, token, questions, clock } = await town(t, { owner: false });
  const [id] = questions;
  const made = await slipOf(door, token, id);
  assert.equal(Object.keys(made)[0], 'slip');
  assert.deepEqual(Object.keys(made), ['slip', 'expires']);
  const bytes = canonicalBytes(made.slip);
  assert.ok(bytes, 'the slip is canonical base64url');
  const text = bytes.toString('utf8');
  const job = jobRow(place, questionRow(place, id).job_id);
  const lines = text.split('\n');
  assert.equal(lines.length, 11);
  assert.ok(!text.endsWith('\n'));
  assert.deepEqual(lines.slice(0, 8), [
    'HallWard slip 1', `question: ${id}`, 'answer: yes', `job: ${job.id}`, 'kind: send_or_post', 'agent: pippa', `project: ${job.project || 'none'}`, 'cost: not recorded',
  ]);
  const issued = /^issued: (.+)$/.exec(lines[8])[1];
  const expires = /^expires: (.+)$/.exec(lines[9])[1];
  assert.match(lines[10], /^nonce: [0-9a-f]{64}$/);
  assert.equal(new Date(issued).toISOString(), issued);
  assert.equal(Date.parse(expires) - Date.parse(issued), 120 * 1000);
  assert.equal(made.expires, expires);
  assert.ok(Math.abs(Date.parse(issued) - Date.now() - clock.skew) < 60 * 1000);
  // Nothing of the question's words or of the job's payload is in it.
  assert.ok(!text.includes('May it be done'));
  assert.ok(!text.includes(JSON.stringify(job.payload).slice(2, 20)));
});

test('POST /slip: a new slip for the same question replaces the older, which is then unknown', async (t) => {
  const { place, door, token, questions } = await town(t);
  const [id] = questions;
  const older = await slipOf(door, token, id);
  const newer = await slipOf(door, token, id);
  assert.notEqual(older.slip, newer.slip);
  refusedAs(await yes(door, token, id, older.slip, sign(older.slip)), 403, 'slip-unknown', [older.slip]);
  untouched(place, id);
  assert.equal((await yes(door, token, id, newer.slip, sign(newer.slip))).status, 200);
});

test('POST /slip: refused for a question that does not exist, a closed one, an info question and a job that does not wait', async (t) => {
  const { place, door, token, questions } = await town(t, { sentences: ['Please post the first reply.', 'Please send the second note.'] });
  const [first, second] = questions;
  refusedAs(await ask(door, { method: 'POST', path: '/slip', token, body: { question: 9999 } }), 404, 'no-such-question');
  for (const wrong of ['1', 0, -3, 1.5, null, undefined]) {
    refusedAs(await ask(door, { method: 'POST', path: '/slip', token, body: { question: wrong } }), 400, 'question-not-understood');
  }
  // Closed: answered no first.
  assert.equal((await answer(door, token, { question: first, answer: 'no' })).status, 200);
  refusedAs(await ask(door, { method: 'POST', path: '/slip', token, body: { question: first } }), 409, 'question-closed');
  // Info: nothing waits on it.
  fromData(place, (db) => askOwner(db, { ts: Date.now(), key: 'info-1', text: 'What colour is the door?', kind: 'info' }));
  const info = fromData(place, (db) => db.prepare("SELECT id FROM questions WHERE key = 'info-1'").get().id);
  refusedAs(await ask(door, { method: 'POST', path: '/slip', token, body: { question: info } }), 409, 'not-a-yes-question');
  // A yes question whose job is not waiting for it (the lead's job is done).
  const lead = fromData(place, (db) => createQueue(db).list().find((j) => j.agent === 'douglas').id);
  fromData(place, (db) => askOwner(db, { ts: Date.now(), key: 'yes:stray', job: lead, agent: 'douglas', kind: 'yes', text: 'May it be done?' }));
  const stray = fromData(place, (db) => db.prepare("SELECT id FROM questions WHERE key = 'yes:stray'").get().id);
  refusedAs(await ask(door, { method: 'POST', path: '/slip', token, body: { question: stray } }), 409, 'job-not-waiting');
  // The one that is real still works, and a slip works with no owner key at all.
  assert.equal((await ask(door, { method: 'POST', path: '/slip', token, body: { question: second } })).status, 201);
  assert.equal((await ask(door, { path: '/slip', token })).status, 405);
});

test('makeSlip: refuses a value that is not plain, with a newline in it, or an id that is no number', () => {
  const question = { id: 3 };
  const job = { id: 5, kind: 'send_or_post', agent: 'pippa', project: 'job:2' };
  const now = new Date('2026-12-08T10:00:00.000Z');
  assert.equal(makeSlip({ question, job, now }).ok, true);
  assert.equal(makeSlip({ question, job: { ...job, project: null }, now }).text.includes('\nproject: none\n'), true);
  for (const bad of [{ kind: 'send\nor_post' }, { kind: 'a b' }, { kind: '' }, { agent: 'pippa\nanswer: no' }, { agent: 'x'.repeat(65) }, { project: 'a\nb' }, { project: 'x y' }, { id: 0 }, { id: 1.5 }, { id: '5' }]) {
    assert.equal(makeSlip({ question, job: { ...job, ...bad }, now }).ok, false, JSON.stringify(bad));
  }
  assert.equal(makeSlip({ question: { id: 0 }, job, now }).ok, false);
  assert.equal(makeSlip({ question: null, job, now }).ok, false);
});

test('the slip book: one live slip per question, the newest; the last 256 spent slips are remembered', () => {
  const book = createSlipBook();
  const now = new Date();
  const job = { id: 1, kind: 'k', agent: 'a', project: null };
  const one = makeSlip({ question: { id: 1 }, job, now });
  const two = makeSlip({ question: { id: 1 }, job, now });
  book.keep(one);
  book.keep(two);
  assert.equal(book.look(one.bytes).state, 'unknown');
  assert.equal(book.look(two.bytes).state, 'live');
  assert.equal(book.liveCount(), 1);
  const seen = book.look(two.bytes);
  book.spend(seen.hash);
  assert.equal(book.look(two.bytes).state, 'spent');
  assert.equal(book.liveCount(), 0);
  const first = makeSlip({ question: { id: 2 }, job, now });
  book.keep(first);
  book.spend(book.look(first.bytes).hash);
  for (let i = 0; i < SPENT_KEPT; i += 1) {
    const slip = makeSlip({ question: { id: 3 }, job, now });
    book.keep(slip);
    book.spend(book.look(slip.bytes).hash);
  }
  assert.equal(book.look(first.bytes).state, 'unknown', 'the oldest spent slip was forgotten past the bound');
});

// ---- a yes ----

test('a yes with the token alone is refused, whatever it is called, and nothing is recorded', async (t) => {
  const { place, door, token, questions } = await town(t);
  const [id] = questions;
  for (const word of ['yes', 'YES', ' yes', 'Yes\n', ' yEs ']) {
    refusedAs(await answer(door, token, { question: id, answer: word }), 403, 'yes-needs-a-slip');
  }
  const made = await slipOf(door, token, id);
  refusedAs(await answer(door, token, { question: id, answer: 'yes', slip: made.slip }), 403, 'yes-needs-a-slip');
  refusedAs(await answer(door, token, { question: id, answer: 'yes', signature: sign(made.slip) }), 403, 'yes-needs-a-slip');
  refusedAs(await answer(door, token, { question: id, answer: 'yes', slip: 5, signature: 5 }), 403, 'yes-needs-a-slip');
  refusedAs(await answer(door, token, { question: id, answer: 'yes', slip: '', signature: '' }), 403, 'yes-needs-a-slip');
  untouched(place, id);
  // The same for a question that does not exist: the token alone never gives a yes.
  refusedAs(await answer(door, token, { question: 4242, answer: 'yes' }), 403, 'yes-needs-a-slip');
});

test('a signed yes: the job is back in the queue, the line says changed, a waking follows and the stand-in does the job', async (t) => {
  const { place, door, token, questions } = await town(t);
  const [id] = questions;
  const jobId = questionRow(place, id).job_id;
  const line = await openLine(door, token);
  t.after(() => line.close());
  await line.next('open');
  const made = await slipOf(door, token, id);
  const seen = await yes(door, token, id, made.slip, sign(made.slip));
  assert.equal(seen.status, 200, seen.raw);
  assert.deepEqual({ answered: seen.body.answered, question: seen.body.question, answer: seen.body.answer, job: seen.body.job, jobId: seen.body.jobId }, { answered: true, question: id, answer: 'yes', job: 'queued', jobId });
  assert.equal(typeof seen.body.said, 'string');
  assert.equal((await line.next('changed')).data.what, 'written');
  assert.equal((await line.next('changed')).data.what, 'waking-ended');
  await door.settled();
  assert.deepEqual({ status: questionRow(place, id).status, answer: questionRow(place, id).answer }, { status: 'answered', answer: 'yes' });
  assert.equal(jobRow(place, jobId).status, 'done');
  // Its first run is the engine's note that it was parked for the yes; the last is the stand-in's.
  const run = fromData(place, (db) => createRuns(db).list()).filter((r) => r.job_id === jobId).at(-1);
  assert.deepEqual({ agent: run.agent, outcome: run.outcome }, { agent: 'pippa', outcome: 'nothing' });
  assert.deepEqual(timeline(place, 'answer'), [`the owner answered question ${id}: yes. Job ${jobId} is back in the queue`]);
  // The question is closed and its slip is spent.
  refusedAs(await yes(door, token, id, made.slip, sign(made.slip)), 409, 'slip-used');
});

// ---- the refusals, each by its own name ----

test('slip unknown: wrong bytes, one byte changed under a signature of the original, a slip of another door', async (t) => {
  const { place, door, token, questions } = await town(t, { sentences: ['Please post the first reply.', 'Please send the second note.'] });
  const [id] = questions;
  const made = await slipOf(door, token, id);

  // Bytes the door never made, validly signed.
  const stranger = Buffer.from('HallWard slip 1\nquestion: 1\nanswer: yes').toString('base64url');
  refusedAs(await yes(door, token, id, stranger, sign(stranger)), 403, 'slip-unknown', [stranger]);
  // One byte changed, the signature is of the original.
  const bytes = Buffer.from(made.slip, 'base64url');
  bytes[bytes.length - 1] ^= 1;
  const changed = bytes.toString('base64url');
  refusedAs(await yes(door, token, id, changed, sign(made.slip)), 403, 'slip-unknown');
  // Not even canonical base64url, or too long, or not text at all.
  for (const odd of [`${made.slip}=`, nonCanonical(made.slip), 'not base64 at all!', 'x'.repeat(5000)]) {
    refusedAs(await yes(door, token, id, odd, sign(made.slip)), 403, 'slip-unknown');
  }
  // A slip another door instance made for the same town and the same question.
  const second = await openDoor({ townDir: place.dir, dataDir: place.data, port: 0, token: 'b'.repeat(40), ownerKey: { n: OWNER.n, e: OWNER.e } });
  assert.equal(second.ok, true);
  t.after(async () => { await second.door.close(); await second.door.settled(); });
  const theirs = await slipOf(second.door, 'b'.repeat(40), id);
  refusedAs(await yes(door, token, id, theirs.slip, sign(theirs.slip)), 403, 'slip-unknown');
  // The slip of this door was never spent by any of it.
  untouched(place, id);
  assert.equal((await yes(door, token, id, made.slip, sign(made.slip))).status, 200);
});

test('slip for another question: the door\'s own rule names it, and the slip is not spent', async (t) => {
  const { place, door, token, questions } = await town(t, { sentences: ['Please post the first reply.', 'Please send the second note.'] });
  const [a, b] = questions;
  const slipA = await slipOf(door, token, a);
  const seen = await yes(door, token, b, slipA.slip, sign(slipA.slip));
  refusedAs(seen, 409, 'slip-for-another-question', [slipA.slip]);
  untouched(place, a);
  untouched(place, b);
  assert.equal((await yes(door, token, a, slipA.slip, sign(slipA.slip))).status, 200);
  untouched(place, b);
});

test('slip used twice: the second use is slip-used, whichever question it names, and the other question stays open', async (t) => {
  const { place, door, token, questions } = await town(t, { sentences: ['Please post the first reply.', 'Please send the second note.'] });
  const [a, b] = questions;
  const slipA = await slipOf(door, token, a);
  assert.equal((await yes(door, token, a, slipA.slip, sign(slipA.slip))).status, 200);
  refusedAs(await yes(door, token, b, slipA.slip, sign(slipA.slip)), 409, 'slip-used');
  refusedAs(await yes(door, token, a, slipA.slip, sign(slipA.slip)), 409, 'slip-used');
  untouched(place, b);
});

test('slip too old: past two minutes it is refused, and a fresh one works', async (t) => {
  const { place, door, token, questions, clock } = await town(t);
  const [id] = questions;
  const made = await slipOf(door, token, id);
  clock.skew = 119 * 1000;
  // Still good just before it ends: it is not spent by a wrong signature either.
  refusedAs(await yes(door, token, id, made.slip, sign(made.slip, OTHER)), 403, 'slip-not-signed');
  clock.skew = 121 * 1000;
  refusedAs(await yes(door, token, id, made.slip, sign(made.slip)), 409, 'slip-too-old');
  untouched(place, id);
  const fresh = await slipOf(door, token, id);
  assert.equal((await yes(door, token, id, fresh.slip, sign(fresh.slip))).status, 200);
});

test('slip not signed: another key, other bytes, PSS padding, a signature written non-canonically; the slip is not spent', async (t) => {
  const { place, door, token, questions } = await town(t);
  const [id] = questions;
  const made = await slipOf(door, token, id);
  const good = sign(made.slip);
  const other = Buffer.from(made.slip, 'base64url');
  other[0] ^= 1;
  const pss = crypto.sign('sha256', Buffer.from(made.slip, 'base64url'), { key: OWNER.privateKey, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 }).toString('base64url');
  const wrongs = [
    sign(made.slip, OTHER),
    crypto.sign('sha256', other, OWNER.privateKey).toString('base64url'),
    pss,
    `${good}==`,
    nonCanonical(good),
    good.slice(0, -4),
    'AAAA',
    Buffer.from('not a signature').toString('base64url'),
  ];
  for (const signature of wrongs) refusedAs(await yes(door, token, id, made.slip, signature), 403, 'slip-not-signed', [signature]);
  untouched(place, id);
  assert.equal((await yes(door, token, id, made.slip, good)).status, 200);
});

test('no owner key: a slip is made, a yes is refused with its own name, and it works once the key is handed', async (t) => {
  const { place, door, token, questions } = await town(t, { owner: false });
  const [id] = questions;
  const made = await slipOf(door, token, id);
  refusedAs(await yes(door, token, id, made.slip, sign(made.slip)), 409, 'no-owner-key');
  untouched(place, id);
  assert.deepEqual(door.setOwnerKey({ n: OWNER.n, e: OWNER.e }), { ok: true });
  assert.equal((await yes(door, token, id, made.slip, sign(made.slip))).status, 200);
});

// ---- the owner's key ----

test('the owner key is set once: the same key again is taken, a different one is refused and the first still verifies', async (t) => {
  const { door, token, questions } = await town(t, { owner: false });
  const [id] = questions;
  assert.deepEqual(door.setOwnerKey({ n: OWNER.n, e: OWNER.e }), { ok: true });
  assert.deepEqual(door.setOwnerKey({ n: OWNER.n, e: OWNER.e }), { ok: true });
  const refused = door.setOwnerKey({ n: OTHER.n, e: OTHER.e });
  assert.equal(refused.ok, false);
  assert.ok(!JSON.stringify(refused).includes(OTHER.n));
  const made = await slipOf(door, token, id);
  refusedAs(await yes(door, token, id, made.slip, sign(made.slip, OTHER)), 403, 'slip-not-signed');
  assert.equal((await yes(door, token, id, made.slip, sign(made.slip))).status, 200);
});

test('the owner key: an even exponent, a small or oversized modulus, an exponent that is too big or too small, a key written loosely: each refused', async (t) => {
  const place = placeFor(t);
  const b64 = (buf) => buf.toString('base64url');
  const noFirstBit = Buffer.from(OWNER.n, 'base64url');
  noFirstBit[0] &= 0x7f;
  const bad = {
    'an even exponent': { n: OWNER.n, e: b64(Buffer.from([1, 0, 0])) },
    'an exponent of 1': { n: OWNER.n, e: b64(Buffer.from([1])) },
    'an exponent past 8 bytes': { n: OWNER.n, e: b64(Buffer.alloc(9, 1)) },
    'a 1024-bit modulus': { n: SMALL.n, e: SMALL.e },
    'a modulus without its first bit': { n: b64(noFirstBit), e: OWNER.e },
    'a modulus past 1024 bytes': { n: b64(Buffer.alloc(1025, 0xff)), e: OWNER.e },
    'a modulus written loosely': { n: nonCanonical(OWNER.n), e: OWNER.e },
    'padding in the modulus': { n: `${OWNER.n}=`, e: OWNER.e },
    'an exponent with padding': { n: OWNER.n, e: 'AQAB=' },
    'the standard alphabet': { n: OWNER.n.replace(/-/g, '+').replace(/_/g, '/') + '+', e: OWNER.e },
    'nothing': { n: '', e: '' },
    'numbers': { n: 5, e: 5 },
    'no object': null,
  };
  for (const [name, key] of Object.entries(bad)) {
    const opened = await openDoor({ townDir: place.dir, dataDir: place.data, port: 0, ownerKey: key });
    if (opened.ok) await opened.door.close();
    assert.equal(opened.ok, false, name);
    assert.equal(opened.refused[0].rule, 'owner-key', name);
    assert.ok(!JSON.stringify(opened.refused).includes(OWNER.n), name);
  }
  const { door } = await town(t, { owner: false });
  for (const [name, key] of Object.entries(bad)) assert.equal(door.setOwnerKey(key).ok, false, name);
  // None of them was kept: the real key is still the first.
  assert.deepEqual(door.setOwnerKey({ n: OTHER.n, e: OTHER.e }), { ok: true });
});

// ---- a no ----

test('a no ends the job with the token alone, in any case and with spaces; the engine gets the constant no', async (t) => {
  const { place, door, token, questions } = await town(t, { sentences: ['Please post the first reply.', 'Please send the second note.'] });
  const [a, b] = questions;
  const jobA = questionRow(place, a).job_id;
  const slipA = await slipOf(door, token, a);
  const seen = await answer(door, token, { question: a, answer: ' NO ' });
  assert.equal(seen.status, 200, seen.raw);
  assert.deepEqual({ answered: seen.body.answered, answer: seen.body.answer, job: seen.body.job, jobId: seen.body.jobId }, { answered: true, answer: 'no', job: 'failed', jobId: jobA });
  await door.settled();
  assert.deepEqual({ status: questionRow(place, a).status, answer: questionRow(place, a).answer }, { status: 'answered', answer: 'no' });
  assert.equal(jobRow(place, jobA).status, 'failed');
  // The slip that was live is gone: a signed yes with it finds nothing.
  refusedAs(await yes(door, token, a, slipA.slip, sign(slipA.slip)), 403, 'slip-unknown');
  assert.equal(questionRow(place, a).answer, 'no');
  // The other question is untouched and a plain "No" works there too.
  untouched(place, b);
  assert.equal((await answer(door, token, { question: b, answer: 'No' })).status, 200);
  assert.equal(questionRow(place, b).answer, 'no');
});

test('a no is refused for an info question, a question that does not exist and a closed one; other answers are not understood', async (t) => {
  const { place, door, token, questions } = await town(t);
  const [id] = questions;
  fromData(place, (db) => askOwner(db, { ts: Date.now(), key: 'info-2', text: 'What colour is the door?', kind: 'info' }));
  const info = fromData(place, (db) => db.prepare("SELECT id FROM questions WHERE key = 'info-2'").get().id);
  refusedAs(await answer(door, token, { question: info, answer: 'no' }), 409, 'not-a-yes-question');
  refusedAs(await answer(door, token, { question: info, answer: 'red' }), 400, 'answer-not-understood');
  refusedAs(await answer(door, token, { question: info, answer: 'yes' }), 403, 'yes-needs-a-slip');
  assert.equal(questionRow(place, info).status, 'open');
  refusedAs(await answer(door, token, { question: 777, answer: 'no' }), 404, 'no-such-question');
  for (const word of ['maybe', 'yes please', 'nope', '', 'n o']) refusedAs(await answer(door, token, { question: id, answer: word }), 400, 'answer-not-understood');
  for (const body of [{ question: id }, { answer: 'no' }, { question: '1', answer: 'no' }, { question: id, answer: 7 }, []]) {
    refusedAs(await answer(door, token, body), 400, 'answer-not-understood');
  }
  untouched(place, id);
  assert.equal((await answer(door, token, { question: id, answer: 'no' })).status, 200);
  refusedAs(await answer(door, token, { question: id, answer: 'no' }), 409, 'question-closed');
});

test('a slip was issued, the question was answered no, then the signed yes: refused, the slip is gone and the job stays ended', async (t) => {
  const { place, door, token, questions } = await town(t);
  const [id] = questions;
  const jobId = questionRow(place, id).job_id;
  const made = await slipOf(door, token, id);
  assert.equal((await answer(door, token, { question: id, answer: 'no' })).status, 200);
  await door.settled();
  refusedAs(await yes(door, token, id, made.slip, sign(made.slip)), 403, 'slip-unknown');
  assert.equal(questionRow(place, id).answer, 'no');
  assert.equal(jobRow(place, jobId).status, 'failed');
});

// ---- the engine busy, and two at once ----

test('the engine busy after the slip was spent: 503, the slip stays spent, and a new slip works', async (t) => {
  const { place, door, token, questions } = await town(t, { settings: { busyMs: 50 } });
  const [id] = questions;
  const made = await slipOf(door, token, id);
  const other = openData(place.data);
  other.exec('BEGIN IMMEDIATE');
  let seen;
  try {
    seen = await yes(door, token, id, made.slip, sign(made.slip));
  } finally {
    other.exec('ROLLBACK');
    other.close();
  }
  refusedAs(seen, 503, 'town-busy');
  untouched(place, id);
  refusedAs(await yes(door, token, id, made.slip, sign(made.slip)), 409, 'slip-used');
  const fresh = await slipOf(door, token, id);
  assert.equal((await yes(door, token, id, fresh.slip, sign(fresh.slip))).status, 200);
});

test('two answers at the same moment with the same slip: exactly one passes', async (t) => {
  const { place, door, token, questions } = await town(t);
  const [id] = questions;
  const made = await slipOf(door, token, id);
  const seen = await Promise.all([1, 2, 3, 4].map(() => yes(door, token, id, made.slip, sign(made.slip))));
  assert.deepEqual(seen.map((s) => s.status).sort(), [200, 409, 409, 409]);
  for (const refused of seen.filter((s) => s.status === 409)) assert.equal(refused.body.refused[0].rule, 'slip-used');
  await door.settled();
  assert.equal(timeline(place, 'answer').length, 1);
});

test('nothing the door says, in a refusal or a success, holds the token, a slip or a signature', async (t) => {
  const { door, token, questions } = await town(t);
  const [id] = questions;
  const made = await slipOf(door, token, id);
  const signature = sign(made.slip);
  const said = [];
  said.push(await yes(door, token, id, made.slip, nonCanonical(signature)));
  said.push(await yes(door, token, id, made.slip, sign(made.slip, OTHER)));
  said.push(await yes(door, token, id, made.slip, signature));
  said.push(await yes(door, token, id, made.slip, signature));
  for (const seen of said) for (const secret of [token, made.slip, signature]) assert.ok(!seen.raw.includes(secret));
});
