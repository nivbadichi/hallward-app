'use strict';
// Managing the town: every change the owner can make, each as one all-or-nothing operation.
//
//   operate(townDir, name, change, { out, now, who, why, interrupt })
//
// Every operation takes the same road:
//   1. put back anything an earlier operation left half done (transaction.js)
//   2. read the town, and build in memory the town as it would be
//   3. run the check on that town; a refusal ends here and nothing on disk has changed
//   4. compile that town, and plan the agent files in the output folder
//   5. write everything together: the town's files, the kept versions, the agent files, and one
//      line in the change log. All of it happens, or none of it.
//
// Nothing is ever deleted from a town: retiring keeps the record, rolling back writes a new
// version, the change log only grows. Why each rule is the way it is: docs/adr/0010 to 0012.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { FIELD_NAMES, ID_PATTERN, PAUSE_REASONS, HOSTS, isPlainObject } = require('./record');
const { loadTown } = require('./town');
const { checkTown, RULES } = require('./checker');
const { compileTown } = require('./compiler');
const { outFolderProblem, planAgentFiles } = require('./agent-files');
const { commit, recover } = require('./transaction');
const { TRIGGER_FILE, TRIGGER_RULES, triggerInOrder, triggerShapeProblems } = require('./triggers');
const { dataFolderProblem, withTownHeld } = require('./data-folder');
const { timeSettingsProblem } = require('./guard');
const { capProblem, BILLING_MODES } = require('./limits');
const { pauseProblem } = require('./usage');

// Where the registry office keeps its books, inside the town's folder (docs/adr/0012).
const LOG_FILE = 'registry/changes.jsonl';
const versionFolder = (id, version) => `registry/versions/${id}/${version}`;

// The names of the refusals an operation itself can give. The check's own rules keep their names.
const REFUSALS = Object.freeze({
  who: 'only-the-owner',
  agent: 'no-such-agent',
  status: 'wrong-status',
  engine: 'set-by-the-engine',
  own: 'has-its-own-operation',
  same: 'nothing-to-change',
  input: 'not-understood',
  version: 'no-such-version',
  output: 'output-folder',
  compile: 'cannot-be-compiled',
  write: 'could-not-write',
  data: 'data-folder',
  busy: 'town-busy',
  trigger: 'no-such-trigger',
});

// Who may ask for what. The owner may do everything. The engine may pause an agent whose budget
// ran out or whose runs keep failing, and wake one it paused for budget; nothing else. An agent
// may do none of these: its "propose a change" will arrive as a draft that waits, and only the
// owner's activate turns a draft into a working agent.
const ENGINE_MAY = Object.freeze(['pause', 'resume']);

// Fields no edit may set: the first four belong to the engine, the rest have their own operation
// so that the change log says what really happened.
const ENGINE_FIELDS = Object.freeze(['id', 'version', 'status', 'pause_reason']);
const OWN_OPERATION = Object.freeze({
  district: 'move <id> --district <district>',
  host: 'move <id> --host <machine>',
  budget_per_day: 'budget agent <id> <amount>',
});

const jsonText = (value) => `${JSON.stringify(value, null, 2)}\n`;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sha = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');
const refusal = (rule, message) => ({ refused: [{ rule, message }] });

// A record with its fields in the one order every record file uses.
function inOrder(record) {
  const ordered = {};
  for (const name of FIELD_NAMES) if (Object.hasOwn(record, name)) ordered[name] = record[name];
  for (const name of Object.keys(record)) if (!Object.hasOwn(ordered, name)) ordered[name] = record[name];
  return ordered;
}

function entryOf(town, id) {
  return town.agents.find((entry) => entry.file === `${id}.json`) || null;
}

// The record of an agent an operation may work on, or a refusal.
function agentOf(town, id) {
  const entry = typeof id === 'string' ? entryOf(town, id) : null;
  if (!entry) return refusal(REFUSALS.agent, `there is no agent "${id}" in this town`);
  if (!isPlainObject(entry.record) || entry.record.id !== id) {
    return refusal(REFUSALS.agent, `the record of "${id}" cannot be read; mend the file by hand first`);
  }
  return { record: structuredClone(entry.record) };
}

function swapWords(value, swaps) {
  if (typeof value === 'string') return swaps.reduce((text, [from, to]) => text.split(from).join(to), value);
  if (Array.isArray(value)) return value.map((item) => swapWords(item, swaps));
  if (isPlainObject(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, swapWords(v, swaps)]));
  return value;
}

function fieldsProblem(fields) {
  if (!isPlainObject(fields)) return refusal(REFUSALS.input, 'the fields to set must be given by name');
  const unknown = Object.keys(fields).filter((name) => !FIELD_NAMES.includes(name));
  if (unknown.length) return refusal(RULES.shape, `unknown field: ${unknown.join(', ')}`);
  const engine = Object.keys(fields).filter((name) => ENGINE_FIELDS.includes(name));
  if (engine.length) {
    return refusal(REFUSALS.engine, `${engine.join(', ')} cannot be set by hand: the engine sets ${engine.length > 1 ? 'them' : 'it'}, through the operations`);
  }
  return null;
}

function statusProblem(record, wanted, verb) {
  if (wanted.includes(record.status)) return null;
  return refusal(REFUSALS.status, `"${record.id}" is ${record.status}; only ${wanted.map((s) => (s === 'active' ? 'an active' : `a ${s}`)).join(' or ')} agent can be ${verb}`);
}

// One trigger moved from one status to another, as a change for the road every operation takes.
function triggerStatus(town, id, from, to, verb, said) {
  const trigger = town.triggers.find((t) => isPlainObject(t) && t.id === id);
  if (!trigger) return refusal(REFUSALS.trigger, `there is no trigger "${id}" in this town`);
  if (!from.includes(trigger.status)) {
    return refusal(REFUSALS.status, `the trigger "${id}" is ${trigger.status}; only ${from.map((s) => (s === 'active' ? 'an active' : `a ${s}`)).join(' or ')} trigger can be ${verb}`);
  }
  const triggers = town.triggers.map((t) => (t === trigger ? { ...t, status: to } : t));
  return { target: `trigger:${id}`, triggers, said };
}

// ---- The operations. Each one reads the town as it is and says what would change:
//   target   what the change log names
//   agents   { id: the whole record as it would be }   (the engine raises `version` itself)
//   texts    { path inside the town: the whole new text }
//   settings / roads / districts / triggers   the whole new content of that file
//   said     the change in plain words, for the owner
const OPERATIONS = {
  add(town, { id, fields = {}, persona, instructions }) {
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
      return refusal(RULES.id, `id "${id}" must be lower case: letters, digits and dashes, starting with a letter`);
    }
    if (entryOf(town, id)) return refusal(RULES.id, `id "${id}" is already used by agents/${id}.json`);
    const bad = fieldsProblem(fields);
    if (bad) return bad;
    let template;
    try {
      template = JSON.parse(fs.readFileSync(path.join(town.dir, 'template', 'agent.json'), 'utf8').replace(/^﻿/, ''));
    } catch (error) {
      return refusal(REFUSALS.input, `the town's template for a new agent (template/agent.json) cannot be read (${error.code || error.message})`);
    }
    const district = typeof fields.district === 'string' ? fields.district : '';
    const record = inOrder({
      ...swapWords(template, [['<id>', id], ['<district>', district]]),
      ...structuredClone(fields),
      id, version: 1, status: 'draft', pause_reason: null,
    });
    if (record.reports_to === '') record.reports_to = null;
    const texts = {};
    for (const [field, text] of [['persona', persona], ['instructions', instructions]]) {
      const rel = record[field];
      if (typeof rel !== 'string') continue;
      if (typeof text === 'string') texts[rel] = text;
      else if (town.fileSize(rel) === null) texts[rel] = '';
    }
    return { target: `agent:${id}`, agents: { [id]: record }, texts, said: `${record.name || id} is added as a draft. A draft gets no agent file and no work until you activate it.` };
  },

  activate(town, { id }) {
    const { record, refused } = agentOf(town, id);
    if (refused) return { refused };
    const bad = statusProblem(record, ['draft'], 'activated');
    if (bad) return bad;
    record.status = 'active';
    return { target: `agent:${id}`, agents: { [id]: record }, said: `${record.name} is active.` };
  },

  edit(town, { id, fields = {}, persona, instructions }) {
    const { record, refused } = agentOf(town, id);
    if (refused) return { refused };
    const bad = fieldsProblem(fields) || statusProblem(record, ['draft', 'active', 'paused'], 'edited');
    if (bad) return bad;
    const own = Object.keys(fields).filter((name) => Object.hasOwn(OWN_OPERATION, name));
    if (own.length) {
      return refusal(REFUSALS.own, own.map((name) => `${name} is changed with: ${OWN_OPERATION[name]}`).join('; '));
    }
    Object.assign(record, structuredClone(fields));
    const texts = {};
    if (typeof persona === 'string' && typeof record.persona === 'string') texts[record.persona] = persona;
    if (typeof instructions === 'string' && typeof record.instructions === 'string') texts[record.instructions] = instructions;
    return { target: `agent:${id}`, agents: { [id]: record }, texts, said: `${record.name} is edited.` };
  },

  pause(town, { id, reason = 'owner' }) {
    const { record, refused } = agentOf(town, id);
    if (refused) return { refused };
    const bad = statusProblem(record, ['active'], 'paused');
    if (bad) return bad;
    if (!PAUSE_REASONS.includes(reason)) return refusal(REFUSALS.input, `a pause needs a reason: ${PAUSE_REASONS.join(', ')}`);
    record.status = 'paused';
    record.pause_reason = reason;
    return { target: `agent:${id}`, agents: { [id]: record }, said: `${record.name} is paused (reason: ${reason}). Its work waits.` };
  },

  resume(town, { id }) {
    const { record, refused } = agentOf(town, id);
    if (refused) return { refused };
    const bad = statusProblem(record, ['paused'], 'resumed');
    if (bad) return bad;
    const was = record.pause_reason;
    record.status = 'active';
    record.pause_reason = null;
    return { target: `agent:${id}`, agents: { [id]: record }, pausedFor: was, said: `${record.name} is active again.` };
  },

  'move-district'(town, { id, district }) {
    const { record, refused } = agentOf(town, id);
    if (refused) return { refused };
    const bad = statusProblem(record, ['draft', 'active', 'paused'], 'moved');
    if (bad) return bad;
    if (typeof district !== 'string' || !district) return refusal(REFUSALS.input, 'name the district to move to');
    const from = record.district;
    record.district = district;
    // Its shelf of shared notes moves with it; its roads and its budget share are the new district's.
    for (const field of ['reads', 'writes']) {
      if (Array.isArray(record[field])) {
        record[field] = [...new Set(record[field].map((scope) => (scope === `district:${from}` ? `district:${district}` : scope)))];
      }
    }
    return { target: `agent:${id}`, agents: { [id]: record }, said: `${record.name} moves from ${from} to ${district}.` };
  },

  'move-host'(town, { id, host }) {
    const { record, refused } = agentOf(town, id);
    if (refused) return { refused };
    const bad = statusProblem(record, ['draft', 'active', 'paused'], 'moved');
    if (bad) return bad;
    if (!HOSTS.includes(host)) return refusal(REFUSALS.input, `the machine must be one of ${HOSTS.join(', ')}`);
    const from = record.host;
    record.host = host;
    return { target: `agent:${id}`, agents: { [id]: record }, said: `${record.name} moves from the machine ${from} to ${host}. It takes effect at its next job.` };
  },

  clone(town, { id, newId, name }) {
    const { record: source, refused } = agentOf(town, id);
    if (refused) return { refused };
    if (typeof newId !== 'string' || !ID_PATTERN.test(newId)) {
      return refusal(RULES.id, `id "${newId}" must be lower case: letters, digits and dashes, starting with a letter`);
    }
    if (entryOf(town, newId)) return refusal(RULES.id, `id "${newId}" is already used by agents/${newId}.json`);
    // The same work parts, a blank face, no money of its own, and a draft.
    const record = inOrder({
      ...swapWords(source, [[`agent:${id}`, `agent:${newId}`]]),
      id: newId,
      name: typeof name === 'string' && name.trim() ? name : `${source.name} (copy)`,
      version: 1,
      status: 'draft',
      pause_reason: null,
      persona: `personas/${newId}.md`,
      instructions: `instructions/${newId}.md`,
      budget_per_day: null,
    });
    const work = typeof source.instructions === 'string' ? town.readText(source.instructions) : null;
    const texts = { [record.persona]: '', [record.instructions]: work === null ? '' : work };
    return { target: `agent:${newId}`, agents: { [newId]: record }, texts, said: `${record.name} is added as a draft: a copy of ${source.name}'s work parts with a blank face.` };
  },

  retire(town, { id }) {
    const { record, refused } = agentOf(town, id);
    if (refused) return { refused };
    const bad = statusProblem(record, ['draft', 'active', 'paused'], 'retired');
    if (bad) return bad;
    record.status = 'retired';
    record.pause_reason = null;
    const agents = { [id]: record };
    // Nobody can hand work to a retired agent, so it leaves the others' lists in the same step.
    const left = [];
    for (const entry of town.agents) {
      const other = entry.record;
      if (!isPlainObject(other) || other.id === id || other.status === 'retired') continue;
      if (Array.isArray(other.hands_to) && other.hands_to.includes(id)) {
        agents[other.id] = { ...structuredClone(other), hands_to: other.hands_to.filter((name) => name !== id) };
        left.push(other.id);
      }
    }
    const also = left.length ? ` It is taken off the hand-over lists of: ${left.join(', ')}.` : '';
    return { target: `agent:${id}`, agents, said: `${record.name} is retired. Its record and every kept version stay; nothing is deleted.${also}` };
  },

  'bring-back'(town, { id }) {
    const { record, refused } = agentOf(town, id);
    if (refused) return { refused };
    const bad = statusProblem(record, ['retired'], 'brought back');
    if (bad) return bad;
    record.status = 'draft';
    return { target: `agent:${id}`, agents: { [id]: record }, said: `${record.name} is back, as a draft. Activate it when it should work again.` };
  },

  rollback(town, { id, to }) {
    const { record: current, refused } = agentOf(town, id);
    if (refused) return { refused };
    const bad = statusProblem(current, ['draft', 'active', 'paused'], 'rolled back');
    if (bad) return bad;
    if (!Number.isInteger(to) || to < 1 || to >= current.version) {
      return refusal(REFUSALS.version, `"${id}" is at version ${current.version}; roll back to a version from 1 to ${current.version - 1}`);
    }
    const kept = path.join(town.dir, ...versionFolder(id, to).split('/'));
    let old;
    try {
      old = JSON.parse(fs.readFileSync(path.join(kept, 'record.json'), 'utf8'));
    } catch {
      return refusal(REFUSALS.version, `version ${to} of "${id}" is not among the kept versions`);
    }
    // Everything returns except what the engine keeps for itself: where the agent stands today
    // (a roll back never activates, pauses or retires), and the version, which only ever rises.
    const record = inOrder({ ...old, id, version: current.version, status: current.status, pause_reason: current.pause_reason });
    const texts = {};
    for (const [field, file] of [['persona', 'persona.md'], ['instructions', 'instructions.md']]) {
      try {
        if (typeof record[field] === 'string') texts[record[field]] = fs.readFileSync(path.join(kept, file), 'utf8');
      } catch { /* that version kept no such file; the check says so if the file is needed */ }
    }
    return { target: `agent:${id}`, agents: { [id]: record }, texts, said: `${record.name} is back to how it was at version ${to}, written as a new version. No version was erased.` };
  },

  budget(town, { scope, id, amount }) {
    if (!(amount === null || (typeof amount === 'number' && Number.isFinite(amount) && amount >= 0))) {
      return refusal(REFUSALS.input, 'a budget is an amount from 0, or "none" for no budget');
    }
    const words = amount === null ? 'no daily budget' : `a daily budget of ${amount}`;
    if (scope === 'agent') {
      const { record, refused } = agentOf(town, id);
      if (refused) return { refused };
      const bad = statusProblem(record, ['draft', 'active', 'paused'], 'given a budget');
      if (bad) return bad;
      record.budget_per_day = amount;
      return { target: `agent:${id}`, agents: { [id]: record }, said: `${record.name} has ${words}.` };
    }
    if (scope === 'district') {
      if (!town.districts.some((d) => d.id === id)) return refusal(RULES.place, `district "${id}" does not exist`);
      const districts = town.districts.map((d) => (d.id === id ? { ...d, budget_per_day: amount } : d));
      return { target: `district:${id}`, districts, said: `The district ${id} has ${words}.` };
    }
    if (scope === 'town') {
      return { target: 'town', settings: { ...town.settings, budget_per_day: amount }, said: `The town has ${words}.` };
    }
    // What one run may cost: the town's own cap on a run, in the same settings as the day's limit.
    if (scope === 'run') {
      const problem = capProblem('perRunUsd', amount);
      if (problem) return refusal(REFUSALS.input, problem);
      return {
        target: 'town',
        settings: { ...town.settings, limits: { ...town.settings.limits, max_usd_per_run: amount } },
        said: `One run may cost at most ${amount} US dollar(s).`,
      };
    }
    // How the town is paid for (docs/adr/0050): the owner's own Claude plan, or a paid key.
    if (scope === 'mode') {
      if (!BILLING_MODES.includes(id)) return refusal(REFUSALS.input, `the town is paid for by: ${BILLING_MODES.join(' or ')}`);
      return { target: 'town', settings: { ...town.settings, billing_mode: id }, said: id === 'plan' ? 'The town is paid for by your own Claude plan: no dollar budget, your Claude limits are watched instead.' : 'The town is paid for by a paid key: the daily and per-run dollar caps hold.' };
    }
    // Where HallWard pauses new work on the owner's own plan: a share of his two Claude limits.
    if (scope === 'usage') {
      const problem = pauseProblem(amount);
      if (problem) return refusal(REFUSALS.input, problem);
      return { target: 'town', settings: { ...town.settings, usage_guard: { pause_pct: amount } }, said: `HallWard pauses new work when either of your Claude limits is ${amount} percent used.` };
    }
    return refusal(REFUSALS.input, 'a budget is set for: agent <id>, district <id>, town, run, mode <plan|key> or usage <percent>');
  },

  road(town, { from, to, open }) {
    for (const end of [from, to]) {
      if (!town.districts.some((d) => d.id === end)) return refusal(RULES.place, `district "${end}" does not exist`);
    }
    if (from === to) return refusal(REFUSALS.input, 'a road joins two different districts');
    const exists = town.roads.some((r) => r.from === from && r.to === to);
    // A closed road stays on the map as closed; a road is never removed.
    const roads = exists
      ? town.roads.map((r) => (r.from === from && r.to === to ? { ...r, open } : r))
      : [...town.roads, { from, to, open }];
    if (!exists && !open) return refusal(REFUSALS.same, `there is no road from ${from} to ${to} to close`);
    return { target: `road:${from}>${to}`, roads, said: `The road from ${from} to ${to} is ${open ? 'open' : 'closed'}.` };
  },

  // A trigger says which kind of event makes which kind of job for whom. It is added, paused,
  // resumed and closed, and never deleted: a closed trigger stays in the file (docs/adr/0015).
  'trigger-add'(town, { id, fields = {} }) {
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
      return refusal(TRIGGER_RULES.shape, `the id "${id}" must be lower case: letters, digits and dashes, starting with a letter`);
    }
    if (town.triggers.some((t) => isPlainObject(t) && t.id === id)) {
      return refusal(TRIGGER_RULES.shape, `there is already a trigger "${id}"; a closed trigger keeps its id, so choose another`);
    }
    if (!isPlainObject(fields)) return refusal(REFUSALS.input, 'the fields of a trigger must be given by name');
    const set = Object.keys(fields).filter((name) => ['id', 'status'].includes(name));
    if (set.length) return refusal(REFUSALS.engine, `${set.join(', ')} cannot be set by hand: a new trigger starts active under the id it is added with`);
    const trigger = triggerInOrder({
      agent: null, district: null, pass: [], priority: 5, due_in_minutes: null,
      ...structuredClone(fields),
      id, status: 'active',
    });
    const shape = triggerShapeProblems(trigger);
    if (shape.length) return { refused: shape.map((message) => ({ rule: TRIGGER_RULES.shape, message })) };
    const whom = trigger.agent !== null ? trigger.agent : `the district ${trigger.district}`;
    return { target: `trigger:${id}`, triggers: [...town.triggers, trigger], said: `The trigger ${id} is added: an event ${trigger.source}/${trigger.type} makes a job ${trigger.kind} for ${whom}.` };
  },

  'trigger-pause'(town, { id }) {
    return triggerStatus(town, id, ['active'], 'paused', 'paused', `The trigger ${id} is paused: its events make no job until it is resumed.`);
  },

  'trigger-resume'(town, { id }) {
    return triggerStatus(town, id, ['paused'], 'active', 'resumed', `The trigger ${id} is active again. Events that came while it was paused stay without a job.`);
  },

  'trigger-close'(town, { id }) {
    return triggerStatus(town, id, ['active', 'paused'], 'closed', 'closed', `The trigger ${id} is closed for good. It stays in the file; nothing is deleted.`);
  },

  // The town's time zone and its quiet hours: the hours in which nothing starts by itself.
  // `from` and `to` are HH:MM in the town's time zone; both empty means no quiet hours.
  'quiet-hours'(town, { from = null, to = null, zone }) {
    const settings = { ...town.settings };
    if (typeof zone === 'string') settings.time_zone = zone;
    settings.quiet_hours = from === null && to === null ? null : { from, to };
    const bad = timeSettingsProblem(settings);
    if (bad) return refusal(REFUSALS.input, bad);
    const said = settings.quiet_hours
      ? `Quiet hours are from ${from} to ${to} (${settings.time_zone}): nothing starts by itself then.`
      : 'The town has no quiet hours.';
    return { target: 'town', settings, said };
  },

  // The one switch. Frozen means nothing starts by itself. Only the owner flips it, either way.
  freeze(town) {
    return { target: 'town', settings: { ...town.settings, switch: 'frozen' }, said: 'The town is frozen: nothing starts by itself.' };
  },

  open(town) {
    return { target: 'town', settings: { ...town.settings, switch: 'open' }, said: 'The town is open.' };
  },
};

// The town as it would be after a change, for the check and the compile step to read.
function townAfter(town, change) {
  const texts = change.texts || {};
  const agents = town.agents.map((entry) => {
    const id = entry.file.replace(/\.json$/, '');
    return Object.hasOwn(change.agents || {}, id) ? { file: entry.file, record: change.agents[id], error: null } : entry;
  });
  for (const id of Object.keys(change.agents || {})) {
    if (!entryOf(town, id)) agents.push({ file: `${id}.json`, record: change.agents[id], error: null });
  }
  agents.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  return {
    ...town,
    settings: change.settings || town.settings,
    roads: change.roads || town.roads,
    districts: change.districts || town.districts,
    triggers: change.triggers || town.triggers,
    agents,
    fileSize: (rel) => (Object.hasOwn(texts, rel) ? Buffer.byteLength(texts[rel], 'utf8') : town.fileSize(rel)),
    readText: (rel) => (Object.hasOwn(texts, rel) ? texts[rel] : town.readText(rel)),
  };
}

// The kinds of job somebody holds: an active agent does them, a paused one keeps them waiting.
function kindsHeld(town) {
  const held = new Set();
  for (const { record } of town.agents) {
    if (!isPlainObject(record) || !['active', 'paused'].includes(record.status) || !Array.isArray(record.job_kinds)) continue;
    for (const kind of record.job_kinds) held.add(kind);
  }
  return held;
}

// What changed between two values of the same thing, as { before, after } holding only what differs.
function difference(before, after) {
  const was = {};
  const is = {};
  for (const name of new Set([...Object.keys(before || {}), ...Object.keys(after || {})])) {
    const a = before ? before[name] : undefined;
    const b = after ? after[name] : undefined;
    if (!same(a, b)) {
      if (a !== undefined) was[name] = a;
      if (b !== undefined) is[name] = b;
    }
  }
  return { before: before ? was : null, after: after ? is : null };
}

function operate(townDir, name, change, context = {}) {
  const { out, data, now, who = 'owner', why = null, interrupt, busyMs } = context;
  if (!Object.hasOwn(OPERATIONS, name)) throw new Error(`there is no operation "${name}"`);
  if (typeof out !== 'string' || !out) throw new Error('an operation needs the folder the agent files go to');
  const at = new Date(now);
  if (now === undefined || now === null || Number.isNaN(at.getTime())) throw new Error('an operation needs the time, passed in');
  const dir = path.resolve(townDir);
  const refused = (list, extra = {}) => ({ ok: false, operation: name, refused: list, ...extra });

  const wrongPlace = outFolderProblem(dir, out);
  if (wrongPlace) return refused([{ rule: REFUSALS.output, message: wrongPlace }]);

  // Who is asking. The freeze switch and a draft's activation answer to the owner alone.
  if (who !== 'owner') {
    const allowed = who === 'engine' && ENGINE_MAY.includes(name)
      && (name !== 'pause' || ['budget', 'error'].includes((change || {}).reason));
    if (!allowed) {
      return refused([{ rule: REFUSALS.who, message: `only the owner's own command may do this (${name}); it was asked for by: ${who}` }]);
    }
    if (typeof why !== 'string' || !why.trim()) throw new Error('the engine must say why it changes the town');
  }

  // The town's data folder is named to every operation: holding its file is what keeps two
  // programs from changing one town at the same moment (docs/adr/0014).
  if (typeof data !== 'string' || !data) throw new Error('an operation needs the data folder of the town');
  const wrongData = dataFolderProblem(dir, data, out);
  if (wrongData) return refused([{ rule: REFUSALS.data, message: wrongData }]);

  const held = withTownHeld(data, () => operateHeld(dir, name, change, { out, at, who, why, interrupt, refused }), { busyMs });
  if (held.busy) {
    return refused([{ rule: REFUSALS.busy, message: 'another program is changing this town right now; nothing was changed, try again' }]);
  }
  return held.result;
}

// The operation itself, run while the town is held.
function operateHeld(dir, name, change, { out, at, who, why, interrupt, refused }) {
  const recovered = recover(dir);
  const before = loadTown(dir);
  const built = OPERATIONS[name](before, change || {});
  if (built.refused) return refused(built.refused, { recovered });
  if (who === 'engine' && name === 'resume' && built.pausedFor !== 'budget') {
    return refused([{ rule: REFUSALS.who, message: `the engine may only wake an agent it paused for budget; this one was paused for: ${built.pausedFor}` }], { recovered });
  }

  // What really differs. An operation that would change nothing is refused, so the change log
  // never holds a line for nothing and no version is spent.
  const changedAgents = {};
  for (const [id, record] of Object.entries(built.agents || {})) {
    const entry = entryOf(before, id);
    if (!entry) { changedAgents[id] = record; continue; }
    const texts = [record.persona, record.instructions].filter((rel) => Object.hasOwn(built.texts || {}, rel));
    const textChanged = texts.some((rel) => before.readText(rel) !== built.texts[rel]);
    if (same(entry.record, record) && !textChanged) continue;
    changedAgents[id] = inOrder({ ...record, version: entry.record.version + 1 });
  }
  const texts = {};
  for (const [rel, text] of Object.entries(built.texts || {})) {
    if (before.readText(rel) !== text || before.fileSize(rel) === null) texts[rel] = text;
  }
  const change2 = {
    agents: changedAgents,
    texts,
    settings: built.settings && !same(built.settings, before.settings) ? built.settings : null,
    roads: built.roads && !same(built.roads, before.roads) ? built.roads : null,
    districts: built.districts && !same(built.districts, before.districts) ? built.districts : null,
    triggers: built.triggers && !same(built.triggers, before.triggers) ? built.triggers : null,
  };
  if (!Object.keys(changedAgents).length && !change2.settings && !change2.roads && !change2.districts && !change2.triggers) {
    return refused([{ rule: REFUSALS.same, message: 'the town is already like that; nothing was changed' }], { recovered });
  }

  const after = townAfter(before, change2);

  // A text an operation writes is the face or the instructions of the agent it changes, in the
  // town's two folders for those, and in a file no other agent's record points to. Otherwise a
  // record's `persona` could be pointed at the town file, or at a neighbour's face, to overwrite it.
  for (const rel of Object.keys(texts)) {
    if (!/^(personas|instructions)\/[^/]+\.md$/.test(rel)) {
      return refused([{ rule: RULES.files, message: `"${rel}": a face is written under personas/ and instructions under instructions/, as one .md file` }], { recovered });
    }
    const owners = after.agents.filter(({ record }) => isPlainObject(record) && (record.persona === rel || record.instructions === rel));
    const others = owners.filter(({ record }) => !Object.hasOwn(changedAgents, record.id));
    if (others.length || owners.length > 1) {
      return refused([{ rule: RULES.files, message: `"${rel}" is ${others.length ? `the file of ${others[0].record.id}` : 'named by more than one agent'}; an operation writes only the changed agent's own files` }], { recovered });
    }
  }

  const report = checkTown(after);
  const warnings = report.warnings.map((w) => `${w.id}: ${w.message}`);

  // Freezing is the one change the check can never stop: it only ever makes the town safer.
  const frozenAnyway = name === 'freeze' && !report.ok;
  if (frozenAnyway) {
    if (before.problems.some((p) => p.message.startsWith('town.json'))) {
      return refused([{ rule: REFUSALS.write, message: 'town.json cannot be read, so it is not rewritten. An unreadable town already counts as frozen; mend the file by hand' }], { recovered });
    }
    warnings.push('the check refuses this town as it stands; it is frozen all the same, and its agent files are left as they were');
  } else if (!report.ok) {
    return refused([], { report, town: after, recovered });
  }

  // Work may wait (a pause) but may not vanish: a kind of job somebody held before must still
  // be held by somebody after. The check sees one town; only an operation sees both.
  const heldAfter = kindsHeld(after);
  const vanished = [...kindsHeld(before)].filter((kind) => !heldAfter.has(kind));
  if (vanished.length) {
    return refused([{ rule: RULES.cover, message: `no agent would be left for: ${vanished.join(', ')}. Give ${vanished.length > 1 ? 'these kinds of job' : 'this kind of job'} to another agent first` }], { recovered });
  }

  // The agent files, planned before anything is touched.
  let plan = { written: [], unchanged: [], removed: [], blocked: [] };
  let compiled = { files: [], skipped: [] };
  if (!frozenAnyway) {
    compiled = compileTown(after);
    if (!compiled.ok) return refused(compiled.errors.map((message) => ({ rule: REFUSALS.compile, message })), { recovered });
    plan = planAgentFiles(out, compiled.files);
    if (plan.blocked.length) return refused(plan.blocked.map((message) => ({ rule: REFUSALS.output, message })), { recovered });
  }

  // Everything that will be written, as one list.
  const inTown = (rel) => path.join(dir, ...rel.split('/'));
  const writes = [];
  const versions = [];
  const snapshot = (town, record) => {
    const folder = versionFolder(record.id, record.version);
    const files = [{ file: inTown(`${folder}/record.json`), text: jsonText(inOrder(record)) }];
    for (const [field, fileName] of [['persona', 'persona.md'], ['instructions', 'instructions.md']]) {
      const text = typeof record[field] === 'string' ? town.readText(record[field]) : null;
      if (text !== null) files.push({ file: inTown(`${folder}/${fileName}`), text });
    }
    return files;
  };
  const changes = [];
  for (const [id, record] of Object.entries(changedAgents)) {
    const entry = entryOf(before, id);
    writes.push({ file: inTown(`agents/${id}.json`), text: jsonText(record) });
    // The version being left is kept too, the first time it is left (a town from before this
    // slice has no kept versions yet).
    if (entry && !fs.existsSync(inTown(`${versionFolder(id, entry.record.version)}/record.json`))) {
      writes.push(...snapshot(before, entry.record));
    }
    writes.push(...snapshot(after, record));
    versions.push({ id, from: entry ? entry.record.version : null, to: record.version });
    const diff = difference(entry ? entry.record : null, record);
    for (const [field, label] of [['persona', 'persona_text'], ['instructions', 'instructions_text']]) {
      const rel = record[field];
      if (!Object.hasOwn(texts, rel)) continue;
      const old = entry ? before.readText(rel) : null;
      if (diff.before && old !== null) diff.before[label] = `sha256:${sha(old)}`;
      diff.after[label] = `sha256:${sha(texts[rel])}`;
    }
    changes.push({ target: `agent:${id}`, ...diff });
  }
  for (const [rel, text] of Object.entries(texts)) writes.push({ file: inTown(rel), text });
  if (change2.settings) {
    writes.push({ file: inTown('town.json'), text: jsonText(change2.settings) });
    changes.push({ target: 'town', ...difference(before.settings, change2.settings) });
  }
  if (change2.roads) {
    writes.push({ file: inTown('roads.json'), text: jsonText(change2.roads) });
    const key = (r) => `${r.from}>${r.to}`;
    const was = Object.fromEntries(before.roads.map((r) => [key(r), r.open ? 'open' : 'closed']));
    const is = Object.fromEntries(change2.roads.map((r) => [key(r), r.open ? 'open' : 'closed']));
    changes.push({ target: built.target, ...difference(was, is) });
  }
  if (change2.districts) {
    writes.push({ file: inTown('districts.json'), text: jsonText(change2.districts) });
    const byId = (list) => Object.fromEntries(list.map((d) => [d.id, d.budget_per_day]));
    changes.push({ target: built.target, ...difference(byId(before.districts), byId(change2.districts)) });
  }
  if (change2.triggers) {
    writes.push({ file: inTown(TRIGGER_FILE), text: jsonText(change2.triggers.map(triggerInOrder)) });
    const byId = (list) => Object.fromEntries(list.filter(isPlainObject).map((t) => [t.id, t]));
    const diff = difference(byId(before.triggers), byId(change2.triggers));
    const id = built.target.replace(/^trigger:/, '');
    const was = Object.hasOwn(diff.before, id) ? diff.before[id] : null;
    const is = diff.after[id];
    // A new trigger is written whole; a changed one says only what changed.
    changes.push({ target: built.target, ...(was === null ? { before: null, after: is } : difference(was, is)) });
  }
  const texts2 = new Map(compiled.files.map((file) => [file.name, file.text]));
  for (const fileName of plan.written) writes.push({ file: path.join(path.resolve(out), fileName), text: texts2.get(fileName) });
  const removes = plan.removed.map((fileName) => path.join(path.resolve(out), fileName));

  // One line in the change log: when, who, which operation, on what, before, after.
  const logFile = inTown(LOG_FILE);
  const main = changes.find((c) => c.target === built.target) || changes[0];
  const line = {
    seq: readChanges(dir).length + 1,
    at: at.toISOString(),
    who,
    ...(who === 'engine' ? { why } : {}),
    operation: name,
    target: built.target,
    before: main.before,
    after: main.after,
  };
  const others = changes.filter((c) => c !== main);
  if (others.length) line.also = others;
  if (warnings.length) line.warnings = warnings;

  try {
    commit(dir, { writes, removes, append: { file: logFile, line: `${JSON.stringify(line)}\n` } }, { interrupt });
  } catch (error) {
    if (error.killed) throw error;
    return refused([{ rule: REFUSALS.write, message: `the change could not be written (${error.code || error.message}); everything was put back as it was` }], { recovered });
  }

  return {
    ok: true, operation: name, target: built.target, said: built.said, versions, warnings, plan, line, recovered,
    skipped: compiled.skipped,
  };
}

// Every line of a town's change log, oldest first.
function readChanges(townDir) {
  let text;
  try {
    text = fs.readFileSync(path.join(path.resolve(townDir), ...LOG_FILE.split('/')), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  return text.split('\n').filter((row) => row.trim()).map((row) => JSON.parse(row));
}

// The versions of an agent the town keeps, lowest first.
function keptVersions(townDir, id) {
  try {
    return fs.readdirSync(path.join(path.resolve(townDir), 'registry', 'versions', id))
      .map(Number).filter(Number.isInteger).sort((a, b) => a - b);
  } catch {
    return [];
  }
}

module.exports = { operate, readChanges, keptVersions, OPERATIONS, REFUSALS, LOG_FILE, versionFolder };
