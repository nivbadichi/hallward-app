'use strict';
// Reads a town's definition from a folder into one plain object the checker can judge.
// Reading never changes anything, and a file that cannot be read becomes a finding, not a crash.
//
//   <town>/town.json        name, switch, check subjects, size limits, the town's daily budget
//   <town>/districts.json   the districts and each one's share of the budget
//   <town>/apps.json        the outside apps the town knows
//   <town>/roads.json       which district may hand work to which
//   <town>/hosts.json       the machines, and the skills present on each
//   <town>/triggers.json    which kind of event makes which kind of job for whom (may be absent)
//   <town>/agents/<id>.json one record per agent
//   <town>/personas/, <town>/instructions/   the files the records point to

const fs = require('node:fs');
const path = require('node:path');
const { BILLING_MODES } = require('./limits');
const { pauseProblem } = require('./usage');
const { isPlainObject, isText, isList } = require('./record');

const TOWN_RULE = 'town-definition';
const SWITCHES = ['open', 'paused', 'frozen'];

const isBudget = (v) => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0);
const isSize = (v) => Number.isInteger(v) && v > 0;

function readJson(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    return { error: `cannot be read (${error.code || error.message})` };
  }
  let value;
  try {
    value = JSON.parse(text.replace(/^﻿/, ''));
  } catch (error) {
    return { error: `is not valid JSON (${error.message})` };
  }
  const twice = repeatedNames(text);
  if (twice.length) {
    return { error: `names ${twice.map((name) => `"${name}"`).join(', ')} twice in one place; only one of the two values would count` };
  }
  return { value };
}

// The names written twice inside one object of a JSON text that is already known to be valid.
// JSON.parse keeps the last of two and says nothing, so a record could read one way to a person
// and another way to the engine.
function repeatedNames(text) {
  const found = [];
  const stack = []; // per open bracket: a Set of names for an object, null for a list
  let expectsName = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === '"') {
      let end = i + 1;
      while (text[end] !== '"') end += text[end] === '\\' ? 2 : 1;
      if (expectsName) {
        const name = JSON.parse(text.slice(i, end + 1));
        const names = stack[stack.length - 1];
        if (names.has(name) && !found.includes(name)) found.push(name);
        names.add(name);
        expectsName = false;
      }
      i = end;
    } else if (c === '{') {
      stack.push(new Set());
      expectsName = true;
    } else if (c === '[') {
      stack.push(null);
    } else if (c === '}' || c === ']') {
      stack.pop();
      expectsName = false;
    } else if (c === ',') {
      expectsName = stack[stack.length - 1] !== null;
    }
  }
  return found;
}

// A path written in a record: forward slashes, inside the town, never upward or absolute.
function isSafeRelativePath(rel) {
  if (typeof rel !== 'string' || rel.length === 0) return false;
  if (rel.includes('\\') || rel.includes('\0') || rel.startsWith('/') || /^[A-Za-z]:/.test(rel)) return false;
  return rel.split('/').every((part) => part.length > 0 && part !== '.' && part !== '..');
}

function loadTown(dir) {
  const root = path.resolve(dir);
  const problems = [];
  const problem = (message) => problems.push({ rule: TOWN_RULE, message });

  const part = (name, valid, expects, fallback) => {
    const { value, error } = readJson(path.join(root, name));
    if (error) { problem(`${name} ${error}`); return fallback; }
    if (!valid(value)) { problem(`${name} must hold ${expects}`); return fallback; }
    return value;
  };

  const settings = part('town.json',
    (v) => isPlainObject(v) && isText(v.name) && SWITCHES.includes(v.switch) && isList(v.check_subjects)
      && isBudget(v.budget_per_day) && isPlainObject(v.limits)
      && isSize(v.limits.persona_max_bytes) && isSize(v.limits.instructions_max_bytes)
      && (v.limits.max_running === undefined || isSize(v.limits.max_running))
      && (v.limits.max_usd_per_run === undefined || (typeof v.limits.max_usd_per_run === 'number' && Number.isFinite(v.limits.max_usd_per_run) && v.limits.max_usd_per_run > 0))
      && (v.limits.standing_note_max_bytes === undefined || isSize(v.limits.standing_note_max_bytes))
      && (v.billing_mode === undefined || BILLING_MODES.includes(v.billing_mode))
      && (v.usage_guard === undefined || (isPlainObject(v.usage_guard) && pauseProblem(v.usage_guard.pause_pct) === null)),
    `name, switch (${SWITCHES.join(', ')}), check_subjects, budget_per_day and limits with persona_max_bytes and instructions_max_bytes (and, when written, billing_mode: ${BILLING_MODES.join(' or ')}, and usage_guard with a pause_pct the owner may set)`,
    {
      name: path.basename(root), switch: 'frozen', check_subjects: [], budget_per_day: null,
      limits: { persona_max_bytes: 1, instructions_max_bytes: 1 },
    });

  // The town's time zone and quiet hours are optional; when written, they must make sense (guard.js).
  const { timeSettingsProblem } = require('./guard');
  const timeProblem = timeSettingsProblem(settings);
  if (timeProblem) problem(`town.json: ${timeProblem}`);

  const districts = part('districts.json',
    (v) => Array.isArray(v) && v.every((d) => isPlainObject(d) && isText(d.id) && isBudget(d.budget_per_day))
      && new Set(v.map((d) => d.id)).size === v.length,
    'a list of districts, each with a different id and a budget_per_day (empty or an amount)', []);

  const apps = part('apps.json', isList, 'a list of app names with no repeats', []);

  const roads = part('roads.json',
    (v) => Array.isArray(v) && v.every((r) => isPlainObject(r) && isText(r.from) && isText(r.to) && typeof r.open === 'boolean'),
    'a list of roads, each with from, to and open (true or false)', []);

  const hosts = part('hosts.json',
    (v) => isPlainObject(v) && Object.values(v).every((h) => isPlainObject(h) && isList(h.skills)),
    'machines by name, each with a list of skills', {});

  // The triggers. A town from before triggers existed has no such file, and that is a town
  // with no triggers. What each trigger must hold is the check's to judge (triggers.js).
  const triggers = fs.existsSync(path.join(root, 'triggers.json'))
    ? part('triggers.json', Array.isArray, 'a list of triggers', [])
    : [];

  const districtIds = new Set(districts.map((d) => d.id));
  for (const road of roads) {
    for (const end of [road.from, road.to]) {
      if (!districtIds.has(end)) problem(`roads.json names the district "${end}", which is not in districts.json`);
    }
  }

  const agents = [];
  const agentsDir = path.join(root, 'agents');
  let names = [];
  try {
    names = fs.readdirSync(agentsDir).filter((name) => name.endsWith('.json')).sort();
  } catch (error) {
    problem(`the agents folder cannot be read (${error.code || error.message})`);
  }
  for (const name of names) {
    const { value, error } = readJson(path.join(agentsDir, name));
    agents.push({ file: name, record: error ? null : value, error: error ? `agents/${name} ${error}` : null });
  }

  // The size of a file a record points to, in bytes; null when it is missing, the path is not
  // allowed, or it is a link that leads out of the town (the same wall as readText below).
  const fileSize = (rel) => {
    if (!isSafeRelativePath(rel)) return null;
    try {
      const home = fs.realpathSync(root);
      const real = fs.realpathSync(path.join(root, ...rel.split('/')));
      if (!real.startsWith(home + path.sep)) return null;
      const stat = fs.statSync(real);
      return stat.isFile() ? stat.size : null;
    } catch {
      return null;
    }
  };

  // The text of a file a record points to; null when the path is not allowed, the file is missing,
  // or it is a link that leads out of the town. Used by the compile step, which copies this text
  // into an agent's file: nothing from outside the town's folder may get in that way.
  const readText = (rel) => {
    if (!isSafeRelativePath(rel)) return null;
    try {
      const home = fs.realpathSync(root);
      const real = fs.realpathSync(path.join(root, ...rel.split('/')));
      if (!real.startsWith(home + path.sep) || !fs.statSync(real).isFile()) return null;
      return fs.readFileSync(real, 'utf8');
    } catch {
      return null;
    }
  };

  return { dir: root, settings, districts, apps, roads, hosts, triggers, agents, problems, fileSize, readText };
}

module.exports = { loadTown, isSafeRelativePath, repeatedNames, TOWN_RULE, SWITCHES };
