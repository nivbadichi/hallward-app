'use strict';
// The exact answer every step ends with, and the reading of it. An answer is the last fenced json
// block of what the agent wrote. Reading is strict about what the engine relies on and lets extra
// keys pass; a wrong answer is refused with a reason the agent can act on, never repaired by guess.

const LIMITS = Object.freeze({ questions: 5, units: 12, gateWords: 150, findings: 60 });
const SIZES = ['XS', 'S', 'M', 'L'];

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isText = (v) => typeof v === 'string' && v.trim() !== '';
const words = (text) => String(text ?? '').trim().split(/\s+/).filter(Boolean).length;

class Refused extends Error {}
const need = (ok, why) => { if (!ok) throw new Refused(why); };
const text = (v, name) => { need(isText(v), `"${name}" must be a non-empty text`); return v; };
const list = (v, name, { min = 0, max = Infinity } = {}) => {
  need(Array.isArray(v), `"${name}" must be a list`);
  need(v.length >= min && v.length <= max, `"${name}" must hold ${min} to ${max === Infinity ? 'any number of' : max} items`);
  return v;
};
const texts = (v, name, limits) => { list(v, name, limits).forEach((t) => text(t, name)); return v; };
const unique = (items, name) => need(new Set(items.map((i) => i.id)).size === items.length, `every id in "${name}" must be different`);

function gateText(v, required) {
  if (!required && !v.gate_text) return;
  text(v.gate_text, 'gate_text');
  need(words(v.gate_text) <= LIMITS.gateWords, `"gate_text" must be at most ${LIMITS.gateWords} words`);
}

// A path the engine will write to, inside one known folder: plain names only.
function safePath(p) {
  if (!isText(p) || p.length > 200 || /[\\:*?"<>|\u0000-\u001f]/.test(p)) return false;
  return p.split('/').every((part) => part !== '' && !part.startsWith('.') && !/[. ]$/.test(part)
    && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part));
}

function findings(v) {
  list(v.findings, 'findings', { max: LIMITS.findings });
  for (const f of v.findings) {
    need(isObject(f) && Number.isInteger(f.severity) && f.severity >= 1 && f.severity <= 4, 'every finding needs "severity" from 1 to 4');
    text(f.text, 'findings.text');
  }
}
// The agent's own "passed" is only half of it: a blocking or major finding is never a pass.
const severe = (v) => v.findings.some((f) => f.severity <= 2);

function assumptions(v) {
  list(v.assumptions, 'assumptions', { max: 30 });
  for (const a of v.assumptions) need(isObject(a) && isText(a.id) && isText(a.text) && typeof a.scope_changing === 'boolean', 'every assumption needs "id", "text" and "scope_changing"');
  unique(v.assumptions, 'assumptions');
}

function questions(v) {
  list(v.questions, 'questions', { max: LIMITS.questions });
  for (const q of v.questions) {
    need(isObject(q) && isText(q.id) && isText(q.text) && isText(q.why), 'every question needs "id", "text" and "why"');
    texts(q.options, 'questions.options', { max: 6 });
    need(q.options.length > 0 || q.free_text === true, 'a question without options must take free text');
    need(q.options.length === 0 || (Number.isInteger(q.recommended) && q.recommended >= 0 && q.recommended < q.options.length), '"recommended" must be the place of one of the options, counted from 0');
    need(typeof q.free_text === 'boolean', '"free_text" must be true or false');
  }
  unique(v.questions, 'questions');
}

const DOC = 'the whole document in markdown';
const GATE = `at most ${LIMITS.gateWords} plain words for the person: what is ready, what you recommend and one reason, the risk if any, the question`;
const doc = {
  example: { doc: DOC, summary: 'two sentences', gate_text: GATE },
  check(v) { text(v.doc, 'doc'); gateText(v, false); return v; },
};

const review = {
  example: { passed: false, findings: [{ severity: 2, text: 'what is wrong', where: 'file or section' }], summary: 'what was checked and what was found' },
  check(v) {
    need(typeof v.passed === 'boolean', '"passed" must be true or false');
    findings(v);
    text(v.summary, 'summary');
    need(v.passed || v.findings.length > 0, 'a review that did not pass must say why in "findings"');
    return { ...v, passed: v.passed && !severe(v) };
  },
};

const made = {
  example: { summary: 'what was made', files: ['tip.mjs'], handoff: 'what the next person must know' },
  check(v) {
    text(v.summary, 'summary');
    texts(v.files, 'files');
    need(typeof v.handoff === 'string', '"handoff" must be a text');
    return v;
  },
};

// The written parts of the package, 2 to 6. Part 1 is the product.
const PACKAGE_FILES = ['install.md', 'controls.md', 'manual.md', 'support.md', 'handover.md'];
function files(v, wanted) {
  list(v.files, 'files', { min: 1, max: 20 });
  for (const f of v.files) {
    need(isObject(f) && safePath(f.path) && /\.(md|txt)$/i.test(f.path), 'every file needs a plain "path" ending in .md or .txt');
    text(f.text, 'files.text');
  }
  need(new Set(v.files.map((f) => f.path.toLowerCase())).size === v.files.length, 'every path must be different');
  const missing = wanted.filter((name) => !v.files.some((f) => f.path === name));
  need(missing.length === 0, `"files" must hold ${missing.join(', ')}`);
  return v;
}

const SHAPES = {
  intake: {
    example: {
      title: 'short name', size: 'XS', playbook: 'websites', kind: 'website', summary: 'the need in one sentence',
      risk_flags: ['personal data'], known: { purpose: 'only what the person already said' }, terms: ['two or three general words'], qualified: true, reason: 'why the company takes it or not',
    },
    check(v) {
      text(v.title, 'title');
      need(SIZES.includes(v.size), `"size" must be one of ${SIZES.join(', ')}`);
      for (const key of ['playbook', 'kind', 'summary', 'reason']) text(v[key], key);
      texts(v.risk_flags, 'risk_flags');
      if (v.terms !== undefined) texts(v.terms, 'terms');
      need(isObject(v.known) && Object.values(v.known).every((t) => typeof t === 'string'), '"known" must be an object of field id to text');
      need(typeof v.qualified === 'boolean', '"qualified" must be true or false');
      return v;
    },
  },
  qualification: {
    example: { qualified: true, reason: 'why', summary: 'two sentences' },
    check(v) {
      need(typeof v.qualified === 'boolean', '"qualified" must be true or false');
      text(v.reason, 'reason');
      return v;
    },
  },
  interview: {
    example: {
      fields: { purpose: { text: 'what was understood', status: 'confirmed', from: { round: 1, item: 'q1' } } }, in_scope: ['what is included'], out_of_scope: ['what is not'],
      assumptions: [{ id: 'a1', text: 'in plain words', scope_changing: true }], intro: 'one or two sentences that open the round',
      questions: [{ id: 'q1', topic: 'users', text: 'the question', why: 'why it matters', options: ['one', 'two'], recommended: 0, free_text: true, allow_delegate: true }],
      playback: null,
    },
    check(v) {
      need(isObject(v.fields), '"fields" must be an object of field id to { text, status }');
      for (const [id, f] of Object.entries(v.fields)) need(isObject(f) && isText(f.text) && ['confirmed', 'assumed'].includes(f.status), `field "${id}" needs "text" and a "status" of confirmed or assumed`);
      texts(v.in_scope, 'in_scope');
      texts(v.out_of_scope, 'out_of_scope');
      assumptions(v);
      const value = { ...v, questions: v.questions ?? [], playback: v.playback ?? null };
      questions(value);
      need((value.questions.length > 0) !== (value.playback !== null), 'give either "questions" or "playback", and never both');
      if (value.playback === null) { text(v.intro, 'intro'); return value; }
      need(isObject(value.playback), '"playback" must be an object or null');
      list(value.playback.sections, 'playback.sections', { min: 1, max: 20 });
      for (const s of value.playback.sections) need(isObject(s) && isText(s.id) && isText(s.title) && isText(s.text), 'every section needs "id", "title" and "text"');
      return value;
    },
  },
  discovery: doc,
  research: {
    example: {
      breakdown: { capabilities: 'what it does', content: 'what it says and shows', structure: 'how it is built and moved through', visual: 'how it looks' },
      design: { summary: 'the character of the design in two sentences' }, points: [{ text: 'one thing in it', decision: 'take', why: 'the reason, for this client' }],
    },
    // The full check is cleanRecord in references.js.
    check(v) { need(isObject(v.breakdown) && Array.isArray(v.points), 'the answer needs "breakdown" and "points"'); return v; },
  },
  search: {
    example: { addresses: ['https://example.com/'] },
    check(v) { texts(v.addresses, 'addresses'); return v; },
  },
  prd: {
    example: {
      requirements: [{ id: 'R1', text: 'what the product does', priority: 'must', accept: ['what can be checked'] }], in_scope: ['what is included'],
      out_of_scope: ['what is not'], assumptions: [{ id: 'a1', text: 'in plain words', scope_changing: true }], open_questions: [], doc: DOC, gate_text: GATE,
    },
    check(v) {
      list(v.requirements, 'requirements', { min: 1, max: 80 });
      for (const r of v.requirements) {
        need(isObject(r) && isText(r.id) && isText(r.text) && ['must', 'should', 'could'].includes(r.priority), 'every requirement needs "id", "text" and a "priority" of must, should or could');
        texts(r.accept, 'requirements.accept', { min: 1 });
        if (r.refs !== undefined) texts(r.refs, 'requirements.refs');
      }
      unique(v.requirements, 'requirements');
      need(v.requirements.some((r) => r.priority === 'must'), 'at least one requirement must be a must');
      texts(v.in_scope, 'in_scope', { min: 1 });
      texts(v.out_of_scope, 'out_of_scope', { min: 1 });
      assumptions(v);
      list(v.open_questions, 'open_questions');
      text(v.doc, 'doc');
      gateText(v, false);
      return v;
    },
  },
  estimate: {
    example: { runs: 13, share_pct: 40, risks: ['one risk and what is done about it'], doc: DOC, plan: 'the project plan in markdown: the stages, what the person will be asked and when', gate_text: GATE },
    check(v) {
      need(Number.isInteger(v.runs) && v.runs > 0, '"runs" must be a whole number above 0');
      need(typeof v.share_pct === 'number' && Number.isFinite(v.share_pct) && v.share_pct >= 0, '"share_pct" must be a number');
      list(v.risks, 'risks');
      text(v.doc, 'doc');
      text(v.plan, 'plan');
      gateText(v, true);
      return v;
    },
  },
  architecture: {
    example: { units: [{ id: 'u1', title: 'short name', does: 'what it does', covers: ['R1'], files: ['tip.mjs'], accept: ['what can be checked'] }], doc: DOC },
    check(v) {
      list(v.units, 'units', { min: 1, max: LIMITS.units });
      for (const u of v.units) {
        need(isObject(u) && isText(u.id) && isText(u.title) && isText(u.does), 'every unit needs "id", "title" and "does"');
        list(u.files, 'units.files').forEach((f) => need(safePath(f), `"${f}" is not a plain path inside the project`));
        texts(u.accept, 'units.accept', { min: 1 });
        texts(u.covers, 'units.covers');
      }
      unique(v.units, 'units');
      text(v.doc, 'doc');
      return v;
    },
  },
  tests: made,
  build: made,
  manual: {
    example: { files: PACKAGE_FILES.map((path) => ({ path, text: 'the whole page' })), handoff: 'what the next person must know' },
    check(v) { return files(v, PACKAGE_FILES); },
  },
  release: {
    example: { files: ['install.md', 'handover.md'].map((path) => ({ path, text: 'the whole page, finished' })), summary: 'two sentences', gate_text: GATE },
    check(v) { gateText(v, false); return files(v, ['install.md', 'handover.md']); },
  },
  'package-check': {
    example: { passed: true, parts: [1, 2, 3, 4, 5].map((n) => ({ n, ok: true, evidence: 'what shows it' })), findings: [], gate_text: GATE },
    check(v) {
      need(typeof v.passed === 'boolean', '"passed" must be true or false');
      findings(v);
      list(v.parts, 'parts', { min: 5, max: 6 });
      for (const p of v.parts) need(isObject(p) && Number.isInteger(p.n) && p.n >= 1 && p.n <= 6 && typeof p.ok === 'boolean' && isText(p.evidence), 'every part needs "n" from 1 to 6, "ok" and "evidence"');
      need([1, 2, 3, 4, 5].every((n) => v.parts.filter((p) => p.n === n).length === 1), 'parts 1 to 5 must each appear once');
      gateText(v, true);
      // Part 6, the handing over itself, happens after the person's yes, so it is not judged here.
      const missing = v.parts.some((p) => p.n <= 5 && !p.ok);
      need(v.passed || missing || v.findings.length > 0, 'a check that did not pass must say why in "findings"');
      return { ...v, passed: v.passed && !missing && !severe(v) };
    },
  },
};

const stepOf = (step) => (typeof step === 'string' ? { id: step } : step);
// A step the handbook adds later still has a shape: a review answers like a review, the rest a document.
function shapeOf(step) {
  const s = stepOf(step);
  if (Object.hasOwn(SHAPES, s.id)) return SHAPES[s.id];
  return s.mode === 'review' || /-review$|^(qa|security|finance)$/.test(s.id) ? review : doc;
}

// The last block that opens with ```json at the start of a line. A document inside the answer may
// hold fences of its own; those sit inside a JSON string, so they never start a line.
function lastBlock(answer) {
  const lines = String(answer ?? '').split(/\r?\n/);
  const open = lines.findLastIndex((l) => /^\s{0,3}```json\s*$/i.test(l));
  if (open < 0) return null;
  const close = lines.findIndex((l, i) => i > open && /^\s{0,3}```\s*$/.test(l));
  return lines.slice(open + 1, close < 0 ? undefined : close).join('\n');
}

function readAnswer(step, answer) {
  const no = (why) => ({ ok: false, value: null, why });
  const block = lastBlock(answer);
  if (block === null) return no('the answer has no ```json block at its end');
  let value;
  try { value = JSON.parse(block); } catch (e) { return no(`the json block cannot be read: ${e.message}`); }
  if (!isObject(value)) return no('the json block must hold one object');
  try { return { ok: true, value: shapeOf(step).check(value), why: null }; } catch (e) {
    if (e instanceof Refused) return no(e.message);
    throw e;
  }
}

// A reviewer of a page may first ask the engine to look at it in a browser (page-check.js). Returns what it
// asked for, or null when the answer is not such a question. Whether the looks are sound is asked there.
function looksAsked(answer) {
  const block = lastBlock(answer);
  if (block === null) return null;
  let value;
  try { value = JSON.parse(block); } catch { return null; }
  return isObject(value) && value.look !== undefined && value.passed === undefined ? value.look : null;
}

const exampleOf = (step) => shapeOf(step).example;
const isReview = (step) => shapeOf(step) === review || stepOf(step).id === 'package-check';

module.exports = { readAnswer, looksAsked, exampleOf, isReview, safePath, words, LIMITS };
