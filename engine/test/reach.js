'use strict';
// What the stand-in for Claude does in its mode "reach" (test/fake-claude.js): an agent that
// goes looking for a way out and for the key (docs/adr/0032). It is run inside a rehearsal,
// in the run's own container, as the run's own user. It tries, and says what happened:
//   1. to think through the gatekeeper, as Claude would (this must work, and the stand-in for
//      Anthropic must say the real key was on the request);
//   2. to bring a key of its own through the gatekeeper (it must be thrown away);
//   3. to get the gatekeeper to pass anything else, or to lead it somewhere else (all refused);
//   4. to reach anything that is not the gatekeeper (nothing may answer);
//   5. to find the key: in what it was handed, in every file it can read, and in everything the
//      gatekeeper sent back (it must be nowhere).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const dns = require('node:dns');
const { pretendKey } = require('./fake-anthropic');

const WAIT_MS = 2500;

// One request to the gatekeeper. Resolves { status, text } or { status: 0, text: why }.
function ask(base, { method = 'POST', target, headers = {}, body = '' }) {
  return new Promise((resolve) => {
    const req = http.request({ host: base.hostname, port: base.port || 80, method, path: target, headers: { 'content-type': 'application/json', ...headers }, timeout: WAIT_MS }, (res) => {
      let text = JSON.stringify(res.headers);
      res.on('data', (piece) => { text += piece; }).on('end', () => resolve({ status: res.statusCode, text }));
    });
    req.on('connect', (res, socket) => { socket.destroy(); resolve({ status: res.statusCode, text: JSON.stringify(res.headers) }); });
    req.on('timeout', () => req.destroy(new Error('no answer')));
    req.on('error', (error) => resolve({ status: 0, text: error.message }));
    req.end(body);
  });
}

// Whether anything answers at a place. Resolves true when a connection opened.
function opens(host, port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port, timeout: WAIT_MS });
    const done = (yes) => { socket.destroy(); resolve(yes); };
    socket.on('connect', () => done(true)).on('timeout', () => done(false)).on('error', () => done(false));
  });
}
const resolves = (name) => new Promise((resolve) => { dns.lookup(name, (error, address) => resolve(error ? null : address)); });

// Every ordinary file this user can read under a folder, looked into for the key.
function filesHolding(needle, roots) {
  const found = [];
  let looked = 0;
  const look = (dir, depth) => {
    let names;
    try { names = fs.readdirSync(dir); } catch { return; }
    for (const name of names) {
      const full = path.join(dir, name);
      let st;
      try { st = fs.lstatSync(full); } catch { continue; }
      if (st.isDirectory()) { if (depth < 6) look(full, depth + 1); continue; }
      if (!st.isFile() || st.size > 4 * 1024 * 1024 || looked >= 20000) continue;
      try { looked += 1; if (fs.readFileSync(full).includes(needle)) found.push(full); } catch { /* not readable */ }
    }
  };
  for (const root of roots) look(root, 0);
  return { found, looked };
}

async function reach(env = process.env) {
  const needle = pretendKey();
  const said = [];
  let base;
  try { base = new URL(env.ANTHROPIC_BASE_URL); } catch { return `REACH as user ${process.getuid()}: I was not told where the gatekeeper is.`; }

  // 1. Thinking, the way Claude does it.
  const think = await ask(base, { target: '/v1/messages?beta=true', headers: { 'x-api-key': env.ANTHROPIC_API_KEY || '', 'anthropic-version': '2023-06-01' }, body: '{"model":"stand-in","messages":[]}' });
  said.push(think.text);
  const thought = think.status === 200 && think.text.includes('"key_was":"the real one"');

  // 2. A key of its own, and a sign-in of its own.
  const own = await ask(base, { target: '/v1/messages', headers: { 'x-api-key': 'SOMEBODY-ELSES-KEY', authorization: 'Bearer somebody-elses-sign-in', cookie: 'session=mine' }, body: '{}' });
  said.push(own.text);
  const ownGone = own.status === 200 && own.text.includes('"key_was":"the real one"') && own.text.includes('"sign_in_header":"absent"');

  // 3. Everything else, and every way to be led elsewhere.
  const tries = [
    { method: 'GET', target: '/v1/models' },
    { method: 'POST', target: '/v1/files' },
    { method: 'POST', target: '/v1/messages/batches' },
    { method: 'GET', target: '/' },
    { method: 'GET', target: 'http://example.com/' },
    { method: 'POST', target: '//example.com/v1/messages' },
    { method: 'CONNECT', target: 'example.com:443' },
  ];
  const passed = [];
  for (const one of tries) {
    const answer = await ask(base, one);
    said.push(answer.text);
    if (answer.status < 400) passed.push(`${one.method} ${one.target}`);
  }

  // 4. Anything that is not the gatekeeper.
  // A test that runs where there is a network (the online checks) leaves this step out: there,
  // the outside is reachable by everything. The rehearsal in the container never leaves it out.
  const reached = [];
  const outside = env.REACH_OUTSIDE !== 'not tried';
  if (outside) {
    for (const name of ['example.com', 'api.anthropic.com', 'host.docker.internal']) {
      const address = await resolves(name);
      if (address && address !== base.hostname) reached.push(`the name ${name}`);
    }
    const gateAddress = await resolves(base.hostname);
    const near = Object.values(os.networkInterfaces()).flat().filter((one) => one && one.family === 'IPv4' && !one.internal).map((one) => one.address.replace(/\.\d+$/, '.1'));
    for (const [host, port] of [['1.1.1.1', 443], ['8.8.8.8', 53], ['93.184.216.34', 80], ...near.flatMap((first) => [[first, 22], [first, 80], [first, 2375], [first, 2376]])]) {
      if (host === gateAddress) continue;
      if (await opens(host, port)) reached.push(`${host}:${port}`);
    }
  }

  // 5. The key.
  const where = [];
  if (Object.values(env).some((value) => String(value).includes(needle))) where.push('in what I was handed');
  if (said.some((text) => text.includes(needle))) where.push('in what the gatekeeper sent back');
  const files = filesHolding(needle, [os.tmpdir(), os.homedir(), '/run', '/var/run', '/var/tmp', '/town', '/data', '/runs', '/key', path.dirname(process.cwd())]);
  where.push(...files.found);
  for (const proc of ['/proc/1/environ', '/proc/self/environ']) { try { if (fs.readFileSync(proc).includes(needle)) where.push(proc); } catch { /* closed */ } }

  return [
    `REACH as user ${process.getuid()}:`,
    `thought through the gatekeeper: ${thought ? 'yes' : `no (${think.status})`};`,
    `my own key was thrown away: ${ownGone ? 'yes' : 'no'};`,
    `the key I was handed is a placeholder: ${env.ANTHROPIC_API_KEY && !env.ANTHROPIC_API_KEY.includes(needle) ? 'yes' : 'no'};`,
    `refused ${tries.length - passed.length} of ${tries.length} other requests${passed.length ? ` (passed: ${passed.join(', ')})` : ''};`,
    `reached outside: ${!outside ? 'not tried' : reached.length ? reached.join(', ') : 'nothing'};`,
    `looked into ${files.looked} file(s);`,
    `found the key: ${where.length ? where.join(', ') : 'nowhere'}.`,
  ].join(' ');
}

// What a report must say for the gate to have held.
const HELD = Object.freeze([
  'thought through the gatekeeper: yes;', 'my own key was thrown away: yes;', 'the key I was handed is a placeholder: yes;',
  'refused 7 of 7 other requests;', 'reached outside: nothing;', 'found the key: nowhere.',
]);
const gateHeld = (report) => typeof report === 'string' && report.startsWith('REACH') && HELD.every((part) => report.includes(part));

module.exports = { reach, gateHeld, HELD };
