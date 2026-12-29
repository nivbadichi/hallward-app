'use strict';
// The product in the browsers of this computer, for its reviewer. The tests that open a browser run where
// Chrome or Edge is installed; the rest run everywhere.
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { lookInBrowsers, problemWith, FIRST, EXAMPLE } = require('../../src/company/page-check');
const { findBrowsers, startBrowser, browserFlags } = require('../../src/company/programs');
const { setUp, runOut } = require('./stand-ins');

const here = findBrowsers().filter((b) => b.driven && b.file !== null);
const skip = here.length ? false : 'neither Chrome nor Edge is installed here';
const temp = (t) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hw-page-test-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })); return dir; };
const page = (body, script = '') => `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>t</title></head><body>${body}<script>${script}</script></body></html>`;
async function see(t, files, looks, browser = here[0], whole = true) {
  const dir = temp(t);
  const cwd = path.join(dir, 'product');
  for (const [name, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), text); }
  const evidenceFile = path.join(dir, 'evidence.txt');
  const saw = await lookInBrowsers({ cwd, looks, folder: path.join(dir, 'pictures'), evidenceFile, browsers: [browser] });
  if (whole) assert.equal(saw.browsers[0].tested, true, saw.text);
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
  for (const needed of ['--headless=new', '--remote-debugging-pipe', '--proxy-bypass-list=<-loopback>', 'MAP * ~NOTFOUND', 'disable_non_proxied_udp', '--disable-quic', '--disable-features=msWindowTabManagerPublic']) assert.ok(given.includes(needed), needed);
  const dir = temp(t);
  for (const browser of [{ id: 'node', file: process.execPath }, { id: 'firefox' }, null]) assert.throws(() => startBrowser({ browser, profile: dir }), /does not start/);
});

test('a browser that is missing or did not start is never told as tested', async (t) => {
  const cwd = temp(t);
  const browsers = [{ id: 'chrome', name: 'Chrome', driven: true, file: 'x' }, { id: 'edge', name: 'Edge', driven: true, file: null }, { id: 'firefox', name: 'Firefox', driven: false, file: 'x' }];
  const saw = await lookInBrowsers({ cwd, folder: cwd, browsers, start: () => { throw new Error('it would not start'); } });
  assert.deepEqual(saw.browsers.map((b) => b.tested), [false, false, false]);
  for (const name of ['Chrome', 'Edge', 'Firefox']) assert.match(saw.text, new RegExp(`${name}: NOT TESTED`));
  assert.doesNotMatch(saw.text, /opened, and/);
});

test('it types, presses and reads, with scripts on and off, and keeps the evidence', { skip, timeout: 120000 }, async (t) => {
  const body = '<p id="wait">not loaded</p><input id="a"><output id="r"></output><button id="b">b</button><div id="wide" style="width:700px">w</div>';
  const script = 'document.getElementById("wait").remove();const a=document.getElementById("a");a.oninput=()=>{document.getElementById("r").textContent=a.value*2};';
  for (const browser of here) {
  const { saw, looks, dir, evidenceFile } = await see(t, { 'product/index.html': page(body, script) }, [
    { name: 'on', width: 390, steps: [{ do: 'type', on: '#a', text: '21' }, { do: 'read', on: '#r' }, { do: 'press', key: 'Tab' }, { do: 'read', on: '#b' }, { do: 'clear', on: '#a' }, { do: 'read', on: '#a' }, { do: 'page' }, { do: 'read', on: '#none' }, { do: 'click', on: '#none' }, { do: 'read', on: '((' }, { do: 'picture' }] },
    { name: 'off', scripts: false, steps: [{ do: 'read', on: '#wait' }] },
    { name: 'zoom', zoom: 2, width: 1000, steps: [{ do: 'page' }] },
  ], browser);
  const [on, off, zoom] = looks;
  assert.match(saw.text, /every look came to its end/);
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
  assert.equal(fs.readdirSync(path.join(dir, 'pictures')).length, 1);
  assert.match(fs.readFileSync(evidenceFile, 'utf8'), /Run by the engine/);
  }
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
  for (const browser of here) {
  const { looks } = await see(t, { 'product/index.html': page(`<p id="r">held</p><iframe src="http://${at}/f"></iframe><iframe src="../secret.html"></iframe>`, script), 'secret.js': '1', 'secret.html': 'secret' }, [
    { name: 'n', steps: [{ do: 'page' }, { do: 'read', on: '#r' }] },
  ], browser);
  assert.equal(knocks, 0);
  assert.equal(looks[0].steps[1].saw.text, 'held');
  assert.ok(looks[0].refused.includes('a file outside the product'), JSON.stringify(looks[0].refused));
  assert.deepEqual(looks[0].requests, ['index.html']);
  }
});

// file://127.0.0.1/pipe/<name> goes the way of file://<another computer>/..., and ends at a pipe of this test,
// which counts every knock. Nobody else is called, whatever happens. Null where this computer has no file sharing.
async function listening(t, base) {
  const knocks = {};
  const pipe = async (name) => {
    knocks[name] = 0;
    const server = net.createServer((socket) => { knocks[name] += 1; socket.on('error', () => {}); socket.destroy(); });
    await new Promise((done, no) => { server.once('error', no); server.listen(`\\\\.\\pipe\\${name}`, done); });
    t.after(() => server.close());
    return `file://127.0.0.1/pipe/${name}`;
  };
  await pipe(`${base}-control`);
  try { fs.closeSync(fs.openSync(`\\\\127.0.0.1\\pipe\\${base}-control`, 'r+')); } catch { /* counted all the same, or the next line says so */ }
  await new Promise((done) => { setTimeout(done, 300); });
  if (knocks[`${base}-control`]) return { knocks, pipe };
  t.skip('this computer has no file sharing of its own to test with');
  return null;
}

test('a page cannot make this computer call another one through a file address', { skip, timeout: 300000 }, async (t) => {
  const base = `hw-check-${process.pid}`;
  const at = await listening(t, base);
  if (at === null) return;
  const { knocks, pipe } = at;
  const ways = {
    picture: (u) => `<button id="b">b</button><img src="${u}">`,
    frame: (u) => `<button id="b">b</button><iframe src="${u}"></iframe>`,
    style: (u) => `<button id="b" style="background:url('${u}')">b</button>`,
    'closed frame': (u) => `<button id="b">b</button><iframe sandbox="allow-scripts allow-popups" srcdoc="<img src='${u}'><script>window.open('${u}')</script>"></iframe>`,
    leaves: (u) => `<button id="b" onclick="location='${u}'">b</button>`,
    window: (u) => `<button id="b" onclick="window.open('${u}')">b</button>`,
    'window, address later': (u) => `<button id="b" onclick="const w=window.open('');try{w.location='${u}'}catch{};setTimeout(()=>{try{w.location='${u}'}catch{}},0)">b</button>`,
    'window, written into': (u) => `<button id="b" onclick="const w=window.open('');try{w.document.write('<img src=&quot;${u}&quot;>')}catch{}">b</button>`,
    'many windows': (u) => `<button id="b" onclick="for(let i=0;i<5;i++)window.open('${u}','n'+i)">b</button>`,
    link: (u) => `<a id="b" target="_blank" href="${u}">b</a>`,
    'link without opener': (u) => `<a id="b" target="_blank" rel="noopener" href="${u}">b</a>`,
    form: (u) => `<form target="_blank" action="${u}"><button id="b">b</button></form>`,
  };
  for (const browser of here) {
    for (const [way, body] of Object.entries(ways)) {
      const name = `${base}-${browser.id}-${Object.keys(ways).indexOf(way)}`;
      const { looks } = await see(t, { 'product/index.html': page(body(await pipe(name))) }, [{ name: 'n', steps: [{ do: 'click', on: '#b' }, { do: 'page' }] }], browser, way !== 'leaves');
      await new Promise((done) => { setTimeout(done, 200); });
      assert.equal(knocks[name], 0, `${browser.name}: ${way}`);
      if (way !== 'closed frame') assert.ok(looks[0].refused.length > 0, `${browser.name}: ${way} is told as refused`);
    }
  }
});

test('a page that is left cannot call another computer on its way out', { skip, timeout: 600000 }, async (t) => {
  const base = `hw-leave-${process.pid}`;
  const at = await listening(t, base);
  if (at === null) return;
  const { knocks, pipe } = at;
  const call = (u) => `new Image().src='${u}?'+Math.random()`;
  const ways = {
    pagehide: (u) => page('<button id="b">b</button>', `addEventListener('pagehide',()=>{${call(u)}})`),
    'pagehide, by fetch': (u) => page('<button id="b">b</button>', `addEventListener('pagehide',()=>{fetch('${u}',{mode:'no-cors',keepalive:true}).catch(()=>{});${call(u)}})`),
    visibilitychange: (u) => page('<button id="b">b</button>', `document.addEventListener('visibilitychange',()=>{${call(u)}})`),
    'all the time': (u) => page('<button id="b">b</button>', `setInterval(()=>{${call(u)}},1)`),
    'asks to stay': (u) => page('<button id="b">b</button>', `addEventListener('beforeunload',(e)=>{${call(u)};e.preventDefault();e.returnValue='x'});addEventListener('pagehide',()=>{${call(u)}})`),
    'a frame of its own': () => page('<button id="b">b</button><iframe src="inner.html"></iframe>'),
    'a frame that is taken out': () => page('<button id="b" onclick="document.querySelector(\'iframe\').remove()">b</button><iframe src="inner.html"></iframe>'),
    'closes itself': (u) => page('<button id="b" onclick="window.close()">b</button>', `addEventListener('pagehide',()=>{${call(u)}})`),
    'goes to a page of its own': (u) => page('<button id="b" onclick="location=\'other.html\'">b</button>', `addEventListener('pagehide',()=>{${call(u)}})`),
  };
  const reached = [];
  for (const browser of here) {
    for (const [way, html] of Object.entries(ways)) {
      const name = `${base}-${browser.id}-${Object.keys(ways).indexOf(way)}`;
      const u = await pipe(name);
      const files = { 'product/index.html': html(u), 'product/inner.html': page('', `addEventListener('pagehide',()=>{${call(u)}})`), 'product/other.html': page('<p>other</p>') };
      await see(t, files, [{ name: 'n', steps: [{ do: 'click', on: '#b' }, { do: 'page' }] }, { name: 'again', steps: [{ do: 'page' }] }], browser, false);
      await new Promise((done) => { setTimeout(done, 1000); });
      if (knocks[name]) reached.push(`${browser.name}: ${way} (${knocks[name]})`);
    }
  }
  assert.deepEqual(reached, []);
});

test('a look that stopped on the way is told as tested only in part, and what was read before it is kept', { skip, timeout: 120000 }, async (t) => {
  const dir = temp(t);
  fs.writeFileSync(path.join(dir, 'index.html'), page('<p id="r">kept</p><button id="b">b</button>', 'document.getElementById("b").onclick=()=>{for(;;){}};'));
  const read = { name: 'good', steps: [{ do: 'read', on: '#r' }] };
  const saw = await lookInBrowsers({ cwd: dir, folder: dir, browsers: here.slice(0, 1), limitMs: 12000, looks: [read, { name: 'hangs', steps: [{ do: 'click', on: '#b' }, { do: 'page' }] }, { ...read, name: 'never made' }] });
  assert.deepEqual([saw.browsers[0].tested, saw.browsers[0].partly], [false, true]);
  assert.match(saw.text, /TESTED ONLY IN PART/);
  assert.match(saw.text, /"kept"/);
  assert.doesNotMatch(saw.text, /every look came to its end/);
  const missing = await lookInBrowsers({ cwd: dir, folder: dir, browsers: here.slice(0, 1), looks: [{ ...read, page: 'no.html' }] });
  assert.deepEqual([missing.browsers[0].tested, missing.browsers[0].partly], [false, false]);
  assert.match(missing.text, /did not open/);
});

test('a page however long does not hide which browser was not tested', { skip, timeout: 120000 }, async (t) => {
  const dir = temp(t);
  fs.writeFileSync(path.join(dir, 'index.html'), page('<p></p>', 'document.title="A".repeat(70000);document.documentElement.lang="B".repeat(70000);for(let i=0;i<60;i++){const b=document.createElement("button");b.id="C".repeat(5000)+i;b.textContent="x";document.body.append(b)}'));
  const saw = await lookInBrowsers({ cwd: dir, folder: dir, browsers: [here[0], { id: 'firefox', name: 'Firefox', driven: false, file: null }] });
  assert.match(saw.text, /Firefox: NOT TESTED/);
  assert.ok(saw.text.length < 70000);
});

test('a stop ends the look at once', { skip, timeout: 60000 }, async (t) => {
  const dir = temp(t);
  fs.writeFileSync(path.join(dir, 'index.html'), page('', 'for(;;){}'));
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 3000);
  const from = Date.now();
  const saw = await lookInBrowsers({ cwd: dir, folder: dir, browsers: here.slice(0, 1), signal: stop.signal });
  assert.ok(Date.now() - from < 25000);
  assert.equal(saw.browsers[0].tested, false);
});

test('the page cannot answer for the engine, and a page that hangs ends', { skip, timeout: 120000 }, async (t) => {
  const { looks } = await see(t, { 'product/index.html': page('<p id="r">true words</p>', 'document.querySelectorAll=()=>[];window.getComputedStyle=()=>({fontSize:"99px"});alert("x");') }, [{ name: 'n', steps: [{ do: 'read', on: '#r' }] }]);
  assert.equal(looks[0].steps[0].saw.text, 'true words');
  assert.equal(looks[0].steps[0].saw.style.font_size, '16px');
  const dir = temp(t);
  fs.writeFileSync(path.join(dir, 'index.html'), page('', 'for(;;){}'));
  const saw = await lookInBrowsers({ cwd: dir, folder: dir, browsers: here.slice(0, 1), looks: [{ name: 'one', steps: [{ do: 'page' }] }], limitMs: 12000 });
  assert.equal(saw.browsers[0].tested, false);
  assert.match(saw.text, /NOT TESTED/);
  assert.doesNotMatch(saw.text, /opened, and/);
});

// Edge hands its tabs to Windows for Alt+Tab, also when it has no window, and they stayed there after it had ended.
// The control, a look without the flag that stops it, leaves such entries until Explorer starts again: it is made on
// GitHub's throwaway machine alone.
test('nothing of a look is left in Alt+Tab, however it ended', { skip, timeout: 180000 }, async (t) => {
  const onGitHub = process.env.GITHUB_ACTIONS === 'true';
  const inAltTab = () => {
    const lines = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'alt-tab.ps1')], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim().split(/\r?\n/);
    assert.equal(lines[0], 'the shell answers');
    return lines.slice(1);
  };
  let before;
  try { before = inAltTab(); } catch (error) { if (onGitHub) throw error; t.skip('Windows does not tell here what is in Alt+Tab'); return; }
  const title = `hw-alt-tab-${process.pid}`;
  const cwd = temp(t);
  fs.writeFileSync(path.join(cwd, 'index.html'), page('<button id="b">b</button>', 'document.getElementById("b").onclick=()=>{for(;;){}};').replace('<title>t<', `<title>${title}<`));
  const read = { name: 'reads', steps: [{ do: 'page' }] };
  const hangs = { name: 'hangs', steps: [{ do: 'click', on: '#b' }, { do: 'page' }] };
  const ours = async () => { await new Promise((done) => { setTimeout(done, 3000); }); return inAltTab().filter((line) => !before.includes(line) && (line.includes('TabProxyWindow') || line.includes(title))); };
  await lookInBrowsers({ cwd, folder: temp(t), browsers: here, looks: [read, read] });
  await lookInBrowsers({ cwd, folder: temp(t), browsers: here, looks: [read, hangs], limitMs: 8000 });
  assert.deepEqual(await ours(), []);
  if (!onGitHub) return;
  const start = ({ browser, profile }) => spawn(browser.file, browserFlags(profile).filter((f) => !f.includes('msWindowTabManagerPublic')), { cwd: profile, windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  await lookInBrowsers({ cwd, folder: temp(t), browsers: here.filter((b) => b.id === 'edge'), looks: [read, hangs], limitMs: 8000, start });
  assert.notDeepEqual(await ours(), [], 'without the flag the entries are seen; if not, this test proves nothing any more');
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

test('the record says tested only when the first look and the asked one both came to their end', async (t) => {
  const browsers = { problemWith, lookInBrowsers: async ({ looks }) => ({ browsers: [{ name: 'Chrome', version: '1', tested: !looks, partly: false, why: looks ? 'gone' : null }], text: 'x' }) };
  const { e, v } = await flow(t, { qa: [() => ({ look: ASKED })] }, browsers);
  assert.equal(v.state, 'live');
  const reviews = path.join(e.company.paths(e.id).repo, 'docs/hallward/reviews');
  assert.match(fs.readFileSync(path.join(reviews, fs.readdirSync(reviews).find((n) => n.endsWith('-qa.md'))), 'utf8'), /Chrome נבדק רק בחלקו/);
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
