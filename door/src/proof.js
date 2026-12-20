'use strict';
// Proof is always asked (docs/adr/0037 decision 3, docs/adr/0038).
//
// For this first piece the proof is a token: a random one, made each time the door starts,
// written to one file in the town's private data folder (readable by its owner alone, where
// the system allows), and required on every request, in the Authorization header. Never in
// an address: an address ends up in histories and logs.
//
// A request that a browser page sends carries an Origin. One from a page that is not on the
// door's list is refused, even with the right token. A request with no Origin is decided by
// the token alone.
//
// The app on the person's own computer (docs/adr/0039 decision 3) makes the token itself at each
// launch and hands it to the door on standard input. Then no token file is written at all.
//
// Pairing with keys (ADR-0037 decision 4) is a later piece and is not built here.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const TOKEN_FILE = 'door-token';
const TOKEN_BYTES = 32;

// A token handed to the door by the program that started it (docs/adr/0039 decision 3): long
// enough that it cannot be guessed, and made only of characters that sit in a header unchanged.
const GIVEN_TOKEN = /^[A-Za-z0-9._~-]{32,512}$/;

// Why a token that was handed in may not be used, or null. The words never repeat the token.
function givenTokenProblem(token) {
  return typeof token === 'string' && GIVEN_TOKEN.test(token)
    ? null : 'a token handed to the door is 32 to 512 characters, each a letter, a digit or one of . _ ~ -';
}

function makeToken() {
  return crypto.randomBytes(TOKEN_BYTES).toString('hex');
}

// Writes the token to its file in the data folder, for its owner alone. Returns the file's path.
// It is written whole to a new file of its own (made for its owner alone from the first byte,
// never an existing one) and then renamed over the old file, so a reader finds the old token or
// the new one, never half of one, and never a file somebody else made with wider rights.
function writeToken(dataDir, token) {
  const dir = path.resolve(dataDir);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, TOKEN_FILE);
  const fresh = path.join(dir, `.${TOKEN_FILE}-${crypto.randomBytes(8).toString('hex')}`);
  try {
    fs.writeFileSync(fresh, `${token}\n`, { flag: 'wx', mode: 0o600 });
    fs.renameSync(fresh, file);
  } catch (error) {
    try { fs.unlinkSync(fresh); } catch { /* it was never made */ }
    throw error;
  }
  return file;
}

// The token a request brings, or null.
function tokenOf(req) {
  const said = req.headers.authorization;
  if (typeof said !== 'string') return null;
  const found = /^Bearer ([^\s]+)$/.exec(said.trim());
  return found ? found[1] : null;
}

// Whether the token a request brings is the door's. Compared in constant time.
function tokenMatches(given, token) {
  if (typeof given !== 'string' || typeof token !== 'string') return false;
  const a = Buffer.from(given, 'utf8');
  const b = Buffer.from(token, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Why a request is refused before anything is read, or null when it may go on.
// Returns { status, rule, message } so the answer never needs to name the token.
function proofProblem(req, { token, origins, hosts }) {
  const origin = req.headers.origin;
  if (origin !== undefined && !origins.includes(origin)) {
    return { status: 403, rule: 'origin-not-allowed', message: 'a page from this origin may not use the door' };
  }
  if (hosts && !hosts.includes(String(req.headers.host || '').toLowerCase())) {
    return { status: 403, rule: 'host-not-this-computer', message: 'the door answers only requests addressed to this computer' };
  }
  const given = tokenOf(req);
  if (given === null) return { status: 401, rule: 'no-token', message: 'every request needs the door\'s token, in the Authorization header' };
  if (!tokenMatches(given, token)) return { status: 401, rule: 'wrong-token', message: 'the token is not the door\'s' };
  return null;
}

// The names a request to a door on this port may be addressed to.
function loopbackHosts(port) {
  return [`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`];
}

module.exports = { makeToken, givenTokenProblem, writeToken, tokenOf, tokenMatches, proofProblem, loopbackHosts, TOKEN_FILE };
