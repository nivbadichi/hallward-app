'use strict';
// The page's Getting started logic (app/design/arena.src.html, the block between "getting started (ADR-0047) begin" and "end"),
// run in a plain sandbox with stand-ins for the page. It reads the page's source text; where that file is not beside the door
// the tests skip, and say so. The sealed container copies that one file in, so there they run.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PAGE = path.join(__dirname, '..', '..', 'app', 'design', 'arena.src.html');
const HAVE = fs.existsSync(PAGE);
const skip = HAVE ? false : 'the page source is not beside the door here';

function block() {
  const s = fs.readFileSync(PAGE, 'utf8').replace(/\r\n/g, '\n');
  const a = s.indexOf('/* getting started (ADR-0047) begin */');
  const b = s.indexOf('/* getting started (ADR-0047) end */');
  assert.ok(a > 0 && b > a, 'the Getting started block is in the page');
  return s.slice(a, b);
}

const names = ['douglas', 'prudence', 'pippa', 'nigel', 'rupert', 'sterling', 'ambrose'];
const AGENTS = names.map((id) => ({ id, name: id[0].toUpperCase() + id.slice(1), role: 'Role of ' + id, hue: '#abcdef' }));

// A page over a town. town null: the app's town has no name yet. app false: the browser stand-in. door true: door mode.
// "store" is page storage, so a new page made with the same store is a reload of the same browser.
function page({ town = 'log T1', store = new Map(), app = true, door = false, money, fs: first = null } = {}) {
  const ctx = {
    DM: door ? { app: false, data: {} } : app ? { app: true, data: money ? { money: { town: money } } : {} } : null,
    AG: AGENTS,
    FS: first,
    townNow: town,
    fsTown: () => (ctx.townNow === null ? null : ctx.townNow),
    esc: (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]),
    hwMark: (a) => '<i class="hw-m">' + a.name.charAt(0) + '</i>',
    dmM: (v) => '$' + v.toFixed(2),
    dmMode: () => 'key', dmPzV: () => null,
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v) },
    store,
  };
  vm.createContext(ctx);
  // the page's own table of starter jobs sits outside the block (it is the starter pack's); part 4 reads it by name
  const jobs = fs.readFileSync(PAGE, 'utf8').replace(/\r\n/g, '\n').match(/var STARTJ=\[\[[\s\S]*?\]\];/);
  assert.ok(jobs, 'the page has its table of starter jobs');
  vm.runInContext(jobs[0], ctx);
  vm.runInContext(block(), ctx);
  return ctx;
}
const run = (p, code) => vm.runInContext(code, p);
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
// A new town: the first start has just ended.
const fresh = (o) => { const p = page(o); assert.equal(run(p, 'gsBegin()'), true); return p; };
const view = (p) => run(p, 'gsView()');
const foot = (p) => run(p, 'gsFoot()');
const id = (p) => run(p, 'GS.id');
const act = (p, k, n) => run(p, 'gsAct(' + JSON.stringify(k) + (n === undefined ? '' : ',' + n) + ')');

test('1. a new town shows the window on part 1, step 1, with six parts and Skip, Later and Next', { skip }, () => {
  const p = fresh();
  assert.equal(run(p, 'GS.vis'), true);
  assert.equal(id(p), 'w1');
  assert.match(run(p, 'gsWhere()'), /^Part 1 of 6 · The town$/);
  assert.match(view(p), /The town/);
  assert.match(run(p, 'gsNote()'), /Step 1 of 4/);
  const prog = run(p, 'gsProg()');
  assert.equal((prog.match(/data-gs-part/g) || []).length, 6);
  assert.match(prog, /aria-current="step"/);
  assert.match(foot(p), /Skip the walk/);
  assert.match(foot(p), /Later/);
  assert.doesNotMatch(foot(p), /Back/, 'nothing to go back to on the first step');
});

test('2. the walk has four steps, Douglas is touched once, and the end is part 2, Explained', { skip }, () => {
  const p = fresh();
  act(p, 'next');
  assert.equal(id(p), 'w2');
  assert.match(view(p), /data-gs="touch">Touch Douglas</);
  assert.doesNotMatch(view(p), /Yes, like that/, 'Douglas has not been touched yet');
  act(p, 'touch');
  assert.match(run(p, 'gsTouchHtml()'), /Yes, like that/);
  act(p, 'next');
  assert.equal(id(p), 'w3');
  const seven = text(view(p));
  for (const n of names) assert.match(seven, new RegExp(n[0].toUpperCase() + n.slice(1)));
  assert.match(seven, /The seven/);
  act(p, 'next');
  assert.equal(id(p), 'w4');
  assert.match(run(p, 'gsNote()'), /Step 4 of 4/);
  act(p, 'next');
  assert.equal(id(p), 'c');
  const v = text(view(p));
  assert.match(v, /Four short answers/);
  assert.match(v, /Part 2 of 6/);
  assert.doesNotMatch(v, /Coming next/);
  assert.match(run(p, 'gsWhere()'), /^Part 2 of 6 · Explained$/);
  assert.equal(JSON.stringify(run(p, 'GS.d')), '[1]', 'part 1 is done');
  assert.match(run(p, 'gsProg()'), /class="done"[^>]*data-gs-part="1"/);
  assert.match(foot(p), /data-gs="next">Next</);
  assert.doesNotMatch(foot(p), /Go to my town/, 'part 2 has a Next now');
  act(p, 'back');
  assert.equal(id(p), 'w4');
});

test('2b. the last step names Projects, Budget and Team, and never "Run the town"', { skip }, () => {
  const p = fresh();
  for (let i = 0; i < 3; i++) act(p, 'next');
  const v = text(view(p));
  for (const w of ['Projects', 'Budget', 'Team']) assert.match(v, new RegExp(w));
  assert.doesNotMatch(v, /Run the town/);
  assert.match(v, /daily limit/);
  assert.doesNotMatch(run(p, 'gsBudget()'), /\$/, 'no figure is shown when the town has none');
  const q = fresh({ money: { spent: 0.4, ceiling: 3 } });
  for (let i = 0; i < 3; i++) act(q, 'next');
  assert.match(view(q), /\$0\.40 \/ \$3\.00/, "the town's own figure");
});

test('3. Later keeps the place; after a reload the window stays away, the corner tool brings it, Pick up returns to the same step', { skip }, () => {
  const store = new Map();
  const p = fresh({ store });
  act(p, 'next');
  act(p, 'next'); // on step 3
  act(p, 'later');
  assert.equal(run(p, 'GS.st'), 'paused');
  assert.equal(run(p, 'GS.vis'), true, 'the "Fine. It waits." screen is shown at once');
  const w = text(view(p));
  assert.match(w, /Fine\. It waits\./);
  assert.match(w, /The seven/);
  assert.match(w, /Pick up where I stopped/);
  assert.match(foot(p), /Go to my town/);
  assert.doesNotMatch(foot(p), /Nothing runs|Nothing is spent/, 'the town stays live: the paused screen promises only the place');
  const r = page({ store }); // reload
  assert.equal(run(r, 'gsRead()'), true);
  assert.equal(run(r, 'GS.vis'), false, 'no window by itself after a reload');
  assert.equal(run(r, 'GS.st'), 'paused');
  act(r, 'pill');
  assert.equal(run(r, 'GS.vis'), true);
  assert.match(text(view(r)), /Pick up where I stopped/);
  act(r, 'resume');
  assert.equal(run(r, 'GS.st'), 'open');
  assert.equal(id(r), 'w3', 'the same step');
  assert.match(text(view(r)), /The seven/);
});

test('4. Skip the walk on step 1 leads to part 2 and counts part 1 as done; it is offered on step 1 only', { skip }, () => {
  const p = fresh();
  act(p, 'next');
  assert.doesNotMatch(foot(p), /Skip the walk/);
  act(p, 'back');
  assert.match(foot(p), /Skip the walk/);
  act(p, 'skip');
  assert.equal(id(p), 'c');
  assert.match(text(view(p)), /Four short answers/);
  assert.equal(JSON.stringify(run(p, 'GS.d')), '[1]');
  act(p, 'back');
  act(p, 'skip');
  assert.equal(id(p), 'w4', 'Skip does nothing away from step 1');
});

test('5. Go to my town closes the window for good: no window after a reload, the corner tool still brings it back', { skip }, () => {
  const store = new Map();
  const p = fresh({ store });
  act(p, 'skip');
  act(p, 'town');
  assert.equal(run(p, 'GS.vis'), false);
  assert.equal(run(p, 'GS.st'), 'closed');
  const r = page({ store });
  assert.equal(run(r, 'gsRead()'), true);
  assert.equal(run(r, 'GS.vis'), false, 'the window does not come back by itself');
  assert.equal(run(r, 'gsCount()'), 1);
  act(r, 'pill');
  assert.equal(run(r, 'GS.vis'), true, 'and a hand can open it');
  assert.equal(id(r), 'c');
});

test('5b. a window left open comes back where it was after a reload (the person did not choose to leave)', { skip }, () => {
  const store = new Map();
  const p = fresh({ store });
  act(p, 'next');
  const r = page({ store });
  assert.equal(run(r, 'gsRead()'), true);
  assert.equal(run(r, 'GS.vis'), true);
  assert.equal(id(r), 'w2');
});

test('6. a town that finished its first start before this change has no record and is never interrupted', { skip }, () => {
  const old = page({}); // nothing was ever written
  assert.equal(run(old, 'gsRead()'), false);
  assert.equal(run(old, 'gsPillShown()'), true, 'the corner tool is there for it (test 17)');
  assert.equal(run(old, 'GS'), null);
  assert.equal(old.store.has('hallward.getting-started'), false, 'reading writes nothing');
  // a record of another town is not this town's
  const other = new Map([['hallward.start', JSON.stringify({ v: 1, town: 'log T2', st: 'open', id: 'w1', cp: 2, d: [] })]]);
  assert.equal(run(page({ store: other }), 'gsRead()'), false);
  // damaged or unknown records are ignored
  const bads = ['{', 'null', '[]', JSON.stringify({ v: 1, town: 'log T1', st: 'x', id: 'w1' }), JSON.stringify({ v: 1, town: 'log T1', st: 'open', id: '__proto__' }), JSON.stringify({ v: 2, town: 'log T1', st: 'open', id: 'w1' })];
  for (const bad of bads) assert.equal(run(page({ store: new Map([['hallward.start', bad]]) }), 'gsRead()'), false, bad);
  // an unfinished first start waits
  const rec = new Map([['hallward.start', JSON.stringify({ v: 1, town: 'log T1', st: 'open', id: 'w1', cp: 2, d: [] })]]);
  assert.equal(run(page({ store: rec, fs: { fin: false } }), 'gsRead()'), false);
});

test("7. while the app's town has no name, and in door mode, nothing is read or written", { skip }, () => {
  const store = new Map();
  const nameless = page({ town: null, store });
  assert.equal(run(nameless, 'gsBegin()'), true, 'the window may open; what is done waits in memory (test 16)');
  assert.equal(run(nameless, 'GS.pend'), true);
  assert.equal(run(nameless, 'gsRead()'), false);
  assert.equal(run(nameless, 'gsPillShown()'), false);
  assert.equal(store.size, 0);
  const door = page({ door: true, store });
  assert.equal(run(door, 'gsBegin()'), false);
  assert.equal(store.size, 0);
  const browser = page({ app: false, store }); // the browser stand-in has no town and works
  assert.equal(run(browser, 'gsBegin()'), true);
  assert.equal(JSON.parse(store.get('hallward.getting-started')).town, '');
});

test('8. the progress line leads to a part that is there, and nothing moves while the walk is set aside', { skip }, () => {
  const p = fresh();
  act(p, 'part', 4);
  assert.equal(id(p), 'c');
  assert.match(run(p, 'gsWhere()'), /^Part 4 of 6 · About you$/);
  assert.match(text(view(p)), /question 1 of 7/);
  assert.match(run(p, 'gsProg()'), /aria-current="step"[^>]*data-gs-part="4"|data-gs-part="4"[^>]*aria-current="step"/);
  act(p, 'part', 1);
  assert.equal(id(p), 'w1');
  act(p, 'part', 9);
  assert.equal(id(p), 'w1', 'a part that is not there is ignored');
  act(p, 'later');
  act(p, 'next');
  assert.equal(id(p), 'w1');
  assert.match(run(p, 'gsProg()'), /disabled/);
});

test("9. the record is small, tagged by town, and holds no text of the person's", { skip }, () => {
  const p = fresh();
  act(p, 'touch');
  act(p, 'next');
  const rec = JSON.parse(p.store.get('hallward.getting-started'));
  assert.deepEqual(Object.keys(rec).sort(), ['a', 'cp', 'd', 'id', 'p', 's', 'st', 'town', 'v', 'w', 'x']);
  assert.equal(rec.a, 0, 'the place in part 4 is a small number, never a word of the person');
  assert.equal(rec.town, 'log T1');
});

test('10. a town of other agents is drawn as it is: its own names, and its own role for an agent the page has no line for', { skip }, () => {
  const p = page();
  p.AG = [{ id: 'douglas', name: 'Douglas', role: 'Lead', hue: '#b48cf2' }, { id: 'constructor', name: 'Odd', role: 'Does odd jobs', hue: '#111111' }];
  run(p, 'gsBegin()');
  act(p, 'next');
  act(p, 'next');
  const v = text(view(p));
  assert.match(v, /The team/);
  assert.match(v, /Does odd jobs/, 'an id that is an object method still shows its own role');
});

test('11. the product text has no writer in it: no "we", "our" or "us"', { skip }, () => {
  const p = fresh();
  const all = [];
  for (const i of [0, 1, 2, 3]) {
    all.push(view(p), run(p, 'gsNote()'), run(p, 'gsWhere()'), foot(p), run(p, 'gsProg()'));
    if (i === 1) act(p, 'touch');
    act(p, 'next');
  }
  all.push(view(p), foot(p));
  act(p, 'later');
  all.push(view(p), foot(p), run(p, 'gsNote()'));
  const t = text(all.join(' ')) + ' ' + text(JSON.stringify(run(p, 'GSLINE')));
  assert.doesNotMatch(t, /\b(we|our|us|we're|let's)\b/i);
  assert.match(t, /Douglas/);
});

// ---- the painter, run over a minimal fake of the page's elements -----------------------------------------------------------
function painterBlock() {
  const s = fs.readFileSync(PAGE, 'utf8').replace(/\r\n/g, '\n');
  const a = s.indexOf('/* getting started painter begin */');
  const b = s.indexOf('/* getting started painter end */');
  assert.ok(a > 0 && b > a, 'the Getting started painter is in the page');
  return s.slice(a, b);
}

// A page with fake elements: the window, its parts, the corner tool, the rest of the page, a card that made itself inert.
function shown(o = {}) {
  const p = page(o);
  const doc = { activeElement: null, listeners: [], addEventListener(t, f) { this.listeners.push([t, f]); }, querySelector() { return null; } };
  const win = { listeners: [], addEventListener(t, f) { this.listeners.push([t, f]); } };
  const timers = [], said = [];
  const els = {};
  function El(id, tag) {
    this.id = id; this.tagName = tag || 'DIV'; this.hidden = false; this.attrs = new Map(); this._html = ''; this.textContent = '';
  }
  El.prototype.setAttribute = function (k, v) { this.attrs.set(k, v); };
  El.prototype.removeAttribute = function (k) { this.attrs.delete(k); };
  El.prototype.hasAttribute = function (k) { return this.attrs.has(k); };
  El.prototype.getAttribute = function (k) { return this.attrs.has(k) ? this.attrs.get(k) : null; };
  El.prototype.focus = function () { doc.activeElement = this; };
  El.prototype.closest = function (sel) {
    return sel.split(',').some((one) => (one.startsWith('#') ? this.id === one.slice(1) : /^\[[\w-]+\]$/.test(one) && this.hasAttribute(one.slice(1, -1)))) ? this : null;
  };
  Object.defineProperty(El.prototype, 'offsetParent', { get() { return {}; } });
  Object.defineProperty(El.prototype, 'innerHTML', { get() { return this._html; }, set(h) { this._html = h; } });
  const mk = (id, tag) => (els[id] = els[id] || new El(id, tag));
  const heading = new El('h', 'H2');
  heading.attrs.set('data-h', '');
  const cache = new Map(); // the same button is the same object while it is drawn, as in a page
  const buttons = (html) => [...html.matchAll(/<button ([^>]*)>/g)].filter((m) => !/\sdisabled/.test(m[1])).map((m, i) => {
    const key = i + ':' + m[1];
    if (cache.has(key)) return cache.get(key);
    const b = new El('', 'BUTTON');
    for (const a of m[1].matchAll(/(data-gs(?:-part|-x)?|role)="([^"]*)"/g)) b.attrs.set(a[1], a[2]);
    cache.set(key, b);
    return b;
  });
  const gs = mk('gs');
  gs.hidden = true;
  gs.querySelectorAll = () => [...buttons(mk('gs-prog').innerHTML), ...(mk('gs-view').innerHTML.includes('data-h') ? [heading] : []), ...buttons(mk('gs-view').innerHTML), ...buttons(mk('gs-foot').innerHTML)];
  mk('gs-view').querySelector = () => (mk('gs-view').innerHTML.includes('data-h') ? heading : null);
  mk('veil').hidden = true;
  const pill = mk('gs-pill', 'BUTTON');
  pill.hidden = true;
  const app = mk('app'), tools = mk('tools'), card = mk('card'), live = mk('live');
  card.setAttribute('inert', ''); // made inert by something else
  doc.body = { children: [app, tools, card, gs, live] };
  Object.assign(p, {
    $: (id) => mk(id), document: doc, window: win, HW: { open: null }, hwClose() {}, viewCam() {}, RM: false, announce: (t) => said.push(t),
    setTimeout: (f) => { timers.push(f); }, townNow: o.town === undefined ? 'log T1' : o.town,
  });
  p.fsTown = () => (p.townNow === null ? null : p.townNow);
  vm.runInContext(painterBlock(), p);
  const fire = (target, type, ev) => { for (const [t, f] of target.listeners) if (t === type) f(ev); };
  return {
    p, doc, els, heading, pill, app, card, gs, timers, said,
    tick() { while (timers.length) timers.shift()(); },
    key(key, shiftKey, target) { const ev = { key, shiftKey: !!shiftKey, target, prevented: false, preventDefault() { this.prevented = true; }, stopPropagation() {} }; fire(win, 'keydown', ev); return ev; },
    click(el) { fire(doc, 'click', { target: el }); },
  };
}

test('12. the first start ends: one beat later the window opens, takes the focus and makes the rest inert; Escape is Later; Escape again goes to the corner tool', { skip }, () => {
  const t = shown();
  run(t.p, 'gsWire()');
  run(t.p, 'gsOpenAfter()');
  assert.equal(t.gs.hidden, true, 'not at once: a beat first');
  t.tick();
  assert.equal(t.gs.hidden, false);
  assert.equal(t.doc.activeElement, t.heading);
  assert.equal(t.app.hasAttribute('inert'), true);
  assert.match(t.els['gs-where'].textContent, /Part 1 of 6 · The town/);
  assert.equal(t.els['gs-view'].hasAttribute('aria-live'), false, 'only the touch reply is announced');
  const e = t.key('Escape');
  assert.equal(e.prevented, true);
  assert.equal(run(t.p, 'GS.st'), 'paused');
  assert.equal(t.gs.hidden, false, 'the "Fine. It waits." screen');
  assert.match(t.els['gs-view'].innerHTML, /Fine\. It waits\./);
  assert.doesNotMatch(t.els['gs-foot'].innerHTML, /Nothing is spent|Nothing runs/);
  t.key('Escape');
  assert.equal(t.gs.hidden, true);
  assert.equal(t.app.hasAttribute('inert'), false);
  assert.equal(t.pill.hidden, false);
  assert.equal(t.doc.activeElement, t.pill, 'the focus goes back to the corner tool');
  assert.equal(t.els['gs-pill-n'].textContent, '0/6');
  assert.equal(t.card.hasAttribute('inert'), true, 'what was inert before stays inert');
  assert.equal(t.card.hasAttribute('data-gs-inert'), false);
});

test('13. Tab wraps inside the window, both ways, and buttons act through the click handler', { skip }, () => {
  const t = shown();
  run(t.p, 'gsWire()');
  run(t.p, 'gsOpenAfter()');
  t.tick();
  const list = t.gs.querySelectorAll();
  const first = list[0], last = list[list.length - 1];
  t.doc.activeElement = last;
  assert.equal(t.key('Tab').prevented, true);
  assert.equal(t.doc.activeElement, first);
  t.doc.activeElement = first;
  assert.equal(t.key('Tab', true).prevented, true);
  assert.equal(t.doc.activeElement, last);
  t.doc.activeElement = list[2];
  assert.equal(t.key('Tab').prevented, false, 'in the middle the browser moves the focus itself');
  const next = list.find((b) => b.getAttribute('data-gs') === 'next');
  t.click(next);
  assert.equal(run(t.p, 'GS.id'), 'w2');
  assert.match(t.els['gs-view'].innerHTML, /Touch Douglas/);
  assert.equal(t.doc.activeElement, t.heading);
});

test('14. a question that waits for the owner is never covered: the window steps aside to the corner tool', { skip }, () => {
  const t = shown();
  t.p.dmYesQ = () => ({ id: 1, job: 1, agent: 'nigel', kind: 'send' });
  run(t.p, 'gsWire()');
  run(t.p, 'gsOpenAfter()');
  t.tick();
  assert.equal(t.gs.hidden, true, 'it never opened');
  assert.equal(JSON.parse(t.p.store.get('hallward.getting-started')).st, 'paused', 'the record says it was set aside');
  assert.equal(t.pill.hidden, false);
  // a record left open, read while a question waits
  const store = new Map([['hallward.start', JSON.stringify({ v: 1, town: 'log T1', st: 'open', id: 'w3', cp: 2, d: [] })]]);
  const u = shown({ store });
  u.p.dmYesQ = () => ({ id: 2 });
  run(u.p, 'gsStart()');
  assert.equal(u.gs.hidden, true);
  assert.equal(JSON.parse(store.get('hallward.getting-started')).st, 'paused');
  assert.equal(run(u.p, 'GS.id'), 'w3', 'the place is kept');
  // a question that arrives while the window is open
  const v = shown();
  run(v.p, 'gsOpenAfter()');
  v.tick();
  assert.equal(v.gs.hidden, false);
  v.p.dmYesQ = () => ({ id: 3 });
  run(v.p, 'gsStart()');
  assert.equal(v.gs.hidden, true);
  assert.equal(v.app.hasAttribute('inert'), false);
  // and a card the person has open
  const w = shown();
  w.els.veil.hidden = false;
  run(w.p, 'gsOpenAfter()');
  w.tick();
  assert.equal(w.gs.hidden, true, 'not over an open card');
});

test('14b. a window the person opened is not set aside by a question that was already waiting; a newer question does, and the focus and a spoken line go to the corner tool', { skip }, () => {
  const t = shown();
  t.p.dmYesQ = () => ({ id: 7 });
  run(t.p, 'gsWire()');
  run(t.p, 'gsStart()');
  assert.equal(t.pill.hidden, false);
  t.click(t.pill); // the person opens it with a question already waiting
  assert.equal(t.gs.hidden, false);
  assert.equal(run(t.p, 'GS.auto'), false);
  run(t.p, 'gsStart()');
  run(t.p, 'gsStart()');
  assert.equal(t.gs.hidden, false, 'it survives the next reads');
  assert.equal(run(t.p, 'GS.st'), 'open');
  t.p.dmYesQ = () => ({ id: 8 }); // a new question arrives
  run(t.p, 'gsStart()');
  assert.equal(t.gs.hidden, true);
  assert.equal(t.doc.activeElement, t.pill, 'the focus is not left inside the hidden window');
  assert.equal(t.app.hasAttribute('inert'), false);
  assert.deepEqual(t.said, ['Getting started is set aside. A question waits for your yes.']);
  // "Pick up where I stopped" is also the person's own: it clears the mark
  const u = shown();
  run(u.p, 'gsOpenAfter()');
  u.tick();
  assert.equal(run(u.p, 'GS.auto'), true);
  act(u.p, 'later');
  act(u.p, 'resume');
  assert.equal(run(u.p, 'GS.auto'), false);
  u.p.dmYesQ = () => ({ id: 9 });
  run(u.p, 'gsStart()');
  assert.equal(u.gs.hidden, true, 'a question that came after it opened');
});

test('15. a window that shows cannot stick: when the record is gone for this town, the next read draws it away; a quiet read leaves it alone', { skip }, () => {
  const t = shown();
  run(t.p, 'gsOpenAfter()');
  t.tick();
  const before = t.els['gs-view'].innerHTML;
  run(t.p, 'gsStart()');
  assert.equal(t.els['gs-view'].innerHTML, before, 'nothing drawn again');
  t.p.townNow = 'log T2'; // the town is another town now
  run(t.p, 'gsStart()');
  assert.equal(run(t.p, 'GS'), null);
  assert.equal(t.gs.hidden, true);
  assert.equal(t.app.hasAttribute('inert'), false);
});

test('16. a town whose name is unknown when the first start ends keeps the phase: it is written on the first read that names it', { skip }, () => {
  const t = shown({ town: null });
  run(t.p, 'gsWire()');
  run(t.p, 'gsOpenAfter()');
  t.tick();
  assert.equal(t.gs.hidden, false, 'the window opens as for any town');
  assert.equal(run(t.p, 'GS.pend'), true);
  act(t.p, 'skip');
  act(t.p, 'town');
  assert.equal(t.p.store.size, 0, 'nothing is written while the town has no name');
  run(t.p, 'gsStart()');
  assert.equal(t.p.store.size, 0, 'and still none while it has none');
  t.p.townNow = 'log T1';
  run(t.p, 'gsStart()');
  const rec = JSON.parse(t.p.store.get('hallward.getting-started'));
  assert.equal(rec.town, 'log T1');
  assert.equal(rec.st, 'closed', '"Go to my town" was not lost');
  assert.deepEqual(rec.d, [1]);
  assert.equal(run(t.p, 'GS.pend'), false);
});

test('16b. progress made over one town is never written under the next', { skip }, () => {
  const t = shown();
  run(t.p, 'gsOpenAfter()');
  t.tick();
  const first = t.p.store.get('hallward.getting-started');
  assert.equal(JSON.parse(first).town, 'log T1');
  t.p.townNow = null; // the name is lost for a while
  act(t.p, 'skip');
  assert.equal(run(t.p, 'GS.pend'), true);
  assert.equal(t.p.store.get('hallward.getting-started'), first, 'nothing written while unnamed');
  t.p.townNow = 'log T2'; // and the town that is read next is another one
  run(t.p, 'gsStart()');
  assert.equal(run(t.p, 'GS'), null, 'dropped');
  assert.equal(t.gs.hidden, true);
  assert.equal(JSON.parse(t.p.store.get('hallward.getting-started')).town, 'log T1', 'the old record is as it was; nothing is under T2');
  // the same town coming back is written
  const u = shown();
  run(u.p, 'gsOpenAfter()');
  u.tick();
  u.p.townNow = null;
  act(u.p, 'skip');
  u.p.townNow = 'log T1';
  run(u.p, 'gsStart()');
  assert.equal(JSON.parse(u.p.store.get('hallward.getting-started')).id, 'c');
});

test('17. a town with no record shows the corner tool, which opens part 1, step 1, and never opens by itself', { skip }, () => {
  const t = shown();
  run(t.p, 'gsWire()');
  run(t.p, 'gsStart()');
  assert.equal(t.gs.hidden, true, 'never by itself');
  assert.equal(t.pill.hidden, false);
  assert.equal(t.els['gs-pill-n'].textContent, '0/6');
  assert.equal(t.p.store.size, 0, 'looking writes nothing');
  t.click(t.pill);
  assert.equal(t.gs.hidden, false);
  assert.equal(run(t.p, 'GS.id'), 'w1');
  assert.equal(run(t.p, 'GS.st'), 'open');
  assert.equal(JSON.parse(t.p.store.get('hallward.getting-started')).id, 'w1');
  // no tool in door mode, nor while the first start is not over
  const d = shown({ door: true });
  d.pill.hidden = false;
  run(d.p, 'gsStart()');
  assert.equal(d.pill.hidden, true);
  const f = shown({ fs: { fin: false } });
  f.pill.hidden = false;
  run(f.p, 'gsStart()');
  assert.equal(f.pill.hidden, true);
});

test('18. the page calls the Getting started parts where the first start ends, where the town is read, and at the start', { skip }, () => {
  const s = fs.readFileSync(PAGE, 'utf8').replace(/\r\n/g, '\n');
  const part = (a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i > 0 && j > i, a); return s.slice(i, j); };
  assert.match(part('function fsTkFinish(', '\n'), /fsLeave\(true\);gsOpenAfter\(\)/);
  assert.match(part('function fsFinish(', 'function fsProjects'), /gsOpenAfter\(\)/);
  assert.match(part('function dmTake(', 'function dmCopy'), /gsStart\(\)/);
  assert.match(s, /hwInit\(\);gsWire\(\);if\(!DM\)gsStart\(\);/);
  assert.match(s, /<button class="hw-tool" id="gs-pill"/);
});

// ======================================================================================================================
// Part 2, "Explained" (DESIGN.md 0.8): four short answers as tabs, and the one-time hints at the moments that exist today
// ======================================================================================================================
const JOB_KINDS = require('../../engine/src/job-kinds');
const toPart2 = (o) => { const p = fresh(o); for (let i = 0; i < 4; i++) act(p, 'next'); assert.equal(run(p, 'GS.cp'), 2); return p; };
const tab = (p, i) => text(run(p, 'gsXPanel(' + i + ')'));
const ALL = [0, 1, 2, 3];

test('20. part 2 shows four tabs with the tablist pattern, the first one selected, and a line saying when the answer appears', { skip }, () => {
  const p = toPart2();
  const v = view(p);
  assert.equal((v.match(/role="tab"/g) || []).length, 4);
  assert.match(v, /role="tablist"/);
  assert.match(v, /id="gs-xt0"[^>]*aria-selected="true"[^>]*tabindex="0"/);
  assert.equal((v.match(/aria-selected="false"[^>]*tabindex="-1"/g) || []).length, 3, 'only the selected tab is in the tab order');
  assert.match(v, /role="tabpanel" aria-labelledby="gs-xt0"/);
  const t = text(v);
  for (const n of ['What a job is', 'What it costs, and who pays', 'What the team may and may never do', 'What happens to your files']) assert.match(t, new RegExp(n));
  assert.match(tab(p, 0), /Shown once, the next time you start a job in the talk\./);
  assert.match(tab(p, 1), /Shown once, the next time you open Budget\./);
  assert.match(tab(p, 2), /Shown once, the next time a job asks for your yes\./);
  assert.match(tab(p, 3), /Shown once, the first time you hand over a note in part 4\./, 'the moment is the first note handed over');
  assert.match(run(p, 'gsNote()'), /Part 2 of 6 · Explained/);
  assert.match(run(p, 'gsNote()'), /Answer 1 of 4/);
  assert.match(text(run(p, 'gsFoot()')), /Back.*Later.*Next/);
});

test('21. each tab says only what the engine and the page can back up', { skip }, () => {
  const p = toPart2();
  // 1 a job
  assert.match(tab(p, 0), /one thing you ask for, in one sentence/);
  assert.match(tab(p, 0), /another agent may check/);
  // 2 cost: the plan way is built and switched off, so the text says "built to"; the dollars are estimates; the limit stops the next run
  assert.match(tab(p, 1), /With Claude installed and signed in, a job you give Douglas runs on your own Claude plan, so nothing is counted in dollars/);
  assert.match(tab(p, 1), /two limits, a 5-hour one and a weekly one/);
  assert.match(tab(p, 1), /Without Claude the town's agents are stand-ins and nothing is used/);
  assert.match(tab(p, 1), /Without Claude The town's agents are stand-ins; nothing is used/, 'the rows say the same, conditionally');
  assert.match(tab(p, 1), /Your two Claude limits, as Claude reports them/);
  assert.match(tab(p, 1), /Your own Claude plan, when signed in/);
  assert.match(tab(p, 1), /pauses new work at the line you set in Budget/);
  assert.doesNotMatch(tab(p, 1), /your week|busy day/i);
  // 3 the table of kinds, from the engine itself
  for (const k of ['send_or_post', 'release', 'release_go']) assert.equal(JOB_KINDS.levelOf(k), 'ask', k + ' waits for a yes');
  for (const k of ['delete', 'move_money', 'change_security']) assert.ok(JOB_KINDS.NEVER_KINDS.includes(k), k + ' is never a job');
  for (const k of ['calendar_entry', 'file_document', 'build_slice', 'open_change_request', 'draft_reply']) assert.equal(JOB_KINDS.levelOf(k), 'tell', k + ' is done and then shown');
  assert.match(tab(p, 2), /Does, then shows you/);
  assert.match(tab(p, 2), /a draft, a calendar entry or a filed document/);
  assert.match(tab(p, 2), /stops for your yes before it sends, posts or releases/);
  assert.match(tab(p, 2), /Deleting, moving money and changing a security setting are never a job/);
  assert.match(tab(p, 2), /sends, posts or releases\./, 'the asking is for send, post and release only');
  assert.doesNotMatch(tab(p, 2), /spend|spending/i, 'a job does not "spend": moving money is never a job');
  // 4 notes: part 4 keeps a typed note, and Remove deletes it (tests 44 to 60 run both); a file is not read, so the text promises none
  assert.match(tab(p, 3), /Your notes stay on this computer, inside HallWard, until you remove them/);
  assert.match(tab(p, 3), /Removing one deletes it/);
  assert.match(tab(p, 3), /Nothing reads a note yet/);
  assert.match(tab(p, 3), /the text of a job goes to Claude to do the work/);
  assert.doesNotMatch(tab(p, 3), /town's own folder|own folder/, 'a note is kept in the app, not in a folder');
  assert.match(tab(p, 3), /Files can be added later/);
  assert.doesNotMatch(tab(p, 3), /arrives with part 4|Choose a file|hand over a file/i, 'no file picker exists, so none is promised');
});

test('22. a tab is chosen by the record, kept with the place, and Later and Pick up land on the same tab; a bad tab falls back to the first', { skip }, () => {
  const store = new Map();
  const p = toPart2({ store });
  act(p, 'tab', 2);
  assert.equal(run(p, 'GS.x'), 2);
  assert.match(view(p), /id="gs-xt2"[^>]*aria-selected="true"/);
  assert.match(text(view(p)), /Deleting, moving money/);
  assert.match(run(p, 'gsNote()'), /Answer 3 of 4/);
  assert.equal(JSON.parse(store.get('hallward.getting-started')).x, 2);
  act(p, 'tab', 7); act(p, 'tab', -1); act(p, 'tab', 1.5);
  assert.equal(run(p, 'GS.x'), 2, 'a number outside the four is not a tab');
  act(p, 'later');
  assert.equal(run(p, 'GS.st'), 'paused');
  act(p, 'tab', 0);
  assert.equal(run(p, 'GS.x'), 2, 'a window set aside takes no tab');
  const r = page({ store });
  assert.equal(run(r, 'gsRead()'), true);
  act(r, 'pill'); act(r, 'resume');
  assert.equal(id(r), 'c');
  assert.equal(run(r, 'GS.cp'), 2);
  assert.equal(run(r, 'GS.x'), 2, 'resume lands on the same tab, after a reload too');
  const bad = new Map([['hallward.start', JSON.stringify({ v: 1, town: 'log T1', st: 'open', id: 'c', cp: 2, x: 9, d: [1] })]]);
  const b = page({ store: bad });
  run(b, 'gsRead()');
  assert.equal(run(b, 'GS.x'), 0);
  const old = new Map([['hallward.start', JSON.stringify({ v: 1, town: 'log T1', st: 'open', id: 'c', cp: 2, d: [1] })]]);
  const o = page({ store: old });
  run(o, 'gsRead()');
  assert.equal(run(o, 'GS.x'), 0, 'a record from before the tabs has no tab');
  const w = fresh();
  act(w, 'tab', 1);
  assert.equal(run(w, 'GS.x'), 0, 'no tab on the walk');
});

test('23. Next on part 2 marks it done and opens part 3, the set-up check; Back returns to part 2 on the same tab', { skip }, () => {
  const p = toPart2();
  act(p, 'tab', 3);
  act(p, 'next');
  assert.equal(id(p), 'c');
  assert.equal(run(p, 'GS.cp'), 3);
  assert.equal(JSON.stringify(run(p, 'GS.d').slice().sort()), '[1,2]');
  const v = text(view(p));
  assert.match(v, /Part 3 of 6/);
  assert.match(v, /Set-up check/);
  assert.doesNotMatch(v, /not ready yet/);
  assert.match(run(p, 'gsProg()'), /class="done"[^>]*data-gs-part="2"/);
  assert.match(foot(p), />Next</);
  act(p, 'back');
  assert.equal(run(p, 'GS.cp'), 2);
  assert.equal(run(p, 'GS.x'), 3);
  act(p, 'back');
  assert.equal(id(p), 'w4');
  const q = fresh();
  act(q, 'part', 4);
  act(q, 'next');
  assert.equal(run(q, 'GS.cp'), 4, 'Next does nothing on a placeholder');
  assert.equal(JSON.stringify(run(q, 'GS.d')), '[]');
});

test('24. part 2 and its hints have no writer in the text: no "we", "our" or "us"', { skip }, () => {
  const p = toPart2();
  const parts = [view(p), run(p, 'gsNote()'), foot(p)];
  for (const i of ALL) { act(p, 'tab', i); parts.push(view(p)); }
  for (const k of ['job', 'budget', 'yes']) { parts.push(run(p, 'gsHintBox(' + JSON.stringify(k) + ')')); }
  assert.doesNotMatch(text(parts.join(' ')), /\b(we|our|us|we're|let's)\b/i);
});

// ---- the hints ----------------------------------------------------------------------------------------------------------
const hint = (p, k, moment) => run(p, 'gsHintShow(' + JSON.stringify(k) + ',' + moment + ')');

test('25. a hint is shown once at its moment, stays until it is taken away, and never comes back, not after "Got it", not after a reload', { skip }, () => {
  const store = new Map();
  const p = page({ store });
  assert.equal(hint(p, 'job', false), '', 'no moment, no hint');
  const h = hint(p, 'job', true);
  assert.match(h, /data-gs-hintbox="job"/);
  assert.match(text(h), /Douglas A job is one thing you ask for/);
  assert.match(text(h), /All four answers are in Getting started, in the corner\./);
  assert.match(h, /data-gs-hint="job">Got it</);
  assert.equal(hint(p, 'job', false), h, 'a redraw while it is on the page keeps it');
  run(p, "gsHintDismiss('job')");
  assert.equal(hint(p, 'job', true), '', 'taken away: never again');
  assert.deepEqual(JSON.parse(store.get('hallward.hints')), { v: 1, towns: { 'log T1': ['job'] } });
  const r = page({ store }); // a reload
  assert.equal(hint(r, 'job', true), '', 'not after a reload');
  assert.match(hint(r, 'budget', true), /hintbox="budget"/, 'the other hints are their own');
  assert.match(text(hint(r, 'budget', true)), /With Claude installed and signed in, a job you give Douglas runs on your own Claude plan/);
  assert.match(text(hint(r, 'yes', true)), /stops for your yes/);
  const s = JSON.parse(store.get('hallward.hints'));
  assert.deepEqual(s.towns['log T1'].sort(), ['budget', 'job', 'yes']);
  assert.deepEqual(Object.keys(s).sort(), ['towns', 'v'], 'no word of the person is kept');
  const u = page({ store: new Map(store) }); // another page over the same store: all three are used up
  for (const k of ['job', 'budget', 'yes']) assert.equal(hint(u, k, true), '');
});

test("26. a hint is kept for its town, and shows nowhere that cannot keep it: another town, no name, door mode, the browser stand-in, the first start", { skip }, () => {
  const store = new Map();
  const a = page({ store });
  hint(a, 'job', true);
  const b = page({ store, town: 'log T2' });
  assert.match(hint(b, 'job', true), /gs-hint/, "another town's list is not this town's");
  const back = page({ store }); // going back to the first town: its hint stays used up, for good
  assert.equal(hint(back, 'job', true), '', 'switching towns never brings a hint back');
  assert.deepEqual(Object.keys(JSON.parse(store.get('hallward.hints')).towns).sort(), ['log T1', 'log T2']);
  const odd1 = page({ store: new Map(), town: '__proto__' });
  assert.match(hint(odd1, 'job', true), /gs-hint/, 'a town with an odd name is a town like any other');
  assert.equal(hint(page({ store: odd1.store, town: '__proto__' }), 'job', true), '');
  assert.equal(page({ town: null }).store.size, 0);
  const none = page({ town: null });
  assert.equal(hint(none, 'job', true), '', 'a town with no name yet');
  assert.equal(none.store.size, 0);
  assert.equal(hint(page({ door: true }), 'budget', true), '', 'door mode');
  assert.equal(hint(page({ app: false }), 'budget', true), '', 'the stand-in');
  const f = page({ fs: { fin: false } });
  assert.equal(hint(f, 'job', true), '', 'during the first start');
  assert.equal(f.store.size, 0);
  const w = fresh(); // the Getting started window is over the town
  assert.equal(hint(w, 'budget', true), '', 'never under the window, and then it is not used up');
  assert.equal(w.store.has('hallward.hints'), false);
  act(w, 'town');
  assert.match(hint(w, 'budget', true), /gs-hint/, 'once the window is away it is still due');
  const damaged = new Map([['hallward.hints', '{"v":1,"towns":{"log T1":"job"}}']]);
  assert.match(hint(page({ store: damaged }), 'job', true), /gs-hint/, 'a damaged list is ignored');
  const odd = new Map([['hallward.hints', JSON.stringify({ v: 1, towns: { 'log T1': ['job', 'job', 'x', 4] } })]]);
  const o = page({ store: odd });
  assert.equal(hint(o, 'job', true), '');
  assert.match(hint(o, 'budget', true), /gs-hint/);
});

test('27. the page draws the hints where the moments are: a job made, Budget opened, a question that asks for the yes; always in the flow and before the question', { skip }, () => {
  const s = fs.readFileSync(PAGE, 'utf8').replace(/\r\n/g, '\n');
  const part = (a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i > 0 && j > i, a); return s.slice(i, j); };
  assert.match(part('function dmSend(', 'function dmYesQ'), /J\.some\(function\(j\)\{return j&&j\.id!=null\}\)\)\{gsHintJob\(\);hwThread\(\)\}/);
  assert.match(part("if(k==='budget'){var m=d.money", 'function dmNowHtml'), /return h\+gsHintShow\('budget',true\)\+/);
  assert.match(part('function hwThread(', 'function hwSay'), /dmYes\(th\);gsHintThread\(th\)/);
  assert.match(s.slice(s.indexOf('function dmRender(')), /dmYes\(th\);gsHintThread\(th\);var now/);
  const css = s.match(/\.gs-hint\{[^}]*\}/)[0];
  assert.doesNotMatch(css, /position\s*:\s*(fixed|absolute)|z-index/, 'a hint takes room in the flow and covers nothing');
});

test('28. in the talk, a hint goes in before the question that waits for the yes, so the question stays the last thing; the job hint and the yes hint do not double', { skip }, () => {
  const t = shown();
  t.p.dmYesQ = () => ({ id: 5, job: 2, agent: 'nigel', kind: 'send_or_post' });
  const parts = ['<p class="hw-l">a</p>', '<div class="dm-yes">the question</div>'];
  const th = {
    dataset: {},
    querySelector(sel) {
      if (sel === '.dm-yes') return { insertAdjacentHTML(pos, h) { assert.equal(pos, 'beforebegin'); parts.splice(parts.findIndex((x) => x.includes('dm-yes')), 0, h); } };
      const m = sel.match(/data-gs-hintbox="(\w+)"/);
      return m && parts.some((x) => x.includes('data-gs-hintbox="' + m[1] + '"')) ? {} : null;
    },
    insertAdjacentHTML(pos, h) { assert.equal(pos, 'beforeend'); parts.push(h); },
  };
  run(t.p, 'gsHintJob()');
  run(t.p, 'gsHintThread')(th);
  run(t.p, 'gsHintThread')(th);
  assert.equal(parts.length, 4, 'the job hint, the yes hint, once each');
  assert.match(parts[1], /hintbox="job"/);
  assert.match(parts[2], /hintbox="yes"/);
  assert.match(parts[3], /dm-yes/, 'the question is last');
  // a hint that scrolled off the top of the talk is not drawn again at the end
  const gone = parts.findIndex((x) => x.includes('hintbox="job"'));
  parts.splice(gone, 1);
  run(t.p, 'gsHintThread')(th);
  assert.equal(parts.length, 3, 'not redrawn: the talk already had it');
  assert.equal(th.dataset.gsh, 'job,yes');
  th.dataset = {}; // the talk is drawn whole again (it was closed and opened): the hint still on the page comes back
  run(t.p, 'gsHintThread')(th);
  assert.ok(parts.some((x) => x.includes('hintbox="job"')), 'a new talk shows it again until "Got it"');
  parts.length = 0; parts.push('<p class="hw-l">a</p>', '<div class="dm-yes">the question</div>', ''); parts.length = 2; th.dataset = {};
  run(t.p, "gsHintDismiss('job')"); run(t.p, "gsHintDismiss('yes')");
  run(t.p, 'gsHintThread')(th);
  assert.equal(parts.length, 2, 'taken away is taken away');
  // no question waiting: no yes hint, and a job hint goes to the end
  const u = shown();
  u.p.dmYesQ = () => null;
  const q = ['<p class="hw-l">a</p>'];
  const th2 = { dataset: {}, querySelector: (sel) => (sel === '.dm-yes' ? null : null), insertAdjacentHTML(pos, h) { q.push(h); } };
  run(u.p, 'gsHintThread')(th2);
  assert.equal(q.length, 1, 'no moment, no hint');
  run(u.p, 'gsHintJob()');
  run(u.p, 'gsHintThread')(th2);
  assert.equal(q.length, 2);
});

test('29. "Got it" takes the hint away at once and puts the focus back into the talk', { skip }, () => {
  const t = shown();
  run(t.p, 'gsWire()');
  hint(t.p, 'budget', true);
  const removed = [];
  const box = { closest: () => null, remove() { removed.push(1); } };
  const btn = { attrs: { 'data-gs-hint': 'budget' }, getAttribute(k) { return this.attrs[k] || null; }, closest(sel) { return sel === '[data-gs-hint]' ? this : sel === '.gs-hint' ? box : null; } };
  const input = { disabled: false, focus() { t.doc.activeElement = input; } };
  t.els['hw-in'] = input;
  box.closest = (sel) => (sel === '#hw-th' ? {} : null);
  t.click(btn);
  assert.deepEqual(removed, [1]);
  assert.equal(t.doc.activeElement, input);
  assert.equal(hint(t.p, 'budget', true), '', 'and it does not come back');
});

// ---- the tabs, in the window --------------------------------------------------------------------------------------------
test('30. the tabs move by click and by the arrow keys, Home and End; the focus follows, the panel changes in place and nothing is animated', { skip }, () => {
  const t = shown();
  run(t.p, 'gsWire()');
  run(t.p, 'gsOpenAfter()');
  t.tick();
  for (let i = 0; i < 4; i++) t.click(t.gs.querySelectorAll().find((b) => b.getAttribute('data-gs') === 'next'));
  assert.equal(run(t.p, 'GS.cp'), 2);
  const mkTab = (i) => {
    const e = { attrs: new Map([['role', 'tab'], ['data-gs-x', String(i)], ['aria-selected', String(i === 0)], ['tabindex', i === 0 ? '0' : '-1']]),
      getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }, setAttribute(k, v) { this.attrs.set(k, v); }, hasAttribute(k) { return this.attrs.has(k); },
      focus() { t.doc.activeElement = e; }, closest(sel) { return sel.split(',').some((one) => /^\[[\w-]+\]$/.test(one) && this.attrs.has(one.slice(1, -1))) ? e : null; } };
    return e;
  };
  const tabs = [0, 1, 2, 3].map(mkTab);
  t.els['gs-view'].querySelectorAll = () => tabs;
  const panel = t.p.$('gs-xp');
  const heading = t.doc.activeElement;
  t.click(tabs[1]);
  assert.equal(run(t.p, 'GS.x'), 1);
  assert.equal(tabs[1].getAttribute('aria-selected'), 'true');
  assert.equal(tabs[0].getAttribute('aria-selected'), 'false');
  assert.equal(tabs[1].getAttribute('tabindex'), '0');
  assert.equal(tabs[0].getAttribute('tabindex'), '-1');
  assert.match(panel.innerHTML, /With Claude installed and signed in/);
  assert.equal(panel.getAttribute('aria-labelledby'), 'gs-xt1');
  assert.match(t.els['gs-note'].innerHTML, /Answer 2 of 4/);
  const go = (key, from) => { const ev = t.key(key, false, tabs[from]); assert.equal(ev.prevented, true, key); return run(t.p, 'GS.x'); };
  assert.equal(go('ArrowRight', 1), 2);
  assert.equal(t.doc.activeElement, tabs[2], 'the focus follows the arrow');
  assert.equal(go('ArrowRight', 2), 3);
  assert.equal(go('ArrowRight', 3), 0, 'it wraps');
  assert.equal(go('ArrowLeft', 0), 3, 'it wraps back');
  assert.equal(go('Home', 3), 0);
  assert.equal(go('End', 0), 3);
  assert.equal(t.doc.activeElement, tabs[3]);
  assert.match(panel.innerHTML, /Part 4/);
  assert.equal(JSON.parse(t.p.store.get('hallward.getting-started')).x, 3, 'each move is kept');
  const other = t.key('ArrowRight', false, { getAttribute: () => 'button' });
  assert.equal(other.prevented, false, 'an arrow on anything but a tab is left to the browser');
});

test('31. the tabs are not animated, and the new styles keep reduced motion and the hover gate', { skip }, () => {
  const s = fs.readFileSync(PAGE, 'utf8').replace(/\r\n/g, '\n');
  assert.match(s, /function gsXPaint\(focus\)/);
  const xp = s.slice(s.indexOf('function gsXPaint'), s.indexOf('function gsHintThread'));
  assert.doesNotMatch(xp, /animation|classList|\.gs-enter/, 'a tab changes in place: no entrance on a keyboard move');
  assert.match(s, /@media \(hover:hover\) and \(pointer:fine\)\{\.gs-tabs button\[aria-selected="false"\]:hover/);
  assert.match(s, /@media \(prefers-reduced-motion:reduce\)\{\.gs-hint\{animation:gsfade \.12s linear both\}\.gs-tabs button\{transition:none\}/);
  assert.doesNotMatch(s.match(/\.gs-tabs button\{[^}]*\}/)[0], /transition:\s*all/);
});

test('32. the stand-in has no hints and its text does not promise them', { skip }, () => {
  const p = page({ app: false });
  run(p, 'gsBegin()');
  for (let i = 0; i < 4; i++) act(p, 'next');
  const v = text(view(p));
  assert.match(v, /Four short answers/);
  assert.doesNotMatch(v, /Each one also appears by itself, once, at the moment/, 'it never shows a hint');
  assert.match(v, /In your own town, each one also appears by itself, once\./);
  for (const i of ALL) assert.match(tab(p, i), /Shown once, in your own town, at the moment it matters\./, 'no tab claims a moment the stand-in does not have');
  assert.match(text(view(toPart2())), /Each one also appears by itself, once, at the moment it matters\./, 'in a town the promise stands');
});

test('33. Tab inside part 2 goes through the panel to Back, Later and Next, and wraps from the last to the first and back (the real handler)', { skip }, () => {
  const t = shown();
  run(t.p, 'gsWire()');
  run(t.p, 'gsOpenAfter()');
  t.tick();
  for (let i = 0; i < 4; i++) t.click(t.gs.querySelectorAll().find((b) => b.getAttribute('data-gs') === 'next'));
  assert.equal(run(t.p, 'GS.cp'), 2);
  const el = (tag, attrs) => {
    const e = { tagName: tag, attrs: new Map(Object.entries(attrs)), offsetParent: {}, getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }, hasAttribute(k) { return this.attrs.has(k); }, focus() { t.doc.activeElement = e; } };
    return e;
  };
  const prog = [1, 2, 3].map((n) => el('BUTTON', { 'data-gs-part': String(n) }));
  const tabs = [0, 1, 2, 3].map((i) => el('BUTTON', { role: 'tab', 'data-gs-x': String(i), tabindex: i === 0 ? '0' : '-1' }));
  const panel = el('DIV', { role: 'tabpanel', tabindex: '0' });
  const feet = ['back', 'later', 'next'].map((k) => el('BUTTON', { 'data-gs': k }));
  const heading = el('H2', { 'data-h': '', tabindex: '-1' });
  const SEL = 'button:not([disabled]):not([tabindex="-1"]),input:not([disabled]),textarea:not([disabled]),[data-h],[role="tabpanel"]';
  t.gs.querySelectorAll = (sel) => {
    assert.equal(sel, SEL, 'the focus list is the tab-order controls, the heading and the panel');
    return [...prog, heading, ...tabs, panel, ...feet].filter((e) => (e.tagName === 'BUTTON' && e.getAttribute('tabindex') !== '-1') || e.hasAttribute('data-h') || e.getAttribute('role') === 'tabpanel');
  };
  const list = t.gs.querySelectorAll(SEL);
  assert.ok(list.includes(panel) && !list.includes(tabs[1]), 'the panel is in, the unselected tabs are out');
  t.doc.activeElement = panel;
  assert.equal(t.key('Tab').prevented, false, 'Tab from the panel goes on to Back by itself');
  assert.equal(t.doc.activeElement, panel);
  assert.equal(t.key('Tab', true).prevented, false, 'Shift+Tab from the panel goes back to the tab');
  t.doc.activeElement = feet[2];
  assert.equal(t.key('Tab').prevented, true);
  assert.equal(t.doc.activeElement, prog[0], 'from Next it wraps to the first control');
  assert.equal(t.key('Tab', true).prevented, true);
  assert.equal(t.doc.activeElement, feet[2], 'and back to Next');
  t.doc.activeElement = feet[0];
  assert.equal(t.key('Tab').prevented, false, 'Back, Later and Next are reachable');
  const css = fs.readFileSync(PAGE, 'utf8');
  assert.match(css, /#gs :is\(button,\[data-h\],\[role="tabpanel"\]\):focus-visible\{outline/, 'the panel shows where the focus is');
});

// ---- the real functions of the page, run in the sandbox over stand-ins for what they call --------------------------------------
function pageFn(name) {
  const s = fs.readFileSync(PAGE, 'utf8').replace(/\r\n/g, '\n');
  const a = s.indexOf('function ' + name + '(');
  assert.ok(a >= 0, name);
  const ends = ['\nfunction ', '\n/*', '\nif(DM){DM.seen'].map((m) => s.indexOf(m, a + 5)).filter((i) => i > 0);
  return s.slice(a, Math.min(...ends));
}
function livePage(o = {}) {
  const p = page({ money: { spent: 0.4, ceiling: 3 }, ...o });
  Object.assign(p, {
    HW: { open: null }, dmJobs: () => [], dmList: (x, k) => (x && Array.isArray(x[k]) ? x[k] : []), uc: (x) => String(x), hwX: () => '', money: (v) => '$' + v,
    dmTxt: (x) => String(x == null ? '' : x), NR: 'not recorded', dmMode: () => 'key', dmLimHtml: () => '', dmRunHtml: () => '', dmRunCeil: () => null, dmRunMoney: (n) => '$' + n, dmCapNote: () => '', AB: {}, an: (x) => String(x), kw: (x) => String(x), announce() {}, dmLock() {},
  });
  p.dmM = (v) => '$' + Number(v).toFixed(2);
  return p;
}

test("34. the real Budget card draws the hint once, keeps it on a redraw, and not again after \"Got it\" or a reload", { skip }, () => {
  const p = livePage();
  vm.runInContext(pageFn('dmToolHtml'), p);
  const first = run(p, "dmToolHtml('budget')");
  assert.match(first, /data-gs-hintbox="budget"/);
  assert.ok(first.indexOf('gs-hint') < first.indexOf('hw-money'), 'the hint comes first and covers nothing');
  assert.match(run(p, "dmToolHtml('budget')"), /data-gs-hintbox="budget"/, 'the redraw of the open card keeps it');
  run(p, "gsHintDismiss('budget')");
  assert.doesNotMatch(run(p, "dmToolHtml('budget')"), /gs-hint/);
  const r = livePage({ store: p.store });
  vm.runInContext(pageFn('dmToolHtml'), r);
  assert.doesNotMatch(run(r, "dmToolHtml('budget')"), /gs-hint/, 'not after a reload');
  assert.match(run(r, "dmToolHtml('budget')"), /\$0\.40/, 'the card itself is as it was');
  const q = livePage({ fs: { fin: false } });
  vm.runInContext(pageFn('dmToolHtml'), q);
  assert.doesNotMatch(run(q, "dmToolHtml('budget')"), /gs-hint/, 'not in the first start');
});

test('34b. on a plan the real Budget card shows the two Claude limits, not dollars, and says when a limit could not be read', { skip }, () => {
  const p = livePage();
  const use = { guard: { pause_pct: 90, warn_pct: 80 }, reading: { session: { pct: 83, resets_at: '2026-12-23T18:00:00Z' }, week: { pct: 40, resets_at: null } },
    standing: { state: 'near', window: 'session' }, estimate: { session: 6, week: 1, runs: 5 } };
  Object.assign(p, { dmMode: () => 'plan', dmUse: () => use, dmPzHtml: () => '<div data-test="stepper"></div>', dmWhen: () => '23 Dec, 20:00', gsHintShow: () => '' });
  for (const n of ['dmWin', 'dmUseNote', 'dmPlanHtml', 'dmToolHtml']) vm.runInContext(pageFn(n), p);
  const html = run(p, "dmToolHtml('budget')");
  assert.match(html, /5-hour limit/);
  assert.match(html, /83% used/);
  assert.match(html, /Weekly limit/);
  assert.match(html, /an estimate from 5 measured jobs/);
  assert.match(html, /dir="rtl" lang="he"/, 'the word before a limit is full is also in Hebrew, right to left');
  assert.doesNotMatch(html, /hw-money|\$/, 'no dollars on a plan');
  assert.match(html, /data-test="stepper"/);
  use.reading = null; use.estimate = null; use.standing = { state: 'unknown' };
  const none = run(p, "dmToolHtml('budget')");
  assert.match(none, /could not be read/);
  assert.match(none, /No estimate yet/);
});

test('35. the real dmSend makes the job hint due only when a job was made, and redraws the talk after the job lines', { skip }, async () => {
  const p = livePage();
  const calls = [];
  const answer = { ok: true, j: { said: 'Taken.', jobs: [{ id: 7, agent: 'nigel', kind: 'code_review' }] } };
  Object.assign(p, {
    dmKey: () => 'k1', hwSay: (a, t) => calls.push('say:' + t), hwThread: () => calls.push('thread'), dmAsk: () => Promise.resolve(answer), dmJson: (x) => x,
    dmNews() {}, dmRead() {}, dmRefusal: () => 'no', dmWhy: () => '', dmDown() {},
  });
  run(p, 'DM.down=false;DM.sending=false;DM.pend=null;DM.seen={}');
  vm.runInContext(pageFn('dmSend'), p);
  const input = { value: 'check it' };
  p.dmSend(input, 'check it');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls[calls.length - 1], 'thread', 'the talk is drawn again after the job lines');
  assert.ok(calls.findIndex((c) => c.startsWith('say:Job 7')) < calls.indexOf('thread'));
  assert.equal(run(p, 'GSHJ'), true, 'a job of the person was made');
  // the same draw with no job made: nothing is due
  const q = livePage();
  Object.assign(q, { dmKey: () => 'k2', hwSay() {}, hwThread() { calls.push('thread2'); }, dmAsk: () => Promise.resolve({ ok: true, j: { said: 'Not made.', jobs: [] } }), dmJson: (x) => x, dmNews() {}, dmRead() {}, dmRefusal: () => 'no', dmWhy: () => '', dmDown() {} });
  run(q, 'DM.down=false;DM.sending=false;DM.pend=null;DM.seen={}');
  vm.runInContext(pageFn('dmSend'), q);
  q.dmSend({ value: 'x' }, 'x');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(run(q, 'GSHJ'), false);
  assert.ok(!calls.includes('thread2'));
});

test('36. the real dmRender draws the yes hint above a question that arrives later, once', { skip }, () => {
  const p = shown().p;
  const parts = ['<p class="hw-l">a</p>'];
  const th = {
    dataset: {},
    querySelector(sel) {
      if (sel === '.dm-yes') { const i = parts.findIndex((x) => x.includes('dm-yes')); return i < 0 ? null : { dataset: { k: '5' }, insertAdjacentHTML(pos, h) { assert.equal(pos, 'beforebegin'); parts.splice(i, 0, h); } }; }
      const m = sel.match(/hintbox="(\w+)"/);
      return m && parts.some((x) => x.includes('hintbox="' + m[1] + '"')) ? {} : null;
    },
    insertAdjacentHTML(pos, h) { parts.push(h); },
  };
  Object.assign(p, { dmLock() {}, dmCorner() {}, dmMark() {}, hwLive() {}, $: () => th, dmYes() { if (p.dmYesQ() && !parts.some((x) => x.includes('dm-yes'))) parts.push('<div class="dm-yes">q</div>'); }, dmYesQ: () => null });
  run(p, 'DM.begun=true;HW.open={kind:"agent",id:"douglas"}');
  vm.runInContext(pageFn('dmRender'), p);
  p.dmRender();
  assert.equal(parts.length, 1, 'no question, no hint');
  p.dmYesQ = () => ({ id: 5, job: 2, agent: 'nigel', kind: 'send_or_post' });
  p.dmRender();
  p.dmRender();
  assert.equal(parts.length, 3, 'one hint and the question, however many reads');
  assert.match(parts[1], /hintbox="yes"/);
  assert.match(parts[2], /dm-yes/, 'the question stays last');
});

test('37. the real hwThread, run whole, forgets which hints the talk had, so the open hint comes back with it', { skip }, () => {
  const p = livePage();
  const th = { innerHTML: 'old', dataset: { gsh: 'job,yes', last: '9' }, scrollTop: 0, scrollHeight: 50, querySelector: () => null, children: [] };
  Object.assign(p, {
    $: () => th, hwLine: (m) => '<p>' + m.t + '</p>', dmYes() {}, hwLabels() {}, renderer: {},
    HW: { open: { kind: 'agent', id: 'douglas' }, th: { douglas: [{ t: 'one', n: 1 }, { t: 'two', n: 2 }] }, seen: {}, rb: null },
  });
  vm.runInContext(painterBlock(), p);
  vm.runInContext(pageFn('hwThread'), p);
  p.hwThread(true);
  assert.equal(th.innerHTML, '<p>one</p><p>two</p>', 'the talk was drawn whole');
  assert.equal(th.dataset.gsh, undefined, 'and forgot which hints it had');
  assert.equal(th.dataset.last, 2);
  th.dataset.gsh = 'budget';
  p.hwThread(false);
  assert.equal(th.dataset.gsh, 'budget', 'a draw of only what is new keeps them');
});

// ======================================================================================================================
// Part 3, "Set-up check" (DESIGN.md 0.8): four real rows, each with one step when something is missing
// ======================================================================================================================
const toPart3 = (o) => { const p = toPart2(o); act(p, 'next'); assert.equal(run(p, 'GS.cp'), 3); return p; };
// A page at part 3 with a fake core: plan_status answers what "answer" says (a value, or a function that returns a promise).
function setup3({ answer = [2, true, '2027-01-08'], money = { spent: 0.2, ceiling: 3 }, app = true, door = false, data = true } = {}) {
  const p = fresh({ money: data ? money : undefined, app, door });
  for (let i = 0; i < 5; i++) act(p, 'next');
  if (app && !door) assert.equal(run(p, 'GS.cp'), 3);
  if (!data) run(p, 'DM.data=null');
  const asked = [], timers = [], said = [];
  const focused = [];
  const mkNode = (id) => {
    const n = { id, innerHTML: '', textContent: '', attrs: new Map(), __h: undefined };
    n.setAttribute = (k, v) => n.attrs.set(k, v);
    n.removeAttribute = (k) => n.attrs.delete(k);
    n.querySelector = (sel) => { const m = sel.match(/\[(data-gs-[a-z]+)="([^"]+)"\]/); return m && n.innerHTML.includes(m[1] + '="' + m[2] + '"') ? { focus: () => focused.push(sel) } : null; };
    return n;
  };
  const nodes = {};
  const box = (nodes['gs-su-rows'] = mkNode('gs-su-rows'));
  nodes['gs-chk-btn'] = Object.assign(mkNode('gs-chk-btn'), { textContent: 'Check again' });
  nodes['gs-cnt'] = mkNode('gs-cnt');
  nodes['gs-ld'] = mkNode('gs-ld');
  const core = { invoke: (name) => { asked.push(name); return typeof answer === 'function' ? answer() : Promise.resolve(answer); } };
  Object.assign(p, { CORE: app && !door ? { core } : null, $: (id) => nodes[id] || null, announce: (t) => said.push(t), setTimeout: (f) => { timers.push(f); } });
  return { p, asked, timers, said, box, nodes, focused, tick: () => new Promise((r) => setImmediate(r)) };
}
const parts3 = (p) => JSON.parse(JSON.stringify(run(p, 'gsSetupParts()')));
const innerOf = (p) => { const P = parts3(p); return P.rows + (P.btn ? '<button data-gs="recheck">' + P.btn + '</button>' : '') + '<span id="gs-cnt">' + P.cnt + '</span>' + P.lead; };
const rows = (p) => JSON.parse(JSON.stringify(run(p, 'gsSetupRows()')));
const stOf = (p) => rows(p).map((r) => r.st + ':' + r.tag);

test('38. part 3 reads the real state of each row: Claude found, signed in, the daily limit and the folder; the first look is "Checking"', { skip }, async () => {
  const t = setup3({ answer: [2, true, '2027-01-08'] });
  run(t.p, 'gsSetupWatch()');
  assert.deepEqual(t.asked, ['plan_status'], 'asked once, with the first start\'s own read');
  assert.deepEqual(stOf(t.p).slice(0, 2), ['hold:Checking', 'hold:Checking'], 'nothing is claimed before the answer');
  await t.tick();
  assert.deepEqual(stOf(t.p), ['ok:Ready', 'ok:Ready', 'ok:Ready', 'ok:Ready']);
  assert.match(rows(t.p)[2].s, /\$3\.00 a day/);
  assert.match(rows(t.p)[3].s, /HallWard's own folder/);
  assert.match(text(innerOf(t.p)), /4 of 4 ready/);
  // the four ways the plan can answer
  for (const [ans, want] of [
    [[0, false, null], ['miss:Not found', 'hold:Waits for Claude']],
    [[1, false, null], ['hold:Did not answer', 'hold:Waits for Claude']],
    [[2, false, null], ['ok:Ready', 'miss:Not signed in']],
    [[2, true, null], ['ok:Ready', 'ok:Ready']],
    [[3, false, null], ['hold:Not checked yet', 'hold:Not checked yet']],
    [[7, true, 'x'], ['hold:Did not answer', 'hold:Waits for Claude']],
    [null, ['hold:Did not answer', 'hold:Waits for Claude']],
  ]) {
    const u = setup3({ answer: ans });
    run(u.p, 'gsSetupWatch()');
    await u.tick();
    assert.deepEqual(stOf(u.p).slice(0, 2), want, JSON.stringify(ans));
  }
  // the limit and the folder come from the town's own read
  const none = setup3({ money: { spent: 0, ceiling: null } });
  run(none.p, 'gsSetupWatch()');
  await none.tick();
  assert.deepEqual(stOf(none.p).slice(2), ['miss:No limit set', 'ok:Ready']);
  const off = setup3({ data: false });
  run(off.p, 'gsSetupWatch()');
  await off.tick();
  assert.deepEqual(stOf(off.p).slice(2), ['hold:Not read', 'hold:Not read'], 'a town that did not answer is not called ready');
  assert.match(rows(off.p)[3].s, /did not answer/);
  assert.equal(rows(off.p)[2].tag, 'Not read');
  assert.equal(rows(off.p)[3].tag, 'Not read');
  // F2: a money read that failed is not "no limit"
  for (const bad of ['{money:null}', '{money:{town:null}}', '{money:{town:5}}', '{}']) {
    const m = setup3({});
    run(m.p, 'DM.data=' + bad);
    run(m.p, 'gsSetupWatch()');
    await m.tick();
    assert.equal(rows(m.p)[2].tag, 'Not read', bad);
    assert.equal(rows(m.p)[2].st, 'hold', bad);
    assert.match(rows(m.p)[2].s, /The town did not answer/);
    assert.doesNotMatch(innerOf(m.p), /No limit set|Open Budget/);
  }
  const mn = setup3({ money: null });
  run(mn.p, 'gsSetupWatch()');
  await mn.tick();
  assert.equal(rows(mn.p)[2].tag, 'Not read', 'money set to null');
  // the real off answer: no step, not ready, not missing, and the lead says real work is off
  const o = setup3({ answer: [3, false, null] });
  run(o.p, 'gsSetupWatch()');
  await o.tick();
  const oh = innerOf(o.p);
  assert.doesNotMatch(oh, /gs-step|Install Claude|Not found|Not signed in/);
  assert.match(text(oh), /Not checked yet/);
  assert.match(text(oh), /2 of 4 ready/);
  assert.match(text(oh), /Real work is not switched on yet, so Claude is not looked for/);
  assert.equal(rows(o.p).filter((r) => r.st === 'miss').length, 0);
});

test('39. a core that rejects, throws or never answers reads as "did not answer", and Check again asks again, once at a time', { skip }, async () => {
  for (const answer of [() => Promise.reject(new Error('x')), () => { throw new Error('y'); }]) {
    const t = setup3({ answer });
    run(t.p, 'gsSetupWatch()');
    await t.tick();
    assert.equal(rows(t.p)[0].tag, 'Did not answer');
  }
  const hang = setup3({ answer: () => new Promise(() => {}) });
  run(hang.p, 'gsSetupWatch()');
  assert.equal(rows(hang.p)[0].tag, 'Checking');
  hang.timers.shift()();
  assert.equal(rows(hang.p)[0].tag, 'Did not answer', 'after eight seconds');
  // Check again
  let reply = [0, false, null];
  const t = setup3({ answer: () => Promise.resolve(reply) });
  run(t.p, 'gsSetupWatch()');
  await t.tick();
  assert.equal(rows(t.p)[0].st, 'miss');
  reply = [2, true, null];
  run(t.p, 'gsSetupAsk(true)');
  run(t.p, 'gsSetupAsk(true)');
  assert.equal(t.asked.length, 2, 'one ask at a time: the second press waits for the first');
  assert.equal(t.nodes['gs-chk-btn'].textContent, 'Checking', 'the button says it is checking');
  assert.equal(t.nodes['gs-chk-btn'].attrs.get('aria-disabled'), 'true');
  assert.equal(t.nodes['gs-cnt'].textContent, 'Checking', 'the count changes while the check runs, so a screen reader hears a change');
  await t.tick();
  assert.equal(t.asked.length, 2);
  assert.deepEqual(stOf(t.p), ['ok:Ready', 'ok:Ready', 'ok:Ready', 'ok:Ready'], 'the new answer is what shows');
  assert.deepEqual(t.said, [], 'nothing is announced by hand: the one live node carries the change');
  assert.equal(t.nodes['gs-cnt'].textContent, '4 of 4 ready');
  assert.equal(t.nodes['gs-chk-btn'].textContent, 'Check again');
  assert.equal(t.nodes['gs-chk-btn'].attrs.has('aria-disabled'), false);
  assert.ok(!/aria-live/.test(t.box.innerHTML), 'the live node is not inside what is redrawn');
  assert.match(run(t.p, 'gsSetup()'), /<span id="gs-cnt" class="gs-cap" aria-live="polite">4 of 4 ready<\/span>/);
  // no timer rings it again: nothing but the eight-second guard was set, and that guard is not a repeat
  assert.equal(t.timers.length, 2);
});

test('40. each missing row shows exactly one step; "Not now" sets it aside and "Show the step" brings it back; only the limit has a button that opens anything', { skip }, async () => {
  const t = setup3({ answer: [0, false, null], money: { spent: 0, ceiling: null } });
  run(t.p, 'gsSetupWatch()');
  await t.tick();
  const html = innerOf(t.p);
  assert.deepEqual(rows(t.p).map((r) => r.st), ['miss', 'hold', 'miss', 'ok']);
  assert.equal((html.match(/class="gs-card gs-step"/g) || []).length, 2, 'one step for each missing row');
  assert.equal((html.match(/data-gs-su="skip:/g) || []).length, 2);
  assert.match(html, /Install Claude yourself/);
  assert.match(html, /HallWard cannot open that page for you, and it installs nothing and downloads nothing/);
  assert.match(html, /data-gs-su="go:2">Open Budget</);
  assert.doesNotMatch(html, /data-gs-su="go:0"/, 'the install step is words: nothing here can open a page');
  // sign-in: explained, with no sign-in button
  const s = setup3({ answer: [2, false, null] });
  run(s.p, 'gsSetupWatch()');
  await s.tick();
  const sh = innerOf(s.p);
  assert.match(sh, /Sign in inside Claude's own window/);
  assert.match(sh, /HallWard never sees the sign-in and has no sign-in button/);
  assert.doesNotMatch(text(sh.replace(/<p class="gs-s">[^<]*<\/p>/g, '')), /Sign in now|Open sign-in|Log in/i);
  assert.equal((sh.match(/class="gs-card gs-step"/g) || []).length, 1);
  assert.doesNotMatch(sh, /data-gs-su="go:/, 'no button at all for a step that is the person\'s own act in Claude');
  // Not now
  run(t.p, "gsSetupAct('skip:0')");
  let h = t.box.innerHTML;
  assert.equal((h.match(/class="gs-card gs-step"/g) || []).length, 1);
  assert.match(h, /Set aside/);
  assert.match(h, /data-gs-su="show:0" aria-label="Show the step: Claude on this computer">Show the step</);
  assert.deepEqual(t.focused, ['[data-gs-su="show:0"]'], 'the focus goes to the button that took the place of the one pressed');
  assert.deepEqual(rows(t.p).map((r) => r.st), ['miss', 'hold', 'miss', 'ok'], 'set aside is not ready: the row stays missing');
  assert.match(text(innerOf(t.p)), /1 of 4 ready/, 'and it is not counted');
  run(t.p, "gsSetupAct('show:0')");
  assert.equal((t.box.innerHTML.match(/class="gs-card gs-step"/g) || []).length, 2);
  assert.equal(t.focused[t.focused.length - 1], '[data-gs-step="0"]', 'the step card of that row is focused explicitly');
  assert.match(t.box.innerHTML, /data-gs-su="skip:0" aria-label="Not now: Claude on this computer">Not now</);
  assert.match(t.box.innerHTML, /data-gs-su="skip:2" aria-label="Not now: Where HallWard pauses">/);
  assert.match(t.box.innerHTML, /<div class="gs-card gs-step" tabindex="-1" role="group" aria-label="Install Claude yourself" data-gs-step="0">/);
  // a press on a row that is not missing does nothing
  run(t.p, "gsSetupAct('go:3')");
  run(t.p, "gsSetupAct('skip:9')");
});

test('41. the count is the number of ready rows, and the note under it matches', { skip }, async () => {
  const cases = [
    [{ answer: [2, true, null] }, 4], [{ answer: [2, false, null] }, 3], [{ answer: [0, false, null] }, 2], [{ answer: [0, false, null], money: { spent: 0, ceiling: null } }, 1],
    [{ answer: [2, true, null], data: false }, 2],
  ];
  for (const [o, n] of cases) {
    const t = setup3(o);
    run(t.p, 'gsSetupWatch()');
    await t.tick();
    const inner = text(innerOf(t.p));
    assert.match(inner, new RegExp('\\b' + n + ' of 4 ready'), JSON.stringify(o));
    assert.equal(run(t.p, 'gsSetupCount()'), n);
    assert.equal(rows(t.p).filter((r) => r.st === 'ok').length, n);
    if (n === 4) assert.match(inner, /All four are ready\. A job you give Douglas runs on your own Claude plan/);
    else assert.match(inner, /Without Claude installed and signed in, the town's agents are stand-ins and nothing is spent/);
  }
});

test('41b. Douglas speaks in the present while the rows are still being read', { skip }, () => {
  const t = setup3({});
  run(t.p, 'gsSetupWatch()');
  const say = text(run(t.p, 'gsSetup()'));
  assert.match(say, /I look at this computer\./);
  assert.doesNotMatch(say, /I looked at this computer/);
});

test('41c. stage 5 of the first start never says "not installed" for the off answer, and still does for a real "not found"', { skip }, () => {
  const src = fs.readFileSync(PAGE, 'utf8').replace(/\r\n/g, '\n');
  const decl = src.slice(src.indexOf('var FSPL1='), src.indexOf(';', src.indexOf('FSPLWAIT=')) + 1);
  const p = page();
  const painted = [];
  Object.assign(p, { FS: { stage: 5, mode: 'plan', pl: -1 }, fsAppMode: () => true, fsOpenD: () => true, announce: (t) => painted.push(t), fsPlanPaint() {}, fsPlanSigned() { painted.push('signed'); },
    $: () => ({ querySelector: () => null }), document: { activeElement: null }, fsBlk() {}, fsFocusIn() {}, clearTimeout() {} });
  vm.runInContext(decl + 'var FSPT=0;', p);
  for (const n of ['fsPlanIs', 'fsPlanMark', 'fsPlanText', 'fsPlanTake']) vm.runInContext(pageFn(n), p);
  p.fsPlanTake([3, false, null]);
  assert.equal(run(p, 'FS.pl'), 4);
  assert.match(run(p, 'fsPlanText()'), /Real work is off/);
  assert.doesNotMatch(run(p, 'fsPlanText()'), /not installed/i);
  assert.equal(run(p, 'fsPlanMark()'), 'wait');
  p.fsPlanTake([0, false, null]);
  assert.match(run(p, 'fsPlanText()'), /Claude is not installed on this computer/);
  p.fsPlanTake([2, true, null]);
  assert.deepEqual(painted.slice(-1), ['signed']);
});

test('42. in the browser stand-in and in door mode every row says "Not checked here", nothing is asked and nothing is invented', { skip }, async () => {
  for (const o of [{ app: false }, { door: true }]) {
    const p = page(o);
    p.CORE = { core: { invoke() { throw new Error('asked'); } } };
    p.setTimeout = () => {};
    // the stand-in walks its own first start; put the page at part 3 by hand
    run(p, "GS={town:'',pend:false,st:'open',id:'c',cp:3,x:0,d:[1,2],touched:false,vis:true,auto:false,q:null}");
    run(p, 'gsSetupWatch()');
    const r = rows(p);
    assert.deepEqual(r.map((x) => x.st + ':' + x.tag), Array(4).fill('nc:Not checked here'));
    const inner = innerOf(p);
    assert.match(text(inner), /Not checked here/);
    assert.doesNotMatch(inner, /data-gs="recheck"|gs-step|ready</, 'no button to check, no step, no count');
    assert.doesNotMatch(text(inner), /\d of 4 ready/);
    assert.doesNotMatch(text(inner), /\bFound\b|\bReady\b|\$\d/, 'no state is made up');
    run(p, 'gsSetupAsk(true)');
    assert.equal(run(p, 'GSU.busy'), false, 'nothing was asked');
  }
});

test('43. Next on part 3 marks it done and opens part 4, question 1; Back returns to part 3; Later and a reload come back to part 3', { skip }, () => {
  const store = new Map();
  const p = toPart3({ store });
  act(p, 'next');
  assert.equal(run(p, 'GS.cp'), 4);
  assert.equal(JSON.stringify(run(p, 'GS.d').slice().sort()), '[1,2,3]');
  assert.match(run(p, 'gsWhere()'), /^Part 4 of 6 · About you$/);
  assert.match(text(view(p)), /question 1 of 7/);
  assert.doesNotMatch(text(view(p)), /not ready yet/, 'part 4 is built');
  assert.match(foot(p), /Skip/);
  assert.doesNotMatch(foot(p), /Go to my town/, 'part 4 has a way on');
  assert.match(run(p, 'gsProg()'), /class="done"[^>]*data-gs-part="3"/);
  act(p, 'back');
  assert.equal(run(p, 'GS.cp'), 3);
  act(p, 'later');
  assert.equal(run(p, 'GS.st'), 'paused');
  assert.match(text(run(p, 'gsPausedHtml()')), /Part 3, Set-up check/);
  const q = page({ store });
  assert.equal(run(q, 'gsRead()'), true);
  assert.equal(run(q, 'GS.cp'), 3, 'a reload lands on part 3');
  assert.equal(run(q, 'GS.id'), 'c');
  act(q, 'resume');
  assert.equal(run(q, 'GS.st'), 'open');
  assert.match(text(view(q)), /Set-up check/);
  const r = fresh();
  act(r, 'part', 3);
  assert.match(text(view(r)), /Set-up check/, 'the progress bar opens it');
});

test('44. nothing opens or installs without a click: the part has no link, no address to open and no download, asks only plan_status, and leaving the part drops a late answer', { skip }, async () => {
  const s = fs.readFileSync(PAGE, 'utf8').replace(/\r\n/g, '\n');
  const a = s.indexOf('var GSU='), b = s.indexOf('function gsPlan(', a);
  const src = s.slice(a, b);
  assert.ok(src.length > 1500);
  assert.doesNotMatch(src, /window\.open|<a |href=|target=|location\.|download=|\.click\(|invoke\('(?!plan_status)/i);
  assert.equal((src.match(/invoke\(/g) || []).length, 1);
  assert.match(src, /hwOpenTool\('budget',b\)/);
  assert.equal((src.match(/hwOpenTool\(/g) || []).length, 1, 'Budget is the only thing it opens');
  assert.equal((src.match(/gsOpenBudget\(\)/g) || []).length, 2, 'declared once and called once, from the "go" click');
  // a late answer after the person left the part changes nothing
  let release;
  const t = setup3({ answer: () => new Promise((r) => { release = r; }) });
  run(t.p, 'gsSetupWatch()');
  act(t.p, 'back');
  run(t.p, 'gsSetupWatch()');
  release([2, true, null]);
  await t.tick();
  assert.equal(run(t.p, 'GSU.p'), undefined, 'dropped');
  assert.equal(run(t.p, 'GSU.on'), false);
  // and no asking happens before the part is shown
  const u = setup3({});
  act(u.p, 'back');
  run(u.p, 'gsSetupWatch()');
  assert.deepEqual(u.asked, []);
});

test('45. "Open Budget" is a click that sets the window aside and opens the Budget tool, and nothing else', { skip }, async () => {
  const t = shown({ money: { spent: 0, ceiling: null } });
  const opened = [];
  const budget = { id: 'tb' };
  t.doc.querySelector = (sel) => (sel === '[data-hw-tool=budget]' ? budget : null);
  Object.assign(t.p, { hwOpenTool: (k, b) => opened.push([k, b]), CORE: { core: { invoke: () => Promise.resolve([0, false, null]) } } });
  run(t.p, 'DM.app=true;DM.data={money:{town:{spent:0,ceiling:null}}}');
  run(t.p, 'gsBegin()');
  for (let i = 0; i < 5; i++) act(t.p, 'next');
  assert.equal(run(t.p, 'GS.cp'), 3);
  run(t.p, 'gsPaint(true)');
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(opened, [], 'showing the step opens nothing');
  assert.equal(t.gs.hidden, false);
  run(t.p, "gsSetupAct('go:2')");
  assert.deepEqual(opened, [['budget', budget]]);
  assert.equal(t.gs.hidden, true, 'the window stepped aside to the corner');
  assert.equal(run(t.p, 'GS.st'), 'paused', 'the place is kept');
  assert.equal(run(t.p, 'GS.cp'), 3);
});

test('46. the look: only the person\'s own act is amber, the lamps and the cost tab are honest, and part 3 has no writer in the text', { skip }, async () => {
  const css = fs.readFileSync(PAGE, 'utf8');
  const amber = css.match(/[^\n}]*gs-[^\n{]*\{[^}]*amber[^}]*\}/g) || [];
  assert.equal(amber.length, 2, 'two rules in the Getting started styles use amber: the Yes button and the card that asks for the yes');
  assert.match(amber[0], /\.gs-btn\.yours/);
  assert.match(amber[1], /\.gs-ask\{/);
  assert.match(css, /@media \(hover:hover\) and \(pointer:fine\)\{\.gs-btn\.yours:hover/);
  // L1: in the cost tab only the daily-limit row is on
  const cost = run(page(), 'gsXPanel(1)');
  const lamps = [...cost.matchAll(/gs-lamp (on|ask|off|never)/g)].map((m) => m[1]);
  assert.deepEqual(lamps, ['off', 'off', 'on', 'off']);
  // the whole part, every state
  const parts = [];
  for (const [ans, money] of [[[0, false, null], { spent: 0, ceiling: null }], [[2, false, null], { spent: 0, ceiling: 3 }], [[2, true, null], { spent: 0, ceiling: 3 }], [[1, false, null], { spent: 0, ceiling: 3 }]]) {
    const t = setup3({ answer: ans, money });
    parts.push(view(t.p));
    run(t.p, 'gsSetupWatch()');
    await t.tick();
    parts.push(innerOf(t.p), run(t.p, 'gsSetup()'));
    run(t.p, "gsSetupAct('skip:0')");
    parts.push(t.box.innerHTML);
  }
  parts.push(run(page({ app: false }), "(GS={town:'',pend:false,st:'open',id:'c',cp:3,x:0,d:[],vis:true},gsSetup())"));
  assert.doesNotMatch(text(parts.join(' ')), /\b(we|our|us|we're|let's)\b/i);
  assert.doesNotMatch(text(parts.join(' ')), /simulated|nothing is installed by this preview/i, 'the preview\'s "simulated" label is gone');
});

// ---------------------------------------------------------------------------------------------------------------------------
// Part 4, "Getting to know you": seven questions, notes, and the list of what is kept (answers live in page storage, hallward.about)
const ABOUT = 'hallward.about';
const J = (p, e) => JSON.parse(JSON.stringify(run(p, e)));
const toPart4 = (o) => { const p = fresh(o); act(p, 'part', 4); assert.equal(run(p, 'GS.cp'), 4); return p; };
const kept = (p, town = 'log T1') => { const s = p.store.get(ABOUT); return s === undefined ? undefined : JSON.parse(s).towns[town]; };
const ans = (p, k, v, on) => run(p, 'gsaInput(' + JSON.stringify(k) + ',' + JSON.stringify(v) + (on === undefined ? '' : ',' + on) + ')');
const aboutAct = (p, v) => run(p, 'gsAboutAct(' + JSON.stringify(v) + ')');

test('47. part 4 asks seven questions, one on each screen; Skip and Next lead on, Back returns, and a reload comes back to the same question with every answer', { skip }, () => {
  const store = new Map();
  const p = toPart4({ store });
  for (let i = 0; i < 7; i++) {
    assert.equal(run(p, 'GS.a'), i);
    assert.match(text(view(p)), new RegExp('question ' + (i + 1) + ' of 7'));
    assert.match(run(p, 'gsNote()'), new RegExp('Question ' + (i + 1) + ' of 7'));
    assert.match(foot(p), /data-gs="back">Back</);
    if (i === 0) { assert.match(foot(p), />Skip</, 'nothing kept: the way on is Skip'); ans(p, 'name', 'Dana'); ans(p, 'lang', 'he'); assert.match(foot(p), />Next</, 'something kept: the way on is Next'); }
    else if (i === 1) assert.match(foot(p), />Skip</);
    else if (i === 2) ans(p, 'first', 'prudence');
    else if (i === 3) { ans(p, 'tools', 'Gmail', true); ans(p, 'tools', 'Notion', true); }
    else if (i === 4) ans(p, 'free', 'small');
    else if (i === 5) { ans(p, 'goals', 'Save money', true); ans(p, 'goalText', 'Pass the exam'); }
    else ans(p, 'tone', 'warm');
    act(p, 'next');
  }
  assert.equal(run(p, 'GS.a'), 7, 'then the notes');
  act(p, 'back'); act(p, 'back'); act(p, 'back');
  assert.equal(run(p, 'GS.a'), 4, 'Back goes one screen back each time');
  assert.match(view(p), /value="small"[^>]*checked/, 'the answer is still there');
  assert.deepEqual(kept(p), { name: 'Dana', lang: 'he', first: 'prudence', tools: ['Gmail', 'Notion'], free: 'small', goals: ['Save money'], goalText: 'Pass the exam', tone: 'warm' });
  assert.equal(JSON.parse(store.get('hallward.getting-started')).a, 4, 'the place is kept');
  act(p, 'later');
  const r = page({ store });
  assert.equal(run(r, 'gsRead()'), true);
  assert.equal(run(r, 'GS.a'), 4);
  act(r, 'resume');
  assert.match(text(view(r)), /How free should the team be\?/);
  assert.deepEqual(J(r, 'gsaGet()'), kept(p), 'every answer survives a reload');
  assert.equal(run(r, 'gsPracticeJob().agent'), 'prudence');
});

test('48. the answers are kept as asked and nothing more: listed values, short texts, no unknown key; a key exists only while it holds an answer', { skip }, () => {
  const p = toPart4();
  assert.equal(kept(p), undefined, 'nothing is kept before an answer');
  ans(p, 'name', '  Dana   Cohen ');
  assert.equal(kept(p).name, 'Dana Cohen');
  ans(p, 'name', 'x'.repeat(60));
  assert.equal(kept(p).name.length, 24);
  ans(p, 'lang', 'fr');
  assert.equal(kept(p).lang, undefined, 'a language that is not offered is not kept');
  assert.equal(run(p, "gsAns('notes',[{id:1,t:'x'}])"), false, 'notes are not an answer of a question');
  assert.equal(run(p, "gsAns('evil','x')"), false);
  run(p, "gsTog('tools','Gmail',true)"); run(p, "gsTog('tools','Not a tool',true)"); run(p, "gsTog('tools','Gmail',true)");
  assert.deepEqual(kept(p).tools, ['Gmail'], 'one entry, and only a listed one');
  run(p, "gsTog('tools','Gmail',false)");
  assert.equal('tools' in kept(p), false, 'the last tick off deletes the key');
  ans(p, 'goalText', 'a'.repeat(200));
  assert.equal(kept(p).goalText.length, 80);
  ans(p, 'name', '');
  assert.equal('name' in kept(p), false, 'an emptied box deletes the key');
  const raw = JSON.parse(p.store.get(ABOUT));
  assert.deepEqual(Object.keys(raw).sort(), ['towns', 'v']);
  const bad = new Map([[ABOUT, JSON.stringify({ v: 1, towns: { 'log T1': { name: 7, lang: 'xx', week: 'study', first: 'nobody', tools: ['Gmail', 'Zzz'], notes: [{ id: 1, t: 'ok' }, { id: 1, t: 'dup' }, { id: 'a', t: 'no' }], extra: 1 } } })]]);
  assert.deepEqual(J(page({ store: bad }), 'gsaGet()'), { tools: ['Gmail'], notes: [{ id: 1, t: 'ok' }] });
  for (const s of ['', '{', 'null', '[]', JSON.stringify({ v: 2, towns: {} }), JSON.stringify({ v: 1, towns: [] })]) assert.deepEqual(J(page({ store: new Map([[ABOUT, s]]) }), 'gsaGet()'), {}, s);
});

test('49. a record is kept for each town: the answers of one are never read as the answers of another', { skip }, () => {
  const store = new Map();
  const a = toPart4({ store, town: 'log T1' });
  ans(a, 'name', 'Dana');
  const b = page({ store, town: 'log T2' });
  assert.deepEqual(J(b, 'gsaGet()'), {});
  run(b, 'gsBegin()'); run(b, 'gsAct("part",4)');
  run(b, "gsaInput('name','Noa')");
  assert.deepEqual(Object.keys(JSON.parse(store.get(ABOUT)).towns).sort(), ['log T1', 'log T2']);
  assert.equal(kept(a).name, 'Dana');
  assert.equal(kept(a, 'log T2').name, 'Noa');
});

test('50. a note is added, kept, and Remove deletes it from storage: the text is not there any more', { skip }, () => {
  const p = toPart4();
  act(p, 'q', 7);
  assert.match(text(view(p)), /Anything to hand over\?/);
  assert.match(text(view(p)), /Files can be added later\./);
  assert.doesNotMatch(view(p), /type="file"/, 'no file picker exists, so none is drawn');
  assert.match(text(view(p)), /Nothing handed over\. That is fine\./);
  assert.equal(aboutAct(p, 'add'), null, 'an empty note is not added');
  ans(p, 'note', 'My secret plan for the week');
  assert.equal(aboutAct(p, 'add'), '#gs-nin');
  assert.deepEqual(kept(p).notes, [{ id: 1, t: 'My secret plan for the week' }]);
  assert.match(p.store.get(ABOUT), /My secret plan/);
  assert.equal(run(p, 'GSA.nd'), '', 'the box is empty again');
  ans(p, 'note', 'Second');
  aboutAct(p, 'add');
  assert.deepEqual(kept(p).notes.map((n) => n.id), [1, 2]);
  assert.equal(aboutAct(p, 'rm:n1'), '#gs-nin');
  assert.doesNotMatch(p.store.get(ABOUT), /My secret plan/, 'the value is gone from where it was kept');
  assert.deepEqual(kept(p).notes, [{ id: 2, t: 'Second' }]);
  aboutAct(p, 'rm:n2');
  assert.doesNotMatch(p.store.get(ABOUT), /Second|notes/, 'no key, no text');
  assert.deepEqual(JSON.parse(p.store.get(ABOUT)).towns, {}, 'a town with nothing kept has no entry at all');
  assert.equal(aboutAct(p, 'rm:n9'), null, 'a note that is not there is not removed');
  ans(p, 'note', 'z'.repeat(900));
  aboutAct(p, 'add');
  assert.equal(kept(p).notes[0].t.length, 500);
  for (let i = 0; i < 20; i++) { ans(p, 'note', 'n' + i); aboutAct(p, 'add'); }
  assert.equal(kept(p).notes.length, 12, 'a most of twelve');
  assert.match(run(p, 'gsaNotesList()'), /the most notes HallWard keeps/);
  const q = toPart4();
  act(q, 'q', 7);
  ans(q, 'note', '<img src=x onerror=alert(1)> & "q"');
  aboutAct(q, 'add');
  assert.doesNotMatch(run(q, 'gsaNotesList()'), /<img/);
  assert.match(run(q, 'gsaNotesList()'), /&lt;img src=x onerror=alert\(1\)&gt;/);
});

test('51. the result lists every kept answer; Edit changes the kept value, Remove deletes the keys, Undo restores them, and the memory is gone when the screen closes', { skip }, () => {
  const store = new Map();
  const p = toPart4({ store });
  ans(p, 'name', 'Dana'); ans(p, 'lang', 'en');
  ans(p, 'first', 'ambrose');
  ans(p, 'goals', 'Save money', true); ans(p, 'goalText', 'Pass the exam');
  ans(p, 'free', 'drafts');
  act(p, 'q', 7); ans(p, 'note', 'Plan'); aboutAct(p, 'add');
  act(p, 'q', 8);
  const v = text(run(p, 'gsaResult()'));
  assert.match(v, /What the team knows about you/);
  assert.match(v, /Name and language Dana, English/);
  assert.match(v, /Goals Save money; Pass the exam/);
  assert.match(v, /How free the team is Drafts only/);
  assert.match(v, /Note Plan/);
  assert.match(v, /Your week Not answered\./);
  assert.match(run(p, 'gsaResultList()'), /data-gs-a="go:1"/);
  assert.match(foot(p), /class="gs-btn yours"[^>]*data-gs="next">Looks right</, 'the person\'s own act is amber');
  assert.equal(aboutAct(p, 'edit:q1'), '#gs-ed');
  assert.match(run(p, 'gsaResultList()'), /id="gs-ed"[^>]*value="Dana"/);
  ans(p, 'ed', 'Dani');
  assert.equal(kept(p).name, 'Dana', 'nothing is changed before Save');
  assert.equal(aboutAct(p, 'save:q1'), '[data-gs-a="edit:q1"]');
  assert.equal(kept(p).name, 'Dani', 'the kept value changed');
  assert.equal(kept(p).lang, 'en');
  aboutAct(p, 'edit:q6'); ans(p, 'ed', 'Pass it well'); aboutAct(p, 'save:q6');
  assert.deepEqual([kept(p).goals, kept(p).goalText], [['Save money'], 'Pass it well']);
  aboutAct(p, 'edit:q1'); ans(p, 'ed', 'Nope'); assert.equal(aboutAct(p, 'cancel:q1'), '[data-gs-a="edit:q1"]');
  assert.equal(kept(p).name, 'Dani', 'Cancel keeps what was kept');
  assert.equal(aboutAct(p, 'edit:q2'), null, 'only the lines drawn with an Edit have one');
  assert.equal(aboutAct(p, 'rm:q1'), '[data-gs-a="undo:q1"]');
  assert.equal('name' in kept(p) || 'lang' in kept(p), false);
  assert.doesNotMatch(p.store.get(ABOUT), /Dani|"lang"/, 'deleted, not hidden');
  assert.match(run(p, 'gsaResultList()'), /Removed\. HallWard no longer keeps this\./);
  aboutAct(p, 'rm:n1');
  assert.equal(kept(p).notes, undefined);
  assert.equal(aboutAct(p, 'undo:q1'), '[data-gs-a="rm:q1"]');
  assert.equal(kept(p).name, 'Dani'); assert.equal(kept(p).lang, 'en');
  assert.equal(aboutAct(p, 'undo:n1'), '[data-gs-a="rm:n1"]');
  assert.deepEqual(kept(p).notes, [{ id: 1, t: 'Plan' }]);
  assert.equal(aboutAct(p, 'undo:q1'), null, 'nothing to undo twice');
  aboutAct(p, 'rm:q3');
  assert.match(run(p, 'gsaResultList()'), /data-gs-a="undo:q3"/);
  act(p, 'back'); act(p, 'next');
  assert.equal(run(p, 'GS.a'), 8);
  assert.doesNotMatch(run(p, 'gsaResultList()'), /undo:/, 'no Undo after the screen was left');
  assert.equal(kept(p).first, undefined, 'and what was removed stays removed');
  aboutAct(p, 'rm:q5');
  act(p, 'later');
  assert.equal(run(p, 'GSA.rm.length'), 0, 'set aside also closes it');
  const r = page({ store });
  run(r, 'gsRead()'); act(r, 'resume');
  assert.doesNotMatch(run(r, 'gsaResultList()'), /undo:/, 'a reload has no memory of it either');
  assert.equal(kept(r).free, undefined);
});

test('52. the first thing off the plate is the starter job of an agent, and part 5 reads it through gsPracticeJob', { skip }, () => {
  const p = toPart4();
  assert.equal(run(p, 'gsPracticeJob()'), null, 'nothing picked');
  const v3 = run(p, 'gsaQ(2)');
  assert.equal((v3.match(/name="gsa-first"/g) || []).length, 7, 'the seven starter jobs, one for each agent of the town');
  ans(p, 'first', 'nigel');
  const j = run(p, 'JSON.parse(JSON.stringify(gsPracticeJob()))');
  assert.equal(j.agent, 'nigel');
  assert.ok(j.title && j.line);
  assert.match(text(run(p, 'gsaFxIn(2)')), /Part 5 starts from this job\./);
  assert.equal(kept(p).first, 'nigel', 'the agent id is what is kept');
  ans(p, 'first', 'nobody');
  assert.equal(run(p, 'gsPracticeJob()'), null, 'an agent the town has no starter job for is not kept');
});

test('53. question 1 starts from the name the first start kept, keeps it only when the person goes on, and stays editable', { skip }, () => {
  const mk = (name) => { const p = fresh(); p.FS = { name }; act(p, 'part', 4); return p; };
  const p = mk('Dana');
  assert.match(view(p), /id="gs-name"[^>]*value="Dana"/);
  assert.match(text(run(p, 'gsaFxIn(0)')), /The name from your first start\. Next keeps it here\./);
  assert.equal(kept(p), undefined, 'showing it keeps nothing');
  assert.match(foot(p), />Next</);
  act(p, 'next');
  assert.equal(kept(p).name, 'Dana', 'going on keeps it');
  const q = mk('Dana');
  ans(q, 'name', 'Dani');
  act(q, 'next');
  assert.equal(kept(q).name, 'Dani', 'the person\'s own edit wins');
  const r = mk('Dana');
  ans(r, 'name', '');
  assert.match(view(r), /id="gs-name"[^>]*value=""/, 'a name the person emptied is not put back');
  act(r, 'next');
  assert.deepEqual(kept(r), { nameOff: true }, 'an emptied name keeps no word, only that it was taken away');
  const again = page({ store: r.store });
  again.FS = { name: 'Dana', fin: true };
  run(again, 'gsRead()');
  act(again, 'q', 0);
  assert.match(view(again), /id="gs-name"[^>]*value=""/, 'nor does it come back after a reload');
  for (const none of [undefined, '']) assert.match(view(mk(none)), /id="gs-name"[^>]*value=""/);
});

test('54. the first note handed over shows the hint about files once for the town, inside the window; later notes, a reload and a dismissed hint show none', { skip }, () => {
  const store = new Map();
  const p = toPart4({ store });
  act(p, 'q', 7);
  assert.equal(store.has('hallward.hints'), false, 'the view alone is not the moment');
  ans(p, 'note', 'One');
  aboutAct(p, 'add');
  assert.deepEqual(JSON.parse(store.get('hallward.hints')).towns['log T1'], ['files'], 'used up the moment it was drawn');
  assert.deepEqual(J(p, 'GSHKEYS.slice()'), ['job', 'budget', 'yes', 'files']);
  const r = page({ store });
  run(r, 'gsBegin()'); act(r, 'part', 4); act(r, 'q', 7);
  ans(r, 'note', 'Three'); aboutAct(r, 'add');
  assert.deepEqual(JSON.parse(store.get('hallward.hints')).towns['log T1'], ['files'], 'a reload never brings it back');
  const o = page({ store, town: 'log T2' });
  run(o, 'gsBegin()'); act(o, 'part', 4); act(o, 'q', 7);
  ans(o, 'note', 'Other'); aboutAct(o, 'add');
  assert.deepEqual(JSON.parse(store.get('hallward.hints')).towns['log T2'], ['files'], 'once for each town');
});

test('55. the browser stand-in keeps answers in that browser and shows no hint; door mode keeps none; an app town with no name yet holds them in memory', { skip }, () => {
  const s = page({ app: false });
  assert.equal(run(s, 'gsBegin()'), true);
  act(s, 'part', 4);
  assert.match(text(view(s)), /This is a browser page\. Answers are kept in this browser only, and sent nowhere\./);
  ans(s, 'name', 'Dana');
  assert.equal(kept(s, '').name, 'Dana', 'in the browser\'s own storage');
  act(s, 'q', 7); ans(s, 'note', 'a'); aboutAct(s, 'add');
  assert.equal(s.store.has('hallward.hints'), false, 'the stand-in has no hints');
  const d = page({ door: true });
  assert.equal(run(d, 'gsBegin()'), false);
  assert.equal(run(d, "gsaSet({name:'Dana'})"), false);
  assert.equal(run(d, "gsAns('name','Dana')"), false);
  assert.deepEqual(J(d, 'gsaGet()'), {});
  assert.equal(d.store.size, 0, 'nothing is written');
  assert.equal(run(d, 'gsaWhere()'), 'Door mode keeps no answers.');
  const u = fresh({ town: null });
  act(u, 'part', 4);
  assert.match(text(view(u)), /This town has no name yet\. Answers wait in memory until it has one\./);
  ans(u, 'name', 'Dana');
  assert.equal(kept(u), undefined, 'nothing is written while the town has no name');
  assert.equal(run(u, 'gsaGet().name'), 'Dana', 'but it is held');
  u.townNow = 'log T1';
  run(u, 'gsSave()');
  assert.equal(kept(u).name, 'Dana', 'written on the first read that names it');
  assert.equal(run(u, 'GSAPEND'), null);
  const t = toPart4();
  t.townNow = null;
  ans(t, 'name', 'Dana');
  assert.equal(kept(t), undefined);
  t.townNow = 'log T2';
  run(t, 'gsSave()');
  assert.equal(run(t, 'GSAPEND'), null, 'the answers made over the first town are dropped with the place');
  assert.equal(kept(t, 'log T2'), undefined);
  assert.equal(kept(t), undefined);
});

test('56. Next from the list marks part 4 done and opens part 5; Back returns to the list; the footer says Skip, Next or Looks right', { skip }, () => {
  const p = toPart4();
  act(p, 'q', 7);
  assert.match(foot(p), />Skip</);
  ans(p, 'note', 'x'); aboutAct(p, 'add');
  assert.match(foot(p), />Next</);
  assert.match(run(p, 'gsNote()'), /Notes, optional/);
  act(p, 'next');
  assert.equal(run(p, 'GS.a'), 8);
  assert.match(run(p, 'gsNote()'), /What is kept/);
  assert.match(foot(p), /Looks right/);
  assert.doesNotMatch(foot(toPart4()), /yours/, 'a question\'s own button is not amber');
  act(p, 'next');
  assert.equal(run(p, 'GS.cp'), 5);
  assert.ok(run(p, 'GS.d').includes(4));
  assert.match(text(view(p)), /Practice round · stop 1 of 5/);
  assert.match(foot(p), />Next stop</);
  act(p, 'back');
  assert.equal(run(p, 'GS.cp'), 4);
  assert.equal(run(p, 'GS.a'), 8, 'back on the list');
  act(p, 'q', 2);
  assert.equal(run(p, 'GS.a'), 2);
  act(p, 'q', 9);
  assert.equal(run(p, 'GS.a'), 2, 'a place that is not there is ignored');
});

test('57. the place in part 4 is read back from the record, and a bad or missing one is the first question', { skip }, () => {
  for (const [a, want] of [[undefined, 0], [3, 3], [8, 8], [9, 0], [-1, 0], [2.5, 0], ['4', 0]]) {
    const rec = new Map([['hallward.start', JSON.stringify({ v: 1, town: 'log T1', st: 'open', id: 'c', cp: 4, x: 0, a, d: [1, 2, 3] })]]);
    const p = page({ store: rec });
    assert.equal(run(p, 'gsRead()'), true);
    assert.equal(run(p, 'GS.a'), want, String(a));
  }
});

test('58. the page draws a question in place, and the Tab trap takes in the boxes', { skip }, () => {
  const src = fs.readFileSync(PAGE, 'utf8');
  assert.match(src, /querySelectorAll\('button:not\(\[disabled\]\):not\(\[tabindex="-1"\]\),input:not\(\[disabled\]\),textarea:not\(\[disabled\]\)/, 'Tab does not jump away from a box');
  assert.match(src, /#gs :is\(input,textarea\):focus-visible/);
  assert.match(src, /function gsaAnsPaint\(\)/);
  const a = src.indexOf("document.addEventListener('input'"), b = src.indexOf("document.addEventListener('click',function(e){var t=e.target.closest&&e.target.closest('[data-gs],", a);
  assert.ok(a > 0 && b > a);
  assert.doesNotMatch(src.slice(a, b), /gsPaint\(/, 'typing and ticking never draw the whole screen again, so the caret stays');
});

test('59. the text of part 4 has no writer in it and claims no more than the code does', { skip }, () => {
  const p = toPart4();
  const parts = [];
  for (let i = 0; i < 7; i++) parts.push(run(p, 'gsaQ(' + i + ')'), run(p, 'gsaFxIn(' + i + ')'));
  ans(p, 'free', 'small'); ans(p, 'first', 'douglas'); ans(p, 'name', 'Dana'); ans(p, 'lang', 'he');
  act(p, 'q', 7); ans(p, 'note', 'n'); aboutAct(p, 'add');
  parts.push(run(p, 'gsaNotes()'), run(p, 'gsaWhere()'), run(p, 'GSXT[3].say'), run(p, 'JSON.stringify(GSXT[3].vis)'), run(p, "gsHintBox('files',true)"));
  act(p, 'q', 8);
  parts.push(run(p, 'gsaResult()'));
  aboutAct(p, 'rm:q5');
  parts.push(run(p, 'gsaResultList()'));
  const all = text(parts.join(' '));
  assert.doesNotMatch(all, /\b(we|our|us|we're|let's)\b/i);
  assert.doesNotMatch(all, /who leads|in every greeting|reads these|words every answer|Choose a file/i, 'no claim the code cannot back');
  assert.match(text(run(p, 'gsaQ(4)')), /A note of your wish, kept for the team\. It changes no rule in your town\./);
  assert.match(text(run(p, 'gsaQ(2)')), /Part 5, the practice round, starts from this job\./);
  assert.match(text(run(p, 'gsaQ(1)')), /It is kept for the team\./);
});

test('60. the stage 5 carry-overs: with real work off the line has no "Check again", asks no more every five seconds, and the answer stops the timer', { skip }, () => {
  const src = fs.readFileSync(PAGE, 'utf8').replace(/\r\n/g, '\n');
  const decl = src.slice(src.indexOf('var FSPL1='), src.indexOf(';', src.indexOf('FSPLWAIT=')) + 1);
  const mk = (pl) => {
    const calls = { ask: 0, timers: 0, clears: 0, blk: 0 };
    const p = page();
    Object.assign(p, { FS: { stage: 5, mode: 'plan', pl, pu: false, pb: false }, fsAppMode: () => true, fsOpenD: () => true, announce() {}, fsPlanPaint() {}, fsPlanSigned() {},
      document: { hidden: false, activeElement: null }, $: () => ({ querySelector: () => null }), fsBlk() { calls.blk++; }, fsFocusIn() {},
      setTimeout: () => { calls.timers++; return 7; }, clearTimeout: () => { calls.clears++; } });
    vm.runInContext(decl + 'var FSPT=0;', p);
    for (const n of ['fsPlanIs', 'fsPlanMark', 'fsPlanText', 'fsPlanTake', 'fsPlanTick', 'fsPlanAgain', 'fsBlkHtml']) vm.runInContext(pageFn(n), p);
    p.fsPlanAsk = () => { calls.ask++; };
    return { p, calls };
  };
  const off = mk(4);
  assert.doesNotMatch(run(off.p, 'fsBlkHtml()'), /data-fs="again"/, 'no "Check again" when real work is off');
  run(off.p, 'fsPlanTick()');
  assert.deepEqual([off.calls.timers], [0], 'no new timer');
  const notFound = mk(0);
  assert.match(run(notFound.p, 'fsBlkHtml()'), /data-fs="again"/, 'a real "not found" still offers it');
  const live = mk(0);
  live.p.fsPlanTake([3, false, null]);
  assert.equal(run(live.p, 'FS.pl'), 4);
  assert.ok(live.calls.clears >= 1 && live.calls.blk === 1, 'the timer is cleared and the block is drawn again');
  const signed = mk(0);
  signed.p.fsPlanTake([2, false, null]);
  assert.equal(signed.calls.blk, 0, 'any other answer leaves the block alone');
});

test('61. Getting started has its own key: it never overwrites the first start\'s record, and a record an earlier build left under the first start\'s key moves across once', { skip }, () => {
  const store = new Map([['hallward.start', JSON.stringify({ stage: 9, fin: true, app: 1, town: 'log T1', name: 'Dana', work: 'study', help: 'a brief' })]]);
  const p = page({ store, fs: { fin: true, name: 'Dana' } });
  vm.runInContext("var FSK='hallward.start',FSMEM=null;" + pageFn('fsLoad'), p);
  assert.equal(run(p, 'gsBegin()'), true);
  act(p, 'next');
  const first = JSON.parse(store.get('hallward.start'));
  assert.deepEqual([first.fin, first.app, first.name, first.help], [true, 1, 'Dana', 'a brief'], 'the first start\'s record is as it was');
  act(p, 'part', 3);
  assert.equal(JSON.parse(store.get('hallward.getting-started')).cp, 3);
  const q = page({ store, fs: { fin: true } });
  vm.runInContext("var FSK='hallward.start',FSMEM=null;" + pageFn('fsLoad'), q);
  assert.equal(run(q, 'fsLoad().fin'), true, 'after a reload the first start is still finished');
  assert.equal(run(q, 'gsRead()'), true);
  assert.equal(run(q, 'GS.cp'), 3, 'and Getting started is where it was');
  // an earlier build left its record under the first start's key
  const old = new Map([['hallward.start', JSON.stringify({ v: 1, town: 'log T1', st: 'open', id: 'c', cp: 4, x: 0, a: 2, d: [1, 2, 3] })]]);
  const r = page({ store: old, fs: { fin: true } });
  vm.runInContext("var FSK='hallward.start',FSMEM=null;" + pageFn('fsLoad'), r);
  const o = run(r, 'JSON.parse(JSON.stringify(fsLoad()))');
  assert.deepEqual([o.fin, o.app, o.stage, o.town], [true, 1, 9, 'log T1'], 'the first start reads as finished, not as a start from the beginning');
  assert.equal(JSON.parse(old.get('hallward.getting-started')).a, 2, 'the record moved across');
  assert.equal(run(r, 'gsRead()'), true);
  assert.equal(run(r, 'GS.a'), 2);
  // both blocks over one store: the first start saves again, and Getting started's record is still its own
  vm.runInContext(pageFn('fsSave') + pageFn('fsWrite'), r);
  Object.assign(r, { fsAppMode: () => true, FS: { stage: 9, fin: true, town: 'log T1', name: '', work: '', help: '', team: [] } });
  act(r, 'resume');
  act(r, 'next');
  run(r, 'fsSave()');
  assert.equal(JSON.parse(old.get('hallward.getting-started')).a, 3, 'the first start\'s save leaves it alone');
  // across once: a later load moves nothing and overwrites nothing
  run(r, 'fsLoad()');
  run(r, 'gsLoad()');
  assert.equal(JSON.parse(old.get('hallward.getting-started')).a, 3, 'not moved a second time');
  assert.equal(JSON.parse(old.get('hallward.start')).fin, true);
});

const without = (...ids) => AGENTS.filter((a) => !ids.includes(a.id));

test('62. towns with different agents: a write in one leaves the other\'s answers as they were; a job the town does not offer is listed and removable, not handed to part 5', { skip }, () => {
  const store = new Map();
  const a = toPart4({ store, town: 'log A' });
  ans(a, 'first', 'ambrose');
  const before = kept(a, 'log A');
  const b = page({ store, town: 'log B' });
  b.AG = without('ambrose');
  run(b, 'gsBegin()'); act(b, 'part', 4);
  ans(b, 'lang', 'en');
  assert.deepEqual(kept(b, 'log A'), before, 'the other town\'s record is untouched');
  assert.deepEqual(kept(b, 'log B'), { lang: 'en' });
  a.AG = without('ambrose'); // the same town, now without that agent
  assert.equal(run(a, 'gsPracticeJob()'), null);
  ans(a, 'lang', 'he');
  assert.equal(kept(a, 'log A').first, 'ambrose', 'its own next write does not erase it either');
  act(a, 'q', 8);
  assert.match(run(a, 'gsaResultList()'), /data-gs-a="rm:q3"/);
  assert.equal(aboutAct(a, 'rm:q3'), '[data-gs-a="undo:q3"]');
  assert.equal(kept(a, 'log A').first, undefined);
});

const START = 'hallward.start';
const firstStore = () => new Map([[START, JSON.stringify({ stage: 9, fin: true, app: 1, town: 'log T1', name: 'Dana', work: 'I study', help: 'A weekly plan' })]]);
const firstRec = (p) => JSON.parse(p.store.get(START));

test('63. the result lists the first start\'s name, work and first help, and Remove deletes each from where it is kept; Undo puts it back', { skip }, () => {
  const p = toPart4({ store: firstStore() });
  act(p, 'q', 8);
  const v = text(run(p, 'gsaResult()'));
  assert.match(v, /Name, from your first start Dana/);
  assert.match(v, /Work, from your first start I study/);
  assert.match(v, /First help, from your first start A weekly plan/);
  assert.match(v, /Your answers and notes for this town, and the name, work and first help from your first start, in one list\./);
  assert.doesNotMatch(v, /everything/i);
  assert.equal(aboutAct(p, 'rm:fwork'), '[data-gs-a="undo:fwork"]');
  assert.equal(firstRec(p).work, '');
  assert.doesNotMatch(p.store.get(START), /I study/);
  assert.equal(firstRec(p).fin, true, 'the rest of the record stands');
  assert.match(run(p, 'gsaResultList()'), /data-gs-a="undo:fwork"/);
  assert.equal(aboutAct(p, 'undo:fwork'), '[data-gs-a="rm:fwork"]');
  assert.equal(firstRec(p).work, 'I study');
  aboutAct(p, 'rm:fname');
  assert.equal(firstRec(p).name, '');
  assert.equal(kept(p).nameOff, true);
  assert.equal(aboutAct(p, 'undo:fname'), '[data-gs-a="rm:fname"]');
  assert.equal(firstRec(p).name, 'Dana');
  assert.equal(kept(p), undefined);
});

test('64. removing the name takes the first start\'s copy of it too, and no box offers it again after a reload', { skip }, () => {
  const store = firstStore();
  const p = toPart4({ store });
  act(p, 'next'); // question 1 keeps the first start's name
  act(p, 'q', 8);
  assert.doesNotMatch(run(p, 'gsaResultList()'), /rm:fname/, 'one name, one line');
  assert.equal(aboutAct(p, 'rm:q1'), '[data-gs-a="undo:q1"]');
  assert.doesNotMatch(store.get(START) + store.get(ABOUT), /Dana/);
  const r = page({ store });
  run(r, 'gsRead()'); act(r, 'q', 0);
  assert.match(view(r), /id="gs-name"[^>]*value=""/);
  assert.equal(aboutAct(p, 'undo:q1'), '[data-gs-a="rm:q1"]');
  assert.equal(kept(p).name, 'Dana');
  assert.equal(kept(p).nameOff, undefined);
  assert.equal(firstRec(p).name, 'Dana');
});

test('65. a name box saved empty takes the name only: the language stays, Undo puts just the name back; a box that was already empty removes nothing', { skip }, () => {
  const p = toPart4();
  ans(p, 'name', 'Dana'); ans(p, 'lang', 'he');
  ans(p, 'goals', 'Save money', true);
  act(p, 'q', 8);
  aboutAct(p, 'edit:q1'); ans(p, 'ed', '   ');
  assert.equal(aboutAct(p, 'save:q1'), '[data-gs-a="undo:k-name"]');
  assert.deepEqual([kept(p).name, kept(p).lang, kept(p).nameOff], [undefined, 'he', undefined]);
  assert.match(text(run(p, 'gsaResultList()')), /Name and language Hebrew.*Name Removed\. HallWard no longer keeps this\./);
  assert.equal(aboutAct(p, 'undo:k-name'), '[data-gs-a="edit:q1"]');
  assert.deepEqual([kept(p).name, kept(p).lang], ['Dana', 'he']);
  aboutAct(p, 'edit:q6');
  assert.equal(aboutAct(p, 'save:q6'), '[data-gs-a="edit:q6"]');
  assert.deepEqual(kept(p).goals, ['Save money'], 'the ticked goals stay');
});

test('65b. a goal line saved empty takes the line only: the ticked goals stay, and Undo puts just the line back', { skip }, () => {
  const p = toPart4();
  ans(p, 'goals', 'Save money', true); ans(p, 'goalText', 'Pass the exam');
  act(p, 'q', 8);
  aboutAct(p, 'edit:q6'); ans(p, 'ed', '');
  assert.equal(aboutAct(p, 'save:q6'), '[data-gs-a="undo:k-goalText"]');
  assert.deepEqual([kept(p).goals, kept(p).goalText], [['Save money'], undefined]);
  assert.match(run(p, 'gsaResultList()'), /data-gs-a="undo:k-goalText"/);
  assert.equal(aboutAct(p, 'undo:k-goalText'), '[data-gs-a="edit:q6"]');
  assert.deepEqual([kept(p).goals, kept(p).goalText], [['Save money'], 'Pass the exam']);
});

test('65c. an emptied name box takes the first start\'s same name too; removing a line with only a language leaves the first start\'s name offered', { skip }, () => {
  const p = toPart4({ store: firstStore() });
  ans(p, 'lang', 'en');
  act(p, 'q', 8);
  aboutAct(p, 'rm:q1');
  assert.equal(kept(p), undefined, 'no name was kept, so nothing says it was taken away');
  assert.equal(firstRec(p).name, 'Dana');
  act(p, 'q', 0);
  assert.match(view(p), /id="gs-name"[^>]*value="Dana"/);
  ans(p, 'name', 'Dana'); ans(p, 'lang', 'en');
  act(p, 'q', 8);
  aboutAct(p, 'edit:q1'); ans(p, 'ed', '');
  aboutAct(p, 'save:q1');
  assert.deepEqual(kept(p), { lang: 'en', nameOff: true });
  assert.equal(firstRec(p).name, '');
  aboutAct(p, 'undo:k-name');
  assert.deepEqual(kept(p), { name: 'Dana', lang: 'en' });
  assert.equal(firstRec(p).name, 'Dana');
});

test('65d. a removed first-start line says what stays, and part 5 is named only while there is a job to start from', { skip }, () => {
  const p = toPart4({ store: firstStore() });
  act(p, 'q', 8);
  assert.doesNotMatch(text(run(p, 'gsaResult()')), /Part 5|deleted/);
  assert.match(text(run(p, 'gsaResult()')), /A job made from your first start's words stays in your town's jobs\./);
  aboutAct(p, 'rm:fhelp');
  assert.match(text(run(p, 'gsaResultList()')), /Removed from your first start's answers\. A job made from it stays in your town's jobs, with its words\./);
  aboutAct(p, 'rm:fwork');
  assert.match(run(p, 'gsaResultList()'), /data-gs-line="fwork"><div><span class="gs-k">Work, from your first start<\/span><div>Removed from your first start's answers\.<\/div>/, 'no job is made from the work, so none is said to stay');
  aboutAct(p, 'rm:fname');
  assert.match(text(run(p, 'gsaResultList()')), /Name, from your first start Removed from your first start's answers\. Undo/);
  act(p, 'q', 2); ans(p, 'first', 'nigel');
  act(p, 'q', 8);
  assert.match(text(run(p, 'gsaResult()')), /Part 5 starts from your first job\./);
  aboutAct(p, 'rm:q3');
  assert.equal(run(p, 'gsaResultLead()'), 'What is here is kept for the team.');
});

test('66. in the box of an edited line Escape is Cancel and Enter is Save (the real handlers), and Remove and Undo are said aloud', { skip }, () => {
  const t = shown();
  run(t.p, 'gsWire()');
  run(t.p, 'gsOpenAfter()');
  t.tick();
  act(t.p, 'part', 4);
  ans(t.p, 'name', 'Dana');
  act(t.p, 'q', 8);
  const box = { id: 'gs-ed' };
  aboutAct(t.p, 'edit:q1'); ans(t.p, 'ed', 'Nope');
  assert.equal(t.key('Escape', false, box).prevented, true);
  assert.equal(run(t.p, 'GS.st'), 'open', 'the window is not set aside');
  assert.equal(run(t.p, 'GSA.ed'), null);
  assert.equal(kept(t.p).name, 'Dana');
  aboutAct(t.p, 'edit:q1'); ans(t.p, 'ed', 'Dani');
  assert.equal(t.key('Enter', false, box).prevented, true);
  assert.equal(kept(t.p).name, 'Dani');
  const press = (v) => {
    const b = { id: '', closest: (sel) => (sel.includes('[data-gs-a]') ? b : null), hasAttribute: (k) => k === 'data-gs-a', getAttribute: () => v };
    t.click(b);
  };
  press('rm:q1');
  press('undo:q1');
  assert.deepEqual(t.said.slice(-2), ['Removed: Name and language', 'Restored: Name and language']);
});

// ---- part 5, the practice round ---------------------------------------------------------------------------------------------
const toPart5 = (o, first) => {
  const p = toPart4(o);
  if (first) ans(p, 'first', first);
  act(p, 'part', 5);
  assert.equal(run(p, 'GS.cp'), 5);
  return p;
};
const press = (p, v) => run(p, 'gspAct(' + JSON.stringify(v) + ')');
const stops = ['The sentence', 'The hand-over', 'A yes', 'The result', 'A change'];
const ids = ['douglas', 'prudence', 'ambrose', 'pippa', 'nigel', 'sterling', 'rupert'];

test('70. part 5 is five stops over the job picked in part 4, for every starter job', { skip }, () => {
  for (const id5 of ids) {
    const p = toPart5({}, id5);
    const job = run(p, 'gsPracticeJob()');
    for (let i = 0; i < 5; i++) {
      assert.equal(run(p, 'GS.p'), i);
      assert.match(run(p, 'gsNote()'), new RegExp('Stop ' + (i + 1) + ' of 5'));
      const v = view(p);
      assert.match(v, new RegExp('data-h>' + stops[i] + '</h2>'));
      assert.match(text(v), /No real run\. No job is made\. Nothing spent\./);
      assert.doesNotMatch(text(v), /nothing saved|not ready yet|\b(we|our|us)\b/i);
      assert.equal((v.match(/data-gs-p="stop:/g) || []).length, 5);
      assert.match(v, new RegExp('data-gs-p="stop:' + i + '"[^>]*aria-current="step"'));
      if (i === 0) {
        assert.match(text(v), /This is the job you picked in part 4\./);
        assert.match(v, /id="gs-ps" value="[^"]+" readonly/);
      }
      if (i === 1) assert.ok(text(v).includes(job.title), job.title);
      if (i === 2) {
        assert.doesNotMatch(foot(p), /data-gs="next">/, 'the forward button waits for the yes');
        assert.match(foot(p), /data-gs="next" disabled>Next stop</);
        act(p, 'next');
        assert.equal(run(p, 'GS.p'), 2);
        press(p, 'yes:1');
      }
      if (i === 3) assert.match(text(v), /sample result, written in advance/);
      if (i === 4) assert.match(foot(p), />Finish practice</);
      act(p, 'next');
    }
    assert.equal(run(p, 'GS.cp'), 6);
    assert.ok(run(p, 'GS.d').includes(5));
    assert.match(foot(p), /Go to my town/);
    act(p, 'back');
    assert.deepEqual([run(p, 'GS.cp'), run(p, 'GS.p')], [5, 4]);
  }
});

test('71. with no job picked, or an agent the town does not have, the practice says which job stands in', { skip }, () => {
  const p = toPart5();
  assert.match(text(view(p)), /No first job is picked\. The practice uses a starter job: Turn a messy list into clear tasks\./);
  const store = new Map();
  toPart5({ store }, 'nigel');
  const few = page({ store });
  few.AG = AGENTS.filter((a) => a.id === 'douglas' || a.id === 'rupert');
  run(few, 'gsRead()');
  assert.equal(run(few, 'gsPracticeJob()'), null);
  assert.match(text(view(few)), /The job you picked needs Nigel, who is not in this town\. The practice uses a starter job: A morning brief for today\./);
  assert.equal(run(few, 'gspJob().c.id'), 'rupert', 'the check of the example is an agent this town has');
  const none = page();
  none.AG = [{ id: 'odd', name: 'Odd', role: 'Odd jobs', hue: '#111111' }];
  run(none, 'gsBegin()');
  act(none, 'part', 5);
  assert.match(text(view(none)), /No starter job fits this town's agents, so the practice shows an example with Prudence\./);
});

test('72. Back, the list of stops, Later and a reload keep the stop; the yes and the typed change are not stored', { skip }, () => {
  const store = new Map();
  const p = toPart5({ store });
  act(p, 'stop', 4);
  assert.equal(run(p, 'GS.p'), 4);
  act(p, 'stop', 9);
  assert.equal(run(p, 'GS.p'), 4, 'a stop that is not there is ignored');
  run(p, "gspMem().txt='secret words'");
  press(p, 'apply');
  assert.doesNotMatch([...store.values()].join(), /secret words/);
  act(p, 'back');
  assert.equal(run(p, 'GS.p'), 3);
  act(p, 'later');
  assert.match(text(view(p)), /Part 5, Practice/);
  const r = page({ store });
  run(r, 'gsRead()');
  act(r, 'pill');
  act(r, 'resume');
  assert.deepEqual([run(r, 'GS.cp'), run(r, 'GS.p')], [5, 3]);
  act(r, 'stop', 0);
  act(r, 'back');
  assert.deepEqual([run(r, 'GS.cp'), run(r, 'GS.a')], [4, 0], 'Back from the first stop is part 4');
  const bad = JSON.parse(store.get('hallward.getting-started'));
  store.set('hallward.getting-started', JSON.stringify({ ...bad, cp: 5, p: 7 }));
  const b = page({ store });
  run(b, 'gsRead()');
  assert.equal(run(b, 'GS.p'), 0);
});

test('73. the practice writes nothing but its own stop, and the yes is the only amber button', { skip }, () => {
  const store = new Map();
  const p = toPart5({ store }, 'pippa');
  p.CORE = { core: { invoke: () => assert.fail('the practice asks the shell nothing') } };
  const keys = () => [...store.keys()].sort();
  const before = keys();
  const about = store.get('hallward.about');
  for (let i = 0; i < 5; i++) {
    assert.equal((view(p).match(/gs-btn yours/g) || []).length, i === 2 ? 1 : 0);
    assert.doesNotMatch(foot(p), /yours/);
    if (i === 2) {
      assert.equal(press(p, 'yes:0'), 'Stopped here. Nothing was sent.');
      assert.match(foot(p), /disabled>Next stop</);
      assert.equal(press(p, 'yes:1'), 'Yes given. Nothing was sent.');
      assert.match(foot(p), /data-gs="next">Next stop</);
    }
    if (i === 4) {
      assert.equal(press(p, 'apply'), 'Type a few words first.');
      run(p, "gspMem().txt='<b>shorter</b>'");
      press(p, 'apply');
      assert.match(view(p), /&lt;b&gt;shorter&lt;\/b&gt;/);
      assert.match(text(view(p)), /no agent has redone the work/);
    }
    if (i < 4) act(p, 'next');
  }
  assert.deepEqual(keys(), before);
  assert.equal(store.get('hallward.about'), about);
  assert.equal(press(p, 'yes:1'), null, 'a yes away from its stop does nothing');
});

test('74. the real handlers: a stop, Yes and Enter in the change box act in place, keep the focus and are said aloud', { skip }, () => {
  const t = shown();
  run(t.p, 'gsWire()');
  run(t.p, 'gsOpenAfter()');
  t.tick();
  act(t.p, 'part', 5);
  const click = (v) => {
    const b = { id: '', closest: (sel) => (sel.includes('[data-gs-p]') ? b : null), hasAttribute: (k) => k === 'data-gs-p', getAttribute: () => v };
    t.click(b);
  };
  const asked = [];
  t.els['gs-view'].querySelector = (sel) => ({ focus: () => asked.push(sel) });
  click('stop:2');
  assert.match(t.els['gs-view'].innerHTML, /class="gs-enter gs-still"/, 'a picked stop does not enter again');
  assert.deepEqual(asked, ['[data-gs-p="stop:2"]']);
  assert.match(t.els['gs-foot'].innerHTML, /disabled>Next stop</);
  const drawn = t.els['gs-view'].innerHTML;
  click('yes:1');
  assert.equal(t.els['gs-view'].innerHTML, drawn, 'the stop is not drawn again');
  assert.match(t.els['gs-pa'].innerHTML, /Yes given/);
  assert.match(t.els['gs-foot'].innerHTML, /data-gs="next">Next stop</);
  click('stop:4');
  const box = { id: 'gs-pc', value: 'dates first', getAttribute: (k) => (k === 'data-gs-p-in' ? 'ch' : null), closest: () => null };
  for (const [type, f] of t.doc.listeners) if (type === 'input') f({ target: box });
  assert.equal(t.key('Enter', false, box).prevented, true);
  assert.match(t.els['gs-po'].innerHTML, /dates first/);
  assert.equal(run(t.p, 'GS.st'), 'open');
  assert.deepEqual(t.said.slice(-4), ['Stop 3 of 5: A yes', 'Yes given. Nothing was sent.', 'Stop 5 of 5: A change', 'Your change is shown on the sample. No agent has redone the work.']);
});

test('75. a disabled button looks disabled, does not press and does not darken on hover', { skip }, () => {
  const css = fs.readFileSync(PAGE, 'utf8');
  assert.match(css, /\.gs-btn:disabled\{opacity:\.5;cursor:default\}/);
  assert.match(css, /\.gs-btn:disabled:active\{transform:none\}/);
  assert.match(css, /\.gs-btn:hover:not\(:disabled\)\{/);
  assert.match(css, /\.gs-btn\.pri:hover:not\(:disabled\)\{/);
  assert.doesNotMatch(css, /\.gs-btn(\.pri)?:hover\{/);
});

test('76. a stop shows done only if it was passed, the yes stop only while the Yes stands, and the label says so', { skip }, () => {
  const p = toPart5({}, 'prudence');
  const done = () => [...view(p).matchAll(/aria-label="Stop (\d) of 5: [^"]*, done"/g)].map((m) => +m[1]);
  act(p, 'stop', 4);
  assert.deepEqual(done(), [], 'picking a later stop passes nothing');
  assert.doesNotMatch(view(p), /class="done"|\u2713/);
  act(p, 'stop', 0);
  act(p, 'next');
  act(p, 'next');
  assert.deepEqual(done(), [1, 2]);
  press(p, 'yes:1');
  act(p, 'next');
  assert.deepEqual(done(), [1, 2, 3]);
  act(p, 'back');
  press(p, 'yes:0');
  act(p, 'stop', 3);
  assert.deepEqual(done(), [1, 2], 'the Yes was taken back');
  assert.equal((view(p).match(/class="done"/g) || []).length, 2);
});

test('77. a yes, a typed change and the passed stops are dropped when the job or the town changes', { skip }, () => {
  const p = toPart5({}, 'prudence');
  const filled = () => {
    act(p, 'stop', 2);
    press(p, 'yes:1');
    act(p, 'next');
    run(p, "gspMem().txt='shorter'");
    act(p, 'stop', 4);
    press(p, 'apply');
  };
  const empty = () => assert.deepEqual(JSON.parse(run(p, 'JSON.stringify([gspMem().yes,gspMem().txt,gspMem().ap,gspMem().done.length])')), [null, '', '', 0]);
  filled();
  act(p, 'part', 4);
  act(p, 'q', 2);
  ans(p, 'first', 'rupert');
  act(p, 'part', 5);
  empty();
  act(p, 'stop', 2);
  assert.match(foot(p), /disabled>Next stop</);
  filled();
  p.townNow = 'log T2';
  empty();
});

test('78. when the job is Douglas\'s own, he is not handed to himself', { skip }, () => {
  const p = toPart5({}, 'douglas');
  act(p, 'stop', 1);
  const v = view(p);
  assert.match(text(v), /This one is mine to do\./);
  assert.match(v, /aria-label="The sentence goes from Douglas, then Prudence checks"/);
  assert.equal((v.match(/class="gs-n"/g) || []).length, 2);
});

test('79. "Type a few words first." clears as soon as the person types', { skip }, () => {
  const t = shown();
  run(t.p, 'gsWire()');
  run(t.p, 'gsOpenAfter()');
  t.tick();
  act(t.p, 'part', 5);
  act(t.p, 'stop', 4);
  run(t.p, "gspAct('apply')");
  assert.match(run(t.p, 'gspOut()'), /Type a few words first\./);
  const out = run(t.p, "$('gs-po')");
  out.innerHTML = run(t.p, 'gspOut()');
  const box = { id: 'gs-pc', value: 'd', getAttribute: (k) => (k === 'data-gs-p-in' ? 'ch' : null), closest: () => null };
  for (const [type, f] of t.doc.listeners) if (type === 'input') f({ target: box });
  assert.equal(out.innerHTML, '');
});

// ---- part 6, "A way back" -------------------------------------------------------------------------------------------------
// the six rows as drawn: [the state in words, the part] for each
const wayRows = (p) => [...view(p).matchAll(/<li class="gs-xr gs-wr">[\s\S]*?<\/li>/g)].map((m) => ({
  n: +/data-gs-part="(\d)"/.exec(m[0])[1], state: /<span class="gs-tag[^"]*">([^<]*)</.exec(m[0])[1], name: /<b>\d\. ([^<]*)</.exec(m[0])[1], label: /aria-label="([^"]*)"/.exec(m[0])[1],
}));
const states = (p) => wayRows(p).map((r) => r.state);

test('80. part 6 lists the six parts as each one stands, with an Open button each, the corner with its count and "Open the whole phase"', { skip }, () => {
  const p = fresh();
  act(p, 'skip');
  act(p, 'part', 3);
  act(p, 'part', 6);
  assert.match(run(p, 'gsWhere()'), /^Part 6 of 6 · Way back$/);
  const v = view(p);
  assert.match(v, /data-h>Getting started stays in your town<\/h2>/);
  assert.deepEqual(wayRows(p).map((r) => r.n), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(wayRows(p).map((r) => r.name), ['Look around', 'Explained', 'Set-up check', 'About you', 'Practice', 'Way back']);
  assert.deepEqual(states(p), ['Done', 'Where you stopped', 'Where you stopped', 'Not started', 'Not started', 'You are here']);
  assert.equal(wayRows(p)[3].label, 'Open part 4: About you');
  assert.match(text(v), /Projects Budget Team Getting started 1\/6/);
  assert.match(v, /data-gs-part="1">Open the whole phase</);
  assert.doesNotMatch(v + foot(p), /yours/, 'nothing here is amber');
  assert.doesNotMatch(text(v + foot(p)), /Nothing runs|Nothing is spent|not ready|Coming next|\b(we|our|us)\b/i);
  assert.match(foot(p), /data-gs="back">Back</);
  assert.match(foot(p), /data-gs="later">Later</);
  assert.match(foot(p), /data-gs="end">Go to my town</);
  act(p, 'back');
  assert.equal(run(p, 'GS.cp'), 5);
});

test('81. a walk left half way is "Where you stopped" and opens at its step, also after a reload', { skip }, () => {
  const store = new Map();
  const p = fresh({ store });
  act(p, 'next');
  act(p, 'next'); // step 3 of the walk
  act(p, 'part', 6);
  assert.equal(states(p)[0], 'Where you stopped');
  const r = page({ store });
  run(r, 'gsRead()');
  assert.equal(states(r)[0], 'Where you stopped');
  act(r, 'part', 1);
  assert.equal(id(r), 'w3');
  act(r, 'part', 1);
  assert.equal(id(r), 'w1', 'from inside the walk, the bar goes to its first step');
  // a record from before this kept neither: the walk and the part it stands on count as shown, and what is done shows
  store.set('hallward.getting-started', JSON.stringify({ v: 1, town: 'log T1', st: 'open', id: 'c', cp: 6, d: [2], s: 'x', w: 9 }));
  const old = page({ store });
  run(old, 'gsRead()');
  assert.deepEqual(states(old), ['Where you stopped', 'Done', 'Not started', 'Not started', 'Not started', 'You are here']);
  act(old, 'part', 1);
  assert.equal(id(old), 'w1');
  store.set('hallward.getting-started', JSON.stringify({ v: 1, town: 'log T1', st: 'open', id: 'c', cp: 4, a: 2, d: [] }));
  const at4 = page({ store });
  run(at4, 'gsRead()');
  assert.equal(JSON.stringify(run(at4, 'GS.s')), '[1,4]');
  act(at4, 'part', 6);
  assert.deepEqual(states(at4), ['Where you stopped', 'Not started', 'Not started', 'Where you stopped', 'Not started', 'You are here']);
});

test('82. opening a finished part loses no answer and takes no "Done" away', { skip }, () => {
  const store = new Map();
  const p = toPart5({ store }, 'pippa');
  act(p, 'part', 4);
  act(p, 'q', 8);
  act(p, 'next'); // "Looks right" finishes part 4
  for (let i = 0; i < 5; i++) { if (i === 2) press(p, 'yes:1'); act(p, 'next'); }
  assert.equal(run(p, 'GS.cp'), 6);
  const about = store.get('hallward.about');
  const done = JSON.stringify(run(p, 'GS.d'));
  assert.equal(states(p)[3], 'Done');
  assert.equal(states(p)[4], 'Done');
  for (const n of [1, 2, 3, 4, 5]) { act(p, 'part', n); act(p, 'part', 6); }
  assert.equal(store.get('hallward.about'), about);
  assert.equal(JSON.stringify(run(p, 'GS.d')), done);
  assert.deepEqual([states(p)[3], states(p)[4]], ['Done', 'Done']);
  act(p, 'part', 4);
  assert.equal(run(p, 'GS.a'), 8, 'the finished part 4 opens on its list');
});

test('83. "Go to my town" on part 6 ends the phase on the closing screen; a reload shows no window and the corner tool opens the list', { skip }, () => {
  const store = new Map();
  const p = fresh({ store });
  act(p, 'end');
  assert.equal(run(p, 'GS.end'), undefined, 'only part 6 ends the phase');
  act(p, 'replay');
  assert.equal(id(p), 'w1');
  act(p, 'skip');
  act(p, 'part', 6);
  act(p, 'end');
  assert.equal(run(p, 'GS.vis'), true);
  assert.equal(run(p, 'gsWhere()'), 'Finished');
  const v = text(view(p));
  assert.match(v, /2 of 6 parts done/, 'no "All six parts" while some are not done');
  assert.match(v, /That is the start/);
  assert.match(v, /Replay from the beginning/);
  assert.doesNotMatch(v, /set up|Nothing runs|Nothing is spent|\b(we|our|us)\b/i);
  assert.match(foot(p), /End of the phase\./);
  assert.match(foot(p), /data-gs="town">Close</);
  assert.equal((run(p, 'gsProg()').match(/ disabled/g) || []).length, 6);
  assert.doesNotMatch(run(p, 'gsProg()'), /aria-current/);
  const rec = JSON.parse(store.get('hallward.getting-started'));
  assert.deepEqual([rec.st, rec.d], ['closed', [1, 6]]);
  const r = page({ store });
  run(r, 'gsRead()');
  assert.equal(run(r, 'GS.vis'), false);
  assert.equal(run(r, 'gsCount()'), 2);
  act(r, 'pill');
  assert.equal(states(r)[5], 'You are here');
  // all six done
  const q = fresh();
  run(q, 'GS.d=[1,2,3,4,5]');
  act(q, 'part', 6);
  act(q, 'end');
  assert.match(text(view(q)), /All six parts/);
  assert.equal(run(q, 'gsCount()'), 6);
});

test('84. "Open the whole phase" opens part 1 and keeps every place', { skip }, () => {
  const t = shown();
  run(t.p, 'gsWire()');
  run(t.p, 'gsOpenAfter()');
  t.tick();
  act(t.p, 'part', 2);
  act(t.p, 'tab', 2);
  act(t.p, 'part', 4);
  act(t.p, 'q', 3);
  act(t.p, 'part', 5);
  act(t.p, 'stop', 3);
  act(t.p, 'part', 6);
  const open = /<button ([^>]*)>Open the whole phase</.exec(view(t.p))[1];
  assert.match(open, /data-gs-part="1"/);
  const b = { id: '', closest: (sel) => (sel.includes('[data-gs-part]') ? b : null), hasAttribute: (k) => k === 'data-gs-part', getAttribute: () => '1' };
  t.click(b);
  assert.equal(id(t.p), 'w1');
  assert.deepEqual([run(t.p, 'GS.x'), run(t.p, 'GS.a'), run(t.p, 'GS.p')], [2, 3, 3]);
  act(t.p, 'replay');
  assert.deepEqual([run(t.p, 'GS.x'), run(t.p, 'GS.a'), run(t.p, 'GS.p')], [2, 3, 3], 'replay belongs to the closing screen only');
});

test('84b. Replay starts the finished parts over, keeps the place of a part left half way, every answer and everything done', { skip }, () => {
  const store = new Map();
  const p = toPart5({ store }, 'nigel');
  act(p, 'part', 2);
  act(p, 'tab', 2);
  act(p, 'part', 4);
  act(p, 'q', 8);
  act(p, 'next'); // part 4 finished
  act(p, 'stop', 3); // part 5 left half way, part 2 too
  act(p, 'part', 6);
  act(p, 'end');
  const about = store.get('hallward.about');
  const done = JSON.stringify(run(p, 'GS.d'));
  act(p, 'replay');
  assert.deepEqual([run(p, 'GS.st'), id(p), run(p, '!!GS.end')], ['open', 'w1', false]);
  assert.deepEqual([run(p, 'GS.x'), run(p, 'GS.a'), run(p, 'GS.p')], [2, 0, 3], 'the finished part 4 starts over; 2 and 5 keep their place');
  assert.equal(store.get('hallward.about'), about);
  assert.equal(JSON.stringify(run(p, 'GS.d')), done);
  assert.match(view(p), /The town/);
});

test('84c. the practice Yes does not survive a replay', { skip }, () => {
  const p = toPart5({}, 'prudence');
  for (let i = 0; i < 5; i++) { if (i === 2) press(p, 'yes:1'); act(p, 'next'); }
  assert.equal(run(p, 'GS.cp'), 6);
  act(p, 'end');
  act(p, 'replay');
  act(p, 'part', 5);
  assert.equal(run(p, 'GS.p'), 0);
  act(p, 'stop', 2);
  assert.equal(run(p, 'gspMem().yes'), null);
  assert.match(foot(p), /disabled>Next stop</);
});

test('85. the closing screen never covers a question: it steps aside, and the phase stays ended', { skip }, () => {
  const t = shown();
  run(t.p, 'gsOpenAfter()');
  t.tick();
  act(t.p, 'part', 6);
  act(t.p, 'end');
  t.p.dmYesQ = () => ({ id: 4 });
  run(t.p, 'gsStart()');
  assert.equal(t.gs.hidden, true);
  assert.equal(run(t.p, 'GS.st'), 'closed');
  assert.equal(t.doc.activeElement, t.pill);
});

test('86. the real handlers: Go to my town, Open, Replay, Close and Escape move the focus where the person is', { skip }, () => {
  const t = shown();
  run(t.p, 'gsWire()');
  run(t.p, 'gsOpenAfter()');
  t.tick();
  const press6 = (attr, v) => {
    const b = { id: '', closest: (sel) => (sel.includes('[' + attr + ']') ? b : null), hasAttribute: (k) => k === attr, getAttribute: (k) => (k === attr ? v : null) };
    t.click(b);
  };
  press6('data-gs-part', '6');
  assert.equal(t.doc.activeElement, t.heading);
  t.doc.activeElement = null;
  press6('data-gs', 'end');
  assert.match(t.els['gs-view'].innerHTML, /That is the start/);
  assert.equal(t.doc.activeElement, t.heading);
  t.doc.activeElement = null;
  press6('data-gs', 'replay');
  assert.match(t.els['gs-where'].textContent, /Part 1 of 6 · The town/);
  assert.equal(t.doc.activeElement, t.heading);
  press6('data-gs-part', '6');
  press6('data-gs', 'end');
  press6('data-gs', 'town');
  assert.equal(t.gs.hidden, true);
  assert.equal(t.app.hasAttribute('inert'), false);
  assert.equal(t.doc.activeElement, t.pill);
  t.click(t.pill);
  press6('data-gs', 'end');
  assert.equal(t.key('Escape').prevented, true);
  assert.equal(t.gs.hidden, true);
  assert.equal(t.doc.activeElement, t.pill);
});

test('87. no placeholder is left, and at 420 px wide each row of part 6 wraps its state and button', { skip }, () => {
  const s = fs.readFileSync(PAGE, 'utf8');
  assert.doesNotMatch(s, /Coming next|This part is not ready yet/);
  assert.match(s, /@media \(max-width:620px\)\{\.gs-wend\{grid-column:2\/-1/);
});

test('88. a question that arrives over "Fine. It waits." sets that screen aside too; one already waiting when the person opened it does not', { skip }, () => {
  const t = shown();
  run(t.p, 'gsOpenAfter()');
  t.tick();
  act(t.p, 'later');
  t.p.dmYesQ = () => ({ id: 5 });
  run(t.p, 'gsStart()');
  assert.equal(t.gs.hidden, true);
  assert.equal(run(t.p, 'GS.st'), 'paused');
  assert.equal(t.doc.activeElement, t.pill);
  assert.deepEqual(t.said, ['Getting started is set aside. A question waits for your yes.']);
  const u = shown();
  u.p.dmYesQ = () => ({ id: 6 });
  run(u.p, 'gsWire()');
  run(u.p, 'gsStart()');
  u.click(u.pill);
  act(u.p, 'later');
  run(u.p, 'gsStart()');
  assert.equal(u.gs.hidden, false);
});

test('89. resuming does not take a question that arrived over "Fine. It waits." for one already waiting', { skip }, () => {
  const t = shown();
  run(t.p, 'gsOpenAfter()');
  t.tick();
  act(t.p, 'later');
  t.p.dmYesQ = () => ({ id: 5 });
  act(t.p, 'resume'); // pressed before the next read of the town
  run(t.p, 'gsStart()');
  assert.equal(t.gs.hidden, true);
  assert.equal(run(t.p, 'GS.st'), 'paused');
});

test('90. the corner drawn inside the window is a named group', { skip }, () => {
  const p = fresh();
  for (let i = 0; i < 3; i++) act(p, 'next');
  assert.match(view(p), /class="gs-tools" role="group" aria-label="The three tools/);
  act(p, 'later');
  assert.match(view(p), /class="gs-tools" role="group" aria-label="The tools in the corner/);
  act(p, 'resume');
  act(p, 'part', 6);
  assert.match(view(p), /class="gs-tools" role="group" aria-label="The tools in the corner/);
});

test('38b. on a plan part 3 says where HallWard pauses instead of asking for a dollar limit, and has nothing to fix', { skip }, async () => {
  const t = setup3({ answer: [2, true, '2027-01-08'], money: { spent: 0, ceiling: null } });
  run(t.p, "dmMode=function(){return'plan'};dmPzV=function(){return 85}");
  run(t.p, 'gsSetupWatch()');
  await t.tick();
  assert.deepEqual(stOf(t.p), ['ok:Ready', 'ok:Ready', 'ok:Ready', 'ok:Ready']);
  assert.match(rows(t.p)[2].s, /Paid by your own Claude plan\. HallWard pauses at 85% of your limits\./);
  assert.doesNotMatch(rows(t.p)[2].s, /\$/, 'no dollars on a plan');
});

test('80b. part 6 carries the Quick Start in English and in Hebrew (right to left), five lines each, the same five as the two files in docs/', { skip }, () => {
  const p = fresh();
  act(p, 'skip');
  act(p, 'part', 6);
  const v = view(p);
  assert.match(v, /<b id="gs-qs-en" role="heading" aria-level="3">Quick Start<\/b>/, 'a screen reader can jump to it');
  assert.match(v, /<div dir="rtl" lang="he" role="group" aria-labelledby="gs-qs-he"><b id="gs-qs-he" role="heading" aria-level="3">התחלה מהירה<\/b>/, 'the Hebrew part is its own right-to-left group with its own heading');
  assert.match(v, /<ol class="gs-s" aria-label="התחלה מהירה, חמישה צעדים">/);
  assert.equal(run(p, 'GSQS.length'), 5);
  assert.equal(run(p, 'GSQSHE.length'), 5);
  const docs = path.join(__dirname, '..', '..', 'docs');
  const items = (file) => fs.readFileSync(path.join(docs, file), 'utf8').replace(/\r\n/g, '\n').split('\n').filter((l) => /^[1-5]\. /.test(l));
  assert.equal(items('quick-start.md').length, 5);
  assert.equal(items('quick-start.he.md').length, 5);
  const he = fs.readFileSync(path.join(docs, 'quick-start.he.md'), 'utf8');
  assert.match(he, /<div dir="rtl" lang="he">/);
  assert.doesNotMatch(v, /yours/, 'nothing amber');
});
