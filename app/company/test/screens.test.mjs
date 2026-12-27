// node --test app/company/test/screens.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { page, preview, fixtures } from '../build.mjs';

const engine = (f) => fs.readFileSync(new URL(`../../../engine/src/company/${f}`, import.meta.url), 'utf8');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8').replace(/\r\n/g, '\n');
const F = fixtures();
// The page's scripts without a page: just enough of a browser for the parts that draw nothing.
function load(...files) { const box = vm.createContext({ console, setTimeout, clearTimeout, setInterval, clearInterval, URL, URLSearchParams, location: { search: '', hash: '' }, HWFixtures: structuredClone(F) }); for (const f of files) vm.runInContext(read(...f.split('/')), box); return box; }
const plain = (x) => JSON.parse(JSON.stringify(x));
const walk = (x, at = '', out = []) => { for (const [k, v] of Object.entries(x)) { const p = at ? `${at}.${k}` : k; if (v && typeof v === 'object') walk(v, p, out); else out.push([p, v]); } return out; };
const said = (v) => (typeof v === 'function' ? String(v(3, 3)) : String(v));

test('Hebrew and English say the same things', () => {
  const { HWStrings: S } = load('strings.js'); const he = walk(S.he); const en = walk(S.en);
  assert.deepEqual(en.map(([k, v]) => `${k}:${typeof v}`).sort(), he.map(([k, v]) => `${k}:${typeof v}`).sort());
  assert.ok(he.every(([, v]) => said(v).length));
});
test('no word on a screen is an internal code, a long dash or an emoji', () => {
  const { HWStrings: S } = load('strings.js');
  for (const l of ['he', 'en']) for (const [k, v] of walk(S[l])) assert.doesNotMatch(said(v), /\b(S\d{1,2}|G[0-7]|PRD|QA|ADR|SRE|DevOps|UX)\b|[\u2014\u2013]|\p{Extended_Pictographic}/u, `${l}.${k}`);
});
test('nothing of the old product is left', () => assert.doesNotMatch(preview(), /pixel|district|townsfolk|villager|עיירה|רובע|פיקסל/i));
test('the page stands alone: nothing is loaded from anywhere', () => {
  for (const html of [page(), preview()]) {
    assert.doesNotMatch(html, /<(?:link|script|img|iframe)[^>]+(?:href|src)=["']?(?:https?:)?\/\//i); assert.doesNotMatch(html, /@import|url\(\s*["']?(?:https?:)?\/\//i);
    assert.equal(html.match(/<\/script>/g).length, 1); assert.doesNotMatch(html, /__(?:STYLES|SCRIPTS)__/);
  }
});
test('text is never turned into markup', () => { for (const f of ['app.js', 'doc.js', 'api.js']) assert.doesNotMatch(read(f), /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/, f); });
test('only the preview holds sample data', () => { assert.doesNotMatch(page(), /HWFixtures =|id="demo-s"/); assert.match(preview(), /נתונים לדוגמה/); });
test('the stored preview is the one the sources make', () => assert.equal(read('preview', 'preview.html'), preview(), 'run: node app/company/build.mjs --preview'));

test('documents are drawn from elements and text only', () => {
  const { HWDoc } = load('doc.js'); const h = (tag, a, ...kids) => ({ tag, a, kids: kids.flat(9) }); const t = (s) => h('bdi', {}, s);
  const tree = HWDoc.render('# כותרת\n\n<img src=x onerror=alert(1)> [לחצו](javascript:alert(1)) **חשוב**\n\n| א | ב |\n|---|---|\n| 1 | 2 |\n\n- אחד\n- שניים\n\n```\n<b>\n```', h, t);
  const tags = new Set(); const text = []; (function go(n) { if (n == null || n === false) return; if (Array.isArray(n)) return n.forEach(go); if (typeof n !== 'object') return text.push(String(n)); tags.add(n.tag); assert.ok(!Object.keys(n.a || {}).some((k) => /^(on|href|src)/.test(k)), 'no live attribute'); go(n.kids); })(tree);
  assert.ok(text.join('').includes('<img src=x onerror=alert(1)>')); assert.ok(!tags.has('a') && !tags.has('img')); for (const x of ['h2', 'table', 'ul', 'pre', 'strong']) assert.ok(tags.has(x), x);
});
test('a colour of a reference must be a plain hex value before it reaches a style', () => {
  const src = read('app.js'); const re = new RegExp(/const COLOUR = \/(.+?)\/i;/.exec(src)[1], 'i');
  for (const ok of ['#1457d9', '#fff']) assert.match(ok, re); for (const bad of ['red;background:url(//x)', '#12', '#1457d9;', 'var(--x)', 'url(x)', '#1457d9\n']) assert.doesNotMatch(bad, re);
  assert.equal(src.match(/background-color:\$\{/g).length, 1); assert.match(src, /COLOUR\.test\(v\.value\) && h\('i'/);
});

test('the sample keeps the shapes of the frozen fixtures', () => {
  const box = load('strings.js', 'api.js', 'preview/sample.js'); const { home, projects } = plain(box.HWSample.test.data()); const names = ['project-interview', 'project-playback', 'project-questions', 'project-gate', 'project-building', 'project-done'];
  assert.deepEqual(Object.keys(home).sort(), Object.keys(F.home).sort());
  names.forEach((n, i) => { assert.deepEqual(Object.keys(projects[i]).sort(), Object.keys(F[n]).sort(), n); assert.equal(projects[i].state, F[n].state); assert.equal(projects[i].waits_for, F[n].waits_for); });
  assert.deepEqual(Object.keys(projects[0].references[0]).sort(), Object.keys(F['project-interview'].references[0]).sort());
});
test('the whole way in can be walked, and every send has the frozen shape', async () => {
  const box = load('strings.js', 'api.js', 'preview/sample.js'); const api = box.HWSample.api({ answer: (status, text) => ({ ok: status < 300, status, json: JSON.parse(text), text }) }); api.listen({ open() {}, changed() {}, down() {} });
  const q = F.requests; const like = (name, body) => { assert.deepEqual(Object.keys(body).sort(), Object.keys(q[name]).sort(), name); return api.send(name, body); };
  const until = async (id, what) => { for (let i = 0; i < 100; i++) { const p = plain((await api.project(id)).json); if (p.waits_for === what) return p; await new Promise((r) => setTimeout(r, 100)); } throw new Error(`never waited for ${what}`); };
  const id = plain((await like('open', { ...q.open, links: ['https://example.com'] })).json).project; let p = await until(id, 'interview');
  for (let n = 1; n <= 2; n++) { const r = p.interview.rounds.at(-1); assert.ok(r.items.length <= 5); await like('round', { project: id, round: r.id, answers: r.items.map((x) => ({ id: x.id, choice: null, text: '', delegated: true })) }); p = await until(id, n === 1 ? 'interview' : 'playback'); }
  await like('playback', { ...q.playback, project: id, n: p.playback.n }); p = await until(id, 'playback'); assert.equal(p.playback.n, 2);
  await like('playback', { project: id, n: 2, decision: box.HWApi.PLAYBACK.yes, text: '' }); p = await until(id, 'gate'); assert.deepEqual(p.gate.covers, ['G1', 'G2']); assert.ok(p.spec.complete);
  await api.gate({ gate: p.gate.id, decision: 'go', text: '' }); p = await until(id, 'gate'); assert.deepEqual(p.gate.covers, ['G4', 'G5']);
  await api.gate({ gate: p.gate.id, decision: 'go', text: '' }); assert.equal(plain((await api.project(id)).json).state, 'live');
});

test('the page and the engine use the same words', () => {
  const { HWStrings: S, HWApi } = load('strings.js', 'api.js'); const src = engine('projects.js');
  const kinds = JSON.parse(/const KINDS = (\[.*?\]);/.exec(src)[1].replaceAll("'", '"')); assert.deepEqual(Object.keys(S.he.open.kinds).sort(), kinds.sort());
  for (const w of Object.values(HWApi.PLAYBACK)) assert.ok(src.includes(`'${w}'`), w);
  const unnamed = /DEFAULT_CLIENT = '([^']+)'/.exec(src)[1]; assert.ok(read('app.js').includes(`n === '${unnamed}'`), 'the first run knows the engine\'s word for no name yet');
});
test('the core is asked by its own names, not by the door\'s addresses', async () => {
  const { HWApi } = load('strings.js', 'api.js'); const asked = []; const T = { core: { invoke: (name, a) => { asked.push([name, a.what]); return Promise.resolve([200, '{}']); } }, event: { listen: () => Promise.resolve() } };
  const api = HWApi.core(T); await api.home(); await api.project('p-1'); await api.doc('p-1', 'docs/a.md'); await api.send('hold', { project: 'p-1' });
  assert.deepEqual(asked, [['company_read', 'home'], ['company_read', 'project:p-1'], ['company_read', 'doc:p-1:docs/a.md'], ['company_send', 'hold']]);
});
