'use strict';
// The first real run: one harmless job, done by real Claude, started by hand (the plan's slice 3c).
//   node engine/scripts/first-real-run.js
// It is meant to run inside the container for real runs (docker/run.Dockerfile), after the owner
// has signed Claude in there himself. It works on a throwaway copy of the sample town and touches
// nothing else. The job: read a short note that came with the job, and write a three-line
// summary of it to a file in the run's own folder.
//
// The command to start is `claude`, unless HALLWARD_CLAUDE names another (a rehearsal uses the
// stand-in program of the tests, so the whole road can be walked without Claude).
// Everything is typed through the engine's own command, like the tour: nothing is done behind it.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { main } = require('../bin/hallward');
const { folderFor } = require('../src/body-claude');

const NOTE = [
  'Notes from the planning meeting. The spring fair moves from the square to the old station hall,',
  'because the square is being repaved until May. Stalls open at ten and close at six. The town pays',
  'for the hall; each stall brings its own table. Rain is no longer a worry, parking is: the station',
  'has forty places, so the bus line adds two runs on the day. Volunteers meet on the Thursday before.',
].join(' ');
const ASK = 'Write a summary of this note in exactly three lines to a file named summary.md in your current folder. Read nothing else and change nothing else.';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hallward-real-run-'));
const town = path.join(home, 'town');
const out = path.join(home, 'agent-files');
// The run works apart from the town and its data, and is started as another user who cannot
// enter either (docs/adr/0027).
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'hallward-runs-'));
fs.chmodSync(work, 0o711);
// With HALLWARD_RUN_AS_FROM the run is started as the project's own user (docs/adr/0035), the
// way an always-on town starts every run; it goes only with a gatekeeper.
const runAs = process.env.HALLWARD_RUN_AS_FROM ? ['--run-as-from', process.env.HALLWARD_RUN_AS_FROM] : process.env.HALLWARD_RUN_AS ? ['--run-as', process.env.HALLWARD_RUN_AS, ...(process.env.HALLWARD_RUN_HOME ? ['--run-home', process.env.HALLWARD_RUN_HOME] : [])] : [];
// The key kept outside the run (docs/adr/0032): HALLWARD_GATE names the gatekeeper a run sends
// its requests to. A rehearsal of it (HALLWARD_EXPECT_GATE) uses a stand-in that goes looking
// for a way round the gatekeeper and for the key, and must find neither.
const gate = process.env.HALLWARD_GATE ? ['--gate', process.env.HALLWARD_GATE] : [];
const expectGate = process.env.HALLWARD_EXPECT_GATE === '1';
const FOLDER = folderFor('owner:first-real-run');
process.env.HALLWARD_DATA = path.join(home, 'data');
fs.cpSync(path.join(__dirname, '..', 'sample-town'), town, { recursive: true });
const payload = path.join(home, 'note.json');
fs.writeFileSync(payload, JSON.stringify({ note: NOTE, ask: ASK }));
const command = process.env.HALLWARD_CLAUDE || 'claude';

let surprises = 0;
async function type(expected, ...words) {
  console.log(`\n$ hallward ${words.join(' ').replace(home, '<throwaway>')}`);
  const code = await main(words);
  if (code !== expected) { surprises += 1; console.log(`  !! ended with ${code}, expected ${expected}`); }
}

(async () => {
  console.log(`The first real run. The command that plays the agent: ${command}`);
  await type(0, 'compile', town, '--out', out);
  console.log('\n---- A small budget for today: the guard starts nothing without one.');
  await type(0, 'budget', town, 'town', '1', '--out', out);
  await type(0, 'budget', town, 'district', 'planning', '1', '--out', out);
  await type(0, 'budget', town, 'agent', 'prudence', '1', '--out', out);
  console.log('\n---- A rule for this job, and the note arriving. The town stays frozen.');
  await type(0, 'trigger', town, 'add', 'summarise-note', '--on', 'owner/note', '--kind', 'research', '--agent', 'prudence', '--pass', 'note,ask', '--out', out);
  await type(0, 'event', town, 'owner', 'note', '--key', 'first-real-run', '--payload', payload);
  console.log('\n---- The owner starts the one job himself, with the real body.');
  await type(0, 'start', town, '1', '--body', 'claude', '--claude', command, '--work', work, ...runAs, ...gate);
  await type(0, 'jobs', town);
  await type(0, 'runs', town);

  const summary = path.join(work, FOLDER, 'summary.md');
  console.log('\n---- What the agent left in its folder.');
  if (fs.existsSync(summary)) {
    const text = fs.readFileSync(summary, 'utf8').trim();
    console.log(`summary.md, ${text.split('\n').length} line(s):\n${text}`);
  } else {
    console.log('There is no summary.md in the run\'s folder.');
  }
  if (expectGate) {
    const { gateHeld } = require('../test/reach');
    const reportFile = path.join(work, FOLDER, 'reach-report.txt');
    const report = fs.existsSync(reportFile) ? fs.readFileSync(reportFile, 'utf8').trim() : null;
    console.log('\n---- What the stand-in that went looking says.');
    console.log(report || 'It left no report.');
    if (gateHeld(report)) console.log('\nThe gate held: the run thought through the gatekeeper, reached nothing else, and did not find the key.');
    else { surprises += 1; console.log('\n!! the gate did not hold'); }
  }
  const left = fs.existsSync(path.join(work, FOLDER)) ? fs.readdirSync(path.join(work, FOLDER), { recursive: true }) : [];
  console.log(`Everything in the run's folder: ${left.map(String).sort().join(', ') || 'nothing'}`);
  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(work, { recursive: true, force: true });
  console.log(surprises === 0 ? '\nFirst real run: every command ended as expected.' : `\nFirst real run: ${surprises} command(s) did not end as expected.`);
  process.exitCode = surprises === 0 ? 0 : 1;
})();
