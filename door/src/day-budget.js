'use strict';
// The door's change to the town's money: the town's daily ceiling, in whole dollars from 1 to 20.
// It is the engine's own "budget" operation for the scope "town" (the change the command
// `hallward budget town <amount>` makes), asked for as the owner, through the engine's one road for
// changing a town. The door decides only what the page may ask for; the engine decides the rest.
//
//   amountFrom(value)   -> { ok: true, amount } | { ok: false, refused: [{ rule, message }] }
//   setDayBudget({ townDir, dataDir, outDir, amount, now, busyMs })
//                       -> { ok: true, set, ceiling, said }
//                        | { ok: false, refused: [{ rule, message }] }
//
// `set` is false when the town already had that ceiling: the same request again (a retry after a
// lost answer) is taken as it is and changes nothing.

const { operate } = require('../../engine/src/operations');
const { isInterrupted } = require('../../engine/src/transaction');

const LOWEST = 1;
const HIGHEST = 20;
const SHAPE = `the town's daily ceiling is sent as JSON: { "amount": <a whole number of dollars, ${LOWEST} to ${HIGHEST}> }`;

// The status a page understands for each refusal. What is not named here is the engine's own word
// that the town cannot take the change now: 409.
const STATUS = Object.freeze({
  'day-budget-not-understood': 400,
  'run-budget-not-understood': 400,
  'usage-guard-not-understood': 400,
  'town-busy': 503,
  'town-interrupted': 409,
  'town-refused': 409,
  // The folders the door was opened with are wrong: not the page's doing.
  'data-folder': 500,
  'output-folder': 500,
});

const refuse = (rule, message) => ({ ok: false, refused: [{ rule, message }] });
const statusOf = (rule) => STATUS[rule] || 409;

// Exactly { amount }: a whole number, 1 to 20, as a number (not as text). Nothing else is taken:
// not another scope, not an agent, not "none".
function amountFrom(value) {
  const isObject = value !== null && typeof value === 'object' && !Array.isArray(value);
  const keys = isObject ? Object.keys(value) : [];
  if (!isObject || keys.length !== 1 || keys[0] !== 'amount') return refuse('day-budget-not-understood', SHAPE);
  const { amount } = value;
  if (typeof amount !== 'number' || !Number.isInteger(amount) || amount < LOWEST || amount > HIGHEST) return refuse('day-budget-not-understood', SHAPE);
  return { ok: true, amount };
}

function setDayBudget({ townDir, dataDir, outDir, amount, now, busyMs }) {
  // The engine would put a cut operation back on its own before it changes anything. The door does
  // not: that is the owner's own command, so the town is refused here, as its reads are.
  if (isInterrupted(townDir)) {
    return refuse('town-interrupted', 'an operation on this town was cut short; put the town back first: hallward recover <town folder>');
  }
  const done = operate(townDir, 'budget', { scope: 'town', id: null, amount }, { out: outDir, data: dataDir, now, who: 'owner', busyMs });
  if (done.ok) return { ok: true, set: true, ceiling: amount, said: `The town has a daily budget of ${amount}.` };
  const refused = Array.isArray(done.refused) ? done.refused : [];
  // The town already had this ceiling: nothing to change, and nothing is wrong.
  if (refused.length === 1 && refused[0].rule === 'nothing-to-change') {
    return { ok: true, set: false, ceiling: amount, said: `The town already has a daily budget of ${amount}. Nothing was changed.` };
  }
  // The check refused the town as it would be: the operation lists no rule of its own, and the
  // check's own words say why (the usual one: the districts' shares add up to more than the ceiling).
  if (refused.length === 0) {
    const words = (done.report && Array.isArray(done.report.town) ? done.report.town : [])
      .map((finding) => finding && finding.message).filter((message) => typeof message === 'string' && message);
    return refuse('town-refused', `the check refuses the town with that ceiling, so nothing was changed${words.length ? `: ${words.join('; ')}` : ''}`);
  }
  return { ok: false, refused: refused.map(({ rule, message }) => ({ rule, message })) };
}

module.exports = { amountFrom, setDayBudget, statusOf, SHAPE, LOWEST, HIGHEST };
