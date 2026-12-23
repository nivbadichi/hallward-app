'use strict';
// The limits on one agent's work, read from its record (docs/adr/0023).
//
//   max_minutes   how long one run may take before it is stopped
//   max_tries     how many times a job is tried before it is given up
//   max_turns     how many steps one run may take before Claude stops it
//
// And one limit of the town, in its settings: limits.max_usd_per_run, the most one run may cost
// before Claude stops it (docs/adr/0031).
//
// A record may leave either empty; then the engine's own number holds. No run is ever without
// a limit: a worker that hangs without dying would otherwise keep its job for ever.

const { isPlainObject } = require('./record');

const DEFAULT_MAX_MINUTES = 30;
const DEFAULT_MAX_TRIES = 3;
const DEFAULT_MAX_TURNS = 40;
const DEFAULT_MAX_USD_PER_RUN = 1;
// The two caps on money that the owner holds, and nobody else: what one run may cost and what the
// town may spend in a day. They live in the town's own settings (town.json: limits.max_usd_per_run
// and budget_per_day), the places the app's Budget tool writes, and nothing else in the engine
// fixes a number of its own. These are what a town starts with, and the range the owner may set.
const BUDGET_DEFAULTS = Object.freeze({ perRunUsd: DEFAULT_MAX_USD_PER_RUN, perDayUsd: 3 });
const BUDGET_RANGE = Object.freeze({
  perRunUsd: Object.freeze({ min: 0.5, max: 20, step: 0.5 }),
  perDayUsd: Object.freeze({ min: 1, max: 20, step: 1 }),
});
// A purse is spoken of once it is four fifths used, before it is empty.
const WARN_AT = 0.8;
const MINUTE_MS = 60 * 1000;

const whole = (v) => (Number.isInteger(v) && v >= 1 ? v : null);
const limitOf = (record, name) => (isPlainObject(record) && isPlainObject(record.limits) ? whole(record.limits[name]) : null);

// How many minutes one run of this agent may take. With the version the job is pinned to as
// well, the shorter of the two holds: a pin never widens what an agent may do (docs/adr/0017).
function maxMinutesOf(record, pinnedRecord = null) {
  const given = [limitOf(record, 'max_minutes'), limitOf(pinnedRecord, 'max_minutes')].filter((v) => v !== null);
  return given.length ? Math.min(...given) : DEFAULT_MAX_MINUTES;
}

// How many times a job for this agent is tried.
function maxTriesOf(record) {
  return limitOf(record, 'max_tries') ?? DEFAULT_MAX_TRIES;
}

// How many steps one run of this agent may take. As with the minutes, the smaller of the record
// and the pinned version holds, and a record that names none gets the engine's own number.
function maxTurnsOf(record, pinnedRecord = null) {
  const given = [limitOf(record, 'max_turns'), limitOf(pinnedRecord, 'max_turns')].filter((v) => v !== null);
  return given.length ? Math.min(...given) : DEFAULT_MAX_TURNS;
}

const isAmount = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;

// The most one run in this town may cost, in US dollars.
function maxUsdPerRunOf(settings) {
  const v = isPlainObject(settings) && isPlainObject(settings.limits) ? settings.limits.max_usd_per_run : undefined;
  return isAmount(v) ? v : DEFAULT_MAX_USD_PER_RUN;
}

// The caps as the town holds them now: what to show and what to enforce. A day with no limit set
// is null (no money to spend: the guard's own "no"); a run's cap falls back to its default.
function budgetCapsOf(settings) {
  const day = isPlainObject(settings) && isAmount(settings.budget_per_day) ? settings.budget_per_day : null;
  return { perRunUsd: maxUsdPerRunOf(settings), perDayUsd: day };
}

// Where today stands against the day's limit, in one word: 'no-limit' (no money to spend), 'ok',
// 'near' (four fifths used or more) or 'stopped' (all of it used). A hair of float is not held
// against the owner: 2.4 of 3 is four fifths.
function dayStanding(spent, cap) {
  if (typeof cap !== 'number' || !Number.isFinite(cap) || cap <= 0) return 'no-limit';
  const used = typeof spent === 'number' && Number.isFinite(spent) ? spent : 0;
  if (used + 1e-9 >= cap) return 'stopped';
  return used + 1e-9 >= WARN_AT * cap ? 'near' : 'ok';
}

// Why an amount cannot be one of the owner's caps, or null. kind: 'perRunUsd' or 'perDayUsd'.
function capProblem(kind, value) {
  const range = BUDGET_RANGE[kind];
  if (!range) return `there is no cap called "${kind}"`;
  const words = kind === 'perRunUsd' ? 'what one run may cost' : 'what the town may spend in a day';
  const shape = `${words} is an amount of US dollars from ${range.min} to ${range.max}, in steps of ${range.step}`;
  if (typeof value !== 'number' || !Number.isFinite(value)) return shape;
  if (value < range.min || value > range.max) return shape;
  // Whole steps only, so a float never drifts a cent: 0.5 steps and whole dollars are exact in binary.
  if (Math.abs(value / range.step - Math.round(value / range.step)) > 1e-9) return shape;
  return null;
}

// What the owner is told, in his own two languages, when a day's money is nearly or wholly used.
// The Hebrew is its own line, wrapped as a right-to-left isolate so it reads right to left whatever
// English is around it. Nothing that changes between two looks (the amount used so far) is in the
// words: the same words said twice on one day are one notice (the worker says each once).
const RTL_OPEN = '\u2067';
const RTL_CLOSE = '\u2069';
const hebrewWhose = (whose) => {
  if (whose === 'the town') return 'העיירה';
  if (typeof whose === 'string' && whose.startsWith('the district ')) return `המחוז ${whose.slice('the district '.length)}`;
  return String(whose);
};
function budgetWords(kind, { whose, cap }) {
  if (kind === 'near') {
    return {
      en: `${whose} has used more than four fifths of today's budget of ${cap}. When it is used up, jobs wait until a new day or a budget you raise.`,
      he: `${RTL_OPEN}${hebrewWhose(whose)}: נוצלו יותר מארבע חמישיות מהתקציב של היום (${cap} דולר). כשהוא יתמצה, העבודות ימתינו ליום חדש או לתקציב שתעלה.${RTL_CLOSE}`,
    };
  }
  return {
    en: 'Jobs wait until there is money: a new day, or a budget you raise. Nothing was lost.',
    he: `${RTL_OPEN}${hebrewWhose(whose)}: התקציב של היום נוצל במלואו. העבודות ממתינות, ושום דבר לא אבד. הן יימשכו ביום חדש, או כשתעלה את התקציב במסך התקציב.${RTL_CLOSE}`,
  };
}

// How the town's work is paid for (docs/adr/0050). 'plan' is the owner's own Claude subscription and
// the way a town starts: nothing is counted in dollars, and the owner's real limits (the 5-hour
// window and the week) are what the guard watches. 'key' is for a paid API key (an outside client's
// install): the two caps on money above hold there, as before.
const BILLING_MODES = Object.freeze(['plan', 'key']);
const billingOf = (settings) => (isPlainObject(settings) && settings.billing_mode === 'key' ? 'key' : 'plan');

module.exports = {
  BILLING_MODES, billingOf,
  maxMinutesOf, maxTriesOf, maxTurnsOf, maxUsdPerRunOf, isAmount, budgetCapsOf, dayStanding, capProblem, budgetWords,
  DEFAULT_MAX_MINUTES, DEFAULT_MAX_TRIES, DEFAULT_MAX_TURNS, DEFAULT_MAX_USD_PER_RUN, BUDGET_DEFAULTS, BUDGET_RANGE, WARN_AT, MINUTE_MS,
};
