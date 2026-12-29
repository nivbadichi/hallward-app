'use strict';
// How the look at a page is held when the page or the person does what it should not have to expect. No browser is
// opened here: a stand-in that speaks as one does takes its place.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const { lookInBrowsers } = require('../../src/company/page-check');
const { setUp, runOut, standInTests, standInGit } = require('./stand-ins');

const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });
const TWO = [{ id: 'chrome', name: 'Chrome', driven: true, file: 'x' }, { id: 'edge', name: 'Edge', driven: true, file: 'x' }];
const LOOK = [{ name: 'n', steps: [{ do: 'page' }] }];

// Answers every order plainly. `on(order, tell)` may say something more, or answer in its own way by returning true.
function standInBrowser({ on = () => false, heard = [] } = {}) {
  const child = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null });
  const [orders, words] = [new PassThrough(), new PassThrough()];
  child.stdio = [null, null, null, orders, words];
  child.kill = () => { if (child.signalCode !== null) return; heard.push('killed'); child.signalCode = 'SIGTERM'; setImmediate(() => child.emit('exit', null, 'SIGTERM')); };
  const tell = (m) => words.write(typeof m === 'string' || Buffer.isBuffer(m) ? m : `${JSON.stringify(m)}\0`);
  const results = {
    'Browser.getVersion': { product: 'Stand/1' }, 'Target.createTarget': { targetId: 'T' }, 'Page.navigate': {}, 'Page.getFrameTree': { frameTree: { frame: { id: 'F' } } },
    'Page.createIsolatedWorld': { executionContextId: 1 }, 'Runtime.callFunctionOn': { result: { value: { text: 'read' } } },
  };
  let rest = '';
  orders.on('data', (chunk) => {
    rest += chunk;
    for (let at = rest.indexOf('\0'); at >= 0; at = rest.indexOf('\0')) {
      const order = JSON.parse(rest.slice(0, at));
      rest = rest.slice(at + 1);
      heard.push(order.method);
      if (on(order, tell, words)) continue;
      if (order.method === 'Target.createTarget') tell({ method: 'Target.attachedToTarget', params: { sessionId: 'S', targetInfo: { targetId: 'T', type: 'page' } } });
      tell({ id: order.id, result: results[order.method] ?? {} });
      if (order.method === 'Page.navigate') tell({ method: 'Page.loadEventFired', sessionId: 'S', params: {} });
    }
  });
  return child;
}
function product(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hw-held-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'index.html'), 'x');
  return dir;
}
// The longest time in which the engine did nothing else.
function silence() {
  let last = Date.now();
  let most = 0;
  const beat = setInterval(() => { most = Math.max(most, Date.now() - last); last = Date.now(); }, 20);
  return () => { clearInterval(beat); return Math.max(most, Date.now() - last); };
}

test('a page is never let go: its browser is ended by force, and nothing is closed politely', async (t) => {
  const cwd = product(t);
  const heard = [];
  const saw = await lookInBrowsers({ cwd, folder: cwd, looks: [...LOOK, ...LOOK], browsers: TWO.slice(0, 1), start: () => standInBrowser({ heard }) });
  assert.equal(saw.browsers[0].tested, true, saw.text);
  assert.ok(!heard.includes('Browser.close') && !heard.includes('Target.closeTarget'), heard.join());
  // A browser of its own for each look, so that no page is left behind while another is looked at.
  assert.equal(heard.filter((h) => h === 'killed').length, 2);
  assert.equal(heard.filter((h) => h === 'Page.navigate').length, 2);
});

test('after a stop no browser is started, neither the first nor the next one', async (t) => {
  const cwd = product(t);
  const started = [];
  const before = new AbortController();
  before.abort();
  const none = await lookInBrowsers({ cwd, folder: cwd, looks: LOOK, browsers: TWO, signal: before.signal, start: ({ browser }) => { started.push(browser.id); return standInBrowser(); } });
  assert.deepEqual(started, []);
  assert.deepEqual(none.browsers.map((b) => b.tested), [false, false]);
  const stop = new AbortController();
  const saw = await lookInBrowsers({ cwd, folder: cwd, looks: LOOK, browsers: TWO, signal: stop.signal, start: ({ browser }) => { started.push(browser.id); setTimeout(() => stop.abort(), 100); return standInBrowser({ on: (o) => o.method === 'Page.captureScreenshot' || o.method === 'Page.getFrameTree' }); } });
  assert.deepEqual(started, ['chrome']);
  assert.match(saw.text, /Edge: NOT TESTED\. the check was stopped/);
});

test('a stop while a page loads is not waited out', async (t) => {
  const cwd = product(t);
  const stop = new AbortController();
  const from = Date.now();
  // The page is never told as loaded.
  const on = (o, tell) => { if (o.method !== 'Page.navigate') return false; tell({ id: o.id, result: {} }); setTimeout(() => stop.abort(), 200); return true; };
  await lookInBrowsers({ cwd, folder: cwd, looks: LOOK, browsers: TWO.slice(0, 1), signal: stop.signal, start: () => standInBrowser({ on }) });
  assert.ok(Date.now() - from < 4000, `${Date.now() - from} ms`);
});

test('a very long word from the page neither silences the engine nor is taken whole', { timeout: 120000 }, async (t) => {
  const cwd = product(t);
  const MB = 1024 * 1024;
  const long = (mb) => (o, tell, words) => {
    if (o.method !== 'Page.getFrameTree') return false;
    let left = mb * 16;
    tell('{"method":"Runtime.consoleAPICalled","sessionId":"S","params":{"x":"');
    const more = () => { while (left > 0) { left -= 1; if (!words.write(Buffer.alloc(MB / 16, 65))) { words.once('drain', more); return; } } words.write(`"}}\0${JSON.stringify({ id: o.id, result: { frameTree: { frame: { id: 'F' } } } })}\0`); };
    more();
    return true;
  };
  for (const [mb, tested] of [[40, true], [100, false]]) {
    const quiet = silence();
    const from = Date.now();
    const saw = await lookInBrowsers({ cwd, folder: cwd, looks: LOOK, browsers: TWO.slice(0, 1), limitMs: 60000, start: () => standInBrowser({ on: long(mb) }) });
    const most = quiet();
    assert.ok(most < 2000, `${mb} MB: the engine was silent for ${most} ms`);
    assert.ok(Date.now() - from < 20000, `${mb} MB: ${Date.now() - from} ms`);
    assert.equal(saw.browsers[0].tested, tested, saw.text.slice(0, 500));
    if (!tested) assert.match(saw.text, /sent more at once than the engine takes/);
  }
});

test('requests without end leave the engine awake, and end the look with its reason', { timeout: 120000 }, async (t) => {
  const cwd = product(t);
  const url = (n) => `file:///${cwd.replace(/\\/g, '/')}/none-${n}.js`;
  const on = (o, tell, words) => {
    if (o.method !== 'Page.getFrameTree') return false;
    let n = 0;
    const more = () => { while (n < 200000) { n += 1; if (!tell({ method: 'Fetch.requestPaused', sessionId: 'S', params: { requestId: `r${n}`, request: { url: url(n) } } })) { words.once('drain', more); return; } } };
    more();
    return true;
  };
  const quiet = silence();
  const from = Date.now();
  const saw = await lookInBrowsers({ cwd, folder: cwd, looks: LOOK, browsers: TWO.slice(0, 1), limitMs: 60000, start: () => standInBrowser({ on }) });
  const most = quiet();
  assert.ok(most < 2000, `the engine was silent for ${most} ms`);
  assert.ok(Date.now() - from < 20000, `${Date.now() - from} ms`);
  assert.match(saw.text, /NOT TESTED\. the page asked for more than \d+ files/);
});

// ---- A stop or a hold that comes before the look, while the engine prepares it
for (const how of ['hold', 'stop']) for (const when of ['the diff', 'the last tests']) {
  test(`a ${how} while the engine makes ${when} is not lost`, async (t) => {
    let cut = false;
    let stopping = null;
    let e = null;
    const after = [];
    const go = async () => { if (cut) return; cut = true; if (how === 'hold') e.company.hold({ project: e.id }); else stopping = e.flow.stop(); await pause(30); };
    const git = standInGit();
    const tests = standInTests();
    e = setUp({
      before: ({ step }) => { if (cut) after.push(`asked ${step}`); },
      seams: {
        git: { ...git, async diffOf(a) { if (when === 'the diff' && e.runner.steps().includes('code-review')) await go(); return git.diffOf(a); } },
        tests: { async runTests(a) { if (when === 'the last tests' && /main\.txt$/.test(a.evidenceFile)) await go(); return tests.runTests(a); } },
        browsers: { problemWith: () => null, lookInBrowsers: async () => { if (cut) after.push('looked'); return { browsers: [], text: 'x' }; } },
      },
    });
    t.after(() => e.clean());
    await runOut({ ...e, until: () => cut });
    await stopping;
    await pause(50);
    await e.flow.settled();
    assert.equal(cut, true);
    assert.deepEqual(after, []);
    const runs = e.company.facts(e.id).runs;
    assert.ok(!runs.some((r) => r.status === 'running'));
    assert.ok(!runs.some((r) => r.step === (when === 'the diff' ? 'qa' : 'package-check') && r.status === 'done'));
    if (how === 'hold') { e.company.resume({ project: e.id }); assert.equal((await runOut(e)).state, 'live', 'after resume the step is made'); }
    await e.flow.stop();
  });
}
