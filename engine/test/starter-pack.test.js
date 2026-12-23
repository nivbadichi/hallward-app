'use strict';
// The starter pack (docs/adr/0046): the gear, the safe settings and the starter jobs are read from
// the town and the engine's own table, never made up, and they only ever grow.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { starterOf, gearOf, defaultsOf, daysStood, STARTER_JOBS, SENTENCE_MAX } = require('../src/starter-pack');
const { levelOf, NEVER_KINDS } = require('../src/job-kinds');

const SAMPLE = path.join(__dirname, '..', 'sample-town');
const sampleRecords = () => fs.readdirSync(path.join(SAMPLE, 'agents')).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(SAMPLE, 'agents', f), 'utf8')));
const sampleSettings = () => JSON.parse(fs.readFileSync(path.join(SAMPLE, 'town.json'), 'utf8'));

const SKILLS = ['weekly-plan', 'semester-planner', 'deadline-radar', 'inbox-triage', 'a-fifth'];

test('gear: the first two skills are in hand, the next two are locked with how far they have come', () => {
  const slots = gearOf(SKILLS, 1, 2);
  assert.deepEqual(slots, [
    { skill: 'weekly-plan', state: 'hand' },
    { skill: 'semester-planner', state: 'hand' },
    { skill: 'deadline-radar', state: 'locked', rule: 'jobs', need: 3, have: 1 },
    { skill: 'inbox-triage', state: 'locked', rule: 'days', need: 7, have: 2 },
  ]);
  assert.equal(slots.length, 4, 'a fifth skill has no slot');
});

test('gear: three finished jobs open the third slot, a week opens the fourth, and each opens only its own', () => {
  assert.equal(gearOf(SKILLS, 3, 0)[2].state, 'open');
  assert.equal(gearOf(SKILLS, 3, 0)[3].state, 'locked');
  assert.equal(gearOf(SKILLS, 0, 7)[2].state, 'locked');
  assert.equal(gearOf(SKILLS, 0, 7)[3].state, 'open');
  // Progress never reads past what the slot needs.
  assert.equal(gearOf(SKILLS, 40, 90)[2].have, 3);
  assert.equal(gearOf(SKILLS, 40, 90)[3].have, 7);
});

test('gear: more jobs or more days never close a slot that was open', () => {
  for (let jobs = 0; jobs < 8; jobs += 1) {
    for (let days = 0; days < 12; days += 1) {
      const now = gearOf(SKILLS, jobs, days);
      const later = gearOf(SKILLS, jobs + 1, days + 1);
      now.forEach((slot, i) => { if (slot.state !== 'locked') assert.notEqual(later[i].state, 'locked'); });
    }
  }
});

test('gear: an agent with fewer than four skills has fewer slots, and no skill is made up', () => {
  assert.deepEqual(gearOf(['one'], 0, 0), [{ skill: 'one', state: 'hand' }]);
  assert.equal(gearOf(['a', 'b', 'c'], 0, 0).length, 3);
  assert.deepEqual(gearOf([], 5, 5), []);
  assert.deepEqual(gearOf(undefined, 5, 5), []);
  assert.deepEqual(gearOf([1, '', null, 'real'], 0, 0), [{ skill: 'real', state: 'hand' }]);
});

test('gear: a day count the town cannot give leaves that slot locked with no progress, not zero', () => {
  const slot = gearOf(SKILLS, 0, null)[3];
  assert.equal(slot.state, 'locked');
  assert.equal(slot.have, null);
});

test('days: whole days since the town\'s first change; nothing when there is none or it cannot be read', () => {
  const now = new Date('2026-12-13T12:00:00.000Z');
  assert.equal(daysStood('2026-12-13T11:00:00.000Z', now), 0);
  assert.equal(daysStood('2026-12-12T11:00:00.000Z', now), 1);
  assert.equal(daysStood('2026-12-06T11:59:00.000Z', now), 7);
  assert.equal(daysStood(null, now), null);
  assert.equal(daysStood('not a time', now), null);
  assert.equal(daysStood('2026-12-12T11:00:00.000Z', null), null);
  assert.equal(daysStood('2027-01-01T00:00:00.000Z', now), 0, 'a clock set back never gives a negative day');
});

test('defaults: every row is held by the town, and the words follow the engine\'s own table', () => {
  assert.equal(levelOf('send_or_post'), 'ask');
  assert.ok(NEVER_KINDS.includes('delete') && NEVER_KINDS.includes('move_money'));
  // On a key the dollars show; on the owner's own plan (the default) the setting that holds is where HallWard pauses (ADR-0050).
  assert.deepEqual(defaultsOf({ budget_per_day: 3 })[0], { key: 'limit', label: 'Pause line', value: '90% of your Claude limits', lamp: 'on' });
  assert.deepEqual(defaultsOf({ billing_mode: 'plan', usage_guard: { pause_pct: 75 } })[0].value, '75% of your Claude limits');
  const rows = defaultsOf({ billing_mode: 'key', budget_per_day: 3 });
  assert.deepEqual(rows, [
    { key: 'limit', label: 'Daily limit', value: '$3.00 a day', lamp: 'on' },
    { key: 'send', label: 'Sending and posting', value: 'Ask first', lamp: 'yes' },
    { key: 'delete', label: 'Deleting', value: 'Never', lamp: 'on' },
    { key: 'money', label: 'Moving money', value: 'Never', lamp: 'on' },
  ]);
});

test('defaults: a limit the town never set says so, and a limit it set is shown as it is', () => {
  const key = (extra) => ({ billing_mode: 'key', ...extra });
  assert.deepEqual(defaultsOf({ ...sampleSettings(), billing_mode: 'key' })[0], { key: 'limit', label: 'Daily limit', value: 'Not set', lamp: 'yes' });
  assert.equal(defaultsOf(key({ budget_per_day: 4.5 }))[0].value, '$4.50 a day');
  assert.equal(defaultsOf(key({ budget_per_day: 0 }))[0].value, 'Not set');
  assert.equal(defaultsOf(null)[0].value, '90% of your Claude limits', 'a town with no settings is on a plan');
});

test('defaults: no row for a setting the town does not hold (folders to read, quiet hours)', () => {
  const text = JSON.stringify(defaultsOf({ budget_per_day: 3 })).toLowerCase();
  assert.ok(!text.includes('folder') && !text.includes('quiet'));
});

test('starter jobs: one per agent of the sample town, short, safe and written without "we", "our" or "us"', () => {
  const ids = sampleRecords().map((r) => r.id).sort();
  assert.deepEqual(STARTER_JOBS.map((j) => j.agent).sort(), ids);
  for (const j of STARTER_JOBS) {
    assert.ok(j.sentence.length > 0 && j.sentence.length <= SENTENCE_MAX, j.agent);
    for (const text of [j.title, j.line, j.sentence]) assert.ok(!/\b(we|our|us)\b/i.test(text), `${j.agent}: ${text}`);
    // Handed to the lead as words, never as a send, a post or a publish (that kind of job needs a yes).
    assert.ok(!/\b(send|post|publish)\b/i.test(j.sentence), `${j.agent}: ${j.sentence}`);
  }
});

test('the starter read over the sample town: each agent\'s gear is its own first four skills', () => {
  const records = sampleRecords();
  const out = starterOf({ records, jobs: [], settings: sampleSettings(), firstChangeAt: null, now: new Date('2026-12-13T12:00:00Z') });
  assert.equal(out.days, null);
  assert.equal(out.agents.length, 7);
  for (const r of records) {
    const mine = out.agents.find((a) => a.id === r.id).gear.map((g) => g.skill);
    assert.deepEqual(mine, r.skills.slice(0, 4), r.id);
  }
  assert.equal(out.jobs.length, 7);
});

test('the starter read counts only finished jobs of the agent, and only starter jobs of agents the town has', () => {
  const records = sampleRecords().filter((r) => r.id !== 'rupert');
  const jobs = [
    { agent: 'prudence', status: 'done' }, { agent: 'prudence', status: 'done' }, { agent: 'prudence', status: 'queued' },
    { agent: 'prudence', status: 'failed' }, { agent: 'nigel', status: 'done' },
  ];
  const out = starterOf({ records, jobs, settings: { budget_per_day: 3 }, firstChangeAt: '2026-12-10T12:00:00.000Z', now: new Date('2026-12-13T12:00:00Z') });
  assert.equal(out.days, 3);
  assert.equal(out.agents.find((a) => a.id === 'prudence').gear[2].have, 2);
  assert.equal(out.agents.find((a) => a.id === 'nigel').gear[2].have, 1);
  assert.equal(out.agents.find((a) => a.id === 'prudence').gear[3].have, 3);
  assert.ok(!out.jobs.some((j) => j.agent === 'rupert'), 'no starter job for an agent the town does not have');
  assert.equal(out.jobs.length, 6);
});
