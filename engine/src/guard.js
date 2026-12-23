'use strict';
// The guard: the questions asked before any job starts (docs/adr/0018).
//
//   judge({ town, job, pinned, spent, at, startedBy })
//
// It only decides. It reads nothing and writes nothing: the worker hands it the town as checked,
// the job, the agent as pinned, what was spent today, the time, and who is starting the job.
// It answers { start: true, level, tools } or { start: false, hold, reason }:
//   hold 'waits'    the job stays in the queue and is looked at again later
//   hold 'budget'   the job waits for money: today's budget is used up, or none was set
//   hold 'cannot'   the job cannot run as things stand; it stays in the queue and says why
//   hold 'yes'      the job needs the owner's yes; the worker parks it and asks him (docs/adr/0030)
//
// The questions, in order:
//   1. Is this kind of job in the engine's table? Its level comes from there and nowhere else.
//   2. Is the agent, as it is now, there and active? A paused agent's job waits.
//   3. Does the agent, as it is now, still hold this kind of job, within its highest level?
//   4. Is the town open? Frozen or paused, nothing starts except what the owner starts himself.
//   5. Is it quiet hours? Then too, only what the owner starts himself.
//   6. Is there money left today, for the agent, its district and the town? No budget set means
//      no money to spend: the stop is the same. This holds for the owner's own starts as well.
//   7. Is this a job at level "ask"? Then it starts only after the owner said yes to this very
//      job. Until then it is parked: it never reaches a body, so it holds no tool at all.
// And when the job may start: which tools. Never more than the agent's record allows now, and
// never more than the version the job is pinned to had.

const { levelOf, levelRank } = require('./job-kinds');
const { ACTING_TOOLS, isPlainObject } = require('./record');
const { CENT, ownRunUsd, centsDown } = require('./own-computer');
const { maxUsdPerRunOf } = require('./limits');

const CLOCK = /^([01][0-9]|2[0-3]):([0-5][0-9])$/;

// The time of day and the date in a time zone: { minutes: since midnight, day: 'YYYY-MM-DD' }.
function localTime(at, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(at);
  const get = (type) => parts.find((part) => part.type === type).value;
  return { minutes: Number(get('hour')) * 60 + Number(get('minute')), day: `${get('year')}-${get('month')}-${get('day')}` };
}

function isTimeZone(zone) {
  if (typeof zone !== 'string' || !zone.trim()) return false;
  try { new Intl.DateTimeFormat('en-CA', { timeZone: zone }); return true; } catch { return false; }
}

// What is wrong with a town's time settings, or null. Both may be absent: a town with no time
// zone counts its days in UTC, and a town with no quiet hours has none.
function timeSettingsProblem(settings) {
  const zone = settings.time_zone;
  const quiet = settings.quiet_hours;
  if (zone !== undefined && zone !== null && !isTimeZone(zone)) return 'time_zone must be the name of a time zone, like Europe/Athens';
  if (quiet === undefined || quiet === null) return null;
  if (!isPlainObject(quiet) || Object.keys(quiet).sort().join(',') !== 'from,to'
    || !CLOCK.test(quiet.from) || !CLOCK.test(quiet.to) || quiet.from === quiet.to) {
    return 'quiet_hours must be empty, or hold two different times: from and to, each written HH:MM';
  }
  if (!isTimeZone(zone)) return 'quiet_hours need the town\'s time_zone, so that the hours mean the same on every machine';
  return null;
}

const zoneOf = (settings) => (isTimeZone(settings.time_zone) ? settings.time_zone : 'UTC');

// The town's own date at a moment: the day a budget belongs to.
function townDay(settings, at) {
  return localTime(at, zoneOf(settings)).day;
}

function isQuiet(settings, at) {
  const quiet = settings.quiet_hours;
  if (!isPlainObject(quiet)) return false;
  const toMinutes = (clock) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
  const [from, to, now] = [toMinutes(quiet.from), toMinutes(quiet.to), localTime(at, zoneOf(settings)).minutes];
  return from < to ? now >= from && now < to : now >= from || now < to;
}

const amount = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
// An amount as the owner reads it: what floats add up to, shown to the cent.
const shown = (usd) => Math.round(usd * 100) / 100;

// The three purses a job of this agent is paid from, as [whose, the day's budget, used today].
function pursesOf(town, record, spent = {}) {
  const district = town.districts.find((d) => d.id === record.district);
  return [
    [`${record.id}`, record.budget_per_day, amount(spent.agent)],
    [`the district ${record.district}`, district ? district.budget_per_day : null, amount(spent.district)],
    ['the town', town.settings.budget_per_day, amount(spent.town)],
  ];
}

// The purses that are nearly used up: at or past the given share of the day's budget, and not
// yet empty. An empty purse is the guard's own "no"; this is the word before it.
function nearlyUsed(town, record, spent, share) {
  return pursesOf(town, record, spent)
    .filter(([, cap, used]) => typeof cap === 'number' && cap > 0 && used >= share * cap - 1e-9 && used < cap)
    .map(([whose, cap, used]) => ({ whose, cap, used }));
}

// approved: whether the owner said yes to this very job (questions.js). Only the worker says so,
// from the town's data; nothing a job or an agent carries can.
// ownComputer: the run would be on the person's own computer (docs/adr/0040, docs/adr/0045), in
// either way (the plan or the key). There the day of the computer (the town's own daily limit, which
// the owner sets) holds on top of every purse, and the run is told what it may spend: the smallest of
// the town's cap on a run (one dollar until the owner sets another) and what is left today in each
// purse and in the day, in whole cents. A job with less than one cent left does not start. The answer
// then carries it: { start: true, level, tools, usd }.
// planBilling: the run is a real run on the owner's own Claude plan and the town is paid for by it
// (docs/adr/0050). Then no dollar is counted: the purses and the day's money are not asked, and what
// is asked instead is where the owner's own Claude limits stand (`usage`, from usage.js standingOf):
// a window at or past the owner's pause line holds the job until it resets. The same holds for his
// own start. With no reading ('unknown') the job starts: the guard cannot stop on what it cannot read.
function judge({ town, job, pinned, spent = {}, at, startedBy = 'engine', approved = false, ownComputer = false, planBilling = false, usage = null }) {
  const no = (hold, reason) => ({ start: false, hold, reason });
  const byOwner = startedBy === 'owner';

  // 1. The kind, and its level, from the table in code.
  let level;
  try { level = levelOf(job.kind); } catch (error) { return no('cannot', error.message); }

  // 2. The agent as it is now.
  const now = town.agents.map((entry) => entry.record).find((record) => isPlainObject(record) && record.id === job.agent);
  if (!now) return no('cannot', `there is no agent "${job.agent}" in this town`);
  if (now.status === 'retired') return no('cannot', `${now.id} is retired and takes no work`);
  if (now.status === 'draft') return no('cannot', `${now.id} is a draft and takes no work until the owner activates it`);
  if (now.status === 'paused') return no('waits', `${now.id} is paused`);

  // 3. What the agent may do now.
  if (!now.job_kinds.includes(job.kind)) return no('cannot', `${now.id} no longer holds the kind of job "${job.kind}"`);
  if (levelRank(level) > levelRank(now.max_level)) return no('cannot', `"${job.kind}" is at level ${level}, above what ${now.id} may do now (${now.max_level})`);
  if (!pinned || !isPlainObject(pinned.record)) return no('cannot', (pinned && pinned.why) || 'the version of the agent this job was made for cannot be read');

  // 4 and 5. The switch and the hours stop what would start by itself, never the owner's own start.
  if (!byOwner && town.settings.switch !== 'open') return no('waits', `the town is ${town.settings.switch}`);
  if (!byOwner && isQuiet(town.settings, at)) return no('waits', 'it is quiet hours');

  // 6. The money. Checked against what is already on record, so the run that crosses a line still
  //    finishes; the next one does not start.
  if (!planBilling) for (const [whose, cap, used] of pursesOf(town, now, spent)) {
    if (cap === null || cap === undefined) return { ...no('budget', `${whose} has no daily budget, so there is nothing to spend`), scope: whose };
    if (used >= cap) return { ...no('budget', `${whose} has used up today's budget (${used} of ${cap})`), scope: whose };
  }

  // 6b. On the person's own computer: what is left. The day of the computer is the town's own daily
  //     limit, which is already the third purse, so no second number of the mode is counted beside
  //     it. Under a plan these are Claude's own estimates of use, not charges; the rule is a ceiling
  //     on them all the same.
  // 6a. On the owner's own plan: his real limits, not dollars.
  if (planBilling && usage && usage.state === 'paused') {
    return { ...no('waits', `your Claude ${usage.window === 'week' ? 'weekly' : '5-hour'} limit is ${usage.pct} percent used, past the pause line`), scope: 'usage', usage };
  }
  let usd;
  let full;
  if (ownComputer && !planBilling) {
    const left = pursesOf(town, now, spent).map(([whose, cap, used]) => ({ whose, left: cap - used, why: `${whose} has less than one cent left of today's budget (${shown(used)} of ${cap})` }));
    const tightest = left.reduce((low, one) => (one.left < low.left ? one : low));
    if (centsDown(tightest.left) < CENT) return { ...no('budget', tightest.why), scope: tightest.whose };
    usd = centsDown(Math.min(ownRunUsd(maxUsdPerRunOf(town.settings)), tightest.left));
    // The most a fresh day could ever give this run: the run's ceiling and each purse's whole daily cap.
    // A run told less that stops at its ceiling ran short of today's money only.
    full = centsDown(Math.min(ownRunUsd(maxUsdPerRunOf(town.settings)), ...pursesOf(town, now, spent).map(([, cap]) => cap)));
  }

  // 7. The owner's yes (docs/adr/0030). A job at level "ask" does not start before he said yes
  //    to this very job: it is parked, and the question goes to him. Asked last, so that he is
  //    only asked about a job that could otherwise start. His own start of the job does not
  //    stand in for the yes: the question says exactly what will be done.
  if (level === 'ask' && approved !== true) return no('yes', `"${job.kind}" is done only on the owner's yes`);

  // The tools: what the record allows now, and no more than the pinned version had.
  const had = Array.isArray(pinned.record.tools) ? pinned.record.tools : [];
  let tools = now.tools.filter((tool) => had.includes(tool));
  // The lead hands work out and never does a specialist's work itself: no tool that edits or
  // runs, whatever its record says. The check refuses such a record too; this is the second wall.
  if (now.reports_to === null) tools = tools.filter((tool) => !ACTING_TOOLS.includes(tool));
  return { start: true, level, tools, ...(ownComputer && !planBilling ? { usd, full } : {}) };
}

module.exports = { judge, pursesOf, nearlyUsed, isQuiet, townDay, localTime, timeSettingsProblem, isTimeZone };
