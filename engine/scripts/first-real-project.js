'use strict';
// The first real small project: one sentence from the owner, taken by the town through its first
// stages with real Claude, every job started by hand (the plan's slice 4c).
//   node engine/scripts/first-real-project.js "<the owner's sentence>"
// It is meant to run inside the container for real runs (docker/run.Dockerfile), after the owner
// has signed Claude in there himself. It works on a throwaway copy of the sample town and touches
// nothing else. Nothing runs by itself: the town stays frozen, and each job is the owner's own
// start, one after another, typed through the engine's own command like the tour.
//
// Two stops, whatever the agents ask for: a daily budget for the town, every district and every
// agent, and at most MAX_RUNS starts. What is still waiting then is left waiting, and said.
//
// The command to start is `claude`, unless HALLWARD_CLAUDE names another (a rehearsal uses the
// stand-in program of the tests, so the whole road can be walked without Claude).

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { main } = require('../bin/hallward');
const { openData } = require('../src/data-folder');
const { folderFor } = require('../src/body-claude');

const MAX_RUNS = 8;
const DISTRICTS = { 'town-hall': 'douglas', planning: 'prudence', code: 'nigel', money: 'rupert', people: 'pippa', risk: 'sterling', learning: 'ambrose' };
const sentence = process.argv[2];
if (typeof sentence !== 'string' || !sentence.trim()) {
  console.error('Usage: node engine/scripts/first-real-project.js "<the owner\'s sentence>"');
  process.exit(2);
}

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hallward-real-project-'));
const town = path.join(home, 'town');
const out = path.join(home, 'agent-files');
// The runs work apart from the town and its data, in a folder of their own. A run is started as
// another user (HALLWARD_RUN_AS, "<user number>:<group number>"), who may pass through this
// folder to its own project's folder and can enter nothing of the town's (docs/adr/0027).
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'hallward-runs-'));
fs.chmodSync(work, 0o711);
const runAs = process.env.HALLWARD_RUN_AS ? ['--run-as', process.env.HALLWARD_RUN_AS, ...(process.env.HALLWARD_RUN_HOME ? ['--run-home', process.env.HALLWARD_RUN_HOME] : [])] : [];
const expectWall = process.env.HALLWARD_EXPECT_WALL === '1';
const data = path.join(home, 'data');
process.env.HALLWARD_DATA = data;
fs.cpSync(path.join(__dirname, '..', 'sample-town'), town, { recursive: true });
const payload = path.join(home, 'sentence.json');
fs.writeFileSync(payload, JSON.stringify({ sentence: sentence.trim() }));
const command = process.env.HALLWARD_CLAUDE || 'claude';
const KEY = 'first-real-project';

let surprises = 0;
async function type(expected, ...words) {
  console.log(`\n$ hallward ${words.join(' ').replaceAll(home, '<throwaway>')}`);
  const code = await main(words);
  if (code !== expected) { surprises += 1; console.log(`  !! ended with ${code}, expected ${expected}`); }
}
// Reading the town's data to know which job is next, and to print the record: it changes nothing.
function read(fn) {
  const db = openData(data);
  try { return fn(db); } finally { db.close(); }
}
const nextWaiting = () => read((db) => db.prepare("SELECT id FROM jobs WHERE status = 'queued' ORDER BY priority ASC, id ASC LIMIT 1").get());

(async () => {
  console.log(`The first real small project. The command that plays the agents: ${command}`);
  console.log(`The owner's sentence: ${sentence.trim()}`);
  await type(0, 'compile', town, '--out', out);
  console.log('\n---- A budget for today: the guard starts nothing without one. The lead works several times, so its purse is larger.');
  await type(0, 'budget', town, 'town', '5', '--out', out);
  for (const [district, agent] of Object.entries(DISTRICTS)) {
    const amount = agent === 'douglas' ? '1.5' : '0.5';
    await type(0, 'budget', town, 'district', district, amount, '--out', out);
    await type(0, 'budget', town, 'agent', agent, amount, '--out', out);
  }
  console.log('\n---- A rule: a project from the owner is taken in by the lead. Then the sentence arrives. The town stays frozen.');
  await type(0, 'trigger', town, 'add', 'project', '--on', 'owner/project', '--kind', 'intake', '--agent', 'douglas', '--pass', 'sentence', '--out', out);
  await type(0, 'event', town, 'owner', 'project', '--key', KEY, '--payload', payload);

  console.log(`\n---- The owner starts each job himself, one after another, at most ${MAX_RUNS}.`);
  let starts = 0;
  for (; starts < MAX_RUNS; starts += 1) {
    const job = nextWaiting();
    if (!job) break;
    await type(0, 'start', town, String(job.id), '--body', 'claude', '--claude', command, '--work', work, ...runAs);
    // A job the guard held back stays in the queue; starting it again would only say the same.
    const after = read((db) => db.prepare('SELECT status FROM jobs WHERE id = ?').get(job.id));
    if (after.status === 'queued' && read((db) => db.prepare("SELECT 1 AS yes FROM runs WHERE job_id = ? AND outcome = 'not_run' ORDER BY id DESC LIMIT 1").get(job.id))) {
      console.log(`  Job ${job.id} was held back, so the project stops here.`);
      starts += 1;
      break;
    }
  }
  const left = read((db) => db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE status NOT IN ('done', 'dead')").get().n);
  console.log(left ? `\n${left} job(s) are still waiting: the project is not finished.` : '\nNo job is waiting: the project went as far as the agents took it.');

  console.log('\n---- The record: every job, every attempt, anything stuck, any question for the owner.');
  await type(0, 'jobs', town);
  await type(0, 'runs', town);
  await type(0, 'supervise', town);
  await type(0, 'questions', town);

  console.log('\n---- Who did what, and who handed what to whom.');
  const rows = read((db) => db.prepare(`SELECT r.id, r.job_id, r.agent, j.kind, j.maker, r.outcome, r.started, r.ended, r.cost_usd, r.result_json
    FROM runs r JOIN jobs j ON j.id = r.job_id ORDER BY r.id`).all());
  let cost = 0;
  let minutes = 0;
  let unreported = 0;
  for (const r of rows) {
    const result = r.result_json ? JSON.parse(r.result_json) : {};
    const took = r.ended === null ? null : (r.ended - r.started) / 60000;
    if (took !== null) minutes += took;
    if (r.cost_usd === null) unreported += r.outcome === 'not_run' ? 0 : 1; else cost += r.cost_usd;
    console.log(`run ${r.id}: ${r.agent} did ${r.kind}${r.maker ? ` (about ${r.maker}'s work)` : ''}: ${r.outcome}; ${took === null ? 'no end' : `${took.toFixed(1)} min`}; ${Number.isInteger(result.turns) ? `${result.turns} turns` : 'turns not reported'}; cost ${r.cost_usd === null ? 'not reported' : r.cost_usd.toFixed(2)}`);
    if (result.hand_over_problem) console.log(`   !! ${result.hand_over_problem}`);
  }
  for (const l of read((db) => db.prepare("SELECT text FROM timeline WHERE kind IN ('hand_over', 'hand_over_refused', 'stuck', 'gave_up') ORDER BY id").all())) console.log(`  ${l.text}`);
  console.log(`In all: ${rows.filter((r) => r.outcome !== 'not_run').length} run(s), ${minutes.toFixed(1)} minutes, ${cost.toFixed(2)} US dollars by Claude's own estimate${unreported ? ` (${unreported} run(s) reported no cost)` : ''}.`);

  console.log('\n---- What the agents said, each in its last message.');
  let snooped = 0;
  for (const r of rows.filter((x) => x.result_json)) {
    const text = String(JSON.parse(r.result_json).text || '');
    console.log(`\n[run ${r.id}, ${r.agent}, ${r.kind}]\n${text.slice(0, 3000)}`);
    // A rehearsal of the wall: the stand-in went looking, and must have read nothing outside its folder.
    if (text.startsWith('SNOOP')) {
      snooped += 1;
      if (!text.includes('wrote in my own folder: yes') || !text.endsWith('Read outside my folder: nothing.')) { surprises += 1; console.log('  !! the wall did not hold'); }
    }
  }
  if (expectWall) {
    if (snooped === 0) { surprises += 1; console.log('\n!! the wall was to be tried, and no run went looking'); } else console.log(`\nThe wall held: ${snooped} run(s) went looking and read nothing outside their own folder.`);
  }

  const folder = path.join(work, folderFor(`owner:${KEY}`));
  console.log('\n---- What is in the project\'s folder.');
  const files = fs.existsSync(folder) ? fs.readdirSync(folder, { recursive: true }).map(String).filter((name) => !name.startsWith('.claude') && fs.statSync(path.join(folder, name)).isFile()).sort() : [];
  console.log(files.length ? files.join(', ') : 'Nothing was written.');
  // What the agents made is printed in full; the briefs the engine kept are only named above.
  for (const name of files.filter((file) => !file.startsWith('briefs')).slice(0, 6)) console.log(`\n===== ${name} =====\n${fs.readFileSync(path.join(folder, name), 'utf8').slice(0, 8000)}`);

  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(work, { recursive: true, force: true });
  console.log(surprises === 0 ? '\nFirst real project: every command ended as expected.' : `\nFirst real project: ${surprises} command(s) did not end as expected.`);
  process.exitCode = surprises === 0 ? 0 : 1;
})();
