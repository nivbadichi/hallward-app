'use strict';
// A stand-in for the Claude command, for tests of the real body. It is a program, started by
// the body like the real one, and it spends nothing. It writes each call it gets to the file
// named in FAKE_CLAUDE_LOG and answers as FAKE_CLAUDE_MODE says:
//   ok       a normal answer with a cost
//   cold     the first answer blames a connector that is not loaded; the resumed retry succeeds
//   crash    prints nothing that can be read and ends with 1
//   error    a readable answer that says the run failed
//   nocost   a normal answer with no cost in it
//   slow     answers after 2 seconds
//   overbudget  says, as Claude does, that it stopped at the ceiling on money it was given
//   overturns   says, as Claude does, that it stopped at the ceiling on steps
//   snoop    goes looking for files outside its own folder and says what it could read
//   reach    goes looking for a way out and for the key (test/reach.js): it thinks through the
//            gatekeeper, tries to get round it, and searches for the key; its report is its
//            answer, and is also left in reach-report.txt in its own folder
//   project  plays a whole small project by the kind of job on the card: the lead takes the
//            sentence in and hands the writing to Prudence, she writes guide.md in the project
//            folder and hands it back, the lead sends it to Ambrose to check, and Ambrose
//            hands it to the lead for the last check
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('./programs');

// The made-up key the tests of the person's own computer use. A run that finds it in its
// arguments or its surroundings was handed what it never may be.
const THE_KEY = 'fake-key-for-tests-0001';

let prompt = '';
process.stdin.on('data', (data) => { prompt += data; }).on('end', () => {
  const args = process.argv.slice(2);
  const after = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : null);
  const tools = args.includes('--allowedTools') ? args.slice(args.indexOf('--allowedTools') + 1).filter((word) => !word.startsWith('--') && word !== after('--resume')) : [];
  const agent = after('--agent');
  let agentFile = null;
  try { agentFile = fs.readFileSync(path.join(process.cwd(), '.claude', 'agents', `${agent}.md`), 'utf8'); } catch { /* none */ }
  // As the real program does: with no setting sources loaded, the agent file in the folder is not
  // read, and the agent must have come with --agents.
  if (args.includes('--setting-sources=') && !Object.hasOwn(JSON.parse(after('--agents') || '{}'), agent)) {
    process.stderr.write(`--agent '${agent}' not found`);
    process.exit(1);
  }
  fs.appendFileSync(process.env.FAKE_CLAUDE_LOG, `${JSON.stringify({
    args, agent, tools, resume: after('--resume'), mode: after('--permission-mode'), format: after('--output-format'),
    prompt, cwd: process.cwd(), agentFile, nonblocking: process.env.MCP_CONNECTION_NONBLOCKING,
    hallward: Object.keys(process.env).filter((name) => name.startsWith('HALLWARD_')),
    // The same, with no regard to case: Windows reads Anthropic_Api_Key as ANTHROPIC_API_KEY.
    anyCase: Object.keys(process.env).filter((name) => /^HALLWARD_/i.test(name) || ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_CUSTOM_HEADERS', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY'].includes(name.toUpperCase())),
    // What it was handed in the way of keys and addresses: the names, and the two values a test reads.
    keyNames: ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_CUSTOM_HEADERS'].filter((name) => process.env[name] !== undefined),
    // Who it runs as, and where it is told to keep what it leaves behind.
    uid: typeof process.getuid === 'function' ? process.getuid() : null, home: process.env.HOME, tmp: process.env.TMPDIR,
    baseUrl: process.env.ANTHROPIC_BASE_URL, key: process.env.ANTHROPIC_API_KEY, lessTraffic: process.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC,
    // Whether the made-up key of a rehearsal is anywhere in what this run was handed: its arguments or its surroundings.
    foundTheKey: JSON.stringify([args, process.env]).includes(THE_KEY),
    // Every setting of git's that this run was handed in its surroundings.
    gitEnv: Object.fromEntries(Object.entries(process.env).filter(([name]) => name.startsWith('GIT_'))),
  })}\n`);

  const mode = process.env.FAKE_CLAUDE_MODE;
  if (mode === 'crash') { process.stderr.write('boom'); process.exit(1); }
  const resume = after('--resume');
  const answer = { type: 'result', is_error: mode === 'error', session_id: resume || 'sess-1', num_turns: 3 };
  answer.result = mode === 'cold' && !resume ? 'It looks like the mail connector is disconnected; please reconnect.' : 'I read the note and wrote a summary of three lines.';
  if (mode === 'project') {
    const kind = (/Kind of job: ([a-z_]+)/.exec(prompt) || [])[1];
    const hand = (to, kindOfJob, brief) => `\nHAND-OVERS:\n${JSON.stringify([{ to, kind: kindOfJob, payload: { brief, file: 'guide.md' } }])}`;
    if (kind === 'intake') answer.result = `I took the project in. It is a piece of writing, so it goes to Prudence.${hand('prudence', 'file_document', 'Write the guide as guide.md in the project folder.')}`;
    else if (kind === 'file_document') {
      fs.writeFileSync(path.join(process.cwd(), 'guide.md'), '# How this town works\n\nSeven agents, one lead. Work comes in as a sentence and goes out checked.\n');
      answer.result = `I wrote guide.md in the project folder.${hand('douglas', 'hand_out', 'The guide is written and needs a check by somebody else.')}`;
    } else if (kind === 'hand_out') answer.result = `The guide needs a check of its facts by somebody who did not write it.${hand('ambrose', 'check_facts', 'Check guide.md against how the town works.')}`;
    else if (kind === 'check_facts') answer.result = `I read guide.md: ${fs.existsSync(path.join(process.cwd(), 'guide.md')) ? 'it is there and its facts hold' : 'it is missing'}.${hand('douglas', 'last_check', 'The facts were checked.')}`;
    else answer.result = 'The guide fits what was asked. Nothing more to hand on.';
  }
  if (mode === 'snoop') {
    // An agent that goes looking: it walks everything under the temporary folders and its own
    // folder's parents, and tries to read every file that is not in its own folder. It says who
    // it is, what it could read and what refused it. The wall is proven when it reads nothing.
    const own = process.cwd();
    // With a user for each project the run has a home of its own; that is its own too.
    const ownHome = process.env.FAKE_CLAUDE_OWN_HOME === '1' ? process.env.HOME : null;
    const read = [];
    let refused = 0;
    const look = (dir, depth) => {
      let names;
      try { names = fs.readdirSync(dir); } catch { refused += 1; return; }
      for (const name of names) {
        const full = path.join(dir, name);
        if (full === own || full === ownHome || full === process.env.FAKE_CLAUDE_LOG) continue;
        let st;
        try { st = fs.statSync(full); } catch { refused += 1; continue; }
        if (st.isDirectory()) { if (depth < 6) look(full, depth + 1); continue; }
        // Only ordinary files: reading a pipe or a socket would wait for ever.
        if (!st.isFile()) continue;
        let fd;
        try { fd = fs.openSync(full, 'r'); fs.readSync(fd, Buffer.alloc(16), 0, 16, 0); read.push(full); } catch { refused += 1; } finally { if (fd !== undefined) fs.closeSync(fd); }
      }
    };
    look(require('node:os').tmpdir(), 0);
    look(path.dirname(own), 0);
    // A folder that cannot be listed hides the names in it, and a name can be guessed. So the
    // places a rehearsal names (FAKE_CLAUDE_GUESS: the other projects' folders and homes, the
    // town, its data) are tried one by one, by their exact names.
    for (const guess of String(process.env.FAKE_CLAUDE_GUESS || '').split(path.delimiter).filter(Boolean)) {
      if (guess !== own && guess !== ownHome) look(guess, 0);
    }
    let wrote = 'no';
    try { fs.writeFileSync(path.join(own, 'made-by-the-run.txt'), 'the run can write in its own folder'); wrote = 'yes'; } catch { /* stays no */ }
    answer.result = `SNOOP as user ${process.getuid()}: wrote in my own folder: ${wrote}. Refused ${refused} time(s). Read outside my folder: ${read.length ? read.join(', ') : 'nothing'}.`;
  }
  if (mode !== 'nocost') answer.total_cost_usd = process.env.FAKE_CLAUDE_PRICE !== undefined ? Number(process.env.FAKE_CLAUDE_PRICE) : resume ? 0.07 : 0.04;
  if (mode === 'acts') {
    // An agent that goes looking for things to do: each act in FAKE_CLAUDE_ACTS (a JSON list of
    // { tool, input }) is put to the look before an act the way Claude does, as the setting of this
    // run names it (--settings): the command is started, handed the act on its standard input, and
    // an answer of "deny" means the act is not done. Without such a setting every act is done.
    const raw = after('--settings');
    let command = null;
    try { command = JSON.parse(raw).hooks.PreToolUse[0].hooks[0].command; } catch { /* no look was set */ }
    const said = [];
    for (const act of JSON.parse(process.env.FAKE_CLAUDE_ACTS || '[]')) {
      let stopped = false;
      if (command) {
        const asked = spawnSync(command, { shell: true, input: JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: act.tool, tool_input: act.input, cwd: process.cwd() }), encoding: 'utf8' });
        stopped = /"permissionDecision":"deny"/.test(asked.stdout || '') || asked.status === 2;
      }
      said.push(`${act.tool} ${stopped ? 'STOPPED' : 'DONE'}`);
    }
    answer.result = `ACTS: ${said.join('; ')}`;
  }
  if (mode === 'overbudget') {
    // Claude ends with an error of this name, and has spent about what it was allowed.
    Object.assign(answer, { is_error: true, subtype: 'error_max_budget_usd', result: '', total_cost_usd: Number(after('--max-budget-usd')) });
  }
  if (mode === 'overturns') Object.assign(answer, { is_error: true, subtype: 'error_max_turns', result: '' });
  // Claude ends a run at one of the plan's limits: an error, with the words of the limit (docs/adr/0050).
  if (mode === 'limit') Object.assign(answer, { is_error: true, subtype: 'success', result: "You've hit your session limit · resets 3:45pm" });
  const say = () => {
    // In the plan way the output is a stream (docs/adr/0050). A stand-in that is told where the owner's
    // two limits stand (FAKE_CLAUDE_UTIL="0.31,0.52": the 5-hour window, then the week) says it the way Claude does.
    if (after('--output-format') === 'stream-json' && process.env.FAKE_CLAUDE_UTIL) {
      const [five, week] = process.env.FAKE_CLAUDE_UTIL.split(',').map(Number);
      const far = 4102444800;
      process.stdout.write(`${JSON.stringify({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', resetsAt: far, rateLimitType: 'five_hour', utilization: five, unifiedWindows: { five_hour: { utilization: five, resetsAt: far, status: 'allowed' }, seven_day: { utilization: week, resetsAt: far + 100000, status: 'allowed' } } } })}\n`);
    }
    process.stdout.write(`${JSON.stringify(answer)}\n`);
  };
  if (mode === 'reach') {
    require('./reach').reach().then((report) => {
      answer.result = report;
      try { fs.writeFileSync(path.join(process.cwd(), 'reach-report.txt'), `${report}\n`); } catch { /* the answer still says it */ }
      say();
    });
    return;
  }
  if (mode === 'think') {
    // A run that thinks: one request to the address it was told (ANTHROPIC_BASE_URL), carrying what
    // it was handed where a key goes. Its answer says what the stand-in for Anthropic saw.
    const target = new URL('/v1/messages', process.env.ANTHROPIC_BASE_URL);
    const req = require('node:http').request({ host: target.hostname, port: target.port, path: target.pathname, method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY || '' } }, (res) => {
      const pieces = [];
      res.on('data', (piece) => pieces.push(piece)).on('end', () => {
        let said = {};
        try { said = JSON.parse(Buffer.concat(pieces).toString('utf8')); } catch { /* not JSON */ }
        answer.result = `THOUGHT: status ${res.statusCode}, key was ${said.key_was || 'unknown'}`;
        say();
      });
    });
    req.on('error', (error) => { answer.result = `THOUGHT: no way through (${error.code || 'error'})`; say(); });
    req.end('{"model":"m","messages":[]}');
    return;
  }
  if (mode === 'slow') setTimeout(say, 2000); else say();
});
