'use strict';
// All or nothing. The program is "stopped" before every single step of an operation, one step
// at a time, and each time the town must come back either fully as it was or fully changed.
// Nothing is really killed: a test passes `interrupt`, which throws Killed at the chosen step,
// and the engine then tidies nothing, exactly as a killed program would not.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { commit, recover, isInterrupted, Killed, JOURNAL } = require('../src/transaction');
const { readChanges } = require('../src/operations');
const {
  townWithFiles, operateOn, everything, run, tempFolder, snapshot, readRecord,
} = require('./helpers');

// Stops the work before step number `n` (from 0). Remembers the names of the steps it saw.
function stopAt(n, seen = []) {
  return (step) => {
    if (seen.length === n) throw new Killed(step);
    seen.push(step);
  };
}

const NEWTON = {
  name: 'Newton', description: 'Sums.', role: 'Sums', goal: 'Every sum is right',
  district: 'learning', reports_to: 'douglas', tools: ['read'], job_kinds: ['research'],
};

// Operations that between them touch every kind of file an operation can touch: a record, a face,
// kept versions, a new agent's files, another agent's record, the town file, the roads, an agent
// file written, an agent file removed, and the change log both new and already there.
const CUTS = [
  { name: 'pause', change: { id: 'ambrose' } },
  { name: 'edit', change: { id: 'pippa', fields: { goal: 'Another goal' }, persona: 'Another face.\n' } },
  { name: 'add', change: { id: 'newton', fields: NEWTON, instructions: 'Check every sum twice.\n' } },
  {
    name: 'retire',
    before: (place) => {
      const prudence = readRecord(place.dir, 'prudence');
      operateOn(place, 'edit', {
        id: 'prudence',
        fields: {
          checks_for: [...prudence.checks_for, 'facts'],
          job_kinds: [...prudence.job_kinds, 'explain', 'quiz', 'study_plan', 'map_course', 'check_facts'],
        },
      });
    },
    change: { id: 'ambrose' },
  },
  {
    name: 'rollback',
    before: (place) => operateOn(place, 'edit', { id: 'pippa', fields: { goal: 'Another goal' }, persona: 'Another face.\n' }),
    change: { id: 'pippa', to: 1 },
  },
  { name: 'road', change: { from: 'people', to: 'risk', open: true } },
  { name: 'open', change: {} },
];

for (const cut of CUTS) {
  test(`${cut.name}: stopped before each of its steps in turn, the town is always fully before or fully after`, (t) => {
    // What "fully after" looks like, from one run that is not stopped.
    const whole = townWithFiles(t);
    if (cut.before) cut.before(whole);
    const steps = [];
    assert.equal(operateOn(whole, cut.name, cut.change, { interrupt: (step) => { steps.push(step); } }).ok, true);
    const after = everything(whole);
    assert.ok(steps.length >= 5, `the operation has several steps: ${steps.length}`);

    for (let n = 0; n < steps.length; n += 1) {
      const place = townWithFiles(t);
      if (cut.before) cut.before(place);
      const before = everything(place);
      const linesBefore = readChanges(place.dir).length;

      assert.throws(() => operateOn(place, cut.name, cut.change, { interrupt: stopAt(n) }), (error) => error.killed === true, steps[n]);

      // Whatever is on disk now, nothing may take it for a town until it is put back.
      const journalInPlace = n >= 2;
      assert.equal(isInterrupted(place.dir), journalInPlace, `step ${n}: ${steps[n]}`);
      if (journalInPlace) {
        assert.equal(run(['check', place.dir]).code, 1, 'the check will not read a half-changed town');
        assert.equal(run(['compile', place.dir, '--out', place.out]).code, 1);
        assert.equal(run(['changes', place.dir]).code, 1);
      }

      assert.equal(run(['recover', place.dir]).code, 0);
      assert.deepEqual(everything(place), before, `stopped before "${steps[n]}": every file is as it was`);
      assert.equal(readChanges(place.dir).length, linesBefore, 'no line was left in the change log');
      assert.equal(isInterrupted(place.dir), false);

      // And the same operation then goes through, to exactly the same bytes as the run never stopped.
      assert.equal(operateOn(place, cut.name, cut.change).ok, true);
      assert.deepEqual(everything(place), after, `after the stop before "${steps[n]}", a new try ends the same`);
    }

    // Stopped after its last step, the operation is simply done.
    const place = townWithFiles(t);
    if (cut.before) cut.before(place);
    assert.equal(operateOn(place, cut.name, cut.change, { interrupt: stopAt(steps.length) }).ok, true);
    assert.deepEqual(everything(place), after);
  });
}

test('the next operation puts a cut-short one back by itself before it does anything, and says so', (t) => {
  const place = townWithFiles(t);
  const before = everything(place);
  assert.throws(() => operateOn(place, 'pause', { id: 'ambrose' }, { interrupt: stopAt(6) }), (error) => error.killed === true);
  assert.equal(isInterrupted(place.dir), true);
  assert.notDeepEqual(everything(place), before, 'the town really was left half changed');

  const next = operateOn(place, 'pause', { id: 'nigel' });
  assert.equal(next.ok, true);
  assert.equal(next.recovered, true);
  assert.equal(readRecord(place.dir, 'ambrose').status, 'active', 'the half-done pause of Ambrose is gone');
  assert.equal(readRecord(place.dir, 'ambrose').version, 1);
  assert.equal(readRecord(place.dir, 'nigel').status, 'paused');
  assert.deepEqual(readChanges(place.dir).map((line) => line.target), ['agent:nigel']);
});

test('putting back can itself be stopped and started again, any number of times', (t) => {
  const place = townWithFiles(t);
  const before = everything(place);
  assert.throws(() => operateOn(place, 'edit', { id: 'pippa', fields: { goal: 'x' }, persona: 'y\n' }, { interrupt: stopAt(9) }));
  const journal = fs.readFileSync(path.join(place.dir, JOURNAL));

  // A putting back that died after restoring some files leaves the journal in place: so here the
  // files are restored, the journal is laid back, and recovery runs again and again.
  for (let round = 0; round < 3; round += 1) {
    assert.equal(recover(place.dir), true);
    assert.deepEqual(everything(place), before);
    fs.writeFileSync(path.join(place.dir, JOURNAL), journal);
  }
  assert.equal(recover(place.dir), true);
  assert.equal(recover(place.dir), false, 'with no journal there is nothing to put back');
  assert.deepEqual(everything(place), before);
});

test('when a step fails by itself, everything is put back at once and the operation is refused', (t) => {
  const place = townWithFiles(t);
  const before = everything(place);
  const result = operateOn(place, 'edit', { id: 'pippa', fields: { goal: 'x' }, persona: 'y\n' }, {
    interrupt: (step) => { if (step.startsWith('add the line')) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }); },
  });
  assert.equal(result.ok, false);
  assert.equal(result.refused[0].rule, 'could-not-write');
  assert.ok(result.refused[0].message.includes('ENOSPC'));
  assert.deepEqual(everything(place), before);
  assert.equal(isInterrupted(place.dir), false);
});

test('recover on a town where nothing was cut short changes nothing and says so', (t) => {
  const place = townWithFiles(t);
  const before = everything(place);
  const { code, out } = run(['recover', place.dir]);
  assert.equal(code, 0);
  assert.ok(out.includes('Nothing to put back'));
  assert.deepEqual(everything(place), before);
});

// ---- The mechanism alone, on plain files.

test('commit: files are written, removed and added to together, across two folders', (t) => {
  const town = tempFolder(t);
  const other = tempFolder(t);
  fs.writeFileSync(path.join(town, 'keep.txt'), 'old');
  fs.writeFileSync(path.join(other, 'gone.txt'), 'bye');
  fs.writeFileSync(path.join(town, 'log.txt'), 'one\n');
  commit(town, {
    writes: [{ file: path.join(town, 'keep.txt'), text: 'new' }, { file: path.join(other, 'deep', 'er', 'made.txt'), text: 'made' }],
    removes: [path.join(other, 'gone.txt')],
    append: { file: path.join(town, 'log.txt'), line: 'two\n' },
  });
  assert.equal(fs.readFileSync(path.join(town, 'keep.txt'), 'utf8'), 'new');
  assert.equal(fs.readFileSync(path.join(other, 'deep', 'er', 'made.txt'), 'utf8'), 'made');
  assert.equal(fs.existsSync(path.join(other, 'gone.txt')), false);
  assert.equal(fs.readFileSync(path.join(town, 'log.txt'), 'utf8'), 'one\ntwo\n');
  assert.deepEqual(fs.readdirSync(town).sort(), ['keep.txt', 'log.txt'], 'no journal and no half-written file is left');
});

test('commit: stopped at any step, recover returns both folders exactly, new folders and all', (t) => {
  const build = () => {
    const town = tempFolder(t);
    const other = tempFolder(t);
    fs.writeFileSync(path.join(town, 'keep.txt'), 'old');
    fs.writeFileSync(path.join(other, 'gone.txt'), 'bye');
    return { town, other };
  };
  const changeFor = ({ town, other }) => ({
    writes: [{ file: path.join(town, 'keep.txt'), text: 'new' }, { file: path.join(other, 'deep', 'er', 'made.txt'), text: 'made' }],
    removes: [path.join(other, 'gone.txt')],
    append: { file: path.join(town, 'books', 'log.txt'), line: 'first\n' },
  });
  const counted = [];
  const first = build();
  commit(first.town, changeFor(first), { interrupt: (step) => counted.push(step) });
  for (let n = 0; n < counted.length; n += 1) {
    const place = build();
    const before = [snapshot(place.town), snapshot(place.other)];
    assert.throws(() => commit(place.town, changeFor(place), { interrupt: stopAt(n) }), (error) => error.killed === true);
    recover(place.town);
    assert.deepEqual([snapshot(place.town), snapshot(place.other)], before, counted[n]);
  }
});

test('commit: a second operation cannot start while the first one\'s journal is there', (t) => {
  const town = tempFolder(t);
  const change = { writes: [{ file: path.join(town, 'a.txt'), text: 'a' }] };
  assert.throws(() => commit(town, change, { interrupt: stopAt(3) }), (error) => error.killed === true);
  assert.throws(() => commit(town, change), /cut short/);
  recover(town);
  commit(town, change);
  assert.equal(fs.readFileSync(path.join(town, 'a.txt'), 'utf8'), 'a');
});

test('commit: the same file may not be named twice in one operation', (t) => {
  const town = tempFolder(t);
  const file = path.join(town, 'a.txt');
  assert.throws(() => commit(town, { writes: [{ file, text: 'a' }, { file, text: 'b' }] }), /same file twice/);
  assert.throws(() => commit(town, { writes: [{ file, text: 'a' }], removes: [file] }), /same file twice/);
  assert.deepEqual(fs.readdirSync(town), []);
});
