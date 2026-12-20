'use strict';
// The check: judges every agent record of a town and says, per record, accepted or refused.
// It only reads. A record is accepted when no rule refuses it; one refusal anywhere means
// the town as a whole is not accepted, so nothing built on it may change.
//
// The twelve rules are those of the design (engine/README.md lists them), each with its
// own name. Two more guard the file itself: it must be readable, and its fields must be the
// 26 and hold the right kind of value. Why a rule is the way it is: docs/adr/0007.

const {
  FIELDS, FIELD_NAMES, ACTING_TOOLS, ID_PATTERN, isPlainObject,
} = require('./record');
const { JOB_KINDS, levelRank } = require('./job-kinds');
const { isSafeRelativePath } = require('./town');
const { checkTriggers } = require('./triggers');

const RULES = Object.freeze({
  readable: 'record-readable',
  shape: 'record-shape',
  id: 'id-matches-file', // 1
  fields: 'all-fields-present', // 2
  place: 'district-and-lead', // 3
  skills: 'skills-exist-on-host', // 4
  apps: 'apps-known-and-writes-allowed', // 5
  jobs: 'job-kinds-within-level', // 6
  roads: 'hand-overs-have-roads', // 7
  scopes: 'memory-scopes-real', // 8
  budgets: 'budgets-add-up', // 9
  files: 'persona-and-instructions-files', // 10
  lead: 'lead-has-no-acting-tools', // 11
  cover: 'work-stays-covered', // 12
});

// The twelve, in the order of the design.
const TWELVE = Object.freeze([
  RULES.id, RULES.fields, RULES.place, RULES.skills, RULES.apps, RULES.jobs,
  RULES.roads, RULES.scopes, RULES.budgets, RULES.files, RULES.lead, RULES.cover,
]);

const sum = (numbers) => numbers.reduce((total, n) => total + n, 0);

function checkTown(town) {
  const results = town.agents.map((entry) => ({
    file: entry.file,
    id: isPlainObject(entry.record) && typeof entry.record.id === 'string' && entry.record.id
      ? entry.record.id : entry.file.replace(/\.json$/, ''),
    refusals: [],
  }));
  const townFindings = [...town.problems];
  const refuse = (index, rule, message) => results[index].refusals.push({ rule, message });
  // A warning is said and recorded, and refuses nothing: the town is still accepted.
  const warnings = [];
  const warn = (index, rule, message) => warnings.push({ id: results[index].id, rule, message });

  // ---- Per file: readable, the 26 fields, the right kinds of value, the id.
  const sound = []; // indexes of records whose shape the rules below can trust
  town.agents.forEach((entry, i) => {
    if (entry.error) { refuse(i, RULES.readable, entry.error); return; }
    const record = entry.record;
    if (!isPlainObject(record)) { refuse(i, RULES.readable, `agents/${entry.file} must hold one record`); return; }

    const missing = FIELD_NAMES.filter((name) => !Object.hasOwn(record, name));
    if (missing.length) refuse(i, RULES.fields, `missing: ${missing.join(', ')}`);

    const unknown = Object.keys(record).filter((name) => !FIELD_NAMES.includes(name));
    if (unknown.length) refuse(i, RULES.shape, `unknown field: ${unknown.join(', ')}`);

    for (const field of FIELDS) {
      if (Object.hasOwn(record, field.name) && !field.valid(record[field.name])) {
        refuse(i, RULES.shape, `${field.name} must be ${field.expects}`);
      }
    }
    if (Object.hasOwn(record, 'status') && Object.hasOwn(record, 'pause_reason')) {
      if (record.status === 'paused' && record.pause_reason === null) {
        refuse(i, RULES.shape, 'a paused agent must say why in pause_reason');
      }
      if (record.status !== 'paused' && record.pause_reason !== null) {
        refuse(i, RULES.shape, 'pause_reason is only for a paused agent');
      }
    }

    if (typeof record.id === 'string') {
      if (!ID_PATTERN.test(record.id)) {
        refuse(i, RULES.id, `id "${record.id}" must be lower case: letters, digits and dashes, starting with a letter`);
      } else if (`${record.id}.json` !== entry.file) {
        refuse(i, RULES.id, `id "${record.id}" does not match its file agents/${entry.file}`);
      }
    }

    if (results[i].refusals.length === 0) sound.push(i);
  });

  // Two files can only claim one id if one of them fails the file-name match above;
  // this catches the same thing however the records reached the checker.
  const seen = new Map();
  for (const i of [...sound]) {
    const id = town.agents[i].record.id;
    if (seen.has(id)) {
      refuse(i, RULES.id, `id "${id}" is already used by agents/${town.agents[seen.get(id)].file}`);
      sound.splice(sound.indexOf(i), 1);
    } else {
      seen.set(id, i);
    }
  }

  // ---- What the rest of the rules look things up in.
  const rec = (i) => town.agents[i].record;
  const byId = new Map(sound.map((i) => [rec(i).id, rec(i)]));
  // A record that is itself refused is still somebody: the records that point at it are not
  // refused a second time for its fault. They are judged against it once it is mended.
  const parsed = town.agents.map((entry, i) => i).filter((i) => isPlainObject(rec(i)));
  const refusedIds = new Set();
  for (let i = 0; i < town.agents.length; i += 1) {
    if (sound.includes(i)) continue;
    for (const name of [isPlainObject(rec(i)) ? rec(i).id : null, town.agents[i].file.replace(/\.json$/, '')]) {
      if (typeof name === 'string' && !byId.has(name)) refusedIds.add(name);
    }
  }
  const listOf = (record, field) => (Array.isArray(record[field]) ? record[field] : []);
  const districtIds = new Set(town.districts.map((d) => d.id));
  const openRoads = new Set(town.roads.filter((r) => r.open).map((r) => `${r.from}>${r.to}`));
  // A retired agent gets no work, so only the checks above apply to it.
  const working = sound.filter((i) => rec(i).status !== 'retired');
  const leads = parsed.filter((i) => rec(i).reports_to === null && rec(i).status !== 'retired');

  for (const i of working) {
    const r = rec(i);

    // 3. district-and-lead
    if (!districtIds.has(r.district)) refuse(i, RULES.place, `district "${r.district}" does not exist`);
    if (r.reports_to === null) {
      if (leads.length > 1) {
        refuse(i, RULES.place, `only one agent may report to nobody; ${leads.map((l) => rec(l).id).join(', ')} all do`);
      }
    } else if (r.reports_to === r.id) {
      refuse(i, RULES.place, 'an agent cannot report to itself');
    } else {
      const boss = byId.get(r.reports_to);
      if (!boss) {
        if (!refusedIds.has(r.reports_to)) refuse(i, RULES.place, `reports_to "${r.reports_to}" is not an agent`);
      } else if (boss.status !== 'active' && boss.status !== 'paused') {
        refuse(i, RULES.place, `reports_to "${r.reports_to}" is ${boss.status}, not active`);
      } else if (reportsInALoop(r, byId)) {
        refuse(i, RULES.place, `the reporting line from "${r.id}" comes back to itself`);
      } else if (boss.status === 'paused') {
        // A paused lead is still the lead: what is sent there waits. A pause must always be possible.
        warn(i, RULES.place, `reports_to "${r.reports_to}" is paused, so what is sent there waits`);
      }
    }

    // 4. skills-exist-on-host
    const host = Object.hasOwn(town.hosts, r.host) ? town.hosts[r.host] : null;
    if (!host) {
      refuse(i, RULES.skills, `host "${r.host}" is not in the town's list of machines, so its skills cannot be confirmed`);
    } else {
      const absent = r.skills.filter((skill) => !host.skills.includes(skill));
      if (absent.length) refuse(i, RULES.skills, `not on host "${r.host}": ${absent.join(', ')}`);
    }

    // 5. apps-known-and-writes-allowed
    const strangers = Object.keys(r.apps).filter((app) => !town.apps.includes(app));
    if (strangers.length) refuse(i, RULES.apps, `not in the town's list of apps: ${strangers.join(', ')}`);
    const changes = Object.keys(r.apps).filter((app) => r.apps[app].write);
    const mayAct = r.job_kinds.some((kind) => Object.hasOwn(JOB_KINDS, kind)
      && levelRank(JOB_KINDS[kind]) >= levelRank('tell'));
    if (changes.length && !mayAct) {
      refuse(i, RULES.apps, `may change ${changes.join(', ')} but has no job kind at level tell or ask`);
    }

    // 6. job-kinds-within-level
    const unknownKinds = r.job_kinds.filter((kind) => !Object.hasOwn(JOB_KINDS, kind));
    if (unknownKinds.length) refuse(i, RULES.jobs, `not in the engine's table of job kinds: ${unknownKinds.join(', ')}`);
    const tooHigh = r.job_kinds.filter((kind) => Object.hasOwn(JOB_KINDS, kind)
      && levelRank(JOB_KINDS[kind]) > levelRank(r.max_level));
    if (tooHigh.length) {
      refuse(i, RULES.jobs, `above max_level "${r.max_level}": ${tooHigh.map((kind) => `${kind} (${JOB_KINDS[kind]})`).join(', ')}`);
    }

    // 7. hand-overs-have-roads
    for (const name of r.hands_to) {
      const other = byId.get(name);
      if (name === r.id) refuse(i, RULES.roads, 'an agent cannot hand work to itself');
      else if (!other) {
        if (!refusedIds.has(name)) refuse(i, RULES.roads, `hands_to "${name}" is not an agent`);
      } else if (other.status === 'retired') {
        refuse(i, RULES.roads, `hands_to "${name}" is retired and takes no work`);
      } else if (other.district !== r.district && districtIds.has(r.district) && districtIds.has(other.district)
        && !openRoads.has(`${r.district}>${other.district}`)) {
        refuse(i, RULES.roads, `no open road from "${r.district}" to "${other.district}" for the hand-over to "${name}"`);
      } else if (other.status === 'draft') {
        warn(i, RULES.roads, `hands_to "${name}" is still a draft and takes no work until the owner activates it`);
      }
    }

    // 8. memory-scopes-real
    for (const [field, verb] of [['reads', 'read'], ['writes', 'write to']]) {
      for (const scope of r[field]) {
        const reason = scopeProblem(scope, r, districtIds, (name) => byId.has(name) || refusedIds.has(name));
        if (reason) refuse(i, RULES.scopes, `${field}: "${scope}" ${reason.replace('%s', verb)}`);
      }
    }

    // 10. persona-and-instructions-files
    for (const [field, limit] of [['persona', town.settings.limits.persona_max_bytes],
      ['instructions', town.settings.limits.instructions_max_bytes]]) {
      const rel = r[field];
      if (!isSafeRelativePath(rel)) {
        refuse(i, RULES.files, `${field} "${rel}" must be a path inside the town, written with forward slashes`);
        continue;
      }
      const size = town.fileSize(rel);
      if (size === null) refuse(i, RULES.files, `${field} file "${rel}" does not exist`);
      else if (size > limit) refuse(i, RULES.files, `${field} file "${rel}" is ${size} bytes, over the limit of ${limit}`);
    }

    // 11. lead-has-no-acting-tools
    if (r.reports_to === null && leads.length === 1) {
      const acting = r.tools.filter((tool) => ACTING_TOOLS.includes(tool));
      if (acting.length) refuse(i, RULES.lead, `the lead may not hold a tool that edits or runs: ${acting.join(', ')}`);
    }
  }

  if (parsed.some((i) => rec(i).status !== 'retired') && leads.length === 0) {
    townFindings.push({ rule: RULES.place, message: 'no agent reports to nobody, so the town has no lead' });
  }

  // 9. budgets-add-up. An empty budget counts as nothing; a budget with no share above it fails closed.
  let districtTotal = 0;
  for (const district of town.districts) {
    const funded = working.filter((i) => rec(i).district === district.id && rec(i).budget_per_day > 0);
    const total = sum(funded.map((i) => rec(i).budget_per_day));
    if (district.budget_per_day !== null) districtTotal += district.budget_per_day;
    for (const i of funded) {
      if (district.budget_per_day === null) {
        refuse(i, RULES.budgets, `has a daily budget, but district "${district.id}" has no share to pay it from`);
      } else if (total > district.budget_per_day) {
        refuse(i, RULES.budgets, `the agents of "${district.id}" add up to ${total} a day, over its share of ${district.budget_per_day}`);
      }
    }
  }
  if (districtTotal > 0 && town.settings.budget_per_day === null) {
    townFindings.push({ rule: RULES.budgets, message: 'districts have a share, but the town has no daily budget to pay them from' });
  } else if (town.settings.budget_per_day !== null && districtTotal > town.settings.budget_per_day) {
    townFindings.push({ rule: RULES.budgets, message: `the districts add up to ${districtTotal} a day, over the town's ${town.settings.budget_per_day}` });
  }

  // 12. work-stays-covered
  // Whoever is active covers work, even while its own record waits for a mend elsewhere.
  // A pause makes work wait, and is warned about and never refused: the owner, and the engine
  // when a budget runs out, must always be able to pause. Work that would vanish is refused by
  // the operation, which sees the town before and after (docs/adr/0011).
  const active = parsed.filter((i) => rec(i).status === 'active');
  const paused = working.filter((i) => rec(i).status === 'paused');
  for (const i of working) {
    const strange = rec(i).checks_for.filter((subject) => !town.settings.check_subjects.includes(subject));
    if (strange.length) refuse(i, RULES.cover, `checks_for names what the town does not list as a check: ${strange.join(', ')}`);
  }
  for (const subject of town.settings.check_subjects) {
    if (active.some((i) => listOf(rec(i), 'checks_for').includes(subject))) continue;
    const blamed = paused.filter((i) => rec(i).checks_for.includes(subject));
    for (const i of blamed) warn(i, RULES.cover, `nobody active is left to check "${subject}" while this agent is paused`);
    if (!blamed.length) townFindings.push({ rule: RULES.cover, message: `no active agent checks "${subject}"` });
  }
  const activeKinds = new Set(active.flatMap((i) => listOf(rec(i), 'job_kinds')));
  for (const i of paused) {
    const orphaned = rec(i).job_kinds.filter((kind) => !activeKinds.has(kind));
    if (orphaned.length) warn(i, RULES.cover, `these kinds of job wait while this agent is paused, nobody else is active for them: ${orphaned.join(', ')}`);
  }

  // The triggers: each must name an agent or a district that exists, and a kind of job that is
  // in the engine's table and that the agent holds (triggers.js, docs/adr/0015).
  const triggerReport = checkTriggers(town);
  townFindings.push(...triggerReport.findings);
  warnings.push(...triggerReport.warnings);

  const records = results.map((result) => ({ ...result, accepted: result.refusals.length === 0 }));
  const accepted = records.filter((r) => r.accepted).length;
  return {
    records,
    town: townFindings,
    warnings,
    accepted,
    refused: records.length - accepted,
    ok: records.length > 0 && accepted === records.length && townFindings.length === 0,
  };
}

function reportsInALoop(record, byId) {
  // True only when the line returns to this record; a loop further up is the fault of those in it.
  const visited = new Set();
  let next = record.reports_to;
  while (next !== null && byId.has(next) && !visited.has(next)) {
    if (next === record.id) return true;
    visited.add(next);
    next = byId.get(next).reports_to;
  }
  return false;
}

// Why a scope may not be used, or null when it may. %s stands for "read" or "write to".
function scopeProblem(scope, record, districtIds, isAgent) {
  if (['owner', 'town', 'project'].includes(scope)) return null;
  const [kind, name, ...rest] = scope.split(':');
  if (rest.length === 0 && kind === 'district') {
    return districtIds.has(name) ? null : 'names a district that does not exist';
  }
  if (rest.length === 0 && kind === 'agent') {
    if (name === record.id) return null;
    return isAgent(name) ? "is another agent's scope, which an agent may never %s" : 'names an agent that does not exist';
  }
  return 'is not a scope (owner, town, project, district:<id>, agent:<id>)';
}

module.exports = { checkTown, RULES, TWELVE };
