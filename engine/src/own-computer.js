'use strict';
// A real run on the person's own computer (docs/adr/0040, docs/adr/0045).
//
// The one setting that lifts ADR-0027's refusal: the engine starts Claude without the wall only
// when the app asks for it by name, and in that setting the run is under these rules instead.
// It comes in two ways:
//   - the plan way (docs/adr/0045, the main way): the run is the person's own installed Claude
//     program, signed in by him to his own Claude plan in Claude's own window; no key is involved
//   - the key way (docs/adr/0040, the second way): the run is told the gatekeeper's address and
//     brings a launch secret in the key's place
// In both ways:
//   - every act of the run is looked at before it happens (act-guard.js)
//   - a run is told the smallest of one US dollar and what is left today in each of its purses and
//     in the day of this computer; the day of this computer is the lower of three dollars and the
//     town's own daily limit (ADR-0031, the owner's ruling of 2026-12-02, ADR-0045). Under a plan
//     the dollars are Claude's own estimate of use, not a charge: the rule is a ceiling on that
//     estimate. A run may pass its ceiling by what the step it is in costs.
// Nothing here starts anything or reads anything: it holds the numbers and the checks.

const { isAmount } = require('./limits');

// The most one run may cost, and the most the town may spend in one day, in this setting.
const OWN_COMPUTER_CEILINGS = Object.freeze({ perRunUsd: 1, perDayUsd: 3 });
// Below this nothing starts: a run told less than a cent could do nothing.
const CENT = 0.01;

const SECRET_SHAPE = /^[A-Za-z0-9_-]{32,256}$/;

// Why a launch secret cannot be used, or null. It is made by the app at each launch.
function secretProblem(secret) {
  if (typeof secret !== 'string' || !SECRET_SHAPE.test(secret)) return 'the launch secret is 32 to 256 letters, digits, dashes and underscores, made new at each launch';
  return null;
}

// Why an address cannot be the gatekeeper of this setting, or null: plain http, 127.0.0.1 and a
// port, nothing else. A gatekeeper anywhere but on this computer is never the one of this setting.
function ownGateProblem(address) {
  let url;
  try { url = new URL(String(address)); } catch { return 'the address of the gatekeeper could not be read'; }
  if (url.protocol !== 'http:') return 'the gatekeeper of the person\'s own computer is reached by http://, on this computer only';
  if (url.hostname !== '127.0.0.1') return 'the gatekeeper of the person\'s own computer is at 127.0.0.1 and nowhere else';
  if (!url.port) return 'the address of the gatekeeper needs its port';
  if (url.username || url.password || (url.pathname && url.pathname !== '/') || url.search || url.hash) return 'the address of the gatekeeper is a host and a port, with nothing after them';
  return null;
}

// The ceiling on one run in this setting: the town's own, and never more than one dollar.
function ownRunUsd(townPerRun) {
  return isAmount(townPerRun) ? Math.min(townPerRun, OWN_COMPUTER_CEILINGS.perRunUsd) : OWN_COMPUTER_CEILINGS.perRunUsd;
}

// The day of this computer: the lower of three dollars and the town's own daily limit, so a lower
// limit the owner set is the one that holds.
function ownDayUsd(settings) {
  const own = settings && isAmount(settings.budget_per_day) ? settings.budget_per_day : Infinity;
  return Math.min(OWN_COMPUTER_CEILINGS.perDayUsd, own);
}

// An amount in dollars cut down to whole cents. What a float adds up to a hair under a cent
// (1.8 taken from 2 is 0.19999999999999996) counts as that cent.
function centsDown(usd) {
  return Math.floor(usd * 100 + 1e-6) / 100;
}

module.exports = { OWN_COMPUTER_CEILINGS, CENT, secretProblem, ownGateProblem, ownRunUsd, ownDayUsd, centsDown };
