'use strict';
// The sample town as it is kept in the repository: all seven records are accepted,
// and the files around them agree with the engine.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { checkTown, TWELVE, RULES } = require('../src/checker');
const { FIELD_NAMES } = require('../src/record');
const { JOB_KINDS, LEVELS } = require('../src/job-kinds');
const { SAMPLE_TOWN, sampleTown } = require('./helpers');

const SEVEN = ['ambrose', 'douglas', 'nigel', 'pippa', 'prudence', 'rupert', 'sterling'];

test('the seven records of the sample town are all accepted', () => {
  const report = checkTown(sampleTown());
  assert.deepEqual(report.records.map((r) => r.id), SEVEN);
  for (const record of report.records) {
    assert.deepEqual(record.refusals, [], `${record.id} should be accepted`);
    assert.equal(record.accepted, true);
  }
  assert.deepEqual(report.town, []);
  assert.equal(report.accepted, 7);
  assert.equal(report.refused, 0);
  assert.equal(report.ok, true);
});

test('a record has 26 fields, and the checker has twelve rules with twelve different names', () => {
  assert.equal(FIELD_NAMES.length, 26);
  assert.equal(new Set(FIELD_NAMES).size, 26);
  assert.equal(TWELVE.length, 12);
  assert.equal(new Set(TWELVE).size, 12);
  assert.equal(new Set(Object.values(RULES)).size, Object.values(RULES).length);
});

test('every record file lists the 26 fields in the one agreed order', () => {
  for (const { file, record } of sampleTown().agents) {
    assert.deepEqual(Object.keys(record), FIELD_NAMES, file);
  }
});

test('the template for a new agent has exactly the 26 fields, in order, and starts as a draft', () => {
  const template = JSON.parse(fs.readFileSync(path.join(SAMPLE_TOWN, 'template', 'agent.json'), 'utf8'));
  assert.deepEqual(Object.keys(template), FIELD_NAMES);
  assert.equal(template.status, 'draft');
  assert.equal(template.version, 1);
  assert.equal(template.max_level, 'alone');
  assert.equal(template.budget_per_day, null);
});

test('every agent has its own persona file and instructions file, and no file is left over', () => {
  for (const folder of ['personas', 'instructions']) {
    const files = fs.readdirSync(path.join(SAMPLE_TOWN, folder)).sort();
    assert.deepEqual(files, SEVEN.map((id) => `${id}.md`), folder);
  }
});

test('every job kind in the engine has a real level, and an active agent in the sample town', () => {
  const held = new Set(sampleTown().agents.flatMap(({ record }) => record.job_kinds));
  for (const [kind, level] of Object.entries(JOB_KINDS)) {
    assert.ok(LEVELS.includes(level), `${kind} has the level "${level}"`);
    assert.ok(held.has(kind), `no agent of the sample town does "${kind}"`);
  }
});

test('the sample town is frozen, has no budget yet, and holds nothing about a real person', () => {
  const town = sampleTown();
  assert.equal(town.settings.switch, 'frozen');
  assert.equal(town.settings.budget_per_day, null);
  for (const { record } of town.agents) assert.equal(record.budget_per_day, null, record.id);

  const everything = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else everything.push(fs.readFileSync(full, 'utf8'));
    }
  };
  walk(SAMPLE_TOWN);
  const text = everything.join('\n');
  // The engine's code serves any owner: no address, no web address, no account name in the sample.
  assert.doesNotMatch(text, /@[a-z0-9-]+\.[a-z]{2,}/i, 'an e-mail address');
  assert.doesNotMatch(text, /https?:\/\//i, 'a web address');
});
