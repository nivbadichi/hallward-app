// The frozen shapes of the company's data as the door hands them to the window
// (docs/plan/company-app.md, section 5). Every unit builds against the JSON files this writes:
//   node engine/test/company/fixtures/build.mjs
// All content is invented sample content.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const t = (m) => new Date(Date.UTC(2026, 11, 27, 8, m)).toISOString();
const STAGES = ['S0', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S10', 'S11', 'S14'];
const stages = (upTo, now) => STAGES.map((id, i) => ({ id, status: i < upTo ? 'done' : i === upTo ? now : 'todo', started: i <= upTo ? t(i * 4) : null, ended: i < upTo ? t(i * 4 + 3) : null }));

// One run of a role, as shown to a person. `status`: running | done | failed | interrupted
const run = (id, role, step, status, m, extra = {}) => ({ id, role, step, unit: null, attempt: 1, status, started: t(m), ended: status === 'running' ? null : t(m + 2), ...extra });

const base = {
  id: 'p-1', title: 'מחשבון טיפים', client: { id: 'c-1', name: 'לקוח לדוגמה' }, language: 'he',
  request: 'אני צריך עמוד קטן שמחשב כמה טיפ לשלם ומחלק בין סועדים', size: 'XS', playbook: 'websites',
  hold_reason: null, created: t(0), updated: t(30), lock_hash: 'a'.repeat(64),
  waits_for: null, now: null, questions: null, gate: null, gates_done: [], units: [], runs: [], documents: [], messages: [], changes: [],
  usage: { runs: 0, session_share_pct: 0, budget_share_pct: 40, state: 'ok' }, result: null, package: null,
};
// state: active | waiting | held | live | closed | rejected.  waits_for: null | questions | gate | usage | capacity | owner
// now: null | { role, step, stage, unit, since }

const questions = {
  id: 1, stage: 'S1', items: [
    { id: 'q1', text: 'האם העמוד צריך לעבוד גם בטלפון?', why: 'זה קובע איך בונים את המסך.', options: ['כן, קודם טלפון', 'רק מחשב'], recommended: 0, free_text: true },
    { id: 'q2', text: 'אילו אחוזי טיפ להציע?', why: 'אלה הכפתורים הראשיים.', options: ['10, 12, 15', '12, 15, 18'], recommended: 1, free_text: true },
  ],
};
// A gate package. `text` is at most 150 words. `checks` are yes/no; one mandatory "false" and the gate does not open.
const gate = {
  id: 7, gate: 'G1+G2', covers: ['G1', 'G2'], n: 1, title: 'מה נבנה וכמה זה ייקח', seat: 'client',
  text: 'סיכמנו עמוד אחד שמחשב טיפ ומחלק את החשבון. אנחנו ממליצים לאשר: ההיקף קטן וברור. הסיכון היחיד הוא עיגול סכומים, ולכן נציג תמיד סכום מדויק.',
  recommendation: 'go',
  evidence: [{ label: 'מסמך הדרישות', kind: 'document', path: 'docs/hallward/prd.md' }, { label: 'ההערכה', kind: 'document', path: 'docs/hallward/estimate.md' }],
  checks: [{ id: 'prd-reviewed', text: 'הדרישות נבדקו בידי מי שלא כתב אותן', mandatory: true, ok: true, evidence: 'docs/hallward/reviews/prd-qa.md' }],
  actions: ['go', 'go_with_change', 'recycle', 'hold', 'kill'], opened: t(20),
};
const decided = (g, m) => ({ gate: g, n: 1, decision: 'go', conditions: null, seat: 'client', seat_kind: 'person', decided: t(m) });
// seat: client | owner | company.  seat_kind: person | test | engine
const unit = (status, rounds = 0) => ({ id: 'u-1', title: 'עמוד המחשבון', status, rounds, commit: status === 'passed' ? 'abc1234' : null, tests: status === 'todo' ? null : { ok: true, passed: 9, failed: 0 }, reviews: status === 'passed' ? [{ kind: 'code', role: 'FE-R', ok: true }, { kind: 'qa', role: 'QA', ok: true }, { kind: 'security', role: 'SEC', ok: true }] : [] });
const doc = (p, title) => ({ path: `docs/hallward/${p}`, title, updated: t(18) });
const early = [run('r-1', 'AM', 'intake', 'done', 0), run('r-2', 'DM', 'qualification', 'done', 3)];

const files = {
  'project-questions': { ...base, state: 'waiting', stage: 'S1', stages: stages(1, 'waiting'), waits_for: 'questions', questions, runs: early },
  'project-gate': { ...base, state: 'waiting', stage: 'S3', stages: stages(3, 'waiting'), waits_for: 'gate', gate, gates_done: [{ ...decided('G0', 5), seat: 'company', seat_kind: 'engine' }], runs: early, documents: [doc('prd.md', 'דרישות'), doc('estimate.md', 'הערכה')] },
  'project-building': { ...base, state: 'active', stage: 'S6', stages: stages(6, 'active'), now: { role: 'FE', step: 'build', stage: 'S6', unit: 'u-1', since: t(28) }, gates_done: [{ ...decided('G0', 5), seat: 'company', seat_kind: 'engine' }, decided('G1', 22), decided('G2', 22)], units: [unit('building')], runs: [...early, run('r-9', 'FE', 'build', 'running', 28, { unit: 'u-1' })], documents: [doc('prd.md', 'דרישות'), doc('design.md', 'עיצוב')], usage: { runs: 9, session_share_pct: 12, budget_share_pct: 40, state: 'ok' } },
  'project-done': { ...base, state: 'live', stage: 'S11', stages: stages(9, 'todo'), gates_done: [decided('G1', 22), decided('G2', 22), decided('G3', 50), decided('G4', 50), decided('G5', 50)], units: [unit('passed', 1)], runs: early, documents: [doc('package/manual.md', 'מדריך למשתמש')], result: { kind: 'site', entry: 'index.html', version: '1.0.0', preview: true }, package: { parts: [1, 2, 3, 4, 5, 6].map((n) => ({ n, ok: true, evidence: 'docs/hallward/package/' })) } },
};
const short = (p) => ({ id: p.id, title: p.title, client: p.client, size: p.size, state: p.state, stage: p.stage, waits_for: p.waits_for, now: p.now, updated: p.updated });
const role = (code, he, en) => ({ code, title_he: he, title_en: en, purpose: 'תיאור קצר מתוך עמוד התפקיד', busy: code === 'FE' ? { project: 'p-1', step: 'build', since: t(28) } : null });
files.home = {
  projects: Object.values(files).map((p, i) => ({ ...short(p), id: `p-${i + 1}` })),
  waiting: [{ project: 'p-1', kind: 'questions' }, { project: 'p-2', kind: 'gate', gate: 'G1+G2' }],
  roles: [role('AM', 'מנהל לקוח', 'Account manager'), role('DM', 'מנהל משאבים ותפעול', 'Delivery manager'), role('PM', 'מנהל מוצר', 'Product manager'), role('FE', 'מהנדס פרונטאנד', 'Frontend engineer'), role('QA', 'מהנדס QA ובדיקות', 'QA engineer'), role('SEC', 'מהנדס אבטחה', 'Security engineer')],
  messages: [{ id: 1, project: null, who: 'douglas', text: 'שלום, אני דאגלס. מה תרצה שנבנה?', created: t(0) }],
  usage: { mode: 'plan', readable: true, session: { pct: 25, resets_at: t(300) }, week: { pct: 9, resets_at: t(5000) }, pause_pct: 90, state: 'ok' },
  settings: { language: 'he', client_name: 'לקוח לדוגמה', pause_pct: 90 },
  engine: { real: true, version: '0.4.0', process_version: '1.0', old_town: { found: true, backup: null } },
};
// What a refused request looks like, on every route.
files.refused = { refused: [{ rule: 'gate-closed', message: 'This gate was already decided.' }] };
// What the window sends.
files.requests = {
  say: { key: 'one-per-press', text: 'אני צריך עמוד קטן שמחשב טיפ', project: null },
  answers: { project: 'p-1', questions: 1, answers: [{ id: 'q1', text: 'כן, קודם טלפון' }] },
  gate: { gate: 7, decision: 'go_with_change', text: 'בלי עיגול', slip: '<from gate-slip>', signature: '<by the core>' },
  change: { project: 'p-1', text: 'להוסיף מצב כהה' }, hold: { project: 'p-1' }, resume: { project: 'p-1' },
  settings: { language: 'en', client_name: 'שם', pause_pct: 85 },
};
for (const [name, value] of Object.entries(files)) fs.writeFileSync(path.join(here, `${name}.json`), `${JSON.stringify(value, null, 2)}\n`);
