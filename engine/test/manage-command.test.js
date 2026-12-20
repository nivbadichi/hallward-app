'use strict';
// The commands that manage a town, as the owner types them: 0 when done, 1 when refused,
// 2 when misused, and each says in plain words what changed.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { USAGE } = require('../bin/hallward');
const { readChanges } = require('../src/operations');
const { loadTown, repeatedNames } = require('../src/town');
const { checkTown, RULES } = require('../src/checker');
const {
  NOW, townWithFiles, everything, run, readRecord, tempFolder, copyOfTown, rulesRefusing,
} = require('./helpers');

const NEWTON = ['--set', 'name=Newton', '--set', 'description=Sums. Give him anything that must add up.',
  '--set', 'role=Sums', '--set', 'goal=Every sum is right', '--set', 'district=learning',
  '--set', 'reports_to=douglas', '--set', 'tools=["read"]', '--set', 'job_kinds=["research"]'];

test('every managing command, typed once on one town: each ends with 0, says what changed, and writes one line', (t) => {
  const place = townWithFiles(t);
  const out = ['--out', place.out];
  const face = path.join(tempFolder(t), 'face.md');
  fs.writeFileSync(face, 'Dry, exact, fond of a tidy column.\n');

  const typed = [
    [['pause', place.dir, 'ambrose', ...out], 'Ambrose is paused (reason: owner)'],
    [['resume', place.dir, 'ambrose', ...out], 'Ambrose is active again'],
    [['add', place.dir, 'newton', ...NEWTON, '--persona', face, ...out], 'Newton is added as a draft'],
    [['activate', place.dir, 'newton', ...out], 'Newton is active'],
    [['edit', place.dir, 'newton', '--set', 'goal=Sums that are right', ...out], 'Newton is edited'],
    [['rollback', place.dir, 'newton', '--to', '2', ...out], 'back to how it was at version 2'],
    [['move', place.dir, 'newton', '--host', 'owner_pc', ...out], 'moves from the machine server to owner_pc'],
    [['move', place.dir, 'newton', '--district', 'planning', ...out], 'moves from learning to planning'],
    [['clone', place.dir, 'nigel', 'nigel-two', '--name', 'Nigel the second', ...out], 'Nigel the second is added as a draft'],
    [['budget', place.dir, 'town', '10', ...out], 'The town has a daily budget of 10'],
    [['budget', place.dir, 'district', 'planning', '4', ...out], 'The district planning has a daily budget of 4'],
    [['budget', place.dir, 'agent', 'newton', '2.5', ...out], 'Newton has a daily budget of 2.5'],
    [['budget', place.dir, 'agent', 'newton', 'none', ...out], 'Newton has no daily budget'],
    [['road', place.dir, 'open', 'people', 'risk', ...out], 'The road from people to risk is open'],
    [['road', place.dir, 'close', 'people', 'risk', ...out], 'The road from people to risk is closed'],
    [['open', place.dir, ...out], 'The town is open'],
    [['freeze', place.dir, ...out], 'The town is frozen'],
    [['retire', place.dir, 'newton', ...out], 'Newton is retired'],
    [['bring-back', place.dir, 'newton', ...out], 'Newton is back, as a draft'],
  ];
  typed.forEach(([words, says], n) => {
    const { code, out: printed, err } = run(words);
    assert.equal(code, 0, `${words[0]}: ${printed} ${err}`);
    assert.ok(printed.includes(says), `${words[0]} should say "${says}": ${printed}`);
    assert.ok(printed.includes(`change log line ${n + 1}: #${n + 1}  ${NOW}  the owner  `), printed);
    assert.equal(readChanges(place.dir).length, n + 1);
  });

  // The persona text given on the command line is the face on disk, and in the kept version.
  assert.equal(fs.readFileSync(path.join(place.dir, 'personas', 'newton.md'), 'utf8'), 'Dry, exact, fond of a tidy column.\n');
  assert.equal(readRecord(place.dir, 'newton').status, 'draft');

  const log = run(['changes', place.dir]);
  assert.equal(log.code, 0);
  assert.equal(log.out.split('\n').length, typed.length);
  assert.ok(log.out.includes('#1  2026-11-26T12:00:00.000Z  the owner  pause  agent:ambrose  version: 1 -> 2; status: active -> paused; pause_reason: null -> owner.'));
  assert.ok(log.out.includes('add  agent:newton  new.'));

  const versions = run(['versions', place.dir, 'newton']);
  assert.ok(versions.out.startsWith('Kept versions of newton: 1, 2, 3'));
  assert.equal(run(['check', place.dir]).code, 0);
});

test('a refused command ends with 1, says nothing was changed and why, and changes nothing', (t) => {
  const place = townWithFiles(t);
  const out = ['--out', place.out];
  const before = everything(place);
  const refused = [
    [['retire', place.dir, 'ambrose', ...out], 'work-stays-covered'],
    [['edit', place.dir, 'douglas', '--set', 'tools=["read","run_commands"]', ...out], 'lead-has-no-acting-tools'],
    [['edit', place.dir, 'pippa', '--set', 'status=retired', ...out], 'set-by-the-engine'],
    [['activate', place.dir, 'pippa', ...out], 'wrong-status'],
    [['pause', place.dir, 'nobody', ...out], 'no-such-agent'],
    [['rollback', place.dir, 'pippa', '--to', '4', ...out], 'no-such-version'],
    [['freeze', place.dir, ...out], 'nothing-to-change'],
    [['road', place.dir, 'close', 'learning', 'planning', ...out], 'hand-overs-have-roads'],
    [['budget', place.dir, 'agent', 'pippa', '5', ...out], 'budgets-add-up'],
    [['pause', place.dir, 'pippa', '--out', path.join(place.dir, 'files')], 'output-folder'],
  ];
  for (const [words, rule] of refused) {
    const { code, out: printed } = run(words);
    assert.equal(code, 1, `${words.join(' ')}: ${printed}`);
    assert.ok(printed.startsWith('Refused. Nothing was changed.'), printed);
    assert.ok(printed.includes(rule), `${words[0]} names ${rule}: ${printed}`);
  }
  assert.deepEqual(everything(place), before);
  assert.equal(run(['changes', place.dir]).out, 'The change log is empty.');
  assert.ok(run(['versions', place.dir, 'pippa']).out.includes('No versions'));
});

test('a misused command ends with 2, shows how the commands are written, and changes nothing', (t) => {
  const place = townWithFiles(t);
  const out = ['--out', place.out];
  const before = everything(place);
  const misused = [
    ['pause', place.dir, 'ambrose'], // no --out
    ['pause', place.dir, ...out], // no agent
    ['pause', place.dir, 'ambrose', 'pippa', ...out],
    ['pause', place.dir, 'ambrose', '--reason', 'budget', ...out], // only the engine gives another reason
    ['pause', place.dir, 'ambrose', '--out'],
    ['pause', place.dir, 'ambrose', ...out, ...out],
    ['pause', path.join(place.dir, 'nowhere'), 'ambrose', ...out],
    ['demolish', place.dir, ...out],
    ['move', place.dir, 'pippa', ...out],
    ['move', place.dir, 'pippa', '--district', 'risk', '--host', 'cloud', ...out],
    ['rollback', place.dir, 'pippa', ...out],
    ['rollback', place.dir, 'pippa', '--to', 'first', ...out],
    ['rollback', place.dir, 'pippa', '--to', '0', ...out],
    ['budget', place.dir, 'town', 'lots', ...out],
    ['budget', place.dir, 'town', ...out],
    ['budget', place.dir, 'agent', 'pippa', ...out],
    ['budget', place.dir, 'street', 'pippa', '3', ...out],
    ['road', place.dir, 'widen', 'people', 'risk', ...out],
    ['road', place.dir, 'open', 'people', ...out],
    ['edit', place.dir, 'pippa', '--set', 'goal', ...out],
    ['edit', place.dir, 'pippa', '--from', 'fields.json', ...out], // --from is for add
    ['add', place.dir, 'newton', '--from', path.join(place.dir, 'no-such-file.json'), ...out],
    ['add', place.dir, 'newton', '--persona', path.join(place.dir, 'no-such-face.md'), ...out],
    ['freeze', place.dir, 'now', ...out],
    ['open', place.dir, '--name', 'x', ...out],
    ['changes', place.dir, 'extra'],
    ['changes', place.dir, ...out],
    ['versions', place.dir],
    ['recover', place.dir, 'now'],
    ['recover'],
  ];
  for (const words of misused) {
    const { code, err } = run(words);
    assert.equal(code, 2, words.join(' '));
    assert.ok(err.endsWith(USAGE), words.join(' '));
  }
  assert.deepEqual(everything(place), before);
});

test('add --from takes the fields from a file, and --set on top of it wins', (t) => {
  const place = townWithFiles(t);
  const file = path.join(tempFolder(t), 'newton.json');
  fs.writeFileSync(file, JSON.stringify({
    name: 'Newton', description: 'Sums.', role: 'Sums', goal: 'From the file', district: 'learning',
    reports_to: 'douglas', tools: ['read'], job_kinds: ['research'],
  }));
  const { code, out } = run(['add', place.dir, 'newton', '--from', file, '--set', 'goal=From the command', '--out', place.out]);
  assert.equal(code, 0, out);
  const record = readRecord(place.dir, 'newton');
  assert.equal(record.goal, 'From the command');
  assert.equal(record.name, 'Newton');
  assert.deepEqual(record.tools, ['read']);
});

test('a warning is printed by the command and by the check, and the town is still accepted', (t) => {
  const place = townWithFiles(t);
  const paused = run(['pause', place.dir, 'nigel', '--out', place.out]);
  assert.equal(paused.code, 0);
  assert.ok(paused.out.includes('warning    nigel: these kinds of job wait while this agent is paused'));
  const checked = run(['check', place.dir]);
  assert.equal(checked.code, 0);
  assert.ok(checked.out.includes('warning   nigel'));
  assert.ok(checked.out.includes('7 accepted, 0 refused'));
});

// ---- The two open points of slice 1a that live in reading a town.

test('a record file that names one field twice is refused, and says which field', (t) => {
  const dir = copyOfTown(t);
  const file = path.join(dir, 'agents', 'sterling.json');
  const text = fs.readFileSync(file, 'utf8');
  // The first value reads as harmless; the second, further down, is the one JSON would keep.
  fs.writeFileSync(file, text.replace(/\}\s*$/, ',\n  "max_level": "ask"\n}'));
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).max_level, 'ask', 'read plainly, the last one wins without a word');
  const report = checkTown(loadTown(dir));
  assert.deepEqual(rulesRefusing(report, 'sterling'), [RULES.readable]);
  assert.ok(report.records.find((r) => r.id === 'sterling').refusals[0].message.includes('"max_level" twice'));
  assert.equal(report.accepted, 6, 'the others are still judged');
});

test('a town file that names one thing twice is refused for the town itself', (t) => {
  const dir = copyOfTown(t);
  const file = path.join(dir, 'town.json');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\}\s*$/, ',\n  "switch": "open"\n}'));
  const town = loadTown(dir);
  assert.equal(town.settings.switch, 'frozen', 'a town file that cannot be trusted counts as frozen');
  assert.ok(town.problems.some((p) => p.message.includes('"switch" twice')));
});

test('repeated names are found only where they really repeat', () => {
  assert.deepEqual(repeatedNames('{"a":1,"b":{"a":2},"c":[{"a":3},{"a":4}]}'), []);
  assert.deepEqual(repeatedNames('{"a":1,"a":2}'), ['a']);
  assert.deepEqual(repeatedNames('{"x":{"k":1,"k":2,"k":3},"y":["k","k"]}'), ['k']);
  assert.deepEqual(repeatedNames('{"a":"a","b":"\\"a\\":1,\\"a\\":2","c":"{"}'), [], 'text that only looks like names');
  assert.deepEqual(repeatedNames('{"\\u0061":1,"a":2}'), ['a'], 'the same name written two ways');
  assert.deepEqual(repeatedNames('[1,2,{"z":[],"z":{}}]'), ['z']);
  assert.deepEqual(repeatedNames('"just text"'), []);
});

test('a face file that is a link out of the town is refused by the files rule, not measured', (t) => {
  const dir = copyOfTown(t);
  const outside = path.join(tempFolder(t), 'secret.md');
  fs.writeFileSync(outside, 'not the town\'s to read\n');
  const face = path.join(dir, 'personas', 'pippa.md');
  fs.rmSync(face);
  try {
    fs.symlinkSync(outside, face);
  } catch (error) {
    t.skip(`this machine does not allow links (${error.code})`);
    return;
  }
  const town = loadTown(dir);
  assert.equal(town.fileSize('personas/pippa.md'), null);
  assert.deepEqual(rulesRefusing(checkTown(town), 'pippa'), [RULES.files]);
});
