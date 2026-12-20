'use strict';
// Each of the twelve rules, proven by a record broken on purpose.
// A broken record must be refused by its own rule and by no other: a refusal that
// names the wrong rule would send the owner to fix the wrong thing.

const test = require('node:test');
const assert = require('node:assert/strict');

const { RULES, TWELVE } = require('../src/checker');
const { checkAfter, rulesRefusing, messagesFor } = require('./helpers');

// The twelve broken records: [rule, the record that is broken, how, a word the refusal must carry].
const TWELVE_BROKEN = [
  [RULES.id, 'Prudence', 'an id in capital letters',
    (town, rec) => { rec('prudence').id = 'Prudence'; }, 'lower case'],
  [RULES.fields, 'pippa', 'the goal left out',
    (town, rec) => { delete rec('pippa').goal; }, 'goal'],
  [RULES.place, 'nigel', 'a district that does not exist',
    (town, rec) => { rec('nigel').district = 'harbour'; }, 'harbour'],
  [RULES.skills, 'rupert', 'a skill that is not on the server',
    (town, rec) => { rec('rupert').skills.push('tarot-reading'); }, 'tarot-reading'],
  [RULES.apps, 'ambrose', 'an app the town does not know',
    (town, rec) => { rec('ambrose').apps.bank = { read: true, write: false }; }, 'bank'],
  [RULES.jobs, 'sterling', 'a job kind above the highest level allowed',
    (town, rec) => { rec('sterling').job_kinds.push('release'); }, 'release (ask)'],
  [RULES.roads, 'pippa', 'a hand-over with no road',
    (town, rec) => { rec('pippa').hands_to.push('sterling'); }, 'no open road'],
  [RULES.scopes, 'ambrose', "reading another agent's notes",
    (town, rec) => { rec('ambrose').reads.push('agent:rupert'); }, "another agent's scope"],
  [RULES.budgets, 'prudence', 'a daily budget over the share of the district',
    (town, rec) => {
      town.settings.budget_per_day = 10;
      town.districts.find((d) => d.id === 'planning').budget_per_day = 3;
      rec('prudence').budget_per_day = 5;
    }, 'over its share of 3'],
  [RULES.files, 'nigel', 'a persona file that does not exist',
    (town, rec) => { rec('nigel').persona = 'personas/nobody.md'; }, 'does not exist'],
  [RULES.lead, 'douglas', 'a lead who may run commands',
    (town, rec) => { rec('douglas').tools.push('run_commands'); }, 'run_commands'],
  [RULES.cover, 'pippa', 'a check the town does not list',
    (town, rec) => { rec('pippa').checks_for.push('taste'); }, 'taste'],
];

test('the twelve broken records cover the twelve rules, one each', () => {
  assert.deepEqual(TWELVE_BROKEN.map(([rule]) => rule), [...TWELVE]);
});

TWELVE_BROKEN.forEach(([rule, id, what, damage, word], n) => {
  test(`rule ${n + 1}, ${rule}: ${what} is refused, and the refusal names this rule only`, () => {
    const report = checkAfter(damage);
    assert.deepEqual(rulesRefusing(report, id), [rule]);
    assert.ok(messagesFor(report, id).includes(word), `the refusal should mention "${word}": ${messagesFor(report, id)}`);
    assert.equal(report.ok, false);
    const others = report.records.filter((record) => record.id !== id && !record.accepted);
    assert.deepEqual(others.map((record) => record.id), [], 'only the broken record is refused');
  });
});

// ---- The other ways each rule can be broken.

test('rule 1: an id that does not match the name of its file is refused', () => {
  const report = checkAfter((town) => { town.agents.find((a) => a.file === 'nigel.json').file = 'nigel-copy.json'; });
  assert.deepEqual(rulesRefusing(report, 'nigel'), [RULES.id]);
});

test('rule 1: the same id in two files is refused for the second file', () => {
  const report = checkAfter((town, rec) => {
    town.agents.push({ file: 'pippa-2.json', record: structuredClone(rec('pippa')), error: null });
  });
  const second = report.records.find((record) => record.file === 'pippa-2.json');
  assert.deepEqual([...new Set(second.refusals.map((r) => r.rule))], [RULES.id]);
  assert.equal(report.records.find((record) => record.file === 'pippa.json').accepted, true);
});

test('rule 1: two records passed in with one id and matching file names are still told apart', () => {
  const report = checkAfter((town, rec) => {
    town.agents.push({ file: 'pippa.json', record: structuredClone(rec('pippa')), error: null });
  });
  assert.deepEqual(report.records.filter((r) => !r.accepted).map((r) => r.refusals[0].rule), [RULES.id]);
});

test('rule 2: every one of the 26 fields is needed, one at a time', () => {
  const { FIELD_NAMES } = require('../src/record');
  for (const field of FIELD_NAMES.filter((name) => name !== 'id')) {
    const report = checkAfter((town, rec) => { delete rec('rupert')[field]; });
    assert.deepEqual(rulesRefusing(report, 'rupert'), [RULES.fields], field);
    assert.ok(messagesFor(report, 'rupert').includes(field), field);
  }
});

test('rule 2: a record with no id is refused, under the name of its file', () => {
  const report = checkAfter((town, rec) => { delete rec('rupert').id; });
  assert.deepEqual(rulesRefusing(report, 'rupert'), [RULES.fields]);
});

test('rule 3: reporting to somebody who is not an agent is refused', () => {
  const report = checkAfter((town, rec) => { rec('pippa').reports_to = 'nobody'; });
  assert.deepEqual(rulesRefusing(report, 'pippa'), [RULES.place]);
});

test('rule 3: reporting to an agent who is not active is refused', () => {
  const report = checkAfter((town, rec) => {
    rec('prudence').status = 'draft';
    rec('ambrose').reports_to = 'prudence';
  });
  assert.deepEqual(rulesRefusing(report, 'ambrose'), [RULES.place]);
  assert.ok(messagesFor(report, 'ambrose').includes('draft'));
});

test('rule 3: a second agent who reports to nobody is refused, and so is the first', () => {
  const report = checkAfter((town, rec) => { rec('rupert').reports_to = null; });
  assert.deepEqual(rulesRefusing(report, 'rupert'), [RULES.place]);
  assert.deepEqual(rulesRefusing(report, 'douglas'), [RULES.place]);
});

test('rule 3: a reporting line that comes back to itself is refused', () => {
  const report = checkAfter((town, rec) => {
    rec('douglas').reports_to = 'nigel';
  });
  assert.deepEqual(rulesRefusing(report, 'douglas'), [RULES.place]);
  assert.deepEqual(rulesRefusing(report, 'nigel'), [RULES.place]);
  assert.ok(report.town.some((finding) => finding.rule === RULES.place), 'the town is told it has no lead');
});

test('rule 3: an agent who reports to itself is refused', () => {
  const report = checkAfter((town, rec) => { rec('nigel').reports_to = 'nigel'; });
  assert.deepEqual(rulesRefusing(report, 'nigel'), [RULES.place]);
});

test('rule 4: a host the town does not list is refused, because its skills cannot be confirmed', () => {
  const report = checkAfter((town) => { delete town.hosts.server; });
  for (const record of report.records) assert.deepEqual(rulesRefusing(report, record.id), [RULES.skills]);
});

test('rule 4: a skill is looked for on the agent\'s own host, not on any host', () => {
  const report = checkAfter((town, rec) => { rec('prudence').host = 'owner_pc'; });
  assert.deepEqual(rulesRefusing(report, 'prudence'), [RULES.skills]);
  assert.ok(messagesFor(report, 'prudence').includes('owner_pc'));
});

test('rule 5: changing an app needs a job kind at level tell or ask', () => {
  const report = checkAfter((town, rec) => { rec('sterling').apps.code_host.write = true; });
  assert.deepEqual(rulesRefusing(report, 'sterling'), [RULES.apps]);
  assert.ok(messagesFor(report, 'sterling').includes('code_host'));
});

test('rule 6: a job kind the engine does not know is refused', () => {
  const report = checkAfter((town, rec) => { rec('rupert').job_kinds.push('move_money'); });
  assert.deepEqual(rulesRefusing(report, 'rupert'), [RULES.jobs]);
});

test('rule 6: lowering max_level below a job kind the agent holds is refused', () => {
  const report = checkAfter((town, rec) => { rec('pippa').max_level = 'tell'; });
  assert.deepEqual(rulesRefusing(report, 'pippa'), [RULES.jobs]);
  assert.ok(messagesFor(report, 'pippa').includes('send_or_post (ask)'));
});

test('rule 7: a hand-over to somebody who is not an agent is refused', () => {
  const report = checkAfter((town, rec) => { rec('ambrose').hands_to.push('nobody'); });
  assert.deepEqual(rulesRefusing(report, 'ambrose'), [RULES.roads]);
});

test('rule 7: a hand-over along a closed road is refused', () => {
  const report = checkAfter((town) => {
    town.roads.find((road) => road.from === 'code' && road.to === 'people').open = false;
  });
  assert.deepEqual(rulesRefusing(report, 'nigel'), [RULES.roads]);
});

test('rule 7: a road is one-way; the road back does not open it', () => {
  const report = checkAfter((town, rec) => { rec('prudence').hands_to.push('rupert'); });
  assert.deepEqual(rulesRefusing(report, 'prudence'), [RULES.roads]);
  assert.ok(messagesFor(report, 'prudence').includes('from "planning" to "money"'));
});

test('rule 7: a hand-over to a retired agent, or to oneself, is refused', () => {
  const retired = checkAfter((town, rec) => {
    rec('ambrose').status = 'retired';
    town.settings.check_subjects = town.settings.check_subjects.filter((subject) => subject !== 'facts');
  });
  assert.deepEqual(rulesRefusing(retired, 'douglas'), [RULES.roads]);
  const self = checkAfter((town, rec) => { rec('nigel').hands_to.push('nigel'); });
  assert.deepEqual(rulesRefusing(self, 'nigel'), [RULES.roads]);
});

test('rule 8: a scope that does not exist is refused, for reading and for writing', () => {
  for (const [field, scope] of [['reads', 'district:harbour'], ['writes', 'agent:nobody'], ['reads', 'everything'], ['writes', 'agent:a:b']]) {
    const report = checkAfter((town, rec) => { rec('nigel')[field].push(scope); });
    assert.deepEqual(rulesRefusing(report, 'nigel'), [RULES.scopes], scope);
  }
});

test('rule 8: writing into another agent\'s notes is refused too', () => {
  const report = checkAfter((town, rec) => { rec('pippa').writes.push('agent:douglas'); });
  assert.deepEqual(rulesRefusing(report, 'pippa'), [RULES.scopes]);
});

test('rule 9: a daily budget with no share above it is refused', () => {
  const report = checkAfter((town, rec) => { rec('nigel').budget_per_day = 2; });
  assert.deepEqual(rulesRefusing(report, 'nigel'), [RULES.budgets]);
  assert.ok(messagesFor(report, 'nigel').includes('no share'));
});

test('rule 9: budgets that fit their district and their town are accepted', () => {
  const report = checkAfter((town, rec) => {
    town.settings.budget_per_day = 10;
    town.districts.find((d) => d.id === 'planning').budget_per_day = 5;
    rec('prudence').budget_per_day = 5;
  });
  assert.equal(report.ok, true);
});

test('rule 9: districts that add up to more than the town are refused for the town itself', () => {
  const report = checkAfter((town) => {
    town.settings.budget_per_day = 5;
    town.districts.find((d) => d.id === 'planning').budget_per_day = 4;
    town.districts.find((d) => d.id === 'code').budget_per_day = 4;
  });
  assert.deepEqual(report.town.map((finding) => finding.rule), [RULES.budgets]);
  assert.equal(report.ok, false);
  const unpaid = checkAfter((town) => { town.districts.find((d) => d.id === 'code').budget_per_day = 4; });
  assert.deepEqual(unpaid.town.map((finding) => finding.rule), [RULES.budgets]);
});

test('rule 10: an instructions file over the size limit is refused', () => {
  const report = checkAfter((town) => { town.settings.limits.instructions_max_bytes = 100; });
  for (const record of report.records) assert.deepEqual(rulesRefusing(report, record.id), [RULES.files]);
  assert.ok(messagesFor(report, 'douglas').includes('over the limit of 100'));
});

test('rule 10: a path that leaves the town is refused without the file being looked at', () => {
  for (const escape of ['../../package.json', '/etc/passwd', 'personas\\douglas.md', 'C:/secrets.md', 'personas/../../x.md']) {
    const report = checkAfter((town, rec) => {
      rec('douglas').persona = escape;
      town.fileSize = () => 10; // even if such a file were there
    });
    assert.deepEqual(rulesRefusing(report, 'douglas'), [RULES.files], escape);
  }
});

test('rule 10: an empty persona file is allowed; a blank face is still a face', () => {
  const report = checkAfter((town) => {
    const real = town.fileSize;
    town.fileSize = (rel) => (rel === 'personas/nigel.md' ? 0 : real(rel));
  });
  assert.equal(report.ok, true);
});

test('rule 11: the lead may not hold the tool that writes files either', () => {
  const report = checkAfter((town, rec) => { rec('douglas').tools.push('write_files'); });
  assert.deepEqual(rulesRefusing(report, 'douglas'), [RULES.lead]);
});

test('rule 11: a specialist may hold the tools the lead may not', () => {
  const report = checkAfter((town, rec) => { rec('prudence').tools.push('run_commands'); });
  assert.equal(report.ok, true);
});

test('rule 12: pausing the only agent for a kind of job is accepted with a warning that names the kinds', () => {
  const report = checkAfter((town, rec) => { rec('nigel').status = 'paused'; rec('nigel').pause_reason = 'budget'; });
  assert.equal(report.ok, true, 'a pause must always be possible: the work waits');
  const said = report.warnings.filter((w) => w.id === 'nigel');
  assert.deepEqual([...new Set(said.map((w) => w.rule))], [RULES.cover]);
  const words = said.map((w) => w.message).join(' | ');
  assert.ok(words.includes('build_slice'));
  assert.ok(words.includes('feasibility'));
  assert.ok(!words.includes('research'), 'research is still done by others');
});

test('rule 3: a paused lead is still the lead: the six are accepted, each with a warning', () => {
  const report = checkAfter((town, rec) => { rec('douglas').status = 'paused'; rec('douglas').pause_reason = 'budget'; });
  assert.equal(report.ok, true);
  const warned = report.warnings.filter((w) => w.rule === RULES.place).map((w) => w.id).sort();
  assert.deepEqual(warned, ['ambrose', 'nigel', 'pippa', 'prudence', 'rupert', 'sterling']);
});

test('rule 7: a hand-over to a draft is accepted with a warning: the draft takes no work yet', () => {
  const report = checkAfter((town, rec) => {
    // Rupert takes over Sterling's work, so the draft leaves nothing uncovered.
    rec('rupert').checks_for.push('risk');
    rec('sterling').status = 'draft';
  });
  assert.equal(report.ok, true, JSON.stringify([report.town, report.records.filter((r) => !r.accepted)]));
  const warned = report.warnings.filter((w) => w.rule === RULES.roads);
  assert.deepEqual(warned.map((w) => w.id), ['douglas'], 'Douglas hands work to Sterling');
  assert.ok(warned[0].message.includes('draft'));
});

test('the sample town as it stands has no warnings', () => {
  assert.deepEqual(checkAfter(() => {}).warnings, []);
});

test('rule 12: a paused agent whose work another active agent also does is accepted', () => {
  const report = checkAfter((town, rec) => {
    rec('rupert').checks_for.push('risk');
    for (const kind of rec('sterling').job_kinds) if (!rec('rupert').job_kinds.includes(kind)) rec('rupert').job_kinds.push(kind);
    rec('sterling').status = 'paused';
    rec('sterling').pause_reason = 'owner';
    // Douglas and Nigel hand work to Sterling; a paused agent still takes it, to wait.
  });
  assert.equal(report.ok, true, JSON.stringify(report.records.filter((r) => !r.accepted)));
});

test('rule 12: a check nobody does at all is refused for the town itself', () => {
  const report = checkAfter((town) => { town.settings.check_subjects.push('taste'); });
  assert.deepEqual(report.town.map((finding) => finding.rule), [RULES.cover]);
  assert.equal(report.accepted, 7);
  assert.equal(report.ok, false);
});

test('rule 12: a check the town does not list is refused', () => {
  const report = checkAfter((town, rec) => { rec('pippa').checks_for.push('taste'); });
  assert.deepEqual(rulesRefusing(report, 'pippa'), [RULES.cover]);
});

test('a retired agent is kept and accepted, and takes no part in the town', () => {
  const report = checkAfter((town, rec) => {
    const old = structuredClone(rec('pippa'));
    Object.assign(old, { id: 'percy', status: 'retired', district: 'harbour', reports_to: 'nobody', hands_to: ['nobody'], skills: ['gone'] });
    town.agents.push({ file: 'percy.json', record: old, error: null });
  });
  assert.equal(report.ok, true);
  assert.equal(report.accepted, 8);
});

test('a draft is checked like any other agent, and does not count as covering work', () => {
  const report = checkAfter((town, rec) => { rec('sterling').status = 'draft'; });
  assert.equal(report.records.every((record) => record.accepted), true);
  assert.deepEqual(report.town.map((finding) => finding.rule), [RULES.cover]);
});
