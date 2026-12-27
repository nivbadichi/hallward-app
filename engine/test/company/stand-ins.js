'use strict';
// Stand-ins for the outside of the company: a runner of roles that answers every step plausibly, git
// kept as folders, and a test runner that reads the files. The store, the process and the machine in
// these tests are the real ones. The door's tests use this file too.
//
//   const roles = standInRunRole({ script: { 'prd-review': [failed('...')] } })
//   await roles.runRole({...})      roles.calls -> what was asked, in order
//
// A script gives the answers of a step in order; when they run out the plain answer is given. One entry is
// a value laid over the plain answer, a function (call, plain) -> value, or { raw: {...} } for the whole
// result of the runner.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openCompany } = require('../../src/company/projects');
const { loadCompany } = require('../../src/company/roles');
const processes = require('../../src/company/process');
const { createOrchestrator } = require('../../src/company/orchestrator');
const { mandatoryFields } = require('../../src/company/completeness');

const HTML = '<!doctype html>\n<html lang="he" dir="rtl"><head><meta charset="utf-8"><title>טיפ</title></head><body><main><h1>מחשבון טיפ</h1></main><script type="module" src="./tip.mjs"></script></body></html>\n';
const TIP = 'export const share = (sum, pct, people) => Math.round((sum * (100 + pct)) / people) / 100;\n';
const TEST = "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { share } from '../tip.mjs';\ntest('splits the bill', () => assert.equal(share(100, 10, 2), 55));\n";
const GATE_TEXT = 'סיכמנו עמוד אחד שמחשב טיפ ומחלק את החשבון. אנחנו ממליצים לאשר, כי ההיקף קטן וברור. האם לאשר?';

const failed = (text = 'חסר מצב ריק', severity = 2) => ({ passed: false, findings: [{ severity, text, where: 'index.html' }], summary: 'נמצאה בעיה' });
const question = (id, topic) => ({ id, topic, text: `שאלה על ${topic} (${id})?`, why: 'זה קובע מה בונים.', options: ['כן', 'לא'], recommended: 0, free_text: true, allow_delegate: true });
const fieldsFor = (size) => Object.fromEntries(mandatoryFields({ size, playbook: 'websites' }).map((id) => [id, { text: `מה שהובן על ${id}`, status: 'confirmed' }]));

const reviewOk = { passed: true, findings: [], summary: 'נבדק ונמצא תקין' };
// How many rounds were held is read from the brief, as a real role would read it.
const held = (brief) => Number(/Rounds held: (\d+)\. At least (\d+)/.exec(brief)?.[1] ?? 0);
const least = (brief) => Number(/Rounds held: (\d+)\. At least (\d+)/.exec(brief)?.[2] ?? 2);

function plainAnswers(size) {
  return {
    intake: () => ({ title: 'מחשבון טיפים', size, playbook: 'websites', kind: 'website', summary: 'עמוד שמחשב טיפ', risk_flags: [], known: { purpose: 'לחשב טיפ' }, qualified: true, reason: 'בתחום השירות' }),
    qualification: () => ({ qualified: true, reason: 'בתחום השירות', summary: 'אפשר להתחיל' }),
    interview: ({ brief }) => {
      const n = held(brief);
      const base = { fields: fieldsFor(size), in_scope: ['חישוב וחלוקה'], out_of_scope: ['תשלום'], assumptions: [{ id: 'a1', text: 'העמוד בעברית בלבד', scope_changing: true }], intro: 'כמה שאלות קצרות.' };
      if (n < least(brief)) return { ...base, questions: [question(`q${n}a`, 'users'), question(`q${n}b`, 'look')], playback: null };
      return { ...base, questions: [], playback: { sections: [{ id: 'purpose', title: 'מה המטרה', text: 'עמוד אחד שמחשב טיפ ומחלק את החשבון.' }] } };
    },
    research: () => ({
      breakdown: { capabilities: 'מחשב מיד בזמן ההקלדה', content: 'שדות מעטים', structure: 'עמוד אחד', visual: 'רקע בהיר וצבע פעולה אחד' }, design: { summary: 'שקט ומדויק' },
      points: [{ text: 'התוצאה מתעדכנת מיד', decision: 'take', why: 'חוסך לחיצה' }, { text: 'חלון קופץ', decision: 'drop', why: 'מפריע' }],
    }),
    search: () => ({ addresses: ['https://one.example/', 'https://two.example/', 'https://three.example/', 'https://four.example/'] }),
    prd: () => ({ requirements: [{ id: 'R1', text: 'חלוקת החשבון', priority: 'must', accept: ['מאה ועשרה אחוז לשניים הם 55'] }], in_scope: ['חישוב'], out_of_scope: ['תשלום'], assumptions: [], open_questions: [], doc: '# דרישות\n\n```json\n{}\n```', gate_text: GATE_TEXT }),
    estimate: () => ({ runs: 14, share_pct: 30, risks: ['עיגול סכומים'], doc: '# הערכה', plan: '# תכנית', gate_text: GATE_TEXT }),
    // A real designer names the points it used, and reads their names in the brief.
    design: ({ brief }) => ({ doc: '# עיצוב', summary: 'נכתב', refs: [...brief.matchAll(/"point": "(ref-\d+\/p\d+)"/g)].slice(0, 1).map(([, point]) => ({ decision: 'עדכון מיידי', point })) }),
    architecture: () => ({ units: [{ id: 'u1', title: 'עמוד המחשבון', does: 'מחשב ומחלק', covers: ['R1'], files: ['index.html', 'tip.mjs'], accept: ['100 ועוד 10 אחוז לשניים הם 55'] }], doc: '# ארכיטקטורה' }),
    tests: ({ cwd }) => { put(cwd, 'test/tip.test.mjs', TEST); return { summary: 'בדיקה אחת', files: ['test/tip.test.mjs'], handoff: '' }; },
    build: ({ cwd }) => { put(cwd, 'index.html', HTML); put(cwd, 'tip.mjs', TIP); return { summary: 'נבנה עמוד', files: ['index.html', 'tip.mjs'], handoff: 'הלוגיקה ב-tip.mjs' }; },
    manual: () => ({ files: ['install.md', 'controls.md', 'manual.md', 'support.md', 'handover.md'].map((p) => ({ path: p, text: `# ${p}\n\nטקסט` })), handoff: '' }),
    release: () => ({ files: ['install.md', 'handover.md'].map((p) => ({ path: p, text: `# ${p}\n\nלגרסה 1.0.0` })), summary: 'מוכן', gate_text: GATE_TEXT }),
    'package-check': () => ({ passed: true, parts: [1, 2, 3, 4, 5].map((n) => ({ n, ok: true, evidence: 'נבדק' })), findings: [], gate_text: GATE_TEXT }),
  };
}
function put(root, rel, text) {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
}

function standInRunRole({ size = 'XS', script = {}, before = () => {} } = {}) {
  const calls = [];
  const plain = plainAnswers(size);
  const left = Object.fromEntries(Object.entries(script).map(([k, v]) => [k, [...v]]));
  async function runRole(call) {
    const step = /^Step: (\S+)/.exec(call.brief)[1];
    calls.push({ step, ...call });
    await before({ step, ...call });
    const given = plain[step] ?? (call.mode === 'review' ? () => reviewOk : () => ({ doc: `# ${step}`, summary: 'נכתב', gate_text: GATE_TEXT }));
    const next = left[step]?.shift();
    const base = { ok: true, session: `s-${calls.length}-${Math.random().toString(36).slice(2)}`, usage: { reading: null }, stopped: [], why: null, limit: null };
    if (next?.raw) return { ...base, text: '', ...next.raw };
    const value = typeof next === 'function' ? next({ step, ...call }, given) : { ...given({ step, ...call }), ...next };
    return { ...base, text: `עבדתי על זה.\n\n\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\`\n` };
  }
  return { runRole, calls, steps: () => calls.map((c) => c.step) };
}

// Git as folders: a branch is a copy of the files at its last commit. It holds what the engine relies on.
function standInGit() {
  const files = (dir, below = '') => fs.readdirSync(path.join(dir, below), { withFileTypes: true }).filter((e) => e.name !== '.git')
    .flatMap((e) => (e.isDirectory() ? files(dir, path.join(below, e.name)) : [path.join(below, e.name)]));
  const copy = (from, to) => { for (const f of files(from)) { fs.mkdirSync(path.dirname(path.join(to, f)), { recursive: true }); fs.copyFileSync(path.join(from, f), path.join(to, f)); } };
  const branchDir = (repo, branch) => path.join(repo, '.git', 'branches', branch.replace(/\//g, '__'));
  return {
    async initRepo({ repo }) { fs.mkdirSync(path.join(repo, '.git', 'branches'), { recursive: true }); return { ok: true }; },
    async addWorktree({ repo, dir, branch }) { fs.mkdirSync(dir, { recursive: true }); copy(repo, dir); fs.writeFileSync(path.join(dir, '.git'), JSON.stringify({ repo, branch })); return { ok: true }; },
    async commitAll({ dir }) {
      const dot = path.join(dir, '.git');
      if (fs.statSync(dot).isFile()) {
        const { repo, branch } = JSON.parse(fs.readFileSync(dot, 'utf8'));
        const to = branchDir(repo, branch);
        fs.rmSync(to, { recursive: true, force: true });
        copy(dir, to);
      }
      return { ok: true, commit: 'a1b2c3d', changed: 1 };
    },
    async mergeUnit({ repo, branch }) { const from = branchDir(repo, branch); if (!fs.existsSync(from)) return { ok: false, why: `no branch ${branch}` }; copy(from, repo); return { ok: true, commit: 'd4c3b2a' }; },
    async diffOf({ dir }) { return files(dir).filter((f) => !f.startsWith('docs')).map((f) => `+++ ${f}`).join('\n'); },
    async removeWorktree({ dir }) { fs.rmSync(dir, { recursive: true, force: true }); return { ok: true }; },
  };
}

const standInTests = () => ({
  async runTests({ cwd, evidenceFile }) {
    const has = (f) => fs.existsSync(path.join(cwd, f));
    const ok = has('index.html') && has('tip.mjs') && has('test/tip.test.mjs') && !fs.readFileSync(path.join(cwd, 'tip.mjs'), 'utf8').includes('BROKEN')
      && fs.readFileSync(path.join(cwd, 'test/tip.test.mjs'), 'utf8') === TEST;
    const result = { ok, passed: ok ? 1 : 0, failed: ok ? 0 : 1, output: ok ? 'ok 1' : 'not ok 1 - splits the bill' };
    fs.writeFileSync(evidenceFile, result.output);
    return result;
  },
});

// A company in a folder of its own, with a project opened in it.
function setUp({ size = 'XS', script = {}, before, seams = {}, language = 'he', links = [], client = null, ...rest } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'hallward-flow-'));
  const roles = loadCompany();
  const company = openCompany({ base, company: roles });
  const runner = standInRunRole({ size, script, before });
  const said = [];
  const parts = { roles, processes, runRole: runner.runRole, git: standInGit(), tests: standInTests(), readUsage: async () => null, say: (t) => said.push(t), ...seams };
  const opened = company.openProject({ key: 'k1', kind: 'website', need: 'אני צריך עמוד קטן שמחשב טיפ', who_for: 'סועדים', have: '', deadline: '', links, files: [], language, client });
  const flow = createOrchestrator({ company, ...parts, ...rest });
  return { base, company, runner, said, parts, id: opened.project, flow, clean() { company.close(); fs.rmSync(base, { recursive: true, force: true }); } };
}

// The person: answers whatever is open, with a yes unless told otherwise. `say` maps what is open to an answer.
function answerOnce(company, id, say = {}) {
  const v = company.project(id);
  const must = (r) => { if (!r.ok) throw new Error(JSON.stringify(r.refused)); return r; };
  if (v.waits_for === 'interview') {
    const round = v.interview.rounds.at(-1);
    const answers = say.round?.(round) ?? round.items.map((i) => ({ id: i.id, choice: i.options.length ? 0 : null, text: i.options.length ? '' : 'במילים שלי', delegated: false }));
    return must(company.answerRound({ project: id, round: round.n, answers }));
  }
  if (v.waits_for === 'playback') return must(company.answerPlayback({ project: id, n: v.playback.n, ...(say.playback?.(v.playback) ?? { decision: 'confirm' }) }));
  if (v.waits_for === 'questions') return must(company.answerQuestions({ project: id, questions: v.questions.id, answers: v.questions.items.map((i) => ({ id: i.id, text: say.question?.(i) ?? i.options[0] ?? 'במילים שלי' })) }));
  if (v.waits_for === 'gate') return must(company.decideGate({ gate: v.gate.id, decision: 'go', text: '', ...(say.gate?.(v.gate) ?? {}), seat: v.gate.seat, seat_kind: 'test' }));
  return null;
}

// Runs a project until nothing more can happen: every open thing is answered, up to `most` answers.
async function runOut({ company, flow, id, say = {}, until = () => false, most = 60 }) {
  for (let i = 0; i < most; i += 1) {
    flow.wake();
    await flow.settled();
    const v = company.project(id);
    if (until(v) || !answerOnce(company, id, say)) return company.project(id);
  }
  throw new Error('the project did not come to an end');
}

module.exports = { standInRunRole, standInGit, standInTests, setUp, answerOnce, runOut, failed, question, fieldsFor, put, HTML, TIP, TEST, GATE_TEXT };
