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

// ---- Opening a project and understanding it (plan section 14). The person's words are kept word for word.
const opening = {
  kind: 'website', // website | web-app | automation | mobile | data | not-sure
  need: 'אני צריך עמוד קטן שמחשב כמה טיפ לשלם ומחלק בין סועדים', who_for: 'המלצרים והסועדים במסעדה', have: 'יש לוגו', deadline: 'אין',
  links: ['https://example.com'], files: [{ name: 'logo.png', path: 'docs/hallward/intake/files/logo.png', bytes: 2048 }],
};
// A field of the specification. status: empty | assumed | confirmed. `why_missing` is said to the person when it is empty.
const FIELDS = [['purpose', 'מה המטרה', 1], ['users', 'מי ישתמש', 1], ['success', 'איך נדע שהצליח', 1], ['content', 'תוכן וחומרים', 1], ['look', 'מראה ודוגמאות', 1], ['technical', 'צד טכני', 0], ['constraints', 'מגבלות', 1], ['timing', 'לוח זמנים', 1], ['budget', 'תקציב', 1], ['approver', 'מי מאשר', 1], ['out_of_scope', 'מה לא כלול', 1]];
// filled: how many fields are known. complete only when nothing is missing.
function spec(filled, requirements = []) {
  const fields = FIELDS.map(([id, title, m], i) => ({ id, title, mandatory: Boolean(m), status: i < filled ? (id === 'look' && filled < 11 ? 'assumed' : 'confirmed') : 'empty', text: i < filled ? 'מה שהובן, במילים פשוטות' : '', from: i < filled ? { round: 1, item: 'q1' } : null }));
  const missing = [...fields.filter((f) => f.mandatory && f.status === 'empty').map((f) => ({ kind: 'field', id: f.id, text: `חסר: ${f.title}` })), ...(requirements.length ? [] : [{ kind: 'requirements', id: 'requirements', text: 'עוד לא נכתבו דרישות' }])];
  return { version: filled ? 1 : 0, fields, requirements, in_scope: filled ? ['חישוב וחלוקה'] : [], out_of_scope: filled > 10 ? ['תשלום'] : [], assumptions: filled ? [{ id: 'a1', text: 'העמוד בעברית בלבד', scope_changing: true, confirmed: filled > 10 }] : [], open_questions: [], missing, complete: missing.length === 0 };
}
// Sites read before the questions (plan section 15). origin: client | search. status: queued | reading | read | partly | failed.
// look_from: null | code | screen. look_seen is true only when pictures of the page were looked at.
// design.values: what the page's own code says; from: code (read as written) | inferred.
// decision: take | change | drop. A point the person corrected keeps their words in `correction`.
const reference = (id, url, status, extra = {}) => ({ id, url, origin: 'client', status, reason: null, read_at: null, pages: [], look_seen: false, look_from: null, design: null, breakdown: null, points: [], ...extra });
const references = [
  reference('ref-1', 'https://example.com', 'read', { read_at: t(5), pages: [{ url: 'https://example.com/', title: 'דף הבית', ok: true, reason: null }], breakdown: { capabilities: 'חישוב מיידי בזמן הקלדה', content: 'עמוד אחד, מעט טקסט', structure: 'סכום, אחוז, תוצאה', visual: 'רקע בהיר, צבע הדגשה אחד, כותרות גדולות ומעט תנועה' }, look_from: 'code', design: { summary: 'עיצוב שקט, עם צבע אחד שמוביל לפעולה', values: [{ kind: 'colour', name: 'הדגשה', value: '#1457d9', from: 'code', where: 'main.css' }, { kind: 'type', name: 'כותרת ראשית', value: '48px / 1.1 / 700', from: 'code', where: 'main.css' }, { kind: 'motion', name: 'כניסת תוצאה', value: '200ms ease-out', from: 'code', where: 'main.css' }, { kind: 'layout', name: 'רוחב תוכן', value: '960px', from: 'inferred', where: 'main.css' }], shots: [] }, points: [{ id: 'p1', text: 'התוצאה מתעדכנת בלי כפתור', decision: 'take', why: 'חוסך צעד לסועד', correction: null }, { id: 'p2', text: 'הרשמה לפני שימוש', decision: 'drop', why: 'לא נחוץ לחישוב קצר', correction: null }] }),
  reference('ref-2', 'https://missing.example', 'failed', { read_at: t(5), reason: 'האתר לא ענה' }),
];
const REQ = [{ id: 'R1', text: 'הסועד מזין סכום ורואה כמה כל אחד משלם', priority: 'must', refs: ['ref-1/p1'], accept: ['100 שקלים, 10 אחוז, 2 סועדים: כל אחד משלם 55'] }];
// Where the person is. All five are always filled, in plain words.
const journey = (step, now, why, next, gets) => ({ step, steps: ['open', 'interview', 'playback', 'requirements', 'approval', 'build', 'accept', 'deliver'], now, why, next, gets });

const base = {
  id: 'p-1', title: 'מחשבון טיפים', client: { id: 'c-1', name: 'לקוח לדוגמה' }, language: 'he',
  request: 'אני צריך עמוד קטן שמחשב כמה טיפ לשלם ומחלק בין סועדים', size: 'XS', playbook: 'websites',
  hold_reason: null, created: t(0), updated: t(30), lock_hash: 'a'.repeat(64),
  waits_for: null, now: null, opening, interview: { rounds: [] }, playback: null, spec: spec(0), references: [], journey: null, questions: null, gate: null, gates_done: [], units: [], runs: [], documents: [], messages: [], changes: [],
  usage: { runs: 0, session_share_pct: 0, budget_share_pct: 40, state: 'ok' }, result: null, package: null,
};
// waits_for also: interview | playback.
// state: active | waiting | held | live | closed | rejected.  waits_for: null | questions | gate | usage | capacity | owner
// now: null | { role, step, stage, unit, since }

const items = [
    { id: 'q1', text: 'האם העמוד צריך לעבוד גם בטלפון?', why: 'זה קובע איך בונים את המסך.', options: ['כן, קודם טלפון', 'רק מחשב'], recommended: 0, free_text: true },
    { id: 'q2', text: 'אילו אחוזי טיפ להציע?', why: 'אלה הכפתורים הראשיים.', options: ['10, 12, 15', '12, 15, 18'], recommended: 1, free_text: true, topic: 'users', allow_delegate: true },
];
// A round of the interview: at most five items. answer: null | { choice, text, delegated, answered }. delegated = "I don't know, recommend".
const round = (n, answered) => ({ id: n, n, status: answered ? 'answered' : 'open', intro: 'נתחיל במי ישתמש בעמוד ובמה חשוב לו.', items: items.map((q, i) => ({ topic: 'content', allow_delegate: true, ref: i === 0 ? 'ref-1' : null, ...q, answer: answered ? { choice: i, text: '', delegated: i === 1, answered: t(8) } : null })), asked: t(6), answered: answered ? t(8) : null });
const playback = (status) => ({ n: 1, status, sections: [{ id: 'purpose', title: 'מה המטרה', text: 'עמוד אחד שמחשב טיפ ומחלק את החשבון.' }, { id: 'out_of_scope', title: 'מה לא כלול', text: 'תשלום דרך העמוד.' }], assumptions: [{ id: 'a1', text: 'העמוד בעברית בלבד', scope_changing: true, confirmed: status === 'confirmed' }], correction: null, asked: t(12), answered: status === 'open' ? null : t(14) });
// A bundled question in the middle of the work (a review that failed twice, for example).
const questions = { id: 1, stage: 'S6', items };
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
  'project-interview': { ...base, references, state: 'waiting', stage: 'S1', stages: stages(1, 'waiting'), waits_for: 'interview', interview: { rounds: [round(1, true), round(2, false)] }, spec: spec(5), journey: journey('interview', 'סבב שאלות שני', 'חסר לנו מי מאשר ומה לא כלול', 'נחזור עליך עם מה שהבנו', 'סיכום במילים פשוטות שאפשר לתקן'), runs: early },
  'project-playback': { ...base, references, state: 'waiting', stage: 'S1', stages: stages(1, 'waiting'), waits_for: 'playback', interview: { rounds: [round(1, true), round(2, true)] }, playback: playback('open'), spec: { ...spec(11), assumptions: [{ id: 'a1', text: 'העמוד בעברית בלבד', scope_changing: true, confirmed: false }], missing: [{ kind: 'assumption', id: 'a1', text: 'לאשר: העמוד בעברית בלבד' }, { kind: 'requirements', id: 'requirements', text: 'עוד לא נכתבו דרישות' }] }, journey: journey('playback', 'בדיקה שהבנו נכון', 'טעות כאן עולה הרבה יותר אחרי שבונים', 'כתיבת הדרישות', 'מסמך דרישות מלא'), runs: early },
  'project-questions': { ...base, references, interview: { rounds: [round(1, true), round(2, true)] }, playback: playback('confirmed'), spec: spec(11, REQ), journey: journey('build', 'השלב הנוכחי', 'הסיבה', 'מה הלאה', 'מה תקבל'), state: 'waiting', stage: 'S6', stages: stages(6, 'waiting'), waits_for: 'questions', questions, runs: early },
  'project-gate': { ...base, references, interview: { rounds: [round(1, true), round(2, true)] }, playback: playback('confirmed'), spec: spec(11, REQ), journey: journey('approval', 'השלב הנוכחי', 'הסיבה', 'מה הלאה', 'מה תקבל'), state: 'waiting', stage: 'S3', stages: stages(3, 'waiting'), waits_for: 'gate', gate, gates_done: [{ ...decided('G0', 5), seat: 'company', seat_kind: 'engine' }], runs: early, documents: [doc('prd.md', 'דרישות'), doc('estimate.md', 'הערכה')] },
  'project-building': { ...base, references, interview: { rounds: [round(1, true), round(2, true)] }, playback: playback('confirmed'), spec: spec(11, REQ), journey: journey('build', 'השלב הנוכחי', 'הסיבה', 'מה הלאה', 'מה תקבל'), state: 'active', stage: 'S6', stages: stages(6, 'active'), now: { role: 'FE', step: 'build', stage: 'S6', unit: 'u-1', since: t(28) }, gates_done: [{ ...decided('G0', 5), seat: 'company', seat_kind: 'engine' }, decided('G1', 22), decided('G2', 22)], units: [unit('building')], runs: [...early, run('r-9', 'FE', 'build', 'running', 28, { unit: 'u-1' })], documents: [doc('prd.md', 'דרישות'), doc('design.md', 'עיצוב')], usage: { runs: 9, session_share_pct: 12, budget_share_pct: 40, state: 'ok' } },
  'project-done': { ...base, references, interview: { rounds: [round(1, true), round(2, true)] }, playback: playback('confirmed'), spec: spec(11, REQ), journey: journey('deliver', 'השלב הנוכחי', 'הסיבה', 'מה הלאה', 'מה תקבל'), state: 'live', stage: 'S11', stages: stages(9, 'todo'), gates_done: [decided('G1', 22), decided('G2', 22), decided('G3', 50), decided('G4', 50), decided('G5', 50)], units: [unit('passed', 1)], runs: early, documents: [doc('package/manual.md', 'מדריך למשתמש')], result: { kind: 'site', entry: 'index.html', version: '1.0.0', preview: true }, package: { parts: [1, 2, 3, 4, 5, 6].map((n) => ({ n, ok: true, evidence: 'docs/hallward/package/' })) } },
};
const short = (p) => ({ id: p.id, title: p.title, client: p.client, size: p.size, state: p.state, stage: p.stage, waits_for: p.waits_for, now: p.now, updated: p.updated });
const role = (code, he, en) => ({ code, title_he: he, title_en: en, purpose: 'תיאור קצר מתוך עמוד התפקיד', busy: code === 'FE' ? { project: 'p-1', step: 'build', since: t(28) } : null });
files.home = {
  projects: Object.values(files).map((p, i) => ({ ...short(p), id: `p-${i + 1}` })),
  waiting: [{ project: 'p-1', kind: 'interview' }, { project: 'p-2', kind: 'playback' }, { project: 'p-4', kind: 'gate', gate: 'G1+G2' }],
  roles: [role('AM', 'מנהל לקוח', 'Account manager'), role('DM', 'מנהל משאבים ותפעול', 'Delivery manager'), role('PM', 'מנהל מוצר', 'Product manager'), role('FE', 'מהנדס פרונטאנד', 'Frontend engineer'), role('QA', 'מהנדס QA ובדיקות', 'QA engineer'), role('SEC', 'מהנדס אבטחה', 'Security engineer')],
  messages: [{ id: 1, project: null, who: 'douglas', text: 'שלום, אני דאגלס. כשתרצה, נפתח פרויקט ואלווה אותך שלב אחר שלב.', created: t(0) }],
  usage: { mode: 'plan', readable: true, session: { pct: 25, resets_at: t(300) }, week: { pct: 9, resets_at: t(5000) }, pause_pct: 90, state: 'ok' },
  settings: { language: 'he', client_name: 'לקוח לדוגמה', pause_pct: 90 },
  engine: { real: true, version: '0.4.0', process_version: '1.0', old_town: { found: true, backup: null } },
};
// What a refused request looks like, on every route.
files.refused = { refused: [{ rule: 'gate-closed', message: 'This gate was already decided.' }] };
// change-answer with preview: true changes nothing and says what would change; false does it.
files.effect = { effect: { fields: ['users', 'look'], reopens: 'playback', text: 'נעדכן שני חלקים באפיון ונחזור אליך לאישור שהבנו נכון.' }, changed: false };
// What the window sends.
files.requests = {
  open: { key: 'one-per-press', kind: 'website', need: 'מילים של הלקוח, קצר או ארוך', who_for: '', have: '', deadline: '', links: [], files: [{ name: 'logo.png', base64: 'AAAA' }] },
  round: { project: 'p-1', round: 2, answers: [{ id: 'q1', choice: 0, text: '', delegated: false }, { id: 'q2', choice: null, text: '', delegated: true }] },
  'change-answer': { project: 'p-1', round: 1, id: 'q1', choice: 1, text: '', delegated: false, preview: true },
  'add-link': { project: 'p-1', url: 'https://example.com' },
  'correct-reference': { project: 'p-1', reference: 'ref-1', point: 'p1', decision: 'drop', text: 'דווקא עדיף כפתור' },
  playback: { project: 'p-2', n: 1, decision: 'correct', text: 'גם לאנגלית' },
  say: { key: 'one-per-press', text: 'שאלה בתוך פרויקט קיים', project: 'p-1' },
  answers: { project: 'p-3', questions: 1, answers: [{ id: 'q1', text: 'כן, קודם טלפון' }] },
  gate: { gate: 7, decision: 'go_with_change', text: 'בלי עיגול', slip: '<from gate-slip>', signature: '<by the core>' },
  change: { project: 'p-1', text: 'להוסיף מצב כהה' }, hold: { project: 'p-1' }, resume: { project: 'p-1' },
  settings: { language: 'en', client_name: 'שם', pause_pct: 85 },
};
for (const [name, value] of Object.entries(files)) fs.writeFileSync(path.join(here, `${name}.json`), `${JSON.stringify(value, null, 2)}\n`);
