'use strict';
// Shared by the tests: a fresh copy of the sample town in memory, and one way to break it.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadTown } = require('../src/town');
const { checkTown } = require('../src/checker');

const SAMPLE_TOWN = path.join(__dirname, '..', 'sample-town');

// A newly read sample town. Every test gets its own, so one test's damage never reaches another.
function sampleTown() {
  return loadTown(SAMPLE_TOWN);
}

function recordOf(town, id) {
  const entry = town.agents.find((agent) => agent.record && agent.record.id === id);
  if (!entry) throw new Error(`the sample town has no record "${id}"`);
  return entry.record;
}

// Reads the sample town, lets `damage` change it, and returns the checker's report.
function checkAfter(damage) {
  const town = sampleTown();
  damage(town, (id) => recordOf(town, id));
  return checkTown(town);
}

// The names of the rules that refused one record, without repeats, sorted.
function rulesRefusing(report, id) {
  const result = report.records.find((record) => record.id === id);
  if (!result) throw new Error(`the report has no record "${id}"`);
  return [...new Set(result.refusals.map((refusal) => refusal.rule))].sort();
}

function messagesFor(report, id) {
  return report.records.find((record) => record.id === id).refusals.map((refusal) => refusal.message).join(' | ');
}

// ---- For the tests that work on files: the command, and the compile step.

// Runs the command inside this process and returns what it printed and the code it ended with.
// No other program is started.
function run(args, { setting = true } = {}) {
  const { main } = require('../bin/hallward');
  // The commands that change a town need its data folder. A test that does not name one with
  // --data gets one throwaway folder for this test file, through the setting. A test of what
  // happens with no setting at all passes { setting: false }.
  if (setting && !process.env.HALLWARD_DATA) {
    const data = fs.mkdtempSync(path.join(os.tmpdir(), 'hallward-data-'));
    process.env.HALLWARD_DATA = data;
    process.on('exit', () => fs.rmSync(data, { recursive: true, force: true }));
  }
  const out = [];
  const err = [];
  const realLog = console.log;
  const realError = console.error;
  console.log = (line) => out.push(String(line));
  console.error = (line) => err.push(String(line));
  const restore = () => {
    console.log = realLog;
    console.error = realError;
  };
  let code;
  try {
    code = main(args, { now: () => new Date(NOW) });
  } catch (error) {
    restore();
    throw error;
  }
  // The commands that start a job answer later: the test waits for them with `await run(...)`,
  // and what they print is caught until they are done.
  if (code && typeof code.then === 'function') {
    return code.finally(restore).then((ended) => ({ code: ended, out: out.join('\n'), err: err.join('\n') }));
  }
  restore();
  return { code, out: out.join('\n'), err: err.join('\n') };
}

// A new empty folder, removed when the test ends.
function tempFolder(t, prefix = 'hallward-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// A copy of the sample town that a test may damage; removed when the test ends.
function copyOfTown(t) {
  const dir = path.join(tempFolder(t, 'hallward-town-'), 'town');
  fs.cpSync(SAMPLE_TOWN, dir, { recursive: true });
  return dir;
}

function editRecord(dir, id, change) {
  const file = path.join(dir, 'agents', `${id}.json`);
  const record = JSON.parse(fs.readFileSync(file, 'utf8'));
  change(record);
  fs.writeFileSync(file, JSON.stringify(record, null, 2));
}

// Every file under a folder with its bytes, so two moments can be compared exactly.
function snapshot(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { recursive: true }).sort().map((rel) => {
    const full = path.join(dir, rel);
    return fs.statSync(full).isFile() ? `${rel}:${fs.readFileSync(full, 'hex')}` : rel;
  });
}

// Three towns the check still accepts, each with one agent who is not active.
// Prudence takes over Ambrose's work, so nothing is left uncovered.
function prudenceCoversForAmbrose(dir) {
  editRecord(dir, 'prudence', (record) => {
    record.checks_for.push('facts');
    record.job_kinds.push('explain', 'quiz', 'study_plan', 'map_course', 'check_facts');
  });
}

const variants = {
  // A newcomer who is still a draft.
  draft(dir) {
    const record = JSON.parse(fs.readFileSync(path.join(dir, 'agents', 'ambrose.json'), 'utf8'));
    Object.assign(record, {
      id: 'newcomer',
      name: 'Newcomer',
      status: 'draft',
      checks_for: [],
      reads: ['owner', 'town', 'district:learning', 'agent:newcomer', 'project'],
      writes: ['agent:newcomer', 'project'],
    });
    fs.writeFileSync(path.join(dir, 'agents', 'newcomer.json'), JSON.stringify(record, null, 2));
    return 'newcomer';
  },
  paused(dir) {
    prudenceCoversForAmbrose(dir);
    editRecord(dir, 'ambrose', (record) => { record.status = 'paused'; record.pause_reason = 'owner'; });
    return 'ambrose';
  },
  retired(dir) {
    prudenceCoversForAmbrose(dir);
    editRecord(dir, 'ambrose', (record) => { record.status = 'retired'; });
    editRecord(dir, 'douglas', (record) => { record.hands_to = record.hands_to.filter((id) => id !== 'ambrose'); });
    return 'ambrose';
  },
};

// ---- For the tests of the operations.

// The one moment every test operation happens at, so the same test writes the same bytes every time.
const NOW = '2026-11-26T12:00:00.000Z';

// A copy of the sample town with its agent files already compiled beside it.
function townWithFiles(t) {
  const { loadTown: load } = require('../src/town');
  const { compileTown } = require('../src/compiler');
  const { planAgentFiles, applyPlan } = require('../src/agent-files');
  const dir = copyOfTown(t);
  const out = path.join(path.dirname(dir), 'agent-files');
  const { files } = compileTown(load(dir));
  applyPlan(out, files, planAgentFiles(out, files));
  return { dir, out, data: dataBeside(dir) };
}

// The throwaway data folder of a test town: beside the town, never inside it.
function dataBeside(dir) {
  return path.join(path.dirname(dir), 'data');
}

// One operation by the owner at NOW.
function operateOn(place, name, change, extra = {}) {
  const { operate } = require('../src/operations');
  return operate(place.dir, name, change, { out: place.out, data: place.data || dataBeside(place.dir), now: NOW, who: 'owner', ...extra });
}

function readRecord(dir, id) {
  return JSON.parse(fs.readFileSync(path.join(dir, 'agents', `${id}.json`), 'utf8'));
}

// The town and its agent files at one moment, byte for byte.
function everything(place) {
  return { town: snapshot(place.dir), files: snapshot(place.out) };
}

module.exports = {
  SAMPLE_TOWN, sampleTown, recordOf, checkAfter, rulesRefusing, messagesFor,
  run, tempFolder, copyOfTown, editRecord, snapshot, variants,
  NOW, townWithFiles, operateOn, readRecord, everything, prudenceCoversForAmbrose, dataBeside,
};
