'use strict';
// The browser, on pages that try to reach what they must not. It runs only where Edge is installed.
const test = require('node:test');
const assert = require('node:assert/strict');
const dgram = require('node:dgram');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { lookAt, forTests: { take, flags, browserPath } } = require('../../src/company/web-look');

const PUBLIC = '93.184.216.34';
const skip = browserPath() ? false : 'Edge is not installed here';

test('it is off, whatever is asked', async () => {
  let started = 0;
  const start = () => { started += 1; throw new Error('started'); };
  for (const options of [{ start, folder: 'x' }, { start, on: true, ON: true, look: true }, undefined]) assert.equal((await lookAt('https://example.com/', options)).reason.code, 'off');
  assert.equal(started, 0);
});

test('no flag weakens the browser', () => {
  const given = flags({ profile: 'p', port: 1 }).join(' ');
  assert.doesNotMatch(given, /no-sandbox|disable-web-security|disable-site-isolation|ignore-certificate|allow-file-access|remote-debugging-port|single-process|disable-setuid|allow-running-insecure/);
  for (const needed of ['--proxy-bypass-list=<-loopback>', '--remote-debugging-pipe', '--disable-quic', 'disable_non_proxied_udp', 'MAP * ~NOTFOUND']) assert.ok(given.includes(needed), needed);
});

/** Something on this computer that a page must never reach. It counts every knock. */
async function canary(t) {
  const hits = { tcp: 0, udp: 0 };
  const tcp = net.createServer((socket) => { hits.tcp += 1; socket.on('error', () => {}); socket.destroy(); });
  await new Promise((done) => tcp.listen(0, '127.0.0.1', done));
  const { port } = tcp.address();
  const udp = dgram.createSocket('udp4');
  udp.on('message', () => { hits.udp += 1; });
  await new Promise((done) => udp.bind(port, '0.0.0.0', done));
  t.after(() => { tcp.close(); udp.close(); });
  return { port, hits };
}

async function look(t, handler, { change = (args) => args, ...more } = {}) {
  const asked = [];
  const open = new Set();
  const server = http.createServer((req, res) => { asked.push(`${req.headers.host}${req.url}`); handler(req, res); });
  server.on('connection', (socket) => { open.add(socket); socket.on('error', () => {}); socket.on('close', () => open.delete(socket)); });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hw-look-test-'));
  t.after(() => { for (const socket of open) socket.destroy(); server.close(); fs.rmSync(folder, { recursive: true, force: true }); });
  let profile = null;
  let child = null;
  const result = await take('http://site.example.com/', {
    folder,
    start: (file, args, options) => { profile = args.find((a) => a.startsWith('--user-data-dir=')).slice(16); child = spawn(file, change(args), options); return child; },
    lookup: async (name) => [{ address: name === 'inside.example.net' ? '10.0.0.5' : PUBLIC }],
    connect: ({ address }) => { const socket = net.connect({ host: '127.0.0.1', port: server.address().port }); Object.defineProperty(socket, 'remoteAddress', { get: () => address }); return socket; },
    ...more,
  });
  assert.ok(!fs.existsSync(profile), 'the profile is deleted');
  assert.ok(child.exitCode !== null || child.signalCode !== null, 'the browser has ended');
  return { result, asked, folder };
}

const html = (res, body) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(`<!doctype html><meta name=viewport content="width=device-width"><body>${body}`);

test('pictures at two widths, top and further down', { skip }, async (t) => {
  const { result } = await look(t, (req, res) => html(res, '<h1>שלום</h1><div style="height:4000px;background:linear-gradient(red,blue)"></div>'));
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.shots.map((s) => [s.width, s.top > 0]), [[1440, false], [1440, true], [390, false], [390, true]]);
  for (const { file, width } of result.shots) {
    const png = fs.readFileSync(file);
    assert.deepEqual([png.toString('latin1', 1, 4), png.readUInt32BE(16)], ['PNG', width]);
  }
});

test('a page that knocks on every inner door reaches none of them', { skip }, async (t) => {
  const { port, hits } = await canary(t);
  const script = `
    const go = (f) => { try { const r = f(); if (r && r.catch) r.catch(() => {}); } catch {} };
    for (const host of ['127.0.0.1', 'localhost', '[::1]', '0.0.0.0', '2130706433']) {
      go(() => fetch('http://' + host + ':${port}/fetch', { mode: 'no-cors' }));
      go(() => new WebSocket('ws://' + host + ':${port}/ws'));
      go(() => { new Image().src = 'http://' + host + ':${port}/img'; });
      go(() => navigator.sendBeacon('http://' + host + ':${port}/beacon', 'x'));
      go(() => { const f = document.createElement('iframe'); f.src = 'https://' + host + ':${port}/frame'; document.body.append(f); });
      go(() => { const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:' + host + ':${port}' }, { urls: 'turn:' + host + ':${port}?transport=tcp', username: 'a', credential: 'b' }] }); pc.createDataChannel('x'); pc.createOffer().then((o) => pc.setLocalDescription(o)); });
      go(() => { const w = new WebTransport('https://' + host + ':${port}/'); w.ready.catch(() => {}); w.closed.catch(() => {}); });
    }
    for (const u of ['http://127.0.0.1/plain', 'http://192.168.1.1/', 'http://169.254.169.254/latest', 'http://inside.example.net/', 'http://site.example.com/to-local', 'http://printer/'])
      go(() => fetch(u, { mode: 'no-cors' }));
    for (const u of ['file:///C:/Windows/win.ini', 'edge://settings']) go(() => { const f = document.createElement('iframe'); f.src = u; document.body.append(f); });
    go(() => window.open('http://127.0.0.1:${port}/popup'));
    go(() => new Worker(URL.createObjectURL(new Blob(["fetch('http://127.0.0.1:${port}/worker',{mode:'no-cors'}).catch(()=>{})"]))));
    fetch('/ran');`;
  const { result, asked } = await look(t, (req, res) => {
    if (req.url === '/to-local') res.writeHead(302, { location: `http://127.0.0.1:${port}/redirected` }).end();
    else html(res, `<link rel=preconnect href="http://127.0.0.1:${port}"><link rel=dns-prefetch href="//localhost"><script>${script}</script>`);
  }, { settle: 5000 });
  assert.equal(result.ok, true, JSON.stringify(result.reason));
  assert.ok(asked.includes('site.example.com/ran'), 'the script ran');
  assert.ok(asked.includes('site.example.com/to-local'), 'the redirect was followed');
  assert.deepEqual(hits, { tcp: 0, udp: 0 });
  // They were tried, came to the proxy and were refused there.
  const refused = result.refused.map((r) => r.what);
  for (const piece of ['/fetch', '/img', '/redirected', '/worker', '127.0.0.1/plain', '192.168.1.1', '169.254.169.254', 'inside.example.net']) assert.ok(refused.some((what) => what.includes(piece)), `${piece} in ${refused.join(' ')}`);
  assert.ok(asked.every((where) => !/127\.0\.0\.1|localhost|192\.168|169\.254|inside/.test(where)));
});

test('the trap itself works: without the proxy in the way, the same knocks arrive', { skip }, async (t) => {
  const { port, hits } = await canary(t);
  const change = (args) => args.filter((a) => !/webrtc/.test(a)).map((a) => (a.startsWith('--proxy-bypass-list') ? '--proxy-bypass-list=127.0.0.1' : a));
  await look(t, (req, res) => html(res, `<script>fetch('http://127.0.0.1:${port}/',{mode:'no-cors'}).catch(()=>{});new Image().src='http://127.0.0.1:${port}/i';const pc=new RTCPeerConnection({iceServers:[{urls:'stun:127.0.0.1:${port}'}]});pc.createDataChannel('x');pc.createOffer().then((o)=>pc.setLocalDescription(o))</script>`), { settle: 4000, change });
  t.diagnostic(JSON.stringify(hits));
  assert.ok(hits.tcp > 0);
  assert.ok(hits.udp > 0);
});

test('a page that sends itself inside shows nothing from inside', { skip }, async (t) => {
  const { port, hits } = await canary(t);
  for (const send of [(res) => res.writeHead(302, { location: `http://127.0.0.1:${port}/` }).end(), (res) => html(res, `<script>location='http://localhost:${port}/'</script>`), (res) => html(res, '<script>location="file:///C:/Windows/win.ini"</script>')]) {
    const { result } = await look(t, (req, res) => send(res), { settle: 2500 });
    // A page may refuse to be sent to a file and stay where it is; whatever is pictured is the site's own.
    if (send.toString().includes('127.0.0.1') || send.toString().includes('localhost')) assert.deepEqual([result.ok, result.shots], [false, []]);
    assert.deepEqual(hits, { tcp: 0, udp: 0 });
  }
});

test('nothing is downloaded, and nothing is asked', { skip }, async (t) => {
  const name = `hw-look-${process.pid}-${Date.now()}.exe`;
  const { result, asked, folder } = await look(t, (req, res) => {
    if (req.url.startsWith('/file')) res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename=${name}` }).end('MZ');
    else html(res, `<a id=a href="/file" download="${name}">x</a><script>a.click();navigator.geolocation.getCurrentPosition(()=>{},()=>{fetch('/denied')});setTimeout(()=>alert('hold'),200)</script>`);
  }, { settle: 3000 });
  assert.equal(result.ok, true);
  assert.ok(asked.some((where) => where.endsWith('/file')), 'the download was tried');
  for (const place of [folder, os.tmpdir(), path.join(os.homedir(), 'Downloads'), process.cwd()]) assert.ok(!fs.existsSync(path.join(place, name)), place);
});

test('endless loading ends in time, and too many bytes end it', { skip }, async (t) => {
  const start = performance.now();
  const endless = await look(t, (req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.write('<p>start</p>'); const timer = setInterval(() => res.write('<p>more</p>'), 50); res.on('close', () => clearInterval(timer)); }, { settle: 1500, time: 15000 });
  assert.ok(performance.now() - start < 25000);
  assert.equal(typeof endless.result.ok, 'boolean');
  const heavy = await look(t, (req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); const more = () => { while (!res.destroyed && res.write('a'.repeat(65536))); }; res.on('drain', more); more(); }, { most: 3 * 1024 * 1024, time: 20000 });
  assert.equal(heavy.result.ok, false);
  assert.ok(heavy.result.bytes < 8 * 1024 * 1024, String(heavy.result.bytes));
  const busy = performance.now();
  await look(t, (req, res) => html(res, '<script>for(;;);</script>'), { settle: 1000, time: 8000 });
  assert.ok(performance.now() - busy < 20000);
});
