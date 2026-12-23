'use strict';
// The HallWard command.
//
// Looking, which changes nothing:
//   hallward check <town>                      one line per agent record: accepted, or refused with the rule
//   hallward changes <town>                    the change log, oldest first
//   hallward versions <town> <id>              the versions of an agent the town keeps
// Making the agent files:
//   hallward compile <town> --out <folder>
// Managing the town. Each is one all-or-nothing operation: check, write, compile, one line in the
// change log. Each needs --out <folder>, where the agent files go:
//   add, activate, edit, pause, resume, move, clone, retire, bring-back, rollback, budget, road,
//   freeze, open                               (the full forms are in USAGE below)
// After a run that was cut short:
//   hallward recover <town>
// The town's data (a private folder, named with --data or the setting HALLWARD_DATA):
//   hallward trigger <town> add|pause|resume|close ...   the rules that turn an event into a job
//   hallward event <town> <source> <type> --key <key>     takes one event; its jobs are made and wait
//   hallward triggers|events|jobs <town>                  looking
//   hallward wake <town>                                  one waking: the town works until nothing is active, then is dormant
//
// Only `start` and `wake` with --body claude start Claude; nothing else starts any program.
// Whoever runs this command is the owner.
// Every command ends with 0 when done, 1 when refused, 2 when misused.

const fs = require('node:fs');
const { loadTown } = require('../src/town');
const { checkTown } = require('../src/checker');
const { compileTown } = require('../src/compiler');
const { outFolderProblem, planAgentFiles, applyPlan } = require('../src/agent-files');
const { operate, readChanges, keptVersions } = require('../src/operations');
const { recover, isInterrupted } = require('../src/transaction');
const { dataFolderFrom, dataFolderProblem, openData, withTownHeld, ENV_NAME } = require('../src/data-folder');
const { takeEvent, createEvents } = require('../src/events');
const { createQueue } = require('../src/jobs');
const { levelOf } = require('../src/job-kinds');
const { createRuns, LEDGER_WORDS } = require('../src/runs');
const { startNext, startJob } = require('../src/worker');
const { standIn } = require('../src/stand-in');
const { lookAfter } = require('../src/watchdog');
const { supervise, openQuestions } = require('../src/supervisor');
const { answerQuestion } = require('../src/questions');
const { post, letterboxProblem } = require('../src/letterbox');
const { stayAwake, awakeState } = require('../src/awake');
const { createClaudeBody, wallProblem, gateProblem } = require('../src/body-claude');
const { makeKey, backUp, lookAtCopy, bringBack } = require('../src/backup');
const { createArchive, OWNER } = require('../src/archive');
const { seed, SOURCE_PREFIX } = require('../src/seed');

const USAGE = [
  'Usage: hallward check <town folder>',
  '       hallward compile <town folder> --out <folder>',
  '       hallward changes <town folder>',
  '       hallward versions <town folder> <id>',
  '       hallward triggers <town folder>',
  `The town's data is in a private folder, named with --data <folder> or the setting ${ENV_NAME}:`,
  '       hallward recover <town folder>',
  '       hallward event <town> <source> <type> --key <the source\'s own name for it> [--payload <file.json>]',
  '       hallward events <town folder>',
  '       hallward jobs <town folder>',
  '       hallward runs <town folder>',
  'Starting a job. A stand-in plays the agent unless you name the real body:',
  '       hallward start <town> <job number>     you start this one job yourself, even in a frozen town',
  '       hallward start <town> <job number> --body claude --work <folder> --run-as <user number>:<group number> [--run-home <folder>] [--claude <command>] [--gate <address of the gatekeeper>]',
  '                                              the same, done by real Claude: the one command that can start it',
  '       hallward start <town> <job number> --body claude --work <folder> --run-as-from <first user number> --gate <address of the gatekeeper>',
  '                                              the same, with a user of its own for every project: one project cannot read the folder of another',
  '       hallward work <town folder>            the town does what is due, one job after another; never when frozen',
  '       hallward wake <town folder> [--to <letterbox folder>] [--body claude ... as for start, without a job number]',
  '                                              one waking: the town does what may start, waits only for a job with a known moment, and then is dormant; run it when something arrived. Never when frozen',
  '       hallward awake <town folder>           looking: is the town awake or dormant now',
  '       hallward watch <town folder>           one look for work a stopped worker left behind; it is put back, nothing is started',
  '       hallward supervise <town folder>       one look for stuck work: a silent job is taken away, a given-up or late job is reported once; nothing is started',
  '       hallward questions <town folder>       the questions that wait for you',
  '       hallward answer <town> <number> <answer>   you answer one question; a job that waited on your yes goes on, and no other',
  '       hallward post <town> --to <letterbox folder>   one look: every new word for you (a question, a reminder, a purse warning, a job given up) becomes one small file there, once; nothing is sent',
  'What the town remembers. A place is owner, town, district:<id>, agent:<id> or project:<name>:',
  '       hallward note <town> <place> --text "<what to remember>"       you add a note',
  '       hallward standing <town> <place> --text "<the short note>"     you set the one short note every reader of that place is always handed',
  '       hallward notes <town> [--scope <place>] [--search "<words>"]   look through the notes, the archived ones too',
  '       hallward tidy <town> [--keep <number>]                         the oldest notes of each place move to the archive; nothing is deleted',
  'Bringing notes in from an older memory. The list is a JSON file of { file, scope, standing, leave_out }:',
  '       hallward seed-look <town> --from <list> --source <folder>      shows what would be kept, private parts left out; writes nothing',
  '       hallward seed <town> --from <list> --source <folder>           brings them in, all or nothing; each note says where it came from',
  '       hallward seed-back <town> [--file <file>]                      takes back what was brought in (one file, or all): it moves to the archive',
  'A sealed copy of the data of the town, kept in a second place, and bringing one back:',
  '       hallward backup-key <file>                                     makes the key that seals the copies; keep it apart from them, and never lose it',
  '       hallward backup <town> --to <folder> --seal <key file>         one whole, sealed copy of the data, under a new name each time',
  '       hallward backup-look <copy> --seal <key file>                  opens a copy and says what is in it; brings nothing back',
  '       hallward restore <town> --from <copy> --seal <key file>        brings a copy back, only into a data folder that holds nothing yet',
  'Managing the town (each needs the data folder, and --out <folder>, where the agent files go):',
  '       hallward trigger <town> add <id> --on <source>/<type> --kind <job kind> --agent <id> | --district <id>',
  '                        [--pass <name,name>] [--priority <1 to 9>] [--due <minutes>]',
  '       hallward trigger <town> pause|resume|close <id>',
  '       hallward add <town> <id> [--from <file.json>] [--set field=value]... [--persona <file>] [--instructions <file>]',
  '       hallward activate <town> <id>',
  '       hallward edit <town> <id> [--set field=value]... [--persona <file>] [--instructions <file>]',
  '       hallward pause <town> <id>',
  '       hallward resume <town> <id>',
  '       hallward move <town> <id> --district <district>',
  '       hallward move <town> <id> --host <machine>',
  '       hallward clone <town> <id> <new id> [--name <name>]',
  '       hallward retire <town> <id>',
  '       hallward bring-back <town> <id>',
  '       hallward rollback <town> <id> --to <version>',
  '       hallward budget <town> agent <id> <amount|none>',
  '       hallward budget <town> district <id> <amount|none>',
  '       hallward budget <town> town <amount|none>',
  '       hallward budget <town> run <amount>     (the most one run may cost, for a town paid for by a key)',
  '       hallward budget <town> mode <plan|key>  (paid for by your own Claude plan, or by a key)',
  '       hallward budget <town> usage <percent>  (pause new work at this share of your Claude limits, 50 to 95)',
  '       hallward road <town> open|close <from district> <to district>',
  '       hallward quiet <town> <from HH:MM> <to HH:MM> [--zone <time zone>]   or: quiet <town> none',
  '       hallward freeze <town>',
  '       hallward open <town>',
].join('\n');

const INTERRUPTED = 'An operation on this town was cut short. Put the town back first: hallward recover <town folder>';

function formatReport(town, report) {
  const lines = [`Town: ${town.settings.name} (${report.records.length} agent records)`];
  const width = Math.max(4, ...report.records.map((r) => r.id.length));
  for (const record of report.records) {
    if (record.accepted) { lines.push(`  accepted  ${record.id}`); continue; }
    record.refusals.forEach((refusal, n) => {
      const head = n === 0 ? `  refused   ${record.id.padEnd(width)}` : ' '.repeat(12 + width);
      lines.push(`${head}  ${refusal.rule}: ${refusal.message}`);
    });
  }
  for (const finding of report.town) lines.push(`  refused   the town itself  ${finding.rule}: ${finding.message}`);
  for (const warning of report.warnings || []) lines.push(`  warning   ${warning.id.padEnd(width)}  ${warning.rule}: ${warning.message}`);
  lines.push(`${report.accepted} accepted, ${report.refused} refused`);
  if (!report.ok && report.refused === 0) {
    lines.push(report.records.length === 0
      ? 'The town has no agent records.'
      : 'The town itself is refused, so nothing may be built on it.');
  }
  return lines.join('\n');
}

function formatCompile(town, result, plan) {
  const lines = [`Town: ${town.settings.name} (${result.report.records.length} agent records)`];
  const state = new Map([
    ...plan.written.map((name) => [name, 'written  ']),
    ...plan.unchanged.map((name) => [name, 'unchanged']),
  ]);
  for (const file of result.files) lines.push(`  ${state.get(file.name)}  ${file.name}`);
  for (const agent of result.skipped) lines.push(`  no file    ${agent.id} is ${agent.status}`);
  for (const name of plan.removed) lines.push(`  removed    ${name} (its agent is no longer active)`);
  lines.push(`${result.files.length} agent files: ${plan.written.length} written, ${plan.unchanged.length} unchanged. `
    + `${result.skipped.length} agents without a file. ${plan.removed.length} old files removed.`);
  return lines.join('\n');
}

// One line of the change log, for a person.
function formatChange(line) {
  const short = (value) => (typeof value === 'string' ? value : JSON.stringify(value));
  const parts = [];
  if (line.before === null) parts.push('new');
  else {
    for (const name of new Set([...Object.keys(line.before || {}), ...Object.keys(line.after || {})])) {
      const was = Object.hasOwn(line.before || {}, name) ? short(line.before[name]) : 'nothing';
      const is = Object.hasOwn(line.after || {}, name) ? short(line.after[name]) : 'nothing';
      parts.push(`${name}: ${was} -> ${is}`);
    }
  }
  const who = line.who === 'engine' ? `the engine (${line.why})` : `the ${line.who}`;
  const also = line.also ? ` Also changed: ${line.also.map((c) => c.target).join(', ')}.` : '';
  return `#${line.seq}  ${line.at}  ${who}  ${line.operation}  ${line.target}  ${parts.join('; ')}.${also}`;
}

function formatOperation(result) {
  if (!result.ok) {
    const lines = ['Refused. Nothing was changed.'];
    if (result.report) lines.push(formatReport(result.town, result.report));
    for (const refusal of result.refused) lines.push(`  ${refusal.rule}: ${refusal.message}`);
    return lines.join('\n');
  }
  const lines = [result.said];
  for (const v of result.versions) {
    lines.push(v.from === null ? `  version    ${v.id} starts at version ${v.to}` : `  version    ${v.id} ${v.from} -> ${v.to}`);
  }
  for (const warning of result.warnings) lines.push(`  warning    ${warning}`);
  for (const name of result.plan.written) lines.push(`  written    ${name}`);
  for (const name of result.plan.removed) lines.push(`  removed    ${name} (its agent is no longer active)`);
  lines.push(`  change log line ${result.line.seq}: ${formatChange(result.line)}`);
  return lines.join('\n');
}

// One trigger, for a person.
function formatTrigger(t) {
  if (t === null || typeof t !== 'object') return '  (a trigger that cannot be read)';
  const whom = t.agent !== null && t.agent !== undefined ? t.agent : `the district ${t.district}`;
  return `  ${String(t.status).padEnd(7)} ${t.id}: an event ${t.source}/${t.type} makes a job ${t.kind} for ${whom}`;
}

const when = (ms) => new Date(ms).toISOString();

// Takes one event into the town and says what it made. Nothing is started: jobs wait.
function event(dir, data, [source, type], flags, at) {
  if (flags.key === undefined) { console.error(`event needs --key: the source's own name for what happened, so a repeat is recognised.\n${USAGE}`); return 2; }
  let payload = {};
  if (flags.payload !== undefined) {
    try {
      payload = JSON.parse(fs.readFileSync(flags.payload, 'utf8').replace(/^﻿/, ''));
    } catch (error) {
      console.error(`--payload "${flags.payload}" cannot be read (${error.code || error.message}).\n${USAGE}`);
      return 2;
    }
  }
  const result = takeEvent({ townDir: dir, dataDir: data, event: { source, type, key: flags.key, payload }, now: at });
  if (!result.ok) {
    console.log('Refused. Nothing was stored, so the same event can be brought again.');
    if (result.report) console.log(formatReport(result.town, result.report));
    for (const refusal of result.refused) console.log(`  ${refusal.rule}: ${refusal.message}`);
    return 1;
  }
  if (!result.created) {
    console.log(`Event ${result.eventId} was already taken (${source}/${type}, key ${flags.key}). Nothing new was made.`);
    return 0;
  }
  console.log(`Event ${result.eventId} is stored (${source}/${type}, key ${flags.key}).`);
  for (const job of result.jobs) {
    console.log(`  job ${job.id}    ${job.kind} for ${job.agent}, level ${job.level}, by the trigger ${job.trigger}${job.waits ? ' (the agent is paused, so it waits)' : ''}`);
  }
  for (const skip of result.skipped) console.log(`  no job    trigger ${skip.trigger}: ${skip.why}`);
  if (!result.jobs.length && !result.skipped.length) console.log('  no trigger answers this kind of event');
  console.log(`${result.jobs.length} job(s) made. Nothing is started: jobs wait in the queue.`);
  return 0;
}

function listEvents(data) {
  const db = openData(data);
  try {
    const events = createEvents(db).recent(50).reverse();
    console.log(events.length
      ? events.map((e) => `#${e.id}  ${when(e.ts)}  ${e.source}/${e.type}  key ${e.key}`).join('\n')
      : 'No event has been taken yet.');
  } finally { db.close(); }
  return 0;
}

function listJobs(data) {
  const db = openData(data);
  try {
    const jobs = createQueue(db).list();
    // The level is read from the engine's table here and now; it is not a stored value.
    const level = (kind) => { try { return levelOf(kind); } catch { return 'not a job kind'; } };
    console.log(jobs.length
      ? jobs.map((j) => `#${j.id}  ${j.status.padEnd(8)}  ${j.kind} for ${j.agent}${j.agent_version ? ` at version ${j.agent_version}` : ''}, level ${level(j.kind)}, priority ${j.priority}${j.trigger ? `, by the trigger ${j.trigger}` : ''}${j.event_id ? `, from event ${j.event_id}` : ''}`).join('\n')
      : 'No job has been made yet.');
  } finally { db.close(); }
  return 0;
}

// What one attempt to start a job came to, for a person. Until slice 3c the only body there is
// is the stand-in: no Claude and no other program is started.
function sayAttempt(result, by = 'the stand-in agent') {
  if (!result.ok) {
    console.log('Refused. Nothing was started.');
    if (result.report) console.log(formatReport(result.town, result.report));
    for (const refusal of result.refused) console.log(`  ${refusal.rule}: ${refusal.message}`);
    return 1;
  }
  for (const h of result.held) {
    console.log(`  ${h.hold === 'budget' ? 'waits for money' : h.hold === 'waits' ? 'waits' : h.hold === 'yes' ? 'waits for your yes' : 'cannot run'}  job ${h.job} (${h.kind} for ${h.agent}): ${h.reason}`);
  }
  const s = result.started;
  if (result.full) console.log(`  waits  ${result.full}.`);
  if (!s) { console.log('No job was started.'); return 0; }
  console.log(`Job ${s.job} (${s.kind}) was done by ${by} as ${s.agent} at version ${s.version}, level ${s.level}, with the tools: ${s.tools.join(', ') || 'none'}.`);
  console.log(`  run ${s.run}: ${LEDGER_WORDS[s.outcome]}${s.lost ? ', but the report came too late and was not used' : ''}. The job is now ${s.jobNow || 'as it was'}. Cost: ${s.cost === null ? 'not reported' : s.cost}.`);
  for (const h of result.handed || []) console.log(`  handed on   ${h.kind} to ${h.to} (job ${h.job})`);
  for (const n of result.noted || []) console.log(`  remembered  a ${n.standing ? 'standing note' : 'note'} in ${n.scope} (note ${n.id})`);
  for (const n of result.refusedNotes || []) console.log(`  not kept    a note${n.scope ? ` for ${n.scope}` : ''}: ${n.reason}`);
  for (const r of result.refusedHandOvers || []) {
    console.log(`  not handed  ${r.what}: ${r.reason}${r.leadJob ? `. It went to the lead to sort out (job ${r.leadJob})` : r.asked ? '. It is now a question for you' : ''}`);
  }
  return 0;
}

// The town doing what is due, one job after another, until nothing more may start.
async function work(dir, data, at) {
  let started = 0;
  for (let n = 0; n < 50; n += 1) {
    const result = await startNext({ townDir: dir, dataDir: data, body: standIn(), now: at });
    const code = sayAttempt(result);
    if (code !== 0) return code;
    if (!result.started) break;
    started += 1;
  }
  console.log(`${started} job(s) started.`);
  return 0;
}

// One waking (docs/adr/0036): the town does what may start, waits only for a job with a known
// moment, and then goes dormant. Run when something arrived; a second call while the town is
// awake only leaves a knock for the waker that is at work.
async function wake(dir, data, body, boxDir, { clock, sleep }) {
  let last = null;
  const say = (e) => {
    if (e.what === 'woke') console.log(e.tookOver ? 'The town woke. The waker before this one had stopped without letting go; what it left is put back.' : 'The town woke.');
    else if (e.what === 'looked') {
      const s = e.seen;
      if (s.requeued || s.dead || s.closed || s.stuck.length || s.gaveUp.length || s.late.length || s.told.length || s.questions.length || s.reminded.length) saySupervised(s);
    } else if (e.what === 'attempt') {
      if (e.result.started) sayAttempt(e.result, body.label);
      else last = e.result;
    } else if (e.what === 'posted') {
      if (e.done.posted.length) console.log(`${e.done.posted.length} letter(s) for you were put in the letterbox.`);
    } else if (e.what === 'waits') console.log(`Awake and waiting until ${new Date(e.until).toISOString()}: ${e.why}.`);
  };
  const done = await stayAwake({ townDir: dir, dataDir: data, body, boxDir, clock, sleep, say });
  if (!done.ok) return sayAttempt(done);
  if (done.already) { console.log(`The town is already awake (since ${new Date(done.since).toISOString()}). It was told that something arrived; nothing more is needed.`); return 0; }
  if (done.lost) { console.log('Another waker took over this town; this one stopped.'); return 0; }
  for (const h of (last && last.held) || []) {
    console.log(`  ${h.hold === 'budget' ? 'waits for money' : h.hold === 'waits' ? 'waits' : h.hold === 'yes' ? 'waits for your yes' : 'cannot run'}  job ${h.job} (${h.kind} for ${h.agent}): ${h.reason}`);
  }
  if (last && last.full) console.log(`  waits  ${last.full}.`);
  console.log(`The town is dormant again. ${done.started} job(s) were started in this waking.`);
  return 0;
}

// The ledger: every attempt at a job and how it ended. Looking only.
function saySupervised(seen) {
  if (!seen.ok) { for (const refusal of seen.refused) console.log(`  ${refusal.rule}: ${refusal.message}`); return 1; }
  if (seen.requeued || seen.dead || seen.closed) {
    console.log(`A worker stopped in the middle: ${seen.requeued} job(s) put back in the queue, ${seen.dead} out of tries, ${seen.closed} run(s) closed as failed.`);
  }
  for (const s of seen.stuck) console.log(`  stuck     ${s.agent} gave no report on job ${s.job} (${s.kind}) for too long; it was taken away and is now ${s.jobNow}`);
  for (const g of seen.gaveUp) console.log(`  given up  job ${g.job} (${g.kind} for ${g.agent}) after ${g.tries} tries`);
  for (const l of seen.late) console.log(`  late      job ${l.job} (${l.kind} for ${l.agent}), noticed for the ${l.times === 1 ? 'first' : 'second'} time`);
  for (const t of seen.told) console.log(`  the lead was told (job ${t.leadJob}): ${t.text}`);
  for (const q of seen.questions) console.log(`  a question for you: ${q.text}`);
  for (const r of seen.reminded) console.log(`  reminder ${r.times}${r.last ? ' (the last one)' : ''}: question ${r.id} still waits for you`);
  const quiet = !(seen.requeued || seen.dead || seen.closed || seen.stuck.length || seen.gaveUp.length || seen.late.length || seen.told.length || seen.questions.length || seen.reminded.length);
  console.log(quiet ? 'Nothing is stuck.' : 'Nothing was started.');
  console.log(`${seen.alive} job(s) are being worked on now.`);
  return 0;
}

// Bringing notes in from an older memory, and taking them back (docs/adr/0029). The owner's own act.
function seeding(command, dir, data, flags, at) {
  let list = null;
  if (command !== 'seed-back') {
    if (flags.from === undefined || flags.source === undefined) { console.log(`${command} needs --from <the list> and --source <the folder the files are in>.`); return 2; }
    if (!isFolder(flags.source)) { console.log(`"${flags.source}" is not a folder.`); return 2; }
    try { list = JSON.parse(fs.readFileSync(flags.from, 'utf8')); } catch (error) { console.log(`The list could not be read: ${error.message}`); return 2; }
  }
  if (isInterrupted(dir)) { console.log(INTERRUPTED); return 1; }
  const town = loadTown(dir);
  const held = withTownHeld(data, (db) => {
    const clock = () => at.getTime();
    if (command === 'seed-back') {
      const archive = createArchive(db, { now: clock });
      return { ok: true, ...archive.takeBack(flags.file === undefined ? { prefix: SOURCE_PREFIX } : { source: `${SOURCE_PREFIX}${flags.file}` }) };
    }
    return seed({ db, town, sourceDir: flags.source, list, now: clock, look: command === 'seed-look' });
  });
  if (held.busy) { console.log('Another program is changing this town right now. Nothing was done; try again.'); return 1; }
  const done = held.result;
  if (!done.ok) { console.log('Nothing was brought in:'); for (const reason of done.refused) console.log(`  ${reason}`); return 1; }
  if (command === 'seed-back') {
    console.log(done.moved.length ? `${done.moved.length} note(s) that had been brought in were moved to the archive. Nothing was deleted.` : 'Nothing to take back.');
    return 0;
  }
  for (const s of done.skipped) console.log(`  skipped  ${s.file}: ${s.why}`);
  if (done.look) {
    for (const w of done.would) {
      console.log(`\n===== ${w.file} -> ${w.scope}${w.standing ? ' (standing note)' : ''}, ${w.bytes} bytes, ${w.leftOut} piece(s) left out`);
      console.log(w.text);
    }
    console.log(`${done.would.length} note(s) would be brought in. Nothing was written.`);
    return 0;
  }
  for (const s of done.seeded) console.log(`  kept  note ${s.id} in ${s.scope}${s.standing ? ' (standing note)' : ''}: ${s.file}${s.leftOut ? `, ${s.leftOut} piece(s) left out` : ''}`);
  console.log(`${done.seeded.length} note(s) were brought in.`);
  return 0;
}

// What the town remembers, as the owner sees and writes it. The owner may read and write every place.
function memory(command, dir, data, plain, flags, at) {
  if (['note', 'standing'].includes(command) && flags.text === undefined) { console.log(`${command} needs --text "<the words>".`); return 2; }
  if (command === 'tidy' && flags.keep !== undefined && !/^[0-9]+$/.test(flags.keep)) { console.log('--keep is a whole number from 0.'); return 2; }
  const held = withTownHeld(data, (db) => {
    const archive = createArchive(db, { now: () => at.getTime() });
    if (command === 'note') return archive.write({ who: OWNER, scope: plain[0], text: flags.text });
    if (command === 'standing') {
      if (isInterrupted(dir)) return { ok: false, reason: 'an operation on this town was cut short; put the town back first: hallward recover <town folder>' };
      return archive.setStanding({ who: OWNER, scope: plain[0], text: flags.text, town: loadTown(dir) });
    }
    if (command === 'tidy') return { ok: true, ...archive.tidy(flags.keep === undefined ? {} : { keep: Number(flags.keep) }) };
    return archive.search({ who: OWNER, scope: flags.scope === undefined ? null : flags.scope, words: flags.search || '', limit: 200 });
  });
  if (held.busy) { console.log('Another program is changing this town right now. Nothing was done; try again.'); return 1; }
  const done = held.result;
  if (!done.ok) { console.log(`Not done: ${done.reason}.`); return 1; }
  if (command === 'note') console.log(`Note ${done.id} is kept in ${plain[0]}.`);
  else if (command === 'standing') console.log(`The standing note of ${plain[0]} is set (note ${done.id}). The one before it is kept.`);
  else if (command === 'tidy') console.log(done.moved.length ? `${done.moved.length} note(s) were moved to the archive. Nothing was deleted.` : 'Nothing to tidy.');
  else {
    if (!done.notes.length) { console.log('No note was found.'); return 0; }
    for (const n of done.notes) {
      console.log(`#${n.id}  ${new Date(n.ts).toISOString()}  ${n.scope}  by ${n.author}${n.job ? ` (job ${n.job})` : ''}${n.kind === 'standing' ? '  [standing]' : ''}${n.archived ? '  [archived]' : ''}`);
      console.log(`    ${n.text.replace(/\n/g, '\n    ')}`);
    }
    console.log(`${done.notes.length} note(s).`);
  }
  return 0;
}

// The owner answers one question. Only this command answers; nothing an agent says can.
function answer(data, plain, at) {
  if (!/^[1-9][0-9]*$/.test(plain[0])) { console.log('answer needs the number of the question, then your answer.'); return 2; }
  const held = withTownHeld(data, (db) => answerQuestion(db, { id: Number(plain[0]), answer: plain[1], now: () => at.getTime() }));
  if (held.busy) { console.log('Another program is changing this town right now. Nothing was answered; try again.'); return 1; }
  const done = held.result;
  if (!done.ok) { console.log(`Not answered: ${done.reason}.`); return 1; }
  const what = done.job === 'queued' ? ` Job ${done.jobId} is back in the queue; nothing else was released.`
    : done.job === 'failed' ? ` Job ${done.jobId} will not be done.` : '';
  console.log(`Question ${done.question} is answered: ${done.answer}.${what}`);
  return 0;
}

function listQuestions(data) {
  const db = openData(data);
  try {
    const rows = openQuestions(db);
    if (!rows.length) { console.log('No question waits for you.'); return 0; }
    for (const q of rows) {
      console.log(`#${q.id}  ${new Date(q.ts).toISOString()}  ${q.text}`);
      console.log(`    ${q.answers ? `answer with: ${q.answers.join(' or ')}` : 'answer in your own words'}${q.kind === 'yes' ? ` (job ${q.job_id} waits on it)` : ''}${q.reminders ? `; reminded ${q.reminders} time(s)` : ''}`);
    }
    console.log(`${rows.length} question(s) wait for you. Answer one with: hallward answer <town> <its number> <your answer>`);
  } finally { db.close(); }
  return 0;
}

function listRuns(data) {
  const db = openData(data);
  try {
    const runs = createRuns(db);
    const rows = runs.list();
    if (!rows.length) { console.log('No job has been attempted yet.'); return 0; }
    for (const r of rows) {
      const cost = r.outcome === null ? '' : `, cost ${r.cost_usd === null ? 'not reported' : r.cost_usd}`;
      const why = r.error || r.reason;
      console.log(`#${r.id}  job ${r.job_id}  ${r.agent} at version ${r.agent_version}  ${r.ledger}${why ? ` (${why})` : ''}${cost}`);
    }
    const n = runs.ledger();
    console.log(`${rows.length} run(s): ${n.result} ${LEDGER_WORDS.result}; ${n.nothing} ${LEDGER_WORDS.nothing}; ${n.failed} ${LEDGER_WORDS.failed}; ${n.not_run} ${LEDGER_WORDS.not_run}; ${n.open} ${LEDGER_WORDS.open}.`);
  } finally { db.close(); }
  return 0;
}

function isFolder(dir) {
  return fs.existsSync(dir) && fs.statSync(dir).isDirectory();
}

function check(dir) {
  if (isInterrupted(dir)) { console.log(INTERRUPTED); return 1; }
  const town = loadTown(dir);
  const report = checkTown(town);
  console.log(formatReport(town, report));
  return report.ok ? 0 : 1;
}

function compile(dir, outDir) {
  const wrongPlace = outFolderProblem(dir, outDir);
  if (wrongPlace) {
    console.error(`${wrongPlace}.\n${USAGE}`);
    return 2;
  }
  if (isInterrupted(dir)) { console.log(INTERRUPTED); return 1; }
  const town = loadTown(dir);
  const result = compileTown(town);
  if (!result.report.ok) {
    console.log(formatReport(town, result.report));
    console.log('Nothing was compiled: the check refuses this town.');
    return 1;
  }
  if (!result.ok) {
    for (const error of result.errors) console.log(`  not compiled  ${error}`);
    console.log('Nothing was compiled.');
    return 1;
  }
  const plan = planAgentFiles(outDir, result.files);
  if (plan.blocked.length) {
    for (const reason of plan.blocked) console.log(`  in the way  ${reason}`);
    console.log('Nothing was compiled: the output folder holds a file the compile step did not make.');
    return 1;
  }
  applyPlan(outDir, result.files, plan);
  console.log(formatCompile(town, result, plan));
  return 0;
}

// The words after the command: plain ones in order, and --name value pairs. --set may repeat.
const FLAGS = ['out', 'to', 'district', 'host', 'name', 'from', 'persona', 'instructions', 'set', 'zone', 'body', 'work', 'claude', 'run-as', 'run-home', 'run-as-from', 'gate',
  'data', 'key', 'payload', 'on', 'kind', 'agent', 'pass', 'priority', 'due', 'text', 'scope', 'search', 'keep', 'source', 'file', 'seal'];
function parse(words) {
  const plain = [];
  const flags = { set: [] };
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    if (!word.startsWith('--')) { plain.push(word); continue; }
    const name = word.slice(2);
    const value = words[i + 1];
    if (!FLAGS.includes(name)) return { error: `"${word}" is not known.` };
    if (value === undefined || value.startsWith('--')) return { error: `"${word}" needs a value.` };
    if (name === 'set') flags.set.push(value);
    else if (Object.hasOwn(flags, name)) return { error: `"${word}" is given twice.` };
    else flags[name] = value;
    i += 1;
  }
  return { plain, flags };
}

// The fields named on the command line: --from a file of fields, then each --set field=value.
// A value is read as JSON when it is JSON (a number, true, null, a list), and as plain text otherwise.
function fieldsFrom(flags) {
  let fields = {};
  if (flags.from !== undefined) {
    try {
      fields = JSON.parse(fs.readFileSync(flags.from, 'utf8').replace(/^﻿/, ''));
    } catch (error) {
      return { error: `--from "${flags.from}" cannot be read as fields (${error.code || error.message}).` };
    }
    if (fields === null || typeof fields !== 'object' || Array.isArray(fields)) return { error: '--from must hold fields by name.' };
  }
  for (const pair of flags.set) {
    const cut = pair.indexOf('=');
    if (cut < 1) return { error: `--set "${pair}" must be written field=value.` };
    const text = pair.slice(cut + 1);
    try { fields[pair.slice(0, cut)] = JSON.parse(text); } catch { fields[pair.slice(0, cut)] = text; }
  }
  return { fields };
}

function textFrom(file, flag) {
  if (file === undefined) return {};
  try {
    return { text: fs.readFileSync(file, 'utf8') };
  } catch (error) {
    return { error: `${flag} "${file}" cannot be read (${error.code || error.message}).` };
  }
}

// Turns the words of a managing command into an operation and its change, or says what is wrong.
// `allowed` lists the --names the command understands besides --out.
const COMMANDS = {
  add: { plain: 1, allowed: ['from', 'set', 'persona', 'instructions'], make: ([id], flags) => withFieldsAndTexts('add', id, flags) },
  edit: { plain: 1, allowed: ['set', 'persona', 'instructions'], make: ([id], flags) => withFieldsAndTexts('edit', id, flags) },
  activate: { plain: 1, allowed: [], make: ([id]) => ['activate', { id }] },
  pause: { plain: 1, allowed: [], make: ([id]) => ['pause', { id, reason: 'owner' }] },
  resume: { plain: 1, allowed: [], make: ([id]) => ['resume', { id }] },
  retire: { plain: 1, allowed: [], make: ([id]) => ['retire', { id }] },
  'bring-back': { plain: 1, allowed: [], make: ([id]) => ['bring-back', { id }] },
  clone: { plain: 2, allowed: ['name'], make: ([id, newId], flags) => ['clone', { id, newId, name: flags.name }] },
  move: {
    plain: 1,
    allowed: ['district', 'host'],
    make: ([id], flags) => {
      if ((flags.district === undefined) === (flags.host === undefined)) return { error: 'move needs --district or --host, one of the two.' };
      return flags.district !== undefined ? ['move-district', { id, district: flags.district }] : ['move-host', { id, host: flags.host }];
    },
  },
  rollback: {
    plain: 1,
    allowed: ['to'],
    make: ([id], flags) => (/^[1-9][0-9]*$/.test(flags.to || '')
      ? ['rollback', { id, to: Number(flags.to) }]
      : { error: 'rollback needs --to and the number of a version.' }),
  },
  budget: {
    plain: [2, 3],
    allowed: [],
    make: (plain) => {
      const [scope] = plain;
      const amountWord = plain[plain.length - 1];
      if (scope === 'mode' && plain.length === 2) return ['budget', { scope, id: amountWord, amount: null }];
      const right = (['town', 'run', 'usage'].includes(scope) && plain.length === 2) || (['agent', 'district'].includes(scope) && plain.length === 3);
      const amount = amountWord === 'none' ? null : Number(amountWord);
      if (!right || (amount !== null && (amountWord.trim() === '' || !Number.isFinite(amount)))) {
        return { error: 'budget is written: agent <id> <amount|none>, district <id> <amount|none>, town <amount|none>, run <amount>, mode <plan|key> or usage <percent>.' };
      }
      return ['budget', { scope, id: ['town', 'run', 'usage'].includes(scope) ? null : plain[1], amount }];
    },
  },
  road: {
    plain: 3,
    allowed: [],
    make: ([what, from, to]) => (['open', 'close'].includes(what)
      ? ['road', { from, to, open: what === 'open' }]
      : { error: 'road is written: open <from> <to>, or close <from> <to>.' }),
  },
  trigger: {
    plain: 2,
    allowed: ['on', 'kind', 'agent', 'district', 'pass', 'priority', 'due'],
    make: ([what, id], flags) => {
      const extra = ['on', 'kind', 'agent', 'district', 'pass', 'priority', 'due'].filter((name) => flags[name] !== undefined);
      if (['pause', 'resume', 'close'].includes(what)) {
        return extra.length ? { error: `trigger ${what} takes only the id of the trigger.` } : [`trigger-${what}`, { id }];
      }
      if (what !== 'add') return { error: 'trigger is written: add <id> ..., pause <id>, resume <id>, or close <id>.' };
      const on = (flags.on || '').split('/');
      if (on.length !== 2 || !on[0] || !on[1]) return { error: 'trigger add needs --on <source>/<type>, the event it answers.' };
      if (flags.kind === undefined) return { error: 'trigger add needs --kind, the kind of job it makes.' };
      if ((flags.agent === undefined) === (flags.district === undefined)) return { error: 'trigger add needs --agent or --district, one of the two.' };
      const fields = { source: on[0], type: on[1], kind: flags.kind, agent: flags.agent ?? null, district: flags.district ?? null };
      if (flags.pass !== undefined) fields.pass = flags.pass.split(',').map((name) => name.trim()).filter(Boolean);
      for (const [flag, field] of [['priority', 'priority'], ['due', 'due_in_minutes']]) {
        if (flags[flag] === undefined) continue;
        if (!/^[1-9][0-9]*$/.test(flags[flag])) return { error: `--${flag} needs a whole number from 1.` };
        fields[field] = Number(flags[flag]);
      }
      return ['trigger-add', { id, fields }];
    },
  },
  quiet: {
    plain: [1, 2],
    allowed: ['zone'],
    make: (plain, flags) => {
      if (plain.length === 1 && plain[0] === 'none') return ['quiet-hours', { from: null, to: null, zone: flags.zone }];
      if (plain.length !== 2) return { error: 'quiet is written: <from HH:MM> <to HH:MM> [--zone <time zone>], or none.' };
      return ['quiet-hours', { from: plain[0], to: plain[1], zone: flags.zone }];
    },
  },
  freeze: { plain: 0, allowed: [], make: () => ['freeze', {}] },
  open: { plain: 0, allowed: [], make: () => ['open', {}] },
};

function withFieldsAndTexts(name, id, flags) {
  const { fields, error } = fieldsFrom(flags);
  if (error) return { error };
  const persona = textFrom(flags.persona, '--persona');
  const instructions = textFrom(flags.instructions, '--instructions');
  if (persona.error || instructions.error) return { error: persona.error || instructions.error };
  return [name, { id, fields, persona: persona.text, instructions: instructions.text }];
}

function main(argv, { now = () => new Date(), clock = null, sleep = undefined } = {}) {
  const [command, dir, ...rest] = argv;
  const misuse = (message) => {
    console.error(message ? `${message}\n${USAGE}` : USAGE);
    return 2;
  };
  if (!command || !dir) return misuse();
  const parsed = parse(rest);
  if (parsed.error) return misuse(parsed.error);
  const { plain, flags } = parsed;
  const given = Object.keys(flags).filter((name) => name !== 'set' || flags.set.length);
  const only = (allowed) => given.every((name) => allowed.includes(name));

  // The town's data folder: --data wins over the setting. No command guesses a place for it.
  const data = dataFolderFrom({ flag: flags.data });
  const needsData = (outDir = null) => {
    if (data === null) return `${command} needs the town's data folder: --data <folder>, or the setting ${ENV_NAME}.`;
    const wrong = dataFolderProblem(dir, data, outDir);
    return wrong ? `${wrong}.` : null;
  };

  // A sealed copy of the town's data (docs/adr/0033). The key and a look at a copy need no town.
  const counted = (tables) => Object.entries(tables).filter(([, n]) => n > 0).map(([name, n]) => `${n} ${name}`).join(', ') || 'nothing in any table';
  const copying = (work) => { try { return work(); } catch (error) { console.log(`${error.message.charAt(0).toUpperCase()}${error.message.slice(1)}.`); return 1; } };
  if (command === 'backup-key') {
    if (plain.length !== 0 || given.length) return misuse();
    return copying(() => { makeKey(dir); console.log('The key is made. Keep this file apart from the copies it seals, and keep it safe: without it no copy can be opened.'); return 0; });
  }
  if (command === 'backup-look') {
    if (plain.length !== 0 || !only(['seal']) || flags.seal === undefined) return misuse('backup-look needs --seal <key file>.');
    return copying(() => {
      const seen = lookAtCopy({ file: dir, keyFile: flags.seal });
      console.log(`The copy opens and is ${seen.sound ? 'sound' : 'NOT sound'}. Its tables are at step ${seen.step}. It holds: ${counted(seen.tables)}.`);
      return seen.sound ? 0 : 1;
    });
  }
  if (command === 'backup' || command === 'restore') {
    const wanted = command === 'backup' ? 'to' : 'from';
    if (plain.length !== 0 || !only(['data', 'seal', wanted]) || flags.seal === undefined || flags[wanted] === undefined) return misuse(`${command} needs --${wanted} and --seal <key file>.`);
    if (!isFolder(dir)) return misuse(`"${dir}" is not a folder.`);
    const noData = needsData();
    if (noData) return misuse(noData);
    if (command === 'backup') {
      return copying(() => {
        const made = backUp({ dataDir: data, toDir: flags.to, keyFile: flags.seal, now: now() });
        console.log(`A sealed copy was made: ${made.file} (${made.bytes} bytes). It was opened again and is sound. It holds: ${counted(made.tables)}.`);
        return 0;
      });
    }
    return copying(() => {
      const back = bringBack({ file: flags.from, keyFile: flags.seal, dataDir: data });
      console.log(`The copy was brought back into the data folder. It holds: ${counted(back.tables)}.`);
      return 0;
    });
  }

  const withData = { recover: 0, event: 2, events: 0, jobs: 0, runs: 0, start: 1, work: 0, wake: 0, awake: 0, watch: 0, supervise: 0, questions: 0, post: 0, note: 1, standing: 1, notes: 0, tidy: 0, 'seed-look': 0, seed: 0, 'seed-back': 0, answer: 2 };
  const flagsFor = { post: ['data', 'to'], event: ['data', 'key', 'payload'], start: ['data', 'body', 'work', 'claude', 'run-as', 'run-home', 'run-as-from', 'gate'], wake: ['data', 'body', 'work', 'claude', 'run-as', 'run-home', 'run-as-from', 'gate', 'to'], note: ['data', 'text'], standing: ['data', 'text'], notes: ['data', 'scope', 'search'], tidy: ['data', 'keep'], 'seed-look': ['data', 'from', 'source'], seed: ['data', 'from', 'source'], 'seed-back': ['data', 'file'] };
  if (Object.hasOwn(withData, command)) {
    if (plain.length !== withData[command] || !only(flagsFor[command] || ['data'])) return misuse();
    if (!isFolder(dir)) return misuse(`"${dir}" is not a folder.`);
    const noData = needsData();
    if (noData) return misuse(noData);
    if (command === 'recover') {
      // Putting a town back while an operation is at work on it would undo that operation
      // under its feet, so this waits for the town like any operation does.
      const held = withTownHeld(data, () => recover(dir));
      if (held.busy) { console.log('Another program is changing this town right now. Nothing was put back; try again.'); return 1; }
      console.log(held.result
        ? 'An operation had been cut short. Every file is back as it was before it began.'
        : 'Nothing to put back: no operation was cut short.');
      return 0;
    }
    if (command === 'event') return event(dir, data, plain, flags, now());
    if (command === 'runs') return listRuns(data);
    // Who does the jobs. The stand-in plays the agent unless the owner names the real body:
    // --body claude, with the folder each run works in. Only `start` and `wake`, typed by the
    // owner or by what he set up to wake his town, can start Claude. Returns the body, or the
    // code to end with when the words are wrong.
    const bodyFrom = () => {
      let body = standIn();
      if (flags.body !== undefined && !['stand-in', 'claude'].includes(flags.body)) return misuse('--body is stand-in or claude.');
      if (flags.body === 'claude') {
        if (flags.work === undefined) return misuse('--body claude needs --work <folder>, the folder each run works in.');
        const wrong = dataFolderProblem(dir, flags.work);
        // The same places are closed to it as to the data folder: the town, and any code repository.
        if (wrong) return misuse(`The work folder may not be used (${wrong.replace('the data folder', 'it')}).`);
        // The wall (docs/adr/0027): a real run is started only as a user who cannot read the
        // town's data or its files. --run-as names that user; without it the run would be this
        // program's own user, who can read both, and nothing is started.
        let runAs = null;
        if (flags['run-as'] !== undefined) {
          const named = /^([1-9][0-9]*):([0-9]+)$/.exec(flags['run-as']);
          if (!named) return misuse('--run-as is <user number>:<group number>, and never the all-powerful user 0.');
          runAs = { uid: Number(named[1]), gid: Number(named[2]), home: flags['run-home'] };
        } else if (flags['run-home'] !== undefined) {
          return misuse('--run-home goes with --run-as.');
        }
        // A user for each project (docs/adr/0035): --run-as-from names the first user number, and
        // every project's runs get a number of their own counted up from it. Such a user has no
        // sign-in, so its run thinks through the gatekeeper or not at all.
        let runAsFrom = null;
        if (flags['run-as-from'] !== undefined) {
          if (runAs !== null) return misuse('--run-as-from gives every project a user of its own; it does not go with --run-as or --run-home.');
          if (!/^[1-9][0-9]{0,9}$/.test(flags['run-as-from']) || Number(flags['run-as-from']) > 2000000000) return misuse('--run-as-from is the first user number of the projects: a whole number from 1, never the all-powerful user 0.');
          if (flags.gate === undefined) return misuse('--run-as-from needs --gate: a user of its own has no sign-in, so its run thinks through the gatekeeper.');
          runAsFrom = Number(flags['run-as-from']);
        }
        const guarded = [{ path: data, what: 'the town\'s data' }, { path: dir, what: 'the town\'s own files' }];
        const who = runAs || (runAsFrom !== null ? { uid: runAsFrom, gid: runAsFrom } : null) || (typeof process.getuid === 'function' ? { uid: process.getuid(), gid: process.getgid() } : {});
        const open = wallProblem(guarded, who.uid, who.gid);
        if (open) { console.log(`Claude was not started: ${open}.`); return 1; }
        // The key stays outside the run (docs/adr/0032): --gate names the gatekeeper the run sends
        // its requests to. The run is handed a placeholder, never a key.
        if (flags.gate !== undefined) { const wrong = gateProblem(flags.gate); if (wrong) return misuse(`--gate: ${wrong}.`); }
        body = createClaudeBody({ bin: flags.claude || 'claude', workDir: flags.work, guarded, runAs, runAsFrom, gate: flags.gate === undefined ? null : flags.gate });
      } else if (flags.work !== undefined || flags.claude !== undefined || flags['run-as'] !== undefined || flags['run-home'] !== undefined || flags['run-as-from'] !== undefined || flags.gate !== undefined) {
        return misuse('--work, --claude, --run-as, --run-home, --run-as-from and --gate go with --body claude.');
      }
      return body;
    };
    if (command === 'start') {
      if (!/^[1-9][0-9]*$/.test(plain[0])) return misuse('start needs the number of a job.');
      const body = bodyFrom();
      if (typeof body !== 'function') return body;
      return startJob({ townDir: dir, dataDir: data, body, now: now(), jobId: Number(plain[0]) }).then((result) => sayAttempt(result, body.label));
    }
    if (command === 'wake') {
      if (flags.to !== undefined) {
        const wrong = letterboxProblem(dir, data, flags.to);
        if (wrong) return misuse(`${wrong.charAt(0).toUpperCase()}${wrong.slice(1)}.`);
      }
      const body = bodyFrom();
      if (typeof body !== 'function') return body;
      return wake(dir, data, body, flags.to === undefined ? null : flags.to, { clock: clock || (() => now().getTime()), sleep });
    }
    if (command === 'awake') {
      const db = openData(data);
      try {
        const state = awakeState(db, now().getTime());
        console.log(state.awake ? `The town is awake, since ${new Date(state.since).toISOString()}.`
          : `The town is dormant: no program is at work for it.${state.left ? ' The last waker stopped without letting go; the next waking puts back what it left.' : ''}`);
      } finally { db.close(); }
      return 0;
    }
    if (command === 'work') return work(dir, data, now());
    if (command === 'watch') {
      const seen = lookAfter({ townDir: dir, dataDir: data, now: now() });
      if (!seen.ok) { for (const refusal of seen.refused) console.log(`  ${refusal.rule}: ${refusal.message}`); return 1; }
      console.log(seen.requeued || seen.dead || seen.closed
        ? `A worker stopped in the middle: ${seen.requeued} job(s) put back in the queue, ${seen.dead} out of tries, ${seen.closed} run(s) closed as failed. Nothing was started.`
        : 'Nothing was left behind by a stopped worker.');
      console.log(`${seen.alive} job(s) are being worked on now.`);
      return 0;
    }
    if (command === 'supervise') return saySupervised(supervise({ townDir: dir, dataDir: data, now: now() }));
    if (command === 'questions') return listQuestions(data);
    if (command === 'answer') return answer(data, plain, now());
    if (command === 'post') {
      // The letterbox (docs/adr/0034). Nothing is sent from here: a carrier outside the engine takes the letters.
      const wrong = letterboxProblem(dir, data, flags.to);
      if (wrong) return misuse(`${wrong.charAt(0).toUpperCase()}${wrong.slice(1)}.`);
      const db = openData(data);
      try {
        const done = post(db, { boxDir: flags.to });
        console.log(done.posted.length
          ? `${done.posted.length} letter(s) for you were put in the letterbox: ${done.posted.join(', ')}.${done.waiting ? ` ${done.waiting} more wait for the next look.` : ''}`
          : 'Nothing new for you: no letter was written.');
      } finally { db.close(); }
      return 0;
    }
    if (['note', 'standing', 'notes', 'tidy'].includes(command)) return memory(command, dir, data, plain, flags, now());
    if (['seed-look', 'seed', 'seed-back'].includes(command)) return seeding(command, dir, data, flags, now());
    return command === 'events' ? listEvents(data) : listJobs(data);
  }

  const looking = { check: 0, changes: 0, versions: 1, compile: 0, triggers: 0 };
  if (Object.hasOwn(looking, command)) {
    if (plain.length !== looking[command] || !only(command === 'compile' ? ['out'] : [])) return misuse();
    if (command === 'compile' && flags.out === undefined) return misuse();
    if (!isFolder(dir)) return misuse(`"${dir}" is not a folder.`);
    if (command === 'check') return check(dir);
    if (command === 'compile') return compile(dir, flags.out);
    if (isInterrupted(dir)) { console.log(INTERRUPTED); return 1; }
    if (command === 'triggers') {
      const { triggers } = loadTown(dir);
      console.log(triggers.length ? triggers.map(formatTrigger).join('\n') : 'This town has no triggers.');
      return 0;
    }
    if (command === 'changes') {
      const lines = readChanges(dir);
      console.log(lines.length ? lines.map(formatChange).join('\n') : 'The change log is empty.');
      return 0;
    }
    const kept = keptVersions(dir, plain[0]);
    console.log(kept.length ? `Kept versions of ${plain[0]}: ${kept.join(', ')}` : `No versions of "${plain[0]}" are kept yet.`);
    return 0;
  }

  if (!Object.hasOwn(COMMANDS, command)) return misuse(`"${command}" is not a command.`);
  const spec = COMMANDS[command];
  const counts = Array.isArray(spec.plain) ? spec.plain : [spec.plain];
  if (!counts.includes(plain.length) || !only([...spec.allowed, 'out', 'data'])) return misuse();
  if (flags.out === undefined) return misuse(`${command} needs --out <folder>, where the agent files go.`);
  if (!isFolder(dir)) return misuse(`"${dir}" is not a folder.`);
  if (data === null) return misuse(needsData());
  const made = spec.make(plain, flags);
  if (!Array.isArray(made)) return misuse(made.error);

  const result = operate(dir, made[0], made[1], { out: flags.out, data, now: now(), who: 'owner' });
  if (result.recovered) console.log('An earlier operation had been cut short; every file was first put back as it was before it.');
  console.log(formatOperation(result));
  return result.ok ? 0 : 1;
}

// Most commands end at once; the two that start a job (start, work) end when the job has.
if (require.main === module) Promise.resolve(main(process.argv.slice(2))).then((code) => { process.exitCode = code; });

module.exports = { main, formatReport, formatCompile, formatChange, USAGE };
