'use strict';
// The shape of one agent record: 26 fields, always all present, nothing else allowed.
// The order here is the order the template and the sample town use.
// What each field means, for a person: engine/README.md.

const { LEVELS } = require('./job-kinds');

const STATUSES = Object.freeze(['draft', 'active', 'paused', 'retired']);
const PAUSE_REASONS = Object.freeze(['owner', 'budget', 'error']);
const MODEL_TIERS = Object.freeze(['strongest', 'strong']);
const TOOLS = Object.freeze(['read', 'search', 'write_files', 'run_commands']);
const ACTING_TOOLS = Object.freeze(['write_files', 'run_commands']);
const HOSTS = Object.freeze(['server', 'owner_pc', 'cloud']);
const LIMIT_KEYS = Object.freeze(['max_turns', 'max_tries', 'max_minutes']);
const ID_PATTERN = /^[a-z][a-z0-9-]*$/;

const isText = (v) => typeof v === 'string' && v.trim().length > 0;
const isTextOrEmpty = (v) => v === null || isText(v);
const isList = (v) => Array.isArray(v) && v.every(isText) && new Set(v).size === v.length;
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isCount = (v) => Number.isInteger(v) && v >= 1;
const oneOf = (allowed) => (v) => allowed.includes(v);

function isApps(v) {
  if (!isPlainObject(v)) return false;
  return Object.values(v).every((grant) =>
    isPlainObject(grant)
    && Object.keys(grant).sort().join(',') === 'read,write'
    && typeof grant.read === 'boolean'
    && typeof grant.write === 'boolean');
}

function isLimits(v) {
  if (!isPlainObject(v)) return false;
  if (Object.keys(v).sort().join(',') !== [...LIMIT_KEYS].sort().join(',')) return false;
  return LIMIT_KEYS.every((key) => v[key] === null || isCount(v[key]));
}

// name, the test a value must pass, and what to say when it does not.
const FIELDS = Object.freeze([
  ['id', (v) => typeof v === 'string', 'a word'],
  ['name', isText, 'a name'],
  ['description', isText, 'one or two sentences'],
  ['version', isCount, 'a whole number from 1'],
  ['status', oneOf(STATUSES), `one of ${STATUSES.join(', ')}`],
  ['pause_reason', (v) => v === null || PAUSE_REASONS.includes(v), `empty or one of ${PAUSE_REASONS.join(', ')}`],
  ['role', isText, 'a few words'],
  ['goal', isText, 'one sentence'],
  ['district', isText, 'the name of a district'],
  ['reports_to', isTextOrEmpty, 'an agent, or empty for the lead'],
  ['checks_for', isList, 'a list of words with no repeats'],
  ['persona', isText, 'the path of a file'],
  ['instructions', isText, 'the path of a file'],
  ['model', oneOf(MODEL_TIERS), `one of ${MODEL_TIERS.join(', ')}`],
  ['tools', (v) => isList(v) && v.every(oneOf(TOOLS)), `a list from ${TOOLS.join(', ')}`],
  ['skills', isList, 'a list of skill names with no repeats'],
  ['apps', isApps, 'app names, each with read and write set to true or false'],
  ['max_level', oneOf(LEVELS), `one of ${LEVELS.join(', ')}`],
  ['job_kinds', isList, 'a list of job kinds with no repeats'],
  ['reads', isList, 'a list of scopes with no repeats'],
  ['writes', isList, 'a list of scopes with no repeats'],
  ['hands_to', isList, 'a list of agents with no repeats'],
  ['limits', isLimits, `${LIMIT_KEYS.join(', ')}, each empty or a whole number from 1`],
  ['budget_per_day', (v) => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0), 'empty or an amount from 0'],
  ['host', oneOf(HOSTS), `one of ${HOSTS.join(', ')}`],
  ['measures', isList, 'a list of words with no repeats'],
].map(([name, valid, expects]) => Object.freeze({ name, valid, expects })));

const FIELD_NAMES = Object.freeze(FIELDS.map((field) => field.name));

module.exports = {
  FIELDS, FIELD_NAMES, STATUSES, PAUSE_REASONS, MODEL_TIERS, TOOLS, ACTING_TOOLS, HOSTS,
  LIMIT_KEYS, ID_PATTERN, isPlainObject, isText, isList,
};
