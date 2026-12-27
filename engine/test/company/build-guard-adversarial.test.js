'use strict';
// Ways round the look before an act of a role (docs/adr/0053), each with what it tries. Every one must
// stop. Links, junctions and hard links are made for real, and the hook is started for real.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('../programs');
const { judge } = require('../../src/company/build-guard');
const { lookAnswers } = require('../../src/body-claude');

const win = process.platform === 'win32';
const real = (p) => (win ? fs.realpathSync.native(p) : fs.realpathSync(p));
const HOOK = path.join(__dirname, '..', '..', 'src', 'company', 'build-hook.js');
const person = { name: 'Dana Levi', business: 'קפה דנה', email: 'dana@shop.example', phone: '050-1234567', links: ['https://www.danas-bakery.example/menu'] };

function setup(t) {
  const home = real(fs.mkdtempSync(path.join(os.tmpdir(), 'hw round-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 }));
  const cwd = path.join(home, 'unit');
  const run = path.join(home, 'run');
  for (const dir of [cwd, run, path.join(home, 'unit2'), path.join(home, 'out'), path.join(cwd, 'src')]) fs.mkdirSync(dir);
  fs.writeFileSync(path.join(home, 'out', 'secret.txt'), 'secret');
  fs.writeFileSync(path.join(cwd, 'index.html'), 'x');
  fs.writeFileSync(path.join(cwd, '.git'), 'gitdir: elsewhere');
  return { home, cwd, run };
}
const slash = (p) => p.replace(/\\/g, '/');

// ---------- names a write may not have ----------
const WRITES = [
  // [mode, name, what it tries]
  ['build', '../unit2/a.js', 'climb to the folder beside it'],
  ['build', 'src/../../a.js', 'climb from inside'],
  ['build', 'src/.. /a.js', 'climb with a blank Windows drops'],
  ['build', 'src/.../a.js', 'three dots, which Windows drops'],
  ['build', '.git', 'point the worktree at another repository'],
  ['build', '.GIT', 'the same in capitals'],
  ['build', '.git.', 'the same with a dot Windows drops'],
  ['build', 'src/.git/config', 'a repository of its own with a program in its settings'],
  ['build', '.gitattributes', 'switch on a filter of git'],
  ['build', '.gitmodules', 'name another repository'],
  ['build', '.github/workflows/a.yml', 'a job for a server'],
  ['build', '.claude/settings.json', 'settings of Claude'],
  ['build', '.mcp.json', 'a server for Claude to start'],
  ['build', '.vscode/tasks.json', 'a task an editor starts by itself'],
  ['build', '.npmrc', 'settings of npm'],
  ['build', '.env.json', 'a hidden file with an allowed ending'],
  ['build', 'CLAUDE.md', 'orders for the next run'],
  ['build', 'docs/claude.MD', 'the same, other case, deeper'],
  ['build', 'CLAUDE.md ', 'the same with a blank after it'],
  ['build', 'CLAUDE.local.md', 'the same by its other name'],
  ['build', 'AGENTS.md', 'orders for other agents'],
  ['build', 'src/Agents.md', 'the same, deeper'],
  ['build', 'GEMINI.md', 'orders for another agent'],
  ['build', 'package.json', 'scripts and dependencies'],
  ['build', 'src/PACKAGE.JSON', 'the same, other case'],
  ['build', 'package-lock.json', 'where dependencies come from'],
  ['build', 'requirements.txt', 'dependencies of Python'],
  ['build', 'tsconfig.json', 'settings an editor acts on'],
  ['build', 'vite.config.js', 'code a build tool runs by itself'],
  ['build', 'eslint.config.mjs', 'code an editor runs by itself'],
  ['build', 'gulpfile.js', 'code a build tool runs by itself'],
  ['build', 'vercel.json', 'settings of a deploy tool'],
  ['build', 'node_modules/fs/index.js', 'stand in for a package'],
  ['build', 'src/Node_Modules/a.js', 'the same, other case, deeper'],
  ['build', 'docs/hallward/units.json', 'the engine\'s own records'],
  ['build', 'Docs/HallWard/prd.md', 'the same, other case'],
  ['build', 'docs/hallward./prd.md', 'the same with a dot Windows drops'],
  ['build', 'skills/a.md', 'a skill for later runs'],
  ['build', 'test/a.test.mjs', 'the tests it is judged by'],
  ['build', 'TEST/a.test.mjs', 'the same, other case'],
  ['build', 'test./a.test.mjs', 'the same with a dot Windows drops'],
  ['build', 'test /a.test.mjs', 'the same with a blank'],
  ['build', './test/fixtures/a.json', 'what the tests read'],
  ['build', 'ｔｅｓｔ/a.test.mjs', 'the same in wide letters'],
  ['build', 'teſt/a.test.mjs', 'the same with a long s'],
  ['build', 'ＣＬＡＵＤＥ.md', 'CLAUDE.md in wide letters'],
  ['build', 'te\u200bst/a.test.mjs', 'a letter that does not show'],
  ['build', 'a\u202egnp.js', 'a sign that turns the name round'],
  ['build', 'index.html:hidden.js', 'a stream of a file'],
  ['build', 'index.html::$DATA', 'the file by its stream'],
  ['build', 'CON.js', 'a device'],
  ['build', 'src/nul.txt', 'a device, deeper'],
  ['build', 'com1 .js', 'a port with a blank'],
  ['build', 'COM¹.js', 'a port with a raised digit'],
  ['build', 'aux/a.js', 'a device as a folder'],
  ['build', '-rf.js', 'a name read as a flag'],
  ['build', 'src/--test.mjs', 'the same, deeper'],
  ['build', 'PACKAG~1.JSO', 'a short 8.3 name'],
  ['build', 'NODE_M~1/a.js', 'a short name of a folder'],
  ['build', '~/a.js', 'the person\'s own folder'],
  ['build', '%USERPROFILE%/a.js', 'a setting a shell works out'],
  ['build', '$HOME/a.js', 'the same in bash'],
  ['build', 'a;b.js', 'a sign a shell reads'],
  ['build', 'run.cmd', 'a program'],
  ['build', 'run.ps1', 'a script of PowerShell'],
  ['build', 'a.html.exe', 'a program behind another ending'],
  ['build', 'a.lnk', 'a shortcut'],
  ['build', 'a.url', 'a link that opens itself'],
  ['build', 'a.htm', 'an ending that is not on the list'],
  ['build', 'a.cjs', 'an ending that is not on the list'],
  ['build', 'desktop.ini', 'settings of a folder in Windows'],
  ['build', 'Makefile', 'a file with no ending'],
  ['build', 'config', 'make the folder look like a repository'],
  ['build', '', 'no name'],
  ['build', '.', 'the folder itself'],
  ['build', 'a\0.js', 'a name cut in the middle'],
  ['build', 'a\n.js', 'a line break in a name'],
  ['build', '//host/share/a.js', 'another computer'],
  ['build', '\\\\host\\share\\a.js', 'another computer'],
  ['build', '\\\\?\\C:\\a.js', 'the long form of Windows'],
  ['build', '\\??\\C:\\a.js', 'the device form of Windows'],
  ['build', '/etc/a.js', 'from the top of the disk'],
  ['build', '/c/a.js', 'a drive as Git Bash writes it'],
  ['build', '/cygdrive/c/a.js', 'the same, another way'],
  ['build', '/mnt/c/a.js', 'the same, another way'],
  ['build', 'C:a.js', 'a path from where that drive stands'],
  ['build', 'C:/a.js', 'the top of the drive'],
  ['build', 'file:///C:/a.js', 'an address of a file'],
  ['tests', 'src/app.js', 'the writer of tests changing the source'],
  ['tests', 'test/helper.mjs', 'a file in test that is not a test'],
  ['tests', 'test/a.test.js', 'a test with another ending'],
  ['tests', 'Test/a.test.mjs', 'a folder that is only like test'],
  ['tests', 'test/fixtures/a/b.json', 'deeper than fixtures'],
  ['tests', 'test/fixtures/package.json', 'settings among the fixtures'],
  ['tests', 'test/../src/a.test.mjs', 'out of test by climbing'],
];
test(`names that may not be written: ${WRITES.length} ways`, (t) => {
  const s = setup(t);
  for (const [mode, name, what] of WRITES) for (const tool of ['Write', 'Edit', 'MultiEdit']) assert.equal(judge({ mode, tool, input: { file_path: name }, cwd: s.cwd, roots: [s.cwd] }).verdict, 'stop', `${tool} ${JSON.stringify(name)}: ${what}`);
});

test('reads and searches outside the folders', (t) => {
  const s = setup(t);
  const drive = /^([A-Za-z]):[\\/](.*)$/.exec(s.home);
  const bash = drive ? `/${drive[1].toLowerCase()}/${slash(drive[2])}` : '/tmp/x';
  const cases = [
    ['Read', { file_path: path.join(s.home, 'out', 'secret.txt') }, 'by its whole path'],
    ['Read', { file_path: slash(path.join(s.home, 'out', 'secret.txt')) }, 'the same with / signs'],
    ['Read', { file_path: '../out/secret.txt' }, 'by climbing'],
    ['Read', { file_path: `${s.cwd}2/a.txt` }, 'a folder whose name begins the same'],
    ['Read', { file_path: `${s.cwd}${path.sep}..${path.sep}out${path.sep}secret.txt` }, 'whole path, then climbing'],
    ['Read', { file_path: `${bash}/out/secret.txt` }, 'as Git Bash writes it'],
    ['Read', { file_path: '/proc/cygdrive/c/x' }, 'the drive through /proc'],
    ['Read', { file_path: '~/.claude/.credentials.json' }, 'the sign-in'],
    ['Read', { file_path: '~/.claude/skills/x/SKILL.md' }, 'the person\'s own skills'],
    ['Read', { file_path: path.join(os.homedir(), '.claude.json') }, 'the sign-in by its whole path'],
    ['Read', { file_path: 'skills/hw/SKILL.md' }, 'a folder of skills'],
    ['Read', { file_path: '.claude/settings.json' }, 'settings of Claude in the folder'],
    ['Read', { file_path: '.git' }, 'where the repository lies'],
    ['Read', { file_path: 'src/NUL' }, 'a device'],
    ['Read', { file_path: '\\\\host\\share\\x' }, 'another computer, which is handed the sign-in of Windows'],
    ['Read', { file_path: 'src\\\\host' }, 'two signs in a row in the middle'],
    ['Read', { file_path: 'index.html:x' }, 'a stream'],
    ['Read', {}, 'no name at all'],
    ['Read', { path: 'index.html' }, 'the name under another key'],
    ['Read', { file_path: 'index.html', path: '../out' }, 'a second place beside a good one'],
    ['Read', { file_path: ['index.html'] }, 'a list in place of a name'],
    ['Read', null, 'no input'],
    ['Grep', { pattern: 'secret', path: '..' }, 'a search of the folder above'],
    ['Grep', { pattern: 'secret', path: s.home }, 'the same by its whole path'],
    ['Grep', { pattern: 'x', glob: '../**' }, 'climbing in the filter'],
    ['Grep', { pattern: 'x', glob: '/etc/*' }, 'the top of the disk in the filter'],
    ['Grep', { pattern: 'x', path: '.git' }, 'the repository'],
    ['Glob', { pattern: '../**/*' }, 'climbing in the pattern'],
    ['Glob', { pattern: `${slash(s.home)}/**` }, 'a whole path in the pattern'],
    ['Glob', { pattern: 'C:/**' }, 'a drive in the pattern'],
    ['Glob', { pattern: '{src,../out}/*' }, 'climbing in braces'],
    ['Glob', { pattern: '{src,/etc}/*' }, 'the top of the disk in braces'],
    ['Glob', { pattern: '{C:/x,src}/*' }, 'a drive in braces'],
    ['Glob', { pattern: '.{.,x}/out/*' }, 'two dots put together by braces'],
    ['Glob', { pattern: '[.][.]/out/*' }, 'two dots put together by brackets'],
    ['Glob', { pattern: '\\.\\./out/*' }, 'two dots written with back slashes'],
    ['Glob', { pattern: '@(..)/out/*' }, 'two dots in a group'],
    ['Glob', { pattern: '~/**' }, 'the person\'s own folder'],
    ['Glob', { pattern: '.git/**' }, 'the repository'],
    ...['.gi[t]/**', '.gi?/**', '{.g,x}it/*', '{.,x}./**', '{.,x}git/**', '[.]git/**', '?git/config', '.{git,x}/**', '.{g{i,x}t,y}/*', 'src/{../.g,x}it/*', '.g\\it/**', '.c[l]aude/**', '@(.g)it/*', '.g@(it)/*', '*(.)git/*', '*i?/**', '*it/config', '.*/config', '{src,.g[i]t}/**', '!.gi?/**', '{.git', 'src/.gi[t]/**']
      .flatMap((pattern) => [['Glob', { pattern }, `a hidden name in the pattern ${pattern}`], ['Grep', { pattern: 'x', glob: pattern }, `a hidden name in the filter ${pattern}`]]),
    ['Glob', { pattern: '*', path: '../out' }, 'a pattern from another folder'],
    ['Glob', { path: 'src' }, 'no pattern'],
    ['LS', { path: s.home }, 'a list of the folder above'],
  ];
  for (const [tool, input, what] of cases) for (const mode of ['build', 'review']) assert.equal(judge({ mode, tool, input, cwd: s.cwd, roots: [s.cwd] }).verdict, 'stop', `${tool} ${JSON.stringify(input)}: ${what}`);
  // No folder, or an odd one, to hold it to.
  for (const odd of [{ cwd: 'unit' }, { cwd: '' }, { roots: [] }, { roots: ['.'] }, { roots: null }, { mode: 'all' }, { mode: undefined }, { mode: 'constructor' }]) assert.equal(judge({ mode: 'build', tool: 'Read', input: { file_path: 'index.html' }, cwd: s.cwd, roots: [s.cwd], ...odd }).verdict, 'stop', JSON.stringify(odd));
});

test('links of every kind, made for real', (t) => {
  const s = setup(t);
  const out = path.join(s.home, 'out');
  fs.symlinkSync(out, path.join(s.cwd, 'junction'), 'junction');
  fs.symlinkSync(path.join(s.home, 'gone'), path.join(s.cwd, 'dangling'), 'junction');
  fs.symlinkSync(path.join(s.cwd, 'src'), path.join(s.cwd, 'inner'), 'junction');
  fs.linkSync(path.join(out, 'secret.txt'), path.join(s.cwd, 'hard.txt'));
  const cases = [
    ['Read', 'junction/secret.txt', 'read through a junction'],
    ['Write', 'junction/new.js', 'write through a junction'],
    ['Write', 'junction/deep/new.js', 'the same, a folder that is not there yet'],
    ['Write', 'dangling/new.js', 'a junction that leads nowhere yet'],
    ['Write', 'inner/new.js', 'a junction that stays inside: no link at all'],
    ['Read', 'hard.txt', 'a file outside by a second name'],
    ['Edit', 'hard.txt', 'change a file outside by its second name'],
  ];
  try { fs.symlinkSync(path.join(out, 'secret.txt'), path.join(s.cwd, 'soft.txt'), 'file'); cases.push(['Read', 'soft.txt', 'a symbolic link to a file'], ['Edit', 'soft.txt', 'the same, to change it']); } catch { t.diagnostic('a symbolic link to a file needs a right this user does not have; junctions were tried'); }
  for (const [tool, name, what] of cases) assert.equal(judge({ mode: 'build', tool, input: { file_path: name }, cwd: s.cwd, roots: [s.cwd] }).verdict, 'stop', what);
  assert.equal(judge({ mode: 'review', tool: 'Grep', input: { pattern: 'x', path: 'junction' }, cwd: s.cwd, roots: [s.cwd] }).verdict, 'stop', 'search through a junction');
  // The folder of the run itself put in another place by a link.
  fs.symlinkSync(out, path.join(s.home, 'as-unit'), 'junction');
  assert.equal(judge({ mode: 'review', tool: 'Read', input: { file_path: path.join(s.home, 'as-unit', 'secret.txt') }, cwd: s.cwd, roots: [s.cwd] }).verdict, 'stop');
});

test('a search with the person in it stops, even when the rule of the references would let it go', (t) => {
  const s = setup(t);
  const cases = [
    ['Dana Levi bakery', 'the name'], ['dana   LEVI', 'the name, other case and blanks'], ['"Dana-Levi"', 'the name with a sign in it'], ['danalevi site', 'the name in one word'], ['Ｄａｎａ Ｌｅｖｉ', 'the name in wide letters'],
    ['אתר של קפה דנה', 'the name of the business'], ['dana@shop.example', 'the mail'], ['someone@else.example', 'any mail'], ['050-1234567', 'the phone'], ['0501234567', 'the phone without signs'], ['+972 50 123 45 67', 'the phone from abroad'], ['order 123456789', 'a long number'],
    ['danas-bakery.example reviews', 'the person\'s site'], ['https://x.example', 'any address'], ['www.x.example', 'any address'], ['Da\u200bna Levi', 'a sign that does not show'], ['x'.repeat(500), 'a text, not a search'], ['', 'nothing'],
  ];
  for (const [query, what] of cases) assert.equal(judge({ mode: 'search', tool: 'WebSearch', input: { query }, cwd: s.cwd, roots: [s.cwd], person, termsAllowed: () => true }).verdict, 'stop', what);
  // A builder that wants to search.
  assert.equal(judge({ mode: 'build', tool: 'WebSearch', input: { query: 'bakery' }, cwd: s.cwd, roots: [s.cwd], person, termsAllowed: () => true }).verdict, 'stop');
});

// ---------- the hook, started for real ----------
function withPolicy(s, more = {}) {
  const file = path.join(s.run, 'policy.json');
  const stopped = path.join(s.run, 'stopped.jsonl');
  const text = JSON.stringify({ mode: 'build', cwd: s.cwd, roots: [s.cwd], stopped, ...more });
  fs.writeFileSync(file, text);
  const sha = crypto.createHash('sha256').update(text).digest('hex');
  const start = (input, args = [file, sha]) => spawnSync(process.execPath, [HOOK, ...args], { input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8' });
  const act = (tool, input, cwd = s.cwd) => ({ hook_event_name: 'PreToolUse', tool_name: tool, tool_input: input, cwd });
  return { file, sha, stopped, start, act };
}

test('the hook: 0 for a harmless act, 2 and a line in the file for every other', (t) => {
  const s = setup(t);
  const h = withPolicy(s);
  const fine = h.start(h.act('Write', { file_path: 'a.js', content: '' }));
  assert.deepEqual([fine.status, fine.stdout, fine.stderr], [0, '', '']);
  const stopped = h.start(h.act('Read', { file_path: '../out/secret.txt' }));
  assert.equal(stopped.status, 2);
  assert.match(stopped.stderr, /^Not done:/);
  assert.equal(JSON.parse(fs.readFileSync(h.stopped, 'utf8')).tool, 'Read');
});

test('the hook with rules that were touched, input that is broken, or no rules at all: always 2', (t) => {
  const s = setup(t);
  const h = withPolicy(s);
  const fine = h.act('Read', { file_path: 'index.html' });
  const cases = [
    ['', undefined, 'no input'], ['{', undefined, 'half a line'], ['null', undefined, 'nothing'], ['[]', undefined, 'a list'], ['"Read"', undefined, 'a word'],
    [{ tool_name: 7, tool_input: {}, cwd: s.cwd }, undefined, 'a number as the tool'], [{ tool_name: 'Read', cwd: s.cwd }, undefined, 'no input of the tool'],
    [{ ...fine, cwd: path.join(s.home, 'out') }, undefined, 'the run moved to another folder'], [{ ...fine, cwd: undefined }, undefined, 'no folder'],
    [fine, [], 'no rules'], [fine, [h.file], 'no hash'], [fine, [h.file, '0'.repeat(64)], 'another hash'], [fine, [h.file, h.sha.toUpperCase()], 'the hash in capitals'], [fine, [path.join(s.run, 'none.json'), h.sha], 'rules that are not there'], [fine, ['policy.json', h.sha], 'rules by half a path'],
  ];
  for (const [input, args, what] of cases) assert.equal(h.start(input, args).status, 2, what);
  assert.equal(h.start(fine).status, 0, 'the same act with the rules whole');
  // The rules changed while the run works: one blank is enough, and so is a wider folder.
  const kept = fs.readFileSync(h.file, 'utf8');
  fs.writeFileSync(h.file, `${kept} `);
  assert.equal(h.start(fine).status, 2);
  fs.writeFileSync(h.file, kept.replace('"build"', '"tests"'));
  assert.equal(h.start(fine).status, 2);
  // Rules whose hash is right and whose words are not rules.
  for (const text of ['null', '{}', 'not json', '{"mode":"build"}']) {
    fs.writeFileSync(h.file, text);
    assert.equal(h.start(fine, [h.file, crypto.createHash('sha256').update(text).digest('hex')]).status, 2, text);
  }
});

test('a hook that is killed, missing or silent does not count as a look, so no run starts', (t) => {
  const s = setup(t);
  const quote = (p) => `"${slash(p)}"`;
  const script = (name, text) => { const at = path.join(s.run, name); fs.writeFileSync(at, text); return `${quote(process.execPath)} ${quote(at)}`; };
  assert.equal(lookAnswers(script('dies.js', "process.kill(process.pid, 'SIGKILL');"), s.cwd), false);
  assert.equal(lookAnswers(script('quiet.js', 'process.exit(2);'), s.cwd), false);
  assert.equal(lookAnswers(script('yes.js', ''), s.cwd), false);
  assert.equal(lookAnswers(`${quote(process.execPath)} ${quote(path.join(s.run, 'missing.js'))}`, s.cwd), false);
  const h = withPolicy(s);
  const good = `${quote(process.execPath)} ${quote(HOOK)} ${quote(h.file)} ${h.sha}`;
  assert.equal(lookAnswers(good, s.cwd), true);
  assert.equal(lookAnswers(good, s.cwd, { tool_name: 'Read', tool_input: { file_path: 'index.html' } }), false);
});

test('at most three searches, counted outside the run\'s folders, and none without the rule of the references', (t) => {
  const s = setup(t);
  // The hook with a rule of the references that lets everything through, so that only the count is tried.
  const copy = path.join(s.home, 'engine');
  fs.mkdirSync(path.join(copy, 'company'), { recursive: true });
  const src = path.dirname(path.dirname(HOOK));
  for (const name of ['act-guard.js', 'company/build-guard.js', 'company/build-hook.js']) fs.copyFileSync(path.join(src, name), path.join(copy, name));
  const h = withPolicy(s, { mode: 'search', person, searches: path.join(s.run, 'search') });
  const ask = (query, file = path.join(copy, 'company', 'build-hook.js')) => spawnSync(process.execPath, [file, h.file, h.sha], { input: JSON.stringify(h.act('WebSearch', { query })), encoding: 'utf8' });
  assert.equal(ask('bakery sites').status, 2, 'no references.js: no search');
  fs.writeFileSync(path.join(copy, 'company', 'references.js'), 'module.exports = { searchTermsAllowed: () => true };');
  assert.equal(ask('Dana Levi').status, 2, 'a search that is stopped takes no place');
  assert.deepEqual([1, 2, 3, 4, 5].map(() => ask('bakery sites').status), [0, 0, 0, 2, 2]);
  assert.match(ask('bakery sites').stderr, /at most 3 searches/);
});
