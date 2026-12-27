'use strict';
// The rules of the machine, one by one, on records written by hand. The real process gives the lock.
const test = require('node:test');
const assert = require('node:assert/strict');
const { next, gateChecks, interviewVerdict, basisOf, CHECKS } = require('../../src/company/machine');
const processes = require('../../src/company/process');
const { loadCompany } = require('../../src/company/roles');
const { mandatoryFields } = require('../../src/company/completeness');

const company = loadCompany();
const compile = (size) => processes.compileProcess({ size, playbook: 'websites', company, language: 'he' });
const LOCKS = Object.fromEntries(['XS', 'S', 'M', 'L'].map((s) => [s, compile(s)]));
const stepIn = (lock, id) => lock.stages.flatMap((s) => s.steps.map((x) => ({ ...x, stage: s.id }))).find((s) => s.id === id);

const OK = { passed: true, findings: [] };
const NO = { passed: false, findings: [{ severity: 1, text: 'broken' }], summary: 'no' };
const RESULTS = {
  intake: { qualified: true }, qualification: { qualified: true }, interview: { verdict: { is: 'playback', n: 1 } }, prd: { open_questions: [] },
  architecture: { units: [{ id: 'u1', covers: ['R1'] }] }, build: { tests: { ok: true, passed: 1 } }, 'package-check': { ...OK, tests: { ok: true, passed: 1 }, parts: [1, 2, 3, 4, 5].map((n) => ({ n, ok: true })) },
};
const PAPERS = ['prd', 'estimate', 'plan', 'design', 'architecture', 'package/install', 'package/controls', 'package/manual', 'package/support', 'package/handover'];

// Records in the store's shape, built up by a small script.
function records(size = 'XS', more = {}) {
  const lock = LOCKS[size];
  const hash = processes.lockHash(lock);
  const f = {
    project: { id: 'p-1', client_id: 'c-1', title: 't', state: 'active', stage: 'S0', step: null, size, playbook: 'websites', language: 'he', lock_hash: hash, result: null, budget_share_pct: 40, ...more },
    lock, lockHash: hash, docLockHash: hash, product: true, stages: [], units: [], runs: [], gates: [], questions: [], changes: [], opening: { need: 'x' },
    interview: { rounds: [{ n: 1, status: 'answered', items: [] }, { n: 2, status: 'answered', items: [] }] }, playback: { n: 1, status: 'confirmed', correction: null },
    spec: { fields: mandatoryFields({ size, playbook: 'websites' }).map((id) => ({ id, title: id, mandatory: true, status: 'confirmed', text: 'x' })), assumptions: [], open_questions: [], requirements: [{ id: 'R1', text: 'r', priority: 'must', accept: ['a'] }] },
    docs: Object.fromEntries([...PAPERS.map((p) => [`${p}.md`, 'x']), ['units.json', '[]']]),
  };
  const api = {
    f,
    ran(id, result = {}, { unit = null, status = 'done', error = null, role } = {}) {
      const step = stepIn(lock, id);
      const n = f.runs.length + 1;
      f.runs.push({ id: `r-${n}`, step: id, unit, role: role ?? step.role, mode: step.mode, stage: step.stage, status, error, session: `s-${n}`, usage: {}, result: status === 'done' ? { ...(step.mode === 'review' ? OK : {}), ...RESULTS[id], ...result } : null });
      return api;
    },
    gate(gate, decision = 'go', conditions = null, basis = f.runs.at(-1).id) {
      const covers = lock.gates.find((g) => g.id === gate).covers;
      f.gates.push({ id: f.gates.length + 1, gate: covers.join('+'), covers, status: decision ? 'decided' : 'open', decision, conditions, evidence: [{ label: 'x', basis }] });
      return api;
    },
    asked(id, text) { f.questions.push({ id: f.questions.length + 1, status: text === undefined ? 'open' : 'answered', items: [{ id }], answers: text === undefined ? null : [{ id, text }] }); return api; },
    unit(id = 'p-1-u-1', status = 'todo') { f.units.push({ id, title: id, status, rounds: 0, commit: status === 'passed' ? 'abc' : null, spec: { from: f.runs.findLast((r) => r.step === 'architecture').id } }); return api; },
    next: (o) => next(f, o),
  };
  return api;
}
const scoped = () => records().ran('intake').gate('G0').ran('interview').ran('prd').ran('prd-review').ran('estimate');
const planned = () => scoped().gate('G1+G2').ran('design').ran('architecture');
const LOOP = ['tests', 'build', 'code-review', 'qa', 'security'];
const built = () => { const r = planned().unit(); for (const id of LOOP) r.ran(id, {}, { unit: 'p-1-u-1' }); return r; };
const finished = () => { const r = built(); r.f.units[0].status = 'passed'; r.f.units[0].commit = 'abc'; return r.ran('manual').ran('package-check'); };
const does = (action, wanted) => assert.deepEqual(Object.fromEntries(Object.keys(wanted).map((k) => [k, action[k]])), wanted, JSON.stringify(action));

test('before there is a process: intake, then the lock', () => {
  const r = records('XS', { lock_hash: null });
  Object.assign(r.f, { lock: null, lockHash: null });
  does(r.next(), { do: 'run', step: 'intake', role: 'AM', stage: 'S0' });
  r.ran('intake');
  does(r.next(), { do: 'engine', act: 'lock' });
  r.f.runs[0].result.qualified = false;
  does(r.next(), { do: 'engine', act: 'reject' });
});

test('the order of the smallest project', () => {
  const r = records();
  const order = [];
  for (let i = 0; i < 40; i += 1) {
    const a = r.next();
    order.push(a.step ?? a.act);
    if (a.do === 'run') r.ran(a.step, {}, { unit: a.unit });
    else if (a.act === 'open-gate') r.gate(a.gate.id);
    else if (a.act === 'save-units') r.unit();
    else if (a.act === 'merge') Object.assign(r.f.units[0], { status: 'passed', commit: 'abc' });
    else if (a.act === 'release') r.f.project.result = {};
    else { assert.equal(a.act, 'live'); break; }
  }
  assert.deepEqual(order, ['intake', 'open-gate', 'interview', 'prd', 'prd-review', 'estimate', 'open-gate', 'design', 'architecture', 'save-units', ...LOOP, 'merge', 'manual', 'package-check', 'open-gate', 'release', 'live']);
});

test('a project that is over, held or at work is left alone', () => {
  for (const state of ['live', 'closed', 'rejected']) assert.deepEqual(records('XS', { state }).next(), { do: 'done' });
  does(records('XS', { state: 'held' }).next(), { do: 'wait', why: 'held' });
  does(records().ran('intake', {}, { status: 'running' }).next(), { do: 'wait', why: 'running' });
});

test('a lock that does not match, or is gone, stops everything', () => {
  for (const change of [{ lockHash: 'b' }, { lock: null }, { lockHash: null }]) {
    const r = scoped();
    Object.assign(r.f, change);
    does(r.next(), { do: 'wait', why: 'lock' });
  }
});

test('an open gate, question, round or playback waits for the person', () => {
  does(scoped().gate('G1+G2', null).next(), { do: 'wait', why: 'gate' });
  const r = records().ran('intake').gate('G0');
  r.f.interview.rounds.push({ n: 3, status: 'open', items: [] });
  does(r.next(), { do: 'wait', why: 'interview' });
  r.f.interview.rounds.pop();
  r.f.playback.status = 'open';
  does(r.next(), { do: 'wait', why: 'playback' });
});

test('a verdict of the interview is carried out once', () => {
  const r = records().ran('intake').gate('G0').ran('interview', { verdict: { is: 'ask', n: 3 } });
  does(r.next(), { do: 'engine', act: 'ask-round', run: 'r-2' });
  r.f.interview.rounds.push({ n: 3, status: 'answered', items: [] });
  r.f.playback = { n: 1, status: 'corrected', correction: 'more' };
  const again = r.next();
  does(again, { do: 'run', step: 'interview' });
  assert.deepEqual(again.feedback, [{ from: 'person', text: 'more' }]);
  r.ran('interview', { verdict: { is: 'playback', n: 2 } });
  does(r.next(), { do: 'engine', act: 'offer-playback' });
});

test('a mandatory field emptied after the playback sends the project back to the interview', () => {
  const r = scoped();
  r.f.spec.fields[0].text = '';
  does(r.next(), { do: 'run', step: 'interview' });
});

test('G1 neither opens nor passes while the specification is not whole', () => {
  const holes = {
    acceptance: (s) => { s.requirements[0].accept = []; },
    requirements: (s) => { s.requirements = []; },
  };
  for (const [name, hole] of Object.entries(holes)) {
    const r = scoped();
    hole(r.f.spec);
    does(r.next(), { do: 'run', step: 'prd' });
    r.gate('G1+G2');
    does(r.next(), { do: 'run', step: 'prd' }, `${name}: a yes on record does not help`);
  }
  const r = scoped();
  r.f.spec.assumptions = [{ id: 'a', text: 'a', scope_changing: true, confirmed: false }];
  does(r.next(), { do: 'engine', act: 'offer-playback' });
});

test('nothing is built before the go of G2, even when the lock was compiled to allow it', () => {
  const r = planned();
  r.f.gates.pop();
  r.f.lock = { ...r.f.lock, gates: r.f.lock.gates.filter((g) => g.id !== 'G1+G2') };
  does(r.next(), { do: 'wait', why: 'order' });
  for (const decision of ['hold', 'recycle']) {
    r.f.gates = r.f.gates.filter((g) => g.gate === 'G0');
    r.f.gates.push({ id: 9, gate: 'G1+G2', covers: ['G1', 'G2'], status: 'decided', decision, evidence: [{ basis: 'r-5' }] });
    does(r.next(), { do: 'wait', why: 'order' });
  }
});

test('nobody reviews their own work', () => {
  const r = records().ran('intake').gate('G0').ran('interview').ran('prd', {}, { role: 'QA' });
  r.f.lock = JSON.parse(JSON.stringify(r.f.lock));
  Object.assign(r.f.lock.stages.flatMap((s) => s.steps).find((s) => s.id === 'prd-review'), { role: 'PM', mode: 'write' });
  does(r.next(), { do: 'wait', why: 'order' });
});

test('a failed review goes back with its findings, twice; then one question', () => {
  const r = records().ran('intake').gate('G0').ran('interview').ran('prd');
  for (let i = 1; i <= 2; i += 1) {
    r.ran('prd-review', NO);
    const a = r.next();
    does(a, { do: 'run', step: 'prd', rounds: i });
    assert.equal(a.feedback[0].findings[0].text, 'broken');
    r.ran('prd');
    does(r.next(), { do: 'run', step: 'prd-review' });
  }
  r.ran('prd-review', NO);
  const last = r.f.runs.at(-1).id;
  does(r.next(), { do: 'engine', act: 'ask', id: `retry-${last}` });
  r.asked(`retry-${last}`);
  does(r.next(), { do: 'wait', why: 'questions' });
  r.f.questions.pop();
  r.asked(`retry-${last}`, 'cut it shorter');
  const a = r.next();
  does(a, { do: 'run', step: 'prd' });
  assert.ok(a.feedback.some((x) => x.from === 'person' && x.text === 'cut it shorter'));
  r.ran('prd').ran('prd-review', NO);
  does(r.next(), { do: 'run', step: 'prd', rounds: 1 });
});

test('a pass closes the count of rounds', () => {
  const r = records().ran('intake').gate('G0').ran('interview').ran('prd').ran('prd-review', NO).ran('prd').ran('prd-review', NO).ran('prd').ran('prd-review').ran('estimate').gate('G1+G2', 'recycle', 'smaller').ran('prd').ran('prd-review', NO);
  does(r.next(), { do: 'run', step: 'prd', rounds: 1 });
});

test('hold chosen in a question holds once; after resuming the work goes on', () => {
  const r = records().ran('intake').gate('G0').ran('interview');
  for (let i = 0; i < 3; i += 1) r.ran('prd', {}, { status: 'failed', error: 'cut' });
  const id = `retry-${r.f.runs.at(-1).id}`;
  does(r.next(), { do: 'engine', act: 'ask', id });
  r.asked(id, 'להשהות את הפרויקט');
  does(r.next(), { do: 'engine', act: 'hold', mark: `held:${id}` });
  r.f.project.step = `held:${id}`;
  does(r.next(), { do: 'run', step: 'prd', attempt: 1 });
});

test('an interrupted run is run again; three in a row become a question; ours and the plan\'s do not count', () => {
  const r = records().ran('intake').gate('G0').ran('interview');
  r.ran('prd', {}, { status: 'interrupted' });
  does(r.next(), { do: 'run', step: 'prd', attempt: 2 });
  r.ran('prd', {}, { status: 'interrupted', error: 'usage-limit' }).ran('prd', {}, { status: 'interrupted', error: 'stopped' });
  does(r.next(), { do: 'run', step: 'prd', attempt: 2 });
  r.ran('prd', {}, { status: 'failed', error: 'x' });
  does(r.next(), { do: 'run', attempt: 3 });
  r.ran('prd', {}, { status: 'failed', error: 'x' });
  does(r.next(), { do: 'engine', act: 'ask' });
});

test('at the usage line no run starts, and what is not a run still happens', () => {
  const usage = { paused: true, until: 5 };
  does(records().ran('intake').gate('G0').next({ usage }), { do: 'wait', why: 'usage', until: 5 });
  does(scoped().next({ usage }), { do: 'engine', act: 'open-gate' });
});

test('at the project\'s budget the person is asked, and a yes opens one more budget', () => {
  const r = scoped().gate('G1+G2');
  r.f.runs[0].usage = { session_share_pct: 40 };
  const last = r.f.runs.at(-1).id;
  does(r.next(), { do: 'engine', act: 'ask', id: `budget-${last}` });
  r.asked(`budget-${last}`, 'לנסות שוב');
  does(r.next(), { do: 'run', step: 'design' });
  r.ran('design').f.runs.at(-1).usage = { session_share_pct: 39 };
  does(r.next(), { do: 'run', step: 'architecture' });
  r.f.runs.at(-1).usage = { session_share_pct: 41 };
  does(r.next(), { do: 'engine', act: 'ask' });
});

test('the decisions of a gate', () => {
  for (const decision of ['recycle', 'go_with_change']) {
    const a = scoped().gate('G1+G2', decision, 'smaller').next();
    does(a, { do: 'run', step: 'prd' });
    assert.deepEqual(a.feedback, [{ from: 'person', text: 'smaller' }]);
    const r = scoped().gate('G1+G2', decision, 'smaller').ran('prd').ran('prd-review').ran('estimate');
    does(r.next(), { do: 'engine', act: 'open-gate' });
  }
  does(scoped().gate('G1+G2', 'hold').next(), { do: 'engine', act: 'open-gate' });
  does(scoped().gate('G1+G2', 'kill').next(), { do: 'engine', act: 'close' });
  does(scoped().gate('G1+G2', 'go').next(), { do: 'run', step: 'design' });
});

test('a yes about older work is not a yes about newer work', () => {
  const r = scoped().gate('G1+G2').ran('prd').ran('prd-review').ran('estimate');
  does(r.next(), { do: 'engine', act: 'open-gate' });
  assert.equal(basisOf(r.f.gates.at(-1)), 'r-5');
});

test('with the lock\'s leave a yes with a change is carried out and not asked again', () => {
  const r = scoped().gate('G1+G2', 'go_with_change', 'smaller');
  r.f.lock = JSON.parse(JSON.stringify(r.f.lock));
  r.f.lock.gates.find((g) => g.id === 'G1+G2').change_reopens = false;
  does(r.next(), { do: 'run', step: 'prd' });
  r.ran('prd').ran('prd-review').ran('estimate');
  does(r.next(), { do: 'run', step: 'design' });
});

test('red tests and failed reviews of a unit go to its builder', () => {
  const unit = 'p-1-u-1';
  const r = planned().unit().ran('tests', {}, { unit }).ran('build', { tests: { ok: false, output: 'not ok' } }, { unit });
  const a = r.next();
  does(a, { do: 'run', step: 'build', unit });
  assert.match(a.feedback[0].text, /not ok/);
  r.ran('build', {}, { unit }).ran('code-review', NO, { unit });
  does(r.next(), { do: 'run', step: 'build', rounds: 2 });
  r.ran('build', {}, { unit }).ran('code-review', {}, { unit }).ran('qa', NO, { unit });
  does(r.next(), { do: 'engine', act: 'ask' });
});

test('units are built one after the other, and an old plan\'s units are not', () => {
  const r = built().unit('p-1-u-2');
  does(r.next(), { do: 'engine', act: 'merge', unit: 'p-1-u-1' });
  r.f.units[0].status = 'passed';
  does(r.next(), { do: 'run', step: 'tests', unit: 'p-1-u-2' });
  r.ran('architecture');
  does(r.next(), { do: 'engine', act: 'save-units' });
});

test('sent back at the end: a new unit, once', () => {
  const r = finished().gate('G4+G5', 'recycle', 'bigger button');
  does(r.next(), { do: 'engine', act: 'add-unit', cause: 'gate-3', words: 'bigger button' });
  r.unit('p-1-u-2');
  does(r.next(), { do: 'run', step: 'tests', unit: 'p-1-u-2' });
});

test('the package check sends the product to a builder and the pages to their writer', () => {
  const parts = (bad) => [1, 2, 3, 4, 5].map((n) => ({ n, ok: n !== bad, evidence: `part ${n}` }));
  const r = finished();
  r.f.runs.pop();
  r.ran('package-check', { passed: false, parts: parts(4) });
  does(r.next(), { do: 'run', step: 'manual' });
  r.f.runs.at(-1).result.parts = parts(1);
  does(r.next(), { do: 'engine', act: 'add-unit' });
  r.f.runs.at(-1).result = { ...r.f.runs.at(-1).result, parts: parts(0), tests: { ok: false, output: 'not ok' } };
  does(r.next(), { do: 'engine', act: 'add-unit' });
});

test('a change that waits is settled before the version is shown', () => {
  const r = finished();
  r.f.changes = [{ id: 4, text: 'dark', status: 'new' }];
  does(r.next(), { do: 'engine', act: 'ask', id: 'change-4' });
  r.asked('change-4', 'להשאיר לפעם אחרת');
  does(r.next(), { do: 'engine', act: 'settle-change', change: 4, now: false });
  r.f.questions[0].answers[0].text = 'כן, ובכחול';
  does(r.next(), { do: 'engine', act: 'settle-change', now: true, words: 'dark\nכן, ובכחול' });
});

test('a mandatory check that is not met becomes a question, never an open gate', () => {
  const r = scoped();
  r.f.docs['plan.md'] = '';
  const last = r.f.runs.at(-1).id;
  does(r.next(), { do: 'engine', act: 'ask', id: `checks-${last}` });
  r.asked(`checks-${last}`, 'לנסות שוב');
  does(r.next(), { do: 'run' });
});

test('every check of every size is known, and an unknown one is a no', () => {
  for (const [size, lock] of Object.entries(LOCKS)) {
    for (const gate of lock.gates) for (const m of gate.mandatory) assert.ok(Object.hasOwn(CHECKS, m.id), `${size} ${gate.id} ${m.id}`);
  }
  const [check] = gateChecks(records().f, { mandatory: [{ id: 'never-heard-of', text_he: 'x' }] });
  assert.deepEqual([check.ok, check.mandatory], [false, true]);
  assert.equal(gateChecks(records().f, { mandatory: [{ id: 'constructor', text_he: 'x' }] })[0].ok, false);
});

test('each check says no when the thing it is about is not so', () => {
  const at = (r, id) => gateChecks(r.f, { mandatory: [{ id, text_he: id }] })[0].ok;
  const spoil = {
    'request-recorded': (f) => { f.opening.need = ' '; }, 'size-set': (f) => { f.project.size = 'M'; }, 'request-allowed': (f) => { f.runs[0].result.qualified = false; },
    'spec-complete': (f) => { f.spec.requirements = []; }, 'playback-confirmed': (f) => { f.playback.status = 'corrected'; }, 'prd-present': (f) => { delete f.docs['prd.md']; },
    'prd-reviewed-by-other': (f) => { f.runs.find((r) => r.step === 'prd-review').session = f.runs.find((r) => r.step === 'prd').session; },
    'open-questions-answered': (f) => { f.spec.open_questions = ['?']; }, 'estimate-present': (f) => { f.docs['estimate.md'] = ' '; }, 'plan-present': (f) => { delete f.docs['plan.md']; },
    'process-locked': (f) => { f.docLockHash = 'x'; }, 'design-present': (f) => { delete f.docs['design.md']; }, 'architecture-present': (f) => { delete f.docs['architecture.md']; },
    'units-planned': (f) => { f.spec.requirements.push({ id: 'R2', priority: 'must' }); }, 'within-budget': (f) => { f.runs[0].usage = { session_share_pct: 99 }; },
    'units-all-passed': (f) => { f.units[0].status = 'review'; }, 'tests-green': (f) => { f.runs.at(-1).result.tests = { ok: true, passed: 0 }; },
    'code-reviewed-by-other': (f) => { f.runs.find((r) => r.step === 'code-review').result.passed = false; }, 'qa-passed': (f) => { f.runs.find((r) => r.step === 'qa').result.passed = false; },
    'security-passed': (f) => { f.runs.find((r) => r.step === 'security').session = null; }, 'manual-present': (f) => { delete f.docs['package/support.md']; },
    'package-checked-by-other': (f) => { f.runs.at(-1).result.passed = false; }, 'changes-decided': (f) => { f.changes = [{ id: 1, status: 'new' }]; }, 'package-complete': (f) => { f.product = false; },
  };
  for (const [id, change] of Object.entries(spoil)) {
    const r = finished();
    assert.equal(at(r, id), true, `${id} should hold on a whole project`);
    change(r.f);
    assert.equal(at(r, id), false, `${id} should not hold`);
  }
  for (const id of ['acceptance-recorded', 'release-ready', 'cost-reviewed-by-finance', 'design-reviewed-by-other', 'architecture-reviewed-by-other']) assert.equal(at(finished(), id), false, id);
  assert.equal(at(finished().gate('G4+G5'), 'acceptance-recorded'), true);
});

test('the interview: rounds, gaps and repeats are the engine\'s to judge', () => {
  const ask = (id, text) => ({ intro: 'i', questions: [{ id, text, topic: 'users', options: [] }], playback: null });
  const offer = { questions: [], playback: { sections: [] } };
  const r = records();
  const whole = r.f.spec;
  const holed = { ...whole, fields: whole.fields.map((x) => (x.id === 'budget' ? { ...x, text: '', status: 'empty' } : x)) };
  const rounds = (n) => { r.f.interview.rounds = Array.from({ length: n }, (_, i) => ({ n: i + 1, status: 'answered', items: [{ id: `q${i}`, text: `Question ${i}?`, answer: { choice: 0 } }] })); };
  rounds(1);
  does(interviewVerdict(r.f, offer, whole), { is: 'again' });
  rounds(2);
  does(interviewVerdict(r.f, offer, whole), { is: 'playback', n: 2 });
  does(interviewVerdict(r.f, offer, holed), { is: 'again' });
  does(interviewVerdict(r.f, ask('new', 'question  1'), whole), { is: 'again' });
  does(interviewVerdict(r.f, ask('new', 'Another?'), whole), { is: 'ask', n: 3 });
  rounds(5);
  assert.deepEqual(interviewVerdict(r.f, ask('new', 'Another?'), holed).items.map((i) => i.id), ['gap-budget']);
  rounds(6);
  assert.deepEqual(interviewVerdict(r.f, ask('new', 'Another?'), holed).assume.map((m) => m.id), ['budget']);
  for (const [size, least] of [['M', 3], ['L', 4]]) {
    const big = records(size);
    big.f.interview.rounds = Array.from({ length: least - 1 }, (_, i) => ({ n: i + 1, status: 'answered', items: [] }));
    does(interviewVerdict(big.f, offer, big.f.spec), { is: 'again' });
  }
});
