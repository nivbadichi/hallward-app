import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runRecord, progressLine, summary, snapshotRecord, main } from './measure.mjs';

// The shape of a real non-interactive run, with made-up values.
const STREAM = [
  { type: 'system', subtype: 'init' },
  { type: 'assistant', message: {} },
  { type: 'rate_limit_event', rate_limit_info: { unifiedWindows: { five_hour: { utilization: 0.17, resetsAt: 1798114200 }, seven_day: { utilization: 0.04, resetsAt: 1798232400 } } } },
  { type: 'result', subtype: 'success', is_error: false, num_turns: 3, duration_ms: 1200, total_cost_usd: 0.0197858, usage: { input_tokens: 2, output_tokens: 4, cache_read_input_tokens: 649, cache_creation_input_tokens: 2446 } },
].map((e) => JSON.stringify(e)).join('\n');
const now = () => 1000;

test('a finished run gives one record: turns, time, tokens, cost and both windows', () => {
  const r = runRecord(STREAM, { role: 'FE', unit: 'U-001' }, now);
  assert.deepEqual(r.tokens, { input: 2, output: 4, cacheRead: 649, cacheWrite: 2446 });
  assert.equal(r.turns, 3);
  assert.equal(r.ms, 1200);
  assert.equal(r.ok, true);
  assert.equal(r.role, 'FE');
  assert.equal(r.costUsd, 0.0197858);
  assert.match(r.costIs, /not a charge/);
  assert.deepEqual(r.windows, { fiveHour: { pct: 17, resetsAt: 1798114200 }, sevenDay: { pct: 4, resetsAt: 1798232400 } });
});

test('a run that never finished is recorded as incomplete, not as a free run', () => {
  const r = runRecord('{"type":"assistant"}\nnot json\n', {}, now);
  assert.equal(r.complete, false);
  assert.equal(r.costUsd, undefined);
  assert.match(progressLine(r), /^- עלות לא ידועה/);
});

test('a missing cost or window is null, never zero', () => {
  const r = runRecord(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 1, usage: {} }), {}, now);
  assert.equal(r.costUsd, null);
  assert.deepEqual(r.windows, { fiveHour: null, sevenDay: null });
  assert.match(progressLine(r), /ללא נתון/);
  assert.match(progressLine(r), /לא ידוע/);
});

test('the progress line starts with a Hebrew word and says the cost is not a charge', () => {
  const line = progressLine(runRecord(STREAM, {}, now));
  assert.match(line, /^- עלות 0\.02 דולר \(הערכה של Claude לפי מחירון, לא חיוב במנוי\), מספר תורות 3, חלון חמש שעות 17%, חלון שבועי 4%$/);
  assert.ok(!/[!\u2014]/.test(line));
});

test('the summary adds runs per role and keeps the last snapshot', async () => {
  const a = runRecord(STREAM, { role: 'FE' }, now);
  const b = runRecord(STREAM, { role: 'FE' }, now);
  const c = runRecord(STREAM, { role: 'QA' }, now);
  const snap = await snapshotRecord({ probe: async () => ({ session: { pct: 8, resetsAt: 1 }, week: { pct: 3, resetsAt: 2 } }), now });
  const s = summary([a, b, c, snap, runRecord('', {}, now)]);
  assert.equal(s.runs, 3);
  assert.equal(s.incomplete, 1);
  assert.equal(s.byRole.FE.runs, 2);
  assert.equal(s.byRole.FE.turns, 6);
  assert.equal(s.byRole.FE.output, 8);
  assert.equal(s.lastSnapshot.sevenDay.pct, 3);
});

test('a snapshot with no reading says unknown and does not stop anything', async () => {
  const snap = await snapshotRecord({ probe: async () => null, now });
  assert.equal(snap.known, false);
  assert.match(snap.note, /never a reason to stop/);
});

test('the command appends one line per run to the file and exits 1 for an unfinished run', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'measure-'));
  try {
    const input = path.join(dir, 'run.jsonl');
    const out = path.join(dir, 'sub', 'measurements.jsonl');
    fs.writeFileSync(input, STREAM);
    const said = [];
    assert.equal(await main(['run', input, '--role', 'FE', '--out', out], (l) => said.push(l)), 0);
    assert.equal(await main(['run', input, '--role', 'QA', '--out', out], (l) => said.push(l)), 0);
    assert.equal(fs.readFileSync(out, 'utf8').trim().split('\n').length, 2);
    fs.writeFileSync(input, '{"type":"assistant"}');
    assert.equal(await main(['run', input, '--out', out], (l) => said.push(l)), 1);
    assert.equal(await main(['summary', out], (l) => said.push(l)), 0);
    fs.appendFileSync(out, JSON.stringify({ kind: 'snapshot', at: 1, known: false }) + '\n');
    const lines = [];
    assert.equal(await main(['line', out], (l) => lines.push(l)), 0);
    assert.match(lines[0], /^- עלות לא ידועה/);
    fs.writeFileSync(input, JSON.stringify({ kind: 'snapshot', at: 1 }));
    assert.equal(await main(['line', input], () => {}), 1);
    assert.equal(await main(['nonsense'], (l) => said.push(l)), 2);
    assert.equal(await main(['run'], (l) => said.push(l)), 2);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
