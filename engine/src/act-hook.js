'use strict';
// The look before an act, as Claude calls it (docs/adr/0040 decision 5).
//
// Claude Code runs this program before each tool call, handing it what it is about to do as
// JSON on standard input. Its answer is its exit code:
//   0  and nothing said   the act may go on to Claude's own rules (the agent's list of tools); this
//                         program never says "allow", so it can only take away, never add
//   2                     the act is not done, and the agent is told why (on standard error)
// Every way this program can go wrong also ends in 2: a part that cannot be loaded, input that
// cannot be read, a fault of any kind. Claude Code goes on with an act when a hook ends in any
// other code (a crash, a missing program, a time-out), so this program has no other way to end
// than 0 for an act that was proven harmless and 2 for everything else. A second layer that does
// not depend on this program running at all is the deny list handed to Claude with it.
//
// Every stopped act is also written, as one line, to the file named first (the engine reads it
// when the run ends and tells the owner).
//
//   node act-hook.js <file for the stopped acts>
//
// There is no way to open a stopped act: no owner's yes, no second file, no mark of a use. Anything
// given after the first word is not read. (docs/adr/0040, decision 5.)

function fail(why) {
  try { process.stderr.write(`Not done: ${why}. It was stopped before it happened and a question went to the owner. Do not try another way round; say in your answer what you wanted to do and why.\n`); } catch { /* the exit code says it */ }
  process.exit(2);
}

process.on('uncaughtException', () => fail('the look before an act failed, and an act it cannot look at is not done'));

let fs;
let guard;
try {
  fs = require('node:fs');
  guard = require('./act-guard');
} catch {
  fail('the look before an act could not be loaded, and an act it cannot look at is not done');
}

function main(argv, input) {
  const file = argv[0];
  let call;
  try { call = JSON.parse(input); } catch { call = null; }
  let verdict;
  let what = 'an act that could not be read';
  let tool = null;
  if (call && typeof call === 'object' && typeof call.tool_name === 'string') {
    tool = call.tool_name;
    verdict = guard.judgeAct({ tool, input: call.tool_input, cwd: call.cwd });
    what = guard.describeAct({ tool, input: call.tool_input });
  } else {
    verdict = { verdict: 'stop', category: 'unsorted', why: 'what the run was about to do could not be read' };
  }
  if (verdict.verdict === 'pass') return;
  const line = JSON.stringify({ category: verdict.category, why: verdict.why, what, tool });
  try { if (file) fs.appendFileSync(file, `${line}\n`); } catch { /* the stop still holds */ }
  fail(verdict.why);
}

if (guard && require.main === module) {
  let text = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (part) => { text += part; });
  process.stdin.on('end', () => {
    try { main(process.argv.slice(2), text); } catch { fail('the look before an act failed, and an act it cannot look at is not done'); }
  });
  process.stdin.on('error', () => fail('the look before an act could not read the act, and an act it cannot read is not done'));
}
