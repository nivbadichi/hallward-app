'use strict';
// The engine's table of job kinds and the level each one runs at.
// It lives in code on purpose (docs/adr/0007): a level is never taken from anything read,
// so no edited file and no text an agent meets can raise what a kind of job may do.
//
// Levels, lowest first:
//   alone  the agent does it and records it
//   tell   the agent does it and shows the owner
//   ask    the job parks until the owner says yes
// Never a job kind at all: delete, move money, change a security setting, lift the freeze.

const LEVELS = Object.freeze(['alone', 'tell', 'ask']);

const TELL = [
  'morning_brief', 'weekly_review', 'week_plan', 'semester_plan', 'calendar_entry',
  'draft_reply', 'file_document', 'build_slice', 'open_change_request', 'project_pnl',
  'monthly_budget', 'town_cost_report', 'draft_post', 'content_plan', 'career_draft',
  'study_plan',
];

const ASK = ['release_go', 'release', 'send_or_post'];

const ALONE = [
  'intake', 'plan_project', 'hand_out', 'last_check', 'answer_owner', 'unstick',
  'triage_email', 'deadline_check', 'check_dates', 'research',
  'code_review', 'debug', 'health_check', 'cost_watch', 'check_feasibility',
  'score_idea', 'unit_economics', 'check_cost',
  'voice_check', 'launch_plan', 'check_reception',
  'secret_scan', 'signin_review', 'exposure_review', 'terms_summary', 'check_risk',
  'explain', 'quiz', 'map_course', 'check_facts',
];

const table = {};
for (const kind of ALONE) table[kind] = 'alone';
for (const kind of TELL) table[kind] = 'tell';
for (const kind of ASK) table[kind] = 'ask';

const JOB_KINDS = Object.freeze(table);

// What is never a kind of job. They are named so a refusal can say why, and so a test can prove
// that no table, trigger or event can ever make one.
const NEVER_KINDS = Object.freeze(['delete', 'move_money', 'change_security', 'lift_freeze']);

// The level of a kind of job, from this table and from nothing else. A kind that is not in the
// table has no level and cannot be a job at all.
function levelOf(kind) {
  if (typeof kind !== 'string' || !Object.hasOwn(JOB_KINDS, kind)) {
    throw new Error(NEVER_KINDS.includes(kind)
      ? `"${kind}" is never a job: the engine does not do it for anyone`
      : `"${kind}" is not in the engine's table of job kinds`);
  }
  return JOB_KINDS[kind];
}

// 0 for alone, 1 for tell, 2 for ask; -1 for a word that is not a level.
function levelRank(level) {
  return LEVELS.indexOf(level);
}

module.exports = { LEVELS, JOB_KINDS, NEVER_KINDS, levelRank, levelOf };
