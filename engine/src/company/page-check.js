'use strict';
// The product, opened in the browsers of this computer, for the one who checks it (docs/adr/0056).
//
//   problemWith(looks) -> null, or what is wrong with them
//   await lookInBrowsers({ cwd, looks, folder, evidenceFile, signal }) -> { browsers, text }
//
// A role never drives the browser. It writes `looks`, which are data with a closed list of acts, and the
// engine carries them out. No text of a role is ever run as a program, here or in the page.
//
// The page itself is a program that an agent wrote, so it is held: the browser's own sandbox stays on, the
// profile is made for one check and deleted, steering goes through a pipe, a file is given to the page
// only from the unit's own folder, and there is no way out to any network, this computer's included.
//
// What is told is only what was seen. A browser that is not here, or did not start, is said to be not
// tested, and one that stopped on the way is said to be tested only in part. Nothing here says "passed": that is for the reviewer.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL, fileURLToPath } = require('node:url');
const { startBrowser, findBrowsers } = require('./programs');
const { safePath } = require('./shapes');

const LIMIT_MS = 120000;
const LOAD_MS = 8000;
const MOST = Object.freeze({ looks: 12, steps: 40, text: 60000 });
// What the engine takes from a page: one message (a picture of the largest size fits in it), and requests in one look.
const MOST_MESSAGE = 64 * 1024 * 1024;
const MOST_REQUESTS = 2000;
const STOPPED = 'the check was stopped';
const PROFILE = 'hw-check-';
const KEYS = {
  Tab: [9, 'Tab'], 'Shift+Tab': [9, 'Tab', 8], Enter: [13, 'Enter', 0, '\r'], Space: [32, ' ', 0, ' '], Backspace: [8, 'Backspace'], Delete: [46, 'Delete'], Escape: [27, 'Escape'],
  ArrowUp: [38, 'ArrowUp'], ArrowDown: [40, 'ArrowDown'], ArrowLeft: [37, 'ArrowLeft'], ArrowRight: [39, 'ArrowRight'], Home: [36, 'Home'], End: [35, 'End'],
};
// What a step may be, and what goes with it.
const ACTS = { type: ['on', 'text'], clear: ['on'], click: ['on'], press: ['key'], read: ['on'], page: [], picture: [], reload: [] };
const OPTIONS = { name: 'text', page: 'text', scripts: 'boolean', width: 'number', height: 'number', zoom: 'number', grey: 'boolean', less_motion: 'boolean', steps: 'list' };

// The look that is always made, before the reviewer asked for anything.
const FIRST = [
  { name: 'opened', steps: [{ do: 'page' }, { do: 'picture' }] },
  { name: 'opened with scripts switched off', scripts: false, steps: [{ do: 'page' }, { do: 'picture' }] },
];
const EXAMPLE = {
  look: [
    { name: 'a short name', page: 'index.html', scripts: true, width: 390, height: 844, zoom: 1, grey: false, less_motion: false, steps: [{ do: 'type', on: '#field', text: '5' }, { do: 'press', key: 'Tab' }, { do: 'read', on: '#result' }, { do: 'page' }] },
  ],
};

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const plain = (v, most) => typeof v === 'string' && v.length <= most && !/[\u0000-\u001f]/.test(v);
const within = (top, place) => { const rel = path.relative(top, place); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)); };
const real = (p) => (process.platform === 'win32' ? fs.realpathSync.native(p) : fs.realpathSync(p));
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

function problemWith(looks) {
  if (!Array.isArray(looks) || !looks.length || looks.length > MOST.looks) return `"look" holds 1 to ${MOST.looks} looks`;
  for (const one of looks) {
    if (!isObject(one) || !plain(one.name, 200) || !one.name.trim()) return 'every look needs a short "name"';
    const strange = Object.keys(one).find((k) => !Object.hasOwn(OPTIONS, k));
    if (strange !== undefined) return `a look has no "${strange.slice(0, 40)}"`;
    if (one.page !== undefined && !(safePath(one.page) && /\.html$/i.test(one.page))) return '"page" is an .html file of the product';
    for (const k of ['scripts', 'grey', 'less_motion']) if (one[k] !== undefined && typeof one[k] !== 'boolean') return `"${k}" is true or false`;
    for (const [k, from, to] of [['width', 200, 3000], ['height', 200, 3000]]) if (one[k] !== undefined && !(Number.isInteger(one[k]) && one[k] >= from && one[k] <= to)) return `"${k}" is a whole number from ${from} to ${to}`;
    if (one.zoom !== undefined && !(typeof one.zoom === 'number' && one.zoom >= 0.5 && one.zoom <= 4)) return '"zoom" is a number from 0.5 to 4';
    if (!Array.isArray(one.steps) || !one.steps.length || one.steps.length > MOST.steps) return `every look has 1 to ${MOST.steps} "steps"`;
    for (const s of one.steps) {
      if (!isObject(s) || typeof s.do !== 'string' || !Object.hasOwn(ACTS, s.do)) return `a step is one of: ${Object.keys(ACTS).join(', ')}`;
      const extra = Object.keys(s).find((k) => k !== 'do' && !ACTS[s.do].includes(k));
      if (extra !== undefined) return `the step "${s.do}" has no "${extra.slice(0, 40)}"`;
      if (ACTS[s.do].includes('on') && !(plain(s.on, 200) && s.on.trim())) return `the step "${s.do}" needs "on", a CSS selector`;
      if (s.do === 'type' && !plain(s.text, 200)) return 'the step "type" needs "text", in one line';
      if (s.do === 'press' && !Object.hasOwn(KEYS, String(s.key))) return `"key" is one of: ${Object.keys(KEYS).join(', ')}`;
    }
  }
  return null;
}

// ---- What is read of the page. These two are the engine's own and run in a world apart from the page's
// scripts, so a page cannot answer for them. The selector is handed over as a value, never as a part of the program.
function readElement(selector) {
  let all;
  try { all = document.querySelectorAll(selector); } catch { return { wrong_selector: selector }; }
  const e = all[0];
  if (!e) return { found: 0 };
  const box = e.getBoundingClientRect();
  const css = getComputedStyle(e);
  const attributes = {};
  for (const a of e.attributes) if (/^(id|class|role|type|name|for|lang|dir|inputmode|tabindex|hidden|href|src|title|alt|aria-.+)$/.test(a.name)) attributes[a.name] = a.value.slice(0, 200);
  const round = (n) => Math.round(n * 10) / 10;
  return {
    found: all.length, tag: e.tagName.toLowerCase(), text: String(e.innerText ?? e.textContent ?? '').slice(0, 500), ...('value' in e ? { value: String(e.value).slice(0, 200) } : {}), ...(['radio', 'checkbox'].includes(e.type) ? { checked: e.checked } : {}),
    ...(e.disabled ? { disabled: true } : {}), shown: e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && box.width > 0 && box.height > 0, has_focus: document.activeElement === e, attributes,
    box: { left: round(box.left), top: round(box.top), width: round(box.width), height: round(box.height) }, content_is_cut: e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0 && (css.overflowX !== 'visible' || 'value' in e),
    style: { font_size: css.fontSize, font_weight: css.fontWeight, colour: css.color, background: css.backgroundColor, border: css.border, outline: css.outline, shadow: css.boxShadow, animation: css.animation, transition: css.transition },
  };
}
function readPage() {
  const name = (e) => (e ? `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''}${e.name ? `[name=${e.name}]` : ''}${e.type && e.type === 'radio' ? `[value=${e.value}]` : ''}` : null);
  const root = document.documentElement;
  const seen = (e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && e.getBoundingClientRect().width > 0;
  const controls = [...document.querySelectorAll('input,button,select,textarea,a[href],[tabindex]')].filter(seen).slice(0, 60)
    .map((e) => { const b = e.getBoundingClientRect(); const l = e.labels?.[0]?.getBoundingClientRect(); return `${name(e)} ${Math.round(b.width)}x${Math.round(b.height)}${l ? `, its label ${Math.round(l.width)}x${Math.round(l.height)}` : ''}`; });
  const outside = [...document.body.querySelectorAll('*')].filter((e) => { if (!seen(e)) return false; const b = e.getBoundingClientRect(); return b.left < -1 || b.right > root.clientWidth + 1; }).slice(0, 10).map(name);
  const sizes = [...new Set([...document.body.querySelectorAll('*')].filter((e) => seen(e) && (/^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) || [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()))).map((e) => getComputedStyle(e).fontSize))].sort((a, b) => parseFloat(a) - parseFloat(b));
  return {
    title: document.title.slice(0, 200), lang: root.lang.slice(0, 40), dir: root.dir.slice(0, 40), online: navigator.onLine, width: root.clientWidth, content_width: root.scrollWidth, scrolls_sideways: root.scrollWidth > root.clientWidth,
    reaches_outside: outside, text_sizes: sizes, moving_now: document.getAnimations().filter((a) => a.playState === 'running').length, has_focus: name(document.activeElement), controls, text: document.body.innerText.slice(0, 3000),
  };
}

// ---- The browser
function talkTo(child, ended) {
  const [toBrowser, fromBrowser] = [child.stdio[3], child.stdio[4]];
  const waiting = new Map();
  const listeners = [];
  let next = 0;
  let parts = [];
  let size = 0;
  let over = null;
  let isOver;
  const gone = new Promise((resolve) => { isOver = resolve; });
  const end = (why) => { over ??= new Error(why); isOver(); for (const { reject } of waiting.values()) reject(over); waiting.clear(); };
  toBrowser.on('error', () => end('the browser ended'));
  fromBrowser.on('error', () => end('the browser ended'));
  ended.then(() => end('the browser ended'));
  const hear = (whole) => {
    let m = null;
    try { m = JSON.parse(whole.toString('utf8')); } catch { /* not a message */ }
    if (m?.id && waiting.has(m.id)) {
      const { resolve, reject } = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error) reject(new Error(m.error.message)); else resolve(m.result);
    } else if (m?.method) for (const listener of [...listeners]) listener(m);
  };
  // The page decides how much comes here. Each piece is searched once, a message has a largest size, and between two
  // pieces the engine does its other work: otherwise a page could keep the limit of time and a stop from being heard.
  fromBrowser.on('data', (chunk) => {
    fromBrowser.pause();
    let from = 0;
    for (let at = chunk.indexOf(0); at >= 0 && !over; at = chunk.indexOf(0, from)) {
      parts.push(chunk.subarray(from, at));
      from = at + 1;
      const whole = parts.length === 1 ? parts[0] : Buffer.concat(parts);
      parts = [];
      size = 0;
      hear(whole);
    }
    parts.push(chunk.subarray(from));
    size += chunk.length - from;
    if (size > MOST_MESSAGE) end('the page sent more at once than the engine takes');
    // Once it is over nothing more is read, and the browser waits until it is ended.
    if (over) parts = []; else setImmediate(() => fromBrowser.resume());
  });
  return {
    end, gone, on: (listener) => { listeners.push(listener); return () => listeners.splice(listeners.indexOf(listener), 1); },
    send: (method, params = {}, sessionId = undefined) => new Promise((resolve, reject) => {
      if (over) { reject(over); return; }
      next += 1;
      waiting.set(next, { resolve, reject });
      toBrowser.write(`${JSON.stringify({ id: next, method, params, sessionId })}\0`);
    }),
  };
}

async function oneLook({ talk, root, look, picture }) {
  const seen = { name: look.name, page: look.page ?? 'index.html', scripts: look.scripts === false ? 'off' : 'on', steps: [], requests: [], refused: [], script_errors: [] };
  let targetId = null;
  let sessionId = null;
  // The page, and every frame of it that the browser keeps in a process of its own.
  const ours = new Set();
  const closed = new Set();
  const page = (method, params) => talk.send(method, params, sessionId);
  let frame = null;
  let asked = 0;
  // The address is judged as words first. Only a place inside the product is ever looked up on the disk: to look up
  // the name of another computer (file://name/...) would already be to call it.
  const allowed = (url) => { try { if (new URL(url).host !== '' || !within(root, path.resolve(fileURLToPath(url)))) return false; const file = real(fileURLToPath(url)); return within(root, file) && !path.relative(root, file).split(path.sep).includes('.git'); } catch { return false; } };
  const short = (url) => { try { if (new URL(url).host !== '' && /^file:/i.test(url)) return 'a file outside the product'; const rel = path.relative(root, fileURLToPath(url)); return rel.startsWith('..') || path.isAbsolute(rel) ? 'a file outside the product' : rel.split(path.sep).join('/'); } catch { return String(url).slice(0, 200); } };
  const quiet = (sent) => { sent.catch(() => {}); };
  // A frame or a worker with a process of its own waits until its requests go through the same hands.
  const FETCH = { patterns: [{ urlPattern: '*' }] };
  const HOLD = { autoAttach: true, waitForDebuggerOnStart: true, flatten: true };
  // This goes on until the browser has ended: a page may still ask for something while it is being left.
  talk.on((m) => {
    // The first tab of this look is the engine's own: it is asked for before any page of it is loaded.
    if (m.method === 'Target.attachedToTarget' && m.sessionId === undefined && sessionId === null && m.params.targetInfo.type === 'page') { sessionId = m.params.sessionId; ours.add(sessionId); return; }
    if (m.method === 'Target.attachedToTarget' && m.params.targetInfo.targetId !== targetId) {
      const child = m.params.sessionId;
      // A window that the page opens is held before it loads anything, told to close, and only then let go, since
      // the page that opened it waits for it. The other order lets it reach a file of another computer first.
      if (!ours.has(m.sessionId) || m.params.targetInfo.type === 'page') {
        const { targetId: other } = m.params.targetInfo;
        if (!closed.has(other)) { closed.add(other); seen.refused.push('another window'); }
        quiet(talk.send('Target.closeTarget', { targetId: other }));
        quiet(talk.send('Runtime.runIfWaitingForDebugger', {}, child));
        return;
      }
      const worker = /worker/.test(m.params.targetInfo.type);
      ours.add(child);
      quiet(Promise.all([talk.send('Fetch.enable', FETCH, child).catch((error) => { if (!worker) throw error; }), talk.send('Target.setAutoAttach', HOLD, child).catch((error) => { if (!worker) throw error; })])
        .then(() => talk.send('Runtime.runIfWaitingForDebugger', {}, child)));
    }
    if (m.method === 'Fetch.requestPaused' && !ours.has(m.sessionId)) { quiet(talk.send('Fetch.failRequest', { requestId: m.params.requestId, errorReason: 'BlockedByClient' }, m.sessionId)); return; }
    if (!ours.has(m.sessionId)) return;
    if (m.method === 'Fetch.requestPaused') {
      const { requestId, request } = m.params;
      asked += 1;
      if (asked > MOST_REQUESTS) { talk.end(`the page asked for more than ${MOST_REQUESTS} files`); return; }
      const ok = /^file:/i.test(request.url) && allowed(request.url);
      if (seen.requests.length + seen.refused.length < 100) (ok ? seen.requests : seen.refused).push(short(request.url));
      quiet(talk.send(ok ? 'Fetch.continueRequest' : 'Fetch.failRequest', ok ? { requestId } : { requestId, errorReason: 'BlockedByClient' }, m.sessionId));
    }
    if (m.method === 'Page.javascriptDialogOpening') quiet(page('Page.handleJavaScriptDialog', { accept: false }));
    if (m.method === 'Runtime.exceptionThrown' && seen.script_errors.length < 10) seen.script_errors.push(String(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text).split('\n')[0].slice(0, 300));
  });
  try {
    ({ targetId } = await talk.send('Target.createTarget', { url: 'about:blank' }));
    if (sessionId === null) throw new Error('the browser gave no tab');
    const zoom = look.zoom ?? 1;
    const [width, height] = [look.width ?? 1000, look.height ?? 800];
    await page('Page.enable');
    await page('Runtime.enable');
    await page('Fetch.enable', FETCH);
    await page('Target.setAutoAttach', HOLD);
    await page('Runtime.runIfWaitingForDebugger');
    await page('Network.enable');
    await page('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    // Zoom as a browser does it: fewer and larger points in the same window.
    await page('Emulation.setDeviceMetricsOverride', { width: Math.round(width / zoom), height: Math.round(height / zoom), deviceScaleFactor: zoom, mobile: false });
    await page('Emulation.setFocusEmulationEnabled', { enabled: true });
    if (look.less_motion) await page('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    if (look.grey) await page('Emulation.setEmulatedVisionDeficiency', { type: 'achromatopsia' });
    if (look.scripts === false) await page('Emulation.setScriptExecutionDisabled', { value: true });
    const go = async (start) => {
      let undo;
      const loaded = new Promise((resolve) => { undo = talk.on((m) => { if (m.sessionId === sessionId && m.method === 'Page.loadEventFired') resolve(true); }); });
      const went = await start();
      if (went?.errorText) throw new Error(`the page did not open: ${went.errorText}`);
      if (!await Promise.race([loaded, pause(LOAD_MS), talk.gone.then(() => true)])) seen.steps.push({ note: `the page had not finished loading after ${LOAD_MS / 1000} seconds` });
      undo();
      await pause(300);
      frame = (await page('Page.getFrameTree')).frameTree.frame.id;
    };
    const ask = async (fn, ...args) => {
      const { executionContextId } = await page('Page.createIsolatedWorld', { frameId: frame, worldName: 'hallward' });
      const { result, exceptionDetails } = await page('Runtime.callFunctionOn', { functionDeclaration: String(fn), arguments: args.map((value) => ({ value })), executionContextId, returnByValue: true });
      if (exceptionDetails) throw new Error(`the page could not be read: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
      return result.value;
    };
    const middle = async (on) => ask((selector) => {
      let e;
      try { e = document.querySelector(selector); } catch { return null; }
      if (!e) return null;
      e.scrollIntoView({ block: 'center', behavior: 'instant' });
      const b = e.getBoundingClientRect();
      return b.width > 0 && b.height > 0 ? { x: b.left + b.width / 2, y: b.top + b.height / 2 } : null;
    }, on);
    const press = async (key) => {
      const [code, name, modifiers = 0, text] = KEYS[key];
      const about = { key: name, code: name === ' ' ? 'Space' : name, windowsVirtualKeyCode: code, modifiers };
      await page('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...about, ...(text ? { text } : {}) });
      await page('Input.dispatchKeyEvent', { type: 'keyUp', ...about });
    };
    const click = async (on) => {
      const at = await middle(on);
      if (!at) return false;
      for (const type of ['mousePressed', 'mouseReleased']) await page('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
      return true;
    };
    const DO = {
      page: () => ask(readPage), read: (s) => ask(readElement, s.on),
      click: async (s) => ((await click(s.on)) ? 'done' : 'not done: nothing to press was found there'),
      type: async (s) => {
        if (!await click(s.on)) return 'not done: no field was found there';
        for (const ch of s.text) await page('Input.dispatchKeyEvent', { type: 'char', text: ch });
        return 'done';
      },
      clear: async (s) => {
        if (!await click(s.on)) return 'not done: no field was found there';
        await page('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2, commands: ['selectAll'] });
        await page('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
        await press('Backspace');
        return 'done';
      },
      press: async (s) => { await press(s.key); return 'done'; },
      reload: async () => { await go(() => page('Page.reload')); return 'done'; },
      picture: async () => picture((await page('Page.captureScreenshot', { format: 'png' })).data),
    };
    await go(() => page('Page.navigate', { url: pathToFileURL(path.join(root, ...(look.page ?? 'index.html').split('/'))).href }));
    for (const step of look.steps) {
      const saw = await DO[step.do](step);
      if (!['page', 'read', 'picture'].includes(step.do)) await pause(120);
      seen.steps.push({ ...step, saw });
    }
  } catch (error) { seen.stopped = error.message; }
  return seen;
}

// Profiles left by a check that was cut off, such as by a power cut. Only our own, and only old ones.
function sweep() {
  try {
    for (const name of fs.readdirSync(os.tmpdir())) {
      if (!/^hw-check-[A-Za-z0-9]{6}$/.test(name)) continue;
      const place = path.join(os.tmpdir(), name);
      if (Date.now() - fs.statSync(place).mtimeMs > 3600000) fs.rmSync(place, { recursive: true, force: true });
    }
  } catch { /* the next check tries again */ }
}

// One look, in a browser started for it alone. The page is never closed politely: a page that is told to go gets a last
// word, and closing its tab takes away the hands that hold its requests. So the browser is ended by force.
async function inBrowser({ browser, root, look, start, picture, about, halt }) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), PROFILE));
  let child = null;
  let ended = null;
  try {
    child = start({ browser, profile, avoid: [root] });
    ended = new Promise((resolve) => { child.once('exit', resolve); child.once('error', resolve); });
    const talk = talkTo(child, ended);
    halt.now = talk.end;
    about.version = String((await talk.send('Browser.getVersion')).product).split('/').pop();
    await talk.send('Browser.setDownloadBehavior', { behavior: 'deny' });
    // A tab that nobody here asked for stops at its start, before it loads anything.
    await talk.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
    return await oneLook({ talk, root, look, picture });
  } catch (error) { return notMade(look, error.message); } finally {
    halt.now = null;
    // Only the program that was started here is ever stopped.
    if (child && child.exitCode === null && child.signalCode === null) { try { child.kill(); } catch { /* it has ended */ } await Promise.race([ended, pause(5000)]); }
    for (const n of [3, 4]) child?.stdio?.[n]?.destroy();
    for (let i = 0; i < 40 && fs.existsSync(profile); i += 1) { try { fs.rmSync(profile, { recursive: true, force: true }); } catch { await pause(250); } }
  }
}
const notMade = (look, stopped) => ({ name: look.name, page: look.page ?? 'index.html', scripts: look.scripts === false ? 'off' : 'on', steps: [], stopped });

async function inOne({ browser, root, looks, folder, limitMs, start, signal }) {
  const about = { name: browser.name, version: null, tested: false, partly: false, why: null, looks: [] };
  // Why nothing more is opened, and the way to end the look that is open now.
  const halt = { why: null, now: null };
  const stopAll = (why) => { halt.why ??= why; halt.now?.(halt.why); };
  const stop = () => stopAll(STOPPED);
  const timer = setTimeout(() => stopAll(`the check took longer than ${Math.round(limitMs / 1000)} seconds and was stopped`), limitMs);
  signal?.addEventListener('abort', stop, { once: true });
  let n = 0;
  const picture = (data) => {
    n += 1;
    const file = `${browser.id}-${n}.png`;
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, file), Buffer.from(data, 'base64'));
    return `kept as ${file}`;
  };
  try {
    if (signal?.aborted) stop();
    for (const look of looks) about.looks.push(halt.why === null ? await inBrowser({ browser, root, look, start, picture, about, halt }) : notMade(look, halt.why));
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
  // Tested means that every look came to its end. Something read before a stop is a test in part.
  const cut = about.looks.find((l) => l.stopped !== undefined);
  about.tested = cut === undefined;
  about.partly = !about.tested && about.looks.some((l) => l.steps.some((s) => s.saw !== undefined));
  if (cut) about.why = cut.stopped;
  return about;
}

// What the reviewer reads. A browser that saw the same as one before it says so in a line.
function inWords(browsers) {
  const lines = ['The engine opened the page by its file address, as a double click does, in a browser without a window and with no network. Nobody pressed a real double click.'];
  // How each browser fared comes first and whole, so that no long page can push it out.
  for (const b of browsers) {
    if (b.tested) lines.push(`${b.name} ${b.version}: opened, and every look came to its end.`);
    else lines.push(`${b.name}: ${b.partly ? 'TESTED ONLY IN PART. What is not listed below as read was not tested' : 'NOT TESTED'}. ${String(b.why).slice(0, 300)}.`);
  }
  const known = [];
  for (const b of browsers) {
    if (!b.tested && !b.partly) continue;
    const saw = JSON.stringify(b.looks.map((l) => ({ ...l, steps: l.steps.map((s) => (s.do === 'picture' ? { do: 'picture' } : s)) })), null, 1);
    const same = known.find((k) => k.saw === saw);
    const most = MOST.text / 2;
    lines.push(same ? `Everything read in ${b.name} was the same as in ${same.name}.` : `What was read in ${b.name}:\n${saw.length > most ? `${saw.slice(0, most)}\nThe rest was cut: too long.` : saw}`);
    known.push({ name: b.name, saw });
  }
  return lines.join('\n\n');
}

async function lookInBrowsers({ cwd, looks = FIRST, folder, evidenceFile = null, limitMs = LIMIT_MS, browsers = findBrowsers(), start = startBrowser, signal = null }) {
  const wrong = problemWith(looks);
  if (wrong) throw new Error(wrong);
  const root = real(cwd);
  sweep();
  const seen = [];
  for (const browser of browsers) {
    if (browser.file === null || !browser.driven) seen.push({ name: browser.name, version: null, tested: false, partly: false, why: browser.file === null ? 'It was not found on this computer' : 'It is on this computer, but this version of the engine cannot steer it', looks: [] });
    else seen.push(await inOne({ browser, root, looks, folder, limitMs, start, signal }));
  }
  const text = inWords(seen);
  if (evidenceFile !== null) {
    fs.mkdirSync(path.dirname(evidenceFile), { recursive: true });
    fs.writeFileSync(evidenceFile, `Run by the engine: ${new Date().toISOString()}\n\n${text}\n`);
  }
  return { browsers: seen.map(({ name, version, tested, partly, why }) => ({ name, version, tested, partly, why })), text };
}

module.exports = { lookInBrowsers, problemWith, FIRST, EXAMPLE, ACTS, KEYS, MOST };
