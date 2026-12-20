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

module.exports = {
  maxMinutesOf, maxTriesOf, maxTurnsOf, maxUsdPerRunOf, isAmount,
  DEFAULT_MAX_MINUTES, DEFAULT_MAX_TRIES, DEFAULT_MAX_TURNS, DEFAULT_MAX_USD_PER_RUN, WARN_AT, MINUTE_MS,
};
