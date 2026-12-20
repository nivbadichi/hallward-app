'use strict';
// Questions for the owner (docs/adr/0023, 0026, 0030). One row per thing asked. The key holds a
// question to one, however often the same thing is noticed, and each new question leaves one
// line on the timeline.
//
// Two kinds:
//   yes    a job waits on it. The job is parked, and only the owner's answer to this very
//          question moves it: "yes" puts it back in the queue, "no" ends it. No other answer,
//          no other question, and nothing an agent says can.
//   info   nothing waits on it. The owner's answer closes it and is kept.
//
// A question that stays open is reminded of a set number of times, and then no more: the owner
// is never nagged for ever.

const { tx } = require('./store');
const { createQueue } = require('./jobs');

const YES_ANSWERS = Object.freeze(['yes', 'no']);
const DEFAULT_MAX_REMINDERS = 3;
const DEFAULT_REMIND_EVERY_MS = 24 * 60 * 60 * 1000;
// The key of the question a job's yes hangs on. One job, one question.
const yesKey = (jobId) => `yes:${jobId}`;

// Asks once. Returns true when the question is new, false when it was already asked.
function askOwner(db, { ts, key, job = null, agent = null, text, kind = 'info', answers = null }) {
  if (typeof key !== 'string' || !key || typeof text !== 'string' || !text.trim()) throw new Error('a question for the owner needs a key and its words');
  if (!['info', 'yes'].includes(kind)) throw new Error('a question is of the kind info or yes');
  const ready = kind === 'yes' ? YES_ANSWERS : answers;
  const made = db.prepare('INSERT OR IGNORE INTO questions (ts, key, job_id, agent, text, kind, answers_json) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(ts, key, job, agent, text, kind, Array.isArray(ready) && ready.length ? JSON.stringify(ready) : null);
  if (made.changes !== 1) return false;
  db.prepare('INSERT INTO timeline (ts, agent, job_id, kind, text) VALUES (?, ?, ?, ?, ?)').run(ts, agent, job, 'question', `a question for the owner: ${text}`);
  return true;
}

const withAnswers = (q) => q && { ...q, answers: q.answers_json ? JSON.parse(q.answers_json) : null };

// The open questions, oldest first.
function openQuestions(db) {
  return db.prepare("SELECT * FROM questions WHERE status = 'open' ORDER BY id ASC").all().map(withAnswers);
}

// Whether the owner said yes to this job. Only his own answer to the job's own question counts.
function approvedByOwner(db, jobId) {
  const q = db.prepare("SELECT answer FROM questions WHERE key = ? AND kind = 'yes' AND status = 'answered'").get(yesKey(jobId));
  return Boolean(q) && q.answer === 'yes';
}

// The owner answers one question. It covers that question and nothing else.
// Returns { ok: true, question, job: what happened to the job that waited, or null } or { ok: false, reason }.
function answerQuestion(db, { id, answer, now }) {
  const no = (reason) => ({ ok: false, reason });
  if (!Number.isInteger(id)) return no('name the question by its number');
  const said = typeof answer === 'string' ? answer.trim() : '';
  if (!said) return no('an answer says something');
  if (Buffer.byteLength(said, 'utf8') > 4096) return no('an answer may be at most 4096 bytes');
  return tx(db, () => {
    const q = db.prepare('SELECT * FROM questions WHERE id = ?').get(id);
    if (!q) return no(`there is no question ${id}`);
    if (q.status !== 'open') return no(`question ${id} was already answered (${q.answer})`);
    const word = said.toLowerCase();
    if (q.kind === 'yes' && !YES_ANSWERS.includes(word)) return no(`question ${id} asks for a yes or a no; a job waits on it, and nothing else moves that job`);
    const kept = q.kind === 'yes' ? word : said;
    const t = now();
    db.prepare("UPDATE questions SET status = 'answered', answer = ?, answered_ts = ? WHERE id = ? AND status = 'open'").run(kept, t, id);
    const line = db.prepare('INSERT INTO timeline (ts, agent, job_id, kind, text) VALUES (?, ?, ?, ?, ?)');
    let job = null;
    if (q.kind === 'yes') {
      const queue = createQueue(db, { now });
      const waiting = queue.get(q.job_id);
      if (waiting && waiting.status === 'waiting_approval') {
        if (kept === 'yes') { queue.resumeApproved(q.job_id); job = 'queued'; } else { queue.reject(q.job_id, 'the owner said no'); job = 'failed'; }
      }
    }
    line.run(t, q.agent, q.job_id, 'answer', `the owner answered question ${id}: ${kept}${job === 'queued' ? `. Job ${q.job_id} is back in the queue` : job === 'failed' ? `. Job ${q.job_id} will not be done` : ''}`);
    return { ok: true, question: id, kind: q.kind, answer: kept, job, jobId: q.kind === 'yes' ? q.job_id : null };
  });
}

// One look at the open questions: each that has waited long enough since it was asked, or since
// its last reminder, is reminded of once more, up to `max` times. After that it stays open and
// is not mentioned again. Returns { reminded: [{ id, times }], silent: how many are open and past their reminders }.
function remindOpen(db, { now, max = DEFAULT_MAX_REMINDERS, everyMs = DEFAULT_REMIND_EVERY_MS }) {
  return tx(db, () => {
    const t = now();
    const reminded = [];
    let silent = 0;
    const bump = db.prepare('UPDATE questions SET reminders = reminders + 1, last_reminder_ts = ? WHERE id = ?');
    const line = db.prepare('INSERT INTO timeline (ts, agent, job_id, kind, text) VALUES (?, ?, ?, ?, ?)');
    for (const q of openQuestions(db)) {
      if (q.reminders >= max) { silent += 1; continue; }
      if (t - (q.last_reminder_ts ?? q.ts) < everyMs) continue;
      bump.run(t, q.id);
      const times = q.reminders + 1;
      line.run(t, q.agent, q.job_id, 'reminder', `reminder ${times} of ${max}: question ${q.id} still waits for the owner: ${q.text}${times === max ? ' (this is the last reminder)' : ''}`);
      reminded.push({ id: q.id, times, last: times === max });
    }
    return { reminded, silent };
  });
}

module.exports = { askOwner, openQuestions, approvedByOwner, answerQuestion, remindOpen, yesKey, YES_ANSWERS, DEFAULT_MAX_REMINDERS, DEFAULT_REMIND_EVERY_MS };
