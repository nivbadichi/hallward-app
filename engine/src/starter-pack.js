'use strict';
// The starter pack (docs/adr/0046): what a new person starts with, and what the town really holds.
//
//   gear      each agent's first four skills, read from the agent's own record. The first two are in hand
//             from the start. The third opens after three finished jobs of that agent, the fourth after a
//             week in the town. Opening is free and by use only, and it is never undone: the count of
//             finished jobs and the days of a town only grow.
//   defaults  the safe settings, each read from where the town really holds it: the daily limit from the
//             town's settings, and "ask first", "never" from the engine's own table of job kinds
//             (job-kinds.js). A row that nothing in the town backs is not made.
//   jobs      the starter jobs: one small sentence per agent, handed to the lead as the owner's own words
//             are. None asks for a send, a post or a publish (that kind of job needs a yes), and none is
//             longer than the sentence box takes.
//
// This file only reads and decides. It writes nothing and starts nothing.

const { levelOf, NEVER_KINDS } = require('./job-kinds');
const { isAmount, billingOf } = require('./limits');
const { usageCapsOf } = require('./usage');
const { isPlainObject } = require('./record');

const DAY_MS = 24 * 60 * 60 * 1000;
// The longest sentence the first start's box takes.
const SENTENCE_MAX = 200;

// The two slots that are not in hand at the start, and what opens each.
const UNLOCKS = Object.freeze([
  Object.freeze({ slot: 3, rule: 'jobs', need: 3 }),
  Object.freeze({ slot: 4, rule: 'days', need: 7 }),
]);
const IN_HAND = 2;

// The days a town has stood, as whole days since its first change was written. Null when the town
// has no first change on record: nothing is guessed.
function daysStood(firstChangeAt, now) {
  const first = Date.parse(firstChangeAt);
  if (!Number.isFinite(first) || !(now instanceof Date) || !Number.isFinite(now.getTime())) return null;
  return Math.max(0, Math.floor((now.getTime() - first) / DAY_MS));
}

// One agent's slots. `skills` is the agent's own list; `jobsDone` the finished jobs of that agent;
// `days` the whole days the town has stood (or null). A slot is "hand" (in hand from the start),
// "open" (earned) or "locked" (with how far it has come).
function gearOf(skills, jobsDone, days) {
  const list = Array.isArray(skills) ? skills.filter((s) => typeof s === 'string' && s) : [];
  const slots = [];
  list.slice(0, IN_HAND).forEach((skill) => slots.push({ skill, state: 'hand' }));
  for (const u of UNLOCKS) {
    const skill = list[u.slot - 1];
    if (skill === undefined) break;
    const have = u.rule === 'jobs' ? jobsDone : days;
    const known = Number.isInteger(have) && have >= 0;
    const open = known && have >= u.need;
    slots.push({ skill, state: open ? 'open' : 'locked', rule: u.rule, need: u.need, have: known ? Math.min(have, u.need) : null });
  }
  return slots;
}

// The safe settings, each row from where the town holds it.
//   lamp "on"   the setting is held and nothing is waiting on the owner
//   lamp "yes"  the owner's yes decides it
function defaultsOf(settings) {
  const rows = [];
  const limit = isPlainObject(settings) && isAmount(settings.budget_per_day) ? settings.budget_per_day : null;
  if (billingOf(settings) === 'plan') {
    // On the owner's own Claude plan no dollars are counted (docs/adr/0050): the setting that holds is where HallWard pauses.
    rows.push({ key: 'limit', label: 'Pause line', value: `${usageCapsOf(settings).pausePct}% of your Claude limits`, lamp: 'on' });
  } else {
    rows.push({ key: 'limit', label: 'Daily limit', value: limit === null ? 'Not set' : `$${limit.toFixed(2)} a day`, lamp: limit === null ? 'yes' : 'on' });
  }
  // The guard's table: a job of this kind parks until the owner says yes.
  if (levelOf('send_or_post') === 'ask') rows.push({ key: 'send', label: 'Sending and posting', value: 'Ask first', lamp: 'yes' });
  // What is never a kind of job at all, so no job and no agent can do it.
  if (NEVER_KINDS.includes('delete')) rows.push({ key: 'delete', label: 'Deleting', value: 'Never', lamp: 'on' });
  if (NEVER_KINDS.includes('move_money')) rows.push({ key: 'money', label: 'Moving money', value: 'Never', lamp: 'on' });
  return rows;
}

// The starter jobs. `agent` is the one the owner is told takes it; the sentence goes to the lead.
const STARTER_JOBS = Object.freeze([
  { agent: 'douglas', title: 'A morning brief for today', line: 'Douglas \u00b7 what is on, what waits', sentence: 'Douglas, give me a morning brief for today: what is on and what waits.' },
  { agent: 'prudence', title: 'Turn a messy list into clear tasks', line: 'Prudence \u00b7 clear tasks, each with a next step', sentence: 'Prudence, turn a messy list of mine into clear tasks, each with a next step.' },
  { agent: 'ambrose', title: 'Explain one idea from my notes, then quiz me', line: 'Ambrose \u00b7 five questions', sentence: 'Ambrose, explain one idea from my notes, then quiz me with five questions.' },
  { agent: 'pippa', title: 'Draft one post about my week', line: 'Pippa \u00b7 a draft only, never posted', sentence: 'Pippa, write one short draft about my week for me to read. A draft only; it goes nowhere.' },
  { agent: 'nigel', title: 'What does this project folder do?', line: 'Nigel \u00b7 reads only, changes nothing', sentence: 'Nigel, tell me what one of my project folders does. Read only; change nothing.' },
  { agent: 'sterling', title: 'Check a folder for things not to share', line: 'Sterling \u00b7 keys, passwords, private notes', sentence: 'Sterling, look through one folder of mine for keys, passwords and private notes that should stay private.' },
  { agent: 'rupert', title: 'Score one business idea', line: 'Rupert \u00b7 go, test or no-go, with reasons', sentence: 'Rupert, score one business idea of mine: go, test or no-go, with reasons.' },
].map((j) => Object.freeze(j)));

// Everything the starter read shows, from the town's own parts. `records` are the agent records,
// `jobs` the queue's rows, `settings` the town's settings, `firstChangeAt` the first row of the
// change log (or null), `now` a Date.
function starterOf({ records, jobs, settings, firstChangeAt, now }) {
  const days = daysStood(firstChangeAt, now);
  const agents = records.map((r) => {
    const done = jobs.filter((j) => j.agent === r.id && j.status === 'done').length;
    return { id: r.id, gear: gearOf(r.skills, done, days) };
  });
  const ids = new Set(records.map((r) => r.id));
  return {
    days,
    agents,
    defaults: defaultsOf(settings),
    jobs: STARTER_JOBS.filter((j) => ids.has(j.agent)).map((j) => ({ agent: j.agent, title: j.title, line: j.line, sentence: j.sentence })),
  };
}

module.exports = { starterOf, gearOf, defaultsOf, daysStood, STARTER_JOBS, UNLOCKS, IN_HAND, SENTENCE_MAX };
