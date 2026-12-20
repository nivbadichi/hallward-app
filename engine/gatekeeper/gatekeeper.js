'use strict';
// The gatekeeper: the one door between a run and Anthropic (docs/adr/0032).
//
// A run of an agent may read files and run commands, so whatever key it runs with it can read,
// and whatever it can reach on the network it can send that key to (the security review's
// finding 2). So the key is not given to the run at all. The run is told to send its requests
// here (ANTHROPIC_BASE_URL), with a placeholder where the key would be. This program, which
// runs outside the run's container, takes the placeholder off, puts the real key on, and sends
// the request to Anthropic and nowhere else. The run's container has no other way out.
//
// It is a program of its own and no part of the engine uses it: the engine still listens to
// nothing. It has no dependencies. What it holds to, each with a test:
// - It sends to one fixed place. Nothing a request carries can choose another.
// - It passes only the requests Claude needs to think (the list below); everything else is
//   refused here and never reaches Anthropic.
// - Whatever key or sign-in a request brings is thrown away, so a run cannot use somebody
//   else's account through this door to carry things out.
// - It is no open door to the network: asking it to tunnel or to fetch another address is refused.
// - The key is read once, from a file, and is never printed, logged or sent back.

const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');

// The launch secret of the person's own computer (docs/adr/0040): the app makes it new at each
// launch, 32 to 256 letters, digits, dashes and underscores. The gatekeeper uses nothing of the
// engine, so this is its own copy of the rule (a test holds that the two agree).
const SECRET_SHAPE = /^[A-Za-z0-9_-]{32,256}$/;
const secretProblem = (secret) => (typeof secret === 'string' && SECRET_SHAPE.test(secret) ? null
  : 'the launch secret is 32 to 256 letters, digits, dashes and underscores, made new at each launch');
// Whether two texts are the same, taking as long for every difference (a secret is never compared with ===).
function sameText(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  let diff = x.length ^ y.length;
  for (let i = 0; i < y.length; i += 1) diff |= (x[i % Math.max(x.length, 1)] ?? 0) ^ y[i];
  return diff === 0;
}

// Where requests go. The program's own start (main) uses exactly this; only a test or a
// rehearsal builds a gatekeeper that points at a stand-in.
const ANTHROPIC = Object.freeze({ protocol: 'https:', host: 'api.anthropic.com', port: 443 });

// What a run may ask of Anthropic through this door: thinking, and counting the size of a request.
const ALLOWED = Object.freeze([
  Object.freeze({ method: 'POST', path: '/v1/messages' }),
  Object.freeze({ method: 'POST', path: '/v1/messages/count_tokens' }),
]);

// Headers that never pass: any key or sign-in the request brought, and the ones that belong to
// one connection only.
const NEVER_PASSED = new Set([
  'x-api-key', 'authorization', 'proxy-authorization', 'cookie', 'host',
  'connection', 'keep-alive', 'proxy-connection', 'te', 'trailer', 'transfer-encoding', 'upgrade',
]);
const NEVER_RETURNED = new Set(['connection', 'keep-alive', 'proxy-connection', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'set-cookie']);

const HEALTH_PATH = '/gatekeeper/health';
const DEFAULT_MAX_BODY = 32 * 1024 * 1024;
const DEFAULT_UPSTREAM_LIMIT_MS = 15 * 60 * 1000;

// A key as it is read from its file: one line, no blanks inside, not empty, not huge.
function readKeyFile(file) {
  if (typeof file !== 'string' || !file) throw new Error('the gatekeeper needs the file that holds the key (GATEKEEPER_KEY_FILE)');
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { throw new Error('the file that holds the key could not be read'); }
  const key = text.trim();
  if (!key) throw new Error('the file that holds the key is empty');
  if (/\s/.test(key) || key.length > 512) throw new Error('the file that holds the key must hold one key on one line and nothing else');
  return key;
}

// Why a request is refused, as { status, why }, or null when it may pass.
function refusal(method, url) {
  // A request for a whole address ("GET http://elsewhere/") is somebody trying to use this as a way out.
  if (typeof url !== 'string' || !url.startsWith('/') || url.startsWith('//')) return { status: 403, why: 'this door leads to Anthropic only' };
  const path = url.split('?')[0];
  if (!ALLOWED.some((rule) => rule.method === method && rule.path === path)) return { status: 403, why: 'this request is not one a run may make' };
  return null;
}

// upstream: where requests go ({ protocol, host, port }). key: the real key. log: one line per request.
//
// ownComputer: { secret }, for the person's own computer (docs/adr/0040). There the gatekeeper is
// no longer behind a closed network, so each request must bring the launch secret where a key
// would go (the x-api-key header: that is where Claude puts the key it was handed), and a
// request that carries an Origin (a web page's) or is addressed to anything but this computer is
// refused before anything else is looked at. The secret is taken off like any key a run brings.
function createGatekeeper({ key, upstream = ANTHROPIC, log = () => {}, maxBody = DEFAULT_MAX_BODY, upstreamLimitMs = DEFAULT_UPSTREAM_LIMIT_MS, ownComputer = null } = {}) {
  if (typeof key !== 'string' || !key || /\s/.test(key)) throw new Error('the gatekeeper needs the key it adds');
  if (ownComputer !== null) {
    const wrong = ownComputer && typeof ownComputer === 'object' ? secretProblem(ownComputer.secret) : 'the setting for the person\'s own computer is { secret }';
    if (wrong) throw new Error(wrong);
    if (ownComputer.secret === key) throw new Error('the launch secret and the key are never the same');
  }
  const brings = (req) => {
    const given = req.headers['x-api-key'];
    return typeof given === 'string' && sameText(given, ownComputer.secret);
  };
  const send = upstream.protocol === 'https:' ? https.request : http.request;

  const refuse = (req, res, status, why) => {
    log(`${req.method} ${String(req.url || '').split('?')[0].slice(0, 120)} -> ${status} refused`);
    const body = JSON.stringify({ type: 'error', error: { type: 'gatekeeper_refused', message: why } });
    res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), connection: 'close' });
    res.end(body);
    // What was being sent with a refused request is not read.
    req.resume();
  };

  const server = http.createServer((req, res) => {
    if (ownComputer) {
      // A web page's request carries an Origin; a page can be made to ask for anything, so none is answered.
      if (req.headers.origin !== undefined) { refuse(req, res, 403, 'a web page may not use this door'); return; }
      // Only a request addressed to this computer by its own name (the answer to a page that points another name here).
      if (!/^(127\.0\.0\.1|localhost)(:[0-9]{1,5})?$/i.test(String(req.headers.host || ''))) { refuse(req, res, 403, 'this door answers requests addressed to this computer only'); return; }
      if (!brings(req)) { refuse(req, res, 401, 'this door takes the launch secret of this run'); return; }
    }
    if (req.method === 'GET' && req.url === HEALTH_PATH) {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end(ownComputer ? 'the gatekeeper is up and holds a key\n' : 'the gatekeeper is up\n');
      return;
    }
    const no = refusal(req.method, req.url);
    if (no) { refuse(req, res, no.status, no.why); return; }
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > maxBody) { refuse(req, res, 413, 'the request is too large'); return; }

    const headers = {};
    for (const [name, value] of Object.entries(req.headers)) if (!NEVER_PASSED.has(name)) headers[name] = value;
    headers.host = upstream.host;
    headers['x-api-key'] = key;

    // open: nothing has come back yet. answered: Anthropic's answer is on its way to the run.
    // failed: this door has already said no.
    let state = 'open';
    const out = send({ protocol: upstream.protocol, host: upstream.host, port: upstream.port, method: req.method, path: req.url, headers, timeout: upstreamLimitMs }, (answer) => {
      if (state !== 'open') { answer.resume(); return; }
      const back = {};
      for (const [name, value] of Object.entries(answer.headers)) if (!NEVER_RETURNED.has(name)) back[name] = value;
      state = 'answered';
      log(`${req.method} ${req.url.split('?')[0]} -> ${answer.statusCode}`);
      res.writeHead(answer.statusCode, back);
      answer.pipe(res);
    });
    const fail = (status, why) => {
      if (state === 'failed') return;
      // An answer that broke off half way cannot be mended: the connection is closed.
      if (state === 'answered') { state = 'failed'; res.destroy(); return; }
      state = 'failed';
      refuse(req, res, status, why);
      out.destroy();
    };
    out.on('timeout', () => fail(504, 'Anthropic did not answer in time'));
    // What went wrong on the way is never passed back: it could name what the request carried.
    out.on('error', () => fail(502, 'Anthropic could not be reached'));
    res.on('close', () => { if (!res.writableEnded) out.destroy(); });

    let got = 0;
    req.on('data', (piece) => {
      got += piece.length;
      if (got > maxBody) { req.unpipe(out); fail(413, 'the request is too large'); }
    });
    req.pipe(out);
  });

  // No tunnels and no change of protocol: both are ways to talk to somewhere else through here.
  server.on('connect', (req, socket) => {
    log(`CONNECT ${String(req.url || '').slice(0, 120)} -> 405 refused`);
    socket.end('HTTP/1.1 405 Method Not Allowed\r\nconnection: close\r\ncontent-length: 0\r\n\r\n');
  });
  server.on('upgrade', (req, socket) => {
    log(`UPGRADE ${String(req.url || '').split('?')[0].slice(0, 120)} -> 405 refused`);
    socket.end('HTTP/1.1 405 Method Not Allowed\r\nconnection: close\r\ncontent-length: 0\r\n\r\n');
  });
  return server;
}

// The program: reads the key from its file, listens, and sends to Anthropic. Nothing it is
// given can point it anywhere else.
function main(env = process.env) {
  let key;
  try { key = readKeyFile(env.GATEKEEPER_KEY_FILE); } catch (error) { console.error(`The gatekeeper did not start: ${error.message}.`); return 1; }
  const port = env.GATEKEEPER_PORT === undefined ? 8080 : Number(env.GATEKEEPER_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) { console.error('The gatekeeper did not start: GATEKEEPER_PORT is not a port.'); return 1; }
  const server = createGatekeeper({ key, log: (line) => console.log(`${new Date().toISOString()} ${line}`) });
  server.listen(port, env.GATEKEEPER_HOST || '0.0.0.0', () => console.log(`The gatekeeper is up on port ${port}. It sends to ${ANTHROPIC.host} only.`));
  const stop = () => server.close(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  return 0;
}

// ---- On the person's own computer (docs/adr/0040) ----
//
//   node gatekeeper.js --own-computer
//
// The app that starts it hands the key and the launch secret on standard input, two lines, in
// this order and nothing else before them:
//   key <the key>
//   secret <the launch secret>
// The key is one line, no blanks, at most 512 characters. The secret is 32 to 256 letters, digits,
// dashes and underscores, made new by the app at each launch, and never the key. Nothing is read
// from a file, and no file is written: the key is held in memory only, and is never printed or
// logged. The gatekeeper listens on 127.0.0.1 on a port the system picks, and says which as the
// first line of standard output: HALLWARD_GATEKEEPER_PORT=<number>. When standard input ends, the
// program that started it is gone, and the gatekeeper closes. A run brings the secret in the
// x-api-key header, where a key would go; GET /gatekeeper/health with it answers whether the
// gatekeeper is up and holds a key. The settings GATEKEEPER_KEY_FILE, GATEKEEPER_HOST and
// GATEKEEPER_PORT do not go with this mode: the gatekeeper does not start if one is set.
const OWN_FLAG = '--own-computer';
const PORT_LINE = 'HALLWARD_GATEKEEPER_PORT=';
const KEY_WORD = 'key';
const SECRET_WORD = 'secret';
const HANDED_LINE_MAX = 1024;

// Reads the two lines. Resolves { ok: true, key, secret, ended } or { ok: false, message }; a message
// never repeats what was read. `ended` is settled once the input has ended.
function readHandedKey(input) {
  return new Promise((resolve) => {
    let text = '';
    const lines = [];
    let done = false;
    let end;
    const ended = new Promise((settle) => { end = settle; });
    const finish = (answer) => { if (!done) { done = true; text = ''; resolve(answer); } };
    const judge = () => {
      const [first, second] = lines;
      const keyed = /^key (\S+)$/.exec(first || '');
      const sworn = /^secret (\S+)$/.exec(second || '');
      if (!keyed) return finish({ ok: false, message: 'the first line of standard input is "key <the key>"' });
      if (keyed[1].length > 512) return finish({ ok: false, message: 'the key is one key on one line, at most 512 characters' });
      if (!sworn) return finish({ ok: false, message: 'the second line of standard input is "secret <the launch secret>"' });
      const wrong = secretProblem(sworn[1]);
      if (wrong) return finish({ ok: false, message: wrong });
      if (sworn[1] === keyed[1]) return finish({ ok: false, message: 'the launch secret is never the key' });
      return finish({ ok: true, key: keyed[1], secret: sworn[1], ended });
    };
    input.setEncoding('utf8');
    input.on('data', (part) => {
      if (done) return;
      text += part;
      let at;
      while (!done && (at = text.indexOf('\n')) >= 0) {
        lines.push(text.slice(0, at).replace(/\r$/, ''));
        text = text.slice(at + 1);
        if (lines.length === 2) judge();
      }
      if (!done && text.length > HANDED_LINE_MAX) finish({ ok: false, message: 'a line of standard input is too long to be the key or the secret' });
    });
    const over = () => { end(); finish({ ok: false, message: 'the key and the launch secret did not come on standard input' }); };
    input.on('end', over);
    input.on('close', over);
    input.on('error', over);
  });
}

// Starts the gatekeeper of the person's own computer. `upstream` is for a test, which points it at
// a stand-in for Anthropic; the program's own start never passes it. Resolves { code } when it did not
// start, or { code: 0, server, port, ended } when it listens.
async function startOwnComputer({ input = process.stdin, env = process.env, out = (line) => console.log(line), upstream = ANTHROPIC, log = () => {} } = {}) {
  for (const name of ['GATEKEEPER_KEY_FILE', 'GATEKEEPER_HOST', 'GATEKEEPER_PORT']) {
    if (env[name] !== undefined) { out(`The gatekeeper did not start: ${name} does not go with ${OWN_FLAG}: the key comes on standard input, and it listens on this computer only.`); return { code: 1 }; }
  }
  const handed = await readHandedKey(input);
  if (!handed.ok) {
    if (typeof input.destroy === 'function') input.destroy();
    out(`The gatekeeper did not start: ${handed.message}.`);
    return { code: 1 };
  }
  const server = createGatekeeper({ key: handed.key, upstream, log, ownComputer: { secret: handed.secret } });
  const listening = await new Promise((resolve) => {
    server.once('error', (error) => resolve({ ok: false, code: error.code || 'error' }));
    server.listen(0, '127.0.0.1', () => resolve({ ok: true }));
  });
  if (!listening.ok) { out(`The gatekeeper did not start: it could not listen on this computer (${listening.code}).`); return { code: 1 }; }
  const { port } = server.address();
  out(`${PORT_LINE}${port}`);
  out(`The gatekeeper is up on this computer only, on port ${port}. It sends to ${upstream.host} only.`);
  return { code: 0, server, port, ended: handed.ended };
}

if (require.main === module) {
  if (process.argv.includes(OWN_FLAG)) {
    startOwnComputer({ log: () => {} }).then(({ code, server, ended }) => {
      if (!server) { process.exitCode = code; return; }
      const shut = () => { server.closeAllConnections(); server.close(() => process.exit(0)); };
      process.once('SIGINT', shut);
      process.once('SIGTERM', shut);
      ended.then(shut);
    });
  } else {
    const code = main();
    if (code !== 0) process.exitCode = code;
  }
}

module.exports = { createGatekeeper, readKeyFile, refusal, main, startOwnComputer, readHandedKey, ANTHROPIC, ALLOWED, NEVER_PASSED, HEALTH_PATH, OWN_FLAG, PORT_LINE };
