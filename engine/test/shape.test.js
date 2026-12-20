'use strict';
// The file itself: a record with a field the engine does not know, a field left out,
// or the wrong kind of value is refused before any of the twelve rules looks at it.

const test = require('node:test');
const assert = require('node:assert/strict');

const { RULES } = require('../src/checker');
const { checkAfter, rulesRefusing, messagesFor } = require('./helpers');

test('a record with an unknown field is refused, and the field is named', () => {
  const report = checkAfter((town, rec) => { rec('nigel').salary = 100; });
  assert.deepEqual(rulesRefusing(report, 'nigel'), [RULES.shape]);
  assert.ok(messagesFor(report, 'nigel').includes('unknown field: salary'));
  assert.equal(report.ok, false);
});

test('a misspelled field is refused twice: the real one is missing and the wrong one is unknown', () => {
  const report = checkAfter((town, rec) => {
    const nigel = rec('nigel');
    nigel.max_levle = nigel.max_level;
    delete nigel.max_level;
  });
  assert.deepEqual(rulesRefusing(report, 'nigel'), [RULES.fields, RULES.shape].sort());
});

test('a record with a missing field is refused, and the field is named', () => {
  const report = checkAfter((town, rec) => { delete rec('ambrose').budget_per_day; });
  assert.deepEqual(rulesRefusing(report, 'ambrose'), [RULES.fields]);
  assert.ok(messagesFor(report, 'ambrose').includes('missing: budget_per_day'));
});

test('one refused record does not make the others refused', () => {
  const report = checkAfter((town, rec) => { rec('douglas').salary = 100; });
  assert.deepEqual(report.records.filter((r) => !r.accepted).map((r) => r.id), ['douglas']);
  assert.deepEqual(report.town, []);
  assert.equal(report.accepted, 6);
  assert.equal(report.refused, 1);
});

const WRONG_VALUES = [
  ['name', ''],
  ['description', '   '],
  ['version', 0],
  ['version', '1'],
  ['version', 1.5],
  ['status', 'sleeping'],
  ['pause_reason', 'tired'],
  ['role', null],
  ['goal', 7],
  ['district', null],
  ['reports_to', ''],
  ['checks_for', 'dates'],
  ['checks_for', ['dates', 'dates']],
  ['persona', null],
  ['instructions', ''],
  ['model', 'claude-fable-5-2'],
  ['model', 'cheap'],
  ['tools', ['read', 'delete_everything']],
  ['tools', ['read', 'read']],
  ['skills', [1, 2]],
  ['apps', []],
  ['apps', { mail: true }],
  ['apps', { mail: { read: true } }],
  ['apps', { mail: { read: 'yes', write: false } }],
  ['apps', { mail: { read: true, write: false, admin: true } }],
  ['max_level', 'always'],
  ['job_kinds', null],
  ['reads', {}],
  ['writes', [null]],
  ['hands_to', 'douglas'],
  ['limits', null],
  ['limits', { max_turns: null, max_tries: 3 }],
  ['limits', { max_turns: null, max_tries: 0, max_minutes: null }],
  ['limits', { max_turns: null, max_tries: 3, max_minutes: null, max_cost: 1 }],
  ['budget_per_day', -1],
  ['budget_per_day', '2.00'],
  ['budget_per_day', Number.NaN],
  ['host', 'the-moon'],
  ['measures', [[]]],
];

for (const [field, value] of WRONG_VALUES) {
  test(`the wrong kind of value is refused: ${field} = ${JSON.stringify(value)}`, () => {
    const report = checkAfter((town, rec) => { rec('prudence')[field] = value; });
    assert.deepEqual(rulesRefusing(report, 'prudence'), [RULES.shape]);
    assert.ok(messagesFor(report, 'prudence').startsWith(`${field} must be`), messagesFor(report, 'prudence'));
    assert.deepEqual(report.records.filter((r) => !r.accepted).map((r) => r.id), ['prudence']);
  });
}

test('the model is a tier, never the real name of a model', () => {
  const report = checkAfter((town, rec) => { rec('douglas').model = 'opus'; });
  assert.deepEqual(rulesRefusing(report, 'douglas'), [RULES.shape]);
});

test('a paused agent must say why, and only a paused agent may', () => {
  const noReason = checkAfter((town, rec) => {
    rec('rupert').checks_for = [];
    rec('rupert').status = 'paused';
  });
  assert.ok(rulesRefusing(noReason, 'rupert').includes(RULES.shape));
  assert.ok(messagesFor(noReason, 'rupert').includes('must say why'));

  const reasonNoPause = checkAfter((town, rec) => { rec('rupert').pause_reason = 'budget'; });
  assert.deepEqual(rulesRefusing(reasonNoPause, 'rupert'), [RULES.shape]);
});

test('a record that is a list or a bare word, not one record, is refused as unreadable', () => {
  for (const notARecord of [[], 'douglas', 42, null]) {
    const report = checkAfter((town) => { town.agents.find((a) => a.file === 'pippa.json').record = notARecord; });
    assert.deepEqual(rulesRefusing(report, 'pippa'), [RULES.readable]);
  }
});

test('a town with no agent records at all is not accepted', () => {
  const report = checkAfter((town) => { town.agents.length = 0; });
  assert.equal(report.accepted, 0);
  assert.equal(report.ok, false);
});

test('a field named like a built-in part of the language is an unknown field like any other', () => {
  for (const name of ['__proto__', 'constructor', 'toString']) {
    const report = checkAfter((town) => {
      const entry = town.agents.find((a) => a.file === 'nigel.json');
      entry.record = JSON.parse(JSON.stringify(entry.record).replace(/}$/, `,"${name}":{"status":"retired"}}`));
    });
    assert.deepEqual(rulesRefusing(report, 'nigel'), [RULES.shape], name);
    assert.ok(messagesFor(report, 'nigel').includes(`unknown field: ${name}`), name);
  }
  const report = checkAfter((town, rec) => {
    rec('nigel').job_kinds.push('constructor');
    rec('nigel').host = 'toString';
  });
  assert.deepEqual(rulesRefusing(report, 'nigel'), [RULES.shape]);
  const kinds = checkAfter((town, rec) => { rec('nigel').job_kinds.push('constructor', '__proto__'); });
  assert.deepEqual(rulesRefusing(kinds, 'nigel'), [RULES.jobs]);
});
