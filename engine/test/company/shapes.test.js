'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readAnswer, exampleOf, safePath, isReview } = require('../../src/company/shapes');

const say = (value) => `Some words.\n\n\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\`\n`;
const without = (value, ...keys) => Object.fromEntries(Object.entries(value).filter(([k]) => !keys.includes(k)));
const STEPS = ['intake', 'qualification', 'interview', 'discovery', 'prd', 'prd-review', 'estimate', 'finance', 'design', 'design-review', 'architecture', 'architecture-review', 'tests', 'build', 'code-review', 'qa', 'security', 'manual', 'package-check', 'release', 'closing'];

test('the example every brief shows is itself a good answer, and extra keys pass', () => {
  for (const step of STEPS) {
    const read = readAnswer(step, say({ ...exampleOf(step), extra: 1 }));
    assert.equal(read.ok, true, `${step}: ${read.why}`);
  }
});
test('the last json block is the answer, and fences inside a document do not cut it', () => {
  const doc = { ...exampleOf('design'), doc: '# x\n```json\n{"a":1}\n```\nend' };
  const read = readAnswer('design', `${say({ doc: 'old' })}\nthen\n${say(doc)}`);
  assert.equal(read.value.doc, doc.doc);
  assert.equal(readAnswer('design', say(doc).replace(/\n/g, '\r\n')).ok, true);
});
test('no block, a broken block, or something that is not an object is refused with a reason', () => {
  for (const text of ['', null, 'done', '```json\n{"a":\n```', '```json\n[1]\n```', '```json\nnull\n```']) {
    const read = readAnswer('prd', text);
    assert.equal(read.ok, false);
    assert.ok(read.why.length > 10);
  }
});
test('a finding of 1 or 2 is never a pass, and 3 or 4 may be', () => {
  for (const [severity, passed] of [[1, false], [2, false], [3, true], [4, true]]) {
    assert.equal(readAnswer('qa', say({ passed: true, findings: [{ severity, text: 'x' }], summary: 's' })).value.passed, passed);
  }
  assert.equal(readAnswer('qa', say({ passed: false, findings: [], summary: 's' })).ok, false, 'a no needs a reason');
  assert.equal(readAnswer('qa', say({ passed: 'true', findings: [], summary: 's' })).ok, false);
});
test('the package passes only with parts 1 to 5 all there and all good', () => {
  const good = { ...exampleOf('package-check'), gate_text: 'words' };
  const read = (change) => readAnswer('package-check', say({ ...good, ...change }));
  assert.equal(read({}).value.passed, true);
  assert.equal(read({ parts: good.parts.slice(1) }).ok, false);
  assert.equal(read({ parts: good.parts.map((p) => ({ ...p, ok: p.n !== 4 })) }).value.passed, false);
  assert.equal(read({ parts: [...good.parts, { n: 6, ok: false, evidence: 'after the yes' }] }).value.passed, true);
});
test('a gate text over 150 words is refused', () => {
  const estimate = exampleOf('estimate');
  assert.equal(readAnswer('estimate', say({ ...estimate, gate_text: 'word '.repeat(150) })).ok, true);
  assert.equal(readAnswer('estimate', say({ ...estimate, gate_text: 'word '.repeat(151) })).ok, false);
  assert.equal(readAnswer('estimate', say(without(estimate, 'gate_text'))).ok, false);
});
test('the interview gives questions or a playback, never both and never neither', () => {
  const ask = exampleOf('interview');
  const playback = { sections: [{ id: 'purpose', title: 't', text: 'x' }] };
  const ok = (change) => readAnswer('interview', say({ ...ask, ...change })).ok;
  assert.equal(ok({ playback }), false);
  assert.equal(ok({ questions: [] }), false);
  assert.equal(ok({ questions: [], playback }), true);
  assert.equal(ok({ questions: Array.from({ length: 6 }, (_, i) => ({ ...ask.questions[0], id: `q${i}` })) }), false, 'at most five');
  assert.equal(ok({ questions: [{ ...ask.questions[0], recommended: 2 }] }), false);
  assert.equal(ok({ fields: { purpose: { text: 'x', status: 'empty' } } }), false);
});
test('a requirement needs a priority and a way to check it, and one must be a must', () => {
  const prd = exampleOf('prd');
  const change = (r) => readAnswer('prd', say({ ...prd, requirements: [{ ...prd.requirements[0], ...r }] })).ok;
  assert.equal(change({ accept: [] }), false);
  assert.equal(change({ priority: 'high' }), false);
  assert.equal(change({ priority: 'should' }), false);
  assert.equal(readAnswer('prd', say({ ...prd, requirements: [prd.requirements[0], prd.requirements[0]] })).ok, false, 'two with one id');
});
test('paths stay plain names inside the project', () => {
  for (const p of ['a.md', 'src/tip.mjs']) assert.equal(safePath(p), true, p);
  for (const p of ['../a.md', '/a.md', 'C:/a.md', 'a\\b.md', '.git/config', 'a//b.md', 'con.md', 'a./b.md', 'x:y.md', '', 5]) assert.equal(safePath(p), false, String(p));
  const manual = exampleOf('manual');
  assert.equal(readAnswer('manual', say({ ...manual, files: [...manual.files, { path: '../x.md', text: 'x' }] })).ok, false);
  assert.equal(readAnswer('manual', say({ ...manual, files: manual.files.slice(1) })).ok, false, 'a page of the package is missing');
});
test('a step added later has a shape: a review answers like a review, the rest a document', () => {
  assert.equal(readAnswer({ id: 'legal', mode: 'review' }, say({ passed: true, findings: [], summary: 's' })).ok, true);
  assert.equal(readAnswer({ id: 'legal', mode: 'write' }, say({ doc: 'x' })).ok, true);
  assert.equal(readAnswer('constructor', say({ doc: 'x' })).ok, true, 'a name of the language itself is not a shape');
  assert.equal(isReview('package-check'), true);
  assert.equal(isReview({ id: 'build', mode: 'build' }), false);
});
