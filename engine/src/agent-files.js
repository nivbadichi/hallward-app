'use strict';
// Puts compiled agent files into a folder, and keeps that folder in step with the town.
//
// The folder is an output: everything the compile step wrote there can be deleted and made again.
// It is never the town's own folder, nor inside it, nor around it.
//
// The plan is made before anything is touched. When the plan meets a file it did not write itself
// under a name it needs, nothing at all is changed.
//   written    a new file, or one whose text changed
//   unchanged  a file that already holds exactly these bytes (it is not rewritten)
//   removed    a file this step wrote earlier for an agent that is no longer active: left in
//              place, it could start an agent the owner has paused or retired
// A file the compile step did not write is never changed and never removed.

const fs = require('node:fs');
const path = require('node:path');
const { isCompiledFile } = require('./compiler');

// Why an output folder may not be used, or null when it may.
function outFolderProblem(townDir, outDir) {
  // Where a folder really is, so a link that leads into the town does not pass as "outside".
  const real = (dir) => {
    try { return fs.realpathSync(dir); } catch { return path.resolve(dir); }
  };
  const town = real(townDir);
  const out = real(outDir);
  const inside = (parent, child) => {
    const rel = path.relative(parent, child);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  };
  if (inside(town, out)) return 'the output folder may not be the town\'s folder or inside it';
  if (inside(out, town)) return 'the output folder may not hold the town\'s folder';
  if (fs.existsSync(out) && !fs.statSync(out).isDirectory()) return 'the output path is a file, not a folder';
  return null;
}

// Works out what would change in `outDir` for these files ({ name, text }), touching nothing.
function planAgentFiles(outDir, files) {
  const out = path.resolve(outDir);
  const wanted = new Map(files.map((file) => [file.name, Buffer.from(file.text, 'utf8')]));
  const plan = { written: [], unchanged: [], removed: [], blocked: [] };

  let present = [];
  try {
    present = fs.readdirSync(out, { withFileTypes: true });
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const here = new Map(present.map((entry) => [entry.name, entry]));

  for (const [name, bytes] of wanted) {
    const entry = here.get(name);
    if (!entry) { plan.written.push(name); continue; }
    if (!entry.isFile()) { plan.blocked.push(`${name} is in the way and is not a plain file`); continue; }
    const current = fs.readFileSync(path.join(out, name));
    if (current.equals(bytes)) plan.unchanged.push(name);
    else if (isCompiledFile(current.toString('utf8'))) plan.written.push(name);
    else plan.blocked.push(`${name} exists and was not made by the compile step, so it is not replaced`);
  }

  for (const entry of present) {
    if (wanted.has(entry.name) || !entry.isFile() || !entry.name.endsWith('.md')) continue;
    if (isCompiledFile(fs.readFileSync(path.join(out, entry.name), 'utf8'))) plan.removed.push(entry.name);
  }

  for (const list of Object.values(plan)) list.sort();
  return plan;
}

// Carries out a plan. Old files go first: if the work is cut short, what is left behind must not be
// the file of an agent who may no longer run. Each new file is written whole under another name
// and then moved into place, so a file is never left half written.
function applyPlan(outDir, files, plan) {
  if (plan.blocked.length) throw new Error('a blocked plan is never carried out');
  const out = path.resolve(outDir);
  fs.mkdirSync(out, { recursive: true });
  for (const name of plan.removed) fs.rmSync(path.join(out, name));
  const texts = new Map(files.map((file) => [file.name, file.text]));
  for (const name of plan.written) {
    const target = path.join(out, name);
    const draft = `${target}.writing`;
    fs.writeFileSync(draft, texts.get(name), 'utf8');
    fs.renameSync(draft, target);
  }
}

module.exports = { outFolderProblem, planAgentFiles, applyPlan };
