'use strict';
// Asking Claude where the person's two limits stand (docs/adr/0050).
//
// One command: `claude -p "/usage" --output-format stream-json --verbose`. Claude answers it itself,
// from its own account, with no model turn: it costs nothing and uses none of the plan. The answer
// carries a structured usage_report (the 5-hour session and the week, each with a percent and the
// time it resets), which usage.js reads. The command is started the way a run is, with every key and
// sign-in name taken off, so Claude answers for the person's own sign-in and nothing else; none of
// his settings, hooks or connectors are loaded for it. It never reads or passes on the sign-in itself.
// The program is started by body-claude.js, the one file that starts programs.

const { parseProbe } = require('./usage');

// Resolves a reading ({ session, week, at }), or null when Claude gave none: not signed in to a plan,
// a Claude that does not know /usage, no answer in time. It never rejects.
async function probeUsage({ bin, cwd, now = Date.now, limitMs = 30 * 1000, env = process.env }) {
  // Required here so a door that never probes never loads the body.
  const { askClaude, childEnv, TAKEN_OFF_NAMES } = require('./body-claude');
  const base = childEnv(env);
  for (const name of Object.keys(base)) {
    const upper = name.toUpperCase();
    if (upper.startsWith('HALLWARD_') || upper.startsWith('GIT_') || TAKEN_OFF_NAMES.some((taken) => taken.toUpperCase() === upper)) delete base[name];
  }
  base.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = '1';
  const args = ['-p', '/usage', '--output-format', 'stream-json', '--verbose', '--setting-sources=', '--strict-mcp-config'];
  const out = await askClaude({ bin, args, cwd, env: base, limitMs });
  return out === null ? null : parseProbe(out, now());
}

module.exports = { probeUsage };
