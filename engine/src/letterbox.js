'use strict';
// The letterbox: how a word from the town reaches the owner (docs/adr/0034; the security
// review's finding 13). A question, a reminder, a warning about a purse and a job that was
// given up were lines in the town's data until somebody looked. A town that needs its owner
// and cannot say so is a fault the old system had.
//
// The engine listens to no network and speaks to none, and that stays. So it does the half
// that is its own: each look writes every new word for the owner as one small file into a
// folder, the letterbox. Whatever carries words to him (a message to his phone, the town's
// front) takes the files from there; that carrier is outside the engine.
// - A word is written once. Where the last look stopped is kept in the town's data, and moves
//   only after the files are safely written; a look that is cut short writes the same files
//   again, by the same names, with the same words.
// - Nothing is deleted here. Taking a letter out of the box is the carrier's act.
// - One look starts nothing.

const fs = require('node:fs');
const path = require('node:path');
const { tx } = require('./store');

// The kinds of line on the town's timeline that are for the owner.
const FOR_THE_OWNER = Object.freeze(['question', 'reminder', 'budget_warning', 'budget_notice', 'gave_up']);
const QUESTION_WORDS = 'a question for the owner: ';
const DEFAULT_MOST = 50;
const real = (target) => { try { return fs.realpathSync(target); } catch { return path.resolve(target); } };
const inside = (parent, child) => { const rel = path.relative(real(parent), real(child)); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)); };

// Why a folder may not be the letterbox, or null. It holds words about the owner's own
// matters, so it is kept away from the town's files, its data and any code repository.
function letterboxProblem(townDir, dataDir, boxDir) {
  if (typeof boxDir !== 'string' || !boxDir.trim()) return 'name the letterbox with --to <folder>';
  if (inside(townDir, boxDir) || inside(boxDir, townDir)) return 'the letterbox and the town\'s folder must be apart';
  if (inside(dataDir, boxDir) || inside(boxDir, dataDir)) return 'the letterbox and the data folder must be apart: a carrier takes letters out of the one and must never reach into the other';
  if (fs.existsSync(boxDir) && !fs.statSync(boxDir).isDirectory()) return 'the letterbox is a folder, and that is a file';
  for (let dir = real(boxDir); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, '.git'))) return `the letterbox may not be inside a code repository (${dir})`;
    if (path.dirname(dir) === dir) break;
  }
  return null;
}

// The letter for one line of the timeline.
function letterFor(db, line) {
  const letter = { letter: line.id, at: new Date(line.ts).toISOString(), kind: line.kind, text: line.text, agent: line.agent, job: line.job_id, question: null };
  let q = null;
  if (line.kind === 'question' && line.text.startsWith(QUESTION_WORDS)) {
    q = db.prepare('SELECT id, kind, answers_json, status FROM questions WHERE ts = ? AND text = ?').get(line.ts, line.text.slice(QUESTION_WORDS.length));
  } else if (line.kind === 'reminder') {
    const named = /question (\d+) still waits/.exec(line.text);
    if (named) q = db.prepare('SELECT id, kind, answers_json, status FROM questions WHERE id = ?').get(Number(named[1]));
  }
  if (q) letter.question = { number: q.id, waits_on_it: q.kind === 'yes' ? 'a job' : 'nothing', ready_answers: q.answers_json ? JSON.parse(q.answers_json) : null, still_open: q.status === 'open' };
  return letter;
}

const nameFor = (line) => `letter-${String(line.id).padStart(8, '0')}-${line.kind}.json`;

// One look: writes every new word for the owner into the letterbox, at most `most` of them.
// Returns { posted: [file names], waiting: how many more there are for the next look }.
function post(db, { boxDir, most = DEFAULT_MOST }) {
  if (!Number.isInteger(most) || most < 1) throw new Error('a look posts at least one letter');
  fs.mkdirSync(boxDir, { recursive: true, mode: 0o700 });
  return tx(db, () => {
    const at = db.prepare('SELECT last_line FROM letterbox WHERE id = 1').get();
    const from = at ? at.last_line : 0;
    const marks = FOR_THE_OWNER.map(() => '?').join(', ');
    const lines = db.prepare(`SELECT * FROM timeline WHERE id > ? AND kind IN (${marks}) ORDER BY id ASC LIMIT ?`).all(from, ...FOR_THE_OWNER, most + 1);
    const now = lines.slice(0, most);
    const posted = [];
    for (const line of now) {
      const name = nameFor(line);
      const half = path.join(boxDir, `.${name}.writing`);
      // Written beside its place and then moved into it, so a carrier never takes half a letter.
      fs.writeFileSync(half, `${JSON.stringify(letterFor(db, line), null, 2)}\n`, { mode: 0o600 });
      fs.renameSync(half, path.join(boxDir, name));
      posted.push(name);
    }
    if (now.length) {
      db.prepare('INSERT INTO letterbox (id, last_line) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET last_line = excluded.last_line').run(now[now.length - 1].id);
    }
    const waiting = lines.length > most
      ? db.prepare(`SELECT COUNT(*) AS n FROM timeline WHERE id > ? AND kind IN (${marks})`).get(now[now.length - 1].id, ...FOR_THE_OWNER).n
      : 0;
    return { posted, waiting };
  });
}

module.exports = { post, letterboxProblem, letterFor, FOR_THE_OWNER, DEFAULT_MOST };
