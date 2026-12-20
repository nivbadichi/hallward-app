'use strict';
// The slip (docs/adr/0039 decision 4): what the owner signs to say yes. Pure logic, no HTTP.
//
// A question that waits for the owner's yes gets a slip from the door: a short text that says
// exactly what the yes is for. The owner's key signs those exact bytes; the door takes the yes
// only when the signed slip comes back. A slip is good for one use and two minutes, and only the
// newest slip of a question counts. Slips live in the door's memory and nowhere else: a door that
// is closed forgets them all, and a slip of an earlier door is simply unknown.
//
// Every value in a slip comes from the engine's own rows (the question and its job), never from the
// question's text and never from the job's payload (the payload is the agent's own words).
//
// The text, lines joined by "\n", no trailing newline, in this order:
//
//   HallWard slip 1
//   question: <number>
//   answer: yes
//   job: <job id>
//   kind: <job kind>
//   agent: <agent id>
//   project: <project, or the word none>
//   cost: not recorded
//   issued: <ISO time>
//   expires: <ISO time, issued + 120 seconds>
//   nonce: <64 hex characters>
//
// On the wire a slip is the base64url text (no padding) of its exact UTF-8 bytes.

const crypto = require('node:crypto');

const SLIP_LIFE_MS = 120 * 1000;
const SPENT_KEPT = 256;
const WIRE_MAX_CHARS = 2048;

const PLAIN = /^[A-Za-z0-9_-]{1,64}$/;
// A project named by the engine itself for a job handed on is "job:<number>".
const PROJECT = /^[A-Za-z0-9_:-]{1,64}$/;
const isNumber = (n) => Number.isSafeInteger(n) && n > 0;

// The bytes of a base64url text, only when the text is exactly the canonical way to write them
// (no padding, no other letters, nothing a lenient reader would forgive). Otherwise null.
function canonicalBytes(text, { maxChars = WIRE_MAX_CHARS } = {}) {
  if (typeof text !== 'string' || !text || text.length > maxChars || !/^[A-Za-z0-9_-]+$/.test(text)) return null;
  const bytes = Buffer.from(text, 'base64url');
  return bytes.toString('base64url') === text ? bytes : null;
}

// Makes the slip for one question and its job, both as the engine holds them. Returns
// { ok: true, text, bytes, wire, question, expiresMs, expires } or { ok: false, rule: 'slip-not-plain' }.
function makeSlip({ question, job, now }) {
  const no = { ok: false, rule: 'slip-not-plain' };
  if (!question || !isNumber(question.id) || !job || !isNumber(job.id)) return no;
  if (typeof job.kind !== 'string' || !PLAIN.test(job.kind)) return no;
  if (typeof job.agent !== 'string' || !PLAIN.test(job.agent)) return no;
  const project = job.project === null || job.project === undefined || job.project === '' ? 'none' : job.project;
  if (typeof project !== 'string' || !PROJECT.test(project)) return no;
  const issued = now.getTime();
  const expiresMs = issued + SLIP_LIFE_MS;
  const text = [
    'HallWard slip 1',
    `question: ${question.id}`,
    'answer: yes',
    `job: ${job.id}`,
    `kind: ${job.kind}`,
    `agent: ${job.agent}`,
    `project: ${project}`,
    'cost: not recorded',
    `issued: ${now.toISOString()}`,
    `expires: ${new Date(expiresMs).toISOString()}`,
    `nonce: ${crypto.randomBytes(32).toString('hex')}`,
  ].join('\n');
  const bytes = Buffer.from(text, 'utf8');
  return { ok: true, text, bytes, wire: bytes.toString('base64url'), question: question.id, expiresMs, expires: new Date(expiresMs).toISOString() };
}

const hashOf = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');

// What the door remembers of its slips: one live slip per question (the newest), and the hashes
// of the last few that were spent, so that "used" can be told from "never heard of".
function createSlipBook() {
  const live = new Map();   // question -> { hash, expiresMs }
  const byHash = new Map(); // hash -> question
  const spent = new Set();  // hashes, oldest first

  function drop(question) {
    const had = live.get(question);
    if (!had) return;
    byHash.delete(had.hash);
    live.delete(question);
  }

  return {
    // Keeps a slip as the live one of its question. The older one of that question is then unknown.
    keep(slip) {
      drop(slip.question);
      const hash = hashOf(slip.bytes);
      live.set(slip.question, { hash, expiresMs: slip.expiresMs });
      byHash.set(hash, slip.question);
    },
    // What is known of these exact bytes: { state: 'live', question, expiresMs, hash }, { state: 'spent' }
    // or { state: 'unknown' }.
    look(bytes) {
      const hash = hashOf(bytes);
      if (byHash.has(hash)) {
        const question = byHash.get(hash);
        return { state: 'live', question, expiresMs: live.get(question).expiresMs, hash };
      }
      return { state: spent.has(hash) ? 'spent' : 'unknown' };
    },
    // Spends a live slip: it is no longer live and is remembered as used.
    spend(hash) {
      const question = byHash.get(hash);
      if (question !== undefined) drop(question);
      spent.add(hash);
      while (spent.size > SPENT_KEPT) spent.delete(spent.values().next().value);
    },
    // Forgets the live slip of a question (it was answered another way).
    drop,
    liveCount: () => live.size,
  };
}

module.exports = { makeSlip, createSlipBook, canonicalBytes, SLIP_LIFE_MS, SPENT_KEPT };
