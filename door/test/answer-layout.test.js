// An agent's answer on a job's page: its marks become a few elements, and nothing in its text becomes one.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const page = fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'design', 'arena.src.html'), 'utf8').replace(/\r/g, '');
const source = page.slice(page.indexOf('function mdHtml('), page.indexOf('function dmToolHtml(k)'));
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mdHtml = new Function('esc', `${source}; return mdHtml;`)(esc);

test('headings, bold, lists and a Hebrew table are laid out', () => {
  const out = mdHtml('# כותרת\n\n**חשוב** לדעת\n- אחד\n- שתיים\n\n| מי | מה |\n|---|---|\n| Nigel | קוד |');
  assert.match(out, /<h3 dir="auto">כותרת<\/h3><p dir="auto"><b>חשוב<\/b> לדעת<\/p>/);
  assert.match(out, /<ul dir="auto"><li dir="auto">אחד<\/li><li dir="auto">שתיים<\/li><\/ul>/);
  assert.match(out, /<table dir="rtl"><tr><th dir="auto">מי<\/th>/);
});

test('the text\'s own tags stay text, and half-written marks end', () => {
  const out = mdHtml('<img src=x onerror=1> [a](javascript:1)\n```\n<script>');
  assert.ok(!/<img|<script|<a /.test(out), out);
  assert.match(out, /&lt;img src=x onerror=1&gt;/);
  for (const half of ['|', '```', '| a |', '#', '-', '**', '1.']) assert.equal(typeof mdHtml(half), 'string');
});
