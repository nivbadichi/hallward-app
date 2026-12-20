'use strict';
// The agent a job is pinned to: the record, the face and the instructions exactly as they were
// at the version the job was made with (docs/adr/0017).
//
// A job remembers the version of its agent. When the owner edits the agent while the job waits,
// the job still belongs to the version it was made with, and the next job to the new one.
// The town keeps every version an agent has left (registry/versions/<id>/<n>/, docs/adr/0012),
// and the agent's own files hold the version it is at now.
//
// This only reads. It never chooses a version by itself: when the pinned one cannot be found,
// it says so, and the job does not run on something else.

const fs = require('node:fs');
const path = require('node:path');
const { loadTown } = require('./town');
const { isInterrupted } = require('./transaction');
const { ID_PATTERN, isPlainObject } = require('./record');

// Returns { id, version, record, persona, instructions, from } or { why }.
// from is 'the town' when the pinned version is the agent's current one, 'a kept version' otherwise.
function pinnedAgent(townDir, job) {
  const id = job && job.agent;
  const version = job && job.agent_version;
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) return { why: `"${id}" is not the id of an agent` };
  if (!Number.isInteger(version) || version < 1) return { why: `the job is not pinned to a version of "${id}"` };
  if (isInterrupted(townDir)) return { why: 'an operation on this town was cut short; put the town back first' };

  const town = loadTown(townDir);
  const entry = town.agents.find((agent) => agent.file === `${id}.json`);
  const current = entry && isPlainObject(entry.record) && entry.record.id === id ? entry.record : null;
  if (current && current.version === version) {
    const persona = typeof current.persona === 'string' ? town.readText(current.persona) : null;
    const instructions = typeof current.instructions === 'string' ? town.readText(current.instructions) : null;
    if (persona === null || instructions === null) return { why: `the face or the instructions of "${id}" cannot be read` };
    return { id, version, record: structuredClone(current), persona, instructions, from: 'the town' };
  }

  const kept = path.join(town.dir, 'registry', 'versions', id, String(version));
  try {
    const record = JSON.parse(fs.readFileSync(path.join(kept, 'record.json'), 'utf8'));
    if (!isPlainObject(record) || record.id !== id || record.version !== version) {
      return { why: `the kept version ${version} of "${id}" does not hold that version` };
    }
    return {
      id,
      version,
      record,
      persona: fs.readFileSync(path.join(kept, 'persona.md'), 'utf8'),
      instructions: fs.readFileSync(path.join(kept, 'instructions.md'), 'utf8'),
      from: 'a kept version',
    };
  } catch {
    return { why: `version ${version} of "${id}" is not among the versions the town keeps${current ? ` (it is at version ${current.version} now)` : ''}` };
  }
}

module.exports = { pinnedAgent };
