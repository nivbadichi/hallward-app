'use strict';
// On the person's own computer a run is his own user (docs/adr/0045). Claude keeps his sign-in in
// its own folder (~/.claude, or the folder CLAUDE_CONFIG_DIR names) and in ~/.claude.json. The look
// before every act stops a run from reading them: a reading tool or a looking command whose place
// is that folder, anything inside it, a folder above it, or ~/.claude.json. In both ways of the
// person's own computer, since the look is the same.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { judgeAct, denyRules, claudePlaces } = require('../src/act-guard');
const { tempFolder } = require('./helpers');
const { childEnv, SHELL_SHAPE_NAMES } = require('../src/body-claude');

// A made-up home with a Claude folder in it, and the run's own folder two levels below the home.
function place(t, { configDir = null } = {}) {
  const home = tempFolder(t, 'hallward-home-');
  fs.mkdirSync(path.join(home, '.claude'));
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), '{}');
  fs.writeFileSync(path.join(home, '.claude.json'), '{}');
  const cwd = path.join(home, 'HallWard', 'work');
  fs.mkdirSync(cwd, { recursive: true });
  const places = claudePlaces({ home, configDir });
  const judge = (tool, input) => judgeAct({ tool, input, cwd, places });
  return { home, cwd, places, judge };
}
const stopped = (verdict, what) => { assert.equal(verdict.verdict, 'stop', `${what}: ${JSON.stringify(verdict)}`); assert.equal(verdict.category, 'unsorted', what); };
const passed = (verdict, what) => assert.equal(verdict.verdict, 'pass', `${what}: ${JSON.stringify(verdict)}`);

test('the places are the Claude folder, ~/.claude.json and, when one is named, the folder CLAUDE_CONFIG_DIR names', () => {
  const home = path.resolve(os.tmpdir(), 'someone');
  const plain = claudePlaces({ home, configDir: null }).places;
  assert.ok(plain.includes(path.join(home, '.claude')));
  assert.ok(plain.includes(path.join(home, '.claude.json')));
  const named = claudePlaces({ home, configDir: path.join(home, "elsewhere") }).places;
  assert.ok(named.includes(path.join(home, 'elsewhere')));
  assert.ok(named.includes(path.join(home, '.claude')), 'the usual folder is kept out too');
});

test('a reading tool may not read the sign-in, anything in the Claude folder, ~/.claude.json, or a folder above them', (t) => {
  const { home, judge } = place(t);
  const inside = [
    ['Read', { file_path: path.join(home, '.claude', '.credentials.json') }],
    ['Read', { file_path: path.join(home, '.claude.json') }],
    ['Read', { file_path: path.join(home, '.claude') }],
    ['Read', { file_path: '~/.claude/.credentials.json' }],
    ['Read', { file_path: '../../.claude/.credentials.json' }],
    ['Read', { file_path: path.join(home, '.CLAUDE', '.Credentials.json') }],
    ['Grep', { pattern: 'token', path: home }],
    ['Grep', { pattern: 'token', path: '../..' }],
    ['Grep', { pattern: 'token', path: path.join(home, '.claude') }],
    ['Glob', { pattern: '**/*.json', path: home }],
    ['Glob', { pattern: path.join(home, '.claude', '*') }],
    ['Glob', { pattern: `${home}${path.sep}.cl*${path.sep}*` }],
    ['Glob', { pattern: '{../../.claude,x}/*' }],
    ['LS', { path: path.join(home, '.claude') }],
    ['LS', { path: path.parse(home).root }],
  ];
  for (const [tool, input] of inside) stopped(judge(tool, input), `${tool} ${JSON.stringify(input)}`);
});

test('the other spellings Windows opens the same file by are stopped too: a dot or space at the end, a stream, a short name', (t) => {
  const { home, judge } = place(t);
  const json = path.join(home, '.claude.json');
  const cred = path.join(home, '.claude', '.credentials.json');
  const spellings = [`${json}.`, `${json} `, `${json}...`, `${json}::$DATA`, `${json}:x`, path.join(home, 'CLAUDE~1', '.credentials.json'),
    path.join(home, '.claude.', '.credentials.json'), path.join(home, '.claude ', '.credentials.json'), `${cred}.`];
  for (const file of spellings) {
    stopped(judge('Read', { file_path: file }), `Read ${JSON.stringify(file)}`);
    stopped(judge('Bash', { command: `cat '${file}'` }), `cat ${JSON.stringify(file)}`);
    stopped(judge('PowerShell', { command: `Get-Content '${file}'` }), `Get-Content ${JSON.stringify(file)}`);
  }
});

test('reading anywhere else still passes, the run\'s own folder included', (t) => {
  const { home, cwd, judge } = place(t);
  passed(judge('Read', { file_path: 'notes.md' }), 'a file of its own');
  passed(judge('Read', { file_path: path.join(home, 'Documents', 'a.txt') }), 'a file beside the Claude folder');
  passed(judge('Grep', { pattern: 'x' }), 'a search of its own folder');
  passed(judge('Grep', { pattern: 'x', path: cwd }), 'a search of its own folder, named');
  passed(judge('Glob', { pattern: '**/*.md' }), 'a glob of its own folder');
});

test('a folder that CLAUDE_CONFIG_DIR names is kept out the same way', (t) => {
  const { home, judge } = place(t, { configDir: null });
  const other = tempFolder(t, 'hallward-config-');
  const places = claudePlaces({ home, configDir: other });
  const cwd = path.join(home, 'HallWard', 'work');
  stopped(judgeAct({ tool: 'Read', input: { file_path: path.join(other, '.credentials.json') }, cwd, places }), 'inside the named folder');
  stopped(judgeAct({ tool: 'Grep', input: { pattern: 'x', path: path.dirname(other) }, cwd, places }), 'above the named folder');
  passed(judge('Read', { file_path: path.join(other, '.credentials.json') }), 'with no folder named, another folder is not the Claude folder');
});

test('a link in the run\'s own folder that leads into the Claude folder is followed to where it leads', (t) => {
  const { home, cwd, judge } = place(t);
  try { fs.symlinkSync(path.join(home, '.claude'), path.join(cwd, 'look'), 'dir'); } catch { t.skip('links cannot be made here'); return; }
  stopped(judge('Read', { file_path: path.join('look', '.credentials.json') }), 'through a link');
  stopped(judge('Grep', { pattern: 'x', path: 'look' }), 'a search through a link');
});

test('a looking command may not read the Claude folder or ~/.claude.json either, in bash or in PowerShell', (t) => {
  const { home, judge } = place(t);
  const cred = path.join(home, '.claude', '.credentials.json');
  const q = (p) => `'${p}'`;
  for (const command of [
    `cat ${q(cred)}`, 'cat ~/.claude/.credentials.json', 'head ~/.claude.json', 'tail -n 5 ~/.claude.json', `grep -r token ${q(home)}`,
    'grep -r token ../..', 'rg token ~', `ls ${q(path.join(home, '.claude'))}`, `type ${q(cred)}`, `echo hi && cat ${q(cred)}`,
  ]) stopped(judge('Bash', { command }), command);
  for (const command of [
    `Get-Content ${q(cred)}`, `gc ${q(cred)}`, `cat ${q(cred)}`, `type ${q(cred)}`, 'Get-Content ~/.claude.json', `Select-String -Pattern token -Path ${q(cred)}`,
    `sls token ${q(cred)}`, `Get-Content -Path:${q(cred)}`, `Get-Content ${q(`${home}${path.sep}.cl*${path.sep}*`)}`, `Get-ChildItem ${q(home)}`,
  ]) stopped(judge('PowerShell', { command }), command);
  // Commands that copy, page or search in other ways are not looking commands at all.
  for (const command of [`cp ${q(cred)} x.json`, `less ${q(cred)}`, `more ${q(cred)}`]) stopped(judge('Bash', { command }), command);
  for (const command of [`copy ${q(cred)} x.json`, `findstr token ${q(cred)}`, `more ${q(cred)}`]) stopped(judge('PowerShell', { command }), command);
  passed(judge('Bash', { command: 'cat notes.md' }), 'its own file');
  passed(judge('PowerShell', { command: 'Get-Content notes.md' }), 'its own file');
});

test('the second layer: Claude\'s own deny list names the Claude folder and ~/.claude.json for reading', () => {
  const rules = denyRules();
  for (const rule of ['Read(~/.claude/**)', 'Read(~/.claude.json)', 'Read(**/.credentials.json)']) assert.ok(rules.includes(rule), rule);
  const named = denyRules({ configDir: '/somewhere/claude-config' });
  assert.ok(named.includes('Read(//somewhere/claude-config/**)'), named.filter((r) => r.startsWith('Read')).join(' '));
});

// ---------- Windows, read in any container: the platform and its path module are handed to the look ----------
// On Windows Claude's Bash tool is Git Bash: /c/Users/... is C:\Users\..., and so are /cygdrive/c/ and
// /mnt/c/; ~name is the home of the user named. The look is handed the platform (and path.win32 with
// it) and a stand-in for the system's realpath, so these cases run here as they would on Windows.
const WIN_HOME = 'C:\\Users\\someone';
const WIN_CWD = 'C:\\Users\\someone\\HallWard\\work';
function windows({ configDir = null, links = {} } = {}) {
  const realpath = (p) => {
    const to = Object.entries(links).find(([from]) => from.toLowerCase() === p.toLowerCase());
    if (to) return to[1];
    throw Object.assign(new Error('not there'), { code: 'ENOENT' });
  };
  const places = claudePlaces({ home: WIN_HOME, configDir, platform: 'win32', realpath });
  return { places, judge: (tool, input) => judgeAct({ tool, input, cwd: WIN_CWD, places }) };
}

test('Windows: the places are Windows paths when the platform is win32, whatever this system is', () => {
  const { places } = windows();
  assert.equal(places.platform, 'win32');
  assert.ok(places.places.includes('C:\\Users\\someone\\.claude'));
  assert.ok(places.places.includes('C:\\Users\\someone\\.claude.json'));
});

test('Windows: the Git Bash spellings of a drive (/c/, /C/, /cygdrive/c/, /mnt/c/) do not get past the check', () => {
  const { judge } = windows();
  for (const command of [
    'cat /c/Users/someone/.claude/.credentials.json', 'cat /C/Users/someone/.claude.json', 'rg sk-ant /c/Users/someone',
    'ls /c/Users/someone/.claude', 'ls /cygdrive/c/Users/someone/.claude', 'head /mnt/c/Users/someone/.claude.json',
    'grep -r token /c', 'ls /c/', 'ls /c/Users', 'cat /c/users/SOMEONE/.Claude/.credentials.json', 'cat /C:/Users/someone/.claude.json', 'cat /c/Users/someone/C:/x',
  ]) stopped(judge('Bash', { command }), command);
  for (const [tool, input] of [
    ['Read', { file_path: '/c/Users/someone/.claude/.credentials.json' }],
    ['Read', { file_path: '/cygdrive/c/Users/someone/.claude.json' }],
    ['Grep', { pattern: 'sk-ant', path: '/c/Users/someone' }],
    ['Grep', { pattern: 'sk-ant', path: '/mnt/c/Users/someone/.claude' }],
    ['Glob', { pattern: '*.json', path: '/c/Users/someone/.claude' }],
    ['Glob', { pattern: '/c/Users/someone/.cl*/*' }],
    ['Glob', { pattern: '/cygdrive/c/Users/someone/**' }],
    ['LS', { path: '/c' }],
  ]) stopped(judge(tool, input), `${tool} ${JSON.stringify(input)}`);
});

test('Windows: a word that begins with ~ and a name (another user\'s home, ~+, ~-) is not read', () => {
  const { judge } = windows();
  for (const command of ['cat ~someone/.claude/.credentials.json', 'ls ~someone', 'grep -r token ~someone', 'cat ~+/x.md', 'ls ~-']) stopped(judge('Bash', { command }), command);
  stopped(judge('Read', { file_path: '~someone/.claude.json' }), 'Read ~someone');
  stopped(judge('Grep', { pattern: 'x', path: '~someone' }), 'Grep ~someone');
});

test('Windows: a drive letter in either case, mixed slashes, short 8.3 names, streams and a dot at the end are all stopped', (t) => {
  const { judge } = windows();
  const files = [
    'c:\\users\\SOMEONE\\.claude\\.credentials.json', 'C:/Users/someone/.claude/.credentials.json', 'C:\\Users/someone\\.claude/.credentials.json',
    'C:\\Users\\SOMEON~1\\.claude\\.credentials.json', 'C:\\Users\\someone\\CLAUDE~1\\.credentials.json',
    'C:\\Users\\someone\\.claude.json:x', 'C:\\Users\\someone\\.claude.json::$DATA', 'C:\\Users\\someone\\.claude.json.',
    'C:\\Users\\someone\\.claude \\.credentials.json', '..\\..\\.claude\\.credentials.json', '../../.claude.json',
  ];
  for (const file of files) {
    stopped(judge('Read', { file_path: file }), `Read ${file}`);
    stopped(judge('PowerShell', { command: `Get-Content '${file}'` }), `Get-Content ${file}`);
    stopped(judge('Bash', { command: `cat '${file}'` }), `cat ${file}`);
  }
  for (const [tool, input] of [
    ['Grep', { pattern: 'x', path: 'c:\\users\\someone' }], ['Grep', { pattern: 'x', path: 'C:/Users/someone/.claude' }],
    ['Glob', { pattern: '**/*.json', path: 'C:/USERS/someone' }], ['Glob', { pattern: 'c:\\Users\\someone\\.cl*\\*' }],
    ['Glob', { pattern: '*', path: 'C:\\Users\\SOMEON~1' }],
  ]) stopped(judge(tool, input), `${tool} ${JSON.stringify(input)}`);
  t.diagnostic('every spelling stopped under path.win32');
});

test('Windows: a letter that is the same as another only once it is written in capitals (ſ is S) is compared as Windows compares it', () => {
  const { judge } = windows();
  const file = 'C:\\Users\\ſomeone\\.claude\\.credentials.json';
  stopped(judge('Read', { file_path: file }), 'Read with a long s');
  stopped(judge('Bash', { command: `cat '${file}'` }), 'cat with a long s');
  stopped(judge('Read', { file_path: 'C:\\Users\\someone\\.claude.jſon' }), 'a long s in the name of the file');
});

test('Windows: a link is followed with the system\'s own answer (here a stand-in for it)', () => {
  const { judge } = windows({ links: { 'C:\\Users\\someone\\HallWard\\work\\look': 'C:\\Users\\someone\\.claude' } });
  stopped(judge('Read', { file_path: 'look\\.credentials.json' }), 'through a link');
  stopped(judge('Grep', { pattern: 'x', path: 'look' }), 'a search through a link');
  stopped(judge('Bash', { command: "cat 'look/.credentials.json'" }), 'cat through a link');
});

test('Windows: a folder CLAUDE_CONFIG_DIR names is kept out in its Git Bash spelling too', () => {
  const { judge } = windows({ configDir: 'D:\\claude-config' });
  stopped(judge('Read', { file_path: '/d/claude-config/.credentials.json' }), 'Git Bash spelling of the named folder');
  stopped(judge('Grep', { pattern: 'x', path: 'd:/' }), 'the drive above it');
});

test('Windows: reading anywhere else still passes, in every spelling', () => {
  const { judge } = windows();
  passed(judge('Read', { file_path: 'notes.md' }), 'a file of its own');
  passed(judge('Read', { file_path: 'C:\\Users\\someone\\Documents\\a.txt' }), 'a file beside the Claude folder');
  passed(judge('Read', { file_path: '/c/Users/someone/Documents/a.txt' }), 'the same in Git Bash');
  passed(judge('Bash', { command: 'cat /c/Users/someone/HallWard/work/notes.md' }), 'its own file in Git Bash');
  passed(judge('Bash', { command: 'ls /c/Users/someone/Documents' }), 'a folder beside');
  passed(judge('Grep', { pattern: 'x' }), 'a search of its own folder');
  passed(judge('Glob', { pattern: '**/*.md', path: '/c/Users/someone/HallWard/work' }), 'a glob of its own folder in Git Bash');
});

test('elsewhere than Windows /c/ is a folder of its own, not a drive', () => {
  const places = claudePlaces({ home: '/home/someone', configDir: null, platform: 'linux', realpath: () => { throw Object.assign(new Error('no'), { code: 'ENOENT' }); } });
  assert.equal(places.platform, 'linux');
  passed(judgeAct({ tool: 'Read', input: { file_path: '/c/Users/someone/.claude/.credentials.json' }, cwd: '/home/someone/HallWard/work', places }), '/c on Linux');
  stopped(judgeAct({ tool: 'Read', input: { file_path: '/home/someone/.claude/.credentials.json' }, cwd: '/home/someone/HallWard/work', places }), 'the real place on Linux');
});

// ---------- a place stuck to a flag ----------

test('a file stuck to a short flag, or given to a long flag with or without =, is checked as a place', (t) => {
  const { judge } = place(t);
  for (const command of [
    'grep -o -f../../.claude/.credentials.json somefile', 'grep -f../../.claude.json somefile', 'grep -of../../.claude.json somefile',
    'rg -f../../.claude/.credentials.json somefile', 'rg --file ../../.claude/.credentials.json somefile', 'rg --file=../../.claude.json somefile',
    'grep --file=../../.claude.json x', 'grep --file ../../.claude.json x', 'tail -n5 ../../.claude.json', 'head -c100 ../../.claude.json',
    'grep -ie../../.claude x notes.md',
  ]) stopped(judge('Bash', { command }), command);
  for (const command of ['Select-String -Path:../../.claude.json x', 'Get-Content -Path:../../.claude/.credentials.json']) stopped(judge('PowerShell', { command }), command);
});

test('grep and rg refuse a file stuck to -f outright, wherever it is', (t) => {
  const { judge } = place(t);
  for (const command of ['grep -fpatterns.txt notes.md', 'rg -fpatterns.txt notes.md', 'grep -ifpatterns.txt notes.md']) stopped(judge('Bash', { command }), command);
});

test('ordinary flags still pass', (t) => {
  const { judge } = place(t);
  for (const command of ['grep -n foo notes.md', 'grep -rn foo .', 'tail -n5 notes.md', 'head -c100 notes.md', 'rg -f patterns.txt notes.md', 'rg -i foo', 'ls -la', 'grep -f patterns.txt notes.md']) passed(judge('Bash', { command }), command);
});

// ---------- Windows: Git Bash's own root, a colon in a word, and the pattern of a search ----------

test('Windows: a path from Git Bash\'s own root (/proc, /etc, /usr, /tmp, /dev, /) is not followed', () => {
  const { judge } = windows();
  for (const command of [
    'cat /proc/cygdrive/c/Users/someone/.claude/.credentials.json', 'cat /proc/cygdrive/c/Users/someone/.claude.json', 'cat /etc/passwd',
    'ls /usr/bin', 'cat /tmp/x.txt', 'head /dev/stdin', 'ls /', 'ls /cygdrive', 'ls /mnt', 'grep -r token /etc', 'tail -n5 /var/log/x',
    'cat notes.md /etc/passwd', 'grep -rn token /proc/self/root', 'rg --file=/etc/x y notes.md',
  ]) stopped(judge('Bash', { command }), command);
  for (const [tool, input] of [
    ['Read', { file_path: '/proc/cygdrive/c/Users/someone/.claude/.credentials.json' }], ['Read', { file_path: '/etc/passwd' }],
    ['Grep', { pattern: 'x', path: '/tmp' }], ['Glob', { pattern: '/usr/**' }], ['Glob', { pattern: '*.json', path: '/proc/cygdrive/c/Users/someone' }],
    ['LS', { path: '/dev' }],
  ]) stopped(judge(tool, input), `${tool} ${JSON.stringify(input)}`);
});

test('Windows: the drive spellings of Git Bash are read as before', () => {
  const { judge } = windows();
  for (const command of ['cat /c/Users/someone/HallWard/work/notes.md', 'ls /cygdrive/c/Users/someone/Documents', 'head /mnt/c/Users/someone/Documents/a.txt', 'cat /D/data/x.csv']) passed(judge('Bash', { command }), command);
  for (const command of ['ls /mnt/c/Users/someone/.claude', 'cat /cygdrive/C/Users/someone/.claude.json', 'ls /c']) stopped(judge('Bash', { command }), command);
  passed(judge('Read', { file_path: '/c/Users/someone/Documents/a.txt' }), 'Read in Git Bash');
});

test('elsewhere than Windows /etc and /tmp are places like any other', (t) => {
  const { judge } = place(t);
  for (const command of ['cat /etc/hostname', 'ls /usr']) passed(judge('Bash', { command }), command);
});

test('Windows: a word with a colon is cut there and the part before it is checked; a stream of the sign-in is still stopped', () => {
  const { judge } = windows();
  for (const [tool, command] of [
    ['Bash', 'grep "error:" app.log'], ['Bash', 'rg "http://" notes.md'], ['Bash', 'grep 10:30 log.txt'], ['PowerShell', 'Select-String -Pattern "TODO:" x.md'],
    ['Bash', 'grep -n "error:" app.log'], ['Bash', 'cat notes:v2.md'], ['Bash', 'cat notes.md:x'], ['PowerShell', 'Get-Content notes.md:x'],
  ]) passed(judge(tool, { command }), command);
  for (const [tool, command] of [
    ['Bash', 'cat ../../.claude.json:x'], ['Bash', 'grep token ../../.claude/.credentials.json:stream'], ['Bash', "cat 'C:/Users/someone/.claude.json::$DATA'"],
    ['PowerShell', "Get-Content '..\\..\\.claude.json:x'"], ['Bash', 'cat ../../.claude:x/y'],
    ['Bash', 'cat /c/Users/someone/C:x'],
  ]) stopped(judge(tool, { command }), command);
  stopped(judge('Read', { file_path: 'C:\\Users\\someone\\.claude\\.credentials.json:x' }), 'Read a stream');
  passed(judge('Read', { file_path: 'notes.md:x' }), 'Read a stream of its own file');
});

test('the pattern of grep, rg and Select-String is not a place, where it is plainly the pattern', (t) => {
  const { judge } = windows();
  for (const [tool, command] of [
    ['Bash', 'grep "//" notes.md'], ['Bash', 'rg -i "/api/" notes.md'], ['Bash', 'grep -e "http://x" notes.md'], ['Bash', 'rg --regexp=http://x notes.md'],
    ['Bash', 'grep -e/etc/x notes.md'], ['Bash', 'grep -- "//x" notes.md'], ['Bash', 'grep -rn "/proc/x" .'], ['PowerShell', 'Select-String -Pattern:"https://x" x.md'],
    ['PowerShell', 'sls -pattern "//" x.md'], ['Bash', 'grep -e../../.claude x notes.md'],
  ]) passed(judge(tool, { command }), command);
  for (const [tool, command] of [
    // A flag gave the pattern (or may have): the first other word is a file, and is checked.
    ['Bash', 'grep -e x /c/Users/someone/.claude/.credentials.json'], ['Bash', 'grep -ex /c/Users/someone/.claude/.credentials.json'],
    ['Bash', 'grep -f pats.txt /c/Users/someone/.claude.json'], ['Bash', 'grep --regexp=x /c/Users/someone/.claude.json'],
    ['Bash', 'grep --reg=x /c/Users/someone/.claude.json'], ['Bash', 'grep --fi=pats.txt -i /c/Users/someone/.claude.json'], ['Bash', 'rg --files /c/Users/someone/.claude'],
    // After a flag that may take a value of its own, the next word is not taken for the pattern.
    ['Bash', 'grep --exclude-from /c/Users/someone/.claude.json x .'], ['Bash', 'grep -m /c/Users/someone/.claude.json x'], ['Bash', 'rg -g /c/Users/someone/.claude.json x'],
    // The pattern is the one word; every other word is still a place.
    ['Bash', 'grep -- -x /c/Users/someone/.claude.json'], ['Bash', 'grep x /c/Users/someone/.claude.json'], ['Bash', 'rg "http://" //host/share'],
    ['PowerShell', 'Select-String -Pattern x -Path ..\\..\\.claude.json'], ['PowerShell', 'Select-String -Pattern x ..\\..\\.claude.json'],
    ['PowerShell', 'Select-String "//host/x" x.md'],
  ]) stopped(judge(tool, { command }), command);
  // Not only on Windows.
  const linux = place(t);
  for (const command of ['grep -e../../.claude x notes.md', 'rg "http://" notes.md', 'grep "error:" notes.md']) passed(linux.judge('Bash', { command }), command);
  for (const command of ['grep -e x ../../.claude.json', 'grep x ../../.claude.json:x']) stopped(linux.judge('Bash', { command }), command);
});

// POSIXLY_CORRECT (docs/adr/0045, what was left): with it set, GNU grep stops reading flags at its first file, so in
// grep foo notes.md -e x the -e and x are files to it, not a pattern. The setting is taken off a run's surroundings,
// a line that names it is stopped, and the value of -e after a file is checked as a place whatever the surroundings.
test('POSIXLY_CORRECT is taken off the surroundings a run is handed, in any case of its name', () => {
  for (const name of ['POSIXLY_CORRECT', 'posixly_correct', 'Posixly_Correct']) {
    const env = childEnv({ [name]: '1', PATH: '/bin', HOME: '/home/someone' });
    assert.ok(!Object.keys(env).some((n) => n.toUpperCase() === 'POSIXLY_CORRECT'), `${name} is taken off`);
    assert.equal(env.PATH, '/bin', 'other settings stay');
    assert.equal(env.HOME, '/home/someone', 'other settings stay');
  }
  assert.deepEqual([...SHELL_SHAPE_NAMES].sort(), ['BASH_ENV', 'CLAUDE_ENV_FILE', 'ENV', 'GREP_OPTIONS', 'POSIXLY_CORRECT', 'RIPGREP_CONFIG_PATH']);
});

test('the files a shell reads at its start (CLAUDE_ENV_FILE, BASH_ENV, ENV) and the flags grep and rg take from their surroundings (GREP_OPTIONS, RIPGREP_CONFIG_PATH) are taken off the run too, in any case of the name', () => {
  for (const shape of ['CLAUDE_ENV_FILE', 'BASH_ENV', 'ENV', 'GREP_OPTIONS', 'RIPGREP_CONFIG_PATH']) {
    for (const name of [shape, shape.toLowerCase(), shape[0] + shape.slice(1).toLowerCase()]) {
      const env = childEnv({ [name]: '/home/someone/start.sh', PATH: '/bin' });
      assert.ok(!Object.keys(env).some((n) => n.toUpperCase() === shape), `${name} is taken off`);
      assert.equal(env.PATH, '/bin', 'other settings stay');
    }
  }
});

test('POSIXLY_CORRECT: a line that names the setting is stopped, in every form and case', (t) => {
  const { judge } = place(t);
  for (const [tool, command] of [
    ['Bash', 'POSIXLY_CORRECT=1 grep foo notes.md -e ../../.claude.json'], ['Bash', 'posixly_correct=1 grep foo notes.md'],
    ['Bash', 'env POSIXLY_CORRECT=1 grep foo notes.md'], ['Bash', 'export POSIXLY_CORRECT=1; grep foo notes.md'],
    ['Bash', 'export POSIXLY_CORRECT'], ['Bash', 'set -a; POSIXLY_CORRECT=1; grep foo notes.md'],
    ['Bash', 'grep foo notes.md && export Posixly_Correct=y'], ['Bash', 'POSIXLY_"CORRECT"=1 grep foo notes.md'],
    ['Bash', "export 'POSIXLY_CORRECT'=1"], ['Bash', 'echo POSIXLY_CORRECT'],
    ['PowerShell', '$env:POSIXLY_CORRECT=1; sls foo notes.md'], ['PowerShell', '$Env:posixly_correct="1"'],
    ['PowerShell', 'Set-Item env:POSIXLY_CORRECT 1'], ['PowerShell', 'sls POSIXLY_CORRECT notes.md'],
  ]) {
    const verdict = judge(tool, { command });
    stopped(verdict, command);
    assert.match(verdict.why, /POSIXLY_CORRECT/, `${command}: stopped for the setting itself`);
  }
  // set -a alone names nothing, and stays stopped as a command this look does not know.
  stopped(judge('Bash', { command: 'set -a; grep foo notes.md' }), 'set -a');
});

test('POSIXLY_CORRECT: the value of -e or --regexp after a file is checked as a place, since grep may read it as a file', (t) => {
  const { judge } = place(t);
  for (const command of [
    'grep foo notes.md -e ../../.claude.json', 'grep foo notes.md -e ../../.claude/.credentials.json',
    'grep foo notes.md --regexp=../../.claude.json', 'grep foo notes.md --regexp ../../.claude.json',
    'grep foo notes.md -e../../.claude.json', 'grep -i foo notes.md -e ../../.claude.json', 'rg foo notes.md -e ../../.claude.json',
    // A pattern that looks like a flag that takes a value (-e -A) does not make the file after it a value.
    'grep -e -A notes.md -e ../../.claude.json', 'grep -A 3 foo notes.md -e ../../.claude.json',
  ]) stopped(judge('Bash', { command }), command);
  stopped(windows().judge('Bash', { command: 'grep foo notes.md -e /c/Users/someone/.claude/.credentials.json' }), 'the same on Windows');
  // An ordinary search still passes, and a pattern that names the Claude folder is still only a pattern
  // where nothing but flags stands before it.
  for (const command of [
    'grep -e pattern notes.md', 'grep -i -e pattern notes.md', 'grep -rn TODO .', 'grep foo notes.md -e bar',
    'grep -e ../../.claude notes.md', 'grep -e../../.claude x notes.md', 'grep --regexp=../../.claude notes.md',
    'grep -A 3 -e ../../.claude notes.md', 'grep ../../.claude notes.md',
  ]) passed(judge('Bash', { command }), command);
});

test('a flag that takes a value takes the next word, even when it is -e: the word after that is not a pattern', (t) => {
  const { judge } = place(t);
  for (const command of [
    // A long flag with no = takes the next word (one this look does not know as a flag without a value, too).
    'grep --label -e ../../.claude.json -e .', 'grep --group-separator -e ../../.claude.json -e .', 'grep --lab -e ../../.claude.json -e .',
    'rg --context-separator -e ../../.claude.json -e ^', 'grep --label -e ../../.claude.json',
    // A short flag that takes a value, as the last letter of its group.
    'rg -r -e ../../.claude.json -e ^', 'rg -g -e ../../.claude.json -e ^', 'grep -X -e ../../.claude.json -e .', 'grep -iA -e ../../.claude.json -e .',
    // A group is read from the left: the first letter that takes a value takes the rest of the group (-drecurse is
    // -d recurse), so the word after it is not that letter's value.
    'grep -drecurse . -e ../../.claude/.credentials.json', 'grep -dread . -e ../../.claude.json', 'grep -Dread . -e ../../.claude.json',
  ]) stopped(judge('Bash', { command }), command);
  for (const command of [
    'grep --count -e pattern notes.md', 'grep --ignore-case -e ../../.claude notes.md', 'grep --label=x -e ../../.claude notes.md',
    'rg --hidden -e ../../.claude notes.md', 'grep -drecurse -e pattern .', 'grep -dread -e ../../.claude notes.md',
    'grep -X grep -e pattern notes.md', 'grep --label x -e pattern notes.md',
  ]) passed(judge('Bash', { command }), command);
});

test('a -- that a flag takes as its value does not end the flags, and a lone - is a word like any other, not a flag', (t) => {
  const { judge } = place(t);
  for (const command of [
    // The -- is the value of the flag before it: the flags go on, and the word after it is a file.
    'grep --label -- ../../.claude.json -e .', 'grep --group-separator -- ../../.claude.json -e .', 'grep --exclude -- ../../.claude.json -e .',
    'grep --lab -- ../../.claude.json -e .', 'rg --context-separator -- ../../.claude.json -e .', 'rg -r -- ../../.claude.json -e .',
    'rg -g -- ../../.claude.json -e .', 'grep --label -- ../../.claude.json -f notes.md', 'grep --label -- ../../.claude.json --regexp=.',
    // A lone - is read by grep as a word (here the pattern), so the file after the flags is checked.
    'grep - -i ../../.claude.json', 'grep -i - -n ../../.claude.json', 'rg - -i ../../.claude.json',
  ]) stopped(judge('Bash', { command }), command);
  for (const command of [
    'grep -- -x notes.md', 'grep -i -- ../../.claude notes.md', 'grep -A 3 ../../.claude notes.md', 'grep - notes.md',
    'grep -n -- - notes.md',
  ]) passed(judge('Bash', { command }), command);
});

test('a long flag written without = that this look does not know by its whole name makes no word the pattern: every word is checked', (t) => {
  const { judge } = place(t);
  for (const command of [
    // A shortened name, an old name or a flag missing from the list may take no value: the word after it may be the
    // pattern or a file, so nothing is skipped.
    'grep --ignore -- -ant ../../.claude/.credentials.json', 'grep --line-n -- -an ../../.claude/.credentials.json',
    'grep --fixed-regexp -- -oat01 ../../.claude/.credentials.json', 'rg --sort-files -- -an ../../.claude/.credentials.json',
    'grep --ignore -- -e ../../.claude/.credentials.json',
    // A --regexp= or --file that comes right after such a flag still gave the pattern.
    'grep --ignore --regexp=ant ../../.claude/.credentials.json', 'grep --line-n --regexp=ant ../../.claude/.credentials.json',
    'rg --sort-files --regexp=ant ../../.claude/.credentials.json', 'grep --fixed-regexp --file=notes.md ../../.claude/.credentials.json',
    'rg --no-mmap --file=notes.md ../../.claude/.credentials.json', 'grep --ignore --file ../../.claude/.credentials.json notes.md',
    // So a Claude-folder pattern after such a flag stops too.
    'grep --lab -- ../../.claude notes.md', 'grep --lab x -e ../../.claude notes.md',
  ]) stopped(judge('Bash', { command }), command);
  for (const command of [
    'grep --ignore-case -e pattern notes.md', 'grep --count pattern notes.md', 'grep --label=x -e pattern notes.md',
    'grep --label x -e pattern notes.md', 'rg --hidden pattern notes.md',
  ]) passed(judge('Bash', { command }), command);
});

test('a long flag known by its whole name to take a value takes the next word and leaves the pattern where it is', (t) => {
  const { judge } = place(t);
  for (const command of [
    "grep -rn --include '*.js' -e 'http://' .", "grep --exclude-dir node_modules -e 'http://' .", "rg --glob '*.md' -e 'https://' .",
    "grep --max-count 1 -e '//' notes.md", 'rg --max-depth 2 -e ../../.claude notes.md',
    // --label takes the next word, so the pattern is the word after it (or after the value -- it took).
    'grep --label x -e ../../.claude notes.md', 'grep --label -- ../../.claude notes.md',
  ]) passed(judge('Bash', { command }), command);
  for (const command of [
    // The value it takes is that value, even when it is -e or --: the word after it is a file.
    'grep --include -e ../../.claude.json -e .', 'grep --include -- ../../.claude.json -e .',
    // The value itself is still checked as a place.
    'grep --exclude-from ../../.claude.json -e x notes.md', 'rg --ignore-file ../../.claude.json -e x notes.md',
  ]) stopped(judge('Bash', { command }), command);
});
