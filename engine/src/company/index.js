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
const { backUpOldTowns } = require('./migrate-town');

function openCompanyDoor({ base, townsDir = null, claude = 'claude', say = () => {}, onChange = () => {}, now = Date.now, seams = {} }) {
  const roles = loadCompany();
  fs.mkdirSync(base, { recursive: true });
  // The old towns are copied and checked before anything new is written; the original is left as it is.
  let backup = null;
  if (townsDir && fs.existsSync(townsDir)) {
    try { backup = backUpOldTowns({ townsDir, base, now }); } catch (error) { say(`The old towns were not copied: ${error.message}.`); }
  }
  const company = openCompany({ base, now, company: roles });
  company.setEngineInfo({ real: true, version: require('../../package.json').version, process_version: roles.process.version, old_town: { found: Boolean(townsDir && fs.existsSync(townsDir)), backup: backup && backup.ok ? { at: backup.at, files: backup.files } : null } });
  // Asked for only here, so a program that never opens a company never loads the start of Claude.
  const { createRunRole } = require('./run-role');
  const runRole = seams.runRole || createRunRole({ claude, work: path.join(base, 'runs') });
  const readUsage = seams.readUsage || runRole.readUsage || (async () => null);
  const orchestrator = createOrchestrator({
    company, roles, processes, runRole, readUsage,
    git: seams.git || require('./project-git'), tests: seams.tests || require('./project-tests'), web: seams.web || require('./web-read'), now, say,
  });
  company.onChange((project) => onChange(project));
  return {
    company,
    wake: () => orchestrator.wake(),
    settled: () => orchestrator.settled(),
    usage: readUsage,
    async close() { await orchestrator.stop(); company.close(); },
  };
}

module.exports = { openCompanyDoor };
