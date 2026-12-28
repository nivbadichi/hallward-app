'use strict';
// The company as the door opens it (docs/plan/company-app.md, section 5): the store, the compiled
// roles and process, the runner of roles, git, the tests and the orchestrator, put together once.
//
//   openCompanyDoor({ base, townsDir, claude, say, onChange }) -> { company, wake, settled, close, usage }
//
// The door never starts a program: every start is in run-role.js and programs.js, reached from here.

const path = require('node:path');
const fs = require('node:fs');
const { openCompany } = require('./projects');
const { loadCompany } = require('./roles');
const processes = require('./process');
const { createOrchestrator } = require('./orchestrator');
const { backUpOldTownsInPieces } = require('./migrate-town');
const { keepStoreCopy } = require('./store-backup');
const { findProgram } = require('./programs');

function openCompanyDoor({ base, townsDir = null, claude = 'claude', say = () => {}, onChange = () => {}, now = Date.now, seams = {} }) {
  const roles = loadCompany();
  fs.mkdirSync(base, { recursive: true });
  // Before the store is opened, since opening it may change its tables. A copy that fails is said and stops nothing.
  const kept = keepStoreCopy({ base, now });
  if (kept.why) say(`The company's records were not copied: ${kept.why}.`);
  const company = openCompany({ base, now, company: roles });
  const oldTown = (found, backup) => company.setEngineInfo({ old_town: { found, backup } });
  company.setEngineInfo({ real: true, version: require('../../package.json').version, process_version: roles.process.version });
  const anyTowns = Boolean(townsDir && fs.existsSync(townsDir));
  oldTown(anyTowns, null);
  // The old towns are copied and checked while the app is already open: many files take longer than the app
  // waits for its door. Nothing here ever writes to the original. Until the copy is whole the page says there is none yet.
  const closing = new AbortController();
  let copying = null;
  const copyTowns = async () => {
    let made;
    try { made = await backUpOldTownsInPieces({ townsDir, base, now, signal: closing.signal }); } catch (error) { made = { found: true, ok: false, why: error.message }; }
    if (closing.signal.aborted) return;
    if (made.found && !made.ok) say(`The old towns were not copied: ${made.why}.`);
    oldTown(made.found, made.ok ? { at: made.at, files: made.files } : null);
    onChange(null);
  };
  // Asked for only here, so a program that never opens a company never loads the start of Claude.
  const { createRunRole } = require('./run-role');
  const runRole = seams.runRole || createRunRole({ claude, work: path.join(base, 'runs') });
  const readUsage = seams.readUsage || runRole.readUsage || (async () => null);
  const orchestrator = createOrchestrator({
    company, roles, processes, runRole, readUsage,
    git: seams.git || require('./project-git'), tests: seams.tests || require('./project-tests'), web: seams.web || require('./web-read'),
    browsers: seams.browsers !== undefined ? seams.browsers : require('./page-check'), now, say,
  });
  // Without git nothing can be built, and that is said before a project starts and not in the middle of one.
  if (!seams.git) {
    const { openProject } = company;
    company.openProject = (given) => (findProgram('git', [base]) === null ? { ok: false, refused: [{ rule: 'git-missing', message: 'Git was not found on this computer.' }] } : openProject(given));
  }
  company.onChange((project) => onChange(project));
  return {
    company,
    // The door wakes the company once it listens; the first time, the copy of the old towns begins too.
    wake: () => { if (anyTowns && copying === null) copying = copyTowns(); return orchestrator.wake(); },
    async settled() { await copying; await orchestrator.settled(); },
    usage: readUsage,
    async close() { closing.abort(); await copying; await orchestrator.stop(); company.close(); },
  };
}

module.exports = { openCompanyDoor };
