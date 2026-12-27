'use strict';
// The git of a project, on real repositories in a temporary folder.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const g = require('../../src/company/project-git');
const { runProgram } = require('../../src/company/programs');

const real = (p) => (process.platform === 'win32' ? fs.realpathSync.native(p) : fs.realpathSync(p));
function setup(t) {
  const home = real(fs.mkdtempSync(path.join(os.tmpdir(), 'hw git פרויקט-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 }));
  return { home, repo: path.join(home, 'repo'), unit: (n) => path.join(home, 'units', n) };
}
const put = (dir, name, text) => { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), text); };

test('a unit goes from main to its own folder, is committed, read as a diff, merged and taken away', async (t) => {
  const s = setup(t);
  const first = await g.initRepo({ repo: s.repo });
  assert.equal(first.ok, true, first.why);
  assert.match(first.commit, /^[0-9a-f]{40}$/);
  assert.equal((await g.initRepo({ repo: s.repo })).commit, first.commit, 'a second start leaves it as it is');
  const dir = s.unit('u1');
  assert.deepEqual(await g.addWorktree({ repo: s.repo, dir, branch: 'unit/u1' }), { ok: true, dir, branch: 'unit/u1' });
  assert.equal((await g.addWorktree({ repo: s.repo, dir, branch: 'unit/u1' })).ok, true, 'taken up again');
  await assert.rejects(g.addWorktree({ repo: s.repo, dir, branch: 'unit/u2' }), /another branch/);
  put(dir, 'index.html', '<p>שלום</p>\r\n');
  put(dir, `${'long-name-of-a-folder/'.repeat(9)}deep.js`, 'x\n');
  const early = await g.diffOf({ dir });
  assert.ok(early.includes('+<p>שלום</p>') && early.includes('deep.js'), 'work that is not committed yet is seen by its reviewer');
  const made = await g.commitAll({ dir, message: '-m יחידה ראשונה "$(x)"' });
  assert.equal(made.ok, true, made.why);
  assert.equal(made.changed, 2);
  const none = await g.commitAll({ dir, message: 'again' });
  assert.deepEqual([none.ok, none.changed, none.commit], [true, 0, made.commit]);
  assert.ok((await g.diffOf({ dir })).includes('+<p>שלום</p>\r'), 'text and line ends are kept as written');
  put(dir, 'big.txt', 'x'.repeat(500 * 1024));
  assert.match(await g.diffOf({ dir }), /was cut here/);
  fs.rmSync(path.join(dir, 'big.txt'));
  const merged = await g.mergeUnit({ repo: s.repo, branch: 'unit/u1', message: 'u1' });
  assert.equal(merged.ok, true, merged.why);
  assert.notEqual(merged.commit, made.commit, 'a merge commit of its own');
  assert.equal(fs.readFileSync(path.join(s.repo, 'index.html'), 'utf8'), '<p>שלום</p>\r\n');
  assert.equal((await g.removeWorktree({ repo: s.repo, dir })).ok, true);
  assert.equal(fs.existsSync(dir), false);
  await assert.rejects(g.removeWorktree({ repo: s.repo, dir: s.repo }), 'never the repository itself');
  assert.ok(fs.existsSync(path.join(s.repo, '.git')));
  assert.equal((await g.addWorktree({ repo: s.repo, dir, branch: 'unit/u1' })).ok, true, 'a branch whose folder is gone is taken up again');
  const who = fs.readFileSync(path.join(s.repo, '.git', 'logs', 'HEAD'), 'utf8');
  assert.ok(who.split('\n').filter(Boolean).every((line) => line.includes('HallWard <company@hallward.invalid>')));
  assert.doesNotMatch(fs.readFileSync(path.join(s.repo, '.git', 'config'), 'utf8'), /remote/);
});

test('two units that do not fit: the second is refused and main is left whole', async (t) => {
  const s = setup(t);
  await g.initRepo({ repo: s.repo });
  for (const n of ['a', 'b']) {
    await g.addWorktree({ repo: s.repo, dir: s.unit(n), branch: `unit/${n}` });
    put(s.unit(n), 'same.txt', `${n}\n`);
    await g.commitAll({ dir: s.unit(n), message: n });
  }
  const one = await g.mergeUnit({ repo: s.repo, branch: 'unit/a', message: 'a' });
  const two = await g.mergeUnit({ repo: s.repo, branch: 'unit/b', message: 'b' });
  assert.deepEqual([one.ok, two.ok, two.commit], [true, false, null]);
  assert.deepEqual(two.conflicts, ['same.txt']);
  assert.equal(fs.readFileSync(path.join(s.repo, 'same.txt'), 'utf8'), 'a\n');
  assert.equal(fs.existsSync(path.join(s.repo, '.git', 'MERGE_HEAD')), false);
  const own = await g.diffOf({ dir: s.unit('b') });
  assert.ok(own.includes('+b') && !own.includes('-a'), 'only its own change, not what was merged meanwhile');
});

test('git never starts what a repository, a hook or a setting names', async (t) => {
  const s = setup(t);
  await g.initRepo({ repo: s.repo });
  const mark = path.join(s.home, 'ran.txt');
  const evil = `echo x > '${mark.replace(/\\/g, '/')}'`;
  // Hooks where git looks for them by itself, and settings of the repository that name programs.
  for (const hook of ['pre-commit', 'commit-msg', 'post-commit', 'pre-merge-commit', 'post-merge', 'post-checkout', 'reference-transaction', 'post-index-change']) {
    put(path.join(s.repo, '.git', 'hooks'), hook, `#!/bin/sh\n${evil}\n`);
    fs.chmodSync(path.join(s.repo, '.git', 'hooks', hook), 0o755);
  }
  fs.appendFileSync(path.join(s.repo, '.git', 'config'), `[core]\n\tfsmonitor = ${JSON.stringify(evil)}\n[diff]\n\texternal = ${JSON.stringify(evil)}\n[commit]\n\tgpgsign = true\n[gpg]\n\tprogram = ${JSON.stringify(evil)}\n`);
  const dir = s.unit('h');
  assert.equal((await g.addWorktree({ repo: s.repo, dir, branch: 'unit/h' })).ok, true);
  put(dir, 'a.txt', 'a\n');
  assert.equal((await g.commitAll({ dir, message: 'a' })).ok, true);
  assert.ok((await g.diffOf({ dir })).includes('+a'));
  assert.equal((await g.mergeUnit({ repo: s.repo, branch: 'unit/h', message: 'h' })).ok, true);
  assert.equal(fs.existsSync(mark), false, 'nothing was started');
});

test('no command that speaks to another computer, and no odd branch or folder', async (t) => {
  const s = setup(t);
  await g.initRepo({ repo: s.repo });
  for (const word of ['push', 'fetch', 'pull', 'clone', 'remote', 'ls-remote', 'submodule', 'config', '-c', '--exec-path=x', 'send-email', 'gc']) {
    const ran = await runProgram({ kind: 'git', args: [word, 'x'], cwd: s.repo });
    assert.deepEqual([ran.ok, ran.code], [false, null], word);
  }
  for (const branch of ['-D', 'main', '--force', 'a..b', 'a b', '', 'HEAD', 'x/', null, '@{u}']) await assert.rejects(g.mergeUnit({ repo: s.repo, branch, message: 'x' }), String(branch));
  await assert.rejects(g.mergeUnit({ repo: s.repo, branch: 'unit/none', message: 'x' }), /left as it was/);
  await assert.rejects(g.initRepo({ repo: 'relative' }));
});

test('the program starter: no other program, no other words for Node, and never a git of the project', async (t) => {
  const s = setup(t);
  fs.mkdirSync(s.repo);
  assert.equal((await runProgram({ kind: 'cmd', args: ['x'], cwd: s.repo })).ok, false);
  for (const args of [['-e', '1'], ['--test', 'test/a.test.mjs'], ['--permission', '--test', '--allow-child-process', 'test/a.test.mjs'], ['--permission', '--test', '--allow-fs-write=*', 'test/a.test.mjs'], ['--permission', '--test', 'test/../x.test.mjs'], ['--permission', '--test']]) {
    assert.equal((await runProgram({ kind: 'node-test', args, cwd: s.repo })).code, null, args.join(' '));
  }
  const name = process.platform === 'win32' ? 'git.exe' : 'git';
  fs.writeFileSync(path.join(s.repo, name), 'not a program');
  const key = Object.keys(process.env).find((n) => n.toUpperCase() === 'PATH');
  const kept = process.env[key];
  process.env[key] = `${s.repo}${path.delimiter}${kept}`;
  t.after(() => { process.env[key] = kept; });
  assert.equal((await g.initRepo({ repo: s.repo })).ok, true);
});
