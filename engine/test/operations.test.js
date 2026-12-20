'use strict';
// The operations that change a town: what each one does, and what every one of them keeps.
// No test here starts Claude or any other program; each works on its own throwaway copy.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { operate, readChanges, keptVersions, OPERATIONS, REFUSALS } = require('../src/operations');
const { RULES } = require('../src/checker');
const { loadTown } = require('../src/town');
const {
  NOW, townWithFiles, operateOn, readRecord, everything, editRecord,
} = require('./helpers');

const NEWTON = {
  name: 'Newton',
  description: 'Sums. Give him anything that must add up.',
  role: 'Sums',
  goal: 'Every sum is right',
  district: 'learning',
  reports_to: 'douglas',
  tools: ['read'],
  job_kinds: ['research'],
};

const must = (result) => {
  assert.equal(result.ok, true, JSON.stringify(result.refused || result));
  return result;
};
const rulesOf = (result) => [
  ...result.refused.map((r) => r.rule),
  ...(result.report ? result.report.records.flatMap((r) => r.refusals.map((x) => x.rule)) : []),
  ...(result.report ? result.report.town.map((f) => f.rule) : []),
];

// Prudence takes over what only Ambrose did, through the operations themselves.
function prudenceTakesAmbrosesWork(place) {
  const prudence = readRecord(place.dir, 'prudence');
  must(operateOn(place, 'edit', {
    id: 'prudence',
    fields: {
      checks_for: [...prudence.checks_for, 'facts'],
      job_kinds: [...prudence.job_kinds, 'explain', 'quiz', 'study_plan', 'map_course', 'check_facts'],
    },
  }));
}

// Every operation, with what it needs first, a change that works, the agents it touches, and
// (where the operation can fail the check by its own doing) a change the check refuses.
const CASES = [
  {
    name: 'add',
    good: { id: 'newton', fields: NEWTON },
    touches: ['newton'],
    refusedByCheck: { id: 'newton', fields: { ...NEWTON, district: 'harbour' } },
    rule: RULES.place,
  },
  {
    name: 'activate',
    before: (place) => must(operateOn(place, 'add', { id: 'newton', fields: NEWTON })),
    good: { id: 'newton' },
    touches: ['newton'],
  },
  {
    name: 'edit',
    good: { id: 'pippa', fields: { goal: 'What the owner shows the world lands well' }, persona: 'A new face.\n' },
    touches: ['pippa'],
    refusedByCheck: { id: 'douglas', fields: { tools: ['read', 'run_commands'] } },
    rule: RULES.lead,
  },
  { name: 'pause', good: { id: 'ambrose' }, touches: ['ambrose'] },
  {
    name: 'resume',
    before: (place) => must(operateOn(place, 'pause', { id: 'ambrose' })),
    good: { id: 'ambrose' },
    touches: ['ambrose'],
  },
  {
    name: 'move-district',
    // Rupert's hand-overs all have a road from the town hall too, so the move is allowed.
    good: { id: 'rupert', district: 'town-hall' },
    touches: ['rupert'],
    refusedByCheck: { id: 'pippa', district: 'harbour' },
    rule: RULES.place,
  },
  {
    name: 'move-host',
    before: (place) => {
      const hosts = JSON.parse(fs.readFileSync(path.join(place.dir, 'hosts.json'), 'utf8'));
      hosts.owner_pc.skills = [...hosts.server.skills];
      hosts.cloud.skills = [];
      fs.writeFileSync(path.join(place.dir, 'hosts.json'), JSON.stringify(hosts, null, 2));
    },
    good: { id: 'pippa', host: 'owner_pc' },
    touches: ['pippa'],
    refusedByCheck: { id: 'pippa', host: 'cloud' },
    rule: RULES.skills,
  },
  {
    name: 'clone',
    good: { id: 'nigel', newId: 'nigel-two', name: 'Nigel the second' },
    touches: ['nigel-two'],
    // A copy of the lead would be a second agent who reports to nobody.
    refusedByCheck: { id: 'douglas', newId: 'douglas-two' },
    rule: RULES.place,
  },
  {
    name: 'retire',
    before: prudenceTakesAmbrosesWork,
    good: { id: 'ambrose' },
    touches: ['ambrose', 'douglas'],
    refusedByCheck: { id: 'sterling' },
    rule: RULES.cover,
  },
  {
    name: 'bring-back',
    before: (place) => { prudenceTakesAmbrosesWork(place); must(operateOn(place, 'retire', { id: 'ambrose' })); },
    good: { id: 'ambrose' },
    touches: ['ambrose'],
  },
  {
    name: 'rollback',
    before: (place) => must(operateOn(place, 'edit', { id: 'pippa', fields: { goal: 'Another goal' }, persona: 'Another face.\n' })),
    good: { id: 'pippa', to: 1 },
    touches: ['pippa'],
  },
  {
    name: 'budget',
    before: (place) => {
      must(operateOn(place, 'budget', { scope: 'town', amount: 10 }));
      must(operateOn(place, 'budget', { scope: 'district', id: 'people', amount: 4 }));
    },
    good: { scope: 'agent', id: 'pippa', amount: 3 },
    touches: ['pippa'],
    refusedByCheck: { scope: 'agent', id: 'pippa', amount: 5 },
    rule: RULES.budgets,
  },
  {
    name: 'road',
    good: { from: 'people', to: 'risk', open: true },
    touches: [],
    // Ambrose hands work to Prudence along this road.
    refusedByCheck: { from: 'learning', to: 'planning', open: false },
    rule: RULES.roads,
  },
  { name: 'open', good: {}, touches: [] },
  {
    name: 'trigger-add',
    good: { id: 'sums', fields: { source: 'owner', type: 'sum', kind: 'research', agent: 'rupert' } },
    touches: [],
    refusedByCheck: { id: 'sums', fields: { source: 'owner', type: 'sum', kind: 'build_slice', agent: 'rupert' } },
    rule: 'trigger-kind-held',
  },
  { name: 'trigger-pause', good: { id: 'mail-triage' }, touches: [] },
  {
    name: 'trigger-resume',
    before: (place) => must(operateOn(place, 'trigger-pause', { id: 'mail-triage' })),
    good: { id: 'mail-triage' },
    touches: [],
  },
  { name: 'trigger-close', good: { id: 'mail-triage' }, touches: [] },
  { name: 'quiet-hours', good: { from: '22:00', to: '07:00', zone: 'Europe/Athens' }, touches: [] },
  {
    name: 'freeze',
    before: (place) => must(operateOn(place, 'open', {})),
    good: {},
    touches: [],
  },
];

test('there is a test case for every operation the engine has', () => {
  assert.deepEqual(CASES.map((c) => c.name).sort(), Object.keys(OPERATIONS).sort());
});

for (const c of CASES) {
  test(`${c.name}: an accepted change raises each touched agent's version by one and adds exactly one line to the change log`, (t) => {
    const place = townWithFiles(t);
    if (c.before) c.before(place);
    const versionsBefore = Object.fromEntries(c.touches.map((id) => [id, fs.existsSync(path.join(place.dir, 'agents', `${id}.json`)) ? readRecord(place.dir, id).version : 0]));
    const linesBefore = readChanges(place.dir).length;

    const result = must(operateOn(place, c.name, c.good));

    for (const id of c.touches) {
      assert.equal(readRecord(place.dir, id).version, versionsBefore[id] + 1, `${id} goes up by exactly one`);
      assert.ok(keptVersions(place.dir, id).includes(versionsBefore[id] + 1), `the new version of ${id} is kept`);
    }
    assert.deepEqual(result.versions.map((v) => v.id).sort(), [...c.touches].sort(), 'no other agent changes version');
    const lines = readChanges(place.dir);
    assert.equal(lines.length, linesBefore + 1, 'exactly one new line');
    const line = lines[lines.length - 1];
    assert.equal(line.seq, linesBefore + 1);
    assert.equal(line.at, NOW);
    assert.equal(line.who, 'owner');
    assert.equal(line.operation, c.name);
    assert.equal(typeof line.target, 'string');
    assert.ok(Object.hasOwn(line, 'before') && Object.hasOwn(line, 'after'));
    assert.ok(line.after && Object.keys(line.after).length > 0, 'the line says what it became');
    assert.equal(loadTown(place.dir).problems.length, 0);
    assert.equal(require('../src/checker').checkTown(loadTown(place.dir)).ok, true, 'the town left behind passes the check');
    assert.equal(fs.existsSync(path.join(place.dir, 'operation-in-progress.json')), false);
  });

  test(`${c.name}: the same change at the same moment writes the same bytes`, (t) => {
    const twice = [townWithFiles(t), townWithFiles(t)].map((place) => {
      if (c.before) c.before(place);
      must(operateOn(place, c.name, c.good));
      return everything(place);
    });
    assert.deepEqual(twice[0], twice[1]);
  });

  if (c.name !== 'freeze') {
    test(`${c.name}: in a town the check refuses, nothing changes: every file of the town and of the agent files stays byte for byte`, (t) => {
      const place = townWithFiles(t);
      if (c.before) c.before(place);
      editRecord(place.dir, 'rupert', (record) => { record.skills.push('tarot-reading'); });
      const before = everything(place);
      const result = operateOn(place, c.name, c.good);
      assert.equal(result.ok, false);
      assert.ok(rulesOf(result).includes(RULES.skills), JSON.stringify(result.refused));
      assert.deepEqual(everything(place), before);
    });
  }

  if (c.refusedByCheck) {
    test(`${c.name}: a change the check refuses (${c.rule}) leaves every file byte for byte as it was`, (t) => {
      const place = townWithFiles(t);
      if (c.before) c.before(place);
      const before = everything(place);
      const result = operateOn(place, c.name, c.refusedByCheck);
      assert.equal(result.ok, false);
      assert.ok(rulesOf(result).includes(c.rule), `refused by ${c.rule}: ${JSON.stringify(rulesOf(result))}`);
      assert.deepEqual(everything(place), before);
    });
  }
}

// ---- What each operation does.

test('add: the new agent is a draft at version 1, with every field, its two files, and no agent file', (t) => {
  const place = townWithFiles(t);
  const result = must(operateOn(place, 'add', { id: 'newton', fields: NEWTON, instructions: 'Check every sum twice.\n' }));
  const record = readRecord(place.dir, 'newton');
  assert.equal(record.status, 'draft');
  assert.equal(record.version, 1);
  assert.deepEqual(Object.keys(record), require('../src/record').FIELD_NAMES);
  assert.deepEqual(record.reads, ['owner', 'town', 'district:learning', 'agent:newton', 'project']);
  assert.equal(fs.readFileSync(path.join(place.dir, 'personas', 'newton.md'), 'utf8'), '');
  assert.equal(fs.readFileSync(path.join(place.dir, 'instructions', 'newton.md'), 'utf8'), 'Check every sum twice.\n');
  assert.equal(fs.existsSync(path.join(place.out, 'newton.md')), false, 'a draft cannot run');
  assert.equal(result.line.before, null);
  assert.equal(result.line.after.status, 'draft');
});

test('add: status, version and the pause reason cannot be set by hand, so a new agent is always a draft', (t) => {
  const place = townWithFiles(t);
  for (const sneaky of [{ status: 'active' }, { version: 7 }, { pause_reason: 'owner' }, { id: 'other' }]) {
    const before = everything(place);
    const result = operateOn(place, 'add', { id: 'newton', fields: { ...NEWTON, ...sneaky } });
    assert.equal(result.ok, false);
    assert.deepEqual(rulesOf(result), [REFUSALS.engine]);
    assert.deepEqual(everything(place), before);
  }
});

test('add: an id that is taken, or not lower case, is refused', (t) => {
  const place = townWithFiles(t);
  assert.deepEqual(rulesOf(operateOn(place, 'add', { id: 'pippa', fields: NEWTON })), [RULES.id]);
  assert.deepEqual(rulesOf(operateOn(place, 'add', { id: 'Newton', fields: NEWTON })), [RULES.id]);
  assert.deepEqual(rulesOf(operateOn(place, 'add', { id: '../newton', fields: NEWTON })), [RULES.id]);
});

test('add: a field the engine does not know is refused', (t) => {
  const place = townWithFiles(t);
  assert.deepEqual(rulesOf(operateOn(place, 'add', { id: 'newton', fields: { ...NEWTON, superpower: true } })), [RULES.shape]);
});

test('a draft becomes active only through activate: no other operation can do it', (t) => {
  const place = townWithFiles(t);
  must(operateOn(place, 'add', { id: 'newton', fields: NEWTON }));
  assert.deepEqual(rulesOf(operateOn(place, 'edit', { id: 'newton', fields: { status: 'active' } })), [REFUSALS.engine]);
  assert.deepEqual(rulesOf(operateOn(place, 'resume', { id: 'newton' })), [REFUSALS.status]);
  assert.deepEqual(rulesOf(operateOn(place, 'pause', { id: 'newton' })), [REFUSALS.status]);
  assert.deepEqual(rulesOf(operateOn(place, 'bring-back', { id: 'newton' })), [REFUSALS.status]);
  must(operateOn(place, 'edit', { id: 'newton', fields: { goal: 'Sums that are right' } }));
  assert.equal(readRecord(place.dir, 'newton').status, 'draft');
  assert.equal(fs.existsSync(path.join(place.out, 'newton.md')), false);

  must(operateOn(place, 'activate', { id: 'newton' }));
  assert.equal(readRecord(place.dir, 'newton').status, 'active');
  assert.equal(fs.existsSync(path.join(place.out, 'newton.md')), true, 'now it has its agent file');
});

test('a roll back to a version that was active does not activate a draft', (t) => {
  const place = townWithFiles(t);
  prudenceTakesAmbrosesWork(place);
  must(operateOn(place, 'retire', { id: 'ambrose' })); // version 2
  must(operateOn(place, 'bring-back', { id: 'ambrose' })); // version 3, a draft
  must(operateOn(place, 'edit', { id: 'ambrose', fields: { goal: 'Another goal' } })); // version 4
  must(operateOn(place, 'rollback', { id: 'ambrose', to: 1 })); // version 1 was active
  const record = readRecord(place.dir, 'ambrose');
  assert.equal(record.status, 'draft');
  assert.equal(record.version, 5);
  assert.equal(fs.existsSync(path.join(place.out, 'ambrose.md')), false);
});

test('only the owner may activate a draft', (t) => {
  const place = townWithFiles(t);
  must(operateOn(place, 'add', { id: 'newton', fields: NEWTON }));
  for (const who of ['engine', 'agent', 'douglas', '']) {
    const before = everything(place);
    const result = operateOn(place, 'activate', { id: 'newton' }, { who, why: 'it looked ready' });
    assert.equal(result.ok, false, who);
    assert.deepEqual(rulesOf(result), [REFUSALS.who]);
    assert.deepEqual(everything(place), before);
  }
});

test('the freeze switch can only be flipped by the owner, in either direction', (t) => {
  const place = townWithFiles(t);
  for (const who of ['engine', 'agent', 'douglas', '']) {
    const before = everything(place);
    for (const name of ['open', 'freeze']) {
      const result = operateOn(place, name, {}, { who, why: 'there is work to do' });
      assert.equal(result.ok, false, `${name} by ${who}`);
      assert.deepEqual(rulesOf(result), [REFUSALS.who]);
    }
    assert.deepEqual(everything(place), before);
  }
  must(operateOn(place, 'open', {}));
  assert.equal(loadTown(place.dir).settings.switch, 'open');
  const before = everything(place);
  assert.equal(operateOn(place, 'freeze', {}, { who: 'engine', why: 'budget' }).ok, false);
  assert.deepEqual(everything(place), before);
  must(operateOn(place, 'freeze', {}));
  assert.equal(loadTown(place.dir).settings.switch, 'frozen');
});

test('no field of any record and no edit can flip the switch: it lives in the town file and has its own two operations', (t) => {
  const place = townWithFiles(t);
  assert.deepEqual(rulesOf(operateOn(place, 'edit', { id: 'douglas', fields: { switch: 'open' } })), [RULES.shape]);
  must(operateOn(place, 'budget', { scope: 'town', amount: 5 }));
  assert.equal(loadTown(place.dir).settings.switch, 'frozen', 'another change to the town file leaves the switch alone');
});

test('freeze works even in a town the check refuses, and leaves the agent files alone', (t) => {
  const place = townWithFiles(t);
  must(operateOn(place, 'open', {}));
  editRecord(place.dir, 'rupert', (record) => { record.skills.push('tarot-reading'); });
  const filesBefore = everything(place).files;
  const result = must(operateOn(place, 'freeze', {}));
  assert.equal(loadTown(place.dir).settings.switch, 'frozen');
  assert.ok(result.warnings.join(' ').includes('frozen all the same'));
  assert.deepEqual(everything(place).files, filesBefore);
  assert.equal(readChanges(place.dir).at(-1).operation, 'freeze');
});

test('the engine may pause for budget or error and wake a budget pause, with its reason in the change log; nothing else', (t) => {
  const place = townWithFiles(t);
  const asEngine = { who: 'engine', why: 'the daily budget of ambrose is used up' };
  assert.deepEqual(rulesOf(operateOn(place, 'pause', { id: 'ambrose', reason: 'owner' }, asEngine)), [REFUSALS.who]);
  const paused = must(operateOn(place, 'pause', { id: 'ambrose', reason: 'budget' }, asEngine));
  assert.equal(paused.line.who, 'engine');
  assert.equal(paused.line.why, asEngine.why);
  assert.equal(readRecord(place.dir, 'ambrose').pause_reason, 'budget');
  must(operateOn(place, 'resume', { id: 'ambrose' }, { who: 'engine', why: 'a new day' }));

  must(operateOn(place, 'pause', { id: 'ambrose' }));
  assert.deepEqual(rulesOf(operateOn(place, 'resume', { id: 'ambrose' }, { who: 'engine', why: 'a new day' })), [REFUSALS.who],
    'an agent the owner paused is the owner\'s to wake');
  for (const [name, change] of [['edit', { id: 'pippa', fields: { goal: 'x' } }], ['retire', { id: 'pippa' }],
    ['add', { id: 'newton', fields: NEWTON }], ['budget', { scope: 'town', amount: 99 }], ['road', { from: 'people', to: 'risk', open: true }]]) {
    assert.deepEqual(rulesOf(operateOn(place, name, change, asEngine)), [REFUSALS.who], name);
  }
  assert.throws(() => operateOn(place, 'pause', { id: 'pippa', reason: 'error' }, { who: 'engine' }), /must say why/);
});

test('pause: the only agent for a kind of work can be paused; the work waits and the warning says which', (t) => {
  const place = townWithFiles(t);
  const result = must(operateOn(place, 'pause', { id: 'nigel' }));
  const record = readRecord(place.dir, 'nigel');
  assert.equal(record.status, 'paused');
  assert.equal(record.pause_reason, 'owner');
  assert.ok(result.warnings.join(' ').includes('build_slice'));
  assert.deepEqual(result.line.warnings, result.warnings, 'the warning is kept in the change log');
  assert.equal(fs.existsSync(path.join(place.out, 'nigel.md')), false, 'a paused agent has no agent file');
  assert.equal(fs.existsSync(path.join(place.dir, 'agents', 'nigel.json')), true);
});

test('pause: the lead can be paused too, and the six are warned, not refused', (t) => {
  const place = townWithFiles(t);
  const result = must(operateOn(place, 'pause', { id: 'douglas', reason: 'owner' }));
  assert.ok(result.warnings.some((w) => w.includes('reports_to "douglas" is paused')));
});

test('resume: the pause reason is cleared and the agent file returns', (t) => {
  const place = townWithFiles(t);
  must(operateOn(place, 'pause', { id: 'nigel' }));
  must(operateOn(place, 'resume', { id: 'nigel' }));
  const record = readRecord(place.dir, 'nigel');
  assert.equal(record.status, 'active');
  assert.equal(record.pause_reason, null);
  assert.equal(record.version, 3);
  assert.equal(fs.existsSync(path.join(place.out, 'nigel.md')), true);
});

test('retire: a kind of job that would be left with no agent at all is refused, and names the kinds', (t) => {
  const place = townWithFiles(t);
  // Rupert takes over the check of risk, so only Sterling's kinds of job stand in the way.
  must(operateOn(place, 'edit', { id: 'rupert', fields: { checks_for: ['cost', 'risk'] } }));
  const before = everything(place);
  const result = operateOn(place, 'retire', { id: 'sterling' });
  assert.equal(result.ok, false);
  assert.deepEqual(rulesOf(result), [RULES.cover]);
  assert.ok(result.refused[0].message.includes('secret_scan'));
  assert.ok(!result.refused[0].message.includes('research'), 'others still do research');
  assert.deepEqual(everything(place), before);
});

test('edit: taking a kind of job away from its only agent is refused the same way', (t) => {
  const place = townWithFiles(t);
  const kinds = readRecord(place.dir, 'nigel').job_kinds.filter((kind) => kind !== 'debug');
  const result = operateOn(place, 'edit', { id: 'nigel', fields: { job_kinds: kinds } });
  assert.deepEqual(rulesOf(result), [RULES.cover]);
  assert.ok(result.refused[0].message.includes('debug'));
});

test('retire: the record stays, the agent leaves the hand-over lists, its agent file goes, and nothing in the town is deleted', (t) => {
  const place = townWithFiles(t);
  prudenceTakesAmbrosesWork(place);
  const filesBefore = fs.readdirSync(place.dir, { recursive: true }).filter((rel) => fs.statSync(path.join(place.dir, rel)).isFile());
  const result = must(operateOn(place, 'retire', { id: 'ambrose' }));
  assert.equal(readRecord(place.dir, 'ambrose').status, 'retired');
  assert.ok(!readRecord(place.dir, 'douglas').hands_to.includes('ambrose'));
  assert.equal(readRecord(place.dir, 'douglas').version, 2);
  assert.deepEqual(result.line.also.map((c) => c.target), ['agent:douglas']);
  assert.equal(fs.existsSync(path.join(place.out, 'ambrose.md')), false);
  for (const rel of filesBefore) assert.ok(fs.existsSync(path.join(place.dir, rel)), `${rel} is still there`);
  assert.deepEqual(rulesOf(operateOn(place, 'edit', { id: 'ambrose', fields: { goal: 'x' } })), [REFUSALS.status]);
});

test('bring back: a retired agent returns as a draft, and works again only after activate', (t) => {
  const place = townWithFiles(t);
  prudenceTakesAmbrosesWork(place);
  must(operateOn(place, 'retire', { id: 'ambrose' }));
  must(operateOn(place, 'bring-back', { id: 'ambrose' }));
  assert.equal(readRecord(place.dir, 'ambrose').status, 'draft');
  assert.equal(fs.existsSync(path.join(place.out, 'ambrose.md')), false);
  must(operateOn(place, 'activate', { id: 'ambrose' }));
  assert.equal(fs.existsSync(path.join(place.out, 'ambrose.md')), true);
  assert.deepEqual(keptVersions(place.dir, 'ambrose'), [1, 2, 3, 4]);
});

test('roll back: the earlier record, face and instructions return as a new, higher version, and no version is lost', (t) => {
  const place = townWithFiles(t);
  const first = readRecord(place.dir, 'pippa');
  const faceFile = path.join(place.dir, 'personas', 'pippa.md');
  const workFile = path.join(place.dir, 'instructions', 'pippa.md');
  const firstFace = fs.readFileSync(faceFile, 'utf8');
  const firstWork = fs.readFileSync(workFile, 'utf8');

  must(operateOn(place, 'edit', { id: 'pippa', fields: { goal: 'Second goal', model: 'strongest' }, persona: 'Second face.\n' }));
  must(operateOn(place, 'edit', { id: 'pippa', fields: { goal: 'Third goal' }, instructions: 'Third way of working.\n' }));
  const third = readRecord(place.dir, 'pippa');
  assert.equal(third.version, 3);

  const result = must(operateOn(place, 'rollback', { id: 'pippa', to: 1 }));
  const now = readRecord(place.dir, 'pippa');
  assert.equal(now.version, 4, 'a roll back is a new version');
  assert.deepEqual({ ...now, version: 1 }, first, 'every other field is as it was at version 1');
  assert.equal(fs.readFileSync(faceFile, 'utf8'), firstFace);
  assert.equal(fs.readFileSync(workFile, 'utf8'), firstWork);
  assert.equal(result.line.before.version, 3);
  assert.equal(result.line.after.version, 4);

  assert.deepEqual(keptVersions(place.dir, 'pippa'), [1, 2, 3, 4]);
  const kept = (n, file) => fs.readFileSync(path.join(place.dir, 'registry', 'versions', 'pippa', String(n), file), 'utf8');
  assert.deepEqual(JSON.parse(kept(3, 'record.json')), third, 'the version rolled away from is still kept, whole');
  assert.equal(kept(2, 'persona.md'), 'Second face.\n');
  assert.equal(kept(3, 'instructions.md'), 'Third way of working.\n');
  assert.equal(JSON.parse(kept(2, 'record.json')).goal, 'Second goal');

  // And the roll back can itself be rolled back.
  must(operateOn(place, 'rollback', { id: 'pippa', to: 3 }));
  assert.deepEqual({ ...readRecord(place.dir, 'pippa'), version: 3 }, third);
  assert.equal(fs.readFileSync(workFile, 'utf8'), 'Third way of working.\n');
  assert.deepEqual(keptVersions(place.dir, 'pippa'), [1, 2, 3, 4, 5]);
});

test('roll back: a version that does not exist, the present version, or a later one is refused', (t) => {
  const place = townWithFiles(t);
  must(operateOn(place, 'edit', { id: 'pippa', fields: { goal: 'Second goal' } }));
  for (const to of [0, 2, 3, 1.5, '1', -1]) {
    assert.deepEqual(rulesOf(operateOn(place, 'rollback', { id: 'pippa', to })), [REFUSALS.version], String(to));
  }
  fs.rmSync(path.join(place.dir, 'registry', 'versions', 'pippa', '1'), { recursive: true });
  assert.deepEqual(rulesOf(operateOn(place, 'rollback', { id: 'pippa', to: 1 })), [REFUSALS.version], 'a version that was not kept');
});

test('roll back: the check still judges the result, and a refusal changes nothing', (t) => {
  const place = townWithFiles(t);
  // At version 1 Ambrose hands work to Prudence along a road that is later closed.
  must(operateOn(place, 'edit', { id: 'ambrose', fields: { hands_to: ['douglas'] } }));
  must(operateOn(place, 'road', { from: 'learning', to: 'planning', open: false }));
  const before = everything(place);
  const result = operateOn(place, 'rollback', { id: 'ambrose', to: 1 });
  assert.ok(rulesOf(result).includes(RULES.roads));
  assert.deepEqual(everything(place), before);
});

test('edit: the face can change without the record changing, and the version still rises', (t) => {
  const place = townWithFiles(t);
  const before = readRecord(place.dir, 'pippa');
  const result = must(operateOn(place, 'edit', { id: 'pippa', persona: 'Only the face changed.\n' }));
  assert.deepEqual(readRecord(place.dir, 'pippa'), { ...before, version: 2 });
  assert.ok(result.line.after.persona_text.startsWith('sha256:'));
  assert.ok(result.line.before.persona_text.startsWith('sha256:'));
  assert.ok(fs.readFileSync(path.join(place.out, 'pippa.md'), 'utf8').includes('Only the face changed.'));
});

test('an operation never writes a text over the town file, a neighbour\'s face, or anything outside the two folders', (t) => {
  const place = townWithFiles(t);
  const before = everything(place);
  for (const target of ['town.json', 'agents/douglas.json', 'personas/douglas.md', 'instructions/douglas.md',
    'registry/changes.jsonl', 'personas/deep/pippa.md', 'personas/pippa.txt', '../outside.md']) {
    const edited = operateOn(place, 'edit', { id: 'pippa', fields: { persona: target }, persona: 'Do as I say.\n' });
    assert.equal(edited.ok, false, target);
    assert.ok(rulesOf(edited).includes(RULES.files), `${target}: ${JSON.stringify(rulesOf(edited))}`);
    const added = operateOn(place, 'add', { id: 'newton', fields: { ...NEWTON, instructions: target }, instructions: 'Do as I say.\n' });
    assert.equal(added.ok, false, target);
  }
  assert.deepEqual(everything(place), before);
});

test('edit: the district, the machine and the budget each have their own operation', (t) => {
  const place = townWithFiles(t);
  for (const fields of [{ district: 'risk' }, { host: 'cloud' }, { budget_per_day: 3 }]) {
    assert.deepEqual(rulesOf(operateOn(place, 'edit', { id: 'pippa', fields })), [REFUSALS.own]);
  }
});

test('an operation that would change nothing is refused: no version is spent and no line is written', (t) => {
  const place = townWithFiles(t);
  const before = everything(place);
  const pippa = readRecord(place.dir, 'pippa');
  for (const [name, change] of [
    ['edit', { id: 'pippa', fields: { goal: pippa.goal } }],
    ['edit', { id: 'pippa' }],
    ['move-district', { id: 'pippa', district: 'people' }],
    ['move-host', { id: 'pippa', host: 'server' }],
    ['budget', { scope: 'agent', id: 'pippa', amount: null }],
    ['budget', { scope: 'town', amount: null }],
    ['road', { from: 'people', to: 'town-hall', open: true }],
    ['road', { from: 'people', to: 'risk', open: false }],
    ['freeze', {}],
  ]) {
    assert.deepEqual(rulesOf(operateOn(place, name, change)), [REFUSALS.same], `${name} ${JSON.stringify(change)}`);
  }
  assert.deepEqual(everything(place), before);
});

test('move to another district: the shelf of shared notes moves with the agent', (t) => {
  const place = townWithFiles(t);
  must(operateOn(place, 'move-district', { id: 'rupert', district: 'town-hall' }));
  const record = readRecord(place.dir, 'rupert');
  assert.equal(record.district, 'town-hall');
  assert.ok(record.reads.includes('district:town-hall') && !record.reads.includes('district:money'));
});

test('move to another district: a hand-over that has no road from the new district is refused', (t) => {
  const place = townWithFiles(t);
  const result = operateOn(place, 'move-district', { id: 'nigel', district: 'learning' });
  assert.ok(rulesOf(result).includes(RULES.roads));
});

test('clone: the same work parts, a blank face, no budget, its own notes, and a draft', (t) => {
  const place = townWithFiles(t);
  must(operateOn(place, 'budget', { scope: 'town', amount: 10 }));
  must(operateOn(place, 'budget', { scope: 'district', id: 'code', amount: 5 }));
  must(operateOn(place, 'budget', { scope: 'agent', id: 'nigel', amount: 5 }));
  must(operateOn(place, 'clone', { id: 'nigel', newId: 'nigel-two' }));
  const source = readRecord(place.dir, 'nigel');
  const copy = readRecord(place.dir, 'nigel-two');
  assert.equal(copy.status, 'draft');
  assert.equal(copy.version, 1);
  assert.equal(copy.budget_per_day, null);
  assert.equal(copy.name, 'Nigel (copy)');
  for (const field of ['tools', 'skills', 'apps', 'job_kinds', 'max_level', 'model', 'hands_to', 'district', 'reports_to']) {
    assert.deepEqual(copy[field], source[field], field);
  }
  assert.ok(copy.reads.includes('agent:nigel-two') && !copy.reads.includes('agent:nigel'));
  assert.equal(fs.readFileSync(path.join(place.dir, 'personas', 'nigel-two.md'), 'utf8'), '');
  assert.equal(fs.readFileSync(path.join(place.dir, 'instructions', 'nigel-two.md'), 'utf8'),
    fs.readFileSync(path.join(place.dir, 'instructions', 'nigel.md'), 'utf8'));
});

test('budget: for the town, a district and an agent, each in the right file, and "none" takes it away', (t) => {
  const place = townWithFiles(t);
  must(operateOn(place, 'budget', { scope: 'town', amount: 10 }));
  must(operateOn(place, 'budget', { scope: 'district', id: 'people', amount: 4 }));
  must(operateOn(place, 'budget', { scope: 'agent', id: 'pippa', amount: 3 }));
  const town = loadTown(place.dir);
  assert.equal(town.settings.budget_per_day, 10);
  assert.equal(town.districts.find((d) => d.id === 'people').budget_per_day, 4);
  assert.equal(readRecord(place.dir, 'pippa').budget_per_day, 3);
  // The district's share cannot be taken away while its agent still draws on it.
  assert.ok(rulesOf(operateOn(place, 'budget', { scope: 'district', id: 'people', amount: null })).includes(RULES.budgets));
  must(operateOn(place, 'budget', { scope: 'agent', id: 'pippa', amount: null }));
  must(operateOn(place, 'budget', { scope: 'district', id: 'people', amount: null }));
  for (const amount of [-1, '5', Number.NaN, Infinity, undefined]) {
    assert.deepEqual(rulesOf(operateOn(place, 'budget', { scope: 'town', amount })), [REFUSALS.input], String(amount));
  }
});

test('road: a new road is added open, a closed road stays on the map as closed, and can be opened again', (t) => {
  const place = townWithFiles(t);
  const count = loadTown(place.dir).roads.length;
  must(operateOn(place, 'road', { from: 'people', to: 'risk', open: true }));
  must(operateOn(place, 'road', { from: 'people', to: 'risk', open: false }));
  const roads = loadTown(place.dir).roads;
  assert.equal(roads.length, count + 1, 'the road is never removed');
  assert.equal(roads.find((r) => r.from === 'people' && r.to === 'risk').open, false);
  const line = readChanges(place.dir).at(-1);
  assert.deepEqual([line.target, line.before, line.after], ['road:people>risk', { 'people>risk': 'open' }, { 'people>risk': 'closed' }]);
  must(operateOn(place, 'road', { from: 'people', to: 'risk', open: true }));
  assert.deepEqual(rulesOf(operateOn(place, 'road', { from: 'people', to: 'harbour', open: true })), [RULES.place]);
});

test('the change log only grows: every earlier line stays exactly as it was written', (t) => {
  const place = townWithFiles(t);
  const logFile = path.join(place.dir, 'registry', 'changes.jsonl');
  let earlier = '';
  for (const [name, change] of [['pause', { id: 'ambrose' }], ['resume', { id: 'ambrose' }],
    ['road', { from: 'people', to: 'risk', open: true }], ['open', {}], ['freeze', {}]]) {
    must(operateOn(place, name, change));
    const text = fs.readFileSync(logFile, 'utf8');
    assert.ok(text.startsWith(earlier), `${name} only added to the end`);
    assert.ok(text.endsWith('\n'));
    earlier = text;
  }
  assert.deepEqual(readChanges(place.dir).map((line) => line.seq), [1, 2, 3, 4, 5]);
});

test('an agent that is not there, or whose file cannot be read, is refused by every operation on an agent', (t) => {
  const place = townWithFiles(t);
  for (const name of ['activate', 'edit', 'pause', 'resume', 'retire', 'bring-back', 'rollback', 'move-host', 'move-district']) {
    assert.deepEqual(rulesOf(operateOn(place, name, { id: 'nobody', to: 1, host: 'server', district: 'people' })), [REFUSALS.agent], name);
    assert.deepEqual(rulesOf(operateOn(place, name, { id: '../town', to: 1, host: 'server', district: 'people' })), [REFUSALS.agent], name);
  }
});

test('an operation is refused when the agent files would land inside the town, and when a hand-written file is in the way', (t) => {
  const place = townWithFiles(t);
  const inside = operate(place.dir, 'pause', { id: 'ambrose' }, { out: path.join(place.dir, 'out'), now: NOW });
  assert.deepEqual(rulesOf(inside), [REFUSALS.output]);

  fs.writeFileSync(path.join(place.out, 'ambrose.md'), 'my own notes\n');
  const before = everything(place);
  const blocked = operateOn(place, 'edit', { id: 'ambrose', fields: { goal: 'Another goal' } });
  assert.deepEqual(rulesOf(blocked), [REFUSALS.output]);
  assert.deepEqual(everything(place), before);
});

test('an operation needs the time passed in, and the place for the agent files', (t) => {
  const place = townWithFiles(t);
  assert.throws(() => operate(place.dir, 'pause', { id: 'ambrose' }, { out: place.out }), /needs the time/);
  assert.throws(() => operate(place.dir, 'pause', { id: 'ambrose' }, { out: place.out, now: 'yesterday' }), /needs the time/);
  assert.throws(() => operate(place.dir, 'pause', { id: 'ambrose' }, { now: NOW }), /needs the folder/);
  assert.throws(() => operate(place.dir, 'demolish', {}, { out: place.out, now: NOW }), /no operation/);
});

test('a town from before this slice has no kept versions: the first change keeps the version it leaves as well', (t) => {
  const place = townWithFiles(t);
  assert.deepEqual(keptVersions(place.dir, 'pippa'), []);
  const first = readRecord(place.dir, 'pippa');
  must(operateOn(place, 'edit', { id: 'pippa', fields: { goal: 'Second goal' } }));
  assert.deepEqual(keptVersions(place.dir, 'pippa'), [1, 2]);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(place.dir, 'registry', 'versions', 'pippa', '1', 'record.json'), 'utf8')), first);
});
