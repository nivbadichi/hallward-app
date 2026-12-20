'use strict';
// The owner's public key (docs/adr/0039 decision 4): what the door checks a signed slip against.
// The program that started the door hands it once, as the RSA modulus and exponent, big-endian,
// each as base64url text without padding. The door holds the key in memory only, sets it once
// per life, and never says it: a refusal names the rule, not the key.

const crypto = require('node:crypto');
const { canonicalBytes } = require('./slip');

const N_MIN_BYTES = 256;
const N_MAX_BYTES = 1024;
const E_MAX_BYTES = 8;
const PART_MAX_CHARS = 2048;

// Returns { ok: true, key, same(other): whether `other` is the same key } or { ok: false, reason }.
// Accepted: a modulus of 256 to 1024 bytes with its first bit set (2048 bits or more), and an odd
// exponent of at least 3 in at most 8 bytes; each written exactly in canonical base64url.
function parseOwnerKey(given) {
  const no = (reason) => ({ ok: false, reason });
  if (given === null || typeof given !== 'object') return no('the owner key is { n, e }, each in base64url');
  const n = canonicalBytes(given.n, { maxChars: PART_MAX_CHARS });
  const e = canonicalBytes(given.e, { maxChars: PART_MAX_CHARS });
  if (!n || !e) return no('the owner key must be written in canonical base64url, without padding');
  if (n.length < N_MIN_BYTES || n.length > N_MAX_BYTES) return no('the modulus must be 256 to 1024 bytes');
  if ((n[0] & 0x80) === 0) return no('the modulus must be 2048 bits or more: its first bit is set');
  if (e.length > E_MAX_BYTES) return no('the exponent is at most 8 bytes');
  if ((e[e.length - 1] & 1) === 0) return no('the exponent must be odd');
  if (BigInt(`0x${e.toString('hex')}`) < 3n) return no('the exponent must be at least 3');
  let key;
  try {
    key = crypto.createPublicKey({ key: { kty: 'RSA', n: given.n, e: given.e }, format: 'jwk' });
  } catch {
    return no('the owner key was not understood as an RSA public key');
  }
  if (key.asymmetricKeyType !== 'rsa') return no('the owner key must be an RSA key');
  const modulus = n.toString('hex');
  const exponent = BigInt(`0x${e.toString('hex')}`);
  return {
    ok: true,
    key,
    same: (other) => other.ok === true && other.modulus === modulus && other.exponent === exponent,
    modulus,
    exponent,
  };
}

// Whether `signature` (base64url text) is the owner's RSA PKCS#1 v1.5 signature with SHA-256 over
// exactly these bytes. Anything that is not exactly that is false.
function signedBy(key, bytes, signature) {
  const raw = canonicalBytes(signature, { maxChars: PART_MAX_CHARS });
  if (!raw) return false;
  try {
    return crypto.verify('sha256', bytes, key, raw) === true;
  } catch {
    return false;
  }
}

module.exports = { parseOwnerKey, signedBy };
