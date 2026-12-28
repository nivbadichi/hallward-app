'use strict';
// The product in the browsers of this computer, for its reviewer. The tests that open a browser run where
// Chrome or Edge is installed; the rest run everywhere.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { lookInBrowsers, problemWith, FIRST, EXAMPLE } = require('../../src/company/page-check');
const { findBrowsers, startBrowser, browserFlags } = require('../../src/company/programs');
const { setUp, runOut } = require('./stand-ins');

const here = findBrowsers().filter((b) => b.driven && b.file !== null).slice(0, 1);
const skip = here.length ? false : 'neither Chrome nor Edge is installed here';
const temp = (t) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hw-page-test-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })); return dir; };
const page = (body, script = '') => `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>t</title></head><body>${body}<script>${script}</script></body></html>`;
async function see(t, files, looks) {
  const dir = temp(t);
  const cwd = path.join(dir, 'product');
  for (const [name, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), text); }
  const evidenceFile = path.join(dir, 'evidence.txt');
  const saw = await lookInBrowsers({ cwd, looks, folder: path.join(dir, 'pictures'), evidenceFile, browsers: here });
  assert.equal(saw.browsers[0].tested, true, saw.text);
  const looksSeen = JSON.parse(saw.text.slice(saw.text.indexOf('[\n')));
  return { saw, looks: looksSeen, dir, evidenceFile };
}

test('a look is data with a closed list of acts, and anything else is refused', () => {
  assert.equal(problemWith(FIRST), null);
  assert.equal(problemWith(EXAMPLE.look), null);
  const one = (more) => [{ name: 'n', steps: [{ do: 'page' }], ...more }];
  for (const bad of [
    null, [], 'x', Array(13).fill(one()[0]), one({ name: '' }), one({ steps: [] }), one({ steps: [{ do: 'run', text: 'alert(1)' }] }), one({ steps: [{ do: 'constructor' }] }), one({ steps: [{ do: 'page', script: 'x' }] }),
    one({ steps: [{ do: 'read' }] }), one({ steps: [{ do: 'press', key: 'F12' }] }), one({ steps: [{ do: 'press', key: 'toString' }] }), one({ steps: [{ do: 'type', on: '#a', text: 'a\nb' }] }),
    one({ page: '../other.html' }), one({ page: 'https://example.com/' }), one({ page: 'C:/x.html' }), one({ page: 'app.js' }), one({ width: 10 }), one({ zoom: 9 }), one({ scripts: 'no' }), one({ url: 'x' }),
  ]) assert.equal(typeof problemWith(bad), 'string', JSON.stringify(bad));
});

test('no flag weakens the browser, and only a browser of the list is started', (t) => {
  const given = browserFlags('p').join(' ');
  assert.doesNotMatch(given, /no-sandbox|disable-web-security|disable-site-isolation|ignore-certificate|allow-file-access|remote-debugging-port|single-process|disable-setuid|allow-running-insecure/);
  for (const needed of ['--headless=new', '--remote-debugging-pipe', '--proxy-bypass-list=<-loopback>', 'MAP * ~NOTFOUND', 'disable_non_proxied_udp', '--disable-quic']) assert.ok(given.includes(needed), needed);
  const dir = temp(t);
  for (const browser of [{ id: 'node', file: process.execPath }, { id: 'firefox' }, null]) assert.throws(() => startBrowser({ browser, profile: dir }), /does not start/);
});

test('a browser that is missing or did not start is never told as tested', async (t) => {
  const cwd = temp(t);
  const browsers = [{ id: 'chrome', name: 'Chrome', driven: true, file: 'x' }, { id: 'edge', name: 'Edge', driven: true, file: null }, { id: 'firefox', name: 'Firefox', driven: false, file: 'x' }];
  const saw = await lookInBrowsers({ cwd, folder: cwd, browsers, start: () => { throw new Error('it would not start'); } });
  assert.deepEqual(saw.browsers.map((b) => b.tested), [false, false, false]);
  for (const name of ['Chrome', 'Edge', 'Firefox']) assert.match(saw.text, new RegExp(`${name}: NOT TESTED`));
  assert.doesNotMatch(saw.text, /opened\. /);
});

test('it types, presses and reads, with scripts on and off, and keeps the evidence', { skip, timeout: 120000 }, async (t) => {
  const body = '<p id="wait">not loaded</p><input id="a"><output id="r"></output><button id="b">b</button><div id="wide" style="width:700px">w</div>';
  const script = 'document.getElementById("wait").remove();const a=document.getElementById("a");a.oninput=()=>{document.getElementById("r").textContent=a.value*2};';
  const { looks, dir, evidenceFile } = await see(t, { 'product/index.html': page(body, script) }, [
    { name: 'on', width: 390, steps: [{ do: 'type', on: '#a', text: '21' }, { do: 'read', on: '#r' }, { do: 'press', key: 'Tab' }, { do: 'read', on: '#b' }, { do: 'clear', on: '#a' }, { do: 'read', on: '#a' }, { do: 'page' }, { do: 'read', on: '#none' }, { do: 'click', on: '#none' }, { do: 'read', on: '((' }, { do: 'picture' }] },
    { name: 'off', scripts: false, steps: [{ do: 'read', on: '#wait' }] },
    { name: 'zoom', zoom: 2, width: 1000, steps: [{ do: 'page' }] },
    { name: 'missing', page: 'no.html', steps: [{ do: 'page' }] },
  ]);
  const [on, off, zoom, missing] = looks;
  assert.equal(on.steps[1].saw.text, '42');
  assert.equal(on.steps[3].saw.has_focus, true);
  assert.equal(on.steps[5].saw.value, '');
  assert.equal(on.steps[6].saw.scrolls_sideways, true);
  assert.equal(on.steps[6].saw.online, false);
  assert.doesNotMatch(on.steps[6].saw.text, /not loaded/);
  assert.equal(on.steps[7].saw.found, 0);
  assert.match(on.steps[8].saw, /not done/);
  assert.equal(on.steps[9].saw.wrong_selector, '((');
  assert.equal(off.steps[0].saw.text, 'not loaded');
  assert.equal(zoom.steps[0].saw.width, 500);
  assert.match(missing.stopped, /did not open/);
  assert.equal(missing.steps.length, 0);
  assert.equal(fs.readdirSync(path.join(dir, 'pictures')).length, 1);
  assert.match(fs.readFileSync(evidenceFile, 'utf8'), /Run by the engine/);
});

test('a page reaches no network, this computer included, and no file outside the product', { skip, timeout: 120000 }, async (t) => {
  let knocks = 0;
  const server = http.createServer((req, res) => { res.end('x'); });
  server.on('connection', () => { knocks += 1; });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  const at = `127.0.0.1:${server.address().port}`;
  const script = `fetch("http://${at}/a").catch(()=>{});new Image().src="http://${at}/b";navigator.sendBeacon("http://${at}/c","x");try{new WebSocket("ws://${at}/d")}catch{};window.open("http://${at}/e");`
    + 'const s=document.createElement("script");s.src="../secret.js";s.onload=()=>{document.getElementById("r").textContent="read"};document.head.append(s);';
  const { looks } = await see(t, { 'product/index.html': page(`<p id="r">held</p><iframe src="http://${at}/f"></iframe><iframe src="../secret.html"></iframe>`, script), 'secret.js': '1', 'secret.html': 'secret' }, [
    { name: 'n', steps: [{ do: 'page' }, { do: 'read', on: '#r' }] },
  ]);
  assert.equal(knocks, 0);
  assert.equal(looks[0].steps[1].saw.text, 'held');
  assert.ok(looks[0].refused.includes('a file outside the product'), JSON.stringify(looks[0].refused));
  assert.deepEqual(looks[0].requests, ['index.html']);
});

test('the page cannot answer for the engine, and a page that hangs ends', { skip, timeout: 120000 }, async (t) => {
  const { looks } = await see(t, { 'product/index.html': page('<p id="r">true words</p>', 'document.querySelectorAll=()=>[];window.getComputedStyle=()=>({fontSize:"99px"});alert("x");') }, [{ name: 'n', steps: [{ do: 'read', on: '#r' }] }]);
  assert.equal(looks[0].steps[0].saw.text, 'true words');
  assert.equal(looks[0].steps[0].saw.style.font_size, '16px');
  const dir = temp(t);
  fs.writeFileSync(path.join(dir, 'index.html'), page('', 'for(;;){}'));
  const saw = await lookInBrowsers({ cwd: dir, folder: dir, browsers: here, limitMs: 12000 });
  assert.equal(saw.browsers[0].tested, false);
  assert.match(saw.text, /NOT TESTED/);
});

// ---- The way of the evidence to the reviewer
const seenBy = (calls) => ({ problemWith, lookInBrowsers: async (given) => { calls.push(given); return { browsers: [{ name: 'Chrome', version: '1', tested: true, why: null }, { name: 'Firefox', version: null, tested: false, why: 'x' }], text: given.looks ? 'ASKED AND SEEN' : 'FIRST SEEN' }; } });
const ASKED = [{ name: 'n', steps: [{ do: 'type', on: '#a', text: '200' }, { do: 'page' }] }];
async function flow(t, script, browsers) {
  const e = setUp({ script, seams: { browsers } });
  t.after(() => e.clean());
  try { return { e, v: await runOut({ ...e }), qa: e.runner.calls.filter((c) => c.step === 'qa') }; } finally { await e.flow.stop(); }
}

test('the reviewer gets what the browsers showed, may ask once for more, and gets that too', async (t) => {
  const calls = [];
  const { e, v, qa } = await flow(t, { qa: [() => ({ look: ASKED })] }, seenBy(calls));
  assert.equal(v.state, 'live', JSON.stringify(e.said));
  assert.equal(qa.length, 2);
  assert.match(qa[0].brief, /FIRST SEEN/);
  assert.match(qa[0].brief, /you may ask for looks/);
  assert.match(qa[1].brief, /FIRST SEEN[\s\S]*ASKED AND SEEN/);
  assert.doesNotMatch(qa[1].brief, /you may ask for looks/);
  assert.deepEqual(calls[1].looks, ASKED);
  const { repo } = e.company.paths(e.id);
  const review = fs.readdirSync(path.join(repo, 'docs/hallward/reviews')).find((n) => n.endsWith('-qa.md'));
  assert.match(fs.readFileSync(path.join(repo, 'docs/hallward/reviews', review), 'utf8'), /Chrome 1, נפתח; Firefox לא נבדק/);
  assert.match(e.runner.calls.find((c) => c.step === 'package-check').brief, /FIRST SEEN/);
  assert.doesNotMatch(e.runner.calls.find((c) => c.step === 'code-review').brief, /FIRST SEEN/);
});

test('an act that is not on the list is refused, and the reviewer is told why', async (t) => {
  const calls = [];
  const { v, qa } = await flow(t, { qa: [() => ({ look: [{ name: 'n', steps: [{ do: 'run', text: 'x' }] }] })] }, seenBy(calls));
  assert.equal(v.state, 'live');
  assert.equal(calls.filter((c) => c.looks).length, 0);
  assert.equal(qa.length, 2);
  assert.match(qa[1].brief, /a step is one of/);
});

test('without browsers nothing is claimed and no look is offered', async (t) => {
  const { v, qa } = await flow(t, {}, null);
  assert.equal(v.state, 'live');
  assert.doesNotMatch(qa[0].brief, /browsers of this computer|you may ask for looks/);
  const broken = await flow(t, {}, { problemWith, lookInBrowsers: async () => { throw new Error('gone'); } });
  assert.match(broken.qa[0].brief, /nothing was tested there: gone/);
});
