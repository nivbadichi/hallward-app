'use strict';
// The owner's own Claude limits, as the engine reads them (docs/adr/0050).
//
// When HallWard works on the person's own Claude plan, what can run out is not a dollar budget but
// the plan's two windows, which all of the person's Claude work shares: the 5-hour session and the
// week. This file holds the pure parts: what a reading looks like, where it stands against the
// owner's guard, what a run usually takes, and the words. It starts nothing and reads nothing from
// disk; usage-probe.js asks Claude, and the worker and the door keep the readings.
//
// A reading: { session: { pct, resetsAt } | null, week: { pct, resetsAt } | null, at }
//   pct       0 to 100, as Claude states it
//   resetsAt  milliseconds since 1970 when that window starts again
//   at        milliseconds since 1970 when it was read
// A reading comes from one of two places, both Claude's own: the answer to `claude -p "/usage"`
// (parseProbe: a structured usage_report, no model turn, nothing spent) or the rate_limit_event
// lines of a run's own output (parseEvents: only the windows Claude chose to state).

const { isPlainObject } = require('./record');

// The owner's guard. HallWard stops starting work when either window is this used, so that the rest
// of the person's Claude work keeps room; it speaks ten points before that. The owner moves the
// pause line in the Budget tool; there is no way to switch the guard off.
const USAGE_DEFAULTS = Object.freeze({ pausePct: 90 });
const USAGE_RANGE = Object.freeze({ min: 50, max: 95, step: 5 });
const WARN_GAP = 10;
// A reading older than this is not trusted to say how full a window is now: other Claude work moves it.
const FRESH_MS = 10 * 60 * 1000;

const isPct = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100;

// Why a number cannot be the pause line, or null.
function pauseProblem(value) {
  const shape = `the pause line is a share of your Claude limits from ${USAGE_RANGE.min} to ${USAGE_RANGE.max} percent, in steps of ${USAGE_RANGE.step}`;
  if (typeof value !== 'number' || !Number.isFinite(value)) return shape;
  if (value < USAGE_RANGE.min || value > USAGE_RANGE.max) return shape;
  if (Math.abs(value / USAGE_RANGE.step - Math.round(value / USAGE_RANGE.step)) > 1e-9) return shape;
  return null;
}

// The guard as the town holds it: { pausePct, warnPct }.
function usageCapsOf(settings) {
  const given = isPlainObject(settings) && isPlainObject(settings.usage_guard) ? settings.usage_guard.pause_pct : undefined;
  const pausePct = pauseProblem(given) === null ? given : USAGE_DEFAULTS.pausePct;
  return { pausePct, warnPct: pausePct - WARN_GAP };
}

// One window out of a pair of numbers, or null when the percent is not what it should be.
function windowOf(pct, resetsAt) {
  if (!isPct(pct)) return null;
  return { pct, resetsAt: Number.isFinite(resetsAt) && resetsAt > 0 ? resetsAt : null };
}

const toMs = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value < 1e12 ? value * 1000 : value;
  if (typeof value === 'string') { const t = Date.parse(value); return Number.isNaN(t) ? null : t; }
  return null;
};

// A reading from the answer to `claude -p "/usage" --output-format stream-json --verbose`: the line
// that carries usage_report.rate_limits.limits. The session and the week for all models are used; a
// limit for one model alone (weekly_scoped) is not the person's whole room.
function parseProbe(output, at) {
  for (const line of String(output || '').split('\n')) {
    if (!line.includes('usage_report')) continue;
    let one;
    try { one = JSON.parse(line); } catch { continue; }
    const report = isPlainObject(one) ? one.usage_report : null;
    const limits = isPlainObject(report) && isPlainObject(report.rate_limits) && Array.isArray(report.rate_limits.limits) ? report.rate_limits.limits : null;
    if (!limits) continue;
    const pick = (kind) => {
      const found = limits.find((l) => isPlainObject(l) && l.kind === kind);
      return found ? windowOf(found.percent, toMs(found.resets_at)) : null;
    };
    return { session: pick('session'), week: pick('weekly_all'), at };
  }
  return parseProbeText(output, at);
}

// Claude fills the structured limits only when it already has a fresh answer from its account; a cold
// start answers `limits: null` but still writes the same figures in words ("Current session: 8% used").
// The percents are what the guard needs, so they are read from the words; the reset times are written
// there in the person's local clock and are left unknown (null) rather than guessed.
function parseProbeText(output, at) {
  const text = String(output || '');
  const read = (label) => {
    const m = text.match(new RegExp(`${label}: (\\d{1,3}(?:\\.\\d+)?)% used`));
    return m ? windowOf(Number(m[1]), null) : null;
  };
  const session = read('Current session');
  const week = read('Current week \\(all models\\)');
  return session || week ? { session, week, at } : null;
}

// A reading from the rate_limit_event lines of a run's output: Claude's own words for where the two
// windows stand when the run reported them. Only the windows it names are in the reading. The last
// such line holds the freshest word.
function parseEvents(output, at) {
  let found = null;
  for (const line of String(output || '').split('\n')) {
    if (!line.includes('rate_limit_event')) continue;
    let one;
    try { one = JSON.parse(line); } catch { continue; }
    const info = isPlainObject(one) && one.type === 'rate_limit_event' ? one.rate_limit_info : null;
    if (!isPlainObject(info)) continue;
    const windows = isPlainObject(info.unifiedWindows) ? info.unifiedWindows : {};
    const from = (w) => (isPlainObject(w) && typeof w.utilization === 'number' ? windowOf(Math.round(w.utilization * 1000) / 10, toMs(w.resetsAt)) : null);
    const reading = { session: from(windows.five_hour), week: from(windows.seven_day), at };
    // An event that names no window itself says which one it speaks of.
    if (!reading.session && !reading.week && typeof info.utilization === 'number') {
      const lone = windowOf(Math.round(info.utilization * 1000) / 10, toMs(info.resetsAt));
      if (info.rateLimitType === 'five_hour') reading.session = lone;
      if (info.rateLimitType === 'seven_day') reading.week = lone;
    }
    if (reading.session || reading.week) found = reading;
  }
  return found;
}

// Two readings made one: where a window of the newer is missing, the older one's stays while it has
// not reset.
function merge(older, newer) {
  if (!newer) return older || null;
  if (!older) return newer;
  return {
    session: newer.session || (older.session && older.session.resetsAt > newer.at ? older.session : null),
    week: newer.week || (older.week && older.week.resetsAt > newer.at ? older.week : null),
    at: newer.at,
  };
}

// How full a window is now. A window that has reset since it was read is empty again.
function pctNow(window, now) {
  if (!window) return null;
  if (window.resetsAt !== null && window.resetsAt <= now) return 0;
  return window.pct;
}

// Where the owner's limits stand against the guard, in one word and the window that decides it:
//   'unknown'  nothing was read, or what was read is too old to trust
//   'ok'       both windows are below the warning line
//   'near'     a window is at or past the warning line
//   'paused'   a window is at or past the pause line: nothing new starts until it resets
function standingOf(reading, caps, now) {
  if (!reading || !Number.isFinite(now)) return { state: 'unknown' };
  const parts = [['session', reading.session], ['week', reading.week]]
    .map(([which, window]) => ({ which, pct: pctNow(window, now), resetsAt: window ? window.resetsAt : null }))
    .filter((p) => p.pct !== null);
  if (!parts.length) return { state: 'unknown' };
  const top = parts.reduce((a, b) => (b.pct > a.pct ? b : a));
  const base = { window: top.which, pct: top.pct, resetsAt: top.resetsAt, readAt: reading.at, session: pctNow(reading.session, now), week: pctNow(reading.week, now) };
  // Other Claude work moves a window, so an old reading says nothing about now.
  if (now - reading.at > FRESH_MS) return { state: 'unknown', ...base, stale: true };
  if (top.pct >= caps.pausePct) return { state: 'paused', ...base };
  if (top.pct >= caps.warnPct) return { state: 'near', ...base };
  return { state: 'ok', ...base };
}

// What a run usually takes of each window, from the runs HallWard measured: the middle of the
// changes, with how many runs it rests on. Fewer than three is no estimate at all.
// samples: [{ kind, session, week }], changes in points of percent, one per measured run.
const MIN_SAMPLES = 3;
function estimateShare(samples, kind = null) {
  const middle = (values) => {
    const sorted = values.filter((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
    if (sorted.length < MIN_SAMPLES) return null;
    const mid = Math.floor(sorted.length / 2);
    return Math.round((sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2) * 10) / 10;
  };
  const list = Array.isArray(samples) ? samples : [];
  const same = kind ? list.filter((s) => s.kind === kind) : [];
  const use = same.length >= MIN_SAMPLES ? same : list;
  const session = middle(use.map((s) => s.session));
  const week = middle(use.map((s) => s.week));
  if (session === null && week === null) return null;
  return { session, week, runs: use.length, forKind: use === same && kind !== null };
}

// The text Claude puts in a run's answer when a window ends the run.
const LIMIT_WORDS = /hit your [a-z]+[a-z ]*limit/i;
const limitHitIn = (text) => LIMIT_WORDS.test(String(text || ''));

// What the owner is told, in his two languages. The Hebrew is its own line wrapped as a right to
// left isolate. Nothing that changes between two looks (the percent so far) is in the words, so the
// same notice is said once for a window until it resets. `resets` is the reset time, already written.
const RTL_OPEN = '\u2067';
const RTL_CLOSE = '\u2069';
const WINDOW_EN = { session: 'your 5-hour Claude limit', week: 'your weekly Claude limit' };
const WINDOW_HE = { session: 'מגבלת 5 השעות של Claude', week: 'המגבלה השבועית של Claude' };
function usageWords(kind, { window, resets, pausePct, warnPct }) {
  const en = WINDOW_EN[window] || WINDOW_EN.session;
  const he = WINDOW_HE[window] || WINDOW_HE.session;
  if (kind === 'near') {
    return {
      en: `${en} is more than ${warnPct} percent used (all your Claude work counts, not only HallWard's). HallWard will pause new jobs at ${pausePct} percent, so the rest of your Claude work keeps room. It resets ${resets}.`,
      he: `${RTL_OPEN}שימו לב: ${he} מנוצלת מעל ${warnPct} אחוז (כל העבודה שלך ב-Claude נספרת, לא רק של HallWard). ב-${pausePct} אחוז HallWard תעצור עבודות חדשות, כדי שיישאר מקום לשאר העבודה שלך ב-Claude. האיפוס: ${resets}.${RTL_CLOSE}`,
    };
  }
  return {
    en: `HallWard paused new jobs: ${en} is ${pausePct} percent used or more, and HallWard keeps the rest for your other Claude work. Nothing was lost. Jobs wait and start again after it resets (${resets}), or when you raise the pause line in the Budget tool.`,
    he: `${RTL_OPEN}HallWard עצרה עבודות חדשות: ${he} מנוצלת ${pausePct} אחוז ומעלה, ו-HallWard משאירה את השאר לעבודה האחרת שלך ב-Claude. שום דבר לא אבד. העבודות ממתינות וימשכו אחרי האיפוס (${resets}), או כשתעלה את קו העצירה במסך התקציב.${RTL_CLOSE}`,
  };
}

module.exports = {
  USAGE_DEFAULTS, USAGE_RANGE, WARN_GAP, FRESH_MS, MIN_SAMPLES,
  pauseProblem, usageCapsOf, parseProbe, parseEvents, merge, pctNow, standingOf, estimateShare, limitHitIn, usageWords,
};
