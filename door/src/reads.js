'use strict';
// What the door shows: the town's own record, as JSON a page can show. Nothing is estimated.
// Every read is one of the engine's own reads (engine/src), turned into plain fields: a moment
// becomes an ISO time, and a value the record does not hold is said as "not recorded", never
// as a made-up number. The door adds no rule of its own here.

const { loadTown } = require('../../engine/src/town');
const { checkTown } = require('../../engine/src/checker');
const { isInterrupted } = require('../../engine/src/transaction');
const { openData } = require('../../engine/src/data-folder');
const { createQueue } = require('../../engine/src/jobs');
const { createRuns } = require('../../engine/src/runs');
const { openQuestions } = require('../../engine/src/questions');
const { readChanges } = require('../../engine/src/operations');
const { awakeState } = require('../../engine/src/awake');
const { spentOn } = require('../../engine/src/worker');
const { townDay } = require('../../engine/src/guard');
const { isPlainObject } = require('../../engine/src/record');
const { starterOf } = require('../../engine/src/starter-pack');
const { budgetCapsOf, dayStanding, billingOf, BUDGET_DEFAULTS, BUDGET_RANGE, WARN_AT } = require('../../engine/src/limits');
const { usageCapsOf, USAGE_DEFAULTS, USAGE_RANGE } = require('../../engine/src/usage');

const NOT_RECORDED = 'not recorded';

const iso = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);

// A read that needs the town's own files is refused while an operation on it is cut short,
// as the engine's own commands refuse it (docs/adr/0010).
class Unreadable extends Error {
  constructor(rule, message) { super(message); this.rule = rule; }
}

function townOf(townDir) {
  if (isInterrupted(townDir)) {
    throw new Unreadable('town-interrupted', 'an operation on this town was cut short; put the town back first: hallward recover <town folder>');
  }
  return loadTown(townDir);
}

function withData(dataDir, read) {
  const db = openData(dataDir);
  try { return read(db); } finally { db.close(); }
}

const recordsOf = (town) => town.agents.map((entry) => entry.record).filter((record) => isPlainObject(record) && typeof record.id === 'string');

// The town: its name, its switch (open, paused or frozen), and whether it is awake or dormant.
function readTown({ townDir, dataDir, now }) {
  const town = townOf(townDir);
  const report = checkTown(town);
  const state = withData(dataDir, (db) => awakeState(db, now.getTime()));
  return {
    name: town.settings.name,
    switch: town.settings.switch,
    awake: state.awake ? 'awake' : 'dormant',
    awake_since: iso(state.since),
    accepted: report.ok,
  };
}

// The agents, as their records say now.
function readAgents({ townDir }) {
  const town = townOf(townDir);
  return {
    agents: recordsOf(town).map((r) => ({ id: r.id, name: r.name, role: r.role, district: r.district, status: r.status })),
  };
}

// Every job, as the queue holds it.
function readJobs({ dataDir }) {
  const rows = withData(dataDir, (db) => createQueue(db).list());
  return {
    jobs: rows.map((j) => ({
      id: j.id,
      status: j.status,
      kind: j.kind,
      agent: j.agent,
      agent_version: j.agent_version,
      priority: j.priority,
      project: j.project,
      trigger: j.trigger,
      event_id: j.event_id,
      parent_job: j.parent_job,
      created: iso(j.created),
      due: iso(j.due),
      next_run: iso(j.next_run),
      finished: iso(j.finished),
      attempts: j.attempts,
      max_attempts: j.max_attempts,
      payload: j.payload,
      result: j.result,
      error: j.error,
    })),
  };
}

// Every attempt at a job, and the ledger they add up to.
function readRuns({ dataDir }) {
  return withData(dataDir, (db) => {
    const runs = createRuns(db);
    return {
      runs: runs.list().map((r) => ({
        id: r.id,
        job: r.job_id,
        attempt: r.attempt,
        agent: r.agent,
        agent_version: r.agent_version,
        started: iso(r.started),
        ended: iso(r.ended),
        outcome: r.outcome,
        ledger: r.ledger,
        reason: r.reason,
        error: r.error,
        checked: r.checked,
        result: r.result,
        cost_usd: r.cost_usd === null ? NOT_RECORDED : r.cost_usd,
      })),
      ledger: runs.ledger(),
    };
  });
}

// The questions that wait for the owner.
function readQuestions({ dataDir }) {
  const rows = withData(dataDir, (db) => openQuestions(db));
  return {
    questions: rows.map((q) => ({
      id: q.id,
      asked: iso(q.ts),
      text: q.text,
      kind: q.kind,
      answers: q.answers,
      job: q.job_id,
      agent: q.agent,
      reminders: q.reminders,
    })),
  };
}

// The town's change log, oldest first, as the registry holds it.
function readChangeLog({ townDir }) {
  townOf(townDir);
  return { changes: readChanges(townDir) };
}

// Today's money: what was spent and the day's ceiling, for the town, each district and each
// agent. Spent is the sum of the costs on record for the town's own day (the same sum the guard
// counts). A run whose cost was not reported adds nothing to it; how many there were today is
// said beside it, per purse. When every run of a purse today ran with no cost reported and no
// cost is on record for it, its spent is "not recorded", not 0. A ceiling the town never set is
// "not recorded" too.
//
// Known exception to "the door adds no rule" (docs/adr/0038): the query over today's runs and
// the sum per district are the door's own here, until the engine has one read for money.
function readMoney({ townDir, dataDir, now }) {
  const town = townOf(townDir);
  const day = townDay(town.settings, now);
  const records = recordsOf(town);
  const ceiling = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : NOT_RECORDED);
  return withData(dataDir, (db) => {
    const spent = spentOn(db, day);
    // The runs of today that ran: the town's own day, counted in its own zone. A run that did
    // not run spent nothing, so it is not counted.
    const ran = db.prepare("SELECT agent, started, cost_usd FROM runs WHERE outcome IN ('result', 'nothing', 'failed')").all()
      .filter((r) => townDay(town.settings, new Date(r.started)) === day);
    // One purse: the agents it pays for (null: every agent, the town's own purse).
    const purse = (ids) => {
      const mine = (id) => ids === null || ids.includes(id);
      const runs = ran.filter((r) => mine(r.agent));
      const unreported = runs.filter((r) => r.cost_usd === null).length;
      const onRecord = Object.keys(spent.byAgent).filter(mine);
      const sum = onRecord.reduce((total, id) => total + spent.byAgent[id], 0);
      const nothingKnown = onRecord.length === 0 && runs.length > 0 && unreported === runs.length;
      return { spent: nothingKnown ? NOT_RECORDED : sum, runs_without_a_reported_cost: unreported };
    };
    // The owner's two caps as the town holds them, and where today stands against the day's: one
    // word for the app to show ("ok", "near" from four fifths, "stopped" when it is all used), in
    // the engine's own numbers (limits.js), so the page counts nothing itself.
    const caps = budgetCapsOf(town.settings);
    const guard = usageCapsOf(town.settings);
    return {
      day,
      // How the town is paid for: 'plan' (the owner's own Claude plan: no dollars, his real limits are watched) or
      // 'key' (a paid key: the two caps below hold). docs/adr/0050.
      mode: billingOf(town.settings),
      usage_guard: { pause_pct: guard.pausePct, warn_pct: guard.warnPct, default_pause_pct: USAGE_DEFAULTS.pausePct, range: { min: USAGE_RANGE.min, max: USAGE_RANGE.max, step: USAGE_RANGE.step } },
      caps: {
        per_run_usd: caps.perRunUsd,
        per_day_usd: caps.perDayUsd === null ? NOT_RECORDED : caps.perDayUsd,
        defaults: { per_run_usd: BUDGET_DEFAULTS.perRunUsd, per_day_usd: BUDGET_DEFAULTS.perDayUsd },
        range: {
          per_run_usd: { min: BUDGET_RANGE.perRunUsd.min, max: BUDGET_RANGE.perRunUsd.max, step: BUDGET_RANGE.perRunUsd.step },
          per_day_usd: { min: BUDGET_RANGE.perDayUsd.min, max: BUDGET_RANGE.perDayUsd.max, step: BUDGET_RANGE.perDayUsd.step },
        },
        today: dayStanding(spent.total, caps.perDayUsd),
        warn_at: WARN_AT,
      },
      town: { ...purse(null), ceiling: ceiling(town.settings.budget_per_day) },
      districts: town.districts.filter(isPlainObject).map((d) => ({
        id: d.id,
        ...purse(records.filter((r) => r.district === d.id).map((r) => r.id)),
        ceiling: ceiling(d.budget_per_day),
      })),
      agents: records.map((r) => ({ id: r.id, district: r.district, ...purse([r.id]), ceiling: ceiling(r.budget_per_day) })),
    };
  });
}

// The starter pack: each agent's gear with how far its locked slots have come, the safe settings
// as the town really holds them, and the starter jobs for the agents this town has. The rules and
// the words are the engine's own (engine/src/starter-pack.js); the door only hands it the town's parts.
function readStarter({ townDir, dataDir, now }) {
  const town = townOf(townDir);
  const jobs = withData(dataDir, (db) => createQueue(db).list());
  const changes = readChanges(townDir);
  return starterOf({
    records: recordsOf(town),
    jobs,
    settings: town.settings,
    firstChangeAt: changes.length && typeof changes[0].at === 'string' ? changes[0].at : null,
    now,
  });
}

const READS = Object.freeze({
  '/town': readTown,
  '/agents': readAgents,
  '/jobs': readJobs,
  '/runs': readRuns,
  '/questions': readQuestions,
  '/change-log': readChangeLog,
  '/money': readMoney,
  '/starter': readStarter,
});

module.exports = { READS, readTown, readAgents, readJobs, readRuns, readQuestions, readChangeLog, readMoney, readStarter, Unreadable, NOT_RECORDED };
