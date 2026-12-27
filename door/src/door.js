'use strict';
// The door (docs/adr/0037, docs/adr/0038): the one small program that listens. It checks who is
// asking, calls one engine operation, and says when the town's data was written. The engine
// itself still listens to nothing.
//
//   openDoor({ townDir, dataDir, agentFiles, host, port, beyond, origins, token, ownerKey, now, say, busyMs })
//     -> { ok: true, door: { url, host, port, tokenFile, close(), settled(), setOwnerKey({ n, e }) } }
//      | { ok: false, refused: [{ rule, message }] }      nothing was opened
//
//   token      only when the program that started the door hands it one (docs/adr/0039 decision 3):
//              the door then uses that token, writes no token file, and tokenFile is null
//   agentFiles the folder the engine writes the agents' compiled files to when the door changes the town
//              (the day's budget): by default `agent-files` beside the data folder, as the app lays
//              a town out. It must be apart from the town and the data folder, as the engine demands.
//   ownerKey   { n, e }: the owner's public RSA key, the modulus and the exponent, big-endian, each as
//              base64url without padding (docs/adr/0039 decision 4). It may also be handed later, once
//              per life of the door, with door.setOwnerKey({ n, e }), which returns { ok: true } (the
//              same key again is taken again) or { ok: false, reason } (a key the door does not accept,
//              or a different key than the first). No answer ever repeats the key.
//
//   company    { base, townsDir, claude, plan: true, testSeat }: the door opens the company and not a town
//              (docs/adr/0054, src/company.js). Then no town, no data folder and no way of a town's real
//              runs is given, the token is handed in, and the town's addresses below are not there; the
//              line, and the checks before every request, are the same.
//
//   close()    closes the server and every open line, and does not wait for a waking: a waking
//              that is cut is taken over by the next waker (docs/adr/0036)
//   settled()  waits for every waking the door called (for the tests)
//
// What it answers, each request with the door's token in the Authorization header:
//   GET  /town /agents /jobs /runs /questions /change-log /money /starter   the town's own record, as JSON
//   GET  /line        one open line of changes (server-sent events): "changed" whenever the
//                     door wrote the town's data, and when a waking it called has ended
//   POST /sentence    { key, text }: the owner's sentence for the lead (src/sentence.js), then
//                     one waking (engine/src/awake.js) with the stand-in playing every agent
//   POST /slip        { question }: for an open question of the kind yes whose job waits, a slip
//                     (src/slip.js) to be signed with the owner's key: one use, two minutes
//   POST /answer      { question, answer }: "no" with the token alone; "yes" only with the slip and
//                     the owner's signature of it (the rules are named in the README)
//   POST /run-budget  { amount }: what one run may cost, dollars 0.5 to 20 in halves, through the
//                     engine's own "budget" operation for the scope "run" (src/run-budget.js)
//   POST /day-budget  { amount }: the town's daily ceiling, whole dollars 1 to 20, through the
//                     engine's own "budget" operation (src/day-budget.js)
//
// The door holds no logic of the town: every read is the engine's own read, the changes go
// through the engine's own gates, and the waking is the engine's own. This file never starts Claude
// or any other program. The body it hands a waking is the stand-in (src/stand-in-lead.js), except in
// the setting of the person's own computer, where a sentence may ask for a real run
// (docs/adr/0040): the engine's own file for that (src/real-run.js) is then asked for the body.
// And it has no timer of its own: nothing is looked at by the clock.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { reachProblem, portProblem, LOOPBACK, DEFAULT_HOST, DEFAULT_PORT } = require('./reach');
const { makeToken, givenTokenProblem, writeToken, proofProblem, loopbackHosts } = require('./proof');
const { READS, Unreadable } = require('./reads');
const { sayToLead } = require('./sentence');
const { makeSlip, createSlipBook, canonicalBytes } = require('./slip');
const { parseOwnerKey, signedBy } = require('./owner-key');
const { standInLead } = require('./stand-in-lead');
const { createCompanyRoutes, companySettingProblem } = require('./company');
const { amountFrom, setDayBudget, statusOf, SHAPE: DAY_BUDGET_SHAPE } = require('./day-budget');
const { amountFrom: runAmountFrom, setRunBudget, SHAPE: RUN_BUDGET_SHAPE } = require('./run-budget');
const { pauseFrom, setUsageGuard, SHAPE: USAGE_GUARD_SHAPE } = require('./usage-guard');
const usageOf = require('../../engine/src/usage');
const usageLog = require('../../engine/src/usage-log');
const { billingOf } = require('../../engine/src/limits');
const { loadTown } = require('../../engine/src/town');
const { createRealRun } = require('../../engine/src/real-run');
const { dataFolderProblem, openData, withTownHeld } = require('../../engine/src/data-folder');
const { stayAwake } = require('../../engine/src/awake');
const { createQueue } = require('../../engine/src/jobs');
const { answerQuestion } = require('../../engine/src/questions');

const BODY_MAX_BYTES = 32 * 1024;
const LINE = '/line';
const SENTENCE = '/sentence';
const SLIP = '/slip';
const ANSWER = '/answer';
const DAY_BUDGET = '/day-budget';
const RUN_BUDGET = '/run-budget';
const USAGE = '/usage';
const USAGE_GUARD = '/usage-guard';
const KNOWN = new Set([...Object.keys(READS), LINE, SENTENCE, SLIP, ANSWER, DAY_BUDGET, RUN_BUDGET, USAGE, USAGE_GUARD]);
// A reading of the owner's Claude limits is asked for again only when it is older than this: asking is free, but takes a few seconds.
const USAGE_FRESH_MS = 45 * 1000;

// The engine's refusals of an event, as answers a page understands.
const STATUS_OF = Object.freeze({
  'sentence-empty': 400,
  'event-not-understood': 400,
  'town-interrupted': 409,
  'town-refused': 409,
  'town-busy': 503,
  'data-folder': 500,
});

// The refusals of the slip and the answer, each with its own name and the status a page understands.
const GUARD_STATUS = Object.freeze({
  'question-not-understood': 400,
  'answer-not-understood': 400,
  'no-such-question': 404,
  'question-closed': 409,
  'not-a-yes-question': 409,
  'job-not-waiting': 409,
  'slip-not-plain': 409,
  'yes-needs-a-slip': 403,
  'slip-unknown': 403,
  'slip-used': 409,
  'slip-for-another-question': 409,
  'slip-too-old': 409,
  'no-owner-key': 409,
  'slip-not-signed': 403,
  'town-busy': 503,
  'real-run-outside-own-computer': 409,
  'real-run-needs-a-gatekeeper': 409,
});

const refusal = (rule, message) => ({ ok: false, refused: [{ rule, message }] });
const isQuestionNumber = (n) => Number.isSafeInteger(n) && n > 0;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// One exact origin: scheme://host or scheme://host:port, nothing after it. A browser sends
// "null" for a page with no origin of its own (a file, a sandbox): it is never allowed.
const ORIGIN = /^[a-z][a-z0-9+.-]*:\/\/(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(:[0-9]{1,5})?$/i;
const isOrigin = (o) => typeof o === 'string' && ORIGIN.test(o);

// What belongs to a town and is never given beside a company.
const TOWN_SETTINGS = ['townDir', 'dataDir', 'agentFiles', 'ownComputer', 'wakeWith'];

// The company as the engine opens it. Loaded only here, so a door of a town never loads it.
const engineCompany = (given) => require('../../engine/src/company').openCompanyDoor(given);

function townProblem({ townDir, dataDir }) {
  if (typeof townDir !== 'string' || !fs.existsSync(townDir) || !fs.statSync(townDir).isDirectory()) return refusal('town-folder', 'the town\'s folder was not found');
  const wrongData = dataFolderProblem(townDir, dataDir);
  return wrongData ? refusal('data-folder', wrongData) : null;
}

function companyProblem(settings) {
  const wrong = companySettingProblem(settings.company);
  if (wrong) return refusal('company', wrong);
  if (TOWN_SETTINGS.some((name) => settings[name] != null)) return refusal('company', 'a door opens the company or a town, never both');
  if (!Object.hasOwn(settings, 'token')) return refusal('company', 'the company is opened by the app, which hands the door its token');
  if (settings.beyond) return refusal('company', 'the company answers on this computer only');
  return null;
}

function settingsProblem({ host, port, beyond, origins }) {
  const wrongReach = reachProblem(host, { beyond });
  if (wrongReach) return refusal('beyond-this-computer', wrongReach);
  const wrongPort = portProblem(port);
  if (wrongPort) return refusal('port', wrongPort);
  if (!Array.isArray(origins) || !origins.every(isOrigin)) {
    return refusal('origins', 'the allowed origins are a list of exact origins, each scheme://host or scheme://host:port with nothing after it, such as http://127.0.0.1:5173; "*" and "null" are never one');
  }
  return null;
}

async function openDoor(settings = {}) {
  // The waking's body is chosen here and nowhere else: the stand-in, or, only in the setting of
  // the person's own computer and only for a sentence that asks for a real run, Claude (below).
  // Nobody can hand in another body.
  if (Object.hasOwn(settings, 'body')) {
    return refusal('no-body', 'the door takes no body: every job it wakes is done by the stand-in unless a real run is asked for in the setting of the person\'s own computer');
  }
  const {
    townDir, dataDir, agentFiles = null, host = DEFAULT_HOST, port = DEFAULT_PORT, beyond = false, origins = [],
    now = () => new Date(), say = () => {}, busyMs, ownComputer = null,
    // A seam for the tests only: what runs one waking. It is always handed the stand-in, and the
    // starting command never sets it.
    wakeWith = stayAwake,
    // The company instead of a town (docs/adr/0054), and a seam for the tests only: what opens it.
    company = null, makeCompany = engineCompany,
  } = settings;
  const wrong = (company === null ? townProblem({ townDir, dataDir }) : companyProblem(settings)) || settingsProblem({ host, port, beyond, origins });
  if (wrong) return wrong;
  if (typeof wakeWith !== 'function') return refusal('waking', 'a waking is a function');
  if (agentFiles !== null && (typeof agentFiles !== 'string' || !agentFiles)) return refusal('agent-files', 'the folder of the agent files is a path');
  const outDir = company !== null ? null : agentFiles === null ? path.join(path.dirname(path.resolve(dataDir)), 'agent-files') : agentFiles;
  // The setting of the person's own computer (docs/adr/0040, docs/adr/0045): { work, claude } for the
  // key way, { work, claude, plan: true } for the plan way. Only with it may a sentence ask for a real
  // run: in the plan way at once, on the person's own Claude plan; in the key way only once the app
  // has named a gatekeeper that holds a key.
  let realRun = null;
  if (ownComputer !== null) {
    const shaped = ownComputer && typeof ownComputer === 'object' && !Array.isArray(ownComputer)
      && Object.keys(ownComputer).every((name) => ['work', 'claude', 'plan'].includes(name));
    const made = shaped
      ? createRealRun({ townDir, work: ownComputer.work, claude: ownComputer.claude, plan: ownComputer.plan === undefined ? false : ownComputer.plan, say })
      : { ok: false, reason: 'the setting for the person\'s own computer is { work, claude } or { work, claude, plan: true }' };
    if (!made.ok) return refusal('own-computer', made.reason);
    realRun = made.real;
  }
  // Which jobs were asked for as a real run (docs/adr/0040 decision 8): the jobs a sentence made
  // when it said "real": true, and what grows out of them (a job made out of one of those). Each job
  // is done by the kind of body it asked for, never by the door's life: a sentence that did not ask
  // is done by the stand-in whatever was asked before it. Kept in memory: a door that is opened
  // again does every job with the stand-in until a sentence asks again.
  const realJobs = new Set();
  const asksForReal = (job) => realRun !== null && job !== null && typeof job === 'object' && (realJobs.has(job.id) || (job.parent_job != null && realJobs.has(job.parent_job)) || (job.parent != null && realJobs.has(job.parent)));
  // Asks the gatekeeper itself, with the launch secret, whether it is up and holds a key. Anything
  // but a plain yes (nobody there, a wrong answer, a slow one) is a no.
  function holdsKey() {
    const gate = realRun === null ? null : realRun.gatekeeper();
    if (gate === null) return Promise.resolve(false);
    return new Promise((resolve) => {
      const url = new URL('/gatekeeper/health', gate.address);
      const req = http.request({ host: url.hostname, port: url.port, path: url.pathname, method: 'GET', headers: { 'x-api-key': gate.secret }, timeout: 3000, agent: false }, (res) => {
        const parts = [];
        res.on('data', (part) => parts.push(part));
        res.on('end', () => resolve(res.statusCode === 200 && Buffer.concat(parts).toString('utf8').includes('holds a key')));
        res.on('error', () => resolve(false));
      });
      req.on('timeout', () => { req.destroy(); resolve(false); });
      req.on('error', () => resolve(false));
      req.end();
    });
  }
  // Whether a real run may start now. The plan way needs nothing more: the person signed in to his
  // own Claude program himself, and a run that finds him signed out fails as Claude says. The key way
  // needs its gatekeeper there, holding a key.
  const ready = () => (realRun !== null && realRun.way === 'plan' ? Promise.resolve(true) : holdsKey());
  // Where the owner's two Claude limits stand (docs/adr/0050): asked of Claude itself in the plan way, at most every
  // 45 seconds, one asking at a time. Nothing is spent by asking. `null` when it cannot be had (no Claude, not signed
  // in to a plan, no answer in time); then nothing is held back for want of a reading.
  let usageSeen = { reading: null, at: 0 };
  let usageAsking = null;
  function readUsage() {
    if (realRun === null || realRun.way !== 'plan') return Promise.resolve(null);
    if (Date.now() - usageSeen.at < USAGE_FRESH_MS) return Promise.resolve(usageSeen.reading);
    if (usageAsking === null) {
      usageAsking = realRun.probeUsage()
        .catch(() => null)
        .then((reading) => { usageSeen = { reading, at: Date.now() }; usageAsking = null; return reading; });
    }
    return usageAsking;
  }
  // A token that was handed in is used as it is and never written anywhere.
  const given = Object.hasOwn(settings, 'token');
  if (given && givenTokenProblem(settings.token)) return refusal('token', givenTokenProblem(settings.token));

  // Otherwise the token is made now and written to its file only once the door really listens,
  // so a door that could not open never replaces the token of one that did.
  const token = given ? settings.token : makeToken();
  // The owner's public key, set once per life of the door; and the slips this door has made.
  let owner = null;
  const slips = createSlipBook();
  function setOwnerKey(given) {
    const parsed = parseOwnerKey(given);
    if (!parsed.ok) return { ok: false, reason: parsed.reason };
    if (owner !== null) return parsed.same(owner) ? { ok: true } : { ok: false, reason: 'a different owner key was already handed to this door' };
    owner = parsed;
    return { ok: true };
  }
  // The app names its gatekeeper once, as { address, secret } (docs/adr/0040). Only a door opened in
  // the setting of the person's own computer takes it. The secret is never said back.
  function setGatekeeper(given) {
    if (realRun === null) return { ok: false, reason: 'this door was not opened in the setting of the person\'s own computer' };
    return realRun.setGatekeeper(given);
  }
  if (Object.hasOwn(settings, 'ownerKey')) {
    const keyed = setOwnerKey(settings.ownerKey);
    if (!keyed.ok) return refusal('owner-key', keyed.reason);
  }
  const lines = new Set();
  const wakings = new Set();
  let hosts = null;

  const corsFor = (req) => (req.headers.origin !== undefined && origins.includes(req.headers.origin)
    ? { 'access-control-allow-origin': req.headers.origin, vary: 'Origin' } : {});

  function send(req, res, status, body, extra = {}) {
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...corsFor(req),
      ...extra,
    });
    res.end(JSON.stringify(body));
  }

  // Tells every open line that the town's data was written.
  function announce(what, more = {}) {
    const text = `event: changed\ndata: ${JSON.stringify({ what, ...more, at: now().toISOString() })}\n\n`;
    for (const res of lines) res.write(text);
  }

  // One waking (docs/adr/0036), with the stand-in. Whatever it comes to, the lines hear when it ends.
  function wake() {
    const waking = Promise.resolve()
      .then(async () => {
        // One body for the waking, which chooses for each job: a job that asked for a real run is
        // done for real: in the plan way at once, in the key way only while the gatekeeper is there
        // with a key (asked for each job); every other job is done by the stand-in. A real job whose
        // gatekeeper has gone fails, charged nothing, and is tried again by the town's own rules;
        // nothing else does it in its place.
        const stand = standInLead();
        // On the owner's own plan his limits are read first, once for this waking (docs/adr/0050).
        const seenUsage = realRun !== null && realRun.way === 'plan' && realJobs.size > 0 ? await readUsage() : null;
        const chosen = async (call) => {
          if (!asksForReal(call.job)) return stand(call);
          if (!(await ready())) return { outcome: 'failed', error: 'the real run did not start: the gatekeeper is not there with a key', charge: 0 };
          return realRun.body()(call);
        };
        chosen.label = stand.label;
        chosen.planWay = (job) => realRun !== null && realRun.way === 'plan' && asksForReal(job);
        chosen.usageReading = () => seenUsage;
        // The worker asks this for each job: only a job that asked for a real run has the rules of the person's own computer.
        chosen.ownComputer = (job) => {
          if (!asksForReal(job)) return false;
          realJobs.add(job.id);
          return true;
        };
        return wakeWith({ townDir, dataDir, body: chosen, clock: () => now().getTime() });
      })
      .then((done) => {
        if (done && done.ok === false) say(`The waking stopped: ${(done.refused || []).map((r) => r.message).join('; ')}.`);
        return done;
      }, (error) => {
        say(`The waking failed: ${error.message}.`);
        return { ok: false, error };
      })
      .then((done) => {
        wakings.delete(waking);
        announce('waking-ended');
        return done;
      });
    wakings.add(waking);
    return waking;
  }

  function readBody(req, shape = 'a sentence is sent as JSON: { "key": ..., "text": ... }', maxBytes = BODY_MAX_BYTES) {
    return new Promise((resolve) => {
      if (!/^application\/json(;|$)/i.test(String(req.headers['content-type'] || ''))) {
        req.resume();
        resolve(refusal('not-json', shape));
        return;
      }
      const parts = [];
      let size = 0;
      let over = false;
      req.on('data', (part) => {
        if (over) return;
        size += part.length;
        // Past the limit nothing more is read: the answer is given at once, and the request is
        // cut once the answer has gone out.
        if (size > maxBytes) { over = true; req.pause(); resolve(refusal('too-big', `a request may be at most ${maxBytes} bytes`)); return; }
        parts.push(part);
      });
      req.on('end', () => {
        if (over) return;
        try { resolve({ ok: true, value: JSON.parse(Buffer.concat(parts).toString('utf8')) }); } catch { resolve(refusal('not-json', 'the request is not valid JSON')); }
      });
      req.on('error', () => resolve(refusal('not-read', 'the request could not be read')));
    });
  }

  async function sentence(req, res) {
    const body = await readBody(req);
    if (!body.ok && body.refused[0].rule === 'too-big') {
      res.on('finish', () => req.destroy());
      send(req, res, 413, { refused: body.refused }, { connection: 'close' });
      return;
    }
    if (!body.ok) { send(req, res, 400, { refused: body.refused }); return; }
    const value = body.value;
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      send(req, res, 400, { refused: refusal('not-understood', 'a sentence is sent as { "key": ..., "text": ... }').refused });
      return;
    }
    // A real run (docs/adr/0040 decision 7) is asked for by name, and only where it may be made. This
    // is looked at before the sentence is taken, so a refused request leaves nothing in the town.
    if (value.real !== undefined && typeof value.real !== 'boolean') {
      send(req, res, 400, { refused: refusal('not-understood', '"real" is true or false').refused });
      return;
    }
    if (value.real === true) {
      if (realRun === null) { refuseWith(req, res, 'real-run-outside-own-computer', 'a real run is asked for only in the setting of the person\'s own computer; this door does every job with the stand-in'); return; }
      if (!(await ready())) { refuseWith(req, res, 'real-run-needs-a-gatekeeper', 'a real run needs a gatekeeper that holds a key, and none answered'); return; }
    }
    const result = sayToLead({ townDir, dataDir, key: value.key, text: value.text, now: now(), busyMs });
    if (result.ok && value.real === true) for (const made of result.jobs || []) realJobs.add(made.id);
    if (!result.ok) {
      send(req, res, STATUS_OF[result.refused[0].rule] || 400, { refused: result.refused });
      return;
    }
    if (!result.created) {
      send(req, res, 200, { created: false, event: result.eventId, jobs: [], said: 'This sentence was already taken. Nothing new was made.' });
      // Whatever arrives through the door calls the waking (ADR-0037 decision 7), a repeat too:
      // a waking already at work only gets a knock, and one that finds nothing goes dormant.
      wake();
      return;
    }
    send(req, res, 201, { created: true, event: result.eventId, jobs: result.jobs, skipped: result.skipped, said: 'The sentence was taken.' });
    announce('written');
    wake();
  }

  // ---- The guarded yes (docs/adr/0039 decision 4) ----

  function refuseWith(req, res, rule, message) {
    send(req, res, GUARD_STATUS[rule] || 400, { refused: [{ rule, message }] });
  }

  // A JSON body that is an object, or an answer already given and undefined.
  async function objectBody(req, res, shape) {
    const body = await readBody(req, shape);
    if (!body.ok && body.refused[0].rule === 'too-big') {
      res.on('finish', () => req.destroy());
      send(req, res, 413, { refused: body.refused }, { connection: 'close' });
      return undefined;
    }
    if (!body.ok) { send(req, res, 400, { refused: body.refused }); return undefined; }
    if (!isObject(body.value)) { refuseWith(req, res, 'answer-not-understood', shape); return undefined; }
    return body.value;
  }

  // The question as the engine holds it, when it is an open question of the kind yes: { question }
  // or { rule, message } for the refusal that names what is wrong.
  function openYesQuestion(db, id) {
    const question = db.prepare('SELECT id, status, kind, job_id FROM questions WHERE id = ?').get(id);
    if (!question) return { rule: 'no-such-question', message: `there is no question ${id}` };
    if (question.status !== 'open') return { rule: 'question-closed', message: `question ${id} is not open any more` };
    if (question.kind !== 'yes') return { rule: 'not-a-yes-question', message: `question ${id} is not a question that waits for a yes or a no` };
    return { question };
  }

  const SLIP_SHAPE = 'a slip is asked for as JSON: { "question": <number> }';
  const ANSWER_SHAPE = 'an answer is sent as JSON: { "question": <number>, "answer": "yes" or "no" }, and a yes also carries "slip" and "signature"';

  async function slipRoute(req, res) {
    const value = await objectBody(req, res, SLIP_SHAPE);
    if (value === undefined) return;
    if (!isQuestionNumber(value.question)) { refuseWith(req, res, 'question-not-understood', SLIP_SHAPE); return; }
    // From here to the answer nothing is awaited: the slip is kept in the same step that made it.
    const db = openData(dataDir);
    let made;
    try {
      const found = openYesQuestion(db, value.question);
      if (!found.question) { refuseWith(req, res, found.rule, found.message); return; }
      const job = found.question.job_id === null ? null : createQueue(db).get(found.question.job_id);
      if (!job || job.status !== 'waiting_approval') { refuseWith(req, res, 'job-not-waiting', `the job of question ${value.question} is not waiting for the owner's yes`); return; }
      made = makeSlip({ question: found.question, job, now: now() });
    } finally {
      db.close();
    }
    if (!made.ok) { refuseWith(req, res, made.rule, 'a slip could not be made: a value of the job is not a plain short value'); return; }
    slips.keep(made);
    send(req, res, 201, { slip: made.wire, expires: made.expires });
  }

  // What the engine says of the answer, as the door says it. Returns true when it answered.
  function sayAnswered(req, res, id, answer, held) {
    if (held.busy) { refuseWith(req, res, 'town-busy', 'another program is changing this town right now; nothing was answered, try again'); return false; }
    const done = held.result;
    if (done.rule) { refuseWith(req, res, done.rule, done.message); return false; }
    if (!done.ok) { refuseWith(req, res, 'question-closed', `the answer was not taken: ${done.reason}`); return false; }
    send(req, res, 200, {
      answered: true,
      question: id,
      answer,
      job: done.job,
      jobId: done.jobId,
      said: answer === 'yes' ? 'The yes was taken. The job is back in the queue.' : 'The no was taken. The job will not be done.',
    });
    announce('written');
    wake();
    return true;
  }

  // The one engine call that answers. A no is first held to "an open question of the kind yes" here;
  // a yes has already shown a live slip, which only a question of that kind can have.
  const engineAnswer = (id, answer) => withTownHeld(dataDir, (db) => {
    const found = answer === 'no' ? openYesQuestion(db, id) : { question: true };
    if (!found.question) return found;
    // The engine is handed the constant, never the caller's own string.
    return answerQuestion(db, { id, answer, now: () => now().getTime() });
  }, { busyMs });

  async function answerRoute(req, res) {
    const value = await objectBody(req, res, ANSWER_SHAPE);
    if (value === undefined) return;
    if (!isQuestionNumber(value.question) || typeof value.answer !== 'string') { refuseWith(req, res, 'answer-not-understood', ANSWER_SHAPE); return; }
    const word = value.answer.trim().toLowerCase();
    const id = value.question;

    // Everything from here to the end of this function is one step: nothing is awaited, so two
    // answers at the same moment can never both pass the same slip.
    if (word === 'no') {
      // A no needs the token alone, and only for an open question of the kind yes.
      if (sayAnswered(req, res, id, 'no', engineAnswer(id, 'no'))) slips.drop(id);
      return;
    }
    if (word !== 'yes') { refuseWith(req, res, 'answer-not-understood', 'the door takes a yes or a no only'); return; }

    // A yes needs the slip, signed by the owner's key. The checks, in this order.
    if (typeof value.slip !== 'string' || !value.slip || typeof value.signature !== 'string' || !value.signature) {
      refuseWith(req, res, 'yes-needs-a-slip', 'a yes is taken only with a slip and the owner\'s signature of it');
      return;
    }
    const bytes = canonicalBytes(value.slip);
    const seen = bytes ? slips.look(bytes) : { state: 'unknown' };
    if (seen.state === 'unknown') { refuseWith(req, res, 'slip-unknown', 'this door did not make that slip, or it was replaced'); return; }
    if (seen.state === 'spent') { refuseWith(req, res, 'slip-used', 'that slip was used once already'); return; }
    if (seen.question !== id) { refuseWith(req, res, 'slip-for-another-question', 'that slip is for another question'); return; }
    if (now().getTime() > seen.expiresMs) { refuseWith(req, res, 'slip-too-old', 'that slip is older than two minutes'); return; }
    if (owner === null) { refuseWith(req, res, 'no-owner-key', 'the door was not handed the owner\'s key'); return; }
    if (!signedBy(owner.key, bytes, value.signature)) { refuseWith(req, res, 'slip-not-signed', 'the slip is not signed by the owner\'s key'); return; }
    // Spent first: whatever comes of the answer, this slip is never good again.
    slips.spend(seen.hash);
    sayAnswered(req, res, id, 'yes', engineAnswer(id, 'yes'));
  }

  // The town's daily ceiling (src/day-budget.js). Written as the owner, by the engine's own operation.
  async function dayBudgetRoute(req, res) {
    const body = await readBody(req, DAY_BUDGET_SHAPE);
    if (!body.ok && body.refused[0].rule === 'too-big') {
      res.on('finish', () => req.destroy());
      send(req, res, 413, { refused: body.refused }, { connection: 'close' });
      return;
    }
    if (!body.ok) { send(req, res, 400, { refused: body.refused }); return; }
    const taken = amountFrom(body.value);
    if (!taken.ok) { send(req, res, statusOf(taken.refused[0].rule), { refused: taken.refused }); return; }
    // Nothing is awaited from here to the answer: the change is made in one step.
    const done = setDayBudget({ townDir, dataDir, outDir, amount: taken.amount, now: now(), busyMs });
    if (!done.ok) { send(req, res, statusOf(done.refused[0].rule), { refused: done.refused }); return; }
    send(req, res, 200, { set: done.set, ceiling: done.ceiling, said: done.said });
    // A ceiling that did not change wrote nothing: the line stays quiet. A new one may let a job that
    // waited for money go on, so whatever was written calls the waking (ADR-0037 decision 7).
    if (done.set) {
      announce('written');
      wake();
    }
  }

  // What one run may cost (src/run-budget.js), written the same way as the day's ceiling.
  async function runBudgetRoute(req, res) {
    const body = await readBody(req, RUN_BUDGET_SHAPE);
    if (!body.ok && body.refused[0].rule === 'too-big') {
      res.on('finish', () => req.destroy());
      send(req, res, 413, { refused: body.refused }, { connection: 'close' });
      return;
    }
    if (!body.ok) { send(req, res, 400, { refused: body.refused }); return; }
    const taken = runAmountFrom(body.value);
    if (!taken.ok) { send(req, res, statusOf(taken.refused[0].rule), { refused: taken.refused }); return; }
    const done = setRunBudget({ townDir, dataDir, outDir, amount: taken.amount, now: now(), busyMs });
    if (!done.ok) { send(req, res, statusOf(done.refused[0].rule), { refused: done.refused }); return; }
    send(req, res, 200, { set: done.set, cap: done.cap, said: done.said });
    if (done.set) {
      announce('written');
      wake();
    }
  }

  // Where the owner's Claude limits stand, for the Budget tool (docs/adr/0050): how the town is paid for, the
  // guard he set, the two windows as Claude states them, where they stand against the guard, and what a run usually
  // takes of them (an estimate from measured runs, said as one, and absent before three runs were measured).
  async function usageRoute(req, res) {
    let town;
    try { town = loadTown(townDir); } catch { send(req, res, 409, { refused: [{ rule: 'town-unreadable', message: 'the town could not be read' }] }); return; }
    const live = await readUsage();
    let stored = null;
    let samples = [];
    let db = null;
    try { db = openData(dataDir, { busyMs: 0 }); stored = usageLog.latest(db); samples = usageLog.samples(db); } catch { /* the town is held for a moment: what is known live is shown */ } finally { if (db) db.close(); }
    const reading = live || stored;
    const caps = usageOf.usageCapsOf(town.settings);
    const nowMs = now().getTime();
    const standing = usageOf.standingOf(reading, caps, nowMs);
    const shape = (w) => (w ? { pct: usageOf.pctNow(w, nowMs), resets_at: w.resetsAt === null ? null : new Date(w.resetsAt).toISOString() } : null);
    send(req, res, 200, {
      mode: billingOf(town.settings),
      way: realRun === null ? 'stand-in' : realRun.way,
      readable: live !== null,
      guard: { pause_pct: caps.pausePct, warn_pct: caps.warnPct, default_pause_pct: usageOf.USAGE_DEFAULTS.pausePct, range: { min: usageOf.USAGE_RANGE.min, max: usageOf.USAGE_RANGE.max, step: usageOf.USAGE_RANGE.step } },
      reading: reading ? { session: shape(reading.session), week: shape(reading.week), read_at: new Date(reading.at).toISOString() } : null,
      standing: { state: standing.state, window: standing.window || null, stale: standing.stale === true },
      estimate: usageOf.estimateShare(samples),
    });
  }

  // Where HallWard pauses (src/usage-guard.js), written the same way as the day's ceiling.
  async function usageGuardRoute(req, res) {
    const body = await readBody(req, USAGE_GUARD_SHAPE);
    if (!body.ok && body.refused[0].rule === 'too-big') {
      res.on('finish', () => req.destroy());
      send(req, res, 413, { refused: body.refused }, { connection: 'close' });
      return;
    }
    if (!body.ok) { send(req, res, 400, { refused: body.refused }); return; }
    const taken = pauseFrom(body.value);
    if (!taken.ok) { send(req, res, statusOf(taken.refused[0].rule), { refused: taken.refused }); return; }
    const done = setUsageGuard({ townDir, dataDir, outDir, pause: taken.pause, now: now(), busyMs });
    if (!done.ok) { send(req, res, statusOf(done.refused[0].rule), { refused: done.refused }); return; }
    send(req, res, 200, { set: done.set, pause: done.pause, said: done.said });
    if (done.set) {
      announce('written');
      wake();
    }
  }

  function openLine(req, res) {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...corsFor(req),
    });
    res.write(`event: open\ndata: ${JSON.stringify({ at: now().toISOString() })}\n\n`);
    lines.add(res);
    req.on('close', () => lines.delete(res));
  }

  async function handle(req, res) {
    const where = new URL(req.url, 'http://door').pathname;
    // A browser asks first whether a page of an allowed origin may send the token. That question
    // carries no token and is answered with nothing of the town.
    if (req.method === 'OPTIONS') {
      const origin = req.headers.origin;
      if (origin === undefined || !origins.includes(origin)) { send(req, res, 403, { refused: refusal('origin-not-allowed', 'a page from this origin may not use the door').refused }); return; }
      res.writeHead(204, {
        // The origin is one of the listed ones (checked just above, else 403), never any the page names.
        // nosemgrep: javascript.express.security.cors-misconfiguration.cors-misconfiguration
        'access-control-allow-origin': origin,
        'access-control-allow-methods': 'GET, POST',
        'access-control-allow-headers': 'authorization, content-type',
        vary: 'Origin',
      });
      res.end();
      return;
    }
    const wrongProof = proofProblem(req, { token, origins, hosts });
    if (wrongProof) { send(req, res, wrongProof.status, { refused: [{ rule: wrongProof.rule, message: wrongProof.message }] }); return; }

    if (companyRoutes !== null) {
      if (req.method === 'GET' && where === LINE) { openLine(req, res); return; }
      if (await companyRoutes.handle(req, res, new URL(req.url, 'http://door'))) return;
      if (where === LINE) { send(req, res, 405, { refused: refusal('wrong-method', `${where} does not take ${req.method}`).refused }); return; }
      send(req, res, 404, { refused: refusal('not-a-door', `the door has no ${where}`).refused });
      return;
    }

    if (req.method === 'GET' && Object.hasOwn(READS, where)) {
      try {
        send(req, res, 200, READS[where]({ townDir, dataDir, now: now() }));
      } catch (error) {
        if (error instanceof Unreadable) { send(req, res, 409, { refused: [{ rule: error.rule, message: error.message }] }); return; }
        throw error;
      }
      return;
    }
    if (req.method === 'GET' && where === LINE) { openLine(req, res); return; }
    if (req.method === 'POST' && where === SENTENCE) { await sentence(req, res); return; }
    if (req.method === 'POST' && where === SLIP) { await slipRoute(req, res); return; }
    if (req.method === 'POST' && where === ANSWER) { await answerRoute(req, res); return; }
    if (req.method === 'POST' && where === DAY_BUDGET) { await dayBudgetRoute(req, res); return; }
    if (req.method === 'POST' && where === RUN_BUDGET) { await runBudgetRoute(req, res); return; }
    if (req.method === 'POST' && where === USAGE_GUARD) { await usageGuardRoute(req, res); return; }
    if (req.method === 'GET' && where === USAGE) { await usageRoute(req, res); return; }
    if (KNOWN.has(where)) { send(req, res, 405, { refused: refusal('wrong-method', `${where} does not take ${req.method}`).refused }); return; }
    send(req, res, 404, { refused: refusal('not-a-door', `the door has no ${where}`).refused });
  }

  // The company is opened before the door listens, so a door that listens always has it.
  let companyRoutes = null;
  if (company !== null) {
    const { base, townsDir = null, claude } = company;
    let opened;
    try {
      opened = await makeCompany({ base, townsDir, claude, say, onChange: (project = null) => announce('company', { project }) });
    } catch (error) {
      return refusal('company', `the company could not be opened (${error.message})`);
    }
    companyRoutes = createCompanyRoutes({ opened, setting: company, now, say, send, readBody, announce, ownerKey: () => (owner === null ? null : owner.key) });
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((error) => {
      say(`A request failed: ${error.message}.`);
      if (!res.headersSent) send(req, res, 500, { refused: refusal('door-failed', 'the door could not answer this request').refused });
      else res.end();
    });
  });

  const listening = await new Promise((resolve) => {
    server.once('error', (error) => resolve(refusal('cannot-listen', `the door could not listen on ${host} port ${port} (${error.code || error.message})`)));
    server.listen(port, host, () => resolve({ ok: true }));
  });
  if (!listening.ok) {
    if (companyRoutes !== null) await companyRoutes.close();
    return listening;
  }
  const bound = server.address();
  // A door on this computer answers only requests addressed to this computer.
  hosts = LOOPBACK.includes(host) ? loopbackHosts(bound.port) : null;

  // Every waking that was called, also one called while the last ones ended.
  async function settled() {
    while (wakings.size) await Promise.all([...wakings]);
    if (companyRoutes !== null) await companyRoutes.settled();
  }

  // Closes the server and every open line, then the company and its previews. It does not wait for a waking.
  async function close() {
    await new Promise((resolve) => {
      server.close(() => resolve());
      for (const res of lines) res.end();
      lines.clear();
      server.closeAllConnections();
    });
    if (companyRoutes !== null) await companyRoutes.close();
  }

  // Only now that the door listens is its token written. A token that was handed in has no file.
  let tokenFile = null;
  if (!given) {
    try {
      tokenFile = path.resolve(writeToken(dataDir, token));
    } catch (error) {
      await close();
      return refusal('token-file', `the token file could not be written (${error.code || error.message})`);
    }
  }

  // Work that was under way when the app was last closed goes on.
  if (companyRoutes !== null) companyRoutes.wake();

  const shown = host.includes(':') ? `[${host}]` : host;
  return {
    ok: true,
    door: { url: `http://${shown}:${bound.port}`, host, port: bound.port, tokenFile, close, settled, setOwnerKey, setGatekeeper, realRuns: company !== null ? 'plan' : realRun === null ? null : realRun.way },
  };
}

module.exports = { openDoor, BODY_MAX_BYTES, STATUS_OF };
