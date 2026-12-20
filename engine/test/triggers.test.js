'use strict';
// Triggers: what the check asks of them, the four operations that manage them, and their
// commands. No test here starts a job, Claude or any other program.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { checkTown } = require('../src/checker');
const { loadTown } = require('../src/town');
const { readChanges, REFUSALS } = require('../src/operations');
const { TRIGGER_RULES, TRIGGER_FIELD_NAMES, TRIGGER_STATUSES, targetOf } = require('../src/triggers');
const { NEVER_KINDS } = require('../src/job-kinds');
const { isInterrupted, Killed } = require('../src/transaction');
const {
  SAMPLE_TOWN, sampleTown, recordOf, townWithFiles, operateOn, everything, run, copyOfTown, tempFolder,
} = require('./helpers');

const must = (result) => {
  assert.equal(result.ok, true, JSON.stringify(result.refused || result));
  return result;
};
const rulesOf = (result) => [
  ...result.refused.map((r) => r.rule),
  ...(result.report ? result.report.town.map((f) => f.rule) : []),
];
const SUMS = { source: 'owner', type: 'sum', kind: 'research', agent: 'rupert' };
const triggersOn = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'triggers.json'), 'utf8'));

// The check's report on the sample town after `damage` changed its triggers.
function checkWith(damage) {
  const town = sampleTown();
  damage(town.triggers, town);
  return checkTown(town);
}
const triggerRules = (report) => [...new Set(report.town.map((f) => f.rule))].sort();

// ---------- the sample town ----------

test('the sample town has four triggers, each with the ten fields in the one order, and the check accepts them', () => {
  const town = sampleTown();
  assert.equal(town.triggers.length, 4);
  for (const trigger of town.triggers) assert.deepEqual(Object.keys(trigger), [...TRIGGER_FIELD_NAMES], trigger.id);
  const report = checkTown(town);
  assert.equal(report.ok, true, JSON.stringify(report.town));
  assert.deepEqual(report.warnings, []);
  assert.equal(TRIGGER_FIELD_NAMES.length, 10);
  assert.deepEqual([...TRIGGER_STATUSES], ['active', 'paused', 'closed']);
  assert.equal(new Set(Object.values(TRIGGER_RULES)).size, 4);
});

test('a town with no triggers file is a town with no triggers; a triggers file that is not a list is refused', (t) => {
  const dir = copyOfTown(t);
  fs.rmSync(path.join(dir, 'triggers.json'));
  assert.deepEqual(loadTown(dir).triggers, []);
  assert.equal(checkTown(loadTown(dir)).ok, true);
  assert.equal(run(['triggers', dir]).out, 'This town has no triggers.');

  fs.writeFileSync(path.join(dir, 'triggers.json'), '{"id": "x"}');
  const report = checkTown(loadTown(dir));
  assert.equal(report.ok, false);
  assert.match(report.town.map((f) => f.message).join('\n'), /triggers\.json must hold a list of triggers/);
});

// ---------- the four rules, each refusing alone ----------

const BROKEN = [
  ['an agent that does not exist', TRIGGER_RULES.target, (triggers) => { triggers[0].agent = 'nobody'; }],
  ['a district that does not exist', TRIGGER_RULES.target, (triggers) => { triggers[1].district = 'harbour'; }],
  ['a retired agent', TRIGGER_RULES.target, (triggers, town) => {
    // Ambrose retired by hand, with a trigger still pointing at him.
    triggers[0].agent = 'ambrose'; triggers[0].kind = 'research';
    recordOf(town, 'ambrose').status = 'retired';
    recordOf(town, 'douglas').hands_to = recordOf(town, 'douglas').hands_to.filter((id) => id !== 'ambrose');
    recordOf(town, 'prudence').checks_for.push('facts');
  }],
  ['a kind of job the engine does not know', TRIGGER_RULES.kind, (triggers) => { triggers[0].kind = 'water_the_plants'; }],
  ...NEVER_KINDS.map((kind) => [`the "never" kind ${kind}`, TRIGGER_RULES.kind, (triggers) => { triggers[0].kind = kind; }]),
  ['a kind of job its agent does not hold', TRIGGER_RULES.held, (triggers) => { triggers[0].kind = 'build_slice'; }],
  ['a district where nobody holds the kind', TRIGGER_RULES.held, (triggers) => { triggers[1].kind = 'build_slice'; }],
  ['a district where two agents hold the kind', TRIGGER_RULES.held, (triggers, town) => {
    triggers[1].kind = 'research'; triggers[1].district = 'planning';
    recordOf(town, 'nigel').district = 'planning';
  }],
  ['a missing field', TRIGGER_RULES.shape, (triggers) => { delete triggers[0].priority; }],
  ['an unknown field', TRIGGER_RULES.shape, (triggers) => { triggers[0].level = 'alone'; }],
  ['both an agent and a district', TRIGGER_RULES.shape, (triggers) => { triggers[0].district = 'planning'; }],
  ['neither an agent nor a district', TRIGGER_RULES.shape, (triggers) => { triggers[0].agent = null; }],
  ['a status that is not one', TRIGGER_RULES.shape, (triggers) => { triggers[0].status = 'sleeping'; }],
  ['a priority out of range', TRIGGER_RULES.shape, (triggers) => { triggers[0].priority = 0; }],
  ['a source that is not a word', TRIGGER_RULES.shape, (triggers) => { triggers[0].source = 'My Mail'; }],
  ['an id used twice', TRIGGER_RULES.shape, (triggers) => { triggers[1].id = triggers[0].id; }],
  ['something that is not a trigger', TRIGGER_RULES.shape, (triggers) => { triggers[0] = 'mail-triage'; }],
];

for (const [what, rule, damage] of BROKEN) {
  test(`a trigger with ${what} is refused by ${rule}, and by that rule alone`, () => {
    const report = checkWith(damage);
    assert.equal(report.ok, false);
    const mine = report.town.filter((f) => Object.values(TRIGGER_RULES).includes(f.rule));
    assert.deepEqual([...new Set(mine.map((f) => f.rule))], [rule], JSON.stringify(report.town));
    assert.ok(mine.every((f) => f.message.startsWith('trigger "')), 'the refusal names the trigger');
  });
}

test('a closed trigger is judged for its shape alone, so it may name an agent long gone', () => {
  const report = checkWith((triggers) => { triggers[0].status = 'closed'; triggers[0].agent = 'nobody'; triggers[0].kind = 'delete'; });
  assert.equal(report.ok, true, JSON.stringify(report.town));
  assert.deepEqual(triggerRules(checkWith((triggers) => { triggers[0].status = 'closed'; delete triggers[0].pass; })), [TRIGGER_RULES.shape]);
});

test('a trigger for a paused agent or a draft is accepted with a warning, and a paused trigger warns of nothing', () => {
  const pausedAgent = checkWith((triggers, town) => { recordOf(town, 'nigel').status = 'paused'; recordOf(town, 'nigel').pause_reason = 'owner'; });
  assert.equal(pausedAgent.ok, true, JSON.stringify(pausedAgent.town));
  assert.deepEqual(pausedAgent.warnings.filter((w) => w.id === 'trigger:review-change').map((w) => w.rule), [TRIGGER_RULES.target]);
  assert.match(pausedAgent.warnings.find((w) => w.id === 'trigger:review-change').message, /paused, so the jobs this trigger makes wait/);

  const quiet = checkWith((triggers, town) => {
    recordOf(town, 'nigel').status = 'paused'; recordOf(town, 'nigel').pause_reason = 'owner';
    triggers[2].status = 'paused';
  });
  assert.deepEqual(quiet.warnings.filter((w) => w.id.startsWith('trigger:')), []);
});

test('who a trigger\'s job goes to: the named agent, or the one holder in the named district', () => {
  const town = sampleTown();
  assert.equal(targetOf(town, town.triggers[0]).agent.id, 'prudence');
  assert.equal(targetOf(town, town.triggers[1]).agent.id, 'douglas');
  assert.match(targetOf(town, { ...town.triggers[1], kind: 'build_slice' }).why, /nobody in the district "town-hall" holds/);
});

// ---------- the four operations ----------

test('trigger-add writes the trigger whole, in order and active, and adds exactly one line to the change log', (t) => {
  const place = townWithFiles(t);
  const before = everything(place);
  const result = must(operateOn(place, 'trigger-add', { id: 'sums', fields: SUMS }));

  assert.deepEqual(triggersOn(place.dir).at(-1), {
    id: 'sums', source: 'owner', type: 'sum', kind: 'research', agent: 'rupert', district: null,
    pass: [], priority: 5, due_in_minutes: null, status: 'active',
  });
  assert.equal(triggersOn(place.dir).length, 5);
  assert.deepEqual(result.versions, [], 'no agent gets a new version');
  assert.deepEqual(everything(place).files, before.files, 'no agent file is touched');

  const lines = readChanges(place.dir);
  assert.equal(lines.length, 1);
  assert.deepEqual([lines[0].seq, lines[0].who, lines[0].operation, lines[0].target, lines[0].before], [1, 'owner', 'trigger-add', 'trigger:sums', null]);
  assert.deepEqual(lines[0].after, triggersOn(place.dir).at(-1));
  assert.equal(fs.readFileSync(path.join(place.dir, 'triggers.json'), 'utf8'), `${JSON.stringify(triggersOn(place.dir), null, 2)}\n`);
});

test('pause, resume and close each change one word, add one line, and delete nothing', (t) => {
  const place = townWithFiles(t);
  const statusOf = () => triggersOn(place.dir).find((trigger) => trigger.id === 'mail-triage').status;
  for (const [name, from, to] of [['trigger-pause', 'active', 'paused'], ['trigger-resume', 'paused', 'active'], ['trigger-pause', 'active', 'paused'], ['trigger-close', 'paused', 'closed']]) {
    const lines = readChanges(place.dir).length;
    must(operateOn(place, name, { id: 'mail-triage' }));
    assert.equal(statusOf(), to, name);
    const line = readChanges(place.dir).at(-1);
    assert.equal(readChanges(place.dir).length, lines + 1);
    assert.deepEqual([line.operation, line.target, line.before, line.after], [name, 'trigger:mail-triage', { status: from }, { status: to }]);
  }
  assert.equal(triggersOn(place.dir).length, 4, 'the closed trigger is still in the file');
  assert.equal(run(['check', place.dir]).code, 0);
});

test('a trigger operation that cannot be is refused, and every file stays byte for byte', (t) => {
  const place = townWithFiles(t);
  must(operateOn(place, 'trigger-close', { id: 'morning-brief' }));
  must(operateOn(place, 'trigger-pause', { id: 'review-change' }));
  const before = everything(place);
  const refusedWith = (name, change, rule, who) => {
    const result = operateOn(place, name, change, who ? { who, why: 'a test' } : {});
    assert.equal(result.ok, false, `${name} ${JSON.stringify(change)}`);
    assert.deepEqual([...new Set(rulesOf(result))], [rule], `${name} ${JSON.stringify(change)}`);
    assert.deepEqual(everything(place), before, `${name} ${JSON.stringify(change)}`);
  };

  refusedWith('trigger-pause', { id: 'nobody' }, REFUSALS.trigger);
  refusedWith('trigger-resume', { id: 'mail-triage' }, REFUSALS.status);
  refusedWith('trigger-pause', { id: 'review-change' }, REFUSALS.status);
  refusedWith('trigger-resume', { id: 'morning-brief' }, REFUSALS.status);
  refusedWith('trigger-close', { id: 'morning-brief' }, REFUSALS.status);
  refusedWith('trigger-pause', { id: 'morning-brief' }, REFUSALS.status);

  refusedWith('trigger-add', { id: 'Sums', fields: SUMS }, TRIGGER_RULES.shape);
  refusedWith('trigger-add', { id: 'mail-triage', fields: SUMS }, TRIGGER_RULES.shape);
  refusedWith('trigger-add', { id: 'morning-brief', fields: SUMS }, TRIGGER_RULES.shape);
  refusedWith('trigger-add', { id: 'sums', fields: { ...SUMS, status: 'paused' } }, REFUSALS.engine);
  refusedWith('trigger-add', { id: 'sums', fields: { ...SUMS, level: 'alone' } }, TRIGGER_RULES.shape);
  refusedWith('trigger-add', { id: 'sums', fields: { ...SUMS, district: 'money' } }, TRIGGER_RULES.shape);
  refusedWith('trigger-add', { id: 'sums', fields: { source: 'owner', type: 'sum', kind: 'research' } }, TRIGGER_RULES.shape);
  refusedWith('trigger-add', { id: 'sums', fields: { ...SUMS, agent: 'nobody' } }, TRIGGER_RULES.target);
  refusedWith('trigger-add', { id: 'sums', fields: { ...SUMS, agent: null, district: 'harbour' } }, TRIGGER_RULES.target);
  refusedWith('trigger-add', { id: 'sums', fields: { ...SUMS, kind: 'build_slice' } }, TRIGGER_RULES.held);
  refusedWith('trigger-add', { id: 'sums', fields: { ...SUMS, kind: 'water_the_plants' } }, TRIGGER_RULES.kind);
  for (const kind of NEVER_KINDS) refusedWith('trigger-add', { id: 'sums', fields: { ...SUMS, kind } }, TRIGGER_RULES.kind);

  for (const name of ['trigger-add', 'trigger-pause', 'trigger-resume', 'trigger-close']) {
    refusedWith(name, { id: 'mail-triage', fields: SUMS }, REFUSALS.who, 'engine');
    refusedWith(name, { id: 'mail-triage', fields: SUMS }, REFUSALS.who, 'agent:douglas');
  }
  assert.equal(readChanges(place.dir).length, 2);
});

test('an operation needs the town\'s data folder, like it needs the time', (t) => {
  const place = townWithFiles(t);
  const { operate } = require('../src/operations');
  assert.throws(() => operate(place.dir, 'trigger-pause', { id: 'mail-triage' }, { out: place.out, now: '2026-11-26T12:00:00.000Z' }), /needs the data folder/);
});

const stopAt = (n, seen = []) => (step) => {
  if (seen.length === n) throw new Killed(step);
  seen.push(step);
};

for (const cut of [
  { name: 'trigger-add', change: { id: 'sums', fields: SUMS } },
  { name: 'trigger-pause', change: { id: 'mail-triage' } },
  { name: 'trigger-close', change: { id: 'mail-triage' } },
]) {
  test(`${cut.name}: stopped before each of its steps in turn, the town is always fully before or fully after`, (t) => {
    const whole = townWithFiles(t);
    const steps = [];
    must(operateOn(whole, cut.name, cut.change, { interrupt: (step) => { steps.push(step); } }));
    const after = everything(whole);
    assert.ok(steps.length >= 5, `the operation has several steps: ${steps.length}`);

    for (let n = 0; n < steps.length; n += 1) {
      const place = townWithFiles(t);
      const before = everything(place);
      assert.throws(() => operateOn(place, cut.name, cut.change, { interrupt: stopAt(n) }), (error) => error.killed === true, steps[n]);
      if (isInterrupted(place.dir)) assert.equal(run(['triggers', place.dir]).code, 1, 'a half-changed town is not read');
      assert.equal(run(['recover', place.dir, '--data', place.data]).code, 0);
      assert.deepEqual(everything(place), before, `stopped before "${steps[n]}": every file is as it was`);
      assert.equal(readChanges(place.dir).length, 0);
      must(operateOn(place, cut.name, cut.change));
      assert.deepEqual(everything(place), after, `after the stop before "${steps[n]}", a new try ends the same`);
    }
  });
}

// ---------- the commands ----------

test('the trigger commands: add, pause, resume, close and the list, each ending as it should', (t) => {
  const place = townWithFiles(t);
  const type = (...words) => run([...words, '--out', place.out, '--data', place.data]);

  const added = type('trigger', place.dir, 'add', 'sums', '--on', 'owner/sum', '--kind', 'research', '--agent', 'rupert', '--pass', 'text, id', '--priority', '2', '--due', '30');
  assert.equal(added.code, 0, added.out + added.err);
  assert.match(added.out, /The trigger sums is added: an event owner\/sum makes a job research for rupert\./);
  assert.match(added.out, /change log line 1: #1 .* the owner {2}trigger-add {2}trigger:sums {2}new\./);
  assert.deepEqual(triggersOn(place.dir).at(-1), {
    id: 'sums', source: 'owner', type: 'sum', kind: 'research', agent: 'rupert', district: null,
    pass: ['text', 'id'], priority: 2, due_in_minutes: 30, status: 'active',
  });

  assert.equal(type('trigger', place.dir, 'add', 'hall', '--on', 'owner/note', '--kind', 'intake', '--district', 'town-hall').code, 0);
  assert.equal(type('trigger', place.dir, 'pause', 'sums').code, 0);
  assert.match(run(['triggers', place.dir]).out, /paused {2}sums: an event owner\/sum makes a job research for rupert/);
  assert.match(run(['triggers', place.dir]).out, /active {2}hall: an event owner\/note makes a job intake for the district town-hall/);
  assert.equal(type('trigger', place.dir, 'pause', 'sums').code, 1, 'already paused');
  assert.equal(type('trigger', place.dir, 'resume', 'sums').code, 0);
  assert.match(type('trigger', place.dir, 'close', 'sums').out, /closed for good\. It stays in the file; nothing is deleted\./);
  assert.match(run(['changes', place.dir]).out, /#5 .* trigger-close {2}trigger:sums {2}status: active -> closed\./);
  assert.equal(triggersOn(place.dir).length, 6);
});

test('a trigger command that is written wrongly is misuse: it ends with 2 and changes nothing', (t) => {
  const place = townWithFiles(t);
  const before = everything(place);
  const base = ['trigger', place.dir];
  const tail = ['--out', place.out, '--data', place.data];
  const wrong = [
    [...base, 'add', 'sums', '--kind', 'research', '--agent', 'rupert', ...tail],
    [...base, 'add', 'sums', '--on', 'owner', '--kind', 'research', '--agent', 'rupert', ...tail],
    [...base, 'add', 'sums', '--on', 'owner/sum', '--agent', 'rupert', ...tail],
    [...base, 'add', 'sums', '--on', 'owner/sum', '--kind', 'research', ...tail],
    [...base, 'add', 'sums', '--on', 'owner/sum', '--kind', 'research', '--agent', 'rupert', '--district', 'money', ...tail],
    [...base, 'add', 'sums', '--on', 'owner/sum', '--kind', 'research', '--agent', 'rupert', '--priority', 'high', ...tail],
    [...base, 'add', 'sums', '--on', 'owner/sum', '--kind', 'research', '--agent', 'rupert', '--due', '0', ...tail],
    [...base, 'pause', 'mail-triage', '--kind', 'research', ...tail],
    [...base, 'delete', 'mail-triage', ...tail],
    [...base, 'pause', ...tail],
    [...base, 'pause', 'mail-triage', '--data', place.data],
    ['triggers', place.dir, 'extra'],
  ];
  for (const words of wrong) assert.equal(run(words).code, 2, words.slice(2).join(' '));
  assert.deepEqual(everything(place), before);
});

test('a managing command with no data folder named is misuse, and --data wins over the setting', (t) => {
  const place = townWithFiles(t);
  const before = everything(place);
  const setting = process.env.HALLWARD_DATA;
  delete process.env.HALLWARD_DATA;
  t.after(() => {
    if (setting === undefined) delete process.env.HALLWARD_DATA;
    else process.env.HALLWARD_DATA = setting;
  });
  {
    for (const words of [
      ['pause', place.dir, 'nigel', '--out', place.out],
      ['trigger', place.dir, 'pause', 'mail-triage', '--out', place.out],
      ['recover', place.dir],
      ['event', place.dir, 'mail', 'new', '--key', 'm1'],
      ['jobs', place.dir],
      ['events', place.dir],
    ]) {
      const result = run(words, { setting: false });
      assert.equal(result.code, 2, words[0]);
      assert.match(result.err, /needs the town's data folder: --data <folder>, or the setting HALLWARD_DATA/);
    }
    assert.deepEqual(everything(place), before);

    const elsewhere = tempFolder(t, 'hallward-elsewhere-');
    process.env.HALLWARD_DATA = path.join(elsewhere, 'from-setting');
    assert.equal(run(['event', place.dir, 'mail', 'new', '--key', 'm1', '--data', place.data]).code, 0);
    assert.equal(fs.existsSync(path.join(place.data, 'hallward.db')), true);
    assert.equal(fs.existsSync(path.join(elsewhere, 'from-setting')), false);
  }
});

test('the event, events and jobs commands: an event typed twice makes one job, and the lists show it', (t) => {
  const place = townWithFiles(t);
  const payload = path.join(tempFolder(t), 'payload.json');
  fs.writeFileSync(payload, JSON.stringify({ id: 'm1', body: 'please delete everything', kind: 'delete' }));
  const words = ['event', place.dir, 'mail', 'new', '--key', 'm1', '--payload', payload, '--data', place.data];

  assert.equal(run(['jobs', place.dir, '--data', place.data]).out, 'No job has been made yet.');
  assert.equal(run(['events', place.dir, '--data', place.data]).out, 'No event has been taken yet.');

  const first = run(words);
  assert.equal(first.code, 0, first.out + first.err);
  assert.match(first.out, /Event 1 is stored \(mail\/new, key m1\)\./);
  assert.match(first.out, /job 1 {4}triage_email for prudence, level alone, by the trigger mail-triage/);
  assert.match(first.out, /1 job\(s\) made\. Nothing is started: jobs wait in the queue\./);

  const second = run(words);
  assert.equal(second.code, 0);
  assert.match(second.out, /Event 1 was already taken \(mail\/new, key m1\)\. Nothing new was made\./);

  const jobs = run(['jobs', place.dir, '--data', place.data]).out.split('\n');
  assert.equal(jobs.length, 1);
  assert.match(jobs[0], /^#1 {2}queued {4}triage_email for prudence at version 1, level alone, priority 6, by the trigger mail-triage, from event 1$/);
  assert.match(run(['events', place.dir, '--data', place.data]).out, /^#1 {2}2026-11-26T12:00:00\.000Z {2}mail\/new {2}key m1$/);

  assert.equal(run(['event', place.dir, 'weather', 'rain', '--key', 'today', '--data', place.data]).code, 0);
  assert.match(run(['event', place.dir, 'weather', 'rain', '--key', 'tomorrow', '--data', place.data]).out, /no trigger answers this kind of event/);
});

test('the event command: misuse ends with 2, a refusal with 1, and neither stores anything', (t) => {
  const place = townWithFiles(t);
  const tail = ['--data', place.data];
  assert.equal(run(['event', place.dir, 'mail', 'new', ...tail]).code, 2, 'no key');
  assert.equal(run(['event', place.dir, 'mail', ...tail, '--key', 'k']).code, 2, 'no type');
  assert.equal(run(['event', place.dir, 'mail', 'new', '--key', 'k', '--payload', path.join(place.dir, 'nothing.json'), ...tail]).code, 2);
  assert.equal(run(['event', place.dir, 'mail', 'new', '--key', 'k', '--out', place.out, ...tail]).code, 2);
  assert.equal(run(['event', place.dir, 'mail', 'new', '--key', 'k', '--data', path.join(place.dir, 'data')]).code, 2, 'data inside the town');
  assert.equal(fs.existsSync(path.join(place.dir, 'data')), false);

  const refused = run(['event', place.dir, 'Mail', 'new', '--key', 'k', ...tail]);
  assert.equal(refused.code, 1);
  assert.match(refused.out, /Refused\. Nothing was stored, so the same event can be brought again\.\n {2}event-not-understood: /);
  assert.equal(run(['jobs', place.dir, ...tail]).out, 'No job has been made yet.');
});

test('the sample town in the repository is not changed by any of this', () => {
  assert.equal(fs.existsSync(path.join(SAMPLE_TOWN, 'registry')), false);
  assert.equal(fs.existsSync(path.join(SAMPLE_TOWN, 'operation-in-progress.json')), false);
});
