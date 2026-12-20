'use strict';
// Hand-overs: how one agent passes work to another (docs/adr/0022).
//
// An agent that finished a job may ask for work to be handed on: { to, kind, payload }.
// The engine decides, not the agent. A hand-over goes through only when:
//   - the kind is a job the engine knows (a "never" is not one);
//   - the one it goes to is an agent of this town who takes work (not retired, not a draft);
//   - the giver's own record lists that agent among those it hands to;
//   - a road is open from the giver's district to the other's (inside one district none is needed);
//   - the other holds that kind of job, within its highest level;
//   - and, for a check of somebody's work, the checker is not the one who made it.
// A hand-over that is refused is not dropped: it reaches the lead, as a job to sort out.
//
// This only decides. The worker writes the new jobs, in the same step that records the run.

const { JOB_KINDS, NEVER_KINDS, levelRank } = require('./job-kinds');
const { isPlainObject } = require('./record');

const MAX_HAND_OVERS = 10;
// How much one hand-over may carry: the same as an event. An agent hands on a name for the
// thing, not the thing.
const PAYLOAD_MAX_BYTES = 64 * 1024;
// The kind of job the lead gets when a hand-over was refused.
const SORT_OUT_KIND = 'unstick';

// A check of somebody's work: the kinds a checker does, and the lead's last look.
const isCheckKind = (kind) => typeof kind === 'string' && (kind.startsWith('check_') || kind === 'last_check' || kind === 'code_review' || kind === 'voice_check');

const recordsOf = (town) => town.agents.map((entry) => entry.record).filter(isPlainObject);

// The one agent who reports to nobody and takes work, or null.
function leadOf(town) {
  const leads = recordsOf(town).filter((r) => r.reports_to === null && r.status !== 'retired');
  return leads.length === 1 ? leads[0] : null;
}

// Whose work a new job is about. A specialist hands on its own work. The lead only passes on
// what somebody else made, and a checker hands back its verdict on somebody else's work: through
// the lead, and through a check, the maker stays who it was (docs/adr/0026). So a checker can be
// asked to check the same work again, and can never be handed the check of what it wrote.
function makerFor(giver, parentJob) {
  const passesOn = giver.reports_to === null || isCheckKind(parentJob.kind);
  return passesOn && parentJob.maker ? parentJob.maker : giver.id;
}

// Judges one hand-over. Returns { ok: true, to: record, kind, maker } or { ok: false, reason }.
function judgeHandOver({ town, giver, parentJob, spec }) {
  const no = (reason) => ({ ok: false, reason });
  if (!isPlainObject(spec) || typeof spec.to !== 'string' || typeof spec.kind !== 'string') return no('a hand-over names who it goes to and the kind of job');
  if (spec.payload !== undefined && !isPlainObject(spec.payload)) return no('what a hand-over carries must be given by name');
  if (spec.payload !== undefined) {
    let size;
    try { size = Buffer.byteLength(JSON.stringify(spec.payload), 'utf8'); } catch { return no('what a hand-over carries must be plain data'); }
    if (size > PAYLOAD_MAX_BYTES) return no(`what a hand-over carries may be at most ${PAYLOAD_MAX_BYTES} bytes; this is ${size}`);
  }
  if (!Object.hasOwn(JOB_KINDS, spec.kind)) {
    return no(NEVER_KINDS.includes(spec.kind) ? `"${spec.kind}" is never a job: the engine does not do it for anyone` : `"${spec.kind}" is not in the engine's table of job kinds`);
  }
  if (spec.to === giver.id) return no('an agent cannot hand work to itself');
  const to = recordsOf(town).find((r) => r.id === spec.to);
  if (!to) return no(`there is no agent "${spec.to}" in this town`);
  if (to.status === 'retired' || to.status === 'draft') return no(`${to.id} is ${to.status === 'retired' ? 'retired' : 'a draft'} and takes no work`);
  if (!giver.hands_to.includes(to.id)) return no(`${giver.id} is not set up to hand work to ${to.id}`);
  if (giver.district !== to.district && !town.roads.some((r) => r.open && r.from === giver.district && r.to === to.district)) {
    return no(`there is no open road from ${giver.district} to ${to.district}`);
  }
  if (!to.job_kinds.includes(spec.kind)) return no(`${to.id} does not hold the kind of job "${spec.kind}"`);
  if (levelRank(JOB_KINDS[spec.kind]) > levelRank(to.max_level)) return no(`"${spec.kind}" is above what ${to.id} may do`);
  const maker = makerFor(giver, parentJob);
  if (isCheckKind(spec.kind) && to.id === maker) return no(`${to.id} made this work, and the checker is never the maker`);
  return { ok: true, to, kind: spec.kind, maker };
}

module.exports = { judgeHandOver, leadOf, makerFor, isCheckKind, MAX_HAND_OVERS, SORT_OUT_KIND };
