'use strict';
// Where the door may listen (docs/adr/0037, docs/adr/0038).
//
// The door listens on this computer only: the loopback address, 127.0.0.1, or ::1. Any other
// address would let another computer knock, so it is refused before anything listens, with
// the reason, unless the setting that allows it was given on purpose.
//
// A name such as "localhost" is refused as well: a name can be pointed elsewhere, the address
// itself cannot.

const LOOPBACK = Object.freeze(['127.0.0.1', '::1']);
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 4790;
const BEYOND_FLAG = '--beyond-this-computer';

// Why the door may not listen on this address, or null when it may.
function reachProblem(host, { beyond = false } = {}) {
  if (typeof host !== 'string' || !host.trim()) return 'no address to listen on was given';
  if (LOOPBACK.includes(host)) return null;
  if (beyond === true) return null;
  return `the door listens only on this computer (${LOOPBACK.join(' or ')}). "${host}" could let another computer reach it, `
    + `so nothing was opened. To allow that on purpose, give the setting ${BEYOND_FLAG}`;
}

// Why a port may not be used, or null. 0 asks the system for a free one (the tests do).
function portProblem(port) {
  return Number.isInteger(port) && port >= 0 && port <= 65535 ? null : 'the port is a whole number from 0 to 65535';
}

module.exports = { reachProblem, portProblem, LOOPBACK, DEFAULT_HOST, DEFAULT_PORT, BEYOND_FLAG };
