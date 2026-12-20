'use strict';
// The compile step: turns each active agent record, with its face and its instructions, into the
// exact text of Claude's own agent file. Nobody writes that file by hand; it is an output that can
// be deleted and made again at any time.
//
// It only reads. It runs the check itself, so a town the check refuses is never compiled.
// The same town always gives the same bytes: no clock, no machine name, no folder order, and every
// line ends the Linux way whatever the files on disk use.
//
// Why each choice below is the way it is: docs/adr/0008-the-compile-step.md.

const { checkTown } = require('./checker');

// The one place a real model name appears. A record only ever names a tier.
const MODEL_FOR_TIER = Object.freeze({
  strongest: 'fable',
  strong: 'opus',
});

// What each tool word of a record means in Claude's own tool names. Nothing here reaches the web,
// and nothing reaches an outside app: see APP_TOOLS below.
const CLAUDE_TOOLS = Object.freeze({
  read: Object.freeze(['Read']),
  search: Object.freeze(['Grep', 'Glob']),
  write_files: Object.freeze(['Edit', 'Write']),
  run_commands: Object.freeze(['Bash']),
});

// Which of an app's tools only read and which change things is not known until the real
// connectors are chosen. Until this table has a line for an app, a compiled agent is connected to
// the app but holds none of its tools: it fails closed.
const APP_TOOLS = Object.freeze({});

// Every level compiles to the same mode: what is not allowed beforehand is refused, never asked
// for in the middle of a run and never waved through. A higher max_level opens nothing here; the
// level of a job is applied by the engine when the job starts, and only ever narrows.
const PERMISSION_MODE = 'dontAsk';

// The first lines after the opening of every compiled file. The second one is how the compile
// step knows a file as its own before it replaces or removes it.
const MARKER = '# HallWard agent file. Made by the compile step; never edited by hand.';
const MARKER_PATTERN = /^---\n# HallWard agent file\. /;

const fileNameFor = (id) => `${id}.md`;

// One value on one line, read the same way by every YAML reader: a JSON string is a YAML string.
const quoted = (value) => JSON.stringify(String(value));

// Text from a file, made the same on every machine: no byte-order mark, Linux line ends,
// no empty lines at the start, nothing but one line end after the last word.
// Nothing else of the author's text is touched.
function tidy(text) {
  return text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').replace(/^\n+/, '').replace(/\s+$/, '');
}

function toolsOf(record) {
  const tools = [];
  for (const word of Object.keys(CLAUDE_TOOLS)) {
    if (record.tools.includes(word)) tools.push(...CLAUDE_TOOLS[word]);
  }
  for (const app of connectedApps(record)) {
    const known = Object.hasOwn(APP_TOOLS, app) ? APP_TOOLS[app] : null;
    if (!known) continue;
    if (record.apps[app].read) tools.push(...known.read);
    if (record.apps[app].write) tools.push(...known.write);
  }
  return tools;
}

// The apps a record may read or change, in the order the record lists them.
function connectedApps(record) {
  return Object.keys(record.apps).filter((app) => record.apps[app].read || record.apps[app].write);
}

function header(record) {
  const lines = [
    '---',
    MARKER,
    `# Record: agents/${record.id}.json, version ${record.version}.`,
    `name: ${quoted(record.id)}`,
    `description: ${quoted(record.description)}`,
    `model: ${MODEL_FOR_TIER[record.model]}`,
    `tools: ${toolsOf(record).join(', ')}`,
    `permissionMode: ${PERMISSION_MODE}`,
  ];
  if (record.limits.max_turns !== null) lines.push(`maxTurns: ${record.limits.max_turns}`);
  if (record.skills.length) {
    lines.push('skills:', ...record.skills.map((skill) => `  - ${quoted(skill)}`));
  }
  const apps = connectedApps(record);
  if (apps.length) {
    lines.push('mcpServers:', ...apps.map((app) => `  - ${quoted(app)}`));
  }
  lines.push('---');
  return lines.join('\n');
}

const oneLine = (text) => String(text).replace(/\s+/g, ' ').trim();
const listed = (words) => (words.length ? words.map(oneLine).join(', ') : 'nothing');

// The opening of the instructions: who this agent is in the town, from the record alone.
function identity(record) {
  return [
    `# ${oneLine(record.name)}`,
    '',
    `- Role: ${oneLine(record.role)}`,
    `- Goal: ${oneLine(record.goal)}`,
    `- Reports to: ${record.reports_to === null ? 'nobody. You are the lead of the town.' : record.reports_to}`,
    `- Checks in others' work: ${listed(record.checks_for)}`,
    `- May hand work to: ${listed(record.hands_to)}`,
  ].join('\n');
}

// The whole text of one agent's file. `persona` and `instructions` are the texts of its two files.
function compileRecord(record, persona, instructions) {
  const parts = [identity(record), tidy(persona), tidy(instructions)].filter((part) => part.length > 0);
  return `${header(record)}\n\n${parts.join('\n\n')}\n`;
}

// Compiles a whole town. Returns:
//   ok       false when the check refuses the town or a file cannot be read; then files is empty
//   report   the check's own report
//   files    one { id, name, text } per active agent, sorted by id
//   skipped  one { id, status } per agent that is not active and so gets no file, sorted by id
//   errors   why nothing was compiled, when the check passed but a file could not be read
function compileTown(town) {
  const report = checkTown(town);
  const nothing = { ok: false, report, files: [], skipped: [], errors: [] };
  if (!report.ok) return nothing;

  const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const records = town.agents.map((entry) => entry.record).sort(byId);
  const files = [];
  const skipped = [];
  const errors = [];

  for (const record of records) {
    if (record.status !== 'active') {
      skipped.push({ id: record.id, status: record.status });
      continue;
    }
    const persona = town.readText(record.persona);
    const instructions = town.readText(record.instructions);
    if (persona === null) errors.push(`${record.id}: the persona file "${record.persona}" cannot be read from inside the town`);
    if (instructions === null) errors.push(`${record.id}: the instructions file "${record.instructions}" cannot be read from inside the town`);
    // Claude gives an agent file with no tool list every tool there is. An empty list must never
    // turn into that, so a record with no tools is not compiled at all.
    const toolless = toolsOf(record).length === 0;
    if (toolless) errors.push(`${record.id}: has no tools, and Claude gives an agent file with no tool list every tool`);
    if (persona === null || instructions === null || toolless) continue;
    files.push({ id: record.id, name: fileNameFor(record.id), text: compileRecord(record, persona, instructions) });
  }

  if (errors.length) return { ...nothing, errors };
  return { ok: true, report, files, skipped, errors };
}

// True for text the compile step wrote itself, so it may replace or remove it.
function isCompiledFile(text) {
  return MARKER_PATTERN.test(text);
}

module.exports = {
  compileTown, compileRecord, isCompiledFile, tidy, fileNameFor,
  MODEL_FOR_TIER, CLAUDE_TOOLS, APP_TOOLS, PERMISSION_MODE, MARKER,
};
