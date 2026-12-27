'use strict';
// The company's projects: every view has exactly the frozen shape, and every rule that holds a
// project back is tried from the side it should stop.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { openCompany } = require('../../src/company/projects');

const fixture = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', `${name}.json`), 'utf8'));
const FIXTURES = ['interview', 'playback', 'questions', 'gate', 'building', 'done'].map((n) => fixture(`project-${n}`));
const ROLES = { version: '1.0', roles: Object.fromEntries(['AM', 'FE'].map((code) => [code, { code, title_he: 'תפקיד', title_en: 'Role', purpose: 'למה', page: 'x', instructions: 'secret', modes: {} }])) };

function open(t, extra = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'hw-company-'));
  let clock = Date.UTC(2026, 11, 27, 8);
  const c = openCompany({ base, now: () => { clock += 1000; return clock; }, company: ROLES, ...extra });
  t.after(() => { try { c.close(); } catch { /* closed by the test */ } fs.rmSync(base, { recursive: true, force: true }); });
  return Object.assign(c, { base });
}
let press = 0;
const opening = (more = {}) => { press += 1; return { ...fixture('requests').open, key: `press-${press}`, ...more }; };
const begin = (c, more) => {
  const made = c.openProject(opening(more));
  assert.equal(made.ok, true, JSON.stringify(made));
  return made.project;
};
const ok = (value) => { assert.equal(value.ok, true, JSON.stringify(value)); return value; };
const refused = (value, rule) => {
  assert.equal(value.ok, false, `expected ${rule}, got ${JSON.stringify(value)}`);
  assert.equal(value.refused[0].rule, rule, value.refused[0].message);
  assert.ok(value.refused[0].message);
};

const ITEMS = [
  { id: 'q1', topic: 'users', text: 'מי ישתמש?', why: 'קובע את המסך', options: ['מלצרים', 'סועדים'], recommended: 0, free_text: true },
  { id: 'q2', topic: 'look', text: 'איך זה ייראה?', why: 'קובע עיצוב', options: ['בהיר', 'כהה'], recommended: 1, free_text: true },
];
const ANSWERS = fixture('requests').round.answers;
const FIELD_IDS = fixture('project-interview').spec.fields.map((f) => f.id);
const ASSUMPTION = { id: 'a1', text: 'בעברית בלבד', scope_changing: true };
const SECTIONS = [{ id: 'purpose', title: 'המטרה', text: 'עמוד אחד' }];

function interview(c, id) {
  for (const n of [1, 2]) {
    ok(c.askRound(id, { intro: 'נתחיל', items: ITEMS }));
    ok(c.answerRound({ project: id, round: n, answers: ANSWERS }));
  }
  ok(c.updateSpec(id, {
    fields: FIELD_IDS.map((f) => ({ id: f, status: f === 'look' ? 'assumed' : 'confirmed', text: 'מה שהובן', from: { round: 1, item: f === 'look' ? 'q2' : 'q1' } })),
    in_scope: ['חישוב'], out_of_scope: ['תשלום'], assumptions: [ASSUMPTION],
  }));
}
function understood(c, id) {
  interview(c, id);
  ok(c.offerPlayback(id, { sections: SECTIONS, assumptions: [ASSUMPTION] }));
  ok(c.answerPlayback({ project: id, n: 1, decision: 'confirm' }));
  ok(c.updateSpec(id, { requirements: [{ id: 'R1', text: 'מחשב', priority: 'must', accept: ['100 נותן 110'] }] }));
}
const GATE = { gate: 'G1+G2', covers: ['G1', 'G2'], title: 'מה נבנה', text: 'אנחנו ממליצים לאשר.', recommendation: 'go', evidence: [{ label: 'דרישות', kind: 'document', path: 'docs/hallward/prd.md' }], checks: [{ id: 'prd', text: 'נבדק', mandatory: true, ok: true, evidence: 'docs/hallward/x.md' }], seat: 'client' };
function gateOpen(c, id, more = {}) { return ok(c.openGate(id, { ...GATE, ...more })).id; }
const go = (c, gate, more = {}) => c.decideGate({ gate, decision: 'go', text: '', seat: 'client', seat_kind: 'person', ...more });
function approved(c, id) { understood(c, id); ok(go(c, gateOpen(c, id))); }

// ---- The frozen shapes. One schema is read out of all the fixtures of a kind: a key that is in
// some examples and not in others is allowed to be missing, a value that is null in some may be null.
function schemaOf(samples) {
  const types = new Set(samples.map((v) => (v === null ? 'null' : Array.isArray(v) ? 'list' : typeof v)));
  const objects = samples.filter((v) => v !== null && typeof v === 'object' && !Array.isArray(v));
  const lists = samples.filter(Array.isArray).flat();
  const keys = {};
  for (const key of new Set(objects.flatMap(Object.keys))) {
    const having = objects.filter((o) => key in o);
    keys[key] = { must: having.length === objects.length, schema: schemaOf(having.map((o) => o[key])) };
  }
  return { types, keys, item: lists.length ? schemaOf(lists) : null };
}
const ISO = new Set(['read_at', 'created', 'updated', 'started', 'ended', 'since', 'asked', 'answered', 'opened', 'decided', 'resets_at']);
function fits(value, schema, at) {
  const type = value === null ? 'null' : Array.isArray(value) ? 'list' : typeof value;
  assert.ok(schema.types.has(type), `${at} is ${type}, the fixtures have ${[...schema.types].join(' or ')}`);
  if (type === 'list') { if (value.length && schema.item) value.forEach((v, i) => fits(v, schema.item, `${at}[${i}]`)); return; }
  if (type !== 'object') return;
  for (const key of Object.keys(value)) {
    assert.ok(schema.keys[key], `${at}.${key} is not in the fixtures`);
    fits(value[key], schema.keys[key].schema, `${at}.${key}`);
    if (ISO.has(key) && value[key] !== null) assert.equal(new Date(value[key]).toISOString(), value[key], `${at}.${key}`);
  }
  for (const [key, k] of Object.entries(schema.keys)) if (k.must) assert.ok(key in value, `${at}.${key} is missing`);
}
// What no example shows and yet is so, each named here: at the opening nothing is known yet, an
// answer given in words has no choice (the window sends it so), most runs belong to no unit, and a
// unit at work has no test result yet.
const mayBeNull = (schema, ...paths) => {
  for (const p of paths) p.split('.').reduce((s, key) => (key === '[]' ? s.item : s.keys[key].schema), schema).types.add('null');
  return schema;
};
const PROJECT = mayBeNull(schemaOf(FIXTURES), 'size', 'playbook', 'lock_hash', 'journey', 'now.unit', 'units.[].tests', 'interview.rounds.[].items.[].answer.choice');

test('a project has the frozen shape in every state it passes through', (t) => {
  const c = open(t);
  const id = begin(c);
  const seen = {};
  const look = (name, waits) => {
    const view = JSON.parse(JSON.stringify(c.project(id)));
    fits(view, PROJECT, name);
    assert.equal(view.waits_for, waits, name);
    seen[name] = view;
    return view;
  };
  const fresh = look('new', null);
  assert.equal(fresh.request, fixture('requests').open.need, 'the need is kept word for word');
  assert.equal(fresh.spec.complete, false);
  assert.equal(fresh.opening.files[0].bytes, 3);

  ok(c.setProject(id, { title: 'מחשבון', size: 'XS', playbook: 'websites', stage: 'S1', step: 'interview', journey: fixture('project-interview').journey }));
  ok(c.setStage(id, 'S0', 'done')); ok(c.setStage(id, 'S1', 'active'));
  const site = fixture('project-interview').references[0];
  const added = ok(c.addLink({ project: id, url: site.url })).reference;
  ok(c.saveReference(id, { ...site, id: added, pages: site.pages.map((p) => ({ ...p, text: 'raw page text' })) }));
  ok(c.saveReference(id, { url: 'https://missing.example', status: 'failed', reason: 'לא ענה' }));
  ok(c.askRound(id, { intro: 'נתחיל', items: [{ ...ITEMS[0], ref: added }, ITEMS[1]] }));
  assert.equal(look('interview', 'interview').stages[1].status, 'waiting');
  ok(c.answerRound({ project: id, round: 1, answers: ANSWERS }));
  assert.equal(c.project(id).state, 'active');
  ok(c.updateSpec(id, { fields: FIELD_IDS.map((f) => ({ id: f, status: 'assumed', text: 'הובן', from: { round: 1, item: 'q1' } })), assumptions: [ASSUMPTION], in_scope: ['x'] }));
  ok(c.offerPlayback(id, { sections: SECTIONS }));
  look('playback', 'playback');
  ok(c.answerPlayback({ project: id, n: 1, decision: 'confirm' }));
  ok(c.updateSpec(id, { requirements: [{ id: 'R1', text: 'מחשב', priority: 'must', accept: ['נבדק'] }], out_of_scope: ['תשלום'] }));
  ok(c.writeDoc(id, 'prd.md', '# x'));
  ok(c.setProject(id, { lock: { stages: [{ id: 'S0' }, { id: 'S1' }, { id: 'S10' }, { id: 'S2' }] }, lock_hash: 'a'.repeat(64) }));
  assert.deepEqual(c.project(id).stages.map((s) => s.id), ['S0', 'S1', 'S2', 'S10'], 'the lock names the stages, in the order of their numbers');
  const gate = gateOpen(c, id);
  assert.equal(look('gate', 'gate').documents[0].title, 'דרישות');
  ok(go(c, gate));
  const [unit] = ok(c.saveUnits(id, [{ id: 'u1', title: 'העמוד', spec: { files: ['a.mjs'] } }])).units;
  const run = c.startRun({ project: id, unit: unit.id, stage: 'S6', step: 'build', role: 'FE', mode: 'build' });
  ok(c.setUnit(unit.id, { status: 'building', branch: 'unit/1' }));
  assert.equal(look('building', null).now.unit, unit.id);
  ok(c.finishRun(run, { status: 'done', result: { a: 1 }, usage: { session_share_pct: 34 } }));
  assert.equal(c.project(id).usage.state, 'near');
  ok(c.askQuestions(id, 'S6', ITEMS));
  look('questions', 'questions');
  ok(c.answerQuestions({ project: id, questions: 1, answers: [{ id: 'q1', text: 'כן' }, { id: 'q2', text: 'לא' }] }));
  ok(c.setUnit(unit.id, { status: 'passed', rounds: 1, commit: 'abc1234', tests: { ok: true, passed: 9, failed: 0 }, reviews: [{ kind: 'qa', role: 'QA', ok: true }] }));
  ok(c.setProject(id, { state: 'live', stage: 'S11', result: fixture('project-done').result, package: fixture('project-done').package }));
  look('done', null);
  assert.equal(Object.keys(seen).length, 7);
});

test('the home view has the frozen shape, busy roles and what waits', (t) => {
  const c = open(t);
  const HOME = mayBeNull(schemaOf([fixture('home')]), 'usage.session', 'usage.week', 'projects.[].size', 'projects.[].now.unit');
  fits(JSON.parse(JSON.stringify(c.home())), HOME, 'empty home');
  assert.equal(c.home().usage.readable, false);
  const a = begin(c); const b = begin(c); const d = begin(c);
  ok(c.askRound(a, { intro: 'x', items: ITEMS }));
  understood(c, b); gateOpen(c, b);
  c.startRun({ project: d, stage: 'S0', step: 'intake', role: 'FE', mode: 'write' });
  ok(c.say({ key: null, text: 'שלום', who: 'douglas' }));
  ok(c.recordUsage({ session: { pct: 25, resetsAt: Date.UTC(2026, 11, 27, 13) }, week: { pct: 9, resetsAt: Date.UTC(2026, 11, 30) }, at: Date.UTC(2026, 11, 27, 8) }));
  c.setEngineInfo({ real: true, version: '0.4.0', old_town: { found: true, backup: null } });
  const home = JSON.parse(JSON.stringify(c.home()));
  fits(home, HOME, 'home');
  assert.deepEqual(home.waiting, [{ project: a, kind: 'interview' }, { project: b, kind: 'gate', gate: 'G1+G2' }]);
  assert.deepEqual(home.roles.map((r) => r.busy && r.busy.project), [null, d]);
  assert.ok(!JSON.stringify(home).includes('secret'), 'the instructions of a role never reach the window');
  assert.equal(home.usage.state, 'ok');
});

test('one press opens one project; ids and folders are made here and clients stand apart', (t) => {
  const c = open(t);
  const first = opening();
  const made = ok(c.openProject(first));
  assert.deepEqual(c.openProject({ ...first, need: 'other' }), { ok: true, project: made.project, created: false });
  assert.equal(c.home().projects.length, 1);
  const other = begin(c, { client: '../../evil' });
  const same = begin(c, { client: '../../evil' });
  const [p, q, r] = [made.project, other, same].map((id) => path.relative(c.base, c.paths(id).root).split(path.sep));
  assert.deepEqual(p, ['clients', 'c-1', 'p-1']);
  assert.deepEqual(q, ['clients', 'c-2', 'p-2']);
  assert.deepEqual(r, ['clients', 'c-2', 'p-3']);
  for (const dir of Object.values(c.paths(other))) assert.ok(fs.statSync(dir).isDirectory());
  assert.equal(c.paths('../p-1'), null);
});

test('an opening that is not right is refused, and nothing of it stays', (t) => {
  const c = open(t);
  const file = (name, base64 = 'AAAA') => ({ files: [{ name, base64 }] });
  const cases = [
    [{ key: '' }, 'key'], [{ kind: 'castle' }, 'kind'], [{ need: '  ' }, 'text'], [{ need: 'x'.repeat(20001) }, 'text'],
    [{ links: ['ftp://a.b'] }, 'links'], [{ links: ['javascript:alert(1)'] }, 'links'], [{ links: ['file:///c:/x'] }, 'links'],
    [file('run.exe'), 'files'], [file('page.html'), 'files'], [file('noending'), 'files'], [file('a.png', 'not base64!'), 'files'], [file('a.png', ''), 'files'],
    [{ files: Array(6).fill({ name: 'a.png', base64: 'AAAA' }) }, 'files'],
    [{ files: Array(2).fill({ name: 'a.png', base64: Buffer.alloc(3 * 1024 * 1024).toString('base64') }) }, 'files'],
  ];
  for (const [more, rule] of cases) refused(c.openProject(opening(more)), rule);
  assert.equal(c.home().projects.length, 0);
  assert.deepEqual(fs.readdirSync(path.join(c.base, 'clients')), []);
  ok(c.openProject(opening({ need: 'x'.repeat(20000) })));
});

test('the person\'s files keep their name for show and get a safe name on the disk', (t) => {
  const c = open(t);
  const names = ['../../evil.png', 'לוגו.PNG', 'CLAUDE.md', 'con.txt', 'Logo.png', 'logo.png'];
  const all = names.map((name) => { const id = begin(c, { files: [{ name, base64: 'aGk=' }] }); return [id, c.project(id).opening.files[0]]; });
  assert.deepEqual(all.map(([, f]) => path.posix.basename(f.path)), ['evil.png', 'file-1.png', 'file-1.md', 'file-1.txt', 'logo.png', 'logo.png']);
  assert.equal(all[1][1].name, 'לוגו.PNG');
  for (const [id, f] of all) assert.equal(fs.readFileSync(path.join(c.paths(id).repo, f.path), 'utf8'), 'hi');
  const two = begin(c, { files: [{ name: 'a.png', base64: 'aGk=' }, { name: 'A.PNG', base64: 'aGk=' }] });
  assert.deepEqual(c.project(two).opening.files.map((f) => path.posix.basename(f.path)), ['a.png', 'a-2.png']);
});

test('a round takes an answer to every item, once, while it is open', (t) => {
  const c = open(t);
  const id = begin(c);
  refused(c.askRound(id, { intro: 'x', items: [] }), 'shape');
  refused(c.askRound(id, { intro: 'x', items: [1, 2, 3, 4, 5, 6].map((n) => ({ ...ITEMS[0], id: `q${n}` })) }), 'shape');
  ok(c.askRound(id, { intro: 'x', items: [ITEMS[0], { ...ITEMS[1], free_text: false, allow_delegate: false }] }));
  refused(c.askRound(id, { intro: 'x', items: ITEMS }), 'already-waiting');
  const answer = (answers, round = 1) => c.answerRound({ project: id, round, answers });
  const q1 = { id: 'q1', choice: 0 };
  refused(answer([q1, { id: 'q2', choice: 0 }], 2), 'round-closed');
  for (const bad of [[q1], [q1, q1], [q1, { id: 'q9', choice: 0 }], [q1, { id: 'q2', choice: 5 }], [q1, { id: 'q2' }], [q1, { id: 'q2', text: 'free' }], [q1, { id: 'q2', delegated: true }], 'x']) refused(answer(bad), bad === 'x' ? 'shape' : 'answers');
  assert.equal(c.project(id).state, 'waiting');
  ok(answer([q1, { id: 'q2', choice: 1 }]));
  refused(answer([q1, { id: 'q2', choice: 1 }]), 'round-closed');
});

test('confirming the summary confirms what was shown; correcting it needs words', (t) => {
  const c = open(t);
  const id = begin(c);
  refused(c.offerPlayback(id, { sections: SECTIONS }), 'spec-incomplete');
  interview(c, id);
  ok(c.updateSpec(id, { assumptions: [{ ...ASSUMPTION, confirmed: true }] }));
  assert.equal(c.facts(id).spec.assumptions[0].confirmed, false, 'no run confirms an assumption');
  ok(c.offerPlayback(id, { sections: SECTIONS, assumptions: [ASSUMPTION] }));
  refused(c.answerPlayback({ project: id, n: 1, decision: 'correct', text: ' ' }), 'text');
  refused(c.answerPlayback({ project: id, n: 2, decision: 'confirm' }), 'playback-closed');
  ok(c.answerPlayback({ project: id, n: 1, decision: 'correct', text: 'גם לאנגלית' }));
  assert.equal(c.facts(id).playback.correction, 'גם לאנגלית');
  assert.equal(c.facts(id).spec.fields.find((f) => f.id === 'look').status, 'assumed');
  ok(c.offerPlayback(id, { sections: SECTIONS, assumptions: [ASSUMPTION] }));
  ok(c.answerPlayback({ project: id, n: 2, decision: 'confirm' }));
  const { spec } = c.facts(id);
  assert.ok(spec.fields.every((f) => f.status === 'confirmed') && spec.assumptions[0].confirmed);
  ok(c.updateSpec(id, { assumptions: [{ ...ASSUMPTION, text: 'אחרת' }] }));
  assert.equal(c.facts(id).spec.assumptions[0].confirmed, false, 'other words are another assumption');
});

test('changing an answer: a preview changes nothing, the change empties what rests on it and takes the gate back', (t) => {
  const c = open(t);
  const id = begin(c);
  understood(c, id);
  const gate = gateOpen(c, id);
  const change = { project: id, round: 1, id: 'q2', choice: 0, text: '', delegated: false };
  const before = JSON.stringify(c.facts(id));
  const shown = ok(c.changeAnswer({ ...change, preview: true }));
  const { ok: yes, ...body } = shown;
  fits(body, schemaOf([fixture('effect')]), 'effect');
  assert.deepEqual([yes, shown.effect.fields, shown.effect.reopens, shown.changed], [true, ['look'], 'playback', false]);
  assert.equal(JSON.stringify(c.facts(id)), before);
  assert.equal(ok(c.changeAnswer({ ...change, preview: false })).changed, true);
  const after = c.facts(id);
  assert.equal(after.spec.fields.find((f) => f.id === 'look').status, 'empty');
  assert.equal(after.playback.status, 'corrected');
  assert.equal(after.project.state, 'active');
  assert.equal(after.interview.rounds[0].items[1].answer.choice, 0);
  refused(go(c, gate), 'gate-closed');
  refused(c.openGate(id, GATE), 'spec-incomplete');
  refused(c.changeAnswer({ ...change, round: 9 }), 'answers');
  const run = c.startRun({ project: id, stage: 'S1', step: 'interview', role: 'PM', mode: 'write' });
  refused(c.changeAnswer(change), 'busy');
  ok(c.finishRun(run, { status: 'done' }));
});

test('after G1 a changed answer is a change request and the agreed specification stays', (t) => {
  const c = open(t);
  const id = begin(c);
  approved(c, id);
  const spec = JSON.stringify(c.facts(id).spec);
  const out = ok(c.changeAnswer({ project: id, round: 1, id: 'q2', choice: 0 }));
  assert.deepEqual([out.effect.reopens, out.changed], ['change', true]);
  assert.equal(JSON.stringify(c.facts(id).spec), spec);
  assert.match(c.facts(id).changes[0].text, /בהיר/);
});

test('G1 neither opens nor is decided while the specification is not complete, and it says what is missing', (t) => {
  const c = open(t);
  const id = begin(c);
  interview(c, id);
  const out = c.openGate(id, GATE);
  refused(out, 'spec-incomplete');
  assert.match(out.refused[0].message, /בעברית בלבד/);
  ok(c.offerPlayback(id, { sections: SECTIONS, assumptions: [ASSUMPTION] }));
  ok(c.answerPlayback({ project: id, n: 1, decision: 'confirm' }));
  refused(c.openGate(id, GATE), 'spec-incomplete');
  ok(c.updateSpec(id, { requirements: [{ id: 'R1', text: 'x', priority: 'must', accept: [] }] }));
  refused(c.openGate(id, GATE), 'spec-incomplete');
  ok(c.updateSpec(id, { requirements: [{ id: 'R1', text: 'x', priority: 'must', accept: ['y'] }] }));
  const gate = gateOpen(c, id);
  ok(c.updateSpec(id, { requirements: [] }));
  refused(go(c, gate), 'spec-incomplete');
  refused(c.gateSlipFacts(gate, 'go'), 'spec-incomplete');
  assert.equal(c.facts(id).decisions.length, 0);
});

test('nothing is built and no unit is saved before G2 is a go', (t) => {
  const c = open(t);
  const id = begin(c);
  const units = [{ id: 'u1', title: 'x', spec: {} }];
  refused(c.saveUnits(id, units), 'not-approved');
  refused(c.startRun({ project: id, stage: 'S6', step: 'build', role: 'FE', mode: 'build' }), 'not-approved');
  understood(c, id);
  ok(go(c, gateOpen(c, id), { decision: 'recycle', text: 'קטן יותר' }));
  refused(c.saveUnits(id, units), 'not-approved');
  ok(go(c, gateOpen(c, id)));
  ok(c.saveUnits(id, units));
});

test('a gate opens only whole: checks met, at most 150 words, a named decider', (t) => {
  const c = open(t);
  const id = begin(c);
  understood(c, id);
  const failed = { ...GATE.checks[0], ok: false };
  refused(c.openGate(id, { ...GATE, checks: [failed] }), 'check-failed');
  refused(c.openGate(id, { ...GATE, checks: [{ id: 'x', mandatory: true, ok: 'yes' }] }), 'shape');
  refused(c.openGate(id, { ...GATE, text: 'מילה '.repeat(151) }), 'gate-text');
  refused(c.openGate(id, { ...GATE, covers: ['G2'] }), 'shape');
  refused(c.openGate(id, { ...GATE, seat: 'anyone' }), 'shape');
  gateOpen(c, id, { text: 'מילה '.repeat(150), checks: [{ ...failed, mandatory: false }] });
  refused(c.openGate(id, GATE), 'already-waiting');
  refused(c.setProject(id, { state: 'active' }), 'already-waiting');
  refused(c.startRun({ project: id, stage: 'S3', step: 'plan', role: 'DM', mode: 'write' }), 'not-active');
});

test('a gate is decided once, by the right seat, and a joined gate leaves a decision for each', (t) => {
  const c = open(t);
  const id = begin(c);
  understood(c, id);
  const gate = gateOpen(c, id);
  assert.deepEqual(c.gateSlipFacts(gate, 'go'), { ok: true, gate, project: id, title: GATE.title });
  refused(c.gateSlipFacts(99, 'go'), 'no-gate');
  refused(go(c, gate, { decision: 'maybe' }), 'decision');
  refused(go(c, gate, { decision: 'go_with_change' }), 'text');
  refused(go(c, gate, { decision: 'recycle', text: '  ' }), 'text');
  refused(go(c, gate, { seat_kind: 'engine' }), 'seat');
  refused(go(c, gate, { seat_kind: undefined }), 'seat');
  refused(go(c, gate, { seat: 'owner' }), 'seat');
  ok(go(c, gate, { decision: 'go_with_change', text: 'בלי עיגול' }));
  refused(go(c, gate), 'gate-closed');
  assert.deepEqual(c.project(id).gates_done.map((d) => [d.gate, d.decision, d.conditions, d.seat_kind]), [['G1', 'go_with_change', 'בלי עיגול', 'person'], ['G2', 'go_with_change', 'בלי עיגול', 'person']]);
  assert.equal(c.project(id).state, 'active');
});

test('a mandatory check that turned false after the gate opened still stops the yes', (t) => {
  const c = open(t);
  const id = begin(c);
  understood(c, id);
  const gate = gateOpen(c, id);
  const db = new DatabaseSync(path.join(c.base, 'company.db'));
  db.prepare('UPDATE gates SET checks_json = ?').run(JSON.stringify([{ ...GATE.checks[0], ok: false }]));
  db.close();
  refused(go(c, gate), 'check-failed');
  refused(go(c, gate, { decision: 'go_with_change', text: 'x' }), 'check-failed');
  ok(go(c, gate, { decision: 'kill' }));
  assert.equal(c.project(id).state, 'closed');
  refused(c.requestChange({ project: id, text: 'x' }), 'project-closed');
  refused(c.setProject(id, { state: 'active' }), 'project-closed');
});

test('hold stays a hold: an answer or a finished run never lifts it, only resume', (t) => {
  const c = open(t);
  const id = begin(c);
  ok(c.askRound(id, { intro: 'x', items: ITEMS }));
  ok(c.hold({ project: id }));
  refused(c.hold({ project: id }), 'state');
  assert.equal(c.project(id).waits_for, 'owner');
  refused(c.setProject(id, { state: 'active' }), 'project-held');
  ok(c.resume({ project: id }));
  assert.equal(c.project(id).state, 'waiting', 'the open round still waits');
  ok(c.hold({ project: id }));
  ok(c.answerRound({ project: id, round: 1, answers: ANSWERS }));
  assert.equal(c.project(id).state, 'held');
  assert.deepEqual(c.activeProjects(), []);
  ok(c.resume({ project: id }));
  refused(c.resume({ project: id }), 'state');
  assert.deepEqual(c.activeProjects().map((p) => p.id), [id]);
  understood2(c, id);
  ok(go(c, gateOpen(c, id), { decision: 'hold', text: 'אחרי החג' }));
  assert.deepEqual([c.project(id).state, c.project(id).hold_reason], ['held', 'אחרי החג']);
});
function understood2(c, id) {
  ok(c.updateSpec(id, { fields: FIELD_IDS.map((f) => ({ id: f, status: 'confirmed', text: 'x' })), requirements: [{ id: 'R1', text: 'x', priority: 'must', accept: ['y'] }] }));
}

test('one run at a time; attempts are counted; a run cut off is closed once', (t) => {
  const c = open(t);
  const id = begin(c);
  const intake = { project: id, stage: 'S0', step: 'intake', role: 'AM', mode: 'write' };
  const first = c.startRun(intake);
  assert.equal(first, 'r-1');
  refused(c.startRun(intake), 'run-running');
  assert.deepEqual(c.interruptRunning(), ['r-1']);
  assert.deepEqual(c.interruptRunning(), []);
  refused(c.finishRun('r-1', { status: 'done' }), 'run-ended');
  assert.equal(c.facts(id).runs[0].status, 'interrupted');
  const second = c.startRun(intake);
  assert.equal(c.facts(id).runs[1].attempt, 2);
  ok(c.finishRun(second, { status: 'done', session: 's', model: 'm', result: { title: 'x' }, usage: { session_share_pct: 1 } }));
  assert.deepEqual(c.facts(id).runs[1].result, { title: 'x' });
  assert.ok(fs.statSync(c.runDir(second)).isDirectory());
  assert.equal(c.runDir('../x'), null);
});

test('units: an id of one project never reaches another, and a changed task is a new unit', (t) => {
  const c = open(t);
  const [a, b] = [begin(c), begin(c)];
  approved(c, a); approved(c, b);
  const save = (id, spec) => ok(c.saveUnits(id, [{ id: 'u1', title: 'x', spec }])).units[0].id;
  const [ua, ub] = [save(a, { v: 1 }), save(b, { v: 1 })];
  assert.notEqual(ua, ub);
  refused(c.startRun({ project: a, unit: ub, stage: 'S6', step: 'build', role: 'FE', mode: 'build' }), 'no-unit');
  refused(c.setUnit('u1', { status: 'passed' }), 'no-unit');
  ok(c.setUnit(ua, { status: 'passed', commit: 'abc' }));
  assert.equal(save(a, { v: 1 }), ua);
  assert.equal(c.facts(a).units[0].status, 'passed', 'the same task keeps what it reached');
  const again = save(a, { v: 2 });
  assert.notEqual(again, ua);
  assert.deepEqual(c.facts(a).units.map((u) => [u.id, u.ref, u.status, u.commit]), [[again, 'u1', 'todo', null]]);
});

test('questions in the middle of the work: all of them, once', (t) => {
  const c = open(t);
  const id = begin(c);
  const n = ok(c.askQuestions(id, 'S6', [{ ...ITEMS[0], free_text: false }, ITEMS[1]])).id;
  const answer = (answers) => c.answerQuestions({ project: id, questions: n, answers });
  refused(answer([{ id: 'q1', text: 'מלצרים' }]), 'answers');
  refused(answer([{ id: 'q1', text: 'אחר' }, { id: 'q2', text: 'x' }]), 'answers');
  ok(answer([{ id: 'q1', text: 'מלצרים' }, { id: 'q2', text: 'x' }]));
  refused(answer([{ id: 'q1', text: 'מלצרים' }, { id: 'q2', text: 'x' }]), 'questions-closed');
  assert.deepEqual(c.facts(id).answers.map((a) => a.text), ['מלצרים', 'x']);
});

test('settings, usage and messages', (t) => {
  const c = open(t);
  assert.deepEqual(c.home().settings, { language: 'he', client_name: 'הלקוח', pause_pct: 90 });
  for (const [patch, rule] of [[{ language: 'fr' }, 'language'], [{ client_name: '' }, 'text'], [{ client_name: 'x'.repeat(81) }, 'text'], [{ pause_pct: 52 }, 'pause_pct'], [{ pause_pct: 100 }, 'pause_pct'], [{ admin: true }, 'settings'], [{ language: 'en', pause_pct: 3 }, 'pause_pct']]) refused(c.setSettings(patch), rule);
  assert.equal(c.home().settings.language, 'he', 'a refused change is refused whole');
  ok(c.setSettings({ language: 'en', client_name: 'Someone', pause_pct: 85 }));
  const id = begin(c);
  assert.deepEqual([c.project(id).client.name, c.project(id).language], ['Someone', 'en']);
  ok(c.recordUsage({ session: { pct: 86, resetsAt: null }, week: { pct: 5, resetsAt: Date.UTC(2027, 0, 1) }, at: Date.UTC(2026, 11, 27, 8, 1) }));
  assert.equal(c.home().usage.state, 'paused');
  assert.equal(c.project(id).waits_for, 'usage');
  ok(c.recordUsage({ session: { pct: 10, resetsAt: null }, week: null, at: Date.UTC(2026, 11, 27, 8, 2) }));
  assert.deepEqual([c.latestUsage().session.pct, c.latestUsage().week.pct], [10, 5]);
  const said = ok(c.say({ key: 'k', text: 'hi', project: id }));
  assert.deepEqual(c.say({ key: 'k', text: 'hi', project: id }), { ok: true, message: said.message, created: false });
  refused(c.say({ key: 'k2', text: 'hi', project: 'p-99' }), 'no-project');
  assert.equal(c.project(id).messages.length, 1);
  assert.equal(c.home().messages.length, 0);
});

test('a document is read only from its own project', (t) => {
  const c = open(t);
  const [a, b] = [begin(c), begin(c)];
  ok(c.writeDoc(a, 'prd.md', 'שלי'));
  assert.equal(ok(c.doc(a, 'docs/hallward/prd.md')).text, 'שלי');
  refused(c.doc(b, 'docs/hallward/prd.md'), 'no-doc');
  refused(c.doc(a, 'docs/hallward/../../../../../company.db'), 'no-doc');
  refused(c.doc(a, 'docs/hallward/intake/files/logo.png'), 'no-doc');
  refused(c.doc('p-9', 'prd.md'), 'no-project');
  refused(c.writeDoc(a, '../../x.md', 'x'), 'path');
});

test('listeners hear after the write, a failing one harms nothing, a refusal is silent, and all is kept', (t) => {
  const c = open(t);
  const heard = [];
  c.onChange(() => { throw new Error('the listener broke'); });
  const stop = c.onChange((id) => heard.push([id, id && c.project(id).state]));
  const id = begin(c);
  refused(c.resume({ project: id }), 'state');
  assert.deepEqual(heard, [[id, 'active']]);
  stop();
  ok(c.hold({ project: id }));
  assert.equal(heard.length, 1);
  const before = JSON.stringify(c.facts(id));
  c.close();
  const again = openCompany({ base: c.base });
  const kept = JSON.stringify(again.facts(id));
  again.close();
  assert.equal(kept, before);
});

test('links become sites to read: only http, at most ten, only before G2', (t) => {
  const c = open(t);
  const id = begin(c, { links: ['https://a.example', 'https://a.example', 'http://b.example/x'] });
  assert.deepEqual(c.project(id).references.map((r) => [r.id, r.url, r.origin, r.status]), [['ref-1', 'https://a.example', 'client', 'queued'], ['ref-2', 'http://b.example/x', 'client', 'queued']]);
  for (const url of ['ftp://a.b', 'javascript:alert(1)', 'https://me:secret@a.example', 'a.example', null]) refused(c.addLink({ project: id, url }), 'links');
  assert.deepEqual(c.addLink({ project: id, url: 'https://a.example' }), { ok: true, reference: 'ref-1', created: false });
  for (let n = 3; n <= 10; n += 1) ok(c.addLink({ project: id, url: `https://a.example/${n}` }));
  ok(c.saveReference(id, { url: 'https://found.example', origin: 'search', status: 'read' }));
  refused(c.addLink({ project: id, url: 'https://a.example/11' }), 'links');
  refused(c.openProject(opening({ links: Array.from({ length: 11 }, (_, n) => `https://a.example/${n}`) })), 'links');
  const other = begin(c);
  approved(c, other);
  refused(c.addLink({ project: other, url: 'https://a.example' }), 'too-late');
});

const POINTS = [{ id: 'p1', text: 'בלי כפתור', decision: 'take', why: 'חוסך צעד' }, { id: 'p2', text: 'הרשמה', decision: 'drop', why: 'לא נחוץ' }];
test('the text of a page is kept as evidence and reaches neither a view nor the repository', (t) => {
  const c = open(t);
  const [id, other] = [begin(c, { links: ['https://a.example'] }), begin(c)];
  ok(c.saveReference(id, { id: 'ref-1', status: 'read', pages: [{ url: 'https://a.example/', title: 'x', ok: true, reason: null, text: 'RAW-WORDS' }], points: POINTS }));
  assert.deepEqual(c.pagesOf(id), [{ reference: 'ref-1', url: 'https://a.example/', title: 'x', text: 'RAW-WORDS' }]);
  assert.deepEqual(c.pagesOf(other), []);
  assert.ok(!JSON.stringify([c.project(id), c.facts(id), c.home()]).includes('RAW-WORDS'));
  assert.deepEqual(fs.readdirSync(path.join(c.paths(id).evidence, 'references')), ['ref-1.json']);
  ok(c.saveReference(id, { id: 'ref-1', status: 'partly' }));
  assert.equal(c.pagesOf(id).length, 1, 'an update without pages keeps them');
  for (const bad of [{ id: 'ref-9' }, { id: '../ref-1' }]) refused(c.saveReference(id, bad), 'no-reference');
  refused(c.saveReference(other, { id: 'ref-1' }), 'no-reference');
  for (const bad of [{ id: 'ref-1', status: 'x' }, { id: 'ref-1', points: [{ ...POINTS[0], decision: 'copy' }] }, { id: 'ref-1', pages: ['x'] }]) refused(c.saveReference(id, bad), 'shape');
});

test('a link added while the scope waits for approval withdraws it, and the summary is confirmed again', (t) => {
  const c = open(t);
  const id = begin(c, { links: [] });
  understood(c, id);
  const gate = gateOpen(c, id);
  c.setProject(id, { stage: 'S3' });
  ok(c.addLink({ project: id, url: 'https://late.example' }));
  const after = c.facts(id);
  assert.deepEqual([after.playback.status, after.project.state, after.project.stage], ['corrected', 'active', 'S1']);
  refused(go(c, gate), 'gate-closed');
});

test('a corrected point keeps the person\'s words, reopens the summary, and after G1 is a change request', (t) => {
  const c = open(t);
  const id = begin(c, { links: ['https://a.example'] });
  ok(c.saveReference(id, { id: 'ref-1', status: 'read', points: POINTS }));
  understood(c, id);
  const gate = gateOpen(c, id);
  const fix = { project: id, reference: 'ref-1', point: 'p1', decision: 'drop', text: 'דווקא עדיף כפתור' };
  refused(c.correctReference({ ...fix, text: '' }), 'text');
  refused(c.correctReference({ ...fix, point: 'p9' }), 'no-reference');
  refused(c.correctReference({ ...fix, decision: 'x' }), 'decision');
  assert.equal(ok(c.correctReference(fix)).effect.reopens, 'playback');
  const after = c.facts(id);
  assert.deepEqual([after.playback.status, after.project.state], ['corrected', 'active']);
  refused(go(c, gate), 'gate-closed');
  ok(c.saveReference(id, { id: 'ref-1', points: [{ ...POINTS[0], text: 'other' }] }));
  assert.deepEqual(c.facts(id).references[0].points, [{ ...POINTS[0], decision: 'drop', correction: 'דווקא עדיף כפתור' }], 'a later reading never overwrites the person');
  ok(c.offerPlayback(id, { sections: SECTIONS }));
  ok(c.answerPlayback({ project: id, n: 2, decision: 'confirm' }));
  ok(go(c, gateOpen(c, id)));
  assert.equal(ok(c.correctReference({ ...fix, decision: 'take', text: 'חזרתי בי' })).effect.reopens, 'change');
  assert.equal(c.facts(id).references[0].points[0].decision, 'drop');
  assert.match(c.facts(id).changes[0].text, /חזרתי בי/);
});

test('the record of a joined gate is written and read by its own name', (t) => {
  const c = open(t);
  const id = begin(c);
  ok(c.writeDoc(id, 'gates/G1+G2-1.json', '{}'));
  assert.equal(ok(c.doc(id, 'docs/hallward/gates/G1+G2-1.json')).text, '{}');
});

test('a folder left by an opening that was cut off neither blocks the next one nor is touched', (t) => {
  const c = open(t);
  const left = path.join(c.base, 'clients', 'c-1', 'p-1');
  fs.mkdirSync(left, { recursive: true });
  fs.writeFileSync(path.join(left, 'kept.txt'), 'x');
  assert.equal(begin(c), 'p-2');
  assert.deepEqual(fs.readdirSync(left), ['kept.txt']);
});
