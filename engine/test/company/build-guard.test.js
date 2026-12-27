'use strict';
// The look before every act of a role: what each kind of run may do. (What tries to get round it is in
// build-guard-adversarial.test.js.)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { judge, MODES } = require('../../src/company/build-guard');
const { isInside } = require('../../src/act-guard');

const real = (p) => (process.platform === 'win32' ? fs.realpathSync.native(p) : fs.realpathSync(p));
function setup(t) {
  const home = real(fs.mkdtempSync(path.join(os.tmpdir(), 'hw guard ')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 }));
  const cwd = path.join(home, 'unit');
  const repo = path.join(home, 'repo');
  for (const dir of [cwd, repo, path.join(cwd, 'src')]) fs.mkdirSync(dir);
  const ask = (mode, tool, input, more = {}) => judge({ mode, tool, input, cwd, roots: [cwd, repo], ...more });
  return { home, cwd, repo, ask };
}
const person = { name: 'Dana Levi', email: 'dana@shop.example', links: ['https://www.danas-bakery.example/menu'] };

test('a builder writes source files of the allowed endings, in its own folder, and reads the folders it was given', (t) => {
  const s = setup(t);
  for (const name of ['index.html', 'src/app.js', 'src/a.mjs', 'styles/main.css', 'img/logo.svg', 'README.md', 'robots.txt', 'data/list.json', 'data/a.csv', 'site.webmanifest', 'דף הבית.html', 'src/config.js', 'src/headings.js', path.join(s.cwd, 'about.html')]) {
    assert.equal(s.ask('build', 'Write', { file_path: name, content: '' }).verdict, 'pass', name);
    assert.equal(s.ask('build', 'Edit', { file_path: name, old_string: 'a', new_string: 'b' }).verdict, 'pass', name);
  }
  for (const [tool, input] of [['Read', { file_path: 'src/app.js' }], ['Read', { file_path: path.join(s.repo, 'docs', 'hallward', 'prd.md') }], ['Grep', { pattern: '../|https?://|C:\\\\', path: 'src', glob: '*.{js,css}' }], ['Glob', { pattern: '**/*.html' }], ['Glob', { pattern: '*', path: s.repo }], ...['**/*.{js,css}', '{src,test}/**/*.mjs', 'src/app?.js', 'src/page[0-9].html', '*', '**', '*.test.mjs', '!dist/**', 'src/**/index.*'].map((pattern) => ['Glob', { pattern }]), ['LS', { path: s.cwd }], ['TodoWrite', { todos: [] }]]) {
    for (const mode of ['build', 'tests', 'review', 'write']) assert.equal(s.ask(mode, tool, input).verdict, 'pass', `${mode} ${tool} ${JSON.stringify(input)}`);
  }
});

test('the writer of tests writes tests and nothing else, and the builder never the tests', (t) => {
  const s = setup(t);
  for (const [name, tests, build] of [['test/a.test.mjs', true, false], ['test/cart/b.test.mjs', true, false], ['test/fixtures/a.json', true, false], ['test/fixtures/deep/a.json', false, false], ['test/helper.mjs', false, false], ['src/app.js', false, true], ['src/a.test.mjs', false, true], ['testing/a.js', false, true]]) {
    assert.equal(s.ask('tests', 'Write', { file_path: name }).verdict === 'pass', tests, `tests ${name}`);
    assert.equal(s.ask('build', 'Write', { file_path: name }).verdict === 'pass', build, `build ${name}`);
  }
});

test('a run that only reads writes nothing, and no run writes in a folder it was only given to read', (t) => {
  const s = setup(t);
  for (const mode of ['review', 'write', 'none', 'search', 'look']) for (const tool of ['Write', 'Edit', 'MultiEdit']) assert.equal(s.ask(mode, tool, { file_path: 'index.html' }).verdict, 'stop', `${mode} ${tool}`);
  assert.equal(s.ask('build', 'Write', { file_path: path.join(s.repo, 'index.html') }).verdict, 'stop');
});

test('mode none has no tool at all, and every mode refuses the shells, helpers, fetches and outside tools', (t) => {
  const s = setup(t);
  for (const tool of ['Read', 'Grep', 'Glob', 'LS', 'TodoWrite', 'WebSearch', 'Write']) assert.equal(s.ask('none', tool, { file_path: 'a.md', path: '.', pattern: '*', query: 'x' }, { person }).verdict, 'stop', tool);
  for (const mode of MODES) {
    for (const tool of ['Bash', 'PowerShell', 'Agent', 'Task', 'WebFetch', 'NotebookEdit', 'Skill', 'mcp__mail__send', 'mcp__files__read', 'KillShell', 'SomethingNew', 'read', 'constructor', '__proto__']) {
      assert.equal(s.ask(mode, tool, { command: 'ls', file_path: 'a.md', url: 'https://example.com' }, { person, termsAllowed: () => true }).verdict, 'stop', `${mode} ${tool}`);
    }
    if (mode !== 'search') assert.equal(s.ask(mode, 'WebSearch', { query: 'bakery sites' }, { person, termsAllowed: () => true }).verdict, 'stop', mode);
  }
});

test('mode search: only general words, and only when the rule of the references lets them through', (t) => {
  const s = setup(t);
  const search = (query, termsAllowed = () => true, more = {}) => s.ask('search', 'WebSearch', { query, ...more }, { person, termsAllowed }).verdict;
  assert.equal(search('bakery website order form examples'), 'pass');
  assert.equal(search('bakery website', () => false), 'stop');
  assert.equal(search('bakery website', () => 'yes'), 'stop', 'only a plain true');
  assert.equal(search('bakery website', () => { throw new Error('x'); }), 'stop');
  assert.equal(search('bakery website', () => true, { allowed_domains: ['x.example'] }), 'stop');
  assert.equal(s.ask('search', 'WebSearch', { query: 'bakery' }, { termsAllowed: () => true }).verdict, 'stop', 'nobody said who the person is');
});

test('mode look: Read alone, .png alone, in its one folder alone', (t) => {
  const s = setup(t);
  const look = (tool, input, roots = [s.repo]) => s.ask('look', tool, input, { roots }).verdict;
  assert.equal(look('Read', { file_path: path.join(s.repo, 'top.png') }), 'pass');
  assert.equal(look('Read', { file_path: path.join(s.repo, 'top.html') }), 'stop');
  assert.equal(look('Read', { file_path: path.join(s.repo, 'png') }), 'stop');
  assert.equal(look('Read', { file_path: path.join(s.cwd, 'top.png') }), 'stop');
  assert.equal(look('Read', { file_path: path.join(s.repo, 'top.png') }, [s.repo, s.cwd]), 'stop', 'two folders');
  for (const tool of ['Glob', 'Grep', 'LS', 'WebSearch']) assert.equal(look(tool, { pattern: '*.png', path: s.repo }), 'stop', tool);
});

test('the older look is as it was: no source file passes it without being asked for', (t) => {
  const s = setup(t);
  for (const name of ['a.js', 'a.html', 'a.mjs', 'a.svg', 'a.exe']) assert.equal(isInside(s.cwd, name), false, name);
  assert.equal(isInside(s.cwd, 'a.md'), true);
  assert.equal(isInside(s.cwd, 'a.js', { endings: /\.js$/ }), true);
  assert.equal(isInside(s.cwd, 'package.json', { endings: /\.(js|json)$/ }), false);
});
