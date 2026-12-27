'use strict';
// The tests of a project, run by the engine and by nobody else (docs/adr/0053).
//
//   await runTests({ cwd, evidenceFile }) -> { ok, passed, failed, output }
//
// Tests written by an agent are programs. They run under Node's permission model: they may read the
// unit's folder and nothing more, write nothing, and start no program, worker, addon or inspector. The
// network is closed by test-preload.js, which is a rule and not a wall. The engine finds the test files
// itself. No test at all is not a pass, and neither is a run that ended without its own whole report.

const fs = require('node:fs');
const path = require('node:path');
const { runProgram } = require('./programs');

const LIMIT_MS = 60000;
const MOST_ENTRIES = 20000;
const MOST_OUTPUT = 512 * 1024;

// Every test file of the folder, or why the folder is not fit to be run. A link anywhere in it is refused:
// Node's permission model follows a link out of the folder it was given.
function findTests(cwd) {
  const tests = [];
  let seen = 0;
  const walk = (rel) => {
    for (const name of fs.readdirSync(path.join(cwd, rel))) {
      if (rel === '' && name === '.git') continue;
      seen += 1;
      if (seen > MOST_ENTRIES) return 'the folder holds too many files to look through';
      const at = rel ? `${rel}/${name}` : name;
      const st = fs.lstatSync(path.join(cwd, at));
      if (st.isSymbolicLink()) return `a link in the project's folder: ${at}`;
      if (st.isDirectory()) { const wrong = walk(at); if (wrong) return wrong; continue; }
      if (!st.isFile()) return `neither a file nor a folder: ${at}`;
      if (st.nlink > 1) return `a file with a second name elsewhere: ${at}`;
      if (at.startsWith('test/') && at.endsWith('.test.mjs')) {
        if (/[*?[\]{}]/.test(at)) return `a test whose name is read as a pattern: ${at}`;
        tests.push(at);
      }
    }
    return null;
  };
  const wrong = walk('');
  return wrong ? { wrong } : { tests: tests.sort() };
}

// The numbers of the report's own last lines, or null when it has none or more than one.
function countsIn(output) {
  const read = (word) => { const found = [...output.matchAll(new RegExp(`^# ${word} (\\d+)\\r?$`, 'gm'))]; return found.length === 1 ? Number(found[0][1]) : null; };
  const counts = { tests: read('tests'), passed: read('pass'), failed: read('fail'), cancelled: read('cancelled') };
  return Object.values(counts).includes(null) ? null : counts;
}

async function runTests({ cwd, evidenceFile = null, limitMs = LIMIT_MS }) {
  let result;
  let ran = null;
  let tests = [];
  try {
    const real = process.platform === 'win32' ? fs.realpathSync.native(cwd) : fs.realpathSync(cwd);
    const found = findTests(real);
    if (found.wrong) result = { ok: false, passed: 0, failed: 0, output: `The tests were not run: ${found.wrong}.` };
    else if (!found.tests.length) result = { ok: false, passed: 0, failed: 0, output: 'The tests were not run: there is no test/**/*.test.mjs in the folder.' };
    else {
      tests = found.tests;
      ran = await runProgram({
        kind: 'node-test', cwd: real, limitMs, maxBytes: MOST_OUTPUT,
        args: ['--permission', `--allow-fs-read=${real}`, '--test', '--test-isolation=none', '--test-reporter=tap', ...tests],
      });
      const counts = countsIn(ran.out);
      const whole = counts !== null && !ran.truncated;
      const output = [ran.out, ran.err, ran.why && !(counts && counts.failed) ? `The test run ${ran.why}.` : '', whole ? '' : 'The test run gave no whole report of its own, so it does not count as passed.'].filter(Boolean).join('\n');
      result = {
        ok: ran.ok && whole && counts.passed > 0 && counts.failed === 0 && counts.cancelled === 0,
        passed: counts ? counts.passed : 0, failed: counts ? counts.failed + counts.cancelled : 0, output,
      };
    }
  } catch (error) { result = { ok: false, passed: 0, failed: 0, output: `The tests were not run: ${error.message}` }; }
  if (evidenceFile !== null) {
    try {
      fs.mkdirSync(path.dirname(evidenceFile), { recursive: true });
      fs.writeFileSync(evidenceFile, `Run by the engine: ${new Date().toISOString()}\nFiles: ${tests.join(', ') || 'none'}\nResult: ${result.ok ? 'passed' : 'not passed'}; passed ${result.passed}, failed ${result.failed}; exit code ${ran ? ran.code : 'none'}\n\n${result.output}\n`);
    } catch (error) { result = { ...result, ok: false, output: `${result.output}\nThe evidence could not be written: ${error.message}` }; }
  }
  return result;
}

module.exports = { runTests };
