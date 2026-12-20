'use strict';
// A tour of managing a town: every managing command typed once, on a throwaway copy of the
// sample town, with what each one printed. Then one refused command, and the change log.
//   node engine/scripts/tour.js
// It changes nothing outside a new folder in the machine's temporary files, which it removes at
// the end. It starts no other program: the commands run inside this one.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { main } = require('../bin/hallward');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hallward-tour-'));
const town = path.join(home, 'town');
const out = path.join(home, 'agent-files');
const data = path.join(home, 'data');
fs.cpSync(path.join(__dirname, '..', 'sample-town'), town, { recursive: true });
// The town's data folder, named once through the setting, as an owner would in his own shell.
process.env.HALLWARD_DATA = data;
console.log(`(the setting HALLWARD_DATA names the town's data folder for every command below)`);

let surprises = 0;
async function type(expected, ...words) {
  console.log(`\n$ hallward ${words.join(' ')}`);
  const code = await main(words.map((word) => (word === 'TOWN' ? town : word === 'OUT' ? out : word)));
  if (code !== expected) {
    surprises += 1;
    console.log(`  !! ended with ${code}, expected ${expected}`);
  }
}

(async () => {
try {
  await type(0, 'compile', 'TOWN', '--out', 'OUT');
  await type(0, 'add', 'TOWN', 'newton', '--set', 'name=Newton', '--set', 'description=Sums. Give him anything that must add up.',
    '--set', 'role=Sums', '--set', 'goal=Every sum is right', '--set', 'district=learning',
    '--set', 'reports_to=douglas', '--set', 'tools=["read"]', '--set', 'job_kinds=["research"]', '--out', 'OUT');
  await type(0, 'activate', 'TOWN', 'newton', '--out', 'OUT');
  await type(0, 'edit', 'TOWN', 'newton', '--set', 'goal=Sums that are right', '--out', 'OUT');
  await type(0, 'rollback', 'TOWN', 'newton', '--to', '2', '--out', 'OUT');
  await type(0, 'pause', 'TOWN', 'nigel', '--out', 'OUT');
  await type(0, 'resume', 'TOWN', 'nigel', '--out', 'OUT');
  await type(0, 'move', 'TOWN', 'newton', '--district', 'planning', '--out', 'OUT');
  await type(0, 'move', 'TOWN', 'newton', '--host', 'owner_pc', '--out', 'OUT');
  await type(0, 'clone', 'TOWN', 'nigel', 'nigel-two', '--out', 'OUT');
  await type(0, 'budget', 'TOWN', 'town', '10', '--out', 'OUT');
  await type(0, 'budget', 'TOWN', 'district', 'planning', '4', '--out', 'OUT');
  await type(0, 'budget', 'TOWN', 'agent', 'newton', '2', '--out', 'OUT');
  await type(0, 'road', 'TOWN', 'open', 'people', 'risk', '--out', 'OUT');
  await type(0, 'road', 'TOWN', 'close', 'people', 'risk', '--out', 'OUT');
  await type(0, 'open', 'TOWN', '--out', 'OUT');
  await type(0, 'freeze', 'TOWN', '--out', 'OUT');
  await type(0, 'retire', 'TOWN', 'newton', '--out', 'OUT');
  await type(0, 'bring-back', 'TOWN', 'newton', '--out', 'OUT');
  console.log('\n---- Triggers: which kind of event makes which kind of job for whom.');
  await type(0, 'triggers', 'TOWN');
  await type(0, 'trigger', 'TOWN', 'add', 'sums', '--on', 'owner/sum', '--kind', 'research', '--agent', 'rupert', '--pass', 'text', '--out', 'OUT');
  await type(0, 'trigger', 'TOWN', 'pause', 'sums', '--out', 'OUT');
  await type(0, 'event', 'TOWN', 'owner', 'sum', '--key', 'sum-1');
  await type(0, 'trigger', 'TOWN', 'resume', 'sums', '--out', 'OUT');
  console.log('\n---- The same event typed twice makes one job. Nothing is started: jobs wait.');
  await type(0, 'event', 'TOWN', 'owner', 'sum', '--key', 'sum-2');
  await type(0, 'event', 'TOWN', 'owner', 'sum', '--key', 'sum-2');
  await type(0, 'event', 'TOWN', 'mail', 'new', '--key', 'message-1');
  await type(0, 'trigger', 'TOWN', 'close', 'sums', '--out', 'OUT');
  await type(0, 'events', 'TOWN');
  await type(0, 'jobs', 'TOWN');
  console.log('\n---- The guard. The town is frozen, so nothing starts by itself.');
  await type(0, 'work', 'TOWN');
  console.log('\n---- The owner starts a job himself. The freeze does not stop him; an empty purse does.');
  await type(0, 'start', 'TOWN', '2');
  await type(0, 'budget', 'TOWN', 'agent', 'prudence', '1', '--out', 'OUT');
  console.log('\n---- With money set, a stand-in plays the agent and the job runs from start to finish.');
  await type(0, 'start', 'TOWN', '2');
  await type(0, 'quiet', 'TOWN', '22:00', '07:00', '--zone', 'Europe/Athens', '--out', 'OUT');
  await type(0, 'watch', 'TOWN');
  console.log('\n---- One look for stuck work. It notices and reports; it starts nothing.');
  await type(0, 'supervise', 'TOWN');
  await type(0, 'questions', 'TOWN');
  console.log('\n---- What the town remembers: a note, a standing note, a look through them, a tidy.');
  await type(0, 'note', 'TOWN', 'town', '--text', 'The spring fair is in the old station hall this year.');
  await type(0, 'standing', 'TOWN', 'town', '--text', 'This town works for one owner. Douglas is the lead.');
  await type(0, 'notes', 'TOWN', '--search', 'fair');
  await type(0, 'tidy', 'TOWN', '--keep', '0');
  await type(0, 'notes', 'TOWN');
  await type(1, 'note', 'TOWN', 'somewhere', '--text', 'This place does not exist.');
  await type(0, 'jobs', 'TOWN');
  await type(0, 'runs', 'TOWN');
  console.log('\n---- A trigger for a kind of job that is never done is refused.');
  await type(1, 'trigger', 'TOWN', 'add', 'wipe', '--on', 'owner/wipe', '--kind', 'delete', '--agent', 'nigel', '--out', 'OUT');
  console.log('\n---- One the check refuses: the lead may not hold a tool that runs commands.');
  await type(1, 'edit', 'TOWN', 'douglas', '--set', 'tools=["read","search","run_commands"]', '--out', 'OUT');
  console.log('\n---- The change log, and the town as it now stands.');
  await type(0, 'changes', 'TOWN');
  await type(0, 'versions', 'TOWN', 'newton');
  await type(0, 'check', 'TOWN');
} finally {
  fs.rmSync(home, { recursive: true, force: true });
}

console.log(surprises === 0 ? '\nTour done: every command ended as expected.' : `\nTour failed: ${surprises} command(s) did not end as expected.`);
process.exitCode = surprises === 0 ? 0 : 1;
})();
