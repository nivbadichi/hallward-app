'use strict';
// The worker: takes one job past the guard, lets a body do it, and records how it ended
// (docs/adr/0018).
//
//   startNext({ townDir, dataDir, body, now, worker })           the town doing what is due
//   startJob({ townDir, dataDir, body, now, worker, jobId })     the owner starting one job himself
//
// One attempt has three parts:
//   1. With the town held: read and check the town, look at the jobs that are due, and ask the
//      guard about each until one may start. That one is taken and its run is opened. A job the
//      guard holds back is marked, once, with the reason.
//   2. With the town let go: the body does the job. The town is never held while an agent works.
//   3. With the town held again: the run is closed with what the body reported, and what it
//      cost is written to the day's spending.
// At most one job starts per call, so agents start one after another and never together.

const { loadTown } = require('./town');
const { checkTown } = require('./checker');
const { isInterrupted } = require('./transaction');
const { createQueue, DEFAULT_LEASE_MS } = require('./jobs');
const { createRuns, OUTCOMES } = require('./runs');
const { pinnedAgent } = require('./pinned-agent');
const { judge, nearlyUsed, townDay } = require('./guard');
const { dataFolderProblem, withTownHeld, openData } = require('./data-folder');
const { isPlainObject } = require('./record');
const { judgeHandOver, leadOf, MAX_HAND_OVERS, SORT_OUT_KIND } = require('./hand-overs');
const { maxMinutesOf, maxTriesOf, maxTurnsOf, maxUsdPerRunOf, budgetWords, billingOf, WARN_AT, MINUTE_MS } = require('./limits');
const usage = require('./usage');
const usageLog = require('./usage-log');
const { ownRunUsd } = require('./own-computer');
const { askOwner, approvedByOwner, yesKey } = require('./questions');
const { createArchive, scopesOf } = require('./archive');

// How many jobs the town works on at once when its own settings do not say.
const DEFAULT_MAX_RUNNING = 3;
// Why a job stopped short of money today does not start again today (docs/adr/0045).
const SHORT_TODAY = 'its last run was stopped short of money today; it is tried again on a fresh day, when there is money';
// A job stopped short of money this many times ends: on each day it was given only what was left, and
// waiting more would only stop it short again (docs/adr/0045).
const SHORT_STOPS = 3;
const SHORT_ENDED = 'stopped short of money three times; raise the day\'s budget or the run ceiling and send it again';

const WORK_REFUSALS = Object.freeze({
  data: 'data-folder',
  busy: 'town-busy',
  interrupted: 'town-interrupted',
  town: 'town-refused',
  job: 'no-such-job',
});

// What was spent on one day: { byAgent: { id: usd }, total }.
function spentOn(db, day) {
  const byAgent = {};
  let total = 0;
  for (const row of db.prepare('SELECT agent, usd FROM budget WHERE day = ?').all(day)) {
    byAgent[row.agent] = row.usd;
    total += row.usd;
  }
  return { byAgent, total };
}

// A reset time as the owner reads it, in the town's own time zone.
function resetWords(ms, zone) {
  if (!Number.isFinite(ms)) return 'at a time Claude has not said';
  try { return new Intl.DateTimeFormat('en-GB', { timeZone: zone, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms)); } catch { return new Date(ms).toISOString(); }
}

function addSpending(db, day, agent, usd) {
  db.prepare(`INSERT INTO budget (day, agent, usd) VALUES (?, ?, ?)
              ON CONFLICT (day, agent) DO UPDATE SET usd = usd + excluded.usd`).run(day, agent, usd);
}

// leaseMs is how long a job is held before it counts as left by a dead worker; beatMs is how
// often the hold is renewed while the body works (docs/adr/0019). A run is stopped when it takes
// longer than its agent's max_minutes (docs/adr/0023); maxRunMs is for a test that cannot wait
// a whole minute.
async function attempt({ townDir, dataDir, body, now, worker = 'worker-1', jobId = null, startedBy, busyMs, leaseMs = DEFAULT_LEASE_MS, beatMs = Math.floor(leaseMs / 3), maxRunMs = null }) {
  const refused = (rule, message, extra = {}) => ({ ok: false, refused: [{ rule, message }], ...extra });
  if (typeof body !== 'function') throw new Error('a job needs a body to do it');
  // A body that was made for the person's own computer (docs/adr/0040) is held to its ceilings here too.
  // A body may say it per job (the door's, which does a job with Claude only when that job asked for it).
  const ownFor = (job) => (typeof body.ownComputer === 'function' ? body.ownComputer(job) === true : body.ownComputer === true);
  // A body may say a job runs on the owner's own Claude plan (the door's, in the plan way): then its limits are the plan's two windows (docs/adr/0050).
  const planFor = (job) => (typeof body.planWay === 'function' ? body.planWay(job) === true : body.planWay === true);
  // And what the door read of those windows just before (nothing, when it could not read them).
  const usageNow = typeof body.usageReading === 'function' ? body.usageReading() : null;
  const at = new Date(now);
  if (now === undefined || now === null || Number.isNaN(at.getTime())) throw new Error('starting a job needs the time, passed in');
  const ms = at.getTime();
  const clock = () => ms;
  const wrongPlace = dataFolderProblem(townDir, dataDir);
  if (wrongPlace) return refused(WORK_REFUSALS.data, wrongPlace);

  // ---- 1. Choose, with the town held.
  const chosen = withTownHeld(dataDir, (db) => {
    if (isInterrupted(townDir)) return refused(WORK_REFUSALS.interrupted, 'an operation on this town was cut short; put the town back first: hallward recover <town folder>');
    const town = loadTown(townDir);
    const report = checkTown(town);
    if (!report.ok) return refused(WORK_REFUSALS.town, 'the check refuses this town, so no job starts on it', { report, town });

    const queue = createQueue(db, { now: clock });
    const runs = createRuns(db, { now: clock });
    const line = db.prepare('INSERT INTO timeline (ts, agent, job_id, kind, text) VALUES (?, ?, ?, ?, ?)');
    const noticed = db.prepare("SELECT 1 AS yes FROM timeline WHERE kind = 'budget_notice' AND text = ? LIMIT 1");
    const warned = db.prepare("SELECT 1 AS yes FROM timeline WHERE kind = 'budget_warning' AND text = ? LIMIT 1");
    runs.closeAbandoned();
    // What was read of the owner's own limits is kept, and is what the guard stands on.
    const zone = town.settings.time_zone || 'UTC';
    const usageCaps = usage.usageCapsOf(town.settings);
    const usageBefore = usageNow || usageLog.latest(db);
    if (usageNow) usageLog.record(db, { ts: ms, source: 'probe', reading: usageNow });
    const usageStanding = usage.standingOf(usageBefore, usageCaps, ms);
    // Jobs that waited for money are looked at again: it may be a new day, or a raised budget.
    queue.wakeBudgetHolds();

    // A cap on how many jobs are worked on at once, for the owner's own start too.
    const cap = Number.isInteger(town.settings.limits.max_running) ? town.settings.limits.max_running : DEFAULT_MAX_RUNNING;
    const runningNow = db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE status = 'running'").get().n;
    if (runningNow >= cap) {
      return { ok: true, started: null, held: [], full: `${runningNow} job(s) are being worked on, and this town works on at most ${cap} at once` };
    }

    const day = townDay(town.settings, at);
    const spent = spentOn(db, day);
    const districtOf = (id) => (town.agents.map((e) => e.record).find((r) => isPlainObject(r) && r.id === id) || {}).district;
    const spentFor = (agent) => ({
      agent: spent.byAgent[agent] || 0,
      district: Object.entries(spent.byAgent).filter(([id]) => districtOf(id) === districtOf(agent)).reduce((sum, [, usd]) => sum + usd, 0),
      town: spent.total,
    });

    let candidates;
    if (jobId !== null) {
      const one = queue.get(jobId);
      if (!one) return refused(WORK_REFUSALS.job, `there is no job ${jobId}`);
      if (one.status !== 'queued') return refused(WORK_REFUSALS.job, `job ${jobId} is ${one.status}; only a job waiting in the queue can be started`);
      candidates = [one];
    } else {
      candidates = queue.due();
    }

    const held = [];
    for (const job of candidates) {
      // A job stopped short of money (its run failed at a ceiling of what was left, and gave its
      // attempt back) starts again only on a fresh day of the town, and then only when the guard
      // gives it money: at most one such start a day, however often money comes back (docs/adr/0045).
      // The day is the one the run started on, the day its money was held from and charged to.
      const tried = runs.forJob(job.id).filter((r) => r.outcome !== 'not_run').at(-1);
      if (tried && tried.outcome === 'failed' && tried.attempt === null && townDay(town.settings, new Date(tried.started)) === day) {
        const reason = SHORT_TODAY;
        const last = runs.forJob(job.id).at(-1);
        if (!(last && last.outcome === 'not_run' && last.reason === reason)) runs.skip(job.id, reason);
        queue.holdForBudget(job.id);
        // Said once: this job waits for the next day, and a budget raised today does not start it before then.
        const text = `${day}: job ${job.id} (${job.kind}) of ${job.agent} was stopped short of money today. It waits for the next day; a budget raised today does not start it again before then.\n${budgetWords('stop', { whose: 'the town' }).he}`;
        if (!noticed.get(text)) line.run(ms, job.agent, job.id, 'budget_notice', text);
        held.push({ job: job.id, agent: job.agent, kind: job.kind, hold: 'budget', reason });
        continue;
      }
      const pinned = pinnedAgent(townDir, job);
      // A purse that is four fifths used is spoken of once on its day, before it is empty: the
      // owner hears that the jobs are about to wait, not only that they do (docs/adr/0031).
      const payer = town.agents.map((e) => e.record).find((r) => isPlainObject(r) && r.id === job.agent);
      for (const purse of payer ? nearlyUsed(town, payer, spentFor(job.agent), WARN_AT) : []) {
        const words = budgetWords('near', purse);
        const text = `${day}: ${words.en}\n${words.he}`;
        if (!warned.get(text)) line.run(ms, job.agent, job.id, 'budget_warning', text);
      }
      const approved = approvedByOwner(db, job.id);
      const planBilling = ownFor(job) && planFor(job) && billingOf(town.settings) === 'plan';
      // On the owner's own plan the limits spoken of are his real ones, once on their window (docs/adr/0050).
      if (planBilling && usageStanding.state !== 'unknown' && usageStanding.state !== 'ok') {
        const words = usage.usageWords(usageStanding.state === 'paused' ? 'paused' : 'near', { window: usageStanding.window, resets: resetWords(usageStanding.resetsAt, zone), ...usageCaps });
        const kind = usageStanding.state === 'paused' ? 'usage_notice' : 'usage_warning';
        const text = `${words.en}\n${words.he}`;
        if (!db.prepare('SELECT 1 AS yes FROM timeline WHERE kind = ? AND text = ? LIMIT 1').get(kind, text)) line.run(ms, job.agent, job.id, kind, text);
      }
      const verdict = judge({ town, job, pinned, spent: spentFor(job.agent), at, startedBy, approved, ownComputer: ownFor(job), planBilling, usage: planBilling ? usageStanding : null });
      const reason = verdict.start ? null : verdict.reason;
      if (!verdict.start && verdict.hold === 'yes') {
        // The job needs the owner's yes: it is parked before it reaches any body, and the question
        // goes to him, once, with its two ready answers. Only his answer moves the job again.
        runs.skip(job.id, reason);
        queue.parkForYes(job.id);
        const handed = isPlainObject(job.payload) && Object.keys(job.payload).length ? ` What came with the job: ${JSON.stringify(job.payload).slice(0, 600)}` : '';
        askOwner(db, {
          ts: ms, key: yesKey(job.id), job: job.id, agent: job.agent, kind: 'yes',
          text: `${job.agent} is asked to do "${job.kind}" (job ${job.id}${job.project ? `, project ${job.project}` : ''}). This kind of job is done only on your yes.${handed} May it be done?`,
        });
        held.push({ job: job.id, agent: job.agent, kind: job.kind, hold: 'yes', reason });
        continue;
      }
      if (!verdict.start) {
        // Marked once: the same reason is not written again at every look.
        const last = runs.forJob(job.id).at(-1);
        if (!(last && last.outcome === 'not_run' && last.reason === reason)) runs.skip(job.id, reason);
        if (verdict.hold === 'budget') {
          queue.holdForBudget(job.id);
          // One notice for a purse on a day, however many jobs it stops.
          // On the person's own computer a working run holds its whole ceiling until it ends, so
          // money can also come back when it gives back what it did not use (ADR-0045).
          const back = ownFor(job) ? 'what a working run did not use, when it ends; ' : '';
          const words = budgetWords('stop', { whose: verdict.scope });
          const text = `${day}: ${verdict.reason}. Jobs wait until there is money: ${back}a new day, or a budget you raise.\n${words.he}`;
          if (!noticed.get(text)) line.run(ms, job.agent, job.id, 'budget_notice', text);
        }
        held.push({ job: job.id, agent: job.agent, kind: job.kind, hold: verdict.hold, reason });
        continue;
      }
      const taken = queue.take(job.id, worker, { leaseMs });
      if (!taken) { held.push({ job: job.id, agent: job.agent, kind: job.kind, hold: 'waits', reason: `${job.agent} is at work on another job` }); continue; }
      const runId = runs.open(taken.id, worker);
      line.run(ms, taken.agent, taken.id, 'run_opened', `run ${runId} of job ${taken.id} (${taken.kind}) started for ${taken.agent} at version ${pinned.version}, level ${verdict.level}, started by the ${startedBy}`);
      // A run on the person's own computer has no wall, and the record says so (docs/adr/0040).
      const own = ownFor(taken);
      // There the guard has said what the run may spend: the smallest of one dollar and what is left
      // today in each purse and in the day of the computer (docs/adr/0045).
      // The most a fresh day could give this run (the guard says it); a run told less that stops at its ceiling
      // ran short of today's money only, and its job waits for money (docs/adr/0045).
      const runUsd = own && !planBilling ? ownRunUsd(maxUsdPerRunOf(town.settings)) : null;
      const fullUsd = own && !planBilling ? (typeof verdict.full === 'number' ? Math.min(verdict.full, runUsd) : runUsd) : null;
      const ownUsd = own && !planBilling ? Math.min(typeof verdict.usd === 'number' ? verdict.usd : Infinity, runUsd) : null;
      if (own) line.run(ms, taken.agent, taken.id, 'run_not_walled', `run ${runId} of job ${taken.id} is on the person's own computer: it is not walled off from the rest of the computer; every act is looked at first, ${planBilling ? 'and it is paid for by your own Claude plan: no dollar is counted, your Claude limits are watched instead' : `and it may cost at most ${ownUsd} US dollar(s)`}`);
      // And what it may spend is held from now until its cost is known: runs may overlap (up to
      // max_running at once, and a start of the owner's own beside the town's), and a second run
      // must never be told the same remainder. The difference is given back when the run is recorded;
      // a run that never comes back keeps its whole ceiling charged (docs/adr/0040 decision 7).
      if (own && !planBilling) addSpending(db, day, taken.agent, ownUsd);
      const record = town.agents.map((e) => e.record).find((r) => isPlainObject(r) && r.id === taken.agent);
      const minutes = maxMinutesOf(record, pinned.record);
      // Who this agent may hand work to, as things stand now, with the kinds of job each holds:
      // a real agent is told, so it can ask for a hand-over the engine will accept (docs/adr/0024).
      const colleagues = (record ? record.hands_to : [])
        .map((id) => town.agents.map((e) => e.record).find((r) => isPlainObject(r) && r.id === id))
        .filter((r) => r && r.status !== 'retired' && r.status !== 'draft')
        .map((r) => ({ id: r.id, description: r.description, kinds: [...r.job_kinds] }));
      // What the town remembers, as far as this agent may read it: the standing note of each of
      // its scopes. And the scopes it may write a note to (docs/adr/0028).
      const memory = record ? {
        remembered: createArchive(db, { now: clock }).standingFor({ who: record, job: taken }),
        writes: scopesOf(record, 'writes', taken),
      } : { remembered: [], writes: [] };
      // No run is without a ceiling: what it may cost and how many steps it may take.
      const ceilings = { usd: planBilling ? null : (own ? ownUsd : maxUsdPerRunOf(town.settings)), turns: maxTurnsOf(record, pinned.record), ...(planBilling ? { plan: true } : {}) };
      return { ok: true, started: { job: taken, runId, pinned, level: verdict.level, tools: verdict.tools, day, minutes, colleagues, memory, ceilings, approved, own, fullUsd, planBilling, usageBefore }, held };
    }
    return { ok: true, started: null, held };
  }, { busyMs });

  if (chosen.busy) return refused(WORK_REFUSALS.busy, 'another program is changing this town right now; nothing was started, try again');
  const first = chosen.result;
  if (!first.ok || !first.started) return first;
  const { job, runId, pinned, level, tools, day, minutes, colleagues, memory, ceilings, approved, own, fullUsd, planBilling, usageBefore } = first.started;
  const limitMs = Number.isInteger(maxRunMs) && maxRunMs > 0 ? maxRunMs : minutes * MINUTE_MS;

  // ---- 2. The body works, with the town let go. While it works the hold on the job is renewed,
  //         so a job that takes longer than one lease is not taken for the job of a dead worker.
  //         The renewing stops the moment this worker stops: that is what lets a restart see it.
  const began = Date.now();
  const tick = () => ms + (Date.now() - began);
  const beat = () => {
    // Past its limit a run is not renewed any more: whatever else happens, its hold runs out.
    if (Date.now() - began > limitMs) return;
    let db;
    try {
      db = openData(dataDir, { busyMs: 0 });
      createQueue(db, { now: tick }).heartbeat(job.id, worker, leaseMs);
    } catch { /* the town is held for a moment; the next beat renews */ } finally {
      if (db) db.close();
    }
  };
  const beating = beatMs > 0 ? setInterval(beat, beatMs) : null;
  if (beating) beating.unref();
  // The body is told when it is stopped (`signal`), and the worker does not wait for it past the
  // limit: a body that never answers is recorded as a failed try, and the job is tried again.
  const stop = new AbortController();
  let alarm;
  const tooLong = new Promise((resolve) => {
    alarm = setTimeout(() => {
      stop.abort();
      const shown = limitMs === minutes * MINUTE_MS ? `${minutes} minute(s)` : `${limitMs} ms`;
      resolve({ outcome: 'failed', error: `the run took longer than its limit of ${shown} and was stopped` });
    }, limitMs);
  });
  const working = (async () => body({
    agent: { id: pinned.id, version: pinned.version, record: pinned.record, persona: pinned.persona, instructions: pinned.instructions },
    job: { id: job.id, kind: job.kind, payload: job.payload, attempt: job.attempts, project: job.project || null, parent: job.parent_job ?? null },
    tools: [...tools],
    level,
    colleagues,
    remembered: memory.remembered,
    writes: memory.writes,
    ceilings,
    // Whether the owner said yes to this very job. On the person's own computer that opens no act an agent
    // wrote: the look stops the same acts with or without it (docs/adr/0040, decision 5).
    approved,
    signal: stop.signal,
  }))();
  // What a stopped body says or throws afterwards is nobody's to hear.
  working.catch(() => {});
  let report;
  try {
    report = await Promise.race([working, tooLong]);
  } catch (error) {
    // A test's stand-in for the whole program being killed here: nothing is recorded and nothing
    // is tidied, exactly as when a real program dies (the same idea as transaction.js's Killed).
    if (error && error.killed === true) throw error;
    report = { outcome: 'failed', error: `the body stopped: ${String((error && error.message) || error)}` };
  } finally {
    clearTimeout(alarm);
    if (beating) clearInterval(beating);
  }
  // A body reports that it ran. "Did not run" is the guard's word, not the body's.
  if (!isPlainObject(report) || !OUTCOMES.includes(report.outcome) || report.outcome === 'not_run') {
    report = { outcome: 'failed', error: 'the body gave no proper report of how the job ended' };
  }
  const cost = typeof report.cost === 'number' && Number.isFinite(report.cost) && report.cost >= 0 ? report.cost : null;
  // What the day is charged. Outside the person's own computer it is the cost reported. There, a
  // price that is not known (a run stopped, timed out or crashed, one that gave no price) is never
  // counted as nothing: the body says what it charged, run by run, and without its word the
  // whole ceiling of the run is charged (docs/adr/0040 decision 7). Its ceiling was held when it
  // started, so what is written now is the difference (docs/adr/0045). Under a plan these dollars
  // are Claude's own estimate of use; a run may pass its ceiling by what the step it is in costs.
  const charged = planBilling ? 0 : !own ? cost
    : (typeof report.charge === 'number' && Number.isFinite(report.charge) && report.charge >= 0 ? Math.max(report.charge, cost ?? 0) : (cost ?? ceilings.usd));
  const charge = (db) => {
    if (planBilling) return;
    if (own) { if (charged !== ceilings.usd) addSpending(db, day, job.agent, charged - ceilings.usd); return; }
    if (charged !== null && charged > 0) addSpending(db, day, job.agent, charged);
  };

  // A run told less than a whole run may spend (what was left today) that stops at that ceiling has not
  // failed at its work: it ran out of today's money. Its job is not closed for good but waits for money,
  // and is tried again when there is some (docs/adr/0045). Stopped at the whole ceiling, it is final.
  const forMoney = own && report.outcome === 'failed' && report.final === true && report.ceiling === 'money' && ceilings.usd < fullUsd;
  if (forMoney) report = { ...report, final: false, error: `the run reached the ceiling of ${ceilings.usd} US dollar(s) it was told, which was what was left today and less than a whole run may spend; the job keeps its try, waits for money and is tried again on a fresh day` };

  // ---- 3. Record, with the town held again.
  let recorded;
  try {
    recorded = withTownHeld(dataDir, record, { busyMs: 60000 });
  } catch (error) {
    recorded = { failed: error };
  }
  if (recorded.failed || recorded.busy) {
    // The record could not be written. On the person's own computer the run's cost is known: what was
    // held for it beyond that is given back in a step of its own, so the day is not charged a whole
    // ceiling for a report that could not be written. If the town stays held, the hold stays, which
    // errs on the side of spending less (docs/adr/0045).
    if (own && !planBilling) { try { withTownHeld(dataDir, (db) => { charge(db); }, { busyMs: 60000 }); } catch { /* the hold stays */ } }
    throw recorded.failed || new Error(`run ${runId} could not be recorded: the town stayed held by another program`);
  }

  function record(db) {
    // The end is stamped with the time it really ended: the start time plus how long the body took.
    const runs = createRuns(db, { now: tick });
    let closed;
    // While this body worked, its hold may have run out and a restart may already have closed
    // its run and given the job to somebody else. Then this report comes too late and is not used.
    if (runs.get(runId).outcome !== null) {
      charge(db);
      return { ok: false, lost: true, handed: [], refusedHandOvers: [], noted: [], refusedNotes: [] };
    }
    // The third stop short of money ends the job: the short runs before it are its failed runs that gave their try back.
    const ended = forMoney && runs.forJob(job.id).filter((r) => r.id !== runId && r.outcome === 'failed' && r.attempt === null).length >= SHORT_STOPS - 1;
    try {
      // A run stopped at its ceiling is not tried again by itself: it would spend the same again.
      closed = ended
        ? runs.close(runId, { outcome: 'failed', checked: report.checked ?? null, error: SHORT_ENDED, cost, final: true })
        : runs.close(runId, { outcome: report.outcome, result: report.result ?? null, checked: report.checked ?? null, error: report.error ?? null, cost, final: report.outcome === 'failed' && report.final === true, forMoney });
    } catch (error) {
      // A report the ledger will not take (a "done" that says nothing of what it checked) is a failed run.
      closed = runs.close(runId, { outcome: 'failed', error: `the report was not accepted: ${error.message}`, cost });
      report = { outcome: 'failed' };
    }
    // What was spent is on record even when the report came too late to count for the job.
    charge(db);
    // On the owner's own plan: where his limits stood when the run ended, and how far it moved them (an estimate, not a charge).
    if (planBilling && report.usage) usageLog.record(db, { ts: tick(), source: 'run', runId, kind: job.kind, reading: report.usage, before: usageBefore });
    // Work the agent asked to hand on, judged and written in this same step (hand-overs.js).
    const asked = closed.ok && ['result', 'nothing'].includes(report.outcome) && Array.isArray(report.hand_overs) ? report.hand_overs : [];
    const passed = handOn(db, { townDir, job, runId, asked, clock: tick, ready: ms });
    // The notes the agent asked to keep, judged and written in this same step (archive.js).
    const ran = closed.ok && ['result', 'nothing'].includes(report.outcome);
    const kept = keepNotes(db, { townDir, job, asked: ran && Array.isArray(report.notes) ? report.notes : [], clock: tick });
    // What the look before an act stopped on the person's own computer, each one a question for the owner.
    const stopped = own && Array.isArray(report.stopped_acts) ? askAboutStops(db, { job, runId, acts: report.stopped_acts, clock: tick }) : [];
    return { ...closed, handed: passed.handed, refusedHandOvers: passed.refused, noted: kept.noted, refusedNotes: kept.refused, stopped };
  }

  return {
    ok: true,
    started: { job: job.id, run: runId, agent: job.agent, version: pinned.version, kind: job.kind, level, tools, outcome: report.outcome, lost: recorded.result.lost === true, jobNow: recorded.result.job || null, cost, ...(own ? { charged } : {}) },
    held: first.held,
    handed: recorded.result.handed,
    refusedHandOvers: recorded.result.refusedHandOvers,
    noted: recorded.result.noted,
    refusedNotes: recorded.result.refusedNotes,
    stopped: recorded.result.stopped || [],
  };
}

// Each act the look before an act stopped (docs/adr/0040) becomes one question for the owner, and in
// this version only ever one that tells him: the engine does not do it for anyone, and no yes of his
// opens it (no job is made, none is parked). He can do it himself if he wants it.
// What the agent tried is shown as a short text in the question (cut at 160 characters by the look;
// the screen that shows it was not looked at).
const MAX_STOPS = 5;
function askAboutStops(db, { job, runId, acts, clock }) {
  const asked = [];
  acts.slice(0, MAX_STOPS).forEach((act, i) => {
    if (!isPlainObject(act) || typeof act.what !== 'string' || typeof act.category !== 'string') return;
    const key = `stopped:${runId}:${i}`;
    const words = `${job.agent} was stopped in job ${job.id} (${job.kind}${job.project ? `, project ${job.project}` : ''}). It tried: ${act.what}. The act was not done: ${act.why || 'it was not one that could be told apart from harm'}.`;
    const tellable = askOwner(db, { ts: clock(), key, job: job.id, agent: job.agent, kind: 'info', text: `${words} The engine does not do this for anyone, so nothing waits on your answer. If you want it done, do it yourself.` });
    if (tellable) asked.push({ category: act.category, job: null, kind: 'info' });
  });
  return asked;
}

// Judges and writes the hand-overs a finished run asked for. Each one that goes through becomes
// a job for the agent it names, pinned to that agent as it is now, in the same project. Each one
// that is refused becomes a job for the lead to sort out, so nothing is dropped. A refused
// hand-over out of such a sorting job is only written on the timeline: it cannot loop.
// A job made here may be taken from the moment its parent was started (`ready`), so the next
// look at the queue finds it, whatever clock that look goes by.
function handOn(db, { townDir, job, runId, asked, clock, ready }) {
  const handed = [];
  const refused = [];
  if (!asked.length) return { handed, refused };
  const queue = createQueue(db, { now: clock });
  const line = db.prepare('INSERT INTO timeline (ts, agent, job_id, kind, text) VALUES (?, ?, ?, ?, ?)');
  const town = isInterrupted(townDir) ? null : loadTown(townDir);
  const sound = town && checkTown(town).ok;
  const giver = sound ? town.agents.map((e) => e.record).find((r) => isPlainObject(r) && r.id === job.agent) : null;
  const lead = sound ? leadOf(town) : null;
  const project = job.project || `job:${job.id}`;

  asked.slice(0, MAX_HAND_OVERS).forEach((spec, i) => {
    const verdict = giver
      ? judgeHandOver({ town, giver, parentJob: job, spec })
      : { ok: false, reason: 'the town could not be read when the run ended, so the hand-over could not be judged' };
    const what = isPlainObject(spec) ? `${String(spec.kind)} for ${String(spec.to)}` : 'something that could not be read';
    if (verdict.ok) {
      const made = queue.enqueue({
        agent: verdict.to.id, kind: verdict.kind, payload: isPlainObject(spec.payload) ? spec.payload : {},
        idemKey: `hand-over:${runId}:${i}`, agentVersion: verdict.to.version, project, parentJob: job.id, maker: verdict.maker, runAt: ready,
        maxAttempts: maxTriesOf(verdict.to),
      });
      handed.push({ job: made.id, to: verdict.to.id, kind: verdict.kind });
      line.run(clock(), verdict.to.id, made.id, 'hand_over', `${job.agent} handed ${verdict.kind} to ${verdict.to.id} (job ${made.id}, out of job ${job.id})`);
      return;
    }
    let sortOut = null;
    if (lead && job.kind !== SORT_OUT_KIND && lead.job_kinds.includes(SORT_OUT_KIND)) {
      sortOut = queue.enqueue({
        agent: lead.id, kind: SORT_OUT_KIND, priority: 3,
        payload: { refused_hand_over: { from: job.agent, to: isPlainObject(spec) ? spec.to : null, kind: isPlainObject(spec) ? spec.kind : null }, reason: verdict.reason },
        idemKey: `hand-over-refused:${runId}:${i}`, agentVersion: lead.version, project, parentJob: job.id, maker: job.maker || job.agent, runAt: ready,
      }).id;
    }
    line.run(clock(), job.agent, job.id, 'hand_over_refused', `${job.agent} asked to hand on ${what}; refused: ${verdict.reason}${sortOut ? `. It went to ${lead.id} to sort out (job ${sortOut})` : ''}`);
    // With nobody below the owner to sort it out (it came out of the lead's own sorting job, or
    // the town has no lead who sorts things out), the refusal becomes one question for the owner:
    // it cannot feed itself, and it is not dropped (docs/adr/0026).
    const asked1 = sortOut === null && askOwner(db, {
      ts: clock(), key: `hand-over-refused:${runId}:${i}`, job: job.id, agent: job.agent,
      text: `In job ${job.id} (${job.kind}), ${job.agent} asked to hand on ${what}, and it was refused: ${verdict.reason}. Nobody is left to sort it out. What should happen to that piece of work?`,
    });
    refused.push({ what, reason: verdict.reason, leadJob: sortOut, asked: asked1 === true });
  });
  if (asked.length > MAX_HAND_OVERS) {
    line.run(clock(), job.agent, job.id, 'hand_over_refused', `${job.agent} asked for ${asked.length} hand-overs; only the first ${MAX_HAND_OVERS} were looked at`);
  }
  return { handed, refused };
}

// Judges and writes the notes a finished run asked to keep: { scope, text, standing }. The word
// "project" as a scope means this job's project. Each one is written only when the agent's
// record, as it is now, lets it write to that scope; a refused one is said on the timeline, with
// the reason, and is not kept. At most ten per run.
const MAX_NOTES = 10;
function keepNotes(db, { townDir, job, asked, clock }) {
  const noted = [];
  const refused = [];
  if (!asked.length) return { noted, refused };
  const archive = createArchive(db, { now: clock });
  const line = db.prepare('INSERT INTO timeline (ts, agent, job_id, kind, text) VALUES (?, ?, ?, ?, ?)');
  const town = isInterrupted(townDir) ? null : loadTown(townDir);
  const sound = town && checkTown(town).ok;
  const who = sound ? town.agents.map((e) => e.record).find((r) => isPlainObject(r) && r.id === job.agent) : null;
  asked.slice(0, MAX_NOTES).forEach((spec) => {
    const scope = isPlainObject(spec) && spec.scope === 'project' && job.project ? `project:${job.project}` : isPlainObject(spec) ? spec.scope : null;
    let verdict;
    if (!who) verdict = { ok: false, reason: 'the town could not be read when the run ended, so the note could not be judged' };
    else if (!isPlainObject(spec)) verdict = { ok: false, reason: 'a note names its scope and says something' };
    else verdict = spec.standing === true ? archive.setStanding({ who, job, scope, text: spec.text, town }) : archive.write({ who, job, scope, text: spec.text });
    if (verdict.ok) { noted.push({ id: verdict.id, scope, standing: spec.standing === true }); return; }
    refused.push({ scope: typeof scope === 'string' ? scope : null, reason: verdict.reason });
    line.run(clock(), job.agent, job.id, 'note_refused', `${job.agent} asked to keep a note${typeof scope === 'string' ? ` in ${scope}` : ''}; refused: ${verdict.reason}`);
  });
  if (asked.length > MAX_NOTES) line.run(clock(), job.agent, job.id, 'note_refused', `${job.agent} asked to keep ${asked.length} notes; only the first ${MAX_NOTES} were looked at`);
  return { noted, refused };
}

// The town doing what is due: at most one job starts, and never in a frozen or paused town.
const startNext = (options) => attempt({ ...options, jobId: null, startedBy: 'engine' });

// The owner starting one named job himself. The switch and the quiet hours do not stop him;
// everything else the guard asks still holds.
function startJob(options) {
  if (!Number.isInteger(options.jobId)) throw new Error('startJob: name the job by its number');
  return attempt({ ...options, startedBy: 'owner' });
}

module.exports = { startNext, startJob, spentOn, WORK_REFUSALS };
