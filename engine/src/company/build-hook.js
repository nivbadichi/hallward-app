'use strict';
// The look before an act of a role of the company, as Claude calls it (docs/adr/0053).
//
//   node build-hook.js <policy file> <sha256 of it>
//
// The same bargain as act-hook.js: 0 and nothing said lets the act go on to Claude's own rules, 2 stops
// it, and every way this program can go wrong is 2. What it holds the run to (its mode, its folder, the
// folders it may read, where to write what was stopped, and for a search what is the client's own) is in a file the engine wrote outside every
// folder the run can write to. The file is read once and its sha256 compared with the one on the
// command line: a file that changed stops everything.

function fail(why) {
  try { process.stderr.write(`Not done: ${why}. It was stopped before it happened and nobody's yes opens it. Do not try another way round; work with the files in your own folder, and say in your answer what you wanted to do and why.\n`); } catch { /* the exit code says it */ }
  process.exit(2);
}
const FAULT = 'the look before an act failed, and an act it cannot look at is not done';
process.on('uncaughtException', () => fail(FAULT));
process.on('unhandledRejection', () => fail(FAULT));

let fs;
let path;
let crypto;
let guard;
let describeAct;
try {
  fs = require('node:fs');
  path = require('node:path');
  crypto = require('node:crypto');
  guard = require('./build-guard');
  ({ describeAct } = require('../act-guard'));
} catch { fail(FAULT); }

function readPolicy(file, sha) {
  if (typeof file !== 'string' || !path.isAbsolute(file) || !/^[0-9a-f]{64}$/.test(String(sha))) return null;
  let bytes;
  try { bytes = fs.readFileSync(file); } catch { return null; }
  if (crypto.createHash('sha256').update(bytes).digest('hex') !== sha) return null;
  let policy;
  try { policy = JSON.parse(bytes.toString('utf8')); } catch { return null; }
  return policy && typeof policy === 'object' && typeof policy.cwd === 'string' && Array.isArray(policy.roots) && typeof policy.stopped === 'string' ? policy : null;
}

// A run makes at most three searches. Each takes one of three places, made as a new file that cannot be
// made twice, so that searches asked for at the same moment are counted too.
const MOST_SEARCHES = 3;
function takeSearch(place) {
  if (typeof place !== 'string' || !path.isAbsolute(place)) return false;
  for (let n = 1; n <= MOST_SEARCHES; n += 1) {
    try { fs.writeFileSync(`${place}-${n}`, '', { flag: 'wx' }); return true; } catch (e) { if (!e || e.code !== 'EEXIST') return false; }
  }
  return false;
}

function main(argv, text) {
  const policy = readPolicy(argv[0], argv[1]);
  if (policy === null) fail('the rules of this run are missing or were changed, so nothing is done');
  let call;
  try { call = JSON.parse(text); } catch { call = null; }
  let verdict;
  let tool = null;
  let what = 'an act that could not be read';
  if (call && typeof call === 'object' && typeof call.tool_name === 'string') {
    tool = call.tool_name;
    what = describeAct({ tool, input: call.tool_input });
    const real = (p) => (process.platform === 'win32' ? fs.realpathSync.native(p) : fs.realpathSync(p));
    let same = false;
    try { same = typeof call.cwd === 'string' && real(call.cwd) === real(policy.cwd); } catch { /* not the same */ }
    // A name with no root is read from the folder the run stands in: one that moved is not followed.
    verdict = same
      ? guard.judge({ mode: policy.mode, tool, input: call.tool_input, cwd: policy.cwd, roots: policy.roots, person: policy.person || null })
      : { verdict: 'stop', category: 'unsorted', why: 'the run no longer stands in its own folder' };
    if (verdict.verdict === 'pass' && tool === 'WebSearch' && !takeSearch(policy.searches)) verdict = { verdict: 'stop', category: 'send', why: `a run makes at most ${MOST_SEARCHES} searches` };
  } else verdict = { verdict: 'stop', category: 'unsorted', why: 'what the run was about to do could not be read' };
  if (verdict.verdict === 'pass') return;
  try { fs.appendFileSync(policy.stopped, `${JSON.stringify({ category: verdict.category, why: verdict.why, what, tool })}\n`); } catch { /* the stop still holds */ }
  fail(verdict.why);
}

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (part) => { input += part; });
process.stdin.on('end', () => { try { main(process.argv.slice(2), input); } catch { fail(FAULT); } });
process.stdin.on('error', () => fail(FAULT));
