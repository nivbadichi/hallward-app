'use strict';
// Pictures of a page, for the look (docs/plan/company-app.md, section 15, point 6b; ADR-0055).
//
//   lookAt(url, { folder, start }) -> { ok, reason, shots: [{ file, width, top }], refused, bytes }
//
// OFF. A browser runs the scripts of the page, which is a far larger opening than reading text. The
// constant below is the only switch: no setting, environment value, option or route reaches it. It may
// be turned on only in a reviewed change, after its tests pass and somebody else has read this file.
const ON = false;

// What holds the browser:
// - a profile made for one look and deleted after it, so there are no cookies, sign-ins or extensions;
// - every request, to this computer too, goes to a proxy of ours, which connects only to public addresses
//   that web-read.js has checked; the browser cannot look up a name itself (host-resolver-rules);
// - it is steered through a pipe, so there is no port that a page or another program could speak to;
// - its own sandbox stays on. Nothing here may ever pass a flag that weakens it.
//
// `start(file, args, options)` starts a program and returns the child, like spawn. The product hands in
// the one from programs.js; this file never starts anything by itself.

const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { checkAddress, connectChecked, lifetime, seamsOf } = require('../src/company/web-read');

const TIME = 45000;
const BYTES = 40 * 1024 * 1024;
const SIZES = [{ width: 1440, height: 900 }, { width: 390, height: 844 }];
// Services that the browser itself calls, with who knows what about this computer. Edge asks for them even
// with every flag below; this list holds what was seen and its neighbours, and cannot be known to be whole.
const BROWSER_OWN = /(?:^|\.)(?:microsoft\.com|office\.com|office\.net|office365\.com|live\.com|microsoftonline\.com|msauth\.net|msftauth\.net|windows\.com|windows\.net|msedge\.net|azureedge\.net|skype\.com|msn\.com|bing\.com|bing\.net|update\.googleapis\.com)$/;

const REASONS = {
  off: ['המראה עוד לא נבדק בגרסה הזו', 'The look is not read in this version'],
  no_browser: ['לא נמצא דפדפן מתאים במחשב', 'No fitting browser was found on this computer'],
  failed: ['לא ניתן היה לצלם את העמוד', 'The page could not be pictured'],
};
const refusal = (code) => ({ ok: false, reason: { code, he: REASONS[code][0], en: REASONS[code][1] }, shots: [], refused: [], bytes: 0 });

function browserPath() {
  const places = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].filter((place) => place && path.isAbsolute(place));
  return places.map((place) => path.join(place, 'Microsoft', 'Edge', 'Application', 'msedge.exe')).find((file) => fs.existsSync(file)) || null;
}

/** The only way out for the browser. Everything it opens belongs to `life` and ends with it. */
async function openProxy({ life, seams, most }) {
  const refused = [];
  const state = { bytes: 0 };
  const refuse = (what, code) => { if (refused.length < 200) refused.push({ what: String(what).slice(0, 200), code }); };
  const counted = (from) => from.on('data', (chunk) => { state.bytes += chunk.length; if (state.bytes > most) life.stop('too_big'); });
  const checked = (address) => {
    const url = checkAddress(address);
    if (BROWSER_OWN.test(url.hostname)) throw Object.assign(new Error('browser_own'), { code: 'browser_own' });
    return url;
  };
  const server = http.createServer({ maxHeaderSize: 32 * 1024 }, async (req, res) => {
    res.on('error', () => {});
    try {
      if (!/^http:\/\//i.test(req.url)) throw Object.assign(new Error('scheme'), { code: 'scheme' });
      if (req.method !== 'GET' && req.method !== 'HEAD') throw Object.assign(new Error('method'), { code: 'method' });
      const url = checked(req.url);
      const socket = await connectChecked(url, life, seams);
      counted(socket);
      const headers = { ...req.headers, host: url.host, connection: 'close' };
      for (const name of Object.keys(headers)) if (/^proxy-|^upgrade$|^cookie$|^authorization$/.test(name)) delete headers[name];
      const onward = life.keep(http.request({ createConnection: () => socket, method: req.method, path: `${url.pathname}${url.search}`, headers, setHost: false, maxHeaderSize: 32 * 1024 }));
      onward.once('error', () => res.destroy());
      onward.once('response', (answer) => { try { life.keep(answer); } catch { return; } res.writeHead(answer.statusCode, answer.headers); answer.pipe(res); });
      onward.end();
    } catch (error) {
      refuse(req.url, error.code || 'failed');
      if (!res.headersSent) res.writeHead(403, { 'content-type': 'text/plain', connection: 'close' });
      res.end();
    }
  });
  server.on('connection', (socket) => { try { life.keep(socket); } catch { /* the look has ended */ } });
  server.on('connect', async (req, client, head) => {
    client.on('error', () => {});
    try {
      if (!/:443$/.test(req.url)) throw Object.assign(new Error('port'), { code: 'port' });
      const socket = await connectChecked(checked(`https://${req.url}/`), life, seams);
      counted(socket);
      socket.on('close', () => client.destroy());
      client.on('close', () => socket.destroy());
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) socket.write(head);
      socket.pipe(client);
      client.pipe(socket);
    } catch (error) {
      refuse(req.url, error.code || 'failed');
      client.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    }
  });
  server.on('upgrade', (req, client) => { client.on('error', () => {}); refuse(req.url, 'upgrade'); client.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); });
  server.on('clientError', (error, client) => client.destroy());
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return { port: server.address().port, refused, state, close: () => server.close() };
}

const flags = ({ profile, port }) => [
  '--headless=new', '--remote-debugging-pipe', `--user-data-dir=${profile}`,
  `--proxy-server=http://127.0.0.1:${port}`, '--proxy-bypass-list=<-loopback>', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1',
  '--disable-quic', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--webrtc-ip-handling-policy=disable_non_proxied_udp', '--dns-prefetch-disable',
  '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-component-extensions-with-background-pages', '--disable-default-apps', '--disable-sync',
  '--disable-background-networking', '--disable-component-update', '--disable-domain-reliability', '--disable-breakpad', '--metrics-recording-only', '--no-pings',
  '--deny-permission-prompts', '--disable-notifications', '--mute-audio', '--hide-scrollbars', '--no-service-autorun', '--password-store=basic',
  '--disable-features=msSmartScreenProtection,msEdgeFirstRunExperience,Translate,MediaRouter,OptimizationHints,AutofillServerCommunication,DialMediaRouteProvider,HttpsUpgrades,HttpsFirstBalancedMode,HttpsFirstBalancedModeAutoEnable,HttpsFirstModeV2',
  'about:blank',
];

/** Speaks to the browser over its pipe: one message, one zero byte. */
function talkTo(child, life) {
  const [toBrowser, fromBrowser] = [life.keep(child.stdio[3]), life.keep(child.stdio[4])];
  const waiting = new Map();
  const listeners = [];
  let next = 0;
  let rest = [];
  const heard = (text) => {
    let message;
    try { message = JSON.parse(text); } catch { return; }
    if (message.id && waiting.has(message.id)) {
      const { resolve, reject } = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
    } else for (const listener of listeners) listener(message);
  };
  fromBrowser.on('data', (chunk) => {
    let from = 0;
    for (let at = chunk.indexOf(0); at >= 0; at = chunk.indexOf(0, from)) {
      rest.push(chunk.subarray(from, at));
      heard(Buffer.concat(rest).toString('utf8'));
      rest = [];
      from = at + 1;
    }
    if (from < chunk.length) rest.push(chunk.subarray(from));
  });
  const gone = () => { for (const { reject } of waiting.values()) reject(new Error('the browser ended')); waiting.clear(); };
  fromBrowser.on('close', gone);
  child.on('exit', gone);
  return {
    on: (listener) => listeners.push(listener),
    send: (method, params = {}, sessionId = undefined) => life.race(new Promise((resolve, reject) => {
      next += 1;
      waiting.set(next, { resolve, reject });
      toBrowser.write(`${JSON.stringify({ id: next, method, params, sessionId })}\0`);
    })),
  };
}

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Profiles left by a look that was cut off, such as by a power cut. Only our own, and only old ones. */
function sweep() {
  try {
    for (const name of fs.readdirSync(os.tmpdir())) {
      if (!/^hw-look-[A-Za-z0-9]{6}$/.test(name)) continue;
      const place = path.join(os.tmpdir(), name);
      if (Date.now() - fs.statSync(place).mtimeMs > 3600000) fs.rmSync(place, { recursive: true, force: true });
    }
  } catch { /* the next look tries again */ }
}

async function take(address, { folder, start, browser = browserPath(), time = TIME, most = BYTES, settle = 8000, ...given }) {
  if (!browser) return refusal('no_browser');
  let url;
  try { url = checkAddress(address); } catch (error) { return { ...refusal('failed'), refused: [{ what: 'address', code: error.code }] }; }
  sweep();
  const life = lifetime(time);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'hw-look-'));
  const shots = [];
  let proxy = null;
  let child = null;
  let ended = null;
  let failed = false;
  try {
    proxy = await openProxy({ life, seams: seamsOf(given), most });
    // Only what a program on Windows needs to start; no proxy, key or token of ours goes along.
    const env = Object.fromEntries(['SystemRoot', 'windir', 'TEMP', 'TMP', 'LOCALAPPDATA', 'USERPROFILE', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramData', 'PATH'].filter((key) => process.env[key]).map((key) => [key, process.env[key]]));
    child = start(browser, flags({ profile, port: proxy.port }), { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true, shell: false, env });
    child.on('error', () => {});
    ended = new Promise((resolve) => { child.once('exit', resolve); child.once('error', resolve); });
    const browserTalk = talkTo(child, life);
    await browserTalk.send('Browser.setDownloadBehavior', { behavior: 'deny' });
    fs.mkdirSync(folder, { recursive: true });
    for (const { width, height } of SIZES) {
      const { targetId } = await browserTalk.send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await browserTalk.send('Target.attachToTarget', { targetId, flatten: true });
      const page = (method, params) => browserTalk.send(method, params, sessionId);
      await page('Page.enable');
      await page('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
      const loaded = new Promise((resolve) => { browserTalk.on((m) => { if (m.sessionId === sessionId && m.method === 'Page.loadEventFired') resolve(); }); });
      // A dialog would hold the page for ever.
      browserTalk.on((m) => { if (m.sessionId === sessionId && m.method === 'Page.javascriptDialogOpening') page('Page.handleJavaScriptDialog', { accept: false }).catch(() => {}); });
      // A page that never finishes also never answers this; the picture is taken of what there is.
      page('Page.navigate', { url: url.href }).catch(() => {});
      await life.race(Promise.race([loaded.then(() => pause(700)), pause(settle)]));
      // The browser's own page about an error, or a place that is not the web, is not a look.
      const { frameTree } = await page('Page.getFrameTree');
      if (frameTree.frame.unreachableUrl || !/^https?:/.test(frameTree.frame.url)) throw new Error('not a page');
      const { cssContentSize } = await page('Page.getLayoutMetrics');
      const tops = [0];
      if (cssContentSize.height > height * 1.5) tops.push(Math.round(Math.min(cssContentSize.height - height, height * 1.5)));
      for (const top of tops) {
        const { data } = await page('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: top, width, height, scale: 1 } });
        const file = path.join(folder, `look-${width}-${top === 0 ? 'top' : 'below'}.png`);
        fs.writeFileSync(file, Buffer.from(data, 'base64'));
        shots.push({ file, width, top });
      }
      await browserTalk.send('Target.closeTarget', { targetId });
    }
    browserTalk.send('Browser.close').catch(() => {});
    await Promise.race([ended, pause(3000)]);
  } catch { failed = true; } finally {
    // Only the program that was started here is ever stopped.
    if (child && child.exitCode === null && child.signalCode === null) { try { child.kill(); } catch { /* it has ended */ } await Promise.race([ended, pause(10000)]); }
    life.end();
    if (proxy) proxy.close();
    // The browser's helpers let go of their files a little after it has ended.
    for (let i = 0; i < 60 && fs.existsSync(profile); i += 1) { try { fs.rmSync(profile, { recursive: true, force: true }); } catch { await pause(500); } }
  }
  const { refused, state } = proxy || { refused: [], state: { bytes: 0 } };
  if (failed || !shots.length) return { ...refusal('failed'), shots, refused, bytes: state.bytes };
  return { ok: true, reason: null, shots, refused, bytes: state.bytes };
}

async function lookAt(url, options) {
  if (!ON) return refusal('off');
  try { const { folder, start } = options; return await take(url, { folder, start }); } catch { return refusal('failed'); }
}

// `take` is out only so that the tests can prove it while it is off. Nothing in the product may ask for it.
module.exports = { lookAt, forTests: { take, flags, browserPath } };
