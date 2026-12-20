'use strict';
// Events, and the one gate through which an event becomes work (docs/adr/0015).
//
//   takeEvent({ townDir, dataDir, event: { source, type, key, payload }, now })
//
// An event is stored once. Two events are the same when they have the same source and the same
// key: the key is the source's own name for what happened (the id of a message, the number of a
// run, the time slot of a clock tick). An event with no key cannot be told from its repeat, so
// it is refused. The first one to arrive is the one kept; a repeat changes nothing.
//
// A new event is shown to every trigger of the town. All of it happens in one step of the data
// file: the event, every job it makes and every line of the timeline are written together or
// not at all, so a stop in the middle can never leave an event that has lost its jobs.
//
// Nothing here starts a job. Jobs are made and wait in the queue.

const { tx } = require('./store');
const { createQueue } = require('./jobs');
const { levelOf } = require('./job-kinds');
const { loadTown } = require('./town');
const { checkTown } = require('./checker');
const { isInterrupted } = require('./transaction');
const { targetOf } = require('./triggers');
const { dataFolderProblem, withTownHeld } = require('./data-folder');
const { isPlainObject } = require('./record');
const { maxTriesOf } = require('./limits');

const WORD = /^[a-z][a-z0-9_-]*$/;
const KEY_MAX = 200;
const PAYLOAD_MAX_BYTES = 64 * 1024;

const WORK_REFUSALS = Object.freeze({
  input: 'event-not-understood',
  data: 'data-folder',
  busy: 'town-busy',
  interrupted: 'town-interrupted',
  town: 'town-refused',
});

function createEvents(db, { now = () => Date.now() } = {}) {
  const q = {
    insert: db.prepare('INSERT INTO events (ts, source, type, key, payload_json) VALUES (?, ?, ?, ?, ?)'),
    byKey: db.prepare('SELECT id FROM events WHERE source = ? AND key = ?'),
    get: db.prepare('SELECT * FROM events WHERE id = ?'),
    recent: db.prepare('SELECT * FROM events ORDER BY id DESC LIMIT ?'),
  };
  const row = (r) => r && { ...r, payload: JSON.parse(r.payload_json) };

  // Stores an event. Returns { id, created }; created is false when (source, key) was seen before.
  function record({ source, type, key, payload = {} }) {
    if (!source || !type) throw new Error('record: source and type are required');
    if (key === undefined || key === null || String(key) === '') throw new Error('record: an event needs a key, the source\'s own name for what happened');
    return tx(db, () => {
      const hit = q.byKey.get(source, String(key));
      if (hit) return { id: hit.id, created: false };
      const r = q.insert.run(now(), source, type, String(key), JSON.stringify(payload));
      return { id: Number(r.lastInsertRowid), created: true };
    });
  }

  return { record, get: (id) => row(q.get.get(id)), recent: (n = 50) => q.recent.all(n).map(row) };
}

function eventProblem(event) {
  if (!isPlainObject(event)) return 'an event is given with its source, type and key';
  if (typeof event.source !== 'string' || !WORD.test(event.source)) return 'the source of an event is a lower-case word';
  if (typeof event.type !== 'string' || !WORD.test(event.type)) return 'the type of an event is a lower-case word';
  if (typeof event.key !== 'string' || !event.key.trim() || event.key.length > KEY_MAX) {
    return `an event needs a key of 1 to ${KEY_MAX} characters: the source's own name for what happened, so that its repeat can be recognised`;
  }
  if (event.payload !== undefined) {
    if (!isPlainObject(event.payload)) return 'what an event carries must be given by name';
    let size;
    try { size = Buffer.byteLength(JSON.stringify(event.payload), 'utf8'); } catch { return 'what an event carries must be plain data'; }
    if (size > PAYLOAD_MAX_BYTES) return `what an event carries may be at most ${PAYLOAD_MAX_BYTES} bytes; this is ${size}. A source hands over a name for the thing, not the thing`;
  }
  return null;
}

// Takes one event into the town: stores it, and when it is new, makes the jobs its triggers ask for.
// Returns { ok: true, eventId, created, jobs: [{ id, trigger, agent, kind, level }], skipped: [{ trigger, why }] }
// or { ok: false, refused: [{ rule, message }] }. When refused, nothing was stored, so the
// source may bring the same event again later and nothing is lost.
function takeEvent({ townDir, dataDir, event, now, busyMs } = {}) {
  const refused = (rule, message, extra = {}) => ({ ok: false, refused: [{ rule, message }], ...extra });
  const at = new Date(now);
  if (now === undefined || now === null || Number.isNaN(at.getTime())) throw new Error('taking an event needs the time, passed in');
  const ms = at.getTime();

  const bad = eventProblem(event);
  if (bad) return refused(WORK_REFUSALS.input, bad);
  const wrongPlace = dataFolderProblem(townDir, dataDir);
  if (wrongPlace) return refused(WORK_REFUSALS.data, wrongPlace);

  const held = withTownHeld(dataDir, (db) => {
    // A town with an operation cut short is not a town yet: no work is made on it (docs/adr/0010).
    if (isInterrupted(townDir)) {
      return refused(WORK_REFUSALS.interrupted, 'an operation on this town was cut short; put the town back first: hallward recover <town folder>');
    }
    const town = loadTown(townDir);
    const report = checkTown(town);
    if (!report.ok) return refused(WORK_REFUSALS.town, 'the check refuses this town, so no work is made on it', { report, town });

    const clock = () => ms;
    const events = createEvents(db, { now: clock });
    const queue = createQueue(db, { now: clock });
    const line = db.prepare('INSERT INTO timeline (ts, agent, job_id, kind, text) VALUES (?, ?, ?, ?, ?)');

    const { id: eventId, created } = events.record(event);
    if (!created) return { ok: true, eventId, created: false, jobs: [], skipped: [] };

    const payload = isPlainObject(event.payload) ? event.payload : {};
    const jobs = [];
    const skipped = [];
    const skip = (trigger, agent, why) => {
      skipped.push({ trigger: trigger.id, why });
      line.run(ms, agent, null, 'trigger_skipped', `event ${eventId} (${event.source}/${event.type}): trigger "${trigger.id}" made no job, because ${why}`);
    };

    for (const trigger of town.triggers) {
      if (trigger.status === 'closed' || trigger.source !== event.source || trigger.type !== event.type) continue;
      if (trigger.status === 'paused') { skip(trigger, null, 'the trigger is paused'); continue; }
      const target = targetOf(town, trigger);
      if (!target.agent) { skip(trigger, null, target.why); continue; }
      const agent = target.agent;
      // A draft takes no work until the owner activates it. A paused agent's job is made and waits.
      if (agent.status === 'draft') { skip(trigger, agent.id, `${agent.id} is still a draft`); continue; }

      // Who gets the job and what kind it is come from the trigger alone. From the event the
      // job takes only the names the trigger lists, and never a kind, an agent or a level.
      const handed = {};
      for (const name of trigger.pass) if (Object.hasOwn(payload, name)) handed[name] = payload[name];
      const { id } = queue.enqueue({
        agent: agent.id,
        kind: trigger.kind,
        priority: trigger.priority,
        due: trigger.due_in_minutes === null ? null : ms + trigger.due_in_minutes * 60 * 1000,
        payload: handed,
        idemKey: `event:${eventId}:${trigger.id}`,
        eventId,
        trigger: trigger.id,
        // The job is pinned to the agent as it is at this moment (docs/adr/0017).
        agentVersion: agent.version,
        // Everything that grows out of this event is one project (docs/adr/0022).
        project: `${event.source}:${event.key}`,
        // How often it is tried before it is given up is the agent's own limit (docs/adr/0023).
        maxAttempts: maxTriesOf(agent),
      });
      jobs.push({ id, trigger: trigger.id, agent: agent.id, kind: trigger.kind, level: levelOf(trigger.kind), waits: agent.status === 'paused' });
      line.run(ms, agent.id, id, 'job_made', `event ${eventId} (${event.source}/${event.type}): trigger "${trigger.id}" made job ${id} (${trigger.kind}) for ${agent.id}${agent.status === 'paused' ? ', who is paused, so it waits' : ''}`);
    }
    return { ok: true, eventId, created: true, jobs, skipped };
  }, { busyMs });

  if (held.busy) return refused(WORK_REFUSALS.busy, 'another program is changing this town right now; the event was not taken, bring it again');
  return held.result;
}

module.exports = { createEvents, takeEvent, eventProblem, WORK_REFUSALS };
