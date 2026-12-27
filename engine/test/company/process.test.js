'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadCompany } = require('../../src/company/roles');
const { compileProcess, lockHash, verifyLock, floorFaults, CHECKS } = require('../../src/company/process');

const company = loadCompany();
const SIZES = ['XS', 'S', 'M', 'L'];
const PLAYBOOKS = ['websites', 'web-apps', 'mobile-apps', 'backend-apis', 'automations-integrations', 'data-and-ai'];
const compile = (size, more = {}) => compileProcess({ size, playbook: 'websites', company, language: 'he', ...more });
const steps = (lock) => lock.stages.flatMap((s) => s.steps);
const ids = (lock) => steps(lock).map((s) => s.id);
const gate = (lock, covers) => lock.gates.find((g) => g.covers.includes(covers));

test('the path of an XS project is the one in the plan', () => {
  const lock = compile('XS');
  assert.deepEqual(steps(lock).map((s) => (s.waits ? s.id : `${s.id} ${s.role} ${s.mode}`)), [
    'intake AM write', 'research UXR none', 'interview PM write', 'playback', 'prd PM write', 'prd-review QA review', 'estimate DM write', 'design UI write', 'architecture ARCH write',
    'tests QA plan', 'build FE build', 'code-review FE review', 'qa QA review', 'security SEC review', 'manual TW write', 'package-check QA review',
  ]);
  assert.deepEqual(steps(lock).filter((s) => s.per_unit).map((s) => s.id), ['tests', 'build', 'code-review', 'qa', 'security']);
  assert.deepEqual(lock.gates.map((g) => [g.id, g.covers, g.after_stage, g.seat]), [
    ['G0', ['G0'], 'S0', 'company'], ['G1+G2', ['G1', 'G2'], 'S3', 'client'], ['G4+G5', ['G3', 'G4', 'G5'], 'S10', 'client'],
  ]);
  assert.deepEqual(lock.stages.map((s) => s.id), ['S0', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S10', 'S11', 'S14']);
});

test('every size compiles for every playbook, and asks or merges every gate', () => {
  for (const size of SIZES) for (const playbook of PLAYBOOKS) {
    const lock = compile(size, { playbook });
    assert.deepEqual(floorFaults(lock), []);
    assert.deepEqual(lock.gates.flatMap((g) => g.covers).sort(), ['G0', 'G1', 'G2', 'G3', 'G4', 'G5', ...(size === 'XS' ? [] : ['R1'])]);
    // Every gate that is not asked alone has its merge written down, with a reason.
    for (const g of lock.gates) for (const covered of g.covers.slice(0, -1)) {
      const merge = lock.merges.find((m) => m.gate === covered && m.into === g.id);
      assert.ok(merge?.reason_he && merge.reason_en, `${size} ${covered}`);
    }
    assert.equal(gate(lock, 'G5').seat, 'client');
  }
  assert.deepEqual(compile('S').gates.map((g) => g.id), ['G0', 'G1+G2', 'R1', 'G4', 'G5']);
  assert.deepEqual(compile('S').gates.find((g) => g.id === 'G4').covers, ['G3', 'G4']);
  for (const size of ['M', 'L']) assert.deepEqual(compile(size).gates.map((g) => g.id), ['G0', 'G1', 'G2', 'G3', 'R1', 'G4', 'G5']);
});

test('sizes above XS add their steps, and discovery comes after the playback', () => {
  for (const size of ['S', 'M', 'L']) {
    const list = ids(compile(size));
    for (const id of ['discovery', 'qualification', 'finance', 'design-review', 'architecture-review', 'release', 'closing']) assert.ok(list.includes(id), `${size} ${id}`);
    assert.equal(list.indexOf('discovery'), list.indexOf('playback') + 1);
  }
});

test('the interview repeats, the playback waits, and the depth follows the size', () => {
  const rounds = { XS: 2, S: 2, M: 3, L: 4 };
  for (const size of SIZES) {
    const lock = compile(size);
    const s1 = lock.stages.find((s) => s.id === 'S1').steps;
    assert.equal(s1[0].id, 'research');
    assert.equal(s1[0].mode, 'none');
    assert.equal(s1[0].repeats, true);
    assert.equal(s1[0].optional_when, 'no-references');
    assert.equal(s1[1].id, 'interview');
    assert.equal(s1[1].repeats, true);
    assert.deepEqual(s1[2], { id: 'playback', waits: 'playback' });
    assert.deepEqual(lock.limits, { review_rounds: 2, attempts: 3, usage_warn: 80, usage_stop: 100, interview_max_rounds: 6, questions_per_round: 5, interview_min_rounds: rounds[size] });
    const g1 = gate(lock, 'G1').mandatory.map((m) => m.id);
    assert.ok(g1.includes('spec-complete') && g1.includes('playback-confirmed'));
  }
});

test('no step is checked by the one who made it', () => {
  for (const size of SIZES) for (const playbook of PLAYBOOKS) {
    const all = steps(compile(size, { playbook }));
    for (const s of all.filter((x) => x.reviews)) {
      const maker = all.find((x) => x.id === s.reviews);
      assert.equal(s.mode, 'review');
      assert.notEqual(`${s.role}:${s.mode}`, `${maker.role}:${maker.mode}`);
      assert.ok(!company.roles[s.role].modes.review.tools.some((t) => ['Edit', 'Write'].includes(t)));
    }
    for (const id of ['prd', 'build', 'manual']) assert.ok(all.some((s) => s.reviews === id), `${size}: nobody checks ${id}`);
  }
});

test('every mandatory check has words, is asked once, and can be met in its size', () => {
  const needs = { 'cost-reviewed-by-finance': 'finance', 'design-reviewed-by-other': 'design-review', 'architecture-reviewed-by-other': 'architecture-review', 'release-ready': 'release' };
  for (const size of SIZES) {
    const lock = compile(size);
    for (const g of lock.gates) {
      assert.equal(new Set(g.mandatory.map((m) => m.id)).size, g.mandatory.length);
      for (const m of g.mandatory) {
        assert.ok(CHECKS[m.id] && m.text_he && m.text_en, m.id);
        if (needs[m.id]) assert.ok(ids(lock).includes(needs[m.id]), `${size}: ${m.id} can never be true`);
        if (m.id === 'acceptance-recorded') assert.ok(!g.covers.includes('G4'), 'a gate cannot wait for itself');
      }
    }
    assert.ok(gate(lock, 'G5').mandatory.some((m) => m.id === 'package-complete'));
  }
});

test('the floor cannot be broken in the lock', () => {
  const broken = (size, change) => { const lock = structuredClone(compile(size)); change(lock); return floorFaults(lock).join('; '); };
  const drop = (id) => (lock) => { for (const s of lock.stages) s.steps = s.steps.filter((x) => x.id !== id); };
  const find = (lock, id) => steps(lock).find((s) => s.id === id);
  for (const size of SIZES) {
    assert.match(broken(size, (l) => { find(l, 'research').mode = 'write'; }), /research has tools/);
    for (const id of ['research', 'interview', 'playback', 'prd-review', 'code-review', 'qa', 'security', 'package-check']) assert.match(broken(size, drop(id)), new RegExp(`the step ${id} is missing`));
    assert.match(broken(size, (l) => { find(l, 'playback').waits = null; }), /does not wait/);
    assert.match(broken(size, (l) => { find(l, 'code-review').mode = 'build'; }), /done by the maker/);
    assert.match(broken(size, (l) => { find(l, 'prd-review').reviews = null; }), /does not check prd/);
    for (const id of ['G1', 'G2', 'G3', 'G4', 'G5']) assert.match(broken(size, (l) => { for (const g of l.gates) g.covers = g.covers.filter((c) => c !== id); }), new RegExp(`the gate ${id} is not asked`));
    for (const id of ['spec-complete', 'playback-confirmed', 'package-complete', 'tests-green']) assert.match(broken(size, (l) => { for (const g of l.gates) g.mandatory = g.mandatory.filter((m) => m.id !== id); }), new RegExp(`lost the check ${id}`));
    assert.match(broken(size, (l) => { gate(l, 'G5').seat = 'company'; }), /not asked of the client/);
    assert.match(broken(size, (l) => { gate(l, 'G5').after_stage = 'S5'; }), /too early/);
    assert.match(broken(size, (l) => { l.limits.usage_stop = 200; }), /looser/);
    assert.match(broken(size, (l) => { l.limits.interview_min_rounds = 1; }), /end too early/);
    assert.match(broken(size, (l) => { l.floor.at(-1).parts.pop(); }), /six parts/);
    assert.match(broken(size, (l) => { find(l, 'manual').makes.pop(); }), size === 'XS' ? /nobody makes package\/handover/ : /^$/);
  }
});

test('a change of the process is taken only inside what the handbook allows', () => {
  const reason = 'סיבה';
  const refused = (size, tailoring) => assert.throws(() => compile(size, { tailoring }), /refused/);
  for (const size of SIZES) {
    for (const step of ['interview', 'playback', 'prd-review', 'code-review', 'security', 'manual']) refused(size, { skip: [{ step, reason }] });
    refused(size, { merge: [{ gates: ['G2', 'G5'], reason }] });
    refused(size, { limits: { usage_stop: 101 } });
    refused(size, { limits: { interview_min_rounds: 1 } });
    refused(size, { limits: { review_rounds: 3 } });
    refused(size, { limits: { questions_per_round: 6 } });
  }
  refused('M', { skip: [{ step: 'discovery', reason }] });
  refused('S', { skip: [{ step: 'discovery' }] });
  refused('S', { limits: { usage_stop: 70 } });
  assert.ok(!ids(compile('S', { tailoring: { skip: [{ step: 'discovery', reason }] } })).includes('discovery'));
  const apart = compile('XS', { tailoring: { separate: [{ gate: 'G3', reason }], limits: { usage_warn: 60 } } });
  assert.deepEqual(apart.gates.map((g) => g.id), ['G0', 'G1+G2', 'G3', 'G4+G5']);
  assert.equal(apart.limits.usage_warn, 60);
  assert.throws(() => compile('XL'), /no size/);
  assert.throws(() => compile('XS', { playbook: 'games' }), /no playbook/);
});

test('the package has a page for every written part, and the floor of the handbook is carried whole', () => {
  const lock = compile('XS');
  const made = steps(lock).flatMap((s) => s.makes || []);
  const parts = lock.floor.find((f) => f.id === 'floor.delivery.complete-package').parts;
  assert.equal(parts[0].path, null, 'part 1 is the product itself');
  for (const p of parts.slice(1)) assert.ok(made.includes(p.path), p.path);
  for (const item of company.process.floor) assert.ok(lock.floor.some((f) => f.id === item.id), item.id);
});

test('the lock has one hash, whatever the order of its keys, and any change is seen', () => {
  const lock = compile('S');
  const hash = lockHash(lock);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(lockHash(compile('S')), hash);
  const turned = (v) => (Array.isArray(v) ? v.map(turned) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, turned(x)])) : v);
  assert.ok(verifyLock(turned(lock), hash));
  assert.ok(verifyLock(JSON.parse(JSON.stringify(lock)), hash), 'the same after it was stored');
  const changed = structuredClone(lock);
  changed.limits.attempts = 4;
  assert.ok(!verifyLock(changed, hash));
  assert.ok(!verifyLock(null, hash));
  assert.throws(() => { lock.limits.attempts = 9; }, TypeError);
  for (const size of ['XS', 'M', 'L']) assert.notEqual(lockHash(compile(size)), hash);
});
