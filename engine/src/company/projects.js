'use strict';
// The company's projects (docs/plan/company-app.md, sections 3, 5 and 14): what the door may ask
// for, what the orchestrator may record, and the rules that no prompt can talk its way around.
//
// Everything that is refused comes back as { ok: false, refused: [{ rule, message }] } and leaves
// the data as it was. The views have exactly the shapes of engine/test/company/fixtures.

const fs = require('node:fs');
const path = require('node:path');
const store = require('./store');
const { completeness, specFields } = require('./completeness');
const { USAGE_DEFAULTS, USAGE_RANGE, WARN_GAP, pauseProblem, merge, standingOf } = require('../usage');

const { tx } = store;

const STATES = ['active', 'waiting', 'held', 'live', 'closed', 'rejected'];
const OVER = ['closed', 'rejected'];
const SIZES = ['XS', 'S', 'M', 'L'];
const DECISIONS = ['go', 'go_with_change', 'recycle', 'hold', 'kill'];
const PASSES = ['go', 'go_with_change'];
const SEATS = ['client', 'owner', 'company'];
const SEAT_KINDS = ['person', 'test', 'engine'];
const KINDS = ['website', 'web-app', 'automation', 'mobile', 'data', 'not-sure'];
const FILE_ENDINGS = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.pdf', '.txt', '.md', '.csv', '.docx'];
const TEXT_DOCS = ['.md', '.txt', '.json', '.csv'];
const MAX_FILES = 5;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_LINKS = 10;
const MAX_REFERENCES = 40;
const REF_STATUS = ['queued', 'reading', 'read', 'partly', 'failed'];
const POINT_DECISIONS = ['take', 'change', 'drop'];
const STAGE = /^S\d{1,2}$/;
const WORD = /^[\w.:+-]{1,80}$/;
const DEFAULT_CLIENT = 'הלקוח';
// The stages every project shows until its own process is compiled into its lock.
const FIRST_STAGES = ['S0', 'S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S10', 'S11', 'S14'];

const DOC_TITLES = {
  'prd.md': ['דרישות', 'Requirements'], 'estimate.md': ['הערכה', 'Estimate'], 'design.md': ['עיצוב', 'Design'],
  'architecture.md': ['ארכיטקטורה', 'Architecture'], 'progress.md': ['התקדמות', 'Progress'],
  'package/manual.md': ['מדריך למשתמש', 'User manual'],
};

// Thrown inside a write, so whatever the write had already done is taken back with it.
class Refusal extends Error {
  constructor(rule, message) { super(message); this.rule = rule; }
}
const no = (rule, message) => { throw new Refusal(rule, message); };

const iso = (ms) => (ms === null || ms === undefined ? null : new Date(ms).toISOString());
const parse = (text) => (text === null || text === undefined ? null : JSON.parse(text));
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const words = (text) => text.trim().split(/\s+/).filter(Boolean).length;

// Text from outside: a string, not empty (unless `min` is 0), not too long. Kept as it was written.
function textOf(value, what, { min = 1, max }) {
  const text = value === undefined || value === null ? '' : value;
  if (typeof text !== 'string') no('text', `${what} must be text.`);
  if (min && !text.trim()) no('text', `${what} is empty.`);
  if (text.length > max) no('text', `${what} is longer than ${max} characters.`);
  return text;
}
const listOf = (value, what, max) => {
  if (!Array.isArray(value)) no('shape', `${what} must be a list.`);
  if (value.length > max) no('shape', `${what} has more than ${max} items.`);
  return value;
};
const oneId = (item, seen, what) => {
  if (!isObject(item) || typeof item.id !== 'string' || !WORD.test(item.id)) no('shape', `An item of ${what} has no plain id.`);
  if (seen.has(item.id)) no('shape', `Two items of ${what} have the id "${item.id}".`);
  seen.add(item.id);
};

// The first words of the need, until the intake gives the project a name of its own.
function titleFrom(need) {
  const line = need.replace(/\s+/g, ' ').trim();
  const chars = [...line];
  if (chars.length <= 60) return line;
  const cut = chars.slice(0, 60).join('');
  const space = cut.lastIndexOf(' ');
  return `${space > 20 ? cut.slice(0, space) : cut}…`;
}

const emptySpec = (language) => ({
  version: 0,
  fields: specFields().map((f) => ({ id: f.id, title: language === 'en' ? f.title_en : f.title_he, mandatory: f.mandatory, status: 'empty', text: '', from: null })),
  requirements: [], in_scope: [], out_of_scope: [], assumptions: [], open_questions: [],
});

function checkAssumptions(list, what = 'the assumptions') {
  const seen = new Set();
  return listOf(list, what, 50).map((a) => {
    oneId(a, seen, what);
    return { id: a.id, text: textOf(a.text, 'An assumption', { max: 2000 }), scope_changing: a.scope_changing !== false, confirmed: a.confirmed === true };
  });
}

// The questions of a round or of a bundled question, brought to one shape.
function checkItems(items, max, interview) {
  const seen = new Set();
  if (!listOf(items, 'The questions', max).length) no('shape', 'There is no question to ask.');
  return items.map((q) => {
    oneId(q, seen, 'the questions');
    const options = listOf(q.options === undefined ? [] : q.options, 'The choices', 10).map((o) => textOf(o, 'A choice', { max: 500 }));
    const recommended = q.recommended === undefined ? null : q.recommended;
    if (recommended !== null && (!Number.isInteger(recommended) || !(recommended in options))) no('shape', 'The recommended choice is not one of the choices.');
    const out = {
      id: q.id, text: textOf(q.text, 'A question', { max: 1000 }), why: textOf(q.why, 'The reason for a question', { max: 1000 }),
      options, recommended, free_text: q.free_text !== false || !options.length,
    };
    return interview ? { topic: typeof q.topic === 'string' ? q.topic.slice(0, 80) : '', allow_delegate: q.allow_delegate !== false, ref: typeof q.ref === 'string' ? q.ref : null, ...out } : out;
  });
}

// One answer of an interview: a choice, or words, or "I don't know, recommend".
function checkAnswer(item, given) {
  const choice = given.choice === undefined ? null : given.choice;
  const text = textOf(given.text, 'The answer', { min: 0, max: 4000 });
  const delegated = given.delegated === true;
  if (choice !== null && (!Number.isInteger(choice) || choice < 0 || choice >= item.options.length)) no('answers', `The choice for "${item.text}" is not one of the choices.`);
  if (text.trim() && !item.free_text) no('answers', `"${item.text}" is answered with one of its choices.`);
  if (delegated && !item.allow_delegate) no('answers', `"${item.text}" needs an answer of your own.`);
  if (choice === null && !text.trim() && !delegated) no('answers', `"${item.text}" is not answered yet.`);
  return { choice, text, delegated };
}

// The answers as a map, when they are for exactly the items that were asked.
function byItem(items, answers) {
  const map = new Map();
  for (const a of listOf(answers, 'The answers', 50)) {
    if (!isObject(a) || !items.some((q) => q.id === a.id)) no('answers', 'An answer is for a question that was not asked.');
    if (map.has(a.id)) no('answers', 'A question was answered twice.');
    map.set(a.id, a);
  }
  for (const q of items) if (!map.has(q.id)) no('answers', `"${q.text}" is not answered yet.`);
  return map;
}

// The person's files, checked and given safe names. Nothing of the given name is used as a path.
function checkFiles(files) {
  let total = 0;
  const taken = new Set();
  if (files.length > MAX_FILES) no('files', `At most ${MAX_FILES} files can be added.`);
  return files.map((f, i) => {
    if (!isObject(f) || typeof f.name !== 'string' || typeof f.base64 !== 'string') no('files', 'A file has no name or no content.');
    const name = (f.name.split(/[\\/]/).pop().replace(/[\p{C}<>:"|?*]/gu, '').trim() || `file-${i + 1}`).slice(-120);
    const ending = path.extname(name).toLowerCase();
    if (!FILE_ENDINGS.includes(ending)) no('files', `"${name}" is not a kind of file that can be added (${FILE_ENDINGS.join(' ')}).`);
    // The size is counted before anything is decoded.
    total += Math.floor((f.base64.length * 3) / 4);
    if (total > MAX_FILE_BYTES + 2 * MAX_FILES) no('files', 'The files are larger than 5 MB together.');
    if (f.base64.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(f.base64) || !f.base64) no('files', `"${name}" did not arrive whole.`);
    const bytes = Buffer.from(f.base64, 'base64');
    const stem = path.basename(name, path.extname(name)).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
    const usable = stem && store.plainName(`${stem}${ending}`) ? stem : `file-${i + 1}`;
    let safe = `${usable}${ending}`;
    for (let k = 2; taken.has(safe); k += 1) safe = `${usable}-${k}${ending}`;
    taken.add(safe);
    return { bytes, entry: { name, path: `${store.DOCS}/intake/files/${safe}`, bytes: bytes.length } };
  });
}

// A link is kept as it was given and read later by the engine, never here. A name and password
// inside a link are refused: they would be kept in the open and sent on.
function checkLink(link) {
  let url = null;
  if (typeof link === 'string' && link.length <= 2000) { try { url = new URL(link.trim()); } catch { /* said below */ } }
  if (!url || !['http:', 'https:'].includes(url.protocol)) no('links', 'A link must start with http:// or https://.');
  if (url.username || url.password) no('links', 'A link cannot hold a user name or a password.');
  return link.trim();
}

// What was learned of a site, brought to its exact shape. `kept` are the points as they stand: one
// that the person corrected stays as he left it, whatever a later reading says.
function checkPoints(points, kept) {
  const seen = new Set();
  const corrected = kept.filter((o) => o.correction !== null);
  const fresh = listOf(points, 'The points', 40).map((x) => {
    oneId(x, seen, 'the points');
    if (!POINT_DECISIONS.includes(x.decision)) no('shape', 'A point is taken, changed or dropped.');
    return { id: x.id, text: textOf(x.text, 'A point', { max: 1000 }), decision: x.decision, why: textOf(x.why, 'The reason of a point', { max: 1000 }), correction: null };
  });
  return [...fresh.map((x) => corrected.find((o) => o.id === x.id) || x), ...corrected.filter((o) => !seen.has(o.id))];
}
function checkBreakdown(b) {
  if (b === null) return null;
  if (!isObject(b)) no('shape', 'The breakdown is not a record.');
  return Object.fromEntries(['capabilities', 'content', 'structure', 'visual'].map((k) => [k, textOf(b[k], 'The breakdown', { min: 0, max: 4000 })]));
}

function openCompany({ base, now = () => Date.now(), company = null }) {
  const root = path.resolve(base);
  const db = store.openStore(root);
  const listeners = new Set();
  const prepared = new Map();
  let engine = {};

  const q = (sql) => {
    if (!prepared.has(sql)) prepared.set(sql, db.prepare(sql));
    return prepared.get(sql);
  };
  const one = (sql, ...args) => q(sql).get(...args) || null;
  const all = (sql, ...args) => q(sql).all(...args);
  const run = (sql, ...args) => q(sql).run(...args);

  // One write: whole or not at all. Listeners hear of it only after it is on disk, and a listener
  // that fails never harms the write.
  function write(work) {
    let out;
    try { out = tx(db, work); } catch (error) {
      if (error instanceof Refusal) return { ok: false, refused: [{ rule: error.rule, message: error.message }] };
      throw error;
    }
    const { changed = null, value } = out;
    if (out.silent !== true) for (const fn of listeners) { try { fn(changed); } catch { /* the listener's own trouble */ } }
    return value;
  }
  const done = (project, value = { ok: true }) => ({ changed: project, value });

  const row = (id) => (typeof id === 'string' ? one('SELECT p.*, c.name AS client_name FROM projects p JOIN clients c ON c.id = p.client_id WHERE p.id = ?', id) : null);
  const projectOr = (id) => row(id) || no('no-project', 'There is no such project.');
  const openProjectOr = (id) => {
    const p = projectOr(id);
    if (OVER.includes(p.state)) no('project-closed', 'This project is closed.');
    return p;
  };
  const touch = (id) => run('UPDATE projects SET updated = ? WHERE id = ?', now(), id);
  const addLog = (id, kind, text) => run('INSERT INTO log (ts, project_id, kind, text) VALUES (?, ?, ?, ?)', now(), id, String(kind).slice(0, 80), String(text).slice(0, 4000));

  // ---- What waits for the person. One thing at a time for each project.
  const openGateOf = (id) => one("SELECT * FROM gates WHERE project_id = ? AND status = 'open'", id);
  const openQuestionsOf = (id) => one("SELECT * FROM questions WHERE project_id = ? AND status = 'open'", id);
  const openRoundOf = (id) => one("SELECT * FROM rounds WHERE project_id = ? AND status = 'open'", id);
  const openPlaybackOf = (id) => one("SELECT * FROM playbacks WHERE project_id = ? AND status = 'open'", id);
  function openThing(id) {
    if (openGateOf(id)) return 'gate';
    if (openQuestionsOf(id)) return 'questions';
    if (openRoundOf(id)) return 'interview';
    if (openPlaybackOf(id)) return 'playback';
    return null;
  }
  // Only a project at work can stop to ask, and only for one thing.
  function mayAsk(id) {
    const p = openProjectOr(id);
    if (p.state === 'held') no('project-held', 'The project is on hold.');
    if (openThing(id)) no('already-waiting', 'The project already waits for an answer.');
    return p;
  }
  function startWaiting(p) {
    run("UPDATE projects SET state = 'waiting', updated = ? WHERE id = ?", now(), p.id);
    run("UPDATE stages SET status = 'waiting' WHERE project_id = ? AND stage = ? AND status = 'active'", p.id, p.stage);
  }
  // Back to work after an answer. A project on hold stays on hold until it is resumed.
  function stopWaiting(p) {
    run("UPDATE projects SET state = CASE state WHEN 'waiting' THEN 'active' ELSE state END, updated = ? WHERE id = ?", now(), p.id);
    run("UPDATE stages SET status = 'active' WHERE project_id = ? AND stage = ? AND status = 'waiting'", p.id, p.stage);
  }

  // ---- The specification.
  const gapsOf = (p) => completeness(parse(p.spec_json), { language: p.language, size: p.size, playbook: p.playbook });
  const specView = (p) => ({ ...parse(p.spec_json), ...gapsOf(p) });
  const saveSpec = (id, spec) => run('UPDATE projects SET spec_json = ?, updated = ? WHERE id = ?', JSON.stringify(spec), now(), id);
  // Gate G1 is about the specification, so it neither opens nor is decided while something is missing.
  function specMustBeWhole(p, covers) {
    if (!covers.includes('G1')) return;
    const { missing, complete } = gapsOf(p);
    if (!complete) no('spec-incomplete', `The specification is not complete: ${missing.map((m) => m.text).join('; ')}.`);
  }
  const lastDecision = (id, gate) => one('SELECT decision FROM gate_decisions WHERE project_id = ? AND gate = ? ORDER BY n DESC LIMIT 1', id, gate);
  const passed = (id, gate) => PASSES.includes((lastDecision(id, gate) || {}).decision);

  // ---- The sites read before the questions.
  function newReference(id, url, origin) {
    const { n } = one('SELECT COUNT(*) + 1 AS n FROM refs WHERE project_id = ?', id);
    if (n > MAX_REFERENCES) no('links', 'The project already has as many sites as it can hold.');
    run('INSERT INTO refs (project_id, n, url, origin) VALUES (?, ?, ?, ?)', id, n, url, origin);
    return `ref-${n}`;
  }
  const referenceOf = (id, ref) => {
    const m = /^ref-(\d{1,4})$/.exec(typeof ref === 'string' ? ref : '');
    return m && one('SELECT * FROM refs WHERE project_id = ? AND n = ?', id, Number(m[1]));
  };
  const referencesOf = (id) => all('SELECT * FROM refs WHERE project_id = ? ORDER BY n', id).map((r) => ({
    id: `ref-${r.n}`, url: r.url, origin: r.origin, status: r.status, reason: r.reason, read_at: r.read_at, pages: parse(r.pages_json),
    look_seen: Boolean(r.look_seen), look_from: r.look_from ?? null, design: parse(r.design_json), breakdown: parse(r.breakdown_json), points: parse(r.points_json),
  }));

  // ---- Settings and the plan's usage.
  function settings() {
    const kept = Object.fromEntries(all('SELECT key, value_json FROM settings').map((s) => [s.key, JSON.parse(s.value_json)]));
    return { language: kept.language || 'he', client_name: kept.client_name || DEFAULT_CLIENT, pause_pct: kept.pause_pct || USAGE_DEFAULTS.pausePct };
  }
  function latestUsage() {
    const last = one('SELECT reading_json FROM usage ORDER BY id DESC LIMIT 1');
    return last ? JSON.parse(last.reading_json) : null;
  }
  const standing = () => {
    const { pause_pct: pausePct } = settings();
    return standingOf(latestUsage(), { pausePct, warnPct: pausePct - WARN_GAP }, now()).state;
  };
  function usageView() {
    const reading = latestUsage();
    const part = (w) => (w ? { pct: w.pct, resets_at: iso(w.resetsAt) } : null);
    return {
      mode: 'plan', readable: Boolean(reading && (reading.session || reading.week)), session: part(reading && reading.session), week: part(reading && reading.week),
      pause_pct: settings().pause_pct, state: standing(),
    };
  }
  // A project's own share of the 5-hour window, from what its runs reported.
  function usageOf(p) {
    const runs = all('SELECT usage_json FROM runs WHERE project_id = ?', p.id);
    let share = 0;
    for (const r of runs) {
      const v = (parse(r.usage_json) || {}).session_share_pct;
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) share += v;
    }
    share = Math.round(share * 10) / 10;
    const budget = p.budget_share_pct;
    return { runs: runs.length, session_share_pct: share, budget_share_pct: budget, state: share >= budget ? 'paused' : share >= budget * 0.8 ? 'near' : 'ok' };
  }

  // ---- The views.
  const runningOf = (id) => one("SELECT * FROM runs WHERE project_id = ? AND status = 'running'", id);
  const nowOf = (r) => (r ? { role: r.role, step: r.step, stage: r.stage, unit: r.unit_id, since: iso(r.started) } : null);
  function waitsFor(p, running) {
    if (OVER.includes(p.state) || p.state === 'live') return null;
    if (p.state === 'held') return 'owner';
    const open = openThing(p.id);
    if (open) return open;
    if (p.state === 'waiting') return 'owner';
    return !running && (standing() === 'paused' || usageOf(p).state === 'paused') ? 'usage' : null;
  }
  function shortView(p) {
    const running = runningOf(p.id);
    return {
      id: p.id, title: p.title, client: { id: p.client_id, name: p.client_name }, size: p.size, state: p.state, stage: p.stage,
      waits_for: waitsFor(p, running), now: nowOf(running), updated: iso(p.updated),
    };
  }
  const gateRow = (g) => {
    const { checks_json: checks, package_json: pack, ...plain } = g;
    return { ...plain, ...JSON.parse(pack), checks: JSON.parse(checks) };
  };
  const stagesOf = (id) => all('SELECT stage AS id, status, started, ended FROM stages WHERE project_id = ?', id)
    .sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
  const messageView = (m) => ({ id: m.id, project: m.project_id, who: m.who, text: m.text, created: iso(m.created) });
  const unitView = (u) => ({ id: u.id, title: u.title, status: u.status, rounds: u.rounds, commit: u.commit_hash, tests: parse(u.tests_json), reviews: parse(u.reviews_json) });
  const roundView = (r) => ({ id: r.n, n: r.n, status: r.status, intro: r.intro, items: parse(r.items_json), asked: iso(r.asked), answered: iso(r.answered) });
  const playbackView = (b) => (b ? {
    n: b.n, status: b.status, sections: parse(b.sections_json), assumptions: parse(b.assumptions_json), correction: b.correction, asked: iso(b.asked), answered: iso(b.answered),
  } : null);
  const lastPlayback = (id) => one('SELECT * FROM playbacks WHERE project_id = ? ORDER BY n DESC LIMIT 1', id);
  function docTitle(relPath, language) {
    const short = relPath.slice(store.DOCS.length + 1);
    const known = DOC_TITLES[short];
    return known ? known[language === 'en' ? 1 : 0] : short.replace(/\.md$/, '');
  }

  function home() {
    const rows = all('SELECT p.*, c.name AS client_name FROM projects p JOIN clients c ON c.id = p.client_id ORDER BY p.n');
    const projects = rows.map(shortView);
    const waiting = projects.filter((p) => ['interview', 'playback', 'questions', 'gate'].includes(p.waits_for))
      .map((p) => ({ project: p.id, kind: p.waits_for, ...(p.waits_for === 'gate' ? { gate: openGateOf(p.id).gate } : {}) }));
    const busy = new Map(all("SELECT role, project_id, step, started FROM runs WHERE status = 'running'").map((r) => [r.role, { project: r.project_id, step: r.step, since: iso(r.started) }]));
    return {
      projects, waiting,
      roles: Object.values((company && company.roles) || {}).map((r) => ({ code: r.code, title_he: r.title_he, title_en: r.title_en, purpose: r.purpose, busy: busy.get(r.code) || null })),
      messages: all('SELECT * FROM messages WHERE project_id IS NULL ORDER BY id DESC LIMIT 200').reverse().map(messageView),
      usage: usageView(), settings: settings(),
      engine: { real: false, version: '', process_version: (company && company.version) || '', old_town: { found: false, backup: null }, ...engine },
    };
  }

  function project(id) {
    const p = row(id);
    if (!p) return null;
    const running = runningOf(id);
    const gate = openGateOf(id);
    const asked = openQuestionsOf(id);
    const g = gate && gateRow(gate);
    return {
      id: p.id, title: p.title, client: { id: p.client_id, name: p.client_name }, language: p.language, request: p.request, size: p.size, playbook: p.playbook,
      state: p.state, stage: p.stage, stages: stagesOf(id).map((s) => ({ id: s.id, status: s.status, started: iso(s.started), ended: iso(s.ended) })),
      hold_reason: p.hold_reason, created: iso(p.created), updated: iso(p.updated), lock_hash: p.lock_hash, waits_for: waitsFor(p, running), now: nowOf(running),
      opening: parse(p.opening_json), interview: { rounds: all('SELECT * FROM rounds WHERE project_id = ? ORDER BY n', id).map(roundView) },
      playback: playbackView(lastPlayback(id)), spec: specView(p), references: referencesOf(id).map((r) => ({ ...r, read_at: iso(r.read_at) })), journey: parse(p.journey_json),
      questions: asked && { id: asked.id, stage: asked.stage, items: parse(asked.items_json) },
      gate: g && { id: g.id, gate: g.gate, covers: g.covers, n: g.n, title: g.title, seat: g.seat, text: g.text, recommendation: g.recommendation, evidence: g.evidence, checks: g.checks, actions: DECISIONS, opened: iso(g.opened) },
      gates_done: all('SELECT * FROM gate_decisions WHERE project_id = ? ORDER BY id', id)
        .map((d) => ({ gate: d.gate, n: d.n, decision: d.decision, conditions: d.conditions, seat: d.seat, seat_kind: d.seat_kind, decided: iso(d.decided) })),
      units: all('SELECT * FROM units WHERE project_id = ? ORDER BY n', id).map(unitView),
      runs: all('SELECT * FROM runs WHERE project_id = ? ORDER BY n', id)
        .map((r) => ({ id: r.id, role: r.role, step: r.step, unit: r.unit_id, attempt: r.attempt, status: r.status, started: iso(r.started), ended: iso(r.ended) })),
      documents: store.listDocs(paths(id).repo).map((d) => ({ path: d.path, title: docTitle(d.path, p.language), updated: iso(d.updated) })),
      messages: all('SELECT * FROM messages WHERE project_id = ? ORDER BY id', id).map(messageView),
      changes: all('SELECT * FROM changes WHERE project_id = ? ORDER BY id', id).map((c) => ({ id: c.id, text: c.text, status: c.status, created: iso(c.created) })),
      usage: usageOf(p), result: parse(p.result_json), package: parse(p.package_json),
    };
  }

  // ---- What the person does.
  function openProject({ key, kind, need, who_for: whoFor, have, deadline, links = [], files = [], client, language } = {}) {
    let made = null;
    const clean = () => { if (made) fs.rmSync(made, { recursive: true, force: true }); };
    try {
      const out = write(() => {
        if (typeof key !== 'string' || !key || key.length > 200) no('key', 'The request has no key.');
        // The same press twice opens one project.
        const before = one('SELECT id FROM projects WHERE key = ?', key);
        if (before) return { silent: true, value: { ok: true, project: before.id, created: false } };
        if (!KINDS.includes(kind)) no('kind', 'Choose what kind of project it is, or "not sure".');
        const said = textOf(need, 'What you need', { max: 20000 });
        const lang = language === undefined || language === null ? settings().language : language;
        if (!['he', 'en'].includes(lang)) no('language', 'The language is Hebrew or English.');
        const name = client === undefined || client === null ? settings().client_name : textOf(client, 'The client\'s name', { max: 80 }).trim();
        if (Array.isArray(links) && links.length > MAX_LINKS) no('links', `At most ${MAX_LINKS} links can be added to a project.`);
        const opening = {
          kind, need: said, who_for: textOf(whoFor, 'Who it is for', { min: 0, max: 4000 }), have: textOf(have, 'What already exists', { min: 0, max: 4000 }),
          deadline: textOf(deadline, 'The deadline', { min: 0, max: 400 }), links: [...new Set(listOf(links, 'The links', MAX_LINKS).map(checkLink))],
        };
        const ready = checkFiles(listOf(files, 'The files', 1000));
        opening.files = ready.map((f) => f.entry);

        const at = now();
        let owner = one('SELECT id FROM clients WHERE name = ?', name);
        if (!owner) {
          const n = store.nextNumber(db, 'client');
          owner = { id: `c-${n}` };
          run('INSERT INTO clients (n, id, name, language, created) VALUES (?, ?, ?, ?, ?)', n, owner.id, name, lang, at);
        }
        // A folder left by an opening that was cut off is not this project's: its number is passed over.
        let n; let id;
        do {
          n = store.nextNumber(db, 'project');
          id = `p-${n}`;
        } while (fs.existsSync(path.join(root, 'clients', owner.id, id)));
        run(`INSERT INTO projects (n, id, client_id, key, title, request, language, opening_json, spec_json, created, updated)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, n, id, owner.id, key, titleFrom(said), said, lang, JSON.stringify(opening), JSON.stringify(emptySpec(lang)), at, at);
        for (const stage of FIRST_STAGES) run('INSERT INTO stages (project_id, stage, status, started) VALUES (?, ?, ?, ?)', id, stage, stage === 'S0' ? 'active' : 'todo', stage === 'S0' ? at : null);
        for (const link of opening.links) newReference(id, link, 'client');
        const place = paths(id);
        fs.mkdirSync(path.dirname(place.root), { recursive: true, mode: 0o700 });
        // Not recursive: a folder that is already there is not this project's, so nothing is mixed.
        fs.mkdirSync(place.root, { mode: 0o700 });
        made = place.root;
        for (const dir of [place.repo, place.units, place.evidence]) fs.mkdirSync(dir, { mode: 0o700 });
        for (const f of ready) if (!store.writeDocFile(place.repo, f.entry.path, f.bytes).ok) no('files', `"${f.entry.name}" could not be stored.`);
        addLog(id, 'opened', 'The project was opened.');
        return done(id, { ok: true, project: id, created: true });
      });
      if (!out.ok) clean();
      return out;
    } catch (error) {
      clean();
      throw error;
    }
  }

  const say = ({ key = null, text, project: id = null, who = 'person' } = {}) => write(() => {
    if (key !== null && (typeof key !== 'string' || !key || key.length > 200)) no('key', 'The request has no usable key.');
    const before = key === null ? null : one('SELECT id FROM messages WHERE key = ?', key);
    if (before) return { silent: true, value: { ok: true, message: before.id, created: false } };
    if (id !== null) projectOr(id);
    if (typeof who !== 'string' || !WORD.test(who)) no('shape', 'The speaker has no plain name.');
    const said = textOf(text, 'The message', { max: 8000 });
    const { lastInsertRowid } = run('INSERT INTO messages (project_id, key, who, text, created) VALUES (?, ?, ?, ?, ?)', id, key, who, said, now());
    if (id !== null) touch(id);
    return done(id, { ok: true, message: Number(lastInsertRowid), created: true });
  });

  const answerRound = ({ project: id, round, answers } = {}) => write(() => {
    const p = openProjectOr(id);
    const open = openRoundOf(id);
    if (!open || open.n !== round) no('round-closed', 'This round of questions is not open.');
    const items = parse(open.items_json);
    const given = byItem(items, answers);
    const at = now();
    for (const item of items) item.answer = { ...checkAnswer(item, given.get(item.id)), answered: iso(at) };
    run("UPDATE rounds SET items_json = ?, status = 'answered', answered = ? WHERE project_id = ? AND n = ?", JSON.stringify(items), at, id, round);
    stopWaiting(p);
    addLog(id, 'answered', `Round ${round} was answered.`);
    return done(id);
  });

  const answerPlayback = ({ project: id, n, decision, text } = {}) => write(() => {
    const p = openProjectOr(id);
    const open = openPlaybackOf(id);
    if (!open || open.n !== n) no('playback-closed', 'This summary is not open.');
    if (!['confirm', 'correct'].includes(decision)) no('decision', 'Confirm the summary, or say what to correct.');
    const correction = decision === 'correct' ? textOf(text, 'What to correct', { max: 8000 }) : null;
    let shown = parse(open.assumptions_json);
    if (decision === 'confirm') {
      // What the person read is what is confirmed: the assumptions as shown, and the fields the
      // company had filled by its own judgement.
      shown = shown.map((a) => ({ ...a, confirmed: true }));
      const spec = parse(p.spec_json);
      const kept = spec.assumptions.filter((a) => !shown.some((s) => s.id === a.id));
      spec.assumptions = [...kept, ...shown];
      for (const f of spec.fields) if (f.status === 'assumed') f.status = 'confirmed';
      spec.version += 1;
      saveSpec(id, spec);
    }
    run('UPDATE playbacks SET status = ?, correction = ?, assumptions_json = ?, answered = ? WHERE project_id = ? AND n = ?',
      decision === 'confirm' ? 'confirmed' : 'corrected', correction, JSON.stringify(shown), now(), id, n);
    stopWaiting(p);
    addLog(id, 'playback', decision === 'confirm' ? 'The summary was confirmed.' : 'The summary was corrected.');
    return done(id);
  });

  // Something the summary rests on has changed: the summary is no longer the agreed one, and the
  // project goes back to understanding. Only before G1.
  function reopen(p, why) {
    const { id } = p;
    // An approval asked for on the strength of the old words is taken back, not left to be given.
    // Questions about stuck work stay: they are answered whatever the specification says.
    run("UPDATE gates SET status = 'withdrawn' WHERE project_id = ? AND status = 'open'", id);
    const last = lastPlayback(id);
    if (last && last.status !== 'corrected') run("UPDATE playbacks SET status = 'corrected', correction = ?, answered = ? WHERE project_id = ? AND n = ?", why, now(), id, last.n);
    if (!openThing(id)) stopWaiting(p);
    if (last && p.stage !== 'S1') {
      run("UPDATE stages SET status = 'todo', started = NULL, ended = NULL WHERE project_id = ? AND stage IN ('S2', 'S3')", id);
      run("UPDATE stages SET status = 'active', started = COALESCE(started, ?), ended = NULL WHERE project_id = ? AND stage = 'S1'", now(), id);
      run("UPDATE projects SET stage = 'S1', step = NULL WHERE id = ?", id);
    }
    touch(id);
  }
  const afterG1 = (he) => (he ? 'הדרישות כבר אושרו, ולכן זה יירשם כבקשת שינוי. נבדוק מה היא משפיעה ונחזור אליך.'
    : 'The requirements are already approved, so this becomes a change request. We will check what it affects and come back to you.');
  // A run at work read the old words and would write them back over the new ones.
  const notBusy = (id) => { if (runningOf(id)) no('busy', 'The team is working on this right now. Change it when this step ends.'); };

  const addLink = ({ project: id, url } = {}) => write(() => {
    const p = openProjectOr(id);
    const link = checkLink(url);
    if (passed(id, 'G2')) no('too-late', 'The scope is already approved. Ask for a change and put the link in it.');
    const theirs = referencesOf(id).filter((r) => r.origin === 'client');
    const same = theirs.find((r) => r.url === link);
    if (same) return { silent: true, value: { ok: true, reference: same.id, created: false } };
    if (theirs.length >= MAX_LINKS) no('links', `At most ${MAX_LINKS} links can be added to a project.`);
    // Once the requirements are being written the new site changes what they stand on, so what was
    // understood is confirmed again after it is read, and an approval waiting on the old words is withdrawn.
    const late = ['S2', 'S3'].includes(p.stage);
    if (late) notBusy(id);
    const reference = newReference(id, link, 'client');
    if (late) reopen(p, p.language !== 'en' ? `נוסף קישור לדוגמה: ${link}` : `A link was added as an example: ${link}`);
    touch(id);
    return done(id, { ok: true, reference, created: true });
  });
  // The person's word on one point of a site that was read. His words are kept beside the point.
  const correctReference = ({ project: id, reference, point, decision, text } = {}) => write(() => {
    const p = openProjectOr(id);
    const r = referenceOf(id, reference) || no('no-reference', 'There is no such site in this project.');
    const points = parse(r.points_json);
    const at = points.find((x) => x.id === point) || no('no-reference', 'There is no such point.');
    if (!POINT_DECISIONS.includes(decision)) no('decision', 'A point is taken, changed or dropped.');
    const said = textOf(text, 'What to correct', { max: 4000 });
    const he = p.language !== 'en';
    if (passed(id, 'G1')) {
      const word = { take: ['לקחת', 'take'], change: ['לשנות', 'change'], drop: ['לא לקחת', 'leave out'] }[decision][he ? 0 : 1];
      run('INSERT INTO changes (project_id, text, created) VALUES (?, ?, ?)', id, `${r.url}: ${at.text} (${word}). ${said}`, now());
      touch(id);
      return done(id, { ok: true, effect: { fields: [], reopens: 'change', text: afterG1(he) }, changed: true });
    }
    notBusy(id);
    Object.assign(at, { decision, correction: said });
    run('UPDATE refs SET points_json = ? WHERE project_id = ? AND n = ?', JSON.stringify(points), id, r.n);
    reopen(p, he ? `תיקון לדוגמה ${r.url}, "${at.text}": ${said}` : `A correction to the example ${r.url}, "${at.text}": ${said}`);
    addLog(id, 'answer-changed', `A point of ${reference} was corrected.`);
    return done(id, { ok: true, effect: { fields: [], reopens: 'playback', text: he ? 'רשמנו את התיקון. נחזור אליך לאישור שהבנו נכון.' : 'We noted the correction. We will come back to you to confirm that we understood.' }, changed: true });
  });

  // Changing an answer that was given. Before G1 the fields that rest on it are emptied and the
  // summary is no longer the agreed one; after G1 the agreed work changes only by a change request.
  const changeAnswer = ({ project: id, round, id: itemId, preview = false, ...given } = {}) => write(() => {
    const p = openProjectOr(id);
    const asked = Number.isInteger(round) ? one("SELECT * FROM rounds WHERE project_id = ? AND n = ? AND status = 'answered'", id, round) : null;
    const items = asked ? parse(asked.items_json) : [];
    const item = items.find((i) => i.id === itemId) || no('answers', 'This question was not answered yet.');
    const answer = checkAnswer(item, given);
    const spec = parse(p.spec_json);
    const touched = spec.fields.filter((f) => f.from && f.from.round === round && f.from.item === itemId);
    const agreed = passed(id, 'G1');
    const he = p.language !== 'en';
    const names = touched.map((f) => f.title).join(', ');
    const effect = {
      fields: touched.map((f) => f.id), reopens: agreed ? 'change' : 'playback',
      text: agreed
        ? afterG1(he)
        : (he ? `${names ? `נעדכן באפיון: ${names}. ` : ''}אחר כך נחזור אליך לאישור שהבנו נכון.` : `${names ? `We will update in the specification: ${names}. ` : ''}Then we will come back to you to confirm that we understood.`),
    };
    if (preview !== false) return { silent: true, value: { ok: true, effect, changed: false } };
    if (agreed) {
      const said = [answer.choice === null ? '' : item.options[answer.choice], answer.text.trim(), answer.delegated ? (he ? 'לא יודע, תמליצו' : 'I don\'t know, recommend') : ''].filter(Boolean).join('. ');
      run('INSERT INTO changes (project_id, text, created) VALUES (?, ?, ?)', id, `${item.text} ${said}`, now());
      touch(id);
      return done(id, { ok: true, effect, changed: true });
    }
    notBusy(id);
    item.answer = { ...answer, answered: iso(now()) };
    run('UPDATE rounds SET items_json = ? WHERE project_id = ? AND n = ?', JSON.stringify(items), id, round);
    for (const f of touched) Object.assign(f, { status: 'empty', text: '', from: null });
    spec.version += 1;
    saveSpec(id, spec);
    reopen(p, he ? `התשובה השתנתה: ${item.text}` : `An answer changed: ${item.text}`);
    addLog(id, 'answer-changed', `An answer of round ${round} was changed.`);
    return done(id, { ok: true, effect, changed: true });
  });

  const answerQuestions = ({ project: id, questions, answers } = {}) => write(() => {
    const p = openProjectOr(id);
    const open = openQuestionsOf(id);
    if (!open || open.id !== questions) no('questions-closed', 'These questions are not open.');
    const items = parse(open.items_json);
    const given = byItem(items, answers);
    const kept = items.map((item) => {
      const text = textOf(given.get(item.id).text, 'The answer', { max: 4000 });
      if (!item.free_text && !item.options.includes(text)) no('answers', `"${item.text}" is answered with one of its choices.`);
      return { id: item.id, text };
    });
    run("UPDATE questions SET answers_json = ?, status = 'answered', answered = ? WHERE id = ?", JSON.stringify(kept), now(), questions);
    stopWaiting(p);
    addLog(id, 'answered', 'The questions were answered.');
    return done(id);
  });

  // The rules of a decision that do not depend on its words, shared by the slip and the decision.
  function decidable(gateId, decision) {
    const found = Number.isInteger(gateId) ? one('SELECT * FROM gates WHERE id = ?', gateId) : null;
    if (!found) no('no-gate', 'There is no such gate.');
    if (found.status !== 'open') no('gate-closed', found.status === 'decided' ? 'This gate was already decided.' : 'This gate was withdrawn.');
    const p = openProjectOr(found.project_id);
    if (!DECISIONS.includes(decision)) no('decision', 'This is not one of the decisions of a gate.');
    const gate = gateRow(found);
    specMustBeWhole(p, gate.covers);
    if (PASSES.includes(decision) && gate.checks.some((c) => c.mandatory && c.ok !== true)) no('check-failed', 'A mandatory check of this gate is not met.');
    return { gate, p };
  }
  function gateSlipFacts(gateId, decision) {
    try {
      const { gate, p } = decidable(gateId, decision);
      return { ok: true, gate: gate.id, project: p.id, title: gate.title };
    } catch (error) {
      if (error instanceof Refusal) return { ok: false, refused: [{ rule: error.rule, message: error.message }] };
      throw error;
    }
  }
  const decideGate = ({ gate: gateId, decision, text = null, seat, seat_kind: seatKind } = {}) => write(() => {
    const { gate, p } = decidable(gateId, decision);
    if (seat !== undefined && seat !== null && seat !== gate.seat) no('seat', `This gate is decided by the ${gate.seat}.`);
    if (!SEAT_KINDS.includes(seatKind)) no('seat', 'The decision does not say who decided.');
    // The engine answers only for the company's own gates, never for a person.
    if (seatKind === 'engine' && gate.seat !== 'company') no('seat', 'This gate is decided by a person.');
    const needs = ['go_with_change', 'recycle'].includes(decision);
    const conditions = textOf(text, needs ? 'What to change' : 'The note', { min: needs ? 1 : 0, max: 8000 }) || null;
    const at = now();
    run("UPDATE gates SET status = 'decided', decision = ?, conditions = ?, seat_kind = ?, decided = ? WHERE id = ?", decision, conditions, seatKind, at, gate.id);
    for (const covered of gate.covers) {
      const { n } = one('SELECT COUNT(*) + 1 AS n FROM gate_decisions WHERE project_id = ? AND gate = ?', p.id, covered);
      run('INSERT INTO gate_decisions (gate_id, project_id, gate, n, decision, conditions, seat, seat_kind, decided) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        gate.id, p.id, covered, n, decision, conditions, gate.seat, seatKind, at);
    }
    stopWaiting(p);
    if (decision === 'hold') run("UPDATE projects SET state = 'held', hold_reason = ? WHERE id = ?", conditions, p.id);
    if (decision === 'kill') run("UPDATE projects SET state = 'closed' WHERE id = ?", p.id);
    addLog(p.id, 'gate', `${gate.gate}: ${decision} (${seatKind}).`);
    return done(p.id);
  });

  const requestChange = ({ project: id, text } = {}) => write(() => {
    openProjectOr(id);
    // Nothing would act on it any more, so it is refused and not kept in silence.
    if (passed(id, 'G4')) no('accepted', 'The result is already accepted. Open a new project for this change.');
    const { lastInsertRowid } = run('INSERT INTO changes (project_id, text, created) VALUES (?, ?, ?)', id, textOf(text, 'The change', { max: 8000 }), now());
    touch(id);
    return done(id, { ok: true, change: Number(lastInsertRowid) });
  });
  const hold = ({ project: id, reason = null } = {}) => write(() => {
    const p = openProjectOr(id);
    if (!['active', 'waiting'].includes(p.state)) no('state', p.state === 'held' ? 'The project is already on hold.' : 'There is no work to hold.');
    run("UPDATE projects SET state = 'held', hold_reason = ?, updated = ? WHERE id = ?", textOf(reason, 'The reason', { min: 0, max: 1000 }) || null, now(), id);
    addLog(id, 'held', 'The project was put on hold.');
    return done(id);
  });
  const resume = ({ project: id } = {}) => write(() => {
    const p = openProjectOr(id);
    if (p.state !== 'held') no('state', 'The project is not on hold.');
    run('UPDATE projects SET state = ?, hold_reason = NULL, updated = ? WHERE id = ?', openThing(id) ? 'waiting' : 'active', now(), id);
    addLog(id, 'resumed', 'The project was resumed.');
    return done(id);
  });
  const setSettings = (patch) => write(() => {
    if (!isObject(patch) || !Object.keys(patch).length) no('settings', 'There is nothing to set.');
    for (const [key, given] of Object.entries(patch)) {
      let value = given;
      if (key === 'language') { if (!['he', 'en'].includes(value)) no('language', 'The language is Hebrew or English.'); }
      else if (key === 'client_name') value = textOf(value, 'The name', { max: 80 }).trim();
      else if (key === 'pause_pct') { if (pauseProblem(value)) no('pause_pct', `The pause line is from ${USAGE_RANGE.min} to ${USAGE_RANGE.max} percent, in steps of ${USAGE_RANGE.step}.`); }
      else no('settings', `"${String(key).slice(0, 40)}" is not a setting.`);
      run('INSERT INTO settings (key, value_json) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value_json = excluded.value_json', key, JSON.stringify(value));
    }
    return done(null, { ok: true, settings: settings() });
  });
  function doc(id, relPath) {
    const refuse = (rule, message) => ({ ok: false, refused: [{ rule, message }] });
    const p = row(id);
    if (!p) return refuse('no-project', 'There is no such project.');
    if (typeof relPath !== 'string' || !TEXT_DOCS.includes(path.posix.extname(relPath).toLowerCase())) return refuse('no-doc', 'There is no such document.');
    const got = store.readDocFile(paths(id).repo, relPath);
    if (!got.ok) return got.why === 'too-big' ? refuse('too-big', 'The document is larger than 1 MB.') : refuse('no-doc', 'There is no such document.');
    return { ok: true, path: got.path, title: docTitle(got.path, p.language), text: got.bytes.toString('utf8'), updated: iso(got.updated) };
  }

  // ---- What the orchestrator records.
  function paths(id) {
    const p = row(id);
    if (!p) return null;
    const dir = path.join(root, 'clients', p.client_id, p.id);
    return { root: dir, repo: path.join(dir, 'repo'), units: path.join(dir, 'units'), evidence: path.join(dir, 'evidence') };
  }
  function plainProject(p) {
    const out = {};
    for (const [key, value] of Object.entries(p)) {
      if (key === 'n' || key === 'key') continue;
      if (key.endsWith('_json')) out[key.slice(0, -5)] = parse(value); else out[key] = value;
    }
    return out;
  }
  function facts(id) {
    const p = row(id);
    if (!p) return null;
    const { opening, spec, ...plain } = plainProject(p);
    const asked = all('SELECT * FROM questions WHERE project_id = ? ORDER BY id', id)
      .map((r) => ({ id: r.id, stage: r.stage, items: parse(r.items_json), answers: parse(r.answers_json), status: r.status, created: r.created, answered: r.answered }));
    const said = lastPlayback(id);
    return {
      project: plain, stages: stagesOf(id),
      units: all('SELECT * FROM units WHERE project_id = ? ORDER BY n', id).map((u) => ({ ...unitView(u), ref: u.ref, spec: parse(u.spec_json), branch: u.branch })),
      runs: all('SELECT * FROM runs WHERE project_id = ? ORDER BY n', id).map(({ n, project_id: owner, unit_id: unit, usage_json: usage, result_json: result, ...r }) => ({ ...r, project: owner, unit, usage: parse(usage), result: parse(result) })),
      gates: all('SELECT * FROM gates WHERE project_id = ? ORDER BY id', id).map(({ project_id: owner, ...g }) => gateRow(g)),
      decisions: all('SELECT gate_id, gate, n, decision, conditions, seat, seat_kind, decided FROM gate_decisions WHERE project_id = ? ORDER BY id', id).map((d) => ({ ...d })),
      questions: asked,
      answers: asked.flatMap((r) => (r.answers || []).map((a) => ({ questions: r.id, stage: r.stage, id: a.id, question: r.items.find((i) => i.id === a.id).text, text: a.text }))),
      changes: all('SELECT id, text, status, created FROM changes WHERE project_id = ? ORDER BY id', id).map((c) => ({ ...c })),
      opening,
      interview: { rounds: all('SELECT * FROM rounds WHERE project_id = ? ORDER BY n', id).map((r) => ({ ...roundView(r), asked: r.asked, answered: r.answered })) },
      playback: said && { ...playbackView(said), asked: said.asked, answered: said.answered },
      spec,
      references: referencesOf(id),
      messages: all("SELECT id, text, created FROM messages WHERE project_id = ? AND who = 'person' ORDER BY id DESC LIMIT 20", id).reverse().map((m) => ({ ...m })),
    };
  }
  const activeProjects = () => all("SELECT p.*, c.name AS client_name FROM projects p JOIN clients c ON c.id = p.client_id WHERE p.state = 'active' ORDER BY p.n")
    .map((p) => { const { opening, spec, ...plain } = plainProject(p); return plain; });

  // A run's number of attempts is counted inside one round of its unit; for a step of the whole
  // project a round ends when a gate sends the work back or an answer changes what is asked.
  function roundOf(id, unit) {
    if (unit) return unit.rounds;
    return one("SELECT COUNT(*) AS n FROM gates WHERE project_id = ? AND decision IN ('recycle', 'go_with_change')", id).n
      + one('SELECT COUNT(*) AS n FROM playbacks WHERE project_id = ?', id).n
      + one("SELECT COUNT(*) AS n FROM rounds WHERE project_id = ? AND status = 'answered'", id).n
      + one("SELECT COUNT(*) AS n FROM questions WHERE project_id = ? AND status = 'answered'", id).n
      + one("SELECT COUNT(*) AS n FROM log WHERE project_id = ? AND kind = 'answer-changed'", id).n;
  }
  const startRun = ({ project: id, unit = null, stage, step, role, mode } = {}) => write(() => {
    const p = openProjectOr(id);
    if (p.state !== 'active') no('not-active', `The project is ${p.state}, so no run starts.`);
    if (runningOf(id)) no('run-running', 'A run of this project is already at work.');
    if (![step, role, mode].every((w) => typeof w === 'string' && WORD.test(w)) || !STAGE.test(stage)) no('shape', 'A run needs a stage, a step, a role and a mode.');
    const u = unit === null ? null : one('SELECT * FROM units WHERE id = ? AND project_id = ?', unit, id) || no('no-unit', 'There is no such unit in this project.');
    if ((u || mode === 'build') && !passed(id, 'G2')) no('not-approved', 'Nothing is built before the scope and the estimate are approved (G2).');
    const round = roundOf(id, u);
    const { n: attempt } = one('SELECT COUNT(*) + 1 AS n FROM runs WHERE project_id = ? AND unit_id IS ? AND step = ? AND round = ?', id, unit, step, round);
    const n = store.nextNumber(db, 'run');
    run('INSERT INTO runs (n, id, project_id, unit_id, stage, step, role, mode, round, attempt, started) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', n, `r-${n}`, id, unit, stage, step, role, mode, round, attempt, now());
    touch(id);
    return done(id, `r-${n}`);
  });
  const finishRun = (id, { status, session = null, model = null, usage = null, result = null, error = null } = {}) => write(() => {
    const r = typeof id === 'string' ? one('SELECT * FROM runs WHERE id = ?', id) : null;
    if (!r) no('no-run', 'There is no such run.');
    if (!['done', 'failed', 'interrupted'].includes(status)) no('shape', 'A run ends as done, failed or interrupted.');
    // A late word from a run that was already closed changes nothing.
    if (r.status !== 'running') no('run-ended', 'This run already ended.');
    run('UPDATE runs SET status = ?, ended = ?, session = ?, model = ?, usage_json = ?, result_json = ?, error = ? WHERE id = ?',
      status, now(), session, model, usage === null ? null : JSON.stringify(usage), result === null ? null : JSON.stringify(result), error === null ? null : String(error).slice(0, 8000), id);
    touch(r.project_id);
    return done(r.project_id);
  });
  const interruptRunning = () => write(() => {
    const ids = all("SELECT id FROM runs WHERE status = 'running' ORDER BY n").map((r) => r.id);
    run("UPDATE runs SET status = 'interrupted', ended = ? WHERE status = 'running'", now());
    return { changed: null, silent: !ids.length, value: ids };
  });

  const jsonOrNull = (v) => (v === null ? null : JSON.stringify(v));
  const PATCH = {
    title: (v) => ['title', textOf(v, 'The title', { max: 120 }).trim()],
    size: (v) => ['size', SIZES.includes(v) ? v : no('shape', 'The size is XS, S, M or L.')],
    playbook: (v) => ['playbook', v === null || WORD.test(v) ? v : no('shape', 'The playbook has no plain name.')],
    state: (v) => ['state', STATES.includes(v) ? v : no('shape', 'This is not a state of a project.')],
    stage: (v) => ['stage', STAGE.test(v) ? v : no('shape', 'This is not a stage.')],
    step: (v) => ['step', v === null || WORD.test(v) ? v : no('shape', 'The step has no plain name.')],
    lock: (v) => ['lock_json', jsonOrNull(v)],
    lock_hash: (v) => ['lock_hash', v === null || /^[0-9a-f]{64}$/.test(v) ? v : no('shape', 'The lock\'s hash is not a sha256.')],
    hold_reason: (v) => ['hold_reason', v === null ? null : textOf(v, 'The reason', { max: 1000 })],
    result: (v) => ['result_json', jsonOrNull(v)],
    package: (v) => ['package_json', jsonOrNull(v)],
    journey: (v) => ['journey_json', v === null || isObject(v) ? jsonOrNull(v) : no('shape', 'The journey is not a record.')],
  };
  const setProject = (id, patch) => write(() => {
    const p = projectOr(id);
    if (!isObject(patch)) no('shape', 'There is nothing to set.');
    if (patch.state !== undefined && patch.state !== p.state) {
      if (OVER.includes(p.state)) no('project-closed', 'This project is closed.');
      if (p.state === 'held' && !OVER.includes(patch.state)) no('project-held', 'Only a person resumes a project that is on hold.');
      if (['active', 'live'].includes(patch.state) && openThing(id)) no('already-waiting', 'The project waits for an answer.');
    }
    for (const [key, value] of Object.entries(patch)) {
      if (!Object.hasOwn(PATCH, key)) no('shape', `"${key}" cannot be set on a project.`);
      const [column, kept] = PATCH[key](value);
      run(`UPDATE projects SET ${column} = ? WHERE id = ?`, kept, id);
    }
    // What must be filled follows the size and the kind of work.
    if (patch.size !== undefined || patch.playbook !== undefined) {
      const fresh = row(id);
      const spec = parse(fresh.spec_json);
      for (const f of specFields(fresh)) spec.fields.find((o) => o.id === f.id).mandatory = f.mandatory;
      saveSpec(id, spec);
    }
    // The compiled process says which stages this project goes through. One that already began stays.
    if (patch.lock && Array.isArray(patch.lock.stages)) {
      const ids = patch.lock.stages.map((s) => (isObject(s) ? s.id || s.stage : s)).filter((s) => typeof s === 'string' && STAGE.test(s));
      if (ids.length) {
        for (const s of all("SELECT stage FROM stages WHERE project_id = ? AND status = 'todo'", id)) if (!ids.includes(s.stage)) run('DELETE FROM stages WHERE project_id = ? AND stage = ?', id, s.stage);
        for (const s of ids) run('INSERT OR IGNORE INTO stages (project_id, stage) VALUES (?, ?)', id, s);
      }
    }
    touch(id);
    return done(id);
  });
  const setStage = (id, stage, status) => write(() => {
    projectOr(id);
    if (typeof stage !== 'string' || !STAGE.test(stage) || !['todo', 'active', 'waiting', 'done'].includes(status)) no('shape', 'This is not a stage and its status.');
    const at = now();
    run('INSERT OR IGNORE INTO stages (project_id, stage) VALUES (?, ?)', id, stage);
    run('UPDATE stages SET status = ?, started = ?, ended = ? WHERE project_id = ? AND stage = ?', status,
      status === 'todo' ? null : (one('SELECT started FROM stages WHERE project_id = ? AND stage = ?', id, stage).started || at), status === 'done' ? at : null, id, stage);
    touch(id);
    return done(id);
  });

  // The plan of the build. The given id is kept as `ref`; the id used everywhere else (and as a
  // folder's name) is made here and carries the project, so two projects can never meet in one.
  const saveUnits = (id, units) => write(() => {
    openProjectOr(id);
    if (!passed(id, 'G2')) no('not-approved', 'No unit is saved before the scope and the estimate are approved (G2).');
    const seen = new Set();
    if (!listOf(units, 'The units', 60).length) no('shape', 'There is no unit.');
    const out = [];
    for (const u of units) {
      oneId(u, seen, 'the units');
      const title = textOf(u.title, 'A unit\'s title', { max: 200 });
      const spec = JSON.stringify(u.spec === undefined ? {} : u.spec);
      const old = one('SELECT * FROM units WHERE project_id = ? AND (ref = ? OR id = ?)', id, u.id, u.id);
      if (old) {
        // A unit whose task changed after it began is not the same unit: a new one takes its place,
        // with its own id, folder and count of rounds. The runs of the old one stay on record.
        if (old.status === 'todo' || old.spec_json === spec) {
          run('UPDATE units SET title = ?, spec_json = ? WHERE id = ?', title, spec, old.id);
          out.push({ ref: old.ref, id: old.id });
          continue;
        }
        run('DELETE FROM units WHERE id = ?', old.id);
      }
      const n = store.nextNumber(db, 'unit');
      const unitId = `${id}-u-${store.nextNumber(db, `unit-of-${id}`)}`;
      const ref = old ? old.ref : u.id;
      run('INSERT INTO units (n, id, project_id, ref, title, spec_json) VALUES (?, ?, ?, ?, ?, ?)', n, unitId, id, ref, title, spec);
      out.push({ ref, id: unitId });
    }
    for (const u of all("SELECT id FROM units WHERE project_id = ? AND status = 'todo'", id)) if (!out.some((k) => k.id === u.id)) run('DELETE FROM units WHERE id = ?', u.id);
    touch(id);
    return done(id, { ok: true, units: out });
  });
  const UNIT_PATCH = {
    status: (v) => ['status', ['todo', 'building', 'review', 'passed', 'stuck'].includes(v) ? v : no('shape', 'This is not a status of a unit.')],
    rounds: (v) => ['rounds', Number.isInteger(v) && v >= 0 ? v : no('shape', 'The rounds are a whole number.')],
    branch: (v) => ['branch', v], commit: (v) => ['commit_hash', v], tests: (v) => ['tests_json', jsonOrNull(v)],
    reviews: (v) => ['reviews_json', JSON.stringify(listOf(v, 'The reviews', 50))],
  };
  const setUnit = (unitId, patch) => write(() => {
    const u = typeof unitId === 'string' ? one('SELECT * FROM units WHERE id = ?', unitId) : null;
    if (!u) no('no-unit', 'There is no such unit.');
    if (!isObject(patch)) no('shape', 'There is nothing to set.');
    for (const [key, value] of Object.entries(patch)) {
      if (!Object.hasOwn(UNIT_PATCH, key)) no('shape', `"${key}" cannot be set on a unit.`);
      const [column, kept] = UNIT_PATCH[key](value);
      run(`UPDATE units SET ${column} = ? WHERE id = ?`, kept, unitId);
    }
    touch(u.project_id);
    return done(u.project_id);
  });

  const openGate = (id, { gate, covers, title, text, recommendation, evidence = [], checks = [], seat } = {}) => write(() => {
    const p = mayAsk(id);
    if (runningOf(id)) no('run-running', 'A run of this project is still at work.');
    if (typeof gate !== 'string' || !/^[GR]\d(\+[GR]\d)*$/.test(gate)) no('shape', 'This is not a gate.');
    const list = gate.split('+');
    if (new Set(list).size !== list.length || (covers !== undefined && (!Array.isArray(covers) || [...covers].sort().join() !== [...list].sort().join()))) no('shape', 'The gate and what it covers are not the same.');
    if (!SEATS.includes(seat)) no('shape', 'The gate does not say who decides.');
    if (!DECISIONS.includes(recommendation)) no('shape', 'The gate has no recommendation.');
    const said = textOf(text, 'The gate\'s text', { max: 4000 });
    if (words(said) > 150) no('gate-text', 'The gate\'s text is longer than 150 words.');
    for (const c of listOf(checks, 'The checks', 100)) if (!isObject(c) || typeof c.id !== 'string' || typeof c.mandatory !== 'boolean' || typeof c.ok !== 'boolean') no('shape', 'A check does not say yes or no.');
    const failed = checks.filter((c) => c.mandatory && !c.ok);
    if (failed.length) no('check-failed', `The gate does not open: ${failed.map((c) => c.text || c.id).join('; ')}.`);
    specMustBeWhole(p, list);
    const pack = { covers: list, title: textOf(title, 'The gate\'s title', { max: 200 }), text: said, recommendation, evidence: listOf(evidence, 'The evidence', 50) };
    const { n } = one('SELECT COUNT(*) + 1 AS n FROM gates WHERE project_id = ? AND gate = ?', id, gate);
    const { lastInsertRowid } = run('INSERT INTO gates (project_id, gate, n, package_json, checks_json, seat, opened) VALUES (?, ?, ?, ?, ?, ?, ?)', id, gate, n, JSON.stringify(pack), JSON.stringify(checks), seat, now());
    startWaiting(p);
    addLog(id, 'gate', `${gate} opened.`);
    return done(id, { ok: true, id: Number(lastInsertRowid) });
  });
  const askQuestions = (id, stage, items) => write(() => {
    const p = mayAsk(id);
    if (typeof stage !== 'string' || !STAGE.test(stage)) no('shape', 'This is not a stage.');
    const { lastInsertRowid } = run('INSERT INTO questions (project_id, stage, items_json, created) VALUES (?, ?, ?, ?)', id, stage, JSON.stringify(checkItems(items, 10, false)), now());
    startWaiting(p);
    return done(id, { ok: true, id: Number(lastInsertRowid) });
  });
  const askRound = (id, { intro, items } = {}) => write(() => {
    const p = mayAsk(id);
    const asked = checkItems(items, 5, true).map((i) => ({ ...i, ref: referenceOf(id, i.ref) ? i.ref : null, answer: null }));
    const { n } = one('SELECT COUNT(*) + 1 AS n FROM rounds WHERE project_id = ?', id);
    run('INSERT INTO rounds (project_id, n, intro, items_json, asked) VALUES (?, ?, ?, ?, ?)', id, n, textOf(intro, 'The opening words', { max: 2000 }), JSON.stringify(asked), now());
    startWaiting(p);
    return done(id, { ok: true, id: n });
  });
  const offerPlayback = (id, { sections, assumptions } = {}) => write(() => {
    const p = mayAsk(id);
    const spec = parse(p.spec_json);
    // Nothing is said back as understood while a field that must be filled is empty.
    const empty = spec.fields.filter((f) => f.mandatory && f.status === 'empty');
    if (empty.length) no('spec-incomplete', `Not everything is known yet: ${empty.map((f) => f.title).join('; ')}.`);
    const seen = new Set();
    if (!listOf(sections, 'The sections', 30).length) no('shape', 'The summary is empty.');
    const parts = sections.map((s) => {
      oneId(s, seen, 'the sections');
      return { id: s.id, title: textOf(s.title, 'A section\'s title', { max: 200 }), text: textOf(s.text, 'A section', { max: 8000 }) };
    });
    const shown = checkAssumptions(assumptions === undefined ? spec.assumptions : assumptions).map((a) => ({ ...a, confirmed: false }));
    const { n } = one('SELECT COUNT(*) + 1 AS n FROM playbacks WHERE project_id = ?', id);
    run('INSERT INTO playbacks (project_id, n, sections_json, assumptions_json, asked) VALUES (?, ?, ?, ?, ?)', id, n, JSON.stringify(parts), JSON.stringify(shown), now());
    startWaiting(p);
    return done(id, { ok: true, id: n });
  });

  const updateSpec = (id, patch) => write(() => {
    const p = openProjectOr(id);
    if (!isObject(patch)) no('shape', 'There is nothing to set.');
    const spec = parse(p.spec_json);
    for (const [key, value] of Object.entries(patch)) {
      if (key === 'fields') {
        const list = Array.isArray(value) ? value : isObject(value) ? Object.entries(value).map(([fid, f]) => ({ ...f, id: fid })) : no('shape', 'The fields must be a list.');
        for (const f of list) {
          const old = spec.fields.find((o) => isObject(f) && o.id === f.id) || no('shape', 'The specification has no such field.');
          const next = { ...old, ...(f.status === undefined ? {} : { status: f.status }), ...(f.text === undefined ? {} : { text: textOf(f.text, 'A field', { min: 0, max: 8000 }) }), ...(f.from === undefined ? {} : { from: f.from }) };
          if (!['empty', 'assumed', 'confirmed'].includes(next.status)) no('shape', 'A field is empty, assumed or confirmed.');
          if (next.status === 'empty') Object.assign(next, { text: '', from: null });
          else if (!next.text.trim()) no('shape', `The field "${old.id}" says it is filled and has no words.`);
          if (next.from !== null && (!isObject(next.from) || !Number.isInteger(next.from.round) || typeof next.from.item !== 'string')) no('shape', 'A field comes from an item of a round, or from nothing.');
          if (next.from) next.from = { round: next.from.round, item: next.from.item };
          Object.assign(old, next);
        }
      } else if (key === 'requirements') {
        const seen = new Set();
        spec.requirements = listOf(value, 'The requirements', 200).map((r) => {
          oneId(r, seen, 'the requirements');
          return { id: r.id, text: textOf(r.text, 'A requirement', { max: 4000 }), priority: textOf(r.priority, 'The priority', { max: 40 }), refs: listOf(r.refs === undefined ? [] : r.refs, 'The references', 40).map((x) => textOf(x, 'A reference', { max: 100 })), accept: listOf(r.accept === undefined ? [] : r.accept, 'The acceptance criteria', 50).map((a) => textOf(a, 'An acceptance criterion', { max: 2000 })) };
        });
      } else if (key === 'assumptions') {
        // Only the person confirms an assumption, and only in the words he was shown.
        spec.assumptions = checkAssumptions(value).map((a) => ({ ...a, confirmed: spec.assumptions.some((o) => o.id === a.id && o.text === a.text && o.confirmed) }));
      } else if (['in_scope', 'out_of_scope', 'open_questions'].includes(key)) {
        spec[key] = listOf(value, key, 200);
      } else no('shape', `"${key}" is not a part of the specification.`);
    }
    spec.version += 1;
    saveSpec(id, spec);
    return done(id, { ok: true, version: spec.version });
  });

  // What the engine learned of a site. With an id it updates that one, without an id it adds one
  // (a result of the search). The pages' text goes to a file of evidence and into no view.
  const saveReference = (id, given) => write(() => {
    openProjectOr(id);
    if (!isObject(given)) no('shape', 'There is nothing to save.');
    if (given.origin !== undefined && !['client', 'search'].includes(given.origin)) no('shape', 'A site comes from the client or from the search.');
    if (given.status !== undefined && !REF_STATUS.includes(given.status)) no('shape', 'This is not a status of a site.');
    const ref = given.id === undefined || given.id === null ? newReference(id, checkLink(given.url), given.origin || 'search') : given.id;
    const old = referenceOf(id, ref) || no('no-reference', 'There is no such site in this project.');
    const set = (column, value) => run(`UPDATE refs SET ${column} = ? WHERE project_id = ? AND n = ?`, value, id, old.n);
    if (given.status !== undefined) set('status', given.status);
    if (given.reason !== undefined) set('reason', given.reason === null ? null : textOf(given.reason, 'The reason', { max: 1000 }));
    if (given.read_at !== undefined) {
      const at = typeof given.read_at === 'string' ? Date.parse(given.read_at) : given.read_at;
      if (at !== null && !Number.isFinite(at)) no('shape', 'The time of reading is not a time.');
      set('read_at', at);
    } else if (['read', 'partly', 'failed'].includes(given.status)) set('read_at', now());
    if (given.look_seen !== undefined) set('look_seen', given.look_seen === true ? 1 : 0);
    if (given.look_from !== undefined) set('look_from', ['code', 'screen'].includes(given.look_from) ? given.look_from : null);
    if (given.design !== undefined) set('design_json', given.design ? JSON.stringify(given.design) : null);
    if (given.breakdown !== undefined) set('breakdown_json', jsonOrNull(checkBreakdown(given.breakdown)));
    if (given.points !== undefined) set('points_json', JSON.stringify(checkPoints(given.points, parse(old.points_json))));
    if (given.pages !== undefined) {
      const pages = listOf(given.pages, 'The pages', 10).map((x) => {
        if (!isObject(x) || typeof x.url !== 'string' || typeof x.ok !== 'boolean') no('shape', 'A page has no address or does not say whether it was read.');
        return { url: x.url.slice(0, 2000), title: String(x.title ?? '').slice(0, 300), ok: x.ok, reason: x.reason === null || x.reason === undefined ? null : String(x.reason).slice(0, 1000), text: typeof x.text === 'string' ? x.text : null };
      });
      set('pages_json', JSON.stringify(pages.map(({ text, ...shown }) => shown)));
      const read = pages.filter((x) => x.text !== null);
      if (read.length) {
        const dir = path.join(paths(id).evidence, 'references');
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
        const file = path.join(dir, `${ref}.json`);
        fs.writeFileSync(`${file}.new`, JSON.stringify(read.map(({ url, title, text }) => ({ url, title, text }))), { mode: 0o600 });
        fs.renameSync(`${file}.new`, file);
      }
    }
    touch(id);
    return done(id, { ok: true, id: ref });
  });
  // The text of every page that was read for a project: [{ reference, url, title, text }].
  function pagesOf(id) {
    const place = paths(id);
    if (!place) return [];
    return referencesOf(id).flatMap((r) => {
      let raw;
      try { raw = fs.readFileSync(path.join(place.evidence, 'references', `${r.id}.json`), 'utf8'); } catch (error) {
        if (error.code === 'ENOENT') return [];
        throw error;
      }
      return JSON.parse(raw).map((x) => ({ reference: r.id, ...x }));
    });
  }

  const setChange = (changeId, status) => write(() => {
    const c = Number.isInteger(changeId) ? one('SELECT * FROM changes WHERE id = ?', changeId) : null;
    if (!c) no('no-change', 'There is no such change.');
    if (typeof status !== 'string' || !WORD.test(status)) no('shape', 'The status has no plain name.');
    run('UPDATE changes SET status = ? WHERE id = ?', status, changeId);
    touch(c.project_id);
    return done(c.project_id);
  });
  const writeDoc = (id, relPath, text) => write(() => {
    projectOr(id);
    if (typeof text !== 'string') no('text', 'A document is text.');
    const bytes = Buffer.from(text, 'utf8');
    if (bytes.length > store.MAX_DOC) no('too-big', 'The document is larger than 1 MB.');
    const kept = store.writeDocFile(paths(id).repo, relPath, bytes);
    if (!kept.ok) no('path', 'A document is written only inside the project\'s own documents.');
    touch(id);
    return done(id, { ok: true, path: kept.path });
  });
  const recordUsage = (reading) => write(() => {
    if (!isObject(reading)) no('shape', 'There is no reading.');
    const part = (w) => (isObject(w) && Number.isFinite(w.pct) && w.pct >= 0 && w.pct <= 100 ? { pct: w.pct, resetsAt: Number.isFinite(w.resetsAt) ? w.resetsAt : null } : null);
    const fresh = { session: part(reading.session), week: part(reading.week), at: Number.isFinite(reading.at) ? reading.at : now() };
    if (!fresh.session && !fresh.week) no('shape', 'The reading names no window.');
    // A reading may name one window only; the other keeps what was last known of it.
    run('INSERT INTO usage (ts, reading_json) VALUES (?, ?)', fresh.at, JSON.stringify(merge(latestUsage(), fresh)));
    return done(null);
  });
  function runDir(runId) {
    if (typeof runId !== 'string' || !one('SELECT id FROM runs WHERE id = ?', runId)) return null;
    const dir = path.join(root, 'runs', runId);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    return dir;
  }

  return {
    home, project, openProject, addLink, correctReference, say, answerRound, changeAnswer, answerPlayback, answerQuestions, gateSlipFacts, decideGate, requestChange, hold, resume, setSettings, doc,
    facts, activeProjects, startRun, finishRun, interruptRunning, setProject, setStage, saveUnits, setUnit, openGate, askQuestions, askRound, offerPlayback, updateSpec, saveReference, pagesOf,
    setChange, writeDoc, recordUsage, latestUsage, paths, runDir,
    log: (id, kind, text) => write(() => { addLog(id, kind, text); return { silent: true, value: { ok: true } }; }),
    setEngineInfo(info) { engine = { ...engine, ...info }; },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    close() { db.close(); },
  };
}

module.exports = { openCompany };
