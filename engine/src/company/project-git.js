'use strict';
// The git of a project, as the engine uses it (docs/adr/0053): one repository on this computer, a branch
// and a folder (a worktree) for each unit, and main, which holds accepted work only. An agent never
// runs git. No remote is ever added, and there is no function here, nor a command that programs.js would
// let through, that speaks to another computer. Every setting that could make git start something is
// switched off in programs.js, for every command.
//
// What goes wrong rejects, so that a caller cannot go on as if it had worked. One thing is an answer and
// not a fault: a unit that does not fit main, { ok: false, why, conflicts }. Whoever merges must look at `ok`.

const fs = require('node:fs');
const path = require('node:path');
const { runProgram } = require('./programs');

const MOST_DIFF = 400 * 1024;
const git = (cwd, args, more = {}) => runProgram({ kind: 'git', args, cwd, limitMs: 120000, ...more });
const failed = (ran, what) => { throw new Error(`${what}: ${(ran.err.trim() || ran.why || 'git said nothing').slice(0, 400)}`); };
const mustBeFolders = (...folders) => { if (!folders.every((f) => typeof f === 'string' && path.isAbsolute(f))) throw new Error('a folder is given as a whole path'); };
const mustBeBranch = (branch) => { if (!(typeof branch === 'string' && /^[A-Za-z0-9][A-Za-z0-9_/-]{0,99}$/.test(branch) && !branch.includes('//') && !branch.endsWith('/') && !['main', 'head'].includes(branch.toLowerCase()))) throw new Error('a branch is a short plain name, and never main'); };
// Long words are cut: Windows cuts a command line at about 32,000 characters.
const wordsOf = (message) => `--message=${String(message || '').replace(/\0/g, '').trim().slice(0, 4000) || 'HallWard'}`;

async function headOf(dir) {
  const ran = await git(dir, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']);
  return ran.ok ? ran.out.trim() : null;
}

// A new repository with an empty first commit on main. One that is already there is left as it is.
async function initRepo({ repo }) {
  mustBeFolders(repo);
  fs.mkdirSync(repo, { recursive: true });
  if (!fs.existsSync(path.join(repo, '.git'))) {
    const made = await git(repo, ['init', '--quiet', '--initial-branch=main', '--template=']);
    if (!made.ok) return failed(made, 'the repository could not be made');
  }
  const there = await headOf(repo);
  if (there) return { ok: true, commit: there };
  const first = await git(repo, ['commit', '--quiet', '--allow-empty', '--no-verify', wordsOf('The project begins')]);
  if (!first.ok) return failed(first, 'the first commit could not be made');
  return { ok: true, commit: await headOf(repo) };
}

// A folder for one unit, on its own branch from main. A folder that is already there on that branch is taken
// up again, and so is a branch whose folder is gone, so that work stopped in the middle can go on.
async function addWorktree({ repo, dir, branch }) {
  mustBeFolders(repo, dir);
  mustBeBranch(branch);
  const avoid = [repo, dir];
  if (fs.existsSync(path.join(dir, '.git'))) {
    const on = await git(dir, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { avoid });
    if (!on.ok || on.out.trim() !== branch) throw new Error('the folder of the unit is taken by another branch');
    return { ok: true, dir, branch };
  }
  await git(repo, ['worktree', 'prune'], { avoid });
  const known = await git(repo, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`], { avoid });
  const made = await git(repo, known.ok ? ['worktree', 'add', '--quiet', dir, branch] : ['worktree', 'add', '--quiet', '--no-track', '-b', branch, dir, 'main'], { avoid });
  return made.ok ? { ok: true, dir, branch } : failed(made, 'the folder of the unit could not be made');
}

// Everything in the folder as one commit: { ok, commit, changed, files }. `changed` is how many files; with 0 no commit is made.
async function commitAll({ dir, message }) {
  mustBeFolders(dir);
  const added = await git(dir, ['add', '--all', '--', '.']);
  if (!added.ok) return failed(added, 'the work could not be added');
  const list = await git(dir, ['diff', '--cached', '--name-only', '-z', '--no-ext-diff', '--no-textconv', '--no-renames']);
  if (!list.ok) return failed(list, 'what changed could not be read');
  const files = list.out.split('\0').filter(Boolean);
  if (files.length) {
    const made = await git(dir, ['commit', '--quiet', '--no-verify', wordsOf(message)]);
    if (!made.ok) return failed(made, 'the commit could not be made');
  }
  return { ok: true, commit: await headOf(dir), changed: files.length, files };
}

// A unit's branch into main, always as a commit of its own. When they do not fit together main is left as it was.
async function mergeUnit({ repo, branch, message }) {
  mustBeFolders(repo);
  mustBeBranch(branch);
  const on = await git(repo, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
  if (!on.ok || on.out.trim() !== 'main') throw new Error('the repository does not stand on main');
  const before = await headOf(repo);
  const ran = await git(repo, ['merge', '--no-ff', '--no-stat', '--no-edit', '--no-verify', '--quiet', wordsOf(message), `refs/heads/${branch}`]);
  if (ran.ok) return { ok: true, commit: await headOf(repo) };
  const clash = await git(repo, ['diff', '--name-only', '--diff-filter=U', '-z', '--no-ext-diff', '--no-textconv']);
  await git(repo, ['merge', '--abort']);
  const left = await git(repo, ['rev-parse', '--verify', '--quiet', 'MERGE_HEAD']);
  const clean = !left.ok && (await headOf(repo)) === before;
  const conflicts = clash.out.split('\0').filter(Boolean);
  if (!clean) throw new Error('the merge failed and could not be undone');
  if (!conflicts.length) return failed(ran, 'the unit could not be merged; main was left as it was');
  return { ok: false, commit: null, why: `the unit does not fit main, which was left as it was: ${conflicts.join(', ').slice(0, 400)}`, conflicts };
}

// Everything that is different in the unit's folder from where it left main, as text: its commits and what is not
// committed yet, new files too. What was merged into main meanwhile is not in it. A long one is cut, and says so.
async function diffOf({ dir }) {
  mustBeFolders(dir);
  // New files are seen only once they are listed for a commit; commitAll lists them all anyway.
  const added = await git(dir, ['add', '--all', '--', '.']);
  if (!added.ok) return failed(added, 'the work could not be listed');
  const ran = await git(dir, ['diff', '--cached', '--merge-base', '--no-ext-diff', '--no-textconv', '--no-color', '--no-renames', 'main', '--'], { maxBytes: MOST_DIFF });
  if (!ran.ok) return failed(ran, 'the changes could not be read');
  return ran.truncated ? `${ran.out}\n[The change is longer than this and was cut here.]\n` : ran.out;
}

// Takes a unit's folder away; its branch stays in the repository. Only a folder git itself knows as a
// worktree of this repository, and never the repository.
async function removeWorktree({ repo, dir }) {
  mustBeFolders(repo, dir);
  const avoid = [repo, dir];
  if (!fs.existsSync(dir)) { await git(repo, ['worktree', 'prune'], { avoid }); return { ok: true }; }
  const ran = await git(repo, ['worktree', 'remove', '--force', dir], { avoid });
  return ran.ok ? { ok: true } : failed(ran, 'the folder of the unit could not be taken away');
}

module.exports = { initRepo, addWorktree, commitAll, mergeUnit, diffOf, removeWorktree };
