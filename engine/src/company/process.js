'use strict';
// The process of one project, compiled once and locked. What differs by size, the package parts and the
// floor come from the handbook through company.json; the order of the steps is docs/plan/company-app.md,
// sections 4, 11, 14 and 15. The orchestrator follows the lock; no prompt can change it.
//
//   compileProcess({ size, playbook, company, language, tailoring }) -> lock
//   lockHash(lock) -> sha256        verifyLock(lock, hash) -> true | false
//   floorFaults(lock) -> [words]    empty when nothing that is always kept was dropped
//
// A step: { id, role, mode, makes: [paths], reviews: <step id>|null, per_unit, repeats }.
// The step `playback` has no role: { id: 'playback', waits: 'playback' } waits for the person.
// `research` is passed over when the project has no references (`optional_when`); it runs again for each new
// link. It reads other people's text, so its mode has no tools.
// `makes` of a step in the mode "review" is written by the engine from the answer: a reviewer cannot write.
// `<unit>` in a path stands for the unit's id.
// S6 carries the whole build loop (S6 to S9), one unit at a time.

const { createHash } = require('node:crypto');
const { deepFreeze } = require('./roles');

const HALL = 'docs/hallward/';
const doc = (...names) => names.map((name) => HALL + name);
const SIZES = ['XS', 'S', 'M', 'L'];

// Who builds, by the playbook's own table of roles. A web app starts with FE; BE joins it in a later version.
const BUILDER = { websites: 'FE', 'web-apps': 'FE', 'mobile-apps': 'MOB', 'backend-apis': 'BE', 'automations-integrations': 'BE', 'data-and-ai': 'DATA' };

const LIMITS = { review_rounds: 2, attempts: 3, usage_warn: 80, usage_stop: 100, interview_max_rounds: 6, questions_per_round: 5 };
const MIN_ROUNDS = { XS: 2, S: 2, M: 3, L: 4 };

// The five written parts of the package (PKG-01). Part 1 is the product itself: the repository's main.
const PACKAGE = { 2: 'package/install.md', 3: 'package/controls.md', 4: 'package/manual.md', 5: 'package/support.md', 6: 'package/handover.md' };

// The mandatory checks. The orchestrator computes each from stored facts, never from an agent's word.
// `when` is the step without which the check could never be true; the size then does not carry it.
//
// | id                          | true when |
// |-----------------------------|-----------|
// | request-recorded            | the opening is stored word for word, with a client and a title |
// | size-set                    | size and playbook are set, and the lock was compiled for them |
// | request-allowed             | the intake (or qualification) names no refusal flag |
// | spec-complete               | completeness.js returns an empty `missing` |
// | playback-confirmed          | the last playback was confirmed, and no field changed after it |
// | prd-present                 | prd.md exists on main and is not empty |
// | prd-reviewed-by-other       | the last prd-review run passed, on the prd as it is now, in another session than the prd run |
// | open-questions-answered     | no question or open question of the specification waits for an answer |
// | estimate-present            | estimate.md exists and is not empty |
// | plan-present                | plan.md exists and is not empty |
// | process-locked              | process.lock.json on main gives the project's lock_hash |
// | cost-reviewed-by-finance    | the last finance run passed, on the estimate as it is now |
// | design-present              | design.md exists and is not empty |
// | design-reviewed-by-other    | the last design-review run passed, in another session than the design run |
// | architecture-present        | architecture.md exists and is not empty |
// | architecture-reviewed-by-other | the last architecture-review run passed, in another session than the architecture run |
// | units-planned               | units.json is valid and every must requirement is in a unit |
// | within-budget               | the project's share of use is under its budget share |
// | units-all-passed            | there is at least one unit, and every unit is passed and merged |
// | tests-green                 | the engine's own last test run on main passed, with at least one test |
// | code-reviewed-by-other      | every unit's last code review passed, in another session than its build |
// | qa-passed                   | every unit's last qa run passed |
// | security-passed             | every unit's last security run passed |
// | manual-present              | package/manual.md and package/support.md exist and are not empty (parts 4 and 5) |
// | package-checked-by-other    | the last package-check run passed, in another session than the manual run |
// | changes-decided             | no change request of the project waits for a decision |
// | acceptance-recorded         | gate G4 is decided with go or go_with_change (only where G5 is asked apart from G4) |
// | release-ready               | the last release run is done |
// | package-complete            | all six parts are there: the product on main and the five package documents, not empty |
const CHECKS = {
  'request-recorded': ['הבקשה נרשמה במילים של הלקוח', 'The request is recorded in the client\'s own words'],
  'size-set': ['הגודל וסוג הפרויקט נקבעו', 'The size and the kind of project are set'],
  'request-allowed': ['הבקשה אינה ברשימת הסירוב', 'The request is not on the refusal list'],
  'spec-complete': ['האפיון מלא ואין בו שדה חובה ריק', 'The specification is complete, with no empty mandatory field'],
  'playback-confirmed': ['הלקוח אישר שהבנו נכון', 'The client confirmed that we understood correctly'],
  'prd-present': ['מסמך הדרישות קיים', 'The requirements document exists'],
  'prd-reviewed-by-other': ['הדרישות נבדקו בידי מי שלא כתב אותן', 'The requirements were checked by someone who did not write them'],
  'open-questions-answered': ['אין שאלה פתוחה', 'No question is open'],
  'estimate-present': ['ההערכה קיימת', 'The estimate exists'],
  'plan-present': ['תכנית הפרויקט קיימת', 'The project plan exists'],
  'process-locked': ['דרך העבודה נקבעה וננעלה', 'The way of working is set and locked'],
  'cost-reviewed-by-finance': ['ההערכה נבדקה בידי הכספים', 'The estimate was checked by finance'],
  'design-present': ['העיצוב קיים', 'The design exists'],
  'design-reviewed-by-other': ['העיצוב נבדק בידי מי שלא עיצב אותו', 'The design was checked by someone who did not make it'],
  'architecture-present': ['תכנית הבנייה הטכנית קיימת', 'The technical plan exists'],
  'architecture-reviewed-by-other': ['התכנית הטכנית נבדקה בידי מי שלא כתב אותה', 'The technical plan was checked by someone who did not write it'],
  'units-planned': ['כל דרישת חובה שייכת לחלק עבודה', 'Every must requirement belongs to a piece of work'],
  'within-budget': ['העבודה בתוך התקציב שאושר', 'The work is within the approved budget'],
  'units-all-passed': ['כל חלקי העבודה הושלמו ואוחדו', 'Every piece of work passed and was joined'],
  'tests-green': ['כל הבדיקות האוטומטיות עברו', 'All automatic tests passed'],
  'code-reviewed-by-other': ['הקוד נבדק בידי מי שלא כתב אותו', 'The code was checked by someone who did not write it'],
  'qa-passed': ['בדיקת האיכות עברה', 'The quality check passed'],
  'security-passed': ['בדיקת האבטחה עברה', 'The security check passed'],
  'manual-present': ['המדריך ודף התמיכה קיימים', 'The manual and the support page exist'],
  'package-checked-by-other': ['החבילה נבדקה בידי מי שלא כתב אותה', 'The package was checked by someone who did not write it'],
  'changes-decided': ['אין בקשת שינוי שמחכה להחלטה', 'No change request waits for a decision'],
  'acceptance-recorded': ['הלקוח קיבל את הגרסה', 'The client accepted the version'],
  'release-ready': ['רשימת השחרור הושלמה', 'The release list is done'],
  'package-complete': ['כל ששת חלקי החבילה קיימים', 'All six parts of the package exist'],
};
const NEEDS_STEP = { 'cost-reviewed-by-finance': 'finance', 'design-reviewed-by-other': 'design-review', 'release-ready': 'release' };
const GATE_CHECKS = {
  G0: ['request-recorded', 'size-set', 'request-allowed'],
  G1: ['spec-complete', 'playback-confirmed', 'prd-present', 'prd-reviewed-by-other', 'open-questions-answered'],
  G2: ['estimate-present', 'plan-present', 'process-locked', 'cost-reviewed-by-finance'],
  G3: ['design-present', 'design-reviewed-by-other'],
  R1: ['architecture-present', 'architecture-reviewed-by-other', 'units-planned', 'within-budget'],
  G4: ['units-all-passed', 'tests-green', 'code-reviewed-by-other', 'qa-passed', 'security-passed', 'manual-present', 'package-checked-by-other', 'changes-decided'],
  G5: ['acceptance-recorded', 'tests-green', 'security-passed', 'release-ready', 'package-complete'],
};
const CLIENT_GATES = ['G1', 'G2', 'G3', 'G4', 'G5'];

const mandatoryFor = (covers, steps) => [...new Set(covers.flatMap((g) => GATE_CHECKS[g]))]
  .filter((id) => !NEEDS_STEP[id] || steps.has(NEEDS_STEP[id]))
  // Asked together, the acceptance is this same decision and cannot come before it.
  .filter((id) => id !== 'acceptance-recorded' || !covers.includes('G4'));

// Who checks what. The maker and the checker are never the same instance: another role, or the
// read-only reviewer of the same role in a new session.
const REVIEW_OF = {
  'prd-review': 'prd', finance: 'estimate', 'design-review': 'design', 'architecture-review': 'architecture',
  'code-review': 'build', qa: 'build', security: 'build', 'package-check': 'manual',
};
// The smallest size is the smallest process there is: no size goes below it.
const ALWAYS = ['intake', 'research', 'interview', 'playback', 'prd', 'prd-review', 'estimate', 'design', 'architecture', 'tests', 'build', 'code-review', 'qa', 'security', 'manual', 'package-check'];
const ABOVE_XS = ['qualification', 'finance', 'design-review', 'architecture-review', 'release', 'closing'];
const OWN_FLOOR = [
  { id: 'floor.spec.interview', title_he: 'ריאיון', text_he: 'בכל גודל יש ריאיון של שני סבבים לפחות' },
  { id: 'floor.spec.playback', title_he: 'בדיקה שהבנו נכון', text_he: 'בכל גודל הלקוח מאשר מה הובן לפני שנכתבות דרישות' },
  { id: 'floor.spec.complete', title_he: 'אפיון מלא', text_he: 'אישור ההיקף אינו נפתח כשחסר שדה חובה באפיון' },
];

function stagesOf({ rules, builder, full, discovery }) {
  const step = (id, role, mode, makes = [], more = {}) => ({ id, role, mode, makes: doc(...makes), reviews: null, per_unit: false, repeats: false, ...more });
  const review = (id, role, more = {}) => step(id, role, 'review', [more.per_unit ? `reviews/<unit>-${id}.md` : `reviews/${id}.md`], { reviews: REVIEW_OF[id], ...more });
  const unit = { per_unit: true };
  const when = (yes, ...steps) => (yes ? steps : []);
  return [
    { id: 'S0', steps: [step('intake', 'AM', 'write'), ...when(rules.qualified_by !== 'AM', step('qualification', rules.qualified_by, 'write'))] },
    { id: 'S1', steps: [step('research', 'UXR', 'none', [], { repeats: true, optional_when: 'no-references' }), step('interview', 'PM', 'write', [], { repeats: true }), { id: 'playback', waits: 'playback' }, ...when(discovery, step('discovery', 'PM', 'write', ['discovery.md']))] },
    { id: 'S2', steps: [step('prd', 'PM', 'write', ['prd.md']), review('prd-review', 'QA')] },
    { id: 'S3', steps: [step('estimate', 'DM', 'write', ['estimate.md', 'plan.md']), ...when(full, review('finance', 'FIN'))] },
    { id: 'S4', steps: [step('design', 'UI', 'write', ['design.md']), ...when(full, review('design-review', 'FE'))] },
    { id: 'S5', steps: [step('architecture', 'ARCH', 'write', ['architecture.md', 'units.json']), ...when(full, review('architecture-review', 'SEC'))] },
    // The acceptance tests are files of the unit, not documents.
    { id: 'S6', steps: [step('tests', 'QA', 'plan', [], unit), step('build', builder, 'build', ['handoffs/<unit>.md'], unit), review('code-review', builder, unit), review('qa', 'QA', unit), review('security', 'SEC', unit)] },
    { id: 'S10', steps: [step('manual', 'TW', 'write', Object.values(PACKAGE)), review('package-check', 'QA')] },
    // REL finishes the two pages the writer began; it has no tool that makes a new file.
    { id: 'S11', steps: when(full, step('release', 'REL', 'write', [PACKAGE[2], PACKAGE[6]])) },
    // XS closes with one line that the engine writes.
    { id: 'S14', steps: when(full, step('closing', 'DM', 'write', ['closure-report.md'])) },
  ];
}

function gatesOf({ rules, separateG3, steps }) {
  const gate = (id, covers, after) => ({
    id, covers, after_stage: after, seat: CLIENT_GATES.includes(covers[0]) ? 'client' : 'company',
    mandatory: mandatoryFor(covers, steps).map((c) => ({ id: c, text_he: CHECKS[c][0], text_en: CHECKS[c][1] })),
  });
  const joinG3 = rules.g3_with_g4 && !separateG3;
  const g3 = joinG3 ? ['G3'] : [];
  return [
    gate('G0', ['G0'], 'S0'),
    ...(rules.g1_with_g2 ? [gate('G1+G2', ['G1', 'G2'], 'S3')] : [gate('G1', ['G1'], 'S2'), gate('G2', ['G2'], 'S3')]),
    ...(joinG3 ? [] : [gate('G3', ['G3'], 'S4')]),
    ...(rules.r1 ? [gate('R1', ['R1'], 'S5')] : []),
    // The id is what the plan calls the gate; `covers` is what is decided in it, G3 included.
    ...(rules.g4_with_g5 ? [gate('G4+G5', [...g3, 'G4', 'G5'], 'S10')] : [gate('G4', [...g3, 'G4'], 'S10'), gate('G5', ['G5'], 'S11')]),
  ];
}

function mergesOf(gates) {
  const why = {
    G1: ['בפרויקט קטן ההיקף והתקציב נשאלים יחד, וכל החלטה נרשמת לבד', 'In a small project scope and budget are asked together, and each decision is recorded'],
    G3: ['העיצוב מוצג ללקוח בגרסה לבדיקה, לפני השחרור', 'The client sees the design in the version to try, before the release'],
    G4: ['בפרויקט הקטן ביותר הקבלה והשחרור נשאלים בהודעה אחת, וכל החלטה נרשמת לבד', 'In the smallest project acceptance and release are asked in one message, and each decision is recorded'],
  };
  return gates.flatMap((g) => g.covers.slice(0, -1).map((from, i) => ({ gate: from, with: g.covers[i + 1], into: g.id, reason_he: why[from][0], reason_en: why[from][1] })));
}

// What a project may change, each with a reason: ask G3 on its own, leave out the discovery document of a
// small project, and stricter limits. Everything else is refused, whoever asks.
function readTailoring(tailoring, { size, rules, limits }) {
  const refuse = (why) => { throw new Error(`This change of the process is refused: ${why}.`); };
  const { skip = [], separate = [], limits: asked = {}, ...other } = tailoring || {};
  if (Object.keys(other).length) refuse(`${Object.keys(other).join(', ')} cannot be changed`);
  for (const item of [...skip, ...separate]) if (!item || typeof item.reason !== 'string' || !item.reason.trim()) refuse('it has no reason');
  for (const { step } of skip) if (step !== 'discovery' || size !== 'S') refuse(`the step ${step} cannot be left out in size ${size}`);
  for (const { gate } of separate) if (gate !== 'G3' || !rules.g3_with_g4) refuse(`the gate ${gate} cannot be set apart in size ${size}`);
  for (const [name, value] of Object.entries(asked)) {
    if (!Object.hasOwn(limits, name)) refuse(`there is no limit ${name}`);
    const stricter = name === 'interview_min_rounds' ? value >= limits[name] && value <= limits.interview_max_rounds : value <= limits[name];
    if (!Number.isInteger(value) || value < 1 || !stricter) refuse(`the limit ${name} can only become stricter`);
  }
  const result = { ...limits, ...asked };
  if (result.interview_min_rounds > result.interview_max_rounds) refuse('the interview would have to end before it may');
  if (result.usage_warn >= result.usage_stop) refuse('the warning must come before the stop');
  return { limits: result, skipDiscovery: skip.length > 0, separateG3: separate.length > 0, record: { skip, separate, limits: asked } };
}

const stepsOf = (lock) => lock.stages.flatMap((stage) => stage.steps.map((step) => ({ ...step, stage: stage.id })));

function floorFaults(lock) {
  const faults = [];
  const steps = stepsOf(lock);
  const at = new Map(steps.map((s, i) => [s.id, i]));
  if (at.size !== steps.length) faults.push('a step appears twice');
  for (const id of [...ALWAYS, ...(lock.size === 'XS' ? [] : ABOVE_XS)]) if (!at.has(id)) faults.push(`the step ${id} is missing`);
  if (steps[at.get('research')]?.mode !== 'none') faults.push('the research has tools');
  if (!(at.get('research') < at.get('interview'))) faults.push('the research does not come before the interview');
  if (!(at.get('interview') < at.get('playback') && at.get('playback') < at.get('prd'))) faults.push('the interview, the playback and the requirements are not in this order');
  for (const s of steps) {
    if (s.id === 'playback') { if (s.waits !== 'playback') faults.push('the playback does not wait for the person'); continue; }
    if (!s.role || !s.mode) { faults.push(`the step ${s.id} has no role`); continue; }
    const of = REVIEW_OF[s.id];
    if (!of && !s.reviews) continue;
    const maker = steps[at.get(s.reviews)];
    if (s.reviews !== of || !maker || at.get(s.reviews) > at.get(s.id)) faults.push(`the step ${s.id} does not check ${of}`);
    else if (s.mode !== 'review' || (s.role === maker.role && s.mode === maker.mode)) faults.push(`the step ${s.id} is done by the maker of ${of}`);
  }
  const made = new Set(steps.flatMap((s) => s.makes || []));
  for (const part of Object.values(PACKAGE)) if (!made.has(HALL + part)) faults.push(`nobody makes ${part}`);

  const covered = lock.gates.flatMap((g) => g.covers);
  for (const id of ['G0', ...CLIENT_GATES, ...(lock.size === 'XS' ? [] : ['R1'])]) if (covered.filter((c) => c === id).length !== 1) faults.push(`the gate ${id} is not asked exactly once`);
  const order = lock.stages.map((s) => s.id);
  // The last stage whose work a gate judges: the gate cannot be asked earlier.
  const earliest = { G0: 'S0', G1: 'S2', G2: 'S3', G3: 'S4', R1: 'S5', G4: 'S10', G5: 'S10' };
  for (const g of lock.gates) {
    if (g.covers.some((c) => !earliest[c])) { faults.push(`the gate ${g.id} covers an unknown gate`); continue; }
    if (g.covers.some((c) => CLIENT_GATES.includes(c)) && g.seat !== 'client') faults.push(`the gate ${g.id} is not asked of the client`);
    if (g.covers.some((c) => order.indexOf(g.after_stage) < order.indexOf(earliest[c]))) faults.push(`the gate ${g.id} is asked too early`);
    const has = new Set(g.mandatory.map((m) => m.id));
    for (const id of mandatoryFor(g.covers, at)) if (!has.has(id)) faults.push(`the gate ${g.id} lost the check ${id}`);
  }
  for (const [name, value] of Object.entries(LIMITS)) if (!(lock.limits[name] >= 1 && lock.limits[name] <= value)) faults.push(`the limit ${name} is looser than allowed`);
  if (!(lock.limits.interview_min_rounds >= MIN_ROUNDS[lock.size])) faults.push('the interview may end too early');
  const floor = new Map(lock.floor.map((f) => [f.id, f]));
  for (const { id } of OWN_FLOOR) if (!floor.has(id)) faults.push(`the floor lost ${id}`);
  if (floor.get('floor.delivery.complete-package')?.parts?.length !== 6) faults.push('the package does not have six parts');
  return faults;
}

function compileProcess({ size, playbook, company, language = 'he', tailoring = null }) {
  if (!SIZES.includes(size) || !company.process.sizes[size]) throw new Error(`There is no size ${size}.`);
  if (!Object.hasOwn(BUILDER, playbook)) throw new Error(`There is no playbook ${playbook}.`);
  if (!['he', 'en'].includes(language)) throw new Error(`There is no language ${language}.`);
  const rules = company.process.sizes[size];
  const chosen = readTailoring(tailoring, { size, rules, limits: { ...LIMITS, interview_min_rounds: MIN_ROUNDS[size] } });
  const stages = stagesOf({ rules, builder: BUILDER[playbook], full: size !== 'XS', discovery: rules.discovery && !chosen.skipDiscovery });
  const steps = new Set(stages.flatMap((s) => s.steps.map((x) => x.id)));
  const gates = gatesOf({ rules, separateG3: chosen.separateG3, steps });
  const lock = {
    lock_version: 1, size, playbook, language,
    process_version: company.process.version, company_version: company.version, company_sha256: lockHash(company),
    stages, gates, merges: mergesOf(gates), limits: chosen.limits, tailoring: chosen.record,
    floor: [
      ...company.process.floor, ...OWN_FLOOR,
      { id: 'floor.delivery.complete-package', title_he: 'חבילה שלמה', text_he: 'מסירה גמורה רק כשכל ששת החלקים קיימים', parts: company.process.package_parts.map((p) => ({ ...p, path: PACKAGE[p.n] ? HALL + PACKAGE[p.n] : null })) },
    ],
  };
  const faults = [...floorFaults(lock), ...roleFaults(lock, company)];
  if (faults.length) throw new Error(`The process breaks what is always kept: ${faults.join('; ')}.`);
  // A plain copy, so nothing in the lock is shared with the roles file.
  return deepFreeze(JSON.parse(JSON.stringify(lock)));
}

// Every step has a role that can do it, and a document is begun by a role that can make a new file.
function roleFaults(lock, company) {
  const faults = [];
  const made = new Set();
  for (const s of stepsOf(lock).filter((x) => !x.waits)) {
    const mode = company.roles[s.role]?.modes[s.mode];
    if (!mode) { faults.push(`the role ${s.role} has no mode ${s.mode}`); continue; }
    if (s.mode !== 'review') for (const file of s.makes) if (!made.has(file) && !mode.tools.includes('Write')) faults.push(`${s.role} cannot begin ${file}`);
    s.makes.forEach((file) => made.add(file));
  }
  return faults;
}

// The same words for the same content, whatever order the keys were written in.
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  const text = JSON.stringify(value);
  if (text === undefined) throw new Error('A lock holds only plain values.');
  return text;
}
const lockHash = (lock) => createHash('sha256').update(canonical(lock)).digest('hex');
const verifyLock = (lock, hash) => { try { return lockHash(lock) === hash; } catch { return false; } };

module.exports = { compileProcess, lockHash, verifyLock, floorFaults, CHECKS };
