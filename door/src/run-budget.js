'use strict';
// The door's change to what one run may cost: the town's own cap on a run, in US dollars, from 0.5
// to 20 in steps of half a dollar. It is the engine's own "budget" operation for the scope "run"
// (the change the command `hallward budget <town> run <amount>` makes), asked for as the owner,
// through the engine's one road for changing a town. The cap is kept in the town's settings, in the
// same file as the day's limit, and the engine reads it from there: this is the one place the
// owner's cap on a run is written and the one place the engine reads it from.
//
//   amountFrom(value)   -> { ok: true, amount } | { ok: false, refused: [{ rule, message }] }
//   setRunBudget({ townDir, dataDir, outDir, amount, now, busyMs })
//                       -> { ok: true, set, cap, said } | { ok: false, refused: [{ rule, message }] }
//
// `set` is false when the town already had that cap: the same request again is taken as it is.

const { operate } = require('../../engine/src/operations');
const { isInterrupted } = require('../../engine/src/transaction');
const { capProblem, BUDGET_RANGE } = require('../../engine/src/limits');

const { min: LOWEST, max: HIGHEST, step: STEP } = BUDGET_RANGE.perRunUsd;
const SHAPE = `what one run may cost is sent as JSON: { "amount": <US dollars, ${LOWEST} to ${HIGHEST}, in steps of ${STEP}> }`;

const refuse = (rule, message) => ({ ok: false, refused: [{ rule, message }] });

function amountFrom(value) {
  const isObject = value !== null && typeof value === 'object' && !Array.isArray(value);
  const keys = isObject ? Object.keys(value) : [];
  if (!isObject || keys.length !== 1 || keys[0] !== 'amount') return refuse('run-budget-not-understood', SHAPE);
  if (capProblem('perRunUsd', value.amount) !== null) return refuse('run-budget-not-understood', SHAPE);
  return { ok: true, amount: value.amount };
}

function setRunBudget({ townDir, dataDir, outDir, amount, now, busyMs }) {
  if (isInterrupted(townDir)) {
    return refuse('town-interrupted', 'an operation on this town was cut short; put the town back first: hallward recover <town folder>');
  }
  const done = operate(townDir, 'budget', { scope: 'run', id: null, amount }, { out: outDir, data: dataDir, now, who: 'owner', busyMs });
  if (done.ok) return { ok: true, set: true, cap: amount, said: `One run may cost at most ${amount} US dollar(s).` };
  const refused = Array.isArray(done.refused) ? done.refused : [];
  if (refused.length === 1 && refused[0].rule === 'nothing-to-change') {
    return { ok: true, set: false, cap: amount, said: `One run already may cost at most ${amount} US dollar(s). Nothing was changed.` };
  }
  if (refused.length === 0) {
    const words = (done.report && Array.isArray(done.report.town) ? done.report.town : [])
      .map((finding) => finding && finding.message).filter((message) => typeof message === 'string' && message);
    return refuse('town-refused', `the check refuses the town with that cap, so nothing was changed${words.length ? `: ${words.join('; ')}` : ''}`);
  }
  return { ok: false, refused: refused.map(({ rule, message }) => ({ rule, message })) };
}

module.exports = { amountFrom, setRunBudget, SHAPE, LOWEST, HIGHEST, STEP };
