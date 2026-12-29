'use strict';
// Carries out what the machine says, one act after another, until the project waits for a person or is
// done. It decides nothing about the process itself (machine.js does) and it keeps nothing in memory
// that matters: every act is written down before the next one, and every act can be done twice with
// the same result. So the program may be killed at any moment; the next start reads the records and
// goes on, and what is lost is at most the one run that was at work.
//
//   createOrchestrator({ company, roles, processes, runRole, git, tests, web, browsers, readUsage, now, say, parallel })
//     -> { wake(), stop(), settled() }
//
// `web` ({ readSite }, web-read.js) reads the sites a client points at; without it none is read.
// `browsers` ({ lookInBrowsers, problemWith }, page-check.js) opens the product for its reviewer; without it no page is opened.

const fs = require('node:fs');
const path = require('node:path');
const machine = require('./machine');
const { briefFor } = require('./briefs');
const { readAnswer, looksAsked, words } = require('./shapes');
const { quoteForResearch, cleanRecord, searchTermsAllowed, copiedFrom } = require('./references');
const { readDesign } = require('./design-read');
const { skillsFor } = require('./roles');
const { T, titleOfGate, journeyFor, stuckItem, reviewPage, progressPage } = require('./wording');

const FIRST_VERSION = '1.0.0';
const MOST_ERRORS = 3;
const LOOK_AGAIN_MS = 5 * 60 * 1000;
const LIMIT_WAIT_MS = 15 * 60 * 1000;
const MOST_OUTPUT = 20000;
const HALL = ['docs', 'hallward'];
const NOT_PRODUCT = new Set(['.git', '.gitattributes', '.gitignore', 'docs', 'test']);
const MOST_FOUND = 3;
// The steps that judge a page as a user meets it.
const LOOKING = new Set(['qa', 'package-check']);
const DOC_OF = { prd: 'prd.md', closing: 'closure-report.md' };

class Refused extends Error {}
// The store answers a refusal with a value. Going on after one would leave the records and the work apart.
const did = (answer, what) => { if (!answer || answer.ok === false) throw new Error(`${what}: ${answer?.why ?? 'no answer'}`); return answer; };
function must(answer) {
  if (answer && answer.ok === false) throw new Refused(answer.refused?.map((r) => r.message).join(' ') || 'the store refused');
  return answer;
}

// The files under a folder, by their path with forward slashes. Links are never followed or taken.
function filesUnder(root, below = '') {
  const out = [];
  let entries;
  try { entries = fs.readdirSync(path.join(root, below), { withFileTypes: true }); } catch (error) { if (error.code === 'ENOENT') return out; throw error; }
  for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const rel = below ? `${below}/${e.name}` : e.name;
    if (e.isDirectory() && e.name !== '.git') out.push(...filesUnder(root, rel));
    else if (e.isFile()) out.push(rel);
  }
  return out;
}
const keep = (dir) => Object.fromEntries(filesUnder(dir).map((f) => [f, fs.readFileSync(path.join(dir, f)).toString('base64')]));

// Puts a folder back exactly as it was kept, and says which files had been touched.
function putBack(dir, kept) {
  const touched = [];
  for (const f of filesUnder(dir)) if (!Object.hasOwn(kept, f)) { fs.rmSync(path.join(dir, f)); touched.push(f); }
  for (const [f, body] of Object.entries(kept)) {
    const file = path.join(dir, f);
    const bytes = Buffer.from(body, 'base64');
    let same = false;
    try { same = fs.readFileSync(file).equals(bytes); } catch { /* it was deleted */ }
    if (same) continue;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
    touched.push(f);
  }
  return touched;
}

const isSite = (project) => ['websites', 'web-apps'].includes(project.playbook);
// The first look and the asked one, as one word for each browser: tested only when both came to their end.
const bothLooks = (first, last) => (!first ? last : last.map((b) => {
  const a = first.find((x) => x.name === b.name) ?? b;
  return { ...b, version: b.version ?? a.version, tested: a.tested && b.tested, partly: !(a.tested && b.tested) && (a.tested || a.partly || b.tested || b.partly), why: b.why ?? a.why };
}));
// Two calls that are one run: what they took is added up, and the later one says the rest.
const together = (first, last) => {
  const sum = (k) => (Number.isFinite(first.usage?.[k]) || Number.isFinite(last.usage?.[k]) ? (first.usage?.[k] ?? 0) + (last.usage?.[k] ?? 0) : null);
  const kinds = ['input', 'output', 'cacheRead', 'cacheWrite', 'turns', 'costEstimateUsd'].filter((k) => first.usage?.[k] !== undefined || last.usage?.[k] !== undefined);
  return { ...last, usage: { ...(last.usage ?? {}), reading: last.usage?.reading ?? first.usage?.reading ?? null, ...Object.fromEntries(kinds.map((k) => [k, sum(k)])) } };
};
const plainAssumption = ({ id, text, scope_changing: scope }) => ({ id, text, scope_changing: scope });
const testWord = (ran) => ({ ok: ran.ok === true && ran.passed > 0, passed: ran.passed, failed: ran.failed, output: String(ran.output ?? '').slice(-MOST_OUTPUT) });

function createOrchestrator({ company: c, roles, processes, runRole, git, tests, web = null, browsers = null, readUsage = runRole.readUsage ?? (async () => null), now = Date.now, say = () => {}, parallel = 1 }) {
  let stopped = false;
  let loop = null;
  let again = false;
  let own = 0;
  let timer = null;
  let pausedUntil = 0;
  const atWork = new Map(); // project -> the stop of its run
  const errors = new Map(); // project -> how many acts in a row went wrong

  // The orchestrator's own writes must not wake it again.
  const write = (work) => { own += 1; try { return must(work()); } finally { own -= 1; } };

  write(() => c.interruptRunning());
  const forget = c.onChange((project) => {
    if (own || stopped) return;
    // A project that was put on hold or closed does not go on spending the plan.
    for (const [id, at] of atWork) {
      if ((!project || project === id) && ['held', 'closed', 'rejected'].includes(c.facts(id)?.project.state)) at.abort();
    }
    wake();
  });

  // ---- Reading a project
  function look(id) {
    const facts = c.facts(id);
    const { repo } = c.paths(id);
    const hall = path.join(repo, ...HALL);
    const docs = {};
    for (const f of filesUnder(hall)) if (/\.(md|json)$/.test(f) && !f.startsWith('intake/files/')) docs[f] = fs.readFileSync(path.join(hall, f), 'utf8');
    const lock = facts.project.lock ?? null;
    let docLockHash = null;
    try { docLockHash = processes.lockHash(JSON.parse(docs['process.lock.json'])); } catch { /* no lock yet, or a damaged one */ }
    const product = filesUnder(repo).filter((f) => !NOT_PRODUCT.has(f.split('/')[0]));
    return { ...facts, lock, lockHash: lock ? processes.lockHash(lock) : null, docs, docLockHash, web: Boolean(web), product: isSite(facts.project) ? product.includes('index.html') : product.length > 0 };
  }
  const tell = (f, key, text) => write(() => c.say({ key: `${f.project.id}:${key}`, project: f.project.id, who: 'douglas', text }));
  const doc = (f, rel, text) => { if (f.docs[rel] !== text) { write(() => c.writeDoc(f.project.id, rel, text)); f.docs[rel] = text; } };

  // ---- The page of progress, the records of the gates, the stages and the words of the journey
  function record(f, action) {
    const { id } = f.project;
    if (f.lock) {
      for (const { gate_id: row, ...plain } of f.decisions ?? []) {
        const g = f.gates.find((x) => x.id === row);
        doc(f, `gates/${plain.gate}-${plain.n}.json`, `${JSON.stringify({ ...plain, title: g?.title, text: g?.text, checks: g?.checks, evidence: g?.evidence }, null, 2)}\n`);
      }
      doc(f, 'progress.md', progressPage(f));
    }
    if (action.stage) stageIs(f, action.stage);
    const journey = journeyFor(f, action);
    if (journey && JSON.stringify(f.project.journey) !== JSON.stringify(journey)) write(() => c.setProject(id, { journey }));
  }
  const order = (stage) => Number(stage.slice(1));
  function stageIs(f, stage, last = false) {
    const { id } = f.project;
    for (const s of f.stages) {
      const wanted = order(s.id) < order(stage) || (last && s.id === stage) ? 'done' : s.id === stage ? 'active' : 'todo';
      if (s.status !== wanted && !(s.status === 'waiting' && wanted === 'active')) write(() => c.setStage(id, s.id, wanted));
    }
    if (f.project.stage !== stage) write(() => c.setProject(id, { stage }));
  }

  // ---- The plan's usage
  // The free reading can lag behind what a run itself reported a moment ago. Within one window use only
  // grows, so the higher of the two holds; otherwise the next run would be charged for the difference
  // and the pause line could be missed.
  function notBehind(reading, last) {
    if (!reading) return reading;
    const higher = (fresh, old) => (old?.resetsAt > now() && (!fresh || (old.pct > fresh.pct && (!fresh.resetsAt || Math.abs(fresh.resetsAt - old.resetsAt) < 60000))) ? old : fresh);
    return { ...reading, session: higher(reading.session, last?.session), week: higher(reading.week, last?.week) };
  }
  async function usage(id) {
    if (now() < pausedUntil) return { paused: true, until: pausedUntil };
    let reading = null;
    // The reader gets a folder of the engine's own, never a project's.
    try { reading = await readUsage({ cwd: path.resolve(c.paths(id).root, '..', '..', '..', 'runs') }); } catch (error) { say(`The usage could not be read: ${error.message}`); }
    reading = notBehind(reading, c.latestUsage());
    if (reading?.session || reading?.week) write(() => c.recordUsage(reading));
    const seen = c.home().usage;
    if (seen.state !== 'paused') return { paused: false, session: reading?.session ?? null };
    const until = [seen.session, seen.week].filter((w) => w?.pct >= seen.pause_pct && w.resets_at).map((w) => Date.parse(w.resets_at));
    return { paused: true, until: until.length ? Math.max(...until) : null };
  }
  // What one run took of the five-hour window, in points of percent; 0 when it was not measured.
  function shareOf(before, after) {
    if (!before || !after) return 0;
    const sameWindow = !before.resetsAt || !after.resetsAt || Math.abs(before.resetsAt - after.resetsAt) < 60000;
    return sameWindow ? Math.max(0, after.pct - before.pct) : after.pct;
  }

  // ---- One run of one role
  const unitDir = (f, unit) => path.join(c.paths(f.project.id).units, unit.id);
  const branchOf = (unit) => `unit/${unit.id}`;
  const commit = async (dir, message) => did(await git.commitAll({ dir, message }), 'the work could not be committed');
  const commitMain = (f, message) => commit(c.paths(f.project.id).repo, message);

  // ---- The sites given as examples
  // Reads one site and keeps what was read. Returns the quoted text for the study, or null when nothing
  // could be read; the reason is on the record then, and the work goes on without the site.
  const inWords = (f, reason) => (reason ? String(reason[f.project.language === 'en' ? 'en' : 'he'] ?? reason.en ?? reason).slice(0, 1000) : null);
  async function readExample(f, ref) {
    const { id } = f.project;
    const { url } = f.references.find((r) => r.id === ref);
    let site;
    let design = null;
    write(() => c.saveReference(id, { id: ref, status: 'reading' }));
    try {
      site = await web.readSite(url);
      const pages = site.pages.filter((p) => p.ok);
      if (pages.length) design = readDesign(pages, site.sheets ?? [], { lang: f.project.language });
    } catch (error) {
      say(`${id}: a site could not be read: ${error.message}`);
      site = { status: 'failed', reason: T(f, 'unread'), pages: [] };
    }
    const good = site.status !== 'failed' && site.pages.some((p) => p.ok);
    write(() => c.saveReference(id, {
      id: ref, status: good ? site.status : 'failed', reason: inWords(f, site.reason) ?? (good ? null : T(f, 'unread')),
      pages: site.pages.map((p) => ({ url: p.url, title: p.title, ok: p.ok === true, reason: inWords(f, p.reason), text: p.ok ? p.text : null })),
    }));
    return good ? { design, quoted: quoteForResearch(site.pages.filter((p) => p.ok), design) } : null;
  }
  // Without the client's real name nothing can keep it out of a search, so then no search is made.
  const nameIsKnown = (f) => !['', 'הלקוח', 'לקוח', 'client', 'the client'].includes(String(f.project.client_name ?? f.project.client?.name ?? '').trim().toLowerCase());
  // What the engine knows of the client, so that none of it goes out with a search.
  function personOf(f) {
    const said = JSON.stringify([f.opening, f.project.request]);
    return {
      names: [f.project.client_name].filter(Boolean), links: (f.references ?? []).filter((r) => r.origin === 'client').map((r) => r.url),
      emails: said.match(/[^\s"@<>]{1,64}@[^\s"@<>]{1,255}/g) ?? [], phones: said.match(/\+?\d[\d\s()-]{6,18}\d/g) ?? [],
    };
  }
  const refsOf = (f) => new Set((f.references ?? []).filter((r) => r.breakdown).flatMap((r) => [r.id, ...(r.points ?? []).map((p) => `${r.id}/${p.id}`)]));
  function mustExist(f, refs) {
    const known = refsOf(f);
    const wrong = [...new Set(refs)].filter((r) => !known.has(r));
    if (wrong.length) throw new Refused(`these are not points of an example that was read: ${wrong.map((r) => String(r).slice(0, 40)).join(', ')}`);
  }

  // A run can be stopped from its first moment, also while the engine still prepares it.
  async function run(f, a, before) {
    const { id } = f.project;
    const stopper = new AbortController();
    atWork.set(id, stopper);
    try { return await runWith(f, a, before, stopper); } finally { atWork.delete(id); }
  }
  async function runWith(f, a, before, stopper) {
    const { id } = f.project;
    const { repo, evidence } = c.paths(id);
    const step = f.lock?.stages.flatMap((s) => s.steps).find((s) => s.id === a.step) ?? { id: a.step, role: a.role, mode: a.mode };
    const role = roles.roles[a.role];
    const how = role.modes[a.mode] ?? role.modes.none;
    const unit = a.unit ? f.units.find((u) => u.id === a.unit) : null;
    const dir = unit ? unitDir(f, unit) : repo;
    const work = { diff: null, tests: null };
    let site = null;
    if (a.step === 'research') {
      site = await readExample(f, a.reference);
      if (!site || stopped || c.facts(id).project.state !== 'active') return undefined;
      work.quoted = site.quoted;
    }
    let person = null;
    if (a.step === 'search') {
      if (!nameIsKnown(f)) {
        // Written down as done, so that the machine goes on to the questions and does not ask again.
        write(() => c.finishRun(c.startRun({ project: id, unit: null, stage: a.stage, step: a.step, role: a.role, mode: a.mode }), { status: 'done', result: { found: 0, not_made: 'the name of the client is not known' } }));
        return undefined;
      }
      person = personOf(f);
      work.terms = a.terms.filter((t) => searchTermsAllowed(t, person).ok).slice(0, 5);
    }
    if (unit) {
      if (!fs.existsSync(path.join(dir, '.git'))) {
        write(() => c.setUnit(unit.id, { branch: branchOf(unit) }));
        await commitMain(f, 'docs: the records of the project');
        // A folder without its git file was cut off while it was being made; nothing was worked on in it.
        fs.rmSync(dir, { recursive: true, force: true });
        did(await git.addWorktree({ repo, dir, branch: branchOf(unit) }), 'the folder of the unit could not be made');
      }
      if (a.mode === 'review') {
        await commit(dir, `work: ${unit.title}`);
        work.diff = await git.diffOf({ dir });
        work.tests = machine.lastDone(machine.normal(f), 'build', unit.id)?.result.tests ?? null;
      }
      if (stopper.signal.aborted) return undefined;
      write(() => c.setUnit(unit.id, { status: a.mode === 'review' ? 'review' : 'building', rounds: Math.max(unit.rounds, a.rounds ?? 0) }));
    }
    if (a.step === 'package-check') work.tests = testWord(await tests.runTests({ cwd: repo, evidenceFile: path.join(evidence, 'main.txt') }));
    // Nothing was asked of a role yet, so nothing is written: the step is made anew when the work goes on.
    if (stopper.signal.aborted) return undefined;

    const runId = write(() => c.startRun({ project: id, unit: a.unit, stage: a.stage, step: a.step, role: a.role, mode: a.mode }));
    let out;
    const look = async (looks) => {
      try {
        const saw = await browsers.lookInBrowsers({ cwd: dir, signal: stopper.signal, ...(looks ? { looks } : {}), folder: path.join(evidence, `${runId}-pictures${looks ? '-asked' : ''}`), evidenceFile: path.join(evidence, `${runId}-browsers${looks ? '-asked' : ''}.txt`) });
        work.looked = bothLooks(work.looked, saw.browsers);
        return saw.text;
      } catch (error) { return `The page could not be opened in any browser, so nothing was tested there: ${error.message}`; }
    };
    const askRole = (more) => runRole({
        role: a.role, mode: a.step === 'tests' ? 'tests' : a.mode, cwd: dir, readable: unit ? [repo] : [], model: how.model, maxTurns: how.maxTurns, maxMinutes: how.maxMinutes,
        signal: stopper.signal, runDir: c.runDir(runId), ...(person ? { person } : {}),
        brief: briefFor({ facts: f, step, lock: f.lock, role, skills: skillsFor(roles, a.role), docs: f.docs, unit, feedback: a.feedback, ...work, ...more }),
        definition: { description: `${role.title_en} of the company`, prompt: 'You carry out one task of one project. Your role, the task, the material and the shape of the answer are in the message you get. Follow that message only.' },
      });
    let wrongLooks = null;
    const cutOff = { ok: false, text: '', why: 'stopped' };
    {
      const looking = browsers !== null && LOOKING.has(a.step) && isSite(f.project) && fs.existsSync(path.join(dir, 'index.html'));
      const seen = looking ? await look(null) : null;
      out = stopper.signal.aborted ? cutOff : await askRole({ seen, mayLook: looking });
      const asked = looking && out.ok && !stopper.signal.aborted ? looksAsked(out.text) : null;
      if (asked !== null) {
        wrongLooks = browsers.problemWith(asked);
        if (wrongLooks === null) {
          const more = await look(asked);
          // Once more with what was read, and never a third time.
          if (!stopper.signal.aborted) out = together(out, await askRole({ seen: `${seen}\n\nWhat you asked to see:\n\n${more}` }));
        }
      }
    }

    const reading = out.usage?.reading;
    const base = { session: out.session ?? null, model: how.model, usage: { ...(out.usage ?? {}), session_share_pct: shareOf(before.session, reading?.session) } };
    const end = (rest) => {
      if (rest.status === 'failed' && a.step === 'research') {
        rest.error = `${a.reference}: ${rest.error}`;
        // The second bad answer about a site ends it. The interview goes on without the site.
        if (machine.triesOf(machine.normal(f), a.reference).length) write(() => c.saveReference(id, { id: a.reference, status: 'failed', reason: T(f, 'unstudied') }));
      }
      return write(() => c.finishRun(runId, { ...base, ...rest }));
    };
    if (reading?.session || reading?.week) write(() => c.recordUsage(reading));
    if (out.limit) {
      pausedUntil = Math.max(out.limit.resetsAt ?? 0, now() + LIMIT_WAIT_MS);
      return end({ status: 'interrupted', error: 'usage-limit' });
    }
    if (stopper.signal.aborted) return end({ status: 'interrupted', error: 'stopped' });
    if (!out.ok) return end({ status: 'failed', error: out.why ?? 'the run ended without an answer' });
    if (wrongLooks !== null) return end({ status: 'failed', error: `The answer could not be used: ${wrongLooks}` });
    const answer = readAnswer(step, out.text);
    if (!answer.ok) return end({ status: 'failed', error: `The answer could not be used: ${answer.why}` });

    // What the answer changes is written first and the run is closed last. Cut in between, the run is
    // done again and writes the same places over.
    let result;
    try { result = await effects(f, a, { unit, dir, value: answer.value, runId, work, site }); } catch (error) {
      if (!(error instanceof Refused)) throw error;
      return end({ status: 'failed', error: `The answer could not be used: ${error.message}` });
    }
    return end({ status: 'done', result });
  }

  // ---- What each step's answer becomes
  async function effects(f, a, { unit, dir, value, runId, work, site }) {
    const { id } = f.project;
    const put = (rel, text) => doc(f, rel, text.endsWith('\n') ? text : `${text}\n`);
    const spec = (patch) => write(() => c.updateSpec(id, patch));

    switch (a.step) {
      case 'intake': {
        const about = { size: value.size, playbook: value.playbook };
        if (value.qualified) {
          // An unknown playbook is the agent's to mend now, not a wall the project meets later.
          try { processes.compileProcess({ ...about, company: roles, language: f.project.language }); } catch (error) { throw new Refused(error.message); }
        }
        write(() => c.setProject(id, { title: value.title.slice(0, 120), ...(value.qualified ? about : {}) }));
        const known = Object.entries(value.known).filter(([k, t]) => t.trim() && f.spec.fields.some((x) => x.id === k));
        if (known.length) spec({ fields: known.map(([k, text]) => ({ id: k, text, status: 'assumed', from: null })) });
        put('intake.md', [`# ${value.title}`, value.summary, value.reason, value.risk_flags.map((r) => `- ${r}`).join('\n')].filter(Boolean).join('\n\n'));
        return value;
      }
      case 'research': {
        const record = cleanRecord(value);
        if (!record.ok) throw new Refused(record.why);
        // The values are the engine's own reading of the code; the role gives only the words about them.
        const design = record.design && { summary: record.design.summary, values: site.design?.values ?? [], shots: [] };
        write(() => c.saveReference(id, { id: a.reference, breakdown: record.breakdown, points: record.points, design, look_seen: false, look_from: design ? 'code' : null }));
        return { reference: a.reference, points: record.points.length };
      }
      case 'search': {
        const saved = () => c.facts(id).references;
        for (const url of value.addresses) {
          if (saved().filter((r) => r.origin === 'search').length >= MOST_FOUND) break;
          // An address the store does not accept is only passed over.
          if (!saved().some((r) => r.url === url)) { own += 1; try { c.saveReference(id, { url, origin: 'search', status: 'queued' }); } finally { own -= 1; } }
        }
        return { found: saved().filter((r) => r.origin === 'search').length };
      }
      case 'interview': return interviewed(f, value, spec);
      case 'prd': {
        mustExist(f, value.requirements.flatMap((r) => r.refs ?? []));
        const others = f.spec.assumptions.filter((x) => !value.assumptions.some((n) => n.id === x.id));
        spec({
          requirements: value.requirements.map(({ id: rid, text, priority, accept, refs }) => ({ id: rid, text, priority, accept, ...(refs ? { refs } : {}) })), in_scope: value.in_scope, out_of_scope: value.out_of_scope,
          open_questions: value.open_questions, assumptions: [...others, ...value.assumptions].map(plainAssumption),
        });
        break;
      }
      case 'design': {
        const refs = value.refs ?? [];
        if (!Array.isArray(refs) || !refs.every((r) => typeof r?.decision === 'string' && typeof r.point === 'string')) throw new Refused('"refs" must be a list of { "decision", "point" }');
        mustExist(f, refs.map((r) => r.point));
        const used = (f.references ?? []).some((r) => r.breakdown && (r.points ?? []).some((p) => p.decision !== 'drop'));
        if (used && !refs.length) throw new Refused('"refs" must say which decision came from which point of the examples');
        put('design.md', [value.doc, ...(refs.length ? [`## ${T(f, 'from')}\n\n${refs.map((r) => `- ${r.decision} (${r.point})`).join('\n')}`] : [])].join('\n\n'));
        return value;
      }
      case 'estimate': put('estimate.md', value.doc); put('plan.md', value.plan); return value;
      case 'architecture': {
        const left = machine.uncovered(f.spec.requirements.filter((r) => r.priority === 'must').map((r) => r.id), value.units);
        if (left.length) throw new Refused(`these must requirements are in no unit's "covers": ${left.join(', ')}`);
        put('units.json', JSON.stringify(value.units, null, 2));
        break;
      }
      case 'manual': case 'release':
        for (const file of value.files) put(`package/${file.path}`, file.text);
        return { ...value, files: value.files.map((x) => x.path) };
      case 'tests': {
        const kept = keep(path.join(dir, 'test'));
        if (!Object.keys(kept).some((x) => x.endsWith('.test.mjs'))) throw new Refused('no file named test/<name>.test.mjs was written');
        return { ...value, kept };
      }
      case 'build': {
        // The builder is judged by tests it did not write. They are put back as they were, whatever happened to them.
        const { kept } = machine.lastDone(machine.normal(f), 'tests', unit.id).result;
        const touched = putBack(path.join(dir, 'test'), kept);
        const ran = testWord(await tests.runTests({ cwd: dir, evidenceFile: path.join(c.paths(id).evidence, `${runId}.txt`) }));
        // The words of another site do not go into the product. The builder is told where, like a red test.
        const pages = c.pagesOf(id);
        const copied = pages.length ? filesUnder(dir).filter((x) => !NOT_PRODUCT.has(x.split('/')[0])).flatMap((x) => copiedFrom(fs.readFileSync(path.join(dir, x), 'utf8'), pages).map((hit) => ({ ...hit, file: x }))) : [];
        if (copied.length) {
          ran.ok = false;
          ran.output = `These passages stand word for word on a site that was only an example. Write them anew in your own words:\n${copied.slice(0, 10).map((h) => `- ${h.file}: "${h.words.slice(0, 120)}"`).join('\n')}\n${ran.output}`;
        }
        if (touched.length) ran.output = `The tests were changed and have been put back: ${touched.join(', ')}. Mend the product, not the tests.\n${ran.output}`;
        write(() => c.setUnit(unit.id, { tests: { ok: ran.ok, passed: ran.passed, failed: ran.failed }, reviews: [] }));
        put(`handoffs/${unit.id}.md`, `# ${unit.title}\n\n${value.summary}\n\n${value.handoff}`);
        return { ...value, tests: ran, touched };
      }
      default:
    }
    if (typeof value.passed === 'boolean') {
      const result = { ...value, ...(work.looked ? { looked: work.looked } : {}) };
      if (a.step === 'package-check') Object.assign(result, { tests: work.tests, passed: value.passed && work.tests.ok });
      put(`reviews/${unit ? `${unit.id}-` : ''}${a.step}.md`, reviewPage(f, a, result));
      if (unit) {
        const kind = a.step === 'code-review' ? 'code' : a.step;
        write(() => c.setUnit(unit.id, { reviews: [...(unit.reviews ?? []).filter((r) => r.kind !== kind), { kind, role: a.role, ok: result.passed }] }));
      }
      return result;
    }
    if (value.doc) put(DOC_OF[a.step] ?? `${a.step}.md`, value.doc);
    return value;
  }

  function interviewed(f, value, spec) {
    const { id } = f.project;
    const answered = f.interview.rounds.filter((r) => r.status === 'answered').flatMap((r) => r.items.map((i) => ({ ...i, round: r.n })));
    // Every filled field remembers the answer it rests on, so that changing the answer empties it.
    const from = (fid, given) => {
      const named = answered.find((i) => i.round === given?.round && i.id === given?.item) ?? answered.findLast((i) => i.topic === fid);
      return named ? { round: named.round, item: named.id } : null;
    };
    const has = (fid) => f.spec.fields.some((x) => x.id === fid);
    const fields = Object.entries(value.fields).filter(([k]) => has(k)).map(([k, x]) => ({ id: k, text: x.text, status: x.status, from: from(k, x.from) }));
    // A plain question of the engine fills its field with the person's own words, whatever the agent made of them.
    for (const i of answered.filter((x) => x.id.startsWith('gap-') && x.answer?.text.trim())) {
      if (!fields.some((x) => x.id === i.topic) && f.spec.fields.some((x) => x.id === i.topic && !x.text)) fields.push({ id: i.topic, text: i.answer.text, status: 'confirmed', from: { round: i.round, item: i.id } });
    }
    const said = answered.filter((i) => i.answer?.delegated).map((i) => ({ id: `delegated-${i.round}-${i.id}`.slice(0, 80), text: T(f, 'delegated', { question: i.text, choice: i.options[i.recommended] }), scope_changing: true }));
    const assumptions = [...said, ...value.assumptions.filter((x) => !said.some((s) => s.id === x.id)).map(plainAssumption)];
    spec({ fields, in_scope: value.in_scope, out_of_scope: value.out_of_scope, assumptions });
    const verdict = machine.interviewVerdict(f, value, c.facts(id).spec);
    if (verdict.assume?.length) {
      const text = T(f, 'ours');
      spec({
        fields: verdict.assume.map((m) => ({ id: m.id, text, status: 'assumed', from: null })),
        assumptions: [...assumptions, ...verdict.assume.map((m) => ({ id: `open-${m.id}`, text: `${m.title}: ${text}`, scope_changing: true }))],
      });
    }
    return { ...value, verdict };
  }

  // A folder of a unit that will not go holds nothing up: the work itself is already on main.
  async function clear(f, dir) {
    try { await git.removeWorktree({ repo: c.paths(f.project.id).repo, dir }); } catch (error) { say(`${f.project.id}: ${error.message}`); }
  }

  // ---- What the engine does itself. Every act may be done twice.
  const acts = {
    async lock(f) {
      const { id, size, playbook, language } = f.project;
      const lock = processes.compileProcess({ size, playbook, company: roles, language });
      did(await git.initRepo({ repo: c.paths(id).repo }), 'the repository could not be made');
      doc(f, 'process.lock.json', `${JSON.stringify(lock, null, 2)}\n`);
      await commitMain(f, 'docs: the request and the process');
      write(() => c.setProject(id, { lock, lock_hash: processes.lockHash(lock) }));
    },
    reject(f, a) {
      const reason = String(a.reason ?? '').slice(0, 1000) || null;
      tell(f, 'rejected', T(f, 'rejected', { reason }));
      write(() => c.setProject(f.project.id, { hold_reason: reason, state: 'rejected' }));
    },
    close(f) { write(() => c.setProject(f.project.id, { state: 'closed' })); },
    hold(f, a) { write(() => c.setProject(f.project.id, { step: a.mark, hold_reason: T(f, 'held'), state: 'held' })); },
    ask(f, a) { write(() => c.askQuestions(f.project.id, a.stage, [stuckItem(f, a.id, a.about)])); },
    'ask-round'(f, a) {
      const { verdict } = f.runs.find((r) => r.id === a.run).result;
      write(() => c.askRound(f.project.id, { intro: verdict.intro, items: verdict.items }));
    },
    'offer-playback'(f, a) {
      const given = f.runs.find((r) => r.id === a.run)?.result.playback?.sections ?? [];
      // Every field is said back, also one the agent left out of its own summary.
      const left = f.spec.fields.filter((x) => x.text && !given.some((s) => s.id === x.id)).map((x) => ({ id: x.id, title: x.title, text: x.text }));
      const once = given.filter((s, i) => given.findIndex((o) => o.id === s.id) === i).map(({ id, title, text }) => ({ id, title, text }));
      write(() => c.offerPlayback(f.project.id, { sections: [...once, ...left].slice(0, 30), assumptions: f.spec.assumptions }));
    },
    'open-gate'(f, a) {
      const covers = machine.covers(a.gate);
      // The words come from the last step since the gate before that wrote some for the person.
      const since = f.gates.length ? f.runs.findIndex((r) => r.id === machine.basisOf(f.gates.at(-1))) : -1;
      const written = f.runs.filter((r, i) => i > since && r.status === 'done' && r.result?.gate_text).at(-1)?.result.gate_text;
      const names = [...new Set(a.checks.map((x) => x.evidence).filter(Boolean))].filter((p) => f.docs[p.slice('docs/hallward/'.length)]);
      const evidence = names.map((p) => ({ label: T(f, 'doc', { path: p }), kind: 'document', path: p }));
      if (covers.includes('G4') && f.product && isSite(f.project)) evidence.unshift({ label: T(f, 'preview'), kind: 'preview', path: 'index.html' });
      if (!evidence.length) evidence.push({ label: T(f, 'doc', { path: 'docs/hallward/progress.md' }), kind: 'document', path: 'docs/hallward/progress.md' });
      evidence[0].basis = a.basis;
      const title = titleOfGate(f, covers);
      const text = a.gate.seat !== 'company' && written && words(written) <= 150 ? written : T(f, 'gate', { title });
      write(() => c.openGate(f.project.id, { gate: covers.join('+'), covers, title, text, recommendation: 'go', evidence, checks: a.checks, seat: a.gate.seat }));
    },
    'decide-gate'(f, a) { write(() => c.decideGate({ gate: a.row, decision: 'go', text: '', seat: 'company', seat_kind: 'engine' })); },
    'save-units'(f, a) {
      const { units } = f.runs.find((r) => r.id === a.run).result;
      write(() => c.saveUnits(f.project.id, units.map((u, i) => ({
        id: `${a.run}.${i + 1}`, title: u.title.slice(0, 200), spec: { from: a.run, does: u.does, files: u.files, accept: u.accept, covers: u.covers },
      }))));
    },
    // Work sent back after the build is a new unit: it goes through tests, building and every review.
    'add-unit'(f, a) {
      const from = f.runs.findLast((r) => r.step === 'architecture' && r.status === 'done').id;
      const does = a.words || T(f, 'mend');
      write(() => c.saveUnits(f.project.id, [{ id: a.cause, title: T(f, 'mend'), spec: { from, cause: a.cause, does, files: [], accept: [does.slice(0, 2000)], covers: [] } }]));
    },
    'settle-change'(f, a) {
      if (a.now) acts['add-unit'](f, a);
      write(() => c.setChange(a.change, a.now ? 'accepted' : 'later'));
    },
    async merge(f, a) {
      const { repo } = c.paths(f.project.id);
      const unit = f.units.find((u) => u.id === a.unit);
      const dir = unitDir(f, unit);
      if (fs.existsSync(path.join(dir, '.git'))) {
        await commitMain(f, 'docs: the records of the project');
        // A unit brings the product and its tests. The records on main are the only ones.
        putBack(path.join(dir, 'docs'), keep(path.join(repo, 'docs')));
        await commit(dir, `feat: ${unit.title}`);
      }
      const merged = did(await git.mergeUnit({ repo, branch: branchOf(unit), message: `merge: ${unit.title}` }), 'the unit could not be joined');
      write(() => c.setUnit(unit.id, { status: 'passed', commit: merged.commit }));
      // A folder that will not go is taken away at the release; the work itself is already on main.
      await clear(f, dir);
    },
    async release(f) {
      const { id } = f.project;
      const { root, repo } = c.paths(id);
      for (const unit of f.units) { const dir = unitDir(f, unit); if (fs.existsSync(dir)) await clear(f, dir); }
      await commitMain(f, `docs: the records of version ${FIRST_VERSION}`);
      const files = filesUnder(repo).filter((x) => !NOT_PRODUCT.has(x.split('/')[0]));
      const site = isSite(f.project);
      if (!files.length || (site && !files.includes('index.html'))) throw new Error('there is no product to release');
      const target = path.join(root, 'release', FIRST_VERSION);
      const fresh = `${target}.new`;
      fs.rmSync(fresh, { recursive: true, force: true });
      for (const x of files) { fs.mkdirSync(path.dirname(path.join(fresh, x)), { recursive: true }); fs.copyFileSync(path.join(repo, x), path.join(fresh, x)); }
      fs.rmSync(target, { recursive: true, force: true });
      fs.renameSync(fresh, target);
      const checked = f.runs.findLast((r) => r.step === 'package-check' && r.status === 'done').result.parts;
      const parts = f.lock.floor.find((x) => x.parts)?.parts ?? [];
      write(() => c.setProject(id, {
        result: { kind: site ? 'site' : 'files', entry: site ? 'index.html' : null, version: FIRST_VERSION, preview: site },
        // Part 6 is the handing over: the person said yes to it at the gate that led here.
        package: { parts: [1, 2, 3, 4, 5, 6].map((n) => ({ n, ok: n === 6 || checked.some((p) => p.n === n && p.ok), evidence: parts.find((p) => p.n === n)?.path ?? 'docs/hallward/reviews/package-check.md' })) },
      }));
    },
    async live(f, a) {
      await commitMain(f, 'docs: the records of the project');
      stageIs(f, a.stage, true);
      tell(f, 'live', T(f, 'live'));
      write(() => c.setProject(f.project.id, { state: 'live' }));
    },
  };

  // ---- The loop
  // One project, until it waits or ends. Returns the time to look at it again, or null.
  async function drive(id) {
    while (!stopped) {
      const f = look(id);
      // A gate of the company itself is open for a moment, and the project waits; the engine answers it.
      if (!['active', 'waiting'].includes(f.project.state)) return null;
      let action = machine.next(f);
      let use = { paused: false };
      try {
        // Usage is asked only before a run is about to start.
        if (action.do === 'run') { use = await usage(id); action = machine.next(f, { usage: use }); }
        // Held or closed while the usage was read.
        if (stopped || !['active', 'waiting'].includes(c.facts(id).project.state)) return null;
        record(f, action);
        if (action.do === 'done') return null;
        if (action.do === 'wait') {
          if (action.why === 'usage') return Math.min(action.until ?? Infinity, now() + LOOK_AGAIN_MS);
          if (['lock', 'order'].includes(action.why)) {
            write(() => c.log(id, action.why, action.detail ?? 'the process of the project is not the one that was locked'));
            write(() => c.hold({ project: id, reason: T(f, action.why) }));
          }
          return null;
        }
        if (action.do === 'run') await run(f, action, use);
        else {
          if (!Object.hasOwn(acts, action.act)) throw new Error(`there is no act ${action.act}`);
          await acts[action.act](f, action);
        }
        errors.delete(id);
      } catch (error) {
        const count = (errors.get(id) ?? 0) + 1;
        errors.set(id, count);
        say(`${id}: ${error.message}`);
        write(() => c.log(id, 'error', `${action.act ?? action.step ?? action.do}: ${error.message}`));
        // A run left open by an error of the engine is closed, or nothing could start again.
        const open = c.facts(id).runs.find((r) => r.status === 'running');
        if (open) write(() => c.finishRun(open.id, { status: 'failed', error: error.message }));
        if (count >= MOST_ERRORS) {
          errors.delete(id);
          if (['active', 'waiting'].includes(c.facts(id).project.state)) write(() => c.hold({ project: id, reason: T(f, 'broken') }));
          return null;
        }
      }
    }
    return null;
  }

  async function rounds() {
    while (again && !stopped) {
      again = false;
      const waiting = [...c.activeProjects(), ...c.home().projects.filter((p) => p.state === 'waiting' && p.waits_for === 'gate')].map((p) => p.id);
      let next = null;
      const worker = async () => {
        while (waiting.length && !stopped) {
          const at = await drive(waiting.shift());
          if (at !== null) next = Math.min(next ?? Infinity, at);
        }
      };
      await Promise.all(Array.from({ length: Math.max(1, parallel) }, worker));
      clearTimeout(timer);
      if (next !== null && !stopped) { timer = setTimeout(wake, Math.max(1000, next - now())); timer.unref?.(); }
    }
  }

  function wake() {
    if (stopped) return;
    again = true;
    if (loop) return;
    loop = rounds().catch((error) => { say(`The work stopped: ${error.message}`); }).finally(() => { loop = null; if (again) wake(); });
  }

  return {
    wake,
    async settled() { while (loop) await loop; },
    async stop() {
      stopped = true;
      clearTimeout(timer);
      forget?.();
      for (const at of atWork.values()) at.abort();
      while (loop) await loop;
    },
  };
}

module.exports = { createOrchestrator };
