'use strict';
// What a project does next. Pure: the facts of one project in, one action out. The engine decides the
// order, who reviews, what waits for a person and when to stop; no prompt has a say in any of it.
//
// There is no stored cursor. The place of a project is read from its history: walking the process
// lock from the start, a step stands only when it has a finished run later than the step before it.
// So a maker that runs again makes every review, estimate and gate after it due again, with no
// special case, and a program killed at any moment finds its place by reading the records.
//
//   next(facts, { usage }) ->
//     { do: 'run', step, role, mode, stage, unit, attempt, feedback }
//     { do: 'engine', act, stage, ... }     acts are listed in orchestrator.js
//     { do: 'wait', why, stage }            questions | interview | playback | gate | usage | held | running | lock | order
//                                           lock and order mean the records break a rule: a person must look
//     { do: 'done' }
//
// The orchestrator adds to the store's facts: `lock`, `lockHash` (the hash of the lock as it is kept
// now) and, for the gates, `docs` (path below docs/hallward -> text), `docLockHash` and `product`
// (whether main holds something to open).

const { completeness } = require('./completeness');

const ROUNDS = Object.freeze({ XS: 2, S: 2, M: 3, L: 4 });
const MAX_ROUNDS = 6;
const DEFAULTS = Object.freeze({ review_rounds: 2, attempts: 3, usage_stop: 100 });
// A run the engine itself ended, or that met the plan's limit, says nothing about the work.
const NOT_A_FAILURE = /^(stopped|usage-limit)/;
const GATE_MAKER = { G0: 'intake', G1: 'prd', G2: 'estimate', G3: 'design', R1: 'architecture' };

const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
const listOf = (v) => (Array.isArray(v) ? v : []);

// One reading of the store's facts, with every run given its place in the order of starting.
// Times are never compared: two things can happen in the same millisecond.
function normal(facts) {
  const runs = listOf(facts.runs).map((r, i) => ({ ...r, rank: i + 1, unit: r.unit ?? r.unit_id ?? null, result: parse(r.result ?? r.result_json) ?? {} }));
  return {
    ...facts,
    runs,
    units: listOf(facts.units).map((u) => ({ ...u, spec: parse(u.spec ?? u.spec_json) ?? {} })),
    gates: listOf(facts.gates),
    questions: listOf(facts.questions).map((q) => ({ ...q, items: parse(q.items ?? q.items_json) ?? [], answers: parse(q.answers ?? q.answers_json) ?? [] })),
    rounds: listOf(facts.interview?.rounds),
    limits: { ...DEFAULTS, ...facts.lock?.limits },
    normal: true,
  };
}

// The lock as one line of things to pass: steps, the build loop, and gates after their stage. Steps
// repeated for every unit stand together as one loop. The playback belongs to the interview.
function lineOf(lock) {
  const line = [];
  for (const stage of lock.stages) {
    for (const given of listOf(stage.steps).filter((s) => !s.waits && s.id !== 'research')) {
      const step = { ...given, stage: stage.id };
      const loop = line.find((i) => i.kind === 'units');
      if (step.per_unit && loop) loop.steps.push(step);
      else if (step.per_unit) line.push({ kind: 'units', stage: stage.id, steps: [step] });
      else line.push({ kind: step.id === 'interview' ? 'interview' : 'step', stage: stage.id, step });
    }
    for (const gate of listOf(lock.gates).filter((g) => g.after_stage === stage.id)) line.push({ kind: 'gate', stage: stage.id, gate });
  }
  return line;
}

const lastDone = (f, step, unit = null) => f.runs.findLast((r) => r.step === step && r.unit === unit && r.status === 'done');
const covers = (gate) => (gate.covers?.length ? gate.covers : String(gate.gate ?? gate.id).split('+'));
const engineSeat = (gate) => gate.seat === 'company' || covers(gate).every((g) => g === 'G0' || g === 'R1');

// ---- Questions the engine asks when work is stuck. The id of the item names the run it is about.
const topicOf = (kind, run) => `${kind}-${run.id}`;
const AGAIN = { he: 'לנסות שוב', en: 'Try again' };
const NOW = { he: 'להכניס עכשיו', en: 'Add it now' };
const LATER = { he: 'להשאיר לפעם אחרת', en: 'Leave it for another time' };
const HOLD = { he: 'להשהות את הפרויקט', en: 'Put the project on hold' };

// Where the question about one run stands: none, open, hold (chosen and not carried out yet) or
// again, with the person's own words when they gave any.
function stuck(f, kind, run) {
  const id = topicOf(kind, run);
  const row = f.questions.findLast((q) => q.status !== 'withdrawn' && q.items.some((i) => i.id === id));
  if (!row) return { at: 'none', id };
  if (row.status !== 'answered') return { at: 'open', id };
  const given = row.answers.find((a) => a.id === id);
  const words = String(given?.text ?? '').trim();
  const hold = words === HOLD.he || words === HOLD.en || (!words && given?.choice === 1);
  // Holding marks the project with this id. A project that carries the mark and runs was resumed.
  if (hold) return { at: f.project.step === `held:${id}` ? 'again' : 'hold', id, words: '' };
  return { at: 'again', id, words: words === AGAIN.he || words === AGAIN.en ? '' : words };
}

function ask(f, kind, run, stage, about) {
  const s = stuck(f, kind, run);
  if (s.at === 'open') return { do: 'wait', why: 'questions', stage };
  if (s.at === 'hold') return { do: 'engine', act: 'hold', stage, mark: `held:${s.id}`, reason: about.kind };
  if (s.at === 'none') return { do: 'engine', act: 'ask', stage, id: s.id, about };
  return null;
}
const answeredAgain = (f, kind, runs) => runs.findLast((r) => stuck(f, kind, r).at === 'again');

// ---- Running one step
function start(f, step, { unit = null, feedback = [] } = {}) {
  const mine = f.runs.filter((r) => r.step === step.id && r.unit === (unit?.id ?? null));
  const since = Math.max(0, mine.findLast((r) => r.status === 'done')?.rank ?? 0, answeredAgain(f, 'retry', mine)?.rank ?? 0);
  const failed = mine.filter((r) => ['failed', 'interrupted'].includes(r.status) && !NOT_A_FAILURE.test(r.error ?? '') && r.rank > since);
  if (failed.length >= f.limits.attempts) {
    const question = ask(f, 'retry', failed.at(-1), step.stage, { kind: 'attempts', step: step.id, unit: unit?.title ?? null, findings: [failed.at(-1).error].filter(Boolean) });
    if (question) return question;
  }
  const said = answeredAgain(f, 'retry', mine);
  const more = said && said.rank === since ? [{ from: 'person', text: stuck(f, 'retry', said).words }] : [];
  if (failed.length) more.push({ from: 'engine', text: failed.at(-1).error ?? 'the run before this one was cut off' });
  return {
    do: 'run', step: step.id, role: step.role, mode: step.mode, stage: step.stage, unit: unit?.id ?? null,
    attempt: failed.length + 1, feedback: [...feedback, ...more].filter((x) => x.text || x.findings?.length),
  };
}

const makerOf = (steps, step) => {
  if (typeof step.reviews === 'string') return steps.find((s) => s.id === step.reviews) ?? null;
  const before = steps.slice(0, steps.findIndex((s) => s.id === step.id));
  return before.findLast((s) => s.mode !== 'review') ?? null;
};
const judges = (step) => step.mode === 'review' || Boolean(step.reviews);
const redTests = (run) => run.result.tests?.ok === false && run.result.passed === undefined;

// Work that did not pass goes back to its maker with what was found, a set number of times; then the
// person is asked once, with everything together.
function back(f, maker, bad, from, unit) {
  // A pass closes the count: work sent back later, by a gate, starts a count of its own.
  const base = Math.max(from, f.runs.findLast((r) => r.step === bad.step && r.unit === (unit?.id ?? null) && r.result.passed === true)?.rank ?? 0);
  const all = f.runs.filter((r) => r.unit === (unit?.id ?? null) && r.status === 'done' && r.rank > base && (r.result.passed === false || redTests(r)) && (r.step === maker.id || r.step === bad.step || unit));
  const said = answeredAgain(f, 'retry', all);
  const count = all.filter((r) => r.rank > (said?.rank ?? 0)).length;
  const findings = listOf(bad.result.findings);
  if (count > f.limits.review_rounds) {
    const question = ask(f, 'retry', bad, maker.stage, { kind: 'rounds', step: maker.id, unit: unit?.title ?? null, findings: findings.map((x) => x.text) });
    if (question) return question;
  }
  const feedback = [{ from: bad.step, findings, text: redTests(bad) ? `The acceptance tests did not pass:\n${bad.result.tests.output ?? ''}` : bad.result.summary ?? '' }];
  if (said && said.rank === bad.rank) feedback.push({ from: 'person', text: stuck(f, 'retry', said).words });
  return { ...start(f, maker, { unit, feedback }), rounds: count };
}

// Walks steps that stand in a row. Returns { action } for the first thing due, or { floor }: the
// place of the last run that stands.
function chain(f, steps, from, unit, feedbackFor = () => []) {
  let floor = from;
  for (const step of steps) {
    const maker = judges(step) ? makerOf(steps, step) : null;
    const run = lastDone(f, step.id, unit?.id ?? null);
    if (!run || run.rank <= floor) {
      const made = maker && lastDone(f, maker.id, unit?.id ?? null);
      // Nobody reviews their own work, whatever the lock or the records say.
      if (maker && (sameHands(step, maker) || (made && sameHands(step, made)))) return { action: { do: 'wait', why: 'order', stage: step.stage, detail: `${step.id} would be reviewed by its maker` } };
      return { action: start(f, step, { unit, feedback: feedbackFor(step) }) };
    }
    if (redTests(run)) return { action: back(f, step, run, from, unit) };
    if (maker && run.result.passed !== true) return { action: back(f, maker, run, from, unit) };
    floor = run.rank;
  }
  return { floor };
}
const sameHands = (a, b) => a.role === b.role && (a.mode === b.mode || !(a.mode === 'review'));

// ---- The sites given as examples, before the questions
// A site is read and studied in one run (the engine reads it, a role without tools studies it). What
// cannot be read is saved with its reason and holds nothing up. Nothing is read once the scope is
// approved, while a person is being asked, or where the engine was not given a reader.
const RESEARCH = { id: 'research', role: 'UXR', mode: 'none', stage: 'S1' };
const SEARCH = { id: 'search', role: 'UXR', mode: 'search', stage: 'S1' };
const isStudied = (r) => r.status === 'failed' || Boolean(r.breakdown);
// One bad answer about a site is tried again, a second is not. The error of the run begins with the site's id.
const triesOf = (f, ref) => f.runs.filter((r) => r.step === 'research' && r.status === 'failed' && String(r.error).startsWith(`${ref}: `));

function examples(f) {
  if (!f.web || wentThrough(f, 'G2')) return null;
  const asking = f.rounds.some((r) => r.status === 'open') || f.playback?.status === 'open' || f.gates.some((g) => g.status === 'open') || f.questions.some((q) => q.status === 'open');
  if (asking) return null;
  const sites = listOf(f.references);
  const site = sites.find((r) => !isStudied(r));
  const run = (step, more) => ({ do: 'run', step: step.id, role: step.role, mode: step.mode, stage: step.stage, unit: null, attempt: 1, feedback: [], ...more });
  if (site) {
    const tries = triesOf(f, site.id);
    return run(RESEARCH, { reference: site.id, attempt: tries.length + 1, feedback: tries.length ? [{ from: 'engine', text: tries.at(-1).error }] : [] });
  }
  // One search for a project, before the first question, and only when no example of the client's could be read.
  const terms = listOf(lastDone(f, 'intake')?.result.terms);
  const searched = f.runs.filter((r) => r.step === 'search');
  if (terms.length && !lastDone(f, 'interview') && !sites.some((r) => r.breakdown) && searched.length < 2 && searched.every((r) => r.status === 'interrupted')) return run(SEARCH, { terms });
  return null;
}

// ---- The interview
// The engine reads each finished interview run once and writes its verdict into the run's result
// (interviewVerdict), with the number of the round or playback it must become. A round or playback
// that already exists is never made twice.
function interview(f, step, floor) {
  const playback = f.playback ?? null;
  const last = lastDone(f, 'interview');
  const wait = (why) => ({ action: { do: 'wait', why, stage: step.stage } });
  const example = examples(f);
  if (example) return { action: example };
  if (f.rounds.some((r) => r.status === 'open')) return wait('interview');
  if (playback?.status === 'open') return wait('playback');
  // What was learned of a site after the last interview is brought into the interview.
  const learned = f.web && !wentThrough(f, 'G2') && last && f.runs.some((r) => r.step === 'research' && r.status !== 'failed' && r.rank > last.rank);
  const verdict = last && last.rank > floor && !learned ? last.result.verdict : null;
  if (verdict?.is === 'ask' && f.rounds.length < verdict.n) return { action: { do: 'engine', act: 'ask-round', stage: step.stage, run: last.id } };
  if (verdict?.is === 'playback' && (playback?.n ?? 0) < verdict.n) return { action: { do: 'engine', act: 'offer-playback', stage: step.stage, run: last.id } };
  const gaps = completeness(f.spec, about(f)).missing.filter((m) => m.kind === 'field');
  if (last && last.rank > floor && !learned && playback?.status === 'confirmed' && gaps.length === 0) return { floor: last.rank };
  const feedback = [];
  if (verdict?.is === 'again') feedback.push({ from: 'engine', text: verdict.why });
  if (playback?.correction && playback.status !== 'confirmed') feedback.push({ from: 'person', text: playback.correction });
  return { action: start(f, step, { feedback }) };
}
const about = (f) => ({ language: f.project.language, size: f.project.size, playbook: f.project.playbook });
const plain = (t) => String(t ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// What an answer of the interview becomes: another round, a playback, or the same step again with what
// is missing. Pure; `spec` is the specification with this answer already merged into it.
function interviewVerdict(facts, value, spec) {
  const f = normal(facts);
  const he = f.project.language !== 'en';
  const least = f.lock?.limits?.interview_min_rounds ?? ROUNDS[f.project.size] ?? ROUNDS.L;
  const most = f.lock?.limits?.interview_max_rounds ?? MAX_ROUNDS;
  const asked = f.rounds.length;
  const missing = completeness(spec, about(f)).missing.filter((m) => m.kind === 'field');
  const n = asked + 1;
  const seen = new Set(f.rounds.flatMap((r) => r.items).filter((i) => i.answer).map((i) => plain(i.text)));
  const gapItems = missing.slice(0, 5).map((m) => ({
    id: `gap-${m.id}`, topic: m.id, text: he ? `נשאר לנו דבר אחד לברר: ${title(spec, m)}. מה נכון לך?` : `One thing is still open: ${title(spec, m)}. What is right for you?`,
    why: he ? 'בלי זה אי אפשר לסכם נכון מה בונים.' : 'Without it we cannot sum up rightly what to build.', options: [], recommended: null, free_text: true, allow_delegate: true,
  }));
  const intro = he ? 'כמעט סיימנו, ונשארו כמה פרטים.' : 'Almost done. A few details are left.';

  // The rounds are used up: what is still open is shown as an assumption the person confirms or corrects.
  if (asked >= most) return { is: 'playback', n: (f.playback?.n ?? 0) + 1, assume: missing.map((m) => ({ id: m.id, title: title(spec, m) })) };
  // The last round belongs to the engine when something is still missing.
  if (n >= most && missing.length) return { is: 'ask', n, intro, items: gapItems };

  const fresh = value.questions.filter((q) => !seen.has(plain(q.text)));
  if (fresh.length) return { is: 'ask', n, intro: value.intro, items: fresh.map((q) => ({ topic: q.topic ?? 'other', allow_delegate: true, ...q })) };

  const why = [];
  if (value.questions.length) why.push('Every question you asked was already answered. Do not ask it again.');
  if (asked < least) why.push(`At least ${least} rounds of questions are needed before the playback, and ${asked} were held. Ask the next round.`);
  if (missing.length) why.push(`The playback cannot be offered while these fields are empty: ${missing.map((m) => m.id).join(', ')}. Fill them from what is known, or ask about them.`);
  if (!why.length && value.playback) return { is: 'playback', n: (f.playback?.n ?? 0) + 1 };
  if (!why.length) why.push('Nothing is missing. Give the playback.');

  // An agent that keeps missing the point does not hold the person up: the engine asks plainly.
  const lately = [];
  for (const r of f.runs.filter((x) => x.step === 'interview' && x.status === 'done').reverse()) { if (r.result.verdict?.is !== 'again') break; lately.push(r); }
  if (lately.length >= 2) {
    if (missing.length) return { is: 'ask', n, intro, items: gapItems };
    if (asked < least) return { is: 'ask', n, intro, items: [{ id: `more-${n}`, topic: 'other', text: he ? 'יש עוד משהו שחשוב לך שנדע לפני שנסכם?' : 'Is there anything else we should know before we sum up?', why: he ? 'קל יותר לשנות עכשיו מאשר אחרי הבנייה.' : 'It is easier to change now than after building.', options: [], recommended: null, free_text: true, allow_delegate: true }] };
    return { is: 'playback', n: (f.playback?.n ?? 0) + 1 };
  }
  return { is: 'again', why: why.join(' ') };
}
const title = (spec, m) => listOf(spec?.fields).find((x) => x.id === m.id)?.title ?? m.id;

// ---- Gates
// A gate belongs to the last run that stood when it opened. That run's id is kept with the evidence, so
// a decision about older work is never read as a decision about newer work.
const basisOf = (gate) => {
  const evidence = parse(gate.evidence ?? parse(gate.package_json)?.evidence);
  return listOf(evidence).find((e) => e?.basis)?.basis ?? gate.basis ?? null;
};
const sameGate = (row, gate) => (row.gate ?? '') === gate.id || String(row.gate) === covers(gate).join('+');

function wentThrough(f, id) {
  const last = f.gates.findLast((g) => covers(g).includes(id));
  return last?.status === 'decided' && ['go', 'go_with_change'].includes(last.decision);
}

function gateAt(f, line, at, floor) {
  const { gate, stage } = line[at];
  const run = f.runs.find((r) => r.rank === floor);
  const rows = f.gates.filter((g) => sameGate(g, gate));
  const last = rows.at(-1);
  if (last?.status === 'open') return { action: engineSeat(gate) ? { do: 'engine', act: 'decide-gate', stage, gate, row: last.id } : { do: 'wait', why: 'gate', stage } };

  const maker = targetOf(line, at, gate);
  const mine = last?.status === 'decided' && run && basisOf(last) === run.id ? last : null;
  // With the lock's leave, a yes with a change is carried out and not asked again.
  const applied = last?.decision === 'go_with_change' && gate.change_reopens === false && !mine;
  const g1 = covers(gate).includes('G1');
  const missing = g1 ? completeness(f.spec, about(f)).missing : [];

  if ((mine?.decision === 'go' || applied) && missing.length === 0) return { floor };
  if (mine && mine.decision !== 'go') {
    if (mine.decision === 'kill') return { action: { do: 'engine', act: 'close', stage, reason: mine.conditions ?? '' } };
    if (mine.decision === 'recycle' || mine.decision === 'go_with_change') return { action: sendBack(f, line, maker, { cause: `gate-${mine.id}`, stage, feedback: [{ from: 'person', text: mine.conditions ?? '' }] }) };
    // hold: the project is running again, so the same question is put again.
  }
  if (missing.length) {
    // A new assumption is the person's to confirm; it is played back, not slipped past the gate.
    if (missing.every((m) => m.kind === 'assumption')) return { action: { do: 'engine', act: 'offer-playback', stage: 'S1', run: null } };
    return { action: sendBack(f, line, maker, { cause: `missing-${run?.id}`, stage, feedback: [{ from: 'engine', text: missing.map((m) => m.text).join('\n') }] }) };
  }
  // What the person asked for along the way is settled before the version is put to them.
  const change = covers(gate).includes('G4') ? listOf(f.changes).find((c) => c.status === 'new') : null;
  if (change) {
    const question = ask(f, 'change', change, stage, { kind: 'change', text: change.text });
    if (question) return { action: question };
    const words = stuck(f, 'change', change).words;
    const later = words === LATER.he || words === LATER.en;
    return { action: { do: 'engine', act: 'settle-change', stage, change: change.id, now: !later, cause: `change-${change.id}`, words: [change.text, words === NOW.he || words === NOW.en ? '' : words].filter(Boolean).join('\n') } };
  }
  const checks = gateChecks(f, gate);
  const no = checks.filter((c) => c.mandatory && !c.ok);
  if (no.length && run) {
    const question = ask(f, 'checks', run, stage, { kind: 'checks', step: maker?.step?.id ?? null, unit: null, findings: no.map((c) => c.text) });
    if (question) return { action: question };
    return { action: sendBack(f, line, maker, { cause: `checks-${run.id}`, stage, feedback: [{ from: 'engine', text: no.map((c) => c.text).join('\n') }, { from: 'person', text: stuck(f, 'checks', run).words }] }) };
  }
  return { action: { do: 'engine', act: 'open-gate', stage, gate, checks, basis: run?.id ?? null } };
}

// The step a gate's words go to: the lock's own word for it, or the maker of the first thing covered.
// What was built is not mended by the writer of the manual, so later gates go to a new unit of work.
function targetOf(line, at, gate) {
  const steps = line.slice(0, at).filter((i) => i.kind === 'step');
  const named = gate.back_to ?? gate.returns_to;
  const loop = line.slice(0, at).some((i) => i.kind === 'units');
  if (loop && !steps.some((s) => s.step.id === named)) return { fix: true };
  const wanted = named ?? covers(gate).map((g) => GATE_MAKER[g]).find((id) => steps.some((s) => s.step.id === id));
  return steps.find((s) => s.step.id === wanted) ?? steps.findLast((s) => !judges(s.step)) ?? null;
}
function sendBack(f, line, target, { cause, stage, feedback }) {
  if (target?.fix) return { do: 'engine', act: 'add-unit', stage, cause, words: feedback.map((x) => x.text).filter(Boolean).join('\n') };
  if (!target) return { do: 'wait', why: 'order', stage, detail: 'nothing before the gate can be done again' };
  return start(f, target.step, { feedback });
}

// ---- The build loop
function units(f, item, floor) {
  // The hard order, held here a second time whatever the lock says: nothing is built before the yes.
  if (!wentThrough(f, 'G2') || !wentThrough(f, 'G1')) return { action: { do: 'wait', why: 'order', stage: item.stage, detail: 'building before the go of G1 and G2' } };
  const plan = f.runs.find((r) => r.rank === floor && r.status === 'done');
  const from = lastDone(f, 'architecture') ?? plan;
  const mine = f.units.filter((u) => u.spec.from === from.id);
  if (!mine.length) return { action: { do: 'engine', act: 'save-units', stage: item.stage, run: from.id } };
  for (const unit of mine) {
    if (unit.status === 'passed') continue;
    const walked = chain(f, item.steps, from.rank, unit);
    if (walked.action) return walked;
    return { action: { do: 'engine', act: 'merge', stage: item.stage, unit: unit.id, basis: walked.floor } };
  }
  const ids = new Set(mine.map((u) => u.id));
  return { floor: Math.max(floor, ...f.runs.filter((r) => ids.has(r.unit)).map((r) => r.rank)) };
}

// ---- The walk
const INTAKE = { id: 'intake', role: 'AM', mode: 'write', stage: 'S0' };

function walk(f) {
  const line = lineOf(f.lock);
  if (!line.some((i) => i.kind === 'interview')) return { do: 'wait', why: 'order', stage: f.project.stage, detail: 'the process has no interview' };
  const plainSteps = line.filter((i) => i.kind === 'step').map((i) => i.step);
  const last = f.lock.stages.some((s) => s.id === 'S11') ? 'S11' : line.at(-1).stage;
  let floor = 0;
  for (let at = 0; at < line.length; at += 1) {
    const item = line[at];
    let went;
    if (item.kind === 'interview') went = interview(f, item.step, floor);
    else if (item.kind === 'units') went = units(f, item, floor);
    else if (item.kind === 'gate') went = gateAt(f, line, at, floor);
    else went = single(f, line, at, plainSteps, floor);
    if (went.action) return went.action;
    floor = went.floor;
    // The yes to go live is carried out at once, before any closing work.
    if (item.kind === 'gate' && covers(item.gate).includes('G5') && !f.project.result) return { do: 'engine', act: 'release', stage: last };
  }
  if (!wentThrough(f, 'G5')) return { do: 'wait', why: 'order', stage: line.at(-1)?.stage, detail: 'the end without the go of G5' };
  if (!f.project.result) return { do: 'engine', act: 'release', stage: last };
  return { do: 'engine', act: 'live', stage: line.at(-1).kind === 'gate' ? last : line.at(-1).stage };
}

function single(f, line, at, steps, floor) {
  const { step } = line[at];
  const run = lastDone(f, step.id);
  const fresh = run && run.rank > floor;
  const open = fresh ? listOf(run.result.open_questions) : [];
  if (open.length) {
    const question = ask(f, 'open', run, step.stage, { kind: 'open', step: step.id, findings: open.map((x) => (typeof x === 'string' ? x : x.text ?? JSON.stringify(x))) });
    return { action: question ?? start(f, step, { feedback: [{ from: 'person', text: stuck(f, 'open', run).words }] }) };
  }
  if (fresh && run.result.qualified === false) return { action: { do: 'engine', act: 'reject', stage: step.stage, reason: run.result.reason } };
  const maker = judges(step) ? makerOf(steps, step) : null;
  if (!maker) return fresh ? { floor: run.rank } : { action: start(f, step) };
  const made = lastDone(f, maker.id);
  if (!fresh) {
    if (sameHands(step, maker) || (made && sameHands(step, made))) return { action: { do: 'wait', why: 'order', stage: step.stage, detail: `${step.id} would be reviewed by its maker` } };
    return { action: start(f, step) };
  }
  if (run.result.passed === true) return { floor: run.rank };
  // The whole-package check can find the product itself wanting: that is work for a builder.
  const product = step.id === 'package-check' && (run.result.tests?.ok === false || listOf(run.result.parts).some((p) => p.n <= 3 && !p.ok));
  const action = back(f, maker, run, 0, null);
  if (product && action.do === 'run') return { action: { do: 'engine', act: 'add-unit', stage: step.stage, cause: `run-${run.id}`, words: [...listOf(run.result.findings).map((x) => x.text), ...listOf(run.result.parts).filter((p) => !p.ok).map((p) => p.evidence), run.result.tests?.ok === false ? run.result.tests.output : ''].filter(Boolean).join('\n') } };
  return { action };
}

// What the project used since the person last agreed to go on, against its budget share.
function overBudget(f) {
  const budget = f.project.budget_share_pct;
  if (!(budget > 0)) return false;
  const agreed = answeredAgain(f, 'budget', f.runs)?.rank ?? 0;
  const used = f.runs.filter((r) => r.rank > agreed).reduce((sum, r) => sum + (Number(parse(r.usage ?? r.usage_json)?.session_share_pct) || 0), 0);
  return used * 100 >= budget * f.limits.usage_stop;
}

function next(facts, { usage = null } = {}) {
  const { state } = facts.project;
  if (['live', 'closed', 'rejected'].includes(state)) return { do: 'done' };
  if (state === 'held') return { do: 'wait', why: 'held' };
  const f = normal(facts);
  if (f.runs.some((r) => r.status === 'running')) return { do: 'wait', why: 'running' };

  let action;
  if (f.lock || f.project.lock_hash) {
    if (!f.lock || !f.lockHash || f.lockHash !== f.project.lock_hash) return { do: 'wait', why: 'lock', stage: f.project.stage };
    action = walk(f);
  } else {
    // Before intake has said the size there is no process to lock yet.
    const run = lastDone(f, 'intake');
    if (!run) action = start(f, INTAKE);
    else if (run.result.qualified === false) action = { do: 'engine', act: 'reject', stage: 'S0', reason: run.result.reason };
    else action = { do: 'engine', act: 'lock', stage: 'S0', run: run.id };
  }
  if (action.do !== 'run') return action;
  if (usage?.paused) return { do: 'wait', why: 'usage', stage: action.stage, until: usage.until ?? null };
  // The project's own share: at the approved budget the work stops and the person decides.
  if (overBudget(f)) {
    const question = ask(f, 'budget', f.runs.at(-1), action.stage, { kind: 'budget', budget: f.project.budget_share_pct });
    if (question) return question;
  }
  return action;
}

// ---- The mandatory checks of a gate, each worked out from records and files. An id this code does
// not know is a no: a check nobody carries out is not a check.
function known(f) {
  const docs = f.docs ?? {};
  const doc = (...names) => names.every((name) => typeof docs[name] === 'string' && docs[name].trim() !== '');
  const passed = (run) => run?.result.passed === true;
  // Passed, about the work as it is now, and in another session than the one that made it.
  const byOther = (review, maker, unit = null) => {
    const checked = lastDone(f, review, unit);
    const made = lastDone(f, maker, unit);
    return passed(checked) && Boolean(made) && made.rank < checked.rank && Boolean(made.session) && Boolean(checked.session) && made.session !== checked.session;
  };
  const from = lastDone(f, 'architecture')?.id;
  const built = f.units.filter((u) => u.spec.from === from);
  const everyUnit = (test) => built.length > 0 && built.every((u) => u.status === 'passed' && test(u));
  const must = listOf(f.spec?.requirements).filter((r) => r.priority === 'must').map((r) => r.id);
  return { f, doc, docs, passed, byOther, built, everyUnit, must, last: (step) => lastDone(f, step) };
}
const PACKAGE = ['install', 'controls', 'manual', 'support', 'handover'].map((n) => `package/${n}.md`);
const mainGreen = (k) => { const t = k.last('package-check')?.result.tests; return t?.ok === true && t.passed > 0; };

// The ids are those of process.js, which says in words what each one means.
const CHECKS = {
  'request-recorded': { ok: ({ f }) => Boolean(f.opening?.need?.trim() && f.project.title && (f.project.client_id ?? f.project.client)) },
  'size-set': { ok: ({ f }) => Boolean(f.lock && f.project.size === f.lock.size && f.project.playbook === f.lock.playbook) },
  'request-allowed': { ok: (k) => k.last('intake')?.result.qualified === true && k.last('qualification')?.result.qualified !== false },
  'spec-complete': { ok: ({ f }) => completeness(f.spec, about(f)).complete, evidence: 'prd.md' },
  'playback-confirmed': { ok: ({ f }) => f.playback?.status === 'confirmed' },
  'prd-present': { ok: (k) => k.doc('prd.md'), evidence: 'prd.md' },
  'prd-reviewed-by-other': { ok: (k) => k.byOther('prd-review', 'prd'), evidence: 'reviews/prd-review.md' },
  'open-questions-answered': { ok: ({ f }) => listOf(f.spec?.open_questions).length === 0 && !f.questions.some((q) => q.status === 'open'), evidence: 'prd.md' },
  'estimate-present': { ok: (k) => k.doc('estimate.md'), evidence: 'estimate.md' },
  'plan-present': { ok: (k) => k.doc('plan.md'), evidence: 'plan.md' },
  'process-locked': { ok: ({ f }) => Boolean(f.docLockHash) && f.docLockHash === f.project.lock_hash, evidence: 'process.lock.json' },
  'cost-reviewed-by-finance': { ok: (k) => k.byOther('finance', 'estimate'), evidence: 'reviews/finance.md' },
  'design-present': { ok: (k) => k.doc('design.md'), evidence: 'design.md' },
  'design-reviewed-by-other': { ok: (k) => k.byOther('design-review', 'design'), evidence: 'reviews/design-review.md' },
  'architecture-present': { ok: (k) => k.doc('architecture.md'), evidence: 'architecture.md' },
  'architecture-reviewed-by-other': { ok: (k) => k.byOther('architecture-review', 'architecture'), evidence: 'reviews/architecture-review.md' },
  'units-planned': { ok: (k) => uncovered(k.must, k.last('architecture')?.result.units).length === 0 && k.doc('units.json'), evidence: 'architecture.md' },
  'within-budget': { ok: ({ f }) => !overBudget(f) },
  'units-all-passed': { ok: (k) => k.everyUnit((u) => Boolean(u.commit ?? u.commit_hash)) },
  'tests-green': { ok: mainGreen, evidence: 'reviews/package-check.md' },
  'code-reviewed-by-other': { ok: (k) => k.everyUnit((u) => k.byOther('code-review', 'build', u.id)) },
  'qa-passed': { ok: (k) => k.everyUnit((u) => k.byOther('qa', 'build', u.id)) },
  'security-passed': { ok: (k) => k.everyUnit((u) => k.byOther('security', 'build', u.id)) },
  'manual-present': { ok: (k) => k.doc('package/manual.md', 'package/support.md'), evidence: 'package/manual.md' },
  'package-checked-by-other': { ok: (k) => k.byOther('package-check', 'manual'), evidence: 'reviews/package-check.md' },
  'changes-decided': { ok: ({ f }) => !listOf(f.changes).some((c) => c.status === 'new') },
  'acceptance-recorded': { ok: ({ f }) => wentThrough(f, 'G4') },
  'release-ready': { ok: (k) => Boolean(k.last('release')), evidence: 'package/install.md' },
  'package-complete': { ok: (k) => k.f.product === true && k.doc(...PACKAGE), evidence: 'package/handover.md' },
};
// The must requirements that no unit takes on.
function uncovered(must, planned) {
  const taken = new Set(listOf(planned).flatMap((u) => listOf(u.covers)));
  return listOf(planned).length ? must.filter((id) => !taken.has(id)) : ['no units'];
}

function gateChecks(facts, gate) {
  const k = known(facts.normal ? facts : normal(facts));
  const he = facts.project.language !== 'en';
  return listOf(gate.mandatory).map((m) => {
    const rule = Object.hasOwn(CHECKS, m.id) ? CHECKS[m.id] : null;
    return { id: m.id, text: (he ? m.text_he : m.text_en) ?? m.text ?? m.id, mandatory: true, ok: rule ? rule.ok(k) === true : false, evidence: rule?.evidence ? `docs/hallward/${rule.evidence}` : null };
  });
}

module.exports = { next, triesOf, gateChecks, uncovered, targetOf, PACKAGE, NOW, LATER, interviewVerdict, lineOf, normal, covers, basisOf, wentThrough, lastDone, CHECKS, AGAIN, HOLD, ROUNDS, MAX_ROUNDS };
