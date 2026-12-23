'use strict';
// The door's change to where HallWard pauses new work on the owner's own Claude plan (docs/adr/0050):
// a share of his two Claude limits, from 50 to 95 percent in steps of five. It is the engine's own
// "budget" operation for the scope "usage" (the change the command `hallward budget <town> usage
// <percent>` makes), asked for as the owner, through the engine's one road for changing a town. The
// line is kept in the town's settings (usage_guard.pause_pct); the engine reads it from there, and
// there is no way to switch the guard off: the lowest and highest values are the whole range.
//
//   pauseFrom(value)   -> { ok: true, pause } | { ok: false, refused: [{ rule, message }] }
//   setUsageGuard({ townDir, dataDir, outDir, pause, now, busyMs })
//                      -> { ok: true, set, pause, said } | { ok: false, refused: [{ rule, message }] }

const { operate } = require('../../engine/src/operations');
const { isInterrupted } = require('../../engine/src/transaction');
const { pauseProblem, USAGE_RANGE } = require('../../engine/src/usage');

const SHAPE = `where HallWard pauses is sent as JSON: { "pause": <percent of your Claude limits, ${USAGE_RANGE.min} to ${USAGE_RANGE.max}, in steps of ${USAGE_RANGE.step}> }`;
const refuse = (rule, message) => ({ ok: false, refused: [{ rule, message }] });

function pauseFrom(value) {
  const isObject = value !== null && typeof value === 'object' && !Array.isArray(value);
  const keys = isObject ? Object.keys(value) : [];
  if (!isObject || keys.length !== 1 || keys[0] !== 'pause') return refuse('usage-guard-not-understood', SHAPE);
  if (pauseProblem(value.pause) !== null) return refuse('usage-guard-not-understood', SHAPE);
  return { ok: true, pause: value.pause };
}

function setUsageGuard({ townDir, dataDir, outDir, pause, now, busyMs }) {
  if (isInterrupted(townDir)) {
    return refuse('town-interrupted', 'an operation on this town was cut short; put the town back first: hallward recover <town folder>');
  }
  const done = operate(townDir, 'budget', { scope: 'usage', id: null, amount: pause }, { out: outDir, data: dataDir, now, who: 'owner', busyMs });
  if (done.ok) return { ok: true, set: true, pause, said: `HallWard pauses new work when either of your Claude limits is ${pause} percent used.` };
  const refused = Array.isArray(done.refused) ? done.refused : [];
  if (refused.length === 1 && refused[0].rule === 'nothing-to-change') {
    return { ok: true, set: false, pause, said: `HallWard already pauses at ${pause} percent. Nothing was changed.` };
  }
  if (refused.length === 0) {
    const words = (done.report && Array.isArray(done.report.town) ? done.report.town : [])
      .map((finding) => finding && finding.message).filter((message) => typeof message === 'string' && message);
    return refuse('town-refused', `the check refuses the town with that line, so nothing was changed${words.length ? `: ${words.join('; ')}` : ''}`);
  }
  return { ok: false, refused: refused.map(({ rule, message }) => ({ rule, message })) };
}

module.exports = { pauseFrom, setUsageGuard, SHAPE };
