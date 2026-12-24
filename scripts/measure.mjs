#!/usr/bin/env node
// The measurement tools of week 0 (pilot plan, prerequisite 6). No dependencies; nothing is sent anywhere.
//
//   node scripts/measure.mjs run <file|-> [--role FE] [--unit U-001] [--project p1] [--out file.jsonl]
//       One record for one non-interactive run, from its `--output-format stream-json` output:
//       turns, time, tokens, the cost Claude reports, and the two usage windows as the run saw them.
//   node scripts/measure.mjs snapshot [--out file.jsonl]
//       The weekly picture: both usage windows read from Claude itself (`claude -p /usage`, no model turn).
//   node scripts/measure.mjs line <file|->
//       The cost field of a progress-log entry (templates/progress-log.md), in Hebrew, from a run record.
//   node scripts/measure.mjs summary <file.jsonl>
//       Runs, turns, tokens and reported cost per role, and the last snapshot.
//
// On a Claude plan the reported cost is an estimate at list prices, not a charge: every output says so.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const pct = (u) => (typeof u === 'number' ? Math.round(u * 1000) / 10 : null);

export function runRecord(streamText, meta = {}, now = () => Date.now()) {
  let result = null;
  let limits = null;
  let turns = 0;
  for (const line of String(streamText).split(/\r?\n/)) {
    if (!line.trim()) continue;
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (e.type === 'result') result = e;
    if (e.type === 'rate_limit_event') limits = e.rate_limit_info?.unifiedWindows || limits;
    if (e.type === 'assistant') turns += 1;
  }
  if (!result) return { kind: 'run', at: now(), ...meta, complete: false, note: 'no result line in the output: the run did not finish' };
  const u = result.usage || {};
  const win = (k) => (limits?.[k] ? { pct: pct(limits[k].utilization), resetsAt: limits[k].resetsAt ?? null } : null);
  return {
    kind: 'run',
    at: now(),
    ...meta,
    complete: true,
    ok: result.is_error === false && result.subtype === 'success',
    turns: typeof result.num_turns === 'number' ? result.num_turns : turns,
    ms: result.duration_ms ?? null,
    tokens: {
      input: u.input_tokens ?? 0,
      output: u.output_tokens ?? 0,
      cacheRead: u.cache_read_input_tokens ?? 0,
      cacheWrite: u.cache_creation_input_tokens ?? 0,
    },
    costUsd: typeof result.total_cost_usd === 'number' ? result.total_cost_usd : null,
    costIs: 'estimate at list prices, not a charge on a Claude plan',
    windows: { fiveHour: win('five_hour'), sevenDay: win('seven_day') },
  };
}

export function progressLine(rec) {
  if (!rec.complete) return '- עלות לא ידועה: הריצה לא הסתיימה ולא נרשמה תוצאה';
  const cost = rec.costUsd == null ? 'ללא נתון' : `${rec.costUsd.toFixed(2)} דולר`;
  const w = rec.windows || {};
  const at = (x) => (x && x.pct != null ? `${x.pct}%` : 'לא ידוע');
  return `- עלות ${cost} (הערכה של Claude לפי מחירון, לא חיוב במנוי), מספר תורות ${rec.turns}, חלון חמש שעות ${at(w.fiveHour)}, חלון שבועי ${at(w.sevenDay)}`;
}

export function summary(records) {
  const runs = records.filter((r) => r.kind === 'run' && r.complete);
  const by = {};
  for (const r of runs) {
    const k = r.role || 'unlabelled';
    by[k] ||= { runs: 0, turns: 0, output: 0, input: 0, costUsd: 0 };
    by[k].runs += 1;
    by[k].turns += r.turns;
    by[k].input += r.tokens.input + r.tokens.cacheRead + r.tokens.cacheWrite;
    by[k].output += r.tokens.output;
    by[k].costUsd += r.costUsd || 0;
  }
  const snaps = records.filter((r) => r.kind === 'snapshot');
  return { runs: runs.length, incomplete: records.filter((r) => r.kind === 'run' && !r.complete).length, byRole: by, lastSnapshot: snaps.at(-1) || null, costIs: 'estimate at list prices, not a charge on a Claude plan' };
}

export async function snapshotRecord({ probe, now = () => Date.now() }) {
  const got = await probe();
  if (!got) return { kind: 'snapshot', at: now(), known: false, note: 'Claude gave no reading: unknown, never a reason to stop work' };
  return { kind: 'snapshot', at: now(), known: true, fiveHour: got.session, sevenDay: got.week };
}

function readInput(file) { return file === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(file, 'utf8'); }
function append(out, rec) { fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.appendFileSync(out, JSON.stringify(rec) + '\n'); }
function flags(args) {
  const f = {}; const rest = [];
  for (let i = 0; i < args.length; i++) { if (args[i].startsWith('--')) f[args[i].slice(2)] = args[++i]; else rest.push(args[i]); }
  return { f, rest };
}

export async function main(argv, out = console.log) {
  const [cmd, ...args] = argv;
  const { f, rest } = flags(args);
  if (cmd === 'run') {
    if (!rest[0]) { out('run needs a file, or - for the standard input'); return 2; }
    const meta = {}; for (const k of ['role', 'unit', 'project']) if (f[k]) meta[k] = f[k];
    const rec = runRecord(readInput(rest[0]), meta);
    if (f.out) append(f.out, rec);
    out(JSON.stringify(rec));
    return rec.complete ? 0 : 1;
  }
  if (cmd === 'snapshot') {
    const { probeUsage } = await import(pathToFileURL(path.resolve(import.meta.dirname, '../engine/src/usage-probe.js')).href);
    const bin = process.env.CLAUDE_BIN || 'claude';
    const rec = await snapshotRecord({ probe: () => probeUsage({ bin, cwd: process.cwd() }) });
    if (f.out) append(f.out, rec);
    out(JSON.stringify(rec));
    return 0;
  }
  if (cmd === 'line') {
    if (!rest[0]) { out('line needs a run record file, or -'); return 2; }
    const runs = readInput(rest[0]).split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.kind === 'run');
    if (!runs.length) { out('no run record in the input'); return 1; }
    out(progressLine(runs.at(-1)));
    return 0;
  }
  if (cmd === 'summary') {
    if (!rest[0]) { out('summary needs a records file'); return 2; }
    const recs = fs.readFileSync(rest[0], 'utf8').split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
    out(JSON.stringify(summary(recs), null, 2));
    return 0;
  }
  out('use: run | snapshot | line | summary (see the top of scripts/measure.mjs)');
  return 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  main(process.argv.slice(2)).then((c) => process.exit(c));
}
