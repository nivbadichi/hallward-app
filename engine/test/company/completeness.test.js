'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { completeness, mandatoryFields } = require('../../src/company/completeness');

const full = () => ({
  fields: mandatoryFields({ size: 'XS', playbook: 'websites' }).map((id) => ({ id, title: id, mandatory: true, status: 'confirmed', text: 'known' })),
  assumptions: [{ id: 'a1', text: 'Hebrew only', scope_changing: true, confirmed: true }],
  requirements: [{ id: 'R1', text: 'splits the bill', priority: 'must', accept: ['100 for 4 is 25'] }],
});
const kinds = (spec) => completeness(spec).missing.map((m) => `${m.kind}:${m.id}`);

test('a full specification is complete', () => assert.deepEqual(completeness(full()), { missing: [], complete: true }));
test('the frozen samples say the same as the code', () => {
  const playback = require('./fixtures/project-playback.json').spec;
  assert.deepEqual(completeness(playback), { missing: playback.missing, complete: false });
  // The interview sample holds the same unconfirmed assumption but leaves it off its own list; the
  // plan (section 14, point 5) counts it, so the code does too.
  const interview = require('./fixtures/project-interview.json').spec;
  assert.deepEqual(completeness(interview).missing.filter((m) => m.kind !== 'assumption'), interview.missing);
});
test('an empty, blank or absent mandatory field is missing', () => {
  for (const change of [{ status: 'empty' }, { text: '  ' }]) {
    const spec = full(); Object.assign(spec.fields[0], change);
    assert.deepEqual(kinds(spec), ['field:purpose']);
  }
  const spec = full(); spec.fields.shift();
  assert.deepEqual(kinds(spec), ['field:purpose']);
});
test('only an unconfirmed assumption that changes the scope is missing', () => {
  const spec = full(); spec.assumptions[0].confirmed = false;
  assert.deepEqual(kinds(spec), ['assumption:a1']);
  spec.assumptions[0].scope_changing = false;
  assert.deepEqual(kinds(spec), []);
});
test('no requirements, and a requirement nobody can check, are missing', () => {
  const spec = full(); spec.requirements[0].accept = [' '];
  assert.deepEqual(kinds(spec), ['acceptance:R1']);
  spec.requirements = [];
  assert.deepEqual(kinds(spec), ['requirements:requirements']);
});
test('nothing at all is never complete', () => {
  for (const spec of [undefined, null, {}, { fields: 'x' }]) assert.equal(completeness(spec).complete, false);
});
test('the technical side is mandatory only for the larger sizes, the look only where there is a screen', () => {
  assert.equal(mandatoryFields({ size: 'XS', playbook: 'websites' }).includes('technical'), false);
  assert.equal(mandatoryFields({ size: 'M', playbook: 'websites' }).includes('technical'), true);
  assert.equal(mandatoryFields({ size: 'S', playbook: 'automation' }).includes('look'), false);
});
