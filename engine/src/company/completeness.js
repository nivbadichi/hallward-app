'use strict';
// When a specification is complete. Code decides this, never a prompt: the requirements gate does
// not open, and is not passed, while anything here is missing. Pure: a specification in, a list out.

const FIELDS = Object.freeze([
  { id: 'purpose', he: 'מה המטרה', en: 'The purpose' },
  { id: 'users', he: 'מי ישתמש', en: 'Who will use it' },
  { id: 'success', he: 'איך נדע שהצליח', en: 'How we will know it worked' },
  { id: 'content', he: 'תוכן וחומרים', en: 'Content and material' },
  { id: 'look', he: 'מראה ודוגמאות', en: 'Look and examples' },
  { id: 'technical', he: 'צד טכני', en: 'The technical side' },
  { id: 'constraints', he: 'מגבלות', en: 'Limits' },
  { id: 'timing', he: 'לוח זמנים', en: 'Timing' },
  { id: 'budget', he: 'תקציב', en: 'Budget' },
  { id: 'approver', he: 'מי מאשר', en: 'Who approves' },
  { id: 'out_of_scope', he: 'מה לא כלול', en: 'What is not included' },
]);
const NO_SCREEN = /automation|script|api|backend|data/i;

const isText = (v) => typeof v === 'string' && v.trim() !== '';
const listOf = (v) => (Array.isArray(v) ? v.filter((x) => x !== null && typeof x === 'object') : []);

// Every field with whether it must be filled. The technical side is the client's to fill only in
// the larger sizes; work with no screen has no look to agree on.
function specFields({ size, playbook } = {}) {
  return FIELDS.map((f) => {
    let mandatory = true;
    if (f.id === 'technical') mandatory = size === 'M' || size === 'L';
    if (f.id === 'look') mandatory = !NO_SCREEN.test(String(playbook ?? ''));
    return { id: f.id, title_he: f.he, title_en: f.en, mandatory };
  });
}
const mandatoryFields = (about) => specFields(about).filter((f) => f.mandatory).map((f) => f.id);

function completeness(spec, { language = 'he', size, playbook } = {}) {
  const he = language !== 'en';
  const missing = [];
  const add = (kind, id, inHebrew, inEnglish) => missing.push({ kind, id, text: he ? inHebrew : inEnglish });
  const given = new Map(listOf(spec?.fields).map((f) => [f.id, f]));
  const must = new Set(mandatoryFields({ size, playbook }));

  // A mandatory field that the specification does not even list is missing, not forgiven.
  const ids = [...FIELDS.map((f) => f.id), ...[...given.keys()].filter((id) => !FIELDS.some((f) => f.id === id))];
  for (const id of ids) {
    const field = given.get(id);
    const required = typeof field?.mandatory === 'boolean' ? field.mandatory : must.has(id);
    if (!required || (field && field.status !== 'empty' && isText(field.text))) continue;
    const known = FIELDS.find((f) => f.id === id);
    const title = field?.title ?? (he ? known?.he : known?.en) ?? id;
    add('field', id, `חסר: ${title}`, `Missing: ${title}`);
  }
  for (const a of listOf(spec?.assumptions)) {
    if (a.scope_changing && a.confirmed !== true) add('assumption', a.id, `לאשר: ${a.text}`, `To confirm: ${a.text}`);
  }
  const requirements = listOf(spec?.requirements);
  if (requirements.length === 0) add('requirements', 'requirements', 'עוד לא נכתבו דרישות', 'No requirements were written yet');
  for (const r of requirements) {
    if (!Array.isArray(r.accept) || !r.accept.some(isText)) add('acceptance', r.id, `חסר איך בודקים: ${r.text}`, `No way to check: ${r.text}`);
  }
  return { missing, complete: missing.length === 0 };
}

module.exports = { completeness, mandatoryFields, specFields };
