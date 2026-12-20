'use strict';
// The compile command, from the town's files on disk to the agent files in the output folder.
// It runs inside this process on throwaway folders: no other program is started.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  SAMPLE_TOWN, run, tempFolder, copyOfTown, editRecord, snapshot, variants,
} = require('./helpers');

const EXPECTED = path.join(__dirname, 'expected', 'sample-town');
const SEVEN = ['ambrose', 'douglas', 'nigel', 'pippa', 'prudence', 'rupert', 'sterling'];
const files = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : null);

test('compile on the sample town writes seven files that match the expected ones, and ends with 0', (t) => {
  const out = path.join(tempFolder(t), 'agents');
  const { code, out: printed, err } = run(['compile', SAMPLE_TOWN, '--out', out]);
  assert.equal(code, 0);
  assert.equal(err, '');
  assert.equal(printed, [
    'Town: Sample town (7 agent records)',
    ...SEVEN.map((id) => `  written    ${id}.md`),
    '7 agent files: 7 written, 0 unchanged. 0 agents without a file. 0 old files removed.',
  ].join('\n'));
  assert.deepEqual(files(out), SEVEN.map((id) => `${id}.md`));
  for (const name of files(out)) {
    assert.ok(fs.readFileSync(path.join(out, name)).equals(fs.readFileSync(path.join(EXPECTED, name))), name);
  }
});

test('a second compile changes nothing: the same bytes, and no file is written again', (t) => {
  const out = path.join(tempFolder(t), 'agents');
  run(['compile', SAMPLE_TOWN, '--out', out]);
  const old = new Date('2001-01-01T00:00:00Z');
  for (const name of files(out)) fs.utimesSync(path.join(out, name), old, old);
  const before = snapshot(out);

  const { code, out: printed } = run(['compile', SAMPLE_TOWN, '--out', out]);
  assert.equal(code, 0);
  assert.match(printed, /^7 agent files: 0 written, 7 unchanged\. 0 agents without a file\. 0 old files removed\.$/m);
  assert.deepEqual(snapshot(out), before);
  for (const name of files(out)) {
    assert.equal(fs.statSync(path.join(out, name)).mtimeMs, old.getTime(), `${name} was written again`);
  }
});

test('compile changes nothing in the town itself', (t) => {
  const dir = copyOfTown(t);
  const before = snapshot(dir);
  assert.equal(run(['compile', dir, '--out', path.join(tempFolder(t), 'agents')]).code, 0);
  assert.deepEqual(snapshot(dir), before);
});

for (const status of ['draft', 'paused', 'retired']) {
  test(`a ${status} agent has no file in the output folder, and the command says so`, (t) => {
    const dir = copyOfTown(t);
    const id = variants[status](dir);
    const out = path.join(tempFolder(t), 'agents');
    const { code, out: printed } = run(['compile', dir, '--out', out]);
    assert.equal(code, 0, printed);
    assert.ok(!files(out).includes(`${id}.md`));
    assert.deepEqual(files(out), SEVEN.filter((name) => name !== id).map((name) => `${name}.md`));
    assert.match(printed, new RegExp(`^  no file    ${id} is ${status}$`, 'm'));
    assert.match(printed, / 1 agents without a file\./);
  });
}

test('the file of an agent who is no longer active is removed, and the command says so', (t) => {
  const dir = copyOfTown(t);
  const out = path.join(tempFolder(t), 'agents');
  run(['compile', dir, '--out', out]);
  assert.ok(files(out).includes('ambrose.md'));

  variants.paused(dir);
  const { code, out: printed } = run(['compile', dir, '--out', out]);
  assert.equal(code, 0, printed);
  assert.ok(!files(out).includes('ambrose.md'));
  assert.match(printed, /^  removed    ambrose\.md \(its agent is no longer active\)$/m);
  assert.match(printed, /^  written    prudence\.md$/m);
  assert.match(printed, /^6 agent files: 1 written, 5 unchanged\. 1 agents without a file\. 1 old files removed\.$/m);
});

test('a file in the output folder that the compile step did not make is never removed', (t) => {
  const out = path.join(tempFolder(t), 'agents');
  fs.mkdirSync(out);
  fs.writeFileSync(path.join(out, 'notes.md'), '# My own notes\n');
  fs.writeFileSync(path.join(out, 'list.txt'), 'keep me\n');
  assert.equal(run(['compile', SAMPLE_TOWN, '--out', out]).code, 0);
  assert.equal(fs.readFileSync(path.join(out, 'notes.md'), 'utf8'), '# My own notes\n');
  assert.equal(fs.readFileSync(path.join(out, 'list.txt'), 'utf8'), 'keep me\n');
  assert.equal(files(out).length, 9);
});

test('a hand-written file under an agent\'s name stops the compile, and nothing is changed', (t) => {
  const out = path.join(tempFolder(t), 'agents');
  fs.mkdirSync(out);
  fs.writeFileSync(path.join(out, 'nigel.md'), '---\nname: nigel\ntools: Bash\n---\nMine.\n');
  const before = snapshot(out);
  const { code, out: printed } = run(['compile', SAMPLE_TOWN, '--out', out]);
  assert.equal(code, 1);
  assert.match(printed, /in the way {2}nigel\.md exists and was not made by the compile step/);
  assert.match(printed, /^Nothing was compiled/m);
  assert.deepEqual(snapshot(out), before);
});

test('a compiled file that someone edited by hand is put back as the record says', (t) => {
  const out = path.join(tempFolder(t), 'agents');
  run(['compile', SAMPLE_TOWN, '--out', out]);
  const file = path.join(out, 'douglas.md');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('tools: Read, Grep, Glob', 'tools: Read, Grep, Glob, Bash'));
  const { code, out: printed } = run(['compile', SAMPLE_TOWN, '--out', out]);
  assert.equal(code, 0);
  assert.match(printed, /^  written    douglas\.md$/m);
  assert.ok(fs.readFileSync(file).equals(fs.readFileSync(path.join(EXPECTED, 'douglas.md'))));
});

test('a town the check refuses is not compiled: no folder is made, and the command ends with 1', (t) => {
  const dir = copyOfTown(t);
  editRecord(dir, 'douglas', (record) => { record.tools.push('run_commands'); });
  const out = path.join(tempFolder(t), 'agents');
  const { code, out: printed } = run(['compile', dir, '--out', out]);
  assert.equal(code, 1);
  assert.match(printed, /refused {3}douglas +lead-has-no-acting-tools/);
  assert.match(printed, /^Nothing was compiled: the check refuses this town\.$/m);
  assert.equal(files(out), null);
});

test('when a town becomes refused, the files of the last good compile are left exactly as they were', (t) => {
  const dir = copyOfTown(t);
  const out = path.join(tempFolder(t), 'agents');
  run(['compile', dir, '--out', out]);
  const before = snapshot(out);
  editRecord(dir, 'nigel', (record) => { record.description = 'Changed.'; record.skills.push('tarot-reading'); });
  assert.equal(run(['compile', dir, '--out', out]).code, 1);
  assert.deepEqual(snapshot(out), before);
});

test('an agent with no tools stops the compile, and nothing is written', (t) => {
  const dir = copyOfTown(t);
  editRecord(dir, 'sterling', (record) => { record.tools = []; });
  const out = path.join(tempFolder(t), 'agents');
  const { code, out: printed } = run(['compile', dir, '--out', out]);
  assert.equal(code, 1);
  assert.match(printed, /not compiled {2}sterling: has no tools/);
  assert.equal(files(out), null);
});

test('the output folder may not be the town, inside the town, or around the town', (t) => {
  const dir = copyOfTown(t);
  const before = snapshot(dir);
  for (const out of [dir, path.join(dir, 'compiled'), path.join(dir, 'agents'), path.dirname(dir)]) {
    const { code, out: printed, err } = run(['compile', dir, '--out', out]);
    assert.equal(code, 2, out);
    assert.equal(printed, '');
    assert.match(err, /the output folder may not/);
  }
  assert.deepEqual(snapshot(dir), before);
});

test('an output folder that is a link into the town is refused', (t) => {
  const dir = copyOfTown(t);
  const link = path.join(tempFolder(t), 'agents');
  try {
    fs.symlinkSync(path.join(dir, 'agents'), link, 'dir');
  } catch (error) {
    t.skip(`this machine cannot make a link (${error.code})`);
    return;
  }
  const before = snapshot(dir);
  const { code, err } = run(['compile', dir, '--out', link]);
  assert.equal(code, 2);
  assert.match(err, /the output folder may not/);
  assert.deepEqual(snapshot(dir), before);
});

test('an output path that is a file is refused', (t) => {
  const file = path.join(tempFolder(t), 'agents');
  fs.writeFileSync(file, 'not a folder');
  const { code, err } = run(['compile', SAMPLE_TOWN, '--out', file]);
  assert.equal(code, 2);
  assert.match(err, /the output path is a file, not a folder/);
});

test('compile without an output folder, or with anything extra, ends with 2 and says how to use it', (t) => {
  const out = path.join(tempFolder(t), 'agents');
  for (const args of [['compile'], ['compile', SAMPLE_TOWN], ['compile', SAMPLE_TOWN, '--out'],
    ['compile', SAMPLE_TOWN, out], ['compile', SAMPLE_TOWN, '--out', out, 'extra'],
    ['compile', SAMPLE_TOWN, '--to', out], ['compile', path.join(SAMPLE_TOWN, 'no-such-town'), '--out', out]]) {
    const { code, out: printed, err } = run(args);
    assert.equal(code, 2, args.join(' '));
    assert.equal(printed, '');
    assert.match(err, /hallward compile <town folder> --out <folder>/);
  }
  assert.equal(files(out), null);
});
