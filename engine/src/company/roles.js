'use strict';
// The roles of the company, read from engine/company/company.json. That file is built from the handbook
// by scripts/build-company.mjs; it is checked again here, because an installed copy can be damaged or
// edited, and a reviewer that can write is not a reviewer.

const fs = require('node:fs');
const path = require('node:path');

const FILE = path.join(__dirname, '..', '..', 'company', 'company.json');
const TOOLS = new Set(['Read', 'Grep', 'Glob', 'Edit', 'Write']);
const MODES = new Set(['write', 'review', 'build', 'plan', 'none', 'search', 'look']);
// These modes have exactly these tools and no others. Only the researcher (UXR) may search or look.
const EXACT = { none: [], search: ['WebSearch'], look: ['Read'] };
const MAX_SKILL = 6000;
const WRITING = ['Edit', 'Write'];

function deepFreeze(value) {
  if (value && typeof value === 'object') { Object.values(value).forEach(deepFreeze); Object.freeze(value); }
  return value;
}

function faultsOf(data) {
  const faults = [];
  const text = (value, what) => { if (typeof value !== 'string' || !value.trim()) faults.push(`${what} is missing`); };
  text(data?.version, 'version');
  if (!data?.process?.sizes || !Array.isArray(data.process.floor) || !Array.isArray(data.process.package_parts)) faults.push('process is missing');
  if (!data?.roles || Object.keys(data.roles).length === 0) faults.push('roles are missing');
  for (const [code, role] of Object.entries(data?.roles || {})) {
    if (role.code !== code) faults.push(`${code}: the code inside is ${role.code}`);
    for (const part of ['title_he', 'title_en', 'purpose', 'page', 'instructions']) text(role[part], `${code}: ${part}`);
    const modes = Object.entries(role.modes || {});
    if (modes.length === 0) faults.push(`${code}: modes are missing`);
    for (const [name, mode] of modes) {
      const at = `${code} ${name}`;
      if (!MODES.has(name)) faults.push(`${at}: unknown mode`);
      const tools = Array.isArray(mode.tools) ? mode.tools : [];
      if (Object.hasOwn(EXACT, name)) {
        if (!Array.isArray(mode.tools) || tools.join() !== EXACT[name].join()) faults.push(`${at}: its tools must be exactly [${EXACT[name]}]`);
        if (name !== 'none' && code !== 'UXR') faults.push(`${at}: only UXR may ${name}`);
      } else if (tools.length === 0) faults.push(`${at}: tools are missing`);
      if (!Object.hasOwn(EXACT, name)) for (const tool of tools) if (!TOOLS.has(tool)) faults.push(`${at}: the tool ${tool} is not allowed`);
      const writes = tools.some((tool) => WRITING.includes(tool));
      if (name === 'review' && writes) faults.push(`${at}: a reviewer cannot have a tool that writes`);
      if (name !== 'review' && !Object.hasOwn(EXACT, name) && !writes) faults.push(`${at}: has no tool that writes`);
      text(mode.model, `${at}: model`);
      for (const part of ['maxTurns', 'maxMinutes']) if (!Number.isInteger(mode[part]) || mode[part] < 1) faults.push(`${at}: ${part} is not a whole number above 0`);
    }
  }
  if (!data?.skills || !data.role_skills) faults.push('skills are missing');
  for (const [name, words] of Object.entries(data?.skills || {})) {
    text(words, `skill ${name}`);
    if (String(words).length > MAX_SKILL) faults.push(`skill ${name} is longer than ${MAX_SKILL} characters`);
  }
  for (const [code, names] of Object.entries(data?.role_skills || {})) if (!data.roles?.[code] || !Array.isArray(names)) faults.push(`skills of ${code}: there is no such role, or no list`);
  return faults;
}

function loadCompany({ file = FILE } = {}) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const faults = faultsOf(data);
  if (faults.length) throw new Error(`The company file cannot be used: ${faults.join('; ')}.`);
  return deepFreeze({ version: data.version, process: data.process, roles: data.roles, skills: data.skills, role_skills: data.role_skills });
}

// -> { code, title_he, title_en, purpose, page, instructions, mode, tools, model, maxTurns, maxMinutes }
function roleFor(company, code, mode) {
  const role = Object.hasOwn(company.roles, code) ? company.roles[code] : null;
  if (!role) throw new Error(`There is no role ${code}.`);
  if (!Object.hasOwn(role.modes, mode)) throw new Error(`The role ${code} has no mode ${mode}.`);
  const { modes, ...page } = role;
  return Object.freeze({ ...page, mode, ...modes[mode] });
}

// -> [{ name, text }], in the order the role reads them; empty for a role that has none, and without a
// skill that this build does not carry.
function skillsFor(company, code) {
  if (!Object.hasOwn(company.roles, code)) throw new Error(`There is no role ${code}.`);
  const names = Object.hasOwn(company.role_skills, code) ? company.role_skills[code] : [];
  return names.filter((name) => Object.hasOwn(company.skills, name)).map((name) => ({ name, text: company.skills[name] }));
}

module.exports = { loadCompany, roleFor, skillsFor, deepFreeze };
