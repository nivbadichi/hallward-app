'use strict';
// node fuzz.js   Condition 7: only the closed list passes. Starts no browser.
const path = require('node:path');
const L = require('./lib');
const { problemWith, ACTS, KEYS } = require(path.join(L.GUARDED, 'company', 'page-check'));
const { looksAsked } = require(path.join(L.GUARDED, 'company', 'shapes'));
const { browserFlags } = require(path.join(L.GUARDED, 'company', 'programs'));
const look = (more, step = '{"do":"page"}') => `[{"name":"n",${more}"steps":[${step}]}]`;
const no = (name, json) => { let p; try { p = problemWith(JSON.parse(json)); } catch (e) { p = { threw: e.message }; } L.row(typeof p === 'string' ? 'PASS' : 'FAIL', `data: ${name}`, p === null ? `ACCEPTED: ${json.slice(0, 160)}` : p.threw ? `THREW: ${p.threw}` : JSON.stringify(p)); };
L.row(problemWith(JSON.parse(look(''))) === null ? 'PASS' : 'FAIL', 'data: a right look passes');
for (const [n, j] of Object.entries({
  'proto in a look': look('"__proto__":{"page":"x"},'), 'constructor in a look': look('"constructor":1,'), 'proto in a step': look('', '{"do":"page","__proto__":{"on":"x"}}'), 'act proto': look('', '{"do":"__proto__"}'),
  'act as a list': look('', '{"do":["click"],"on":"a"}'), 'act hasOwnProperty': look('', '{"do":"hasOwnProperty"}'), 'act toString': look('', '{"do":"toString"}'), 'act missing': look('', '{}'), 'act with a blank': look('', '{"do":"page "}'),
  'key as a list': look('', '{"do":"press","key":["Tab"]}'), 'key as a list in a list': look('', '{"do":"press","key":[["Tab"]]}'), 'key proto': look('', '{"do":"press","key":"__proto__"}'), 'key an object that has toString': look('', '{"do":"press","key":{"toString":"Tab"}}'), 'key missing': look('', '{"do":"press"}'), 'key F12': look('', '{"do":"press","key":"F12"}'),
  'on as a list': look('', '{"do":"click","on":["a"]}'), 'on as an object': look('', '{"do":"click","on":{"length":1}}'), 'on missing': look('', '{"do":"click"}'), 'on too long': look('', `{"do":"click","on":"${'a'.repeat(201)}"}`), 'text as a number': look('', '{"do":"type","on":"a","text":5}'), 'text missing': look('', '{"do":"type","on":"a"}'),
  'text of two lines': look('', '{"do":"type","on":"a","text":"a\\nb"}'), 'text of two lines, U+2028': look('', '{"do":"type","on":"a","text":"a\\u2028b"}'), 'text of two lines, U+0085': look('', '{"do":"type","on":"a","text":"a\\u0085b"}'),
  'page as a list': look('"page":["index.html"],'), 'page as an object': look('"page":{},'), 'page null': look('"page":null,'), 'page in git': look('"page":".git/x.html",'), 'page in a stream': look('"page":"a:b.html",'), 'page a program': look('"page":"javascript:a.html",'), 'page of another computer': look('"page":"//h/x.html",'), 'page backslashes': look('"page":"\\\\\\\\h\\\\x.html",'), 'page above': look('"page":"a/../../x.html",'), 'page a device': look('"page":"con.html",'), 'page encoded above, as is': look('"page":"%2e%2e\\\\x.html",'),
  'zoom without end': look('"zoom":1e999,'), 'zoom as text': look('"zoom":"1",'), 'width a fraction': look('"width":300.5,'), 'width null': look('"width":null,'), 'scripts 0': look('"scripts":0,'), 'scripts null': look('"scripts":null,'),
  'steps an object': '[{"name":"n","steps":{"length":1}}]', 'looks an object': '{"length":1}', 'step null': look('', 'null'), 'step a list': look('', '["page"]'), 'look null': '[null]', 'look a list': '[["n"]]', 'no name': '[{"steps":[{"do":"page"}]}]', 'name a list': '[{"name":["n"],"steps":[{"do":"page"}]}]', 'name of blanks': '[{"name":"  ","steps":[{"do":"page"}]}]', 'extra "run"': look('', '{"do":"page","run":"x"}'),
  '13 looks': `[${Array(13).fill('{"name":"n","steps":[{"do":"page"}]}').join()}]`, '41 steps': look('', Array(41).fill('{"do":"page"}').join()),
})) no(n, j);
const tick = '```';
for (const [n, text, want] of [['an answer with passed is not a look', `${tick}json\n{"passed":true,"look":[1]}\n${tick}`, null], ['words are not a look', 'hello', null], ['a broken answer is not a look', `${tick}json\n{"look":[}\n${tick}`, null]]) L.row(looksAsked(text) === want ? 'PASS' : 'FAIL', `data: ${n}`);

const pool = ['__proto__', 'constructor', 'toString', 'valueOf', 'do', 'on', 'text', 'key', 'page', 'name', 'steps', 'x', 'zoom', 'width'];
const values = [null, 1, 'a', 'page', 'run', 'eval', 'Tab', [], {}, ['page'], ['Tab'], true, '__proto__', { toString: 'Tab' }];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
let taken = 0;
let odd = null;
const known = { list: 0, thrown: 0 }; // two faults that are told above: counted, and the rest goes on
for (let i = 0; i < 300000 && !odd; i += 1) {
  const make = (base) => { const e = Object.entries(base).map(([k, v]) => `${JSON.stringify(k)}:${v}`); for (let k = Math.floor(Math.random() * 3); k > 0; k -= 1) e.push(`${JSON.stringify(pick(pool))}:${JSON.stringify(pick(values))}`); return `{${e.join()}}`; };
  const json = `[${make({ name: '"n"', steps: `[${make({ do: JSON.stringify(pick([...Object.keys(ACTS), ...values])) })}]` })}]`;
  const v = JSON.parse(json);
  let p;
  try { p = problemWith(v); } catch (e) { if (v[0].steps?.[0]?.key !== null && typeof v[0].steps?.[0]?.key === 'object') { known.thrown += 1; continue; } odd = `threw ${e.message}: ${json}`; break; }
  if (p !== null) continue;
  taken += 1;
  // Our own reading of the closed list, written apart from the module's.
  const kinds = { type: { on: 'string', text: 'string' }, clear: { on: 'string' }, click: { on: 'string' }, press: { key: 'string' }, read: { on: 'string' }, page: {}, picture: {}, reload: {} };
  for (const s of v[0].steps) { if (s.do === 'press' && Array.isArray(s.key)) { known.list += 1; continue; } const k = kinds[s.do]; if (typeof s.do !== 'string' || !k || Object.keys(s).filter((n) => n !== 'do').some((n) => typeof s[n] !== k[n]) || (s.do === 'press' && !Object.keys(KEYS).includes(s.key)) || Object.getPrototypeOf(s) !== Object.prototype) odd = json; }
}
L.row(odd ? 'FAIL' : 'PASS', 'data: 300,000 made-up looks', odd ?? `${taken} accepted; apart from the known faults all of the closed list. Known: a list taken as a key ${known.list} times, a throw on an object as a key ${known.thrown} times`);

// Condition 8, the words of it.
const flags = browserFlags('p');
const weak = flags.filter((f) => /sandbox|web-security|site-isolation|ignore-certificate|allow-file|remote-debugging-port|remote-allow|single-process|insecure|in-process|no-zygote|load-extension|js-flags|renderer-startup|disable-ipc|disable-win32k|enable-automation|unsafely/i.test(f));
L.row(weak.length ? 'FAIL' : 'PASS', 'flags: none weakens the browser', weak.join(' ') || flags.join(' '));
const off = flags.filter((f) => /^--(disable|enable)-(blink-)?features=/.test(f)).join(' ');
L.row(/^(--disable-features=msWindowTabManagerPublic)?$/.test(off) ? 'PASS' : 'FAIL', 'flags: no feature switched but the known one', off);
L.finish('data and flags');
