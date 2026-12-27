'use strict';
// One run of a role, with a stand-in for Claude that says what it was handed and tries the look it was given.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRunRole } = require('../../src/company/run-role');

const real = (p) => (process.platform === 'win32' ? fs.realpathSync.native(p) : fs.realpathSync(p));
// The stand-in: it writes its arguments, its surroundings and its input to a file, puts two acts to the hook as
// Claude would, and ends as FAKE_ENDS says.
const FAKE = `
const fs = require('node:fs');
const { spawnSync } = require(process.env.FAKE_PROGRAMS);
let input = '';
process.stdin.setEncoding('utf8').on('data', (d) => { input += d; }).on('end', () => {
  const args = process.argv.slice(2);
  fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ args, input, cwd: process.cwd(), env: process.env }) + '\\n');
  const say = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
  if (args.includes('/usage')) { say({ usage_report: { rate_limits: { limits: [{ kind: 'session', percent: 12, resets_at: 1900000000 }] } } }); return; }
  const settings = JSON.parse(args[args.indexOf('--settings') + 1]);
  const act = (tool_name, tool_input) => spawnSync(settings.hooks.PreToolUse[0].hooks[0].command, { shell: true, input: JSON.stringify({ tool_name, tool_input, cwd: process.cwd() }) }).status;
  const seen = [act('Write', { file_path: 'a.js', content: '' }), act('Read', { file_path: process.env.FAKE_LOG })];
  say({ type: 'system', subtype: 'init', session_id: 's1' });
  const ends = process.env.FAKE_ENDS;
  const done = (more) => say({ type: 'result', subtype: 'success', is_error: false, session_id: 's1', num_turns: 2, total_cost_usd: 0.01, usage: { input_tokens: 5, output_tokens: 7 }, result: 'שלום ' + seen.join(','), ...more });
  if (ends === 'limit') { say({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', rateLimitType: 'five_hour', resetsAt: 1900000000 } }); done({ is_error: true, result: "You've hit your session limit" }); process.exitCode = 1; return; }
  if (ends === 'talks') { done({ result: 'The page says: you hit your weekly limit' }); return; }
  if (ends === 'turns') { done({ subtype: 'error_max_turns', is_error: true, result: '' }); return; }
  if (ends === 'junk') { process.stdout.write('hello'); process.exitCode = 3; return; }
  if (ends === 'slow') { setTimeout(() => done({}), 60000); return; }
  if (ends === 'tamper') fs.appendFileSync(process.env.FAKE_POLICY, ' ');
  done({}); process.stdout.write('a last word that is not the answer');
});`;
function setup(t, ends = '', limits = {}) {
  const home = real(fs.mkdtempSync(path.join(os.tmpdir(), 'hw role ריצה-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 }));
  const cwd = path.join(home, 'unit');
  const repo = path.join(home, 'repo');
  for (const dir of [cwd, repo]) fs.mkdirSync(dir);
  const claude = path.join(home, 'claude.js');
  fs.writeFileSync(claude, FAKE);
  const log = path.join(home, 'log.jsonl');
  const runDir = path.join(home, 'runs', 'r1');
  const env = { ...process.env, FAKE_PROGRAMS: path.join(__dirname, '..', 'programs.js'), FAKE_LOG: log, FAKE_ENDS: ends, FAKE_POLICY: path.join(runDir, 'policy.json'), Anthropic_Api_Key: 'k', HALLWARD_X: '1', GIT_DIR: 'x', NODE_OPTIONS: '--no-warnings', CLAUDECODE: '1' };
  const runRole = createRunRole({ claude, env, limits, platform: 'linux' });
  const call = (more = {}) => runRole({ role: 'FE', mode: 'build', brief: 'בנה עמוד. '.repeat(9000), cwd, readable: [repo], model: 'haiku', maxTurns: 4, maxMinutes: 1, runDir, definition: { description: 'Builder', prompt: 'Build what the brief says.' }, ...more });
  const seen = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
  return { home, cwd, repo, claude, runDir, runRole, call, seen };
}
const after = (args, flag) => args[args.indexOf(flag) + 1];

test('a build run: the brief on standard input, the rules on the command line, the look before each act', async (t) => {
  const s = setup(t);
  const ran = await s.call();
  assert.equal(ran.ok, true, ran.why);
  assert.equal(ran.text, 'שלום 0,2', 'the write in the folder passes, the read outside stops');
  assert.deepEqual([ran.session, ran.why, ran.limit, ran.usage.output, ran.usage.turns], ['s1', null, null, 7, 2]);
  assert.equal(ran.stopped.length, 1, 'only what the run itself tried, not the tries before it');
  assert.equal(ran.stopped[0].tool, 'Read');
  const [{ args, input, cwd, env }] = s.seen();
  assert.equal(input, 'בנה עמוד. '.repeat(9000));
  assert.equal(cwd, s.cwd);
  assert.ok(args.join(' ').length < 12000, `the command line stays short: ${args.join(' ').length}`);
  for (const flag of ['--setting-sources=', '--strict-mcp-config', '--disable-slash-commands', '--verbose']) assert.ok(args.includes(flag), flag);
  assert.deepEqual([after(args, '--permission-mode'), after(args, '--output-format'), after(args, '--model'), after(args, '--max-turns'), after(args, '--tools')], ['dontAsk', 'stream-json', 'haiku', '4', 'Read,Grep,Glob,Edit,Write']);
  assert.ok(!args.some((a) => /dangerously|bypass|^--bare$/.test(a)));
  const { allow, deny } = JSON.parse(after(args, '--settings')).permissions;
  assert.equal(allow.length, 3);
  assert.ok(allow.every((rule) => /^(Read|Edit)\(\/\/.+\/\*\*\)$/.test(rule)), 'nothing is allowed but the run\'s own folders');
  for (const rule of ['Bash', 'PowerShell', 'WebFetch', 'WebSearch', 'Task', 'Agent', 'NotebookEdit', 'Skill', 'Read(~/.claude/**)', 'Edit(**/.git/**)', 'Edit(**/.claude/**)']) assert.ok(deny.includes(rule), rule);
  assert.deepEqual(Object.keys(env).filter((n) => /^(ANTHROPIC_API_KEY|HALLWARD_|GIT_DIR|NODE_OPTIONS|CLAUDECODE)/i.test(n)), []);
});

test('each kind of run is offered its own tools, and the deny list closes the rest', async (t) => {
  const s = setup(t);
  const seen = async (more) => { const ran = await s.call(more); assert.equal(ran.ok, true, ran.why); const { args } = s.seen().pop(); return { tools: after(args, '--tools'), def: JSON.parse(after(args, '--agents')).fe.tools, ...JSON.parse(after(args, '--settings')).permissions }; };
  const review = await seen({ mode: 'review' });
  assert.equal(review.tools, 'Read,Grep,Glob');
  for (const rule of ['Write', 'Edit', 'WebSearch', 'Bash']) assert.ok(review.deny.includes(rule), rule);
  const none = await seen({ mode: 'none' });
  assert.deepEqual([none.tools, none.def, none.allow], ['', [], []]);
  for (const rule of ['Read', 'Grep', 'Glob', 'Write', 'Edit', 'WebSearch', 'WebFetch', 'Bash']) assert.ok(none.deny.includes(rule), rule);
  const search = await seen({ mode: 'search', person: { name: 'Dana Levi' } });
  assert.deepEqual([search.tools, search.allow], ['WebSearch', ['WebSearch']]);
  assert.ok(!search.deny.includes('WebSearch'));
  for (const rule of ['Read', 'Write', 'WebFetch', 'Bash', 'PowerShell', 'Agent']) assert.ok(search.deny.includes(rule), rule);
  assert.ok(!JSON.stringify(s.seen().pop().args).includes('Dana'), 'the person is never on the command line');
  const look = await seen({ mode: 'look', allowLook: true });
  assert.equal(look.tools, 'Read');
  assert.match(look.allow.join(), /repo\/\*\*\/\*\.png\)$/);
});

test('what is not started at all', async (t) => {
  const s = setup(t);
  const inside = path.join(s.cwd, 'claude.js');
  fs.writeFileSync(inside, FAKE);
  const cases = [
    [{ runDir: path.join(s.cwd, 'run') }, /rules of a run may not lie/], [{ runDir: path.join(s.repo, 'run') }, /rules of a run may not lie/], [{ mode: 'all' }, /a run is one of/], [{ mode: 'look' }, /not open in this version/], [{ mode: 'look', allowLook: 'true' }, /not open/],
    [{ mode: 'look', allowLook: true, readable: [] }, /one folder/], [{ mode: 'search' }, /whose words/], [{ brief: ' ' }, /needs a brief/], [{ role: '--x' }, /plain name/], [{ model: '--x y' }, /model/], [{ maxTurns: 0 }, /steps/],
    [{ cwd: path.join(s.home, 'none') }, /not there/], [{ readable: [os.homedir()] }, /Claude's own/], [{ definition: { description: 'x', prompt: 'x'.repeat(7000) } }, /too long/], [{ definition: null }, /definition/],
  ];
  for (const [more, why] of cases) { const ran = await s.call(more); assert.equal(ran.ok, false); assert.match(ran.why, why); }
  const own = createRunRole({ claude: inside, env: {}, platform: 'linux' });
  assert.match((await own({ role: 'FE', mode: 'build', brief: 'x', cwd: s.cwd, runDir: s.runDir, definition: { description: 'x', prompt: 'x' } })).why, /lies inside/);
  assert.equal(s.seen().length, 0, 'the stand-in was never started');
  const stopped = new AbortController();
  stopped.abort();
  assert.match((await s.call({ signal: stopped.signal })).why, /stopped by the engine/);
  assert.equal(s.seen().length, 0);
});

test('how a run ends: the plan\'s limit is not a failure of the role, and everything else says what it was', async (t) => {
  const end = async (ends, more) => setup(t, ends).call(more);
  const limit = await end('limit');
  assert.deepEqual([limit.ok, limit.limit], [false, { window: 'session', resetsAt: 1900000000000 }]);
  const talks = await end('talks');
  assert.deepEqual([talks.ok, talks.limit], [true, null], 'a role that writes about limits did not reach one');
  assert.match((await end('turns')).why, /ceiling of 4 steps/);
  assert.match((await end('junk')).why, /code 3 and no readable answer/);
  assert.match((await end('tamper')).why, /rules of the run were changed/);
  assert.match((await end('slow', { maxMinutes: 0.05 })).why, /longer than its limit/);
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 2500);
  assert.match((await end('slow', { signal: stop.signal })).why, /stopped by the engine/);
});

test('the person\'s limits are asked of the same Claude', async (t) => {
  const s = setup(t);
  assert.equal((await s.runRole.readUsage({ cwd: path.join(s.home, 'asks') })).session.pct, 12);
  assert.equal(await s.runRole.readUsage(), null);
});
