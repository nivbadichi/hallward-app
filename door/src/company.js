'use strict';
// The company's part of the door (docs/adr/0054): what the window reads and sends when the door was
// opened for the company and not for a town. The door has checked the token, the address and the
// origin before anything here is reached. Nothing of the company is decided here: the store and the
// orchestrator are the engine's (engine/src/company), and this file starts no program.
//
//   GET  /company                       the whole company, for the first screen
//   GET  /company/project?id=           one project
//   GET  /company/doc?project=&path=    one document of a project: { path, title, text }
//   POST /company/open                  a new project, from the opening form (8 MB at most, for its files)
//   POST /company/round|change-answer|playback|answers|say|change|hold|resume|settings
//   POST /company/add-link|correct-reference   an example the person likes; the door only hands the address on, it never opens it
//   POST /company/gate-slip             { gate, decision, text } -> { slip, expires }
//   POST /company/gate                  { gate, decision, text, slip, signature }
//   POST /company/preview               { project } -> { url }  (src/preview.js)
//
// The answer at a gate is bound as the guarded yes is (docs/adr/0039 decision 4, src/slip.js): a slip
// made here, for one gate, one decision and the exact words sent with it, good once and for two
// minutes, signed by the owner's key. A gate slip has its own first line, so it can never be taken for
// the slip of a question, nor the other way round. Its text, lines joined by "\n":
//
//   HallWard gate slip 1
//   gate: <number>
//   decision: <go | go_with_change | recycle | hold | kill>
//   project: <project id>
//   seat: <client | owner | company>
//   text: <sha256 of the words, as UTF-8, 64 hex characters>
//   issued: <ISO time>
//   expires: <ISO time, issued + 120 seconds>
//   nonce: <64 hex characters>

const crypto = require('node:crypto');
const path = require('node:path');
const { createSlipBook, canonicalBytes, SLIP_LIFE_MS } = require('./slip');
const { signedBy } = require('./owner-key');
const { createPreviews } = require('./preview');

const OPEN_MAX_BYTES = 8 * 1024 * 1024;
const HEAD = 'HallWard gate slip 1';
const DECISIONS = Object.freeze(['go', 'go_with_change', 'recycle', 'hold', 'kill']);
const ID = /^[A-Za-z0-9_-]{1,64}$/;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNumber = (n) => Number.isSafeInteger(n) && n > 0;
const isId = (v) => typeof v === 'string' && ID.test(v);
const isText = (v) => typeof v === 'string';
const refused = (rule, message) => ({ ok: false, refused: [{ rule, message }] });
const wordsHash = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');

// The refusals this file names itself.
const STATUS = Object.freeze({
  'not-understood': 400, 'no-such-project': 404, 'no-such-document': 404, 'nothing-to-show': 409, 'cannot-listen': 503,
  'gate-needs-a-slip': 403, 'slip-unknown': 403, 'slip-not-signed': 403, 'slip-used': 409, 'slip-for-another-gate': 409,
  'slip-too-old': 409, 'slip-not-plain': 409, 'no-owner-key': 409, 'gate-closed': 409, 'too-big': 413,
});
// What the store calls a request it could not read (engine/src/company/projects.js): the words, not the moment.
const MISREAD = new Set(['key', 'shape', 'text', 'kind', 'links', 'files', 'answers', 'decision', 'language', 'settings', 'pause_pct', 'seat', 'client']);
// The store names its own refusals. One not listed is told apart by how its name reads; the rest are
// "not now", which is what a refusal of a well-formed request means.
function statusOf(rule) {
  const name = String(rule);
  if (Object.hasOwn(STATUS, name)) return STATUS[name];
  if (MISREAD.has(name)) return 400;
  if (/^no-(project|gate|doc)$|^(no-such|unknown)-|-(not-found|unknown)$/.test(name)) return 404;
  if (/(^|-)busy$/.test(name)) return 503;
  if (/(^|-)too-(big|large)$/.test(name)) return 413;
  if (/-(empty|not-understood|too-long|missing|invalid)$|^(empty|bad|invalid)-/.test(name)) return 400;
  return 409;
}

// { base, townsDir, claude, plan: true, testSeat }: why it may not be used, or null.
function companySettingProblem(setting) {
  if (!isObject(setting) || !Object.keys(setting).every((name) => ['base', 'townsDir', 'claude', 'plan', 'testSeat'].includes(name))) return 'the company setting is { base, townsDir, claude, plan: true, testSeat }';
  if (!isText(setting.base) || !path.isAbsolute(setting.base)) return 'the company\'s folder is an absolute path';
  if (setting.townsDir != null && (!isText(setting.townsDir) || !path.isAbsolute(setting.townsDir))) return 'the folder of the old towns is an absolute path';
  if (!isText(setting.claude) || !setting.claude) return 'the company needs the command that starts Claude';
  if (setting.plan !== true) return 'the company works on the person\'s own Claude plan only: plan is true';
  if (setting.testSeat !== undefined && typeof setting.testSeat !== 'boolean') return 'testSeat is true or false';
  return null;
}

function makeGateSlip({ gate, decision, project, seat, text, now }) {
  if (!isNumber(gate) || !DECISIONS.includes(decision) || !isId(project) || !isId(seat)) return null;
  const expiresMs = now.getTime() + SLIP_LIFE_MS;
  const expires = new Date(expiresMs).toISOString();
  const bytes = Buffer.from([
    HEAD, `gate: ${gate}`, `decision: ${decision}`, `project: ${project}`, `seat: ${seat}`, `text: ${wordsHash(text)}`,
    `issued: ${now.toISOString()}`, `expires: ${expires}`, `nonce: ${crypto.randomBytes(32).toString('hex')}`,
  ].join('\n'), 'utf8');
  // `question` is the slip book's name for what a slip is for; this book holds gates only.
  return { bytes, wire: bytes.toString('base64url'), question: gate, expiresMs, expires };
}

// `opened` is what the engine gave: { company, wake, close, usage, settled }.
function createCompanyRoutes({ opened, setting, now, say, send, readBody, announce, ownerKey }) {
  const { company } = opened;
  const slips = createSlipBook(); // its own book: a gate's number is never a question's
  const previews = createPreviews({ base: setting.base, say });
  const testSeat = setting.testSeat === true;

  const no = (req, res, answer) => {
    const list = answer && Array.isArray(answer.refused) && answer.refused.length ? answer.refused : refused('refused', 'this was not taken').refused;
    send(req, res, statusOf(list[0].rule), { refused: list.map(({ rule, message }) => ({ rule, message })) });
  };
  const notUnderstood = (req, res, shape) => no(req, res, refused('not-understood', `this is sent as JSON: ${shape}`));
  const wake = () => {
    Promise.resolve().then(() => opened.wake()).catch((error) => say(`The company could not go on: ${error.message}.`));
  };
  const changed = (project) => { announce('company', { project }); wake(); };

  async function body(req, res, shape, max) {
    const read = await readBody(req, `this is sent as JSON: ${shape}`, max);
    if (!read.ok) {
      const tooBig = read.refused[0].rule === 'too-big';
      if (tooBig) res.on('finish', () => req.destroy());
      send(req, res, tooBig ? 413 : 400, { refused: read.refused }, tooBig ? { connection: 'close' } : {});
      return undefined;
    }
    if (!isObject(read.value)) { notUnderstood(req, res, shape); return undefined; }
    return read.value;
  }

  // What the store read, or the refusal for it: nothing found, or the store's own words.
  const found = (value, rule, message) => {
    if (value === null || value === undefined) return refused(rule, message);
    return value.ok === false ? value : { ok: true, value };
  };
  const theProject = async (id) => found(isId(id) ? await company.project(id) : null, 'no-such-project', 'there is no such project');
  const picked = (value, names) => Object.fromEntries(names.filter((name) => value[name] !== undefined).map((name) => [name, value[name]]));

  // ---- reads ----
  async function home(req, res) { send(req, res, 200, await company.home()); }
  async function project(req, res, query) {
    const seen = await theProject(query.get('id'));
    if (!seen.ok) { no(req, res, seen); return; }
    send(req, res, 200, seen.value);
  }
  async function doc(req, res, query) {
    const id = query.get('project');
    const where = query.get('path');
    const plain = isText(where) && where.length <= 512 && !/[\\:\u0000-\u001f]/.test(where) && where.split('/').every((part) => part && !part.startsWith('.'));
    const seen = found(isId(id) && plain ? await company.doc(id, where) : null, 'no-such-document', 'there is no such document');
    if (!seen.ok) { no(req, res, seen); return; }
    const { path: at, title, text } = seen.value;
    send(req, res, 200, { path: at, title, text });
  }

  // ---- changes that need no signature. Each: the shape said when it is not understood, whether it is,
  // the store's method, and what is handed to it. ----
  const list = Array.isArray;
  const optional = (v, is) => v === undefined || v === null || is(v);
  const CHANGES = {
    round: { shape: '{ "project", "round", "answers": [...] }', is: (v) => isId(v.project) && isNumber(v.round) && list(v.answers), call: (v) => company.answerRound(picked(v, ['project', 'round', 'answers'])) },
    playback: { shape: '{ "project", "n", "decision", "text" }', is: (v) => isId(v.project) && isNumber(v.n) && isText(v.decision) && optional(v.text, isText), call: (v) => company.answerPlayback(picked(v, ['project', 'n', 'decision', 'text'])) },
    say: { shape: '{ "key", "text", "project" }', is: (v) => isText(v.key) && isText(v.text) && isId(v.project), call: (v) => company.say({ key: v.key, text: v.text, project: v.project, who: 'person' }) },
    answers: { shape: '{ "project", "questions", "answers": [...] }', is: (v) => isId(v.project) && isNumber(v.questions) && list(v.answers), call: (v) => company.answerQuestions(picked(v, ['project', 'questions', 'answers'])) },
    change: { shape: '{ "project", "text" }', is: (v) => isId(v.project) && isText(v.text), call: (v) => company.requestChange(picked(v, ['project', 'text'])) },
    'add-link': { shape: '{ "project", "url" }', is: (v) => isId(v.project) && isText(v.url), call: (v) => company.addLink(picked(v, ['project', 'url'])) },
    'correct-reference': { shape: '{ "project", "reference", "point", "decision", "text" }', is: (v) => isId(v.project) && isId(v.reference) && isId(v.point) && isText(v.decision) && optional(v.text, isText), call: (v) => company.correctReference(picked(v, ['project', 'reference', 'point', 'decision', 'text'])) },
    hold: { shape: '{ "project" }', is: (v) => isId(v.project), call: (v) => company.hold(picked(v, ['project'])) },
    resume: { shape: '{ "project" }', is: (v) => isId(v.project), call: (v) => company.resume(picked(v, ['project'])) },
    settings: { shape: '{ "language", "client_name", "pause_pct" }', is: (v) => optional(v.language, isText) && optional(v.client_name, isText) && optional(v.pause_pct, Number.isFinite), call: (v) => company.setSettings(picked(v, ['language', 'client_name', 'pause_pct'])) },
  };
  const changeRoute = (name) => async (req, res) => {
    const { shape, is, call } = CHANGES[name];
    const value = await body(req, res, shape);
    if (value === undefined) return;
    if (!is(value)) { notUnderstood(req, res, shape); return; }
    const done = await call(value);
    if (!done || done.ok === false) { no(req, res, done); return; }
    const id = value.project === undefined ? null : value.project;
    send(req, res, 200, { done: true, project: id });
    changed(id);
  };

  async function openRoute(req, res) {
    const shape = '{ "key", "kind", "need", "who_for", "have", "deadline", "links": [...], "files": [{ "name", "base64" }] }';
    const value = await body(req, res, shape, OPEN_MAX_BYTES);
    if (value === undefined) return;
    const words = ['who_for', 'have', 'deadline'];
    const good = isText(value.key) && isText(value.kind) && isText(value.need) && words.every((name) => optional(value[name], isText))
      && optional(value.links, (v) => list(v) && v.every(isText))
      && optional(value.files, (v) => list(v) && v.every((file) => isObject(file) && isText(file.name) && isText(file.base64)));
    if (!good) { notUnderstood(req, res, shape); return; }
    const done = await company.openProject({
      key: value.key, kind: value.kind, need: value.need,
      ...Object.fromEntries(words.map((name) => [name, value[name] || ''])),
      links: value.links || [], files: (value.files || []).map(({ name, base64 }) => ({ name, base64 })),
    });
    if (!done || done.ok === false) { no(req, res, done); return; }
    const id = isObject(done.project) ? done.project.id : (done.project || done.id);
    // The same press sent twice makes one project; the second time says so and changes nothing.
    const created = done.created !== false;
    send(req, res, created ? 201 : 200, { created, project: id });
    if (created) changed(id); else wake();
  }

  async function changeAnswer(req, res) {
    const shape = '{ "project", "round", "id", "choice", "text", "delegated", "preview": true or false }';
    const value = await body(req, res, shape);
    if (value === undefined) return;
    if (!isId(value.project) || !isNumber(value.round) || !isText(value.id) || !optional(value.choice, Number.isSafeInteger) || !optional(value.text, isText)
      || !optional(value.delegated, (v) => typeof v === 'boolean') || !optional(value.preview, (v) => typeof v === 'boolean')) { notUnderstood(req, res, shape); return; }
    const done = await company.changeAnswer(picked(value, ['project', 'round', 'id', 'choice', 'text', 'delegated', 'preview']));
    if (!done || done.ok === false) { no(req, res, done); return; }
    const was = done.changed === true;
    send(req, res, 200, { effect: done.effect, changed: was });
    if (was) changed(value.project); // a look at what would change is no change
  }

  // ---- the answer at a gate ----
  const GATE_SHAPE = `{ "gate": <number>, "decision": one of ${DECISIONS.join(', ')}, "text": the words or "" }`;
  const readsAsGate = (v) => isNumber(v.gate) && DECISIONS.includes(v.decision) && optional(v.text, isText);
  // The store says whether this gate takes this decision now, and for which project and seat.
  const factsOf = async (gate, decision) => {
    const facts = await company.gateSlipFacts(gate, decision);
    if (!facts) return refused('no-such-gate', `there is no gate ${gate}`);
    if (facts.ok === false || facts.seat) return facts;
    // The seat is the gate's own, as the project shows it.
    const view = await company.project(facts.project);
    return { ...facts, seat: view && view.gate && view.gate.id === gate ? view.gate.seat : null };
  };

  async function gateSlip(req, res) {
    const value = await body(req, res, GATE_SHAPE);
    if (value === undefined) return;
    if (!readsAsGate(value)) { notUnderstood(req, res, GATE_SHAPE); return; }
    const facts = await factsOf(value.gate, value.decision);
    if (facts.ok === false) { no(req, res, facts); return; }
    const made = makeGateSlip({ gate: value.gate, decision: value.decision, project: facts.project, seat: facts.seat, text: value.text || '', now: now() });
    if (!made) { no(req, res, refused('slip-not-plain', 'a slip could not be made for this gate')); return; }
    slips.keep(made);
    send(req, res, 201, { slip: made.wire, expires: made.expires });
  }

  async function gate(req, res) {
    const value = await body(req, res, GATE_SHAPE);
    if (value === undefined) return;
    if (!readsAsGate(value)) { notUnderstood(req, res, GATE_SHAPE); return; }
    const text = value.text || '';
    const facts = await factsOf(value.gate, value.decision);
    if (facts.ok === false) { no(req, res, facts); return; }
    // A door opened for a test never records an answer as a person's, signed or not.
    let kind = testSeat ? 'test' : 'person';
    // Only when neither came at all: half a slip or a wrong one is refused on a test door too.
    if (testSeat && value.slip == null && value.signature == null) {
      kind = 'test';
    } else {
      // From here until the slip is spent nothing is awaited, so two answers never pass the same slip.
      if (!isText(value.slip) || !value.slip || !isText(value.signature) || !value.signature) { no(req, res, refused('gate-needs-a-slip', 'an answer at a gate is taken only with a slip and the owner\'s signature of it')); return; }
      const bytes = canonicalBytes(value.slip);
      const seen = bytes ? slips.look(bytes) : { state: 'unknown' };
      if (seen.state === 'unknown') { no(req, res, refused('slip-unknown', 'this door did not make that slip, or it was replaced')); return; }
      if (seen.state === 'spent') { no(req, res, refused('slip-used', 'that slip was used once already')); return; }
      const start = [HEAD, `gate: ${value.gate}`, `decision: ${value.decision}`, `project: ${facts.project}`, `seat: ${facts.seat}`, `text: ${wordsHash(text)}`, 'issued: '].join('\n');
      if (seen.question !== value.gate || !bytes.toString('utf8').startsWith(start)) { no(req, res, refused('slip-for-another-gate', 'that slip is for another gate, another decision or other words')); return; }
      if (now().getTime() > seen.expiresMs) { no(req, res, refused('slip-too-old', 'that slip is older than two minutes')); return; }
      const key = ownerKey();
      if (key === null) { no(req, res, refused('no-owner-key', 'the door was not handed the owner\'s key')); return; }
      if (!signedBy(key, bytes, value.signature)) { no(req, res, refused('slip-not-signed', 'the slip is not signed by the owner\'s key')); return; }
      slips.spend(seen.hash); // whatever comes of the answer, this slip is never good again
    }
    const done = await company.decideGate({ gate: value.gate, decision: value.decision, text, seat: facts.seat, seat_kind: kind });
    if (!done || done.ok === false) { no(req, res, done); return; }
    slips.drop(value.gate);
    send(req, res, 200, { decided: true, gate: value.gate, decision: value.decision, project: facts.project, seat_kind: kind });
    changed(facts.project);
  }

  async function preview(req, res) {
    const shape = '{ "project" }';
    const value = await body(req, res, shape);
    if (value === undefined) return;
    if (!isId(value.project)) { notUnderstood(req, res, shape); return; }
    const seen = await theProject(value.project);
    if (!seen.ok) { no(req, res, seen); return; }
    // The store may name the folder itself; otherwise it is found where the plan puts it.
    const named = typeof company.previewFolder === 'function' ? await company.previewFolder(value.project) : null;
    const made = await previews.open(seen.value, named);
    if (!made.ok) { no(req, res, made); return; }
    send(req, res, 200, { url: made.url });
  }

  const ROUTES = {
    '/company': ['GET', home],
    '/company/project': ['GET', project],
    '/company/doc': ['GET', doc],
    '/company/open': ['POST', openRoute],
    '/company/change-answer': ['POST', changeAnswer],
    '/company/gate-slip': ['POST', gateSlip],
    '/company/gate': ['POST', gate],
    '/company/preview': ['POST', preview],
    ...Object.fromEntries(Object.keys(CHANGES).map((name) => [`/company/${name}`, ['POST', changeRoute(name)]])),
  };

  return {
    // Answers the request and returns true, or returns false when the company has no such address.
    async handle(req, res, url) {
      if (!Object.hasOwn(ROUTES, url.pathname)) return false;
      const [method, route] = ROUTES[url.pathname];
      if (req.method !== method) send(req, res, 405, { refused: [{ rule: 'wrong-method', message: `${url.pathname} does not take ${req.method}` }] });
      else await route(req, res, url.searchParams);
      return true;
    },
    wake,
    settled: async () => { if (typeof opened.settled === 'function') await opened.settled(); },
    async close() {
      await previews.close();
      if (typeof opened.close === 'function') await opened.close();
    },
  };
}

module.exports = { createCompanyRoutes, companySettingProblem, makeGateSlip, wordsHash, statusOf, DECISIONS, OPEN_MAX_BYTES };
