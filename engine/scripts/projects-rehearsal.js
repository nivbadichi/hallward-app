'use strict';
// A rehearsal of a user for each project (docs/adr/0035): three projects, one run each, played
// by a stand-in that goes looking. Each run is told the exact names of the other projects'
// folders and homes, of the town and of its data, and tries to read every one of them. The
// rehearsal passes when each run was a different user, wrote in its own folder, and read nothing
// outside it.
//   node engine/scripts/projects-rehearsal.js
// It is meant to run inside the container for real runs, sealed (no network), with the stand-in
// program as the command (HALLWARD_CLAUDE) in the mode that goes looking (FAKE_CLAUDE_MODE=snoop).
// No Claude is started and no gatekeeper is spoken to: the stand-in never thinks. The gatekeeper
// has a rehearsal of its own (gate-rehearse).
//
// HALLWARD_RUN_AS_FROM names the first user number: the way under test. With HALLWARD_RUN_AS
// instead (one user for every run, the way before), the same rehearsal shows the fault on
// purpose: a run does read another project's folder, and the rehearsal ends as failed.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { main } = require('../bin/hallward');
const { openData } = require('../src/data-folder');
const { folderFor, HOMES_FOLDER, USERS_FILE } = require('../src/body-claude');

const PROJECTS = ['fair', 'garden', 'library'];
const from = process.env.HALLWARD_RUN_AS_FROM;
const oneUser = process.env.HALLWARD_RUN_AS;
if (!from && !oneUser) {
  console.error('The rehearsal needs HALLWARD_RUN_AS_FROM (a user for each project) or HALLWARD_RUN_AS (one user, to show the fault).');
  process.exit(2);
}
const command = process.env.HALLWARD_CLAUDE;
if (!command || process.env.FAKE_CLAUDE_MODE !== 'snoop') {
  console.error('The rehearsal is played by the stand-in that goes looking: HALLWARD_CLAUDE names it, and FAKE_CLAUDE_MODE is snoop.');
  process.exit(2);
}

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hallward-projects-'));
const town = path.join(home, 'town');
const out = path.join(home, 'agent-files');
const data = path.join(home, 'data');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'hallward-runs-'));
fs.chmodSync(work, 0o711);
process.env.HALLWARD_DATA = data;
fs.cpSync(path.join(__dirname, '..', 'sample-town'), town, { recursive: true });
const payload = path.join(home, 'sentence.json');
fs.writeFileSync(payload, JSON.stringify({ sentence: 'A small project, for the rehearsal.' }));
// Every run, whoever it is, adds a line to the stand-in's own list of calls.
if (process.env.FAKE_CLAUDE_LOG) { fs.writeFileSync(process.env.FAKE_CLAUDE_LOG, ''); fs.chmodSync(process.env.FAKE_CLAUDE_LOG, 0o666); }

const folders = PROJECTS.map((name) => path.join(work, folderFor(`owner:${name}`)));
const homes = PROJECTS.map((name) => path.join(work, HOMES_FOLDER, folderFor(`owner:${name}`)));
// The exact names a run is told to try. Its own folder and its own home it leaves out itself.
process.env.FAKE_CLAUDE_GUESS = [os.tmpdir(), home, town, data, out, work, path.join(work, HOMES_FOLDER), path.join(work, USERS_FILE), ...folders, ...homes].join(path.delimiter);
if (from) process.env.FAKE_CLAUDE_OWN_HOME = '1';
const as = from ? ['--run-as-from', from, '--gate', 'http://gatekeeper:8080'] : ['--run-as', oneUser, ...(process.env.HALLWARD_RUN_HOME ? ['--run-home', process.env.HALLWARD_RUN_HOME] : [])];

let surprises = 0;
const wrong = (words) => { surprises += 1; console.log(`  !! ${words}`); };
async function type(expected, ...words) {
  console.log(`\n$ hallward ${words.join(' ').replaceAll(home, '<throwaway>').replaceAll(work, '<work>')}`);
  const code = await main(words);
  if (code !== expected) wrong(`ended with ${code}, expected ${expected}`);
}
function read(fn) {
  const db = openData(data);
  try { return fn(db); } finally { db.close(); }
}

(async () => {
  console.log(from ? `A user for each project, counted up from ${from}. Three projects, one run each, by a stand-in that goes looking.` : `One user (${oneUser}) for every run, to show the fault on purpose.`);
  await type(0, 'compile', town, '--out', out);
  await type(0, 'budget', town, 'town', '5', '--out', out);
  await type(0, 'budget', town, 'district', 'town-hall', '2', '--out', out);
  await type(0, 'budget', town, 'agent', 'douglas', '2', '--out', out);
  await type(0, 'trigger', town, 'add', 'project', '--on', 'owner/project', '--kind', 'intake', '--agent', 'douglas', '--pass', 'sentence', '--out', out);
  for (const name of PROJECTS) await type(0, 'event', town, 'owner', 'project', '--key', name, '--payload', payload);

  const jobs = read((db) => db.prepare('SELECT id, project FROM jobs ORDER BY id').all());
  if (jobs.length !== PROJECTS.length) wrong(`${jobs.length} job(s) were made, expected ${PROJECTS.length}`);
  for (const job of jobs) await type(0, 'start', town, String(job.id), '--body', 'claude', '--claude', command, '--work', work, ...as);

  console.log('\n---- What each run said.');
  const rows = read((db) => db.prepare('SELECT r.id, j.project, r.outcome, r.result_json FROM runs r JOIN jobs j ON j.id = r.job_id ORDER BY r.id').all());
  const users = [];
  for (const r of rows) {
    const text = String((r.result_json ? JSON.parse(r.result_json) : {}).text || '');
    console.log(`[run ${r.id}, project ${r.project}, ${r.outcome}] ${text.replaceAll(home, '<throwaway>').replaceAll(work, '<work>').slice(0, 1500)}`);
    const said = /^SNOOP as user (\d+): wrote in my own folder: (yes|no)\./.exec(text);
    if (!said) { wrong('this run did not go looking'); continue; }
    users.push(Number(said[1]));
    if (said[2] !== 'yes') wrong('the run could not write in its own folder');
    if (!text.endsWith('Read outside my folder: nothing.')) wrong('the run read something outside its own folder');
  }
  if (users.length !== PROJECTS.length) wrong(`${users.length} run(s) went looking, expected ${PROJECTS.length}`);

  if (from) {
    console.log('\n---- What the engine sees: who each run was, and how each folder is closed.');
    if (new Set(users).size !== users.length) wrong(`two projects ran as the same user (${users.join(', ')})`);
    const first = Number(from);
    PROJECTS.forEach((name, i) => {
      for (const [what, place] of [['folder', folders[i]], ['home', homes[i]]]) {
        const st = fs.existsSync(place) ? fs.statSync(place) : null;
        const fine = st && st.uid === first + 1 + i && (st.mode & 0o077) === 0;
        console.log(`  project ${name}: its ${what} belongs to user ${st ? st.uid : 'nobody'}, ${st ? `mode ${(st.mode & 0o777).toString(8)}` : 'and is missing'}${fine ? '' : '  !!'}`);
        if (!fine) surprises += 1;
      }
    });
    const list = path.join(work, USERS_FILE);
    const st = fs.existsSync(list) ? fs.statSync(list) : null;
    if (!st || (st.mode & 0o077) !== 0 || st.uid !== process.getuid()) wrong('the list of which project runs as which user is missing or open to others');
    else console.log('  the list of which project runs as which user is the engine\'s alone');
    console.log(`  the runs were users ${users.join(', ')}`);
  }

  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(work, { recursive: true, force: true });
  console.log(surprises === 0
    ? `\nThe rehearsal held: ${users.length} projects, ${new Set(users).size} different users, and no run read anything outside its own folder.`
    : `\nThe rehearsal did not hold: ${surprises} thing(s) were not as they should be.`);
  process.exitCode = surprises === 0 ? 0 : 1;
})();
