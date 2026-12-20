'use strict';
// Triggers: the rules that say "this kind of event makes this kind of job for this agent or
// district". They are data in the town's definition (<town>/triggers.json), so the owner can
// add, pause, resume and close one. A trigger is never deleted: a closed one stays in the file.
//
// One trigger, always with these ten fields:
//   id              a word, like an agent's id
//   source, type    the event it answers: where it came from and what happened
//   kind            the kind of job it makes; it must be in the engine's table (job-kinds.js)
//   agent           who gets the job, or null when a district is named
//   district        the district that gets the job, or null when an agent is named
//   pass            which top-level names of the event's payload are handed to the job
//   priority        1 (first) to 9 (last)
//   due_in_minutes  null, or how long after the event the job is due
//   status          active | paused | closed
//
// What a job may do never comes from here: the kind's level is in the engine's code, and an
// event can choose neither the kind nor the agent (docs/adr/0015).

const { ID_PATTERN, isPlainObject, isText, isList } = require('./record');
const { JOB_KINDS, NEVER_KINDS } = require('./job-kinds');

const TRIGGER_FILE = 'triggers.json';
const TRIGGER_STATUSES = Object.freeze(['active', 'paused', 'closed']);
const WORD = /^[a-z][a-z0-9_-]*$/;

const TRIGGER_RULES = Object.freeze({
  shape: 'trigger-shape',
  target: 'trigger-target-exists',
  kind: 'trigger-kind-is-a-job',
  held: 'trigger-kind-held',
});

const isTextOrNull = (v) => v === null || isText(v);

const TRIGGER_FIELDS = Object.freeze([
  ['id', (v) => typeof v === 'string' && ID_PATTERN.test(v), 'a lower-case word: letters, digits and dashes, starting with a letter'],
  ['source', (v) => typeof v === 'string' && WORD.test(v), 'a lower-case word'],
  ['type', (v) => typeof v === 'string' && WORD.test(v), 'a lower-case word'],
  ['kind', isText, 'a kind of job'],
  ['agent', isTextOrNull, 'an agent, or empty when a district is named'],
  ['district', isTextOrNull, 'a district, or empty when an agent is named'],
  ['pass', (v) => Array.isArray(v) && isList(v), 'a list of names with no repeats'],
  ['priority', (v) => Number.isInteger(v) && v >= 1 && v <= 9, 'a whole number from 1 to 9'],
  ['due_in_minutes', (v) => v === null || (Number.isInteger(v) && v >= 1), 'empty or a whole number of minutes from 1'],
  ['status', (v) => TRIGGER_STATUSES.includes(v), `one of ${TRIGGER_STATUSES.join(', ')}`],
].map(([name, valid, expects]) => Object.freeze({ name, valid, expects })));

const TRIGGER_FIELD_NAMES = Object.freeze(TRIGGER_FIELDS.map((field) => field.name));

// A trigger with its fields in the one order the file uses.
function triggerInOrder(trigger) {
  const ordered = {};
  for (const name of TRIGGER_FIELD_NAMES) if (Object.hasOwn(trigger, name)) ordered[name] = trigger[name];
  for (const name of Object.keys(trigger)) if (!Object.hasOwn(ordered, name)) ordered[name] = trigger[name];
  return ordered;
}

// What is wrong with one trigger's own shape, as a list of sentences. Empty when it is sound.
function triggerShapeProblems(trigger) {
  if (!isPlainObject(trigger)) return ['a trigger must be written with its fields by name'];
  const problems = [];
  const missing = TRIGGER_FIELD_NAMES.filter((name) => !Object.hasOwn(trigger, name));
  if (missing.length) problems.push(`missing: ${missing.join(', ')}`);
  const unknown = Object.keys(trigger).filter((name) => !TRIGGER_FIELD_NAMES.includes(name));
  if (unknown.length) problems.push(`unknown field: ${unknown.join(', ')}`);
  for (const field of TRIGGER_FIELDS) {
    if (Object.hasOwn(trigger, field.name) && !field.valid(trigger[field.name])) {
      problems.push(`${field.name} must be ${field.expects}`);
    }
  }
  if (Object.hasOwn(trigger, 'agent') && Object.hasOwn(trigger, 'district')
    && isTextOrNull(trigger.agent) && isTextOrNull(trigger.district)
    && (trigger.agent === null) === (trigger.district === null)) {
    problems.push('a trigger names an agent or a district, one of the two');
  }
  return problems;
}

const recordsOf = (town) => town.agents.map((entry) => entry.record).filter(isPlainObject);
const holds = (record, kind) => Array.isArray(record.job_kinds) && record.job_kinds.includes(kind);

// The agents of a district who could be given this kind of job: not retired, and holding it.
function holdersIn(town, district, kind) {
  return recordsOf(town).filter((r) => r.district === district && r.status !== 'retired' && holds(r, kind));
}

// Who a trigger's job would go to in this town, as { agent: record } or { why: sentence }.
function targetOf(town, trigger) {
  if (trigger.agent !== null) {
    const record = recordsOf(town).find((r) => r.id === trigger.agent);
    return record ? { agent: record } : { why: `agent "${trigger.agent}" is not in this town` };
  }
  const holders = holdersIn(town, trigger.district, trigger.kind);
  if (holders.length === 1) return { agent: holders[0] };
  return { why: holders.length === 0
    ? `nobody in the district "${trigger.district}" holds the kind of job "${trigger.kind}"`
    : `${holders.map((r) => r.id).join(' and ')} in the district "${trigger.district}" all hold "${trigger.kind}", so the job has no one owner` };
}

// Judges the town's triggers. Returns { findings, warnings }: a finding refuses the town, a
// warning is said and refuses nothing. A closed trigger is judged for its shape alone: it makes
// no work, so the agent it once named may be long retired.
function checkTriggers(town) {
  const findings = [];
  const warnings = [];
  const find = (rule, id, message) => findings.push({ rule, message: `trigger "${id}": ${message}` });
  const warn = (rule, id, message) => warnings.push({ id: `trigger:${id}`, rule, message });
  const seen = new Set();
  const districtIds = new Set(town.districts.map((d) => d.id));

  (town.triggers || []).forEach((trigger, index) => {
    const id = isPlainObject(trigger) && typeof trigger.id === 'string' && trigger.id ? trigger.id : `number ${index + 1}`;
    const shape = triggerShapeProblems(trigger);
    for (const message of shape) find(TRIGGER_RULES.shape, id, message);
    if (shape.length) return;
    if (seen.has(trigger.id)) { find(TRIGGER_RULES.shape, id, 'this id is used by more than one trigger'); return; }
    seen.add(trigger.id);
    if (trigger.status === 'closed') return;

    // The kind must be a job the engine knows. A "never" is not in the table and cannot be one.
    if (!Object.hasOwn(JOB_KINDS, trigger.kind)) {
      find(TRIGGER_RULES.kind, id, NEVER_KINDS.includes(trigger.kind)
        ? `"${trigger.kind}" is never a job: the engine does not do it for anyone`
        : `"${trigger.kind}" is not in the engine's table of job kinds`);
      return;
    }

    if (trigger.agent !== null) {
      const record = recordsOf(town).find((r) => r.id === trigger.agent);
      if (!record) { find(TRIGGER_RULES.target, id, `agent "${trigger.agent}" does not exist`); return; }
      if (record.status === 'retired') { find(TRIGGER_RULES.target, id, `agent "${trigger.agent}" is retired and takes no work; close this trigger or add one for another agent`); return; }
      if (!holds(record, trigger.kind)) { find(TRIGGER_RULES.held, id, `agent "${trigger.agent}" does not hold the kind of job "${trigger.kind}"`); return; }
      if (trigger.status !== 'active') return;
      if (record.status === 'draft') warn(TRIGGER_RULES.target, id, `agent "${trigger.agent}" is still a draft, so this trigger makes no job until the owner activates it`);
      if (record.status === 'paused') warn(TRIGGER_RULES.target, id, `agent "${trigger.agent}" is paused, so the jobs this trigger makes wait`);
      return;
    }

    if (!districtIds.has(trigger.district)) { find(TRIGGER_RULES.target, id, `district "${trigger.district}" does not exist`); return; }
    const target = targetOf(town, trigger);
    if (!target.agent) { find(TRIGGER_RULES.held, id, target.why); return; }
    if (trigger.status !== 'active') return;
    if (target.agent.status === 'draft') warn(TRIGGER_RULES.target, id, `"${target.agent.id}", who holds this work in "${trigger.district}", is still a draft, so this trigger makes no job until the owner activates it`);
    if (target.agent.status === 'paused') warn(TRIGGER_RULES.target, id, `"${target.agent.id}", who holds this work in "${trigger.district}", is paused, so the jobs this trigger makes wait`);
  });

  return { findings, warnings };
}

module.exports = {
  TRIGGER_FILE, TRIGGER_STATUSES, TRIGGER_RULES, TRIGGER_FIELDS, TRIGGER_FIELD_NAMES,
  triggerInOrder, triggerShapeProblems, targetOf, checkTriggers,
};
