'use strict';
// The command, from the files on disk to the printed lines and the exit code.
// It runs inside this process on a throwaway copy of the sample town: no other program is started.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { RULES } = require('../src/checker');
const { SAMPLE_TOWN, run, copyOfTown, editRecord, snapshot } = require('./helpers');

test('check on the sample town prints seven accepted and ends with 0', () => {
  const { code, out, err } = run(['check', SAMPLE_TOWN]);
  assert.equal(code, 0);
  assert.equal(err, '');
  assert.equal(out, [
    'Town: Sample town (7 agent records)',
    '  accepted  ambrose',
    '  accepted  douglas',
    '  accepted  nigel',
    '  accepted  pippa',
    '  accepted  prudence',
    '  accepted  rupert',
    '  accepted  sterling',
    '7 accepted, 0 refused',
  ].join('\n'));
});

test('a broken record on disk is refused with the name of its rule, and the command ends with 1', (t) => {
  const dir = copyOfTown(t);
  editRecord(dir, 'douglas', (record) => { record.tools.push('run_commands'); });
  const { code, out } = run(['check', dir]);
  assert.equal(code, 1);
  assert.match(out, new RegExp(`refused {3}douglas +${RULES.lead}: the lead may not hold a tool that edits or runs: run_commands`));
  assert.match(out, /^6 accepted, 1 refused$/m);
});

test('an unknown field and a missing field on disk are both refused', (t) => {
  const dir = copyOfTown(t);
  editRecord(dir, 'nigel', (record) => { record.nickname = 'Nige'; });
  editRecord(dir, 'pippa', (record) => { delete record.goal; });
  const { code, out } = run(['check', dir]);
  assert.equal(code, 1);
  assert.match(out, new RegExp(`refused {3}nigel +${RULES.shape}: unknown field: nickname`));
  assert.match(out, new RegExp(`refused {3}pippa +${RULES.fields}: missing: goal`));
  assert.match(out, /^5 accepted, 2 refused$/m);
});

test('a record with several faults lists every one of them', (t) => {
  const dir = copyOfTown(t);
  editRecord(dir, 'rupert', (record) => {
    record.skills.push('tarot-reading');
    record.job_kinds.push('move_money');
  });
  const { out } = run(['check', dir]);
  assert.match(out, new RegExp(RULES.skills));
  assert.match(out, new RegExp(RULES.jobs));
});

test('a record file that is not valid JSON is refused, and the others are still judged', (t) => {
  const dir = copyOfTown(t);
  fs.writeFileSync(path.join(dir, 'agents', 'sterling.json'), '{ "id": "sterling", ');
  const { code, out } = run(['check', dir]);
  assert.equal(code, 1);
  assert.match(out, new RegExp(`refused {3}sterling +${RULES.readable}: agents/sterling.json is not valid JSON`));
  assert.match(out, /accepted {2}prudence/);
});

test('a deleted instructions file is refused by the files rule', (t) => {
  const dir = copyOfTown(t);
  fs.rmSync(path.join(dir, 'instructions', 'ambrose.md'));
  const { code, out } = run(['check', dir]);
  assert.equal(code, 1);
  assert.match(out, new RegExp(`refused {3}ambrose +${RULES.files}: instructions file "instructions/ambrose.md" does not exist`));
});

test('a record file renamed without its id is refused', (t) => {
  const dir = copyOfTown(t);
  fs.renameSync(path.join(dir, 'agents', 'pippa.json'), path.join(dir, 'agents', 'philippa.json'));
  const { code, out } = run(['check', dir]);
  assert.equal(code, 1);
  assert.match(out, new RegExp(`${RULES.id}: id "pippa" does not match its file agents/philippa.json`));
});

test('a record file saved with a byte-order mark at its start is still read', (t) => {
  const dir = copyOfTown(t);
  const file = path.join(dir, 'agents', 'nigel.json');
  fs.writeFileSync(file, `﻿${fs.readFileSync(file, 'utf8')}`);
  assert.equal(run(['check', dir]).code, 0);
});

test('a broken town file is refused for the town itself, with no crash', (t) => {
  const dir = copyOfTown(t);
  fs.writeFileSync(path.join(dir, 'roads.json'), '[{"from": "code"}]');
  const { code, out } = run(['check', dir]);
  assert.equal(code, 1);
  assert.match(out, /refused {3}the town itself {2}town-definition: roads\.json must hold/);
});

test('a road to a district that does not exist is refused for the town itself', (t) => {
  const dir = copyOfTown(t);
  fs.writeFileSync(path.join(dir, 'roads.json'), JSON.stringify([{ from: 'code', to: 'harbour', open: true }]));
  const { out } = run(['check', dir]);
  assert.match(out, /town-definition: roads\.json names the district "harbour"/);
});

test('a missing town file and a missing agents folder are reported, not thrown', (t) => {
  const dir = copyOfTown(t);
  fs.rmSync(path.join(dir, 'town.json'));
  fs.rmSync(path.join(dir, 'agents'), { recursive: true });
  const { code, out } = run(['check', dir]);
  assert.equal(code, 1);
  assert.match(out, /town\.json cannot be read/);
  assert.match(out, /the agents folder cannot be read/);
  assert.match(out, /^0 accepted, 0 refused$/m);
});

test('the check changes nothing: every file of the town is the same before and after', (t) => {
  const dir = copyOfTown(t);
  editRecord(dir, 'douglas', (record) => { record.tools.push('run_commands'); });
  const before = snapshot(dir);
  run(['check', dir]);
  assert.deepEqual(snapshot(dir), before);
});

test('misuse ends with 2 and says how to use the command', () => {
  for (const args of [[], ['check'], ['mend', SAMPLE_TOWN], ['check', SAMPLE_TOWN, 'extra'],
    ['check', path.join(SAMPLE_TOWN, 'no-such-town')], ['check', path.join(SAMPLE_TOWN, 'town.json')]]) {
    const { code, out, err } = run(args);
    assert.equal(code, 2, args.join(' '));
    assert.equal(out, '');
    assert.match(err, /Usage: hallward check <town folder>/);
  }
});
