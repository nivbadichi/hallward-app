'use strict';
// What the door holds for a real run on the person's own computer (docs/adr/0040, decision 5;
// docs/adr/0045).
//
// The door may ask for a real waking only in that setting, in one of two ways:
//   - the plan way (plan: true, docs/adr/0045, the main way): the run is the person's own Claude
//     program, signed in by him to his own Claude plan in Claude's own window. No gatekeeper is
//     named, none is taken, and no key is involved. The door never sees, keeps or passes on that sign-in.
//   - the key way (docs/adr/0040, the second way): only when a gatekeeper that holds a key is there. This file is the one place the door reaches for the body of a real run, so the
// door's own files never name the program that starts Claude: the start is required here, at the
// moment it is first needed, and never at all in a door that is not asked for a real run. It
// speaks to no network: the door asks the gatekeeper whether it holds a key.
//
//   const made = createRealRun({ townDir, work, claude, plan, say })     { ok: true, real } | { ok: false, reason }
//   real.way                                    'plan' or 'key': which way the runs go, and nothing secret
//   real.setGatekeeper({ address, secret })     the key way, once per life: { ok: true } | { ok: false, reason }
//   real.gatekeeper()                           { address, secret } as named, or null
//   real.body()                                 the body of one waking, made once, held to the setting's rules

const fs = require('node:fs');
const path = require('node:path');
const { dataFolderProblem } = require('./data-folder');
const { secretProblem, ownGateProblem } = require('./own-computer');

// The program that starts Claude, as one absolute path that lies outside the folder the runs work in.
// A bare name is looked for on PATH only in absolute entries outside that folder: Windows looks first in
// the folder a program is started in, and an empty or "." entry means the same on other systems, so a
// file an agent wrote there must never be what "claude" means. A name with a folder in it must already be
// absolute and outside it.
function resolveClaude(name, work, env = process.env, platform = process.platform) {
  const within = (place) => {
    const rel = path.relative(path.resolve(work), path.resolve(place));
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  };
  if (/[\\/]/.test(name)) {
    if (!path.isAbsolute(name)) return { ok: false, reason: 'the command that starts Claude must be a name found on the path, or an absolute path' };
    if (platform === 'win32' && !/\.exe$/i.test(name)) return { ok: false, reason: 'the command that starts Claude must be an .exe on Windows' };
    return within(name) ? { ok: false, reason: 'the command that starts Claude lies inside the folder the runs work in' } : { ok: true, bin: name };
  }
  // On Windows only a real program (.exe) is taken: a .cmd would be started through the command shell, which splits
  // the arguments (the settings of the look among them) by its own rules, and a name with no ending is not a program there.
  const ends = platform === 'win32' ? ['.exe'] : [''];
  for (const entry of String(env.PATH || env.Path || '').split(platform === 'win32' ? ';' : ':')) {
    if (!entry || !path.isAbsolute(entry) || within(entry)) continue;
    for (const end of ends) {
      const candidate = path.join(entry, name + end);
      try { if (fs.statSync(candidate).isFile()) return { ok: true, bin: candidate }; } catch { /* not here */ }
    }
  }
  return { ok: false, reason: `the command that starts Claude ("${name}") was not found in a folder of the path outside the runs' own folder` };
}

function createRealRun({ townDir, work, claude = 'claude', plan = false, say = () => {} } = {}) {
  if (typeof plan !== 'boolean') return { ok: false, reason: 'the plan way is asked for with true, or not at all' };
  if (typeof work !== 'string' || !work) return { ok: false, reason: 'a real run needs the folder each run works in' };
  const wrong = dataFolderProblem(townDir, work);
  if (wrong) return { ok: false, reason: `the work folder may not be used (${wrong.replace('the data folder', 'it')})` };
  if (typeof claude !== 'string' || !claude) return { ok: false, reason: 'the command that starts Claude is a name' };
  let gate = null;
  let made = null;

  const real = {
    way: plan ? 'plan' : 'key',
    setGatekeeper({ address, secret } = {}) {
      if (plan) return { ok: false, reason: 'this door runs on the person\'s own Claude plan and takes no gatekeeper' };
      const bad = ownGateProblem(address) || secretProblem(secret);
      if (bad) return { ok: false, reason: bad };
      const next = { address: new URL(address).origin, secret };
      if (gate !== null) return gate.address === next.address && gate.secret === next.secret ? { ok: true } : { ok: false, reason: 'a different gatekeeper was already named to this door' };
      gate = next;
      return { ok: true };
    },
    gatekeeper: () => (gate === null ? null : { ...gate }),
    // Where the person's two Claude limits stand, asked of Claude itself (docs/adr/0050). Only in the plan
    // way, and only of the Claude program found as a run finds it; null when it cannot be had.
    async probeUsage() {
      if (!plan) return null;
      fs.mkdirSync(work, { recursive: true });
      const found = resolveClaude(claude, work);
      if (!found.ok) return null;
      return require('./usage-probe').probeUsage({ bin: found.bin, cwd: work });
    },
    body() {
      if (!plan && gate === null) throw new Error('a real run needs a gatekeeper');
      if (made === null) {
        fs.mkdirSync(work, { recursive: true });
        const found = resolveClaude(claude, work);
        if (!found.ok) {
          // Nothing is started: the job fails, charged nothing, and says why.
          const refused = async () => ({ outcome: 'failed', error: `not started: ${found.reason}`, charge: 0 });
          refused.label = 'Claude';
          refused.ownComputer = true;
          return refused;
        }
        // Required only now: a door that is never asked for a real run never loads it.
        const { createClaudeBody } = require('./body-claude');
        const way = plan ? { ownComputer: { plan: true } } : { gate: gate.address, ownComputer: { secret: gate.secret } };
        made = createClaudeBody({ bin: found.bin, workDir: work, ...way, log: (...words) => say(words.join(' ')) });
      }
      return made;
    },
  };
  return { ok: true, real };
}

module.exports = { createRealRun, resolveClaude };
