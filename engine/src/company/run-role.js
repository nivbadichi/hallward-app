'use strict';
// One run of one role of the company, on the person's own Claude plan (docs/adr/0053).
//
//   const runRole = createRunRole({ claude, env, limits })
//   await runRole({ role, mode, brief, cwd, readable, model, maxTurns, maxMinutes, signal, runDir, definition, person, allowLook })
//     -> { ok, text, session, usage, stopped, why, limit }
//
// It never rejects: what went wrong is in `why`. `definition` ({ description, prompt }) is short, since it
// goes on the command line, which Windows cuts at about 32,000 characters; `brief` goes in on standard
// input and may be long. `stopped` is what the look stopped. `limit` ({ window, resetsAt }, window
// 'session' or 'week', either null when Claude did not say) means the person's plan ran out, which is
// not a failure of the role. `mode` says which tools there are (build-guard.js TOOLS): 'search' needs
// `person`, what the engine knows of the client, so that none of it goes out; 'look' starts only with
// `allowLook: true` and reads the pictures of the one folder in `readable`, and nothing of `cwd`. Claude is started by ../body-claude.js and by nothing here.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { startClaude, lookAnswers, withoutSession } = require('../body-claude');
const { denyRules, rulePath, touchesSignIn, claudePlaces } = require('../act-guard');
const { resolveClaude } = require('../real-run');
const { probeUsage } = require('../usage-probe');
const { parseEvents, limitHitIn } = require('../usage');
const { TOOLS, MODES } = require('./build-guard');

const HOOK = path.join(__dirname, 'build-hook.js');
const POLICY_FILE = 'policy.json';
const STOPPED_FILE = 'stopped-acts.jsonl';
const SEARCH_FILE = 'search';
// What Claude is offered in each kind of run, and every tool it might otherwise have, for the deny list.
const READ_TOOLS = ['Read', 'Grep', 'Glob'];
const OFFERED = { build: [...READ_TOOLS, 'Edit', 'Write'], tests: [...READ_TOOLS, 'Edit', 'Write'], review: READ_TOOLS, write: READ_TOOLS, none: [], search: ['WebSearch'], look: ['Read'] };
const EVERY_TOOL = ['Bash', 'PowerShell', 'WebFetch', 'WebSearch', 'Task', 'Agent', 'NotebookEdit', 'Skill', 'Read', 'Grep', 'Glob', 'Edit', 'Write'];
const DEFAULT_LIMITS = Object.freeze({ maxTurns: 120, maxMinutes: 30 });
const MOST_DEFINITION = 6000;
const MOST_STOPS = 50;

const real = (p) => (process.platform === 'win32' ? fs.realpathSync.native(p) : fs.realpathSync(p));
const within = (top, place) => { const rel = path.relative(top, place); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)); };
const quote = (text) => {
  if (/["`$%\r\n]/.test(text)) throw new Error('a path with a quote, a dollar or a percent sign in it cannot be given to the look before an act');
  return `"${text.replace(/\\/g, '/')}"`;
};

// Claude's own rules for the run: a second layer that holds even when the look does not run at all.
// Nothing is allowed but reading the run's folders and, for a builder, writing its own.
function rulesFor({ mode, cwd, roots, env }) {
  const found = Object.keys(env).find((name) => name.toUpperCase() === 'CLAUDE_CONFIG_DIR');
  const allow = mode === 'search' ? ['WebSearch'] : mode === 'none' ? [] : roots.map((root) => `Read(${rulePath(root)}/**${mode === 'look' ? '/*.png' : ''})`);
  if (mode === 'build' || mode === 'tests') allow.push(`Edit(${rulePath(cwd)}/**)`);
  // The old list names every command one by one; here the shells are closed whole.
  const deny = [...EVERY_TOOL.filter((tool) => !OFFERED[mode].includes(tool)), 'Read(**/.git)', 'Read(**/.git/**)', 'Read(**/.claude/**)', 'Edit(**/.git)', 'Edit(**/.git/**)',
    ...denyRules({ configDir: found ? env[found] : null }).filter((rule) => !/^(Bash|PowerShell)\(|^Web/.test(rule))];
  return { allow, deny: [...new Set(deny)] };
}

// What the look stopped, read from its file.
function stopsIn(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return []; }
  const acts = [];
  for (const line of text.split('\n').filter(Boolean).slice(0, MOST_STOPS)) {
    try {
      const one = JSON.parse(line);
      if (typeof one.category === 'string' && typeof one.what === 'string') acts.push({ category: one.category, why: String(one.why || '').slice(0, 200), what: one.what.slice(0, 200), tool: typeof one.tool === 'string' ? one.tool.slice(0, 80) : null });
    } catch { /* a line that cannot be read is not an act to tell of */ }
  }
  return acts;
}

// The person's plan ran out: which window, and when it starts again, as far as Claude said.
function limitIn(events, answer, text) {
  const last = events.filter((e) => e.type === 'rate_limit_event' && e.rate_limit_info && typeof e.rate_limit_info === 'object').map((e) => e.rate_limit_info).pop();
  const failed = !answer || answer.is_error === true || answer.subtype !== 'success';
  const refused = Boolean(last) && last.status === 'rejected';
  // Only an ending that is not a normal answer counts: a role may well write about limits.
  if (!(failed && (refused || limitHitIn(text)))) return null;
  const kind = last && refused ? String(last.rateLimitType || '') : '';
  const window = kind.startsWith('five_hour') ? 'session' : kind.startsWith('seven_day') ? 'week' : /week/i.test(text) ? 'week' : /session|5.?hour/i.test(text) ? 'session' : null;
  const reading = parseEvents(events.map((e) => JSON.stringify(e)).join('\n'), Date.now());
  const stated = refused && Number.isFinite(last.resetsAt) ? (last.resetsAt < 1e12 ? last.resetsAt * 1000 : last.resetsAt) : null;
  return { window, resetsAt: stated !== null ? stated : (window && reading && reading[window] ? reading[window].resetsAt : null) };
}

function usageOf(events, answer) {
  const tokens = answer && answer.usage && typeof answer.usage === 'object' ? answer.usage : {};
  const count = (key) => (Number.isFinite(tokens[key]) ? tokens[key] : null);
  return {
    // Where the person's two limits stood when the run last heard of them (../usage.js), or null.
    reading: parseEvents(events.map((e) => JSON.stringify(e)).join('\n'), Date.now()),
    input: count('input_tokens'), output: count('output_tokens'), cacheRead: count('cache_read_input_tokens'), cacheWrite: count('cache_creation_input_tokens'),
    turns: answer && Number.isInteger(answer.num_turns) ? answer.num_turns : null,
    costEstimateUsd: answer && Number.isFinite(answer.total_cost_usd) ? answer.total_cost_usd : null,
  };
}

// `platform` is for the tests alone: on Windows only a real program (.exe) is taken as Claude.
function findClaude(claude, folders, env, platform) {
  let found = null;
  for (const folder of folders) {
    found = resolveClaude(claude, folder, env, platform);
    if (!found.ok) return found;
  }
  // The first folder's answer may lie in the second: the one name must be outside them all.
  return folders.some((folder) => within(folder, found.bin)) ? { ok: false, reason: 'the command that starts Claude lies inside a folder of the project' } : found;
}

// `work` is a folder of the engine's own, from which Claude is asked for the person's limits.
function createRunRole({ claude = 'claude', env = process.env, limits = {}, work = null, platform = process.platform } = {}) {
  const most = { ...DEFAULT_LIMITS, ...limits };

  async function one({ role, mode, brief, cwd, readable = [], model = null, maxTurns = most.maxTurns, maxMinutes = most.maxMinutes, signal = null, runDir, definition, person = null, allowLook = false }) {
    const no = (why) => ({ ok: false, text: '', session: null, usage: null, stopped: [], why: `not started: ${why}`, limit: null });
    if (typeof role !== 'string' || !/^[A-Za-z][A-Za-z0-9-]{0,40}$/.test(role)) return no('a role is a short plain name');
    if (!MODES.includes(mode)) return no(`a run is one of: ${MODES.join(', ')}`);
    if (mode === 'look' && allowLook !== true) return no('looking at pictures is not open in this version');
    if (mode === 'look' && readable.length !== 1) return no('a look at pictures is held to one folder');
    if (mode === 'search' && (person === null || typeof person !== 'object')) return no('a search needs to know whose words may not go out');
    if (typeof brief !== 'string' || !brief.trim()) return no('a run needs a brief');
    if (!definition || typeof definition.description !== 'string' || typeof definition.prompt !== 'string' || !definition.prompt.trim()) return no('a run needs a short definition of the role');
    if (definition.description.length + definition.prompt.length > MOST_DEFINITION) return no('the definition of the role is too long for a command line: the long words go in the brief');
    if (model !== null && !/^[A-Za-z0-9][A-Za-z0-9.[\]-]{0,80}$/.test(String(model))) return no('the name of the model could not be read');
    const turns = Math.min(maxTurns, most.maxTurns);
    const minutes = Math.min(maxMinutes, most.maxMinutes);
    if (!Number.isInteger(turns) || turns < 1 || !(minutes > 0)) return no('a run needs a number of steps and of minutes');

    let own;
    let roots;
    let dir;
    try {
      own = real(cwd);
      roots = mode === 'look' ? [real(readable[0])] : [...new Set([own, ...readable.map(real)])];
      if (!roots.every((r) => fs.statSync(r).isDirectory())) return no('a folder of the run is not a folder');
      fs.mkdirSync(runDir, { recursive: true });
      dir = real(runDir);
    } catch { return no('a folder of the run is not there'); }
    if (roots.some((root) => /[\\/]\.claude([\\/]|$)/i.test(root) || touchesSignIn(root, own, claudePlaces()))) return no('a folder of Claude\'s own, or one above it, is never given to a run');
    if ([own, ...roots].some((root) => within(root, dir))) return no('the rules of a run may not lie in a folder the run can reach');
    // A folder name with one of these would be read as a pattern in Claude's own rules.
    if (roots.some((root) => /[*?[\]{}!]/.test(root))) return no('a folder with a sign of a pattern in its name');
    const found = findClaude(claude, [...new Set([own, ...roots])], env, platform);
    if (!found.ok) return no(found.reason);

    const policyFile = path.join(dir, POLICY_FILE);
    const stoppedFile = path.join(dir, STOPPED_FILE);
    const policy = Buffer.from(JSON.stringify({ mode, cwd: own, roots, stopped: stoppedFile, ...(mode === 'search' ? { person, searches: path.join(dir, SEARCH_FILE) } : {}) }));
    const sha = crypto.createHash('sha256').update(policy).digest('hex');
    let command;
    try {
      command = `${quote(process.execPath)} ${quote(HOOK)} ${quote(policyFile)} ${sha}`;
      fs.rmSync(stoppedFile, { force: true });
      for (const name of fs.readdirSync(dir)) if (/^search-\d+$/.test(name)) fs.rmSync(path.join(dir, name), { force: true });
      fs.writeFileSync(policyFile, policy);
      fs.writeFileSync(path.join(dir, 'brief.md'), brief);
    } catch (error) { return no(error.message); }

    // The look is tried before every start: it must stop a delete and a read outside, and let a search of the
    // run's own folder be (a look that stops everything would only waste the person's plan).
    const deletes = lookAnswers(command, own);
    const outside = lookAnswers(command, own, { tool_name: 'Read', tool_input: { file_path: policyFile } });
    const mild = TOOLS[mode].includes('Glob') ? { tool_name: 'Glob', tool_input: { pattern: '**/*' } } : mode === 'look' ? { tool_name: 'Read', tool_input: { file_path: path.join(roots[0], 'page.png') } } : null;
    const harmless = mild !== null && lookAnswers(command, own, mild);
    fs.rmSync(stoppedFile, { force: true });
    if (!deletes || !outside) return no('the look before an act did not stop a delete and a read outside that it was shown');
    if (harmless) return no('the look before an act stopped a harmless look at the run\'s own folder');

    const agent = role.toLowerCase();
    const tools = OFFERED[mode];
    const settings = { hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command, timeout: 30 }] }] }, permissions: rulesFor({ mode, cwd: own, roots, env }) };
    const args = [
      '-p', '--agent', agent, '--agents', JSON.stringify({ [agent]: { description: definition.description, prompt: definition.prompt, tools, ...(model === null ? {} : { model }), maxTurns: turns } }),
      '--output-format', 'stream-json', '--verbose', '--permission-mode', 'dontAsk', '--tools', tools.join(','),
      '--settings', JSON.stringify(settings), '--setting-sources=', '--strict-mcp-config', '--disable-slash-commands',
      ...(model === null ? [] : ['--model', model]), '--max-turns', String(turns),
    ];
    const ran = await startClaude({ bin: found.bin, args, cwd: own, env, limitMs: minutes * 60 * 1000, signal, input: brief });
    const answer = ran.events.filter((e) => e.type === 'result').pop() || null;
    const text = answer ? String(answer.result || '').trim() : '';
    try { fs.writeFileSync(path.join(dir, 'answer.json'), JSON.stringify({ code: ran.code, stopped: ran.stopped, err: ran.err, answer }, null, 2)); } catch { /* the answer is still handed back */ }

    let kept = false;
    try { kept = crypto.createHash('sha256').update(fs.readFileSync(policyFile)).digest('hex') === sha; } catch { /* gone: changed */ }
    const limit = ran.stopped === null ? limitIn(ran.events, answer, text || ran.err) : null;
    let why = null;
    if (!ran.started && ran.stopped === null) why = `not started: ${ran.err.slice(0, 200)}`;
    else if (ran.stopped === 'signal') why = 'the run was stopped by the engine';
    else if (ran.stopped === 'limit') why = `the run took longer than its limit of ${minutes} minutes and was stopped`;
    else if (!kept) why = 'the rules of the run were changed while it worked, so its work is not taken';
    else if (limit) why = 'the person\'s Claude plan reached its limit';
    else if (!answer) why = `Claude ended with code ${ran.code} and no readable answer${ran.err ? `: ${ran.err.slice(0, 200)}` : ''}`;
    else if (answer.subtype === 'error_max_turns') why = `the run reached its ceiling of ${turns} steps and was stopped`;
    else if (ran.code !== 0 || answer.is_error === true || answer.subtype !== 'success') why = `Claude reported an error${text ? `: ${text.slice(0, 200)}` : ''}`;
    return {
      ok: why === null, text, session: answer && typeof answer.session_id === 'string' ? answer.session_id : null,
      usage: usageOf(ran.events, answer), stopped: stopsIn(stoppedFile), why, limit,
    };
  }

  // One run at a time: the runs share one sign-in (../body-claude.js says why).
  let chain = Promise.resolve();
  const runRole = (call = {}) => {
    const next = chain.then(() => one(call)).catch((error) => ({ ok: false, text: '', session: null, usage: null, stopped: [], why: `not started: ${error.message}`, limit: null }));
    chain = next;
    return next;
  };
  // Where the person's two limits stand, asked of Claude itself with no model turn; null when it cannot be had.
  runRole.readUsage = async ({ cwd = work } = {}) => {
    if (cwd === null) return null;
    try { fs.mkdirSync(cwd, { recursive: true }); return await readUsage({ claude, cwd, env, platform }); } catch { return null; }
  };
  // For a caller that takes the two apart.
  runRole.runRole = runRole;
  return runRole;
}

// `cwd` is a folder of the engine's own, never a project's.
async function readUsage({ claude = 'claude', cwd, env = process.env, platform = process.platform }) {
  const found = resolveClaude(claude, cwd, env, platform);
  return found.ok ? probeUsage({ bin: found.bin, cwd, env: withoutSession(env) }) : null;
}

module.exports = { createRunRole, readUsage, resolveClaude };
