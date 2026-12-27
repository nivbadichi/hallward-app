'use strict';
// The git of a project, as the engine uses it (docs/adr/0053): one repository on this computer, a branch
// and a folder (a worktree) for each unit, and main, which holds accepted work only. An agent never
// runs git. No remote is ever added, and there is no function here, nor a command that programs.js would
// let through, that speaks to another computer. Every setting that could make git start something is
// switched off in programs.js, for every command.
//
// Every function answers { ok: true, ... } or { ok: false, why } and does not reject.

const fs = require('node:fs');
const path = require('node:path');
const { runProgram } = require('./programs');

const MOST_DIFF = 400 * 1024;
const git = (cwd, args, more = {}) => runProgram({ kind: 'git', args, cwd, limitMs: 120000, ...more });
const failed = (ran, what) => ({ ok: false, why: `${what}: ${(ran.err.trim() || ran.why || 'git said nothing').slice(0, 400)}` });
const wrongFolder = (...folders) => (folders.every((f) => typeof f === 'string' && path.isAbsolute(f)) ? null : { ok: false, why: 'a folder is given as a whole path' });
const branchProblem = (branch) => (typeof branch === 'string' && /^[A-Za-z0-9][A-Za-z0-9_/-]{0,99}$/.test(branch) && !branch.includes('//') && !branch.endsWith('/') && !['main', 'head'].includes(branch.toLowerCase())
  ? null : { ok: false, why: 'a branch is a short plain name, and never main' });
// Long words are cut: Windows cuts a command line at about 32,000 characters.
const wordsOf = (message) => `--message=${String(message || '').replace(/\0/g, '').trim().slice(0, 4000) || 'HallWard'}`;

async function headOf(dir) {
  const ran = await git(dir, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']);
  return ran.ok ? ran.out.trim() : null;
}

// A new repository with an empty first commit on main. One that is already there is left as it is.
async function initRepo({ repo }) {
  const wrong = wrongFolder(repo);
  if (wrong) return wrong;
  try { fs.mkdirSync(repo, { recursive: true }); } catch (error) { return { ok: false, why: error.message }; }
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
  const wrong = wrongFolder(repo, dir) || branchProblem(branch);
  if (wrong) return wrong;
  const avoid = [repo, dir];
  if (fs.existsSync(path.join(dir, '.git'))) {
    const on = await git(dir, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { avoid });
    return on.ok && on.out.trim() === branch ? { ok: true, dir, branch } : { ok: false, why: 'the folder of the unit is taken by another branch' };
  }
  await git(repo, ['worktree', 'prune'], { avoid });
  const known = await git(repo, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`], { avoid });
  const made = await git(repo, known.ok ? ['worktree', 'add', '--quiet', dir, branch] : ['worktree', 'add', '--quiet', '--no-track', '-b', branch, dir, 'main'], { avoid });
  return made.ok ? { ok: true, dir, branch } : failed(made, 'the folder of the unit could not be made');
}

// Everything in the folder as one commit: { ok, commit, changed, files }. `changed` is how many files; with 0 no commit is made.
async function commitAll({ dir, message }) {
  const wrong = wrongFolder(dir);
  if (wrong) return wrong;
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
  const wrong = wrongFolder(repo) || branchProblem(branch);
  if (wrong) return wrong;
  const on = await git(repo, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
  if (!on.ok || on.out.trim() !== 'main') return { ok: false, why: 'the repository does not stand on main' };
  const before = await headOf(repo);
  const ran = await git(repo, ['merge', '--no-ff', '--no-stat', '--no-edit', '--no-verify', '--quiet', wordsOf(message), `refs/heads/${branch}`]);
  if (ran.ok) return { ok: true, commit: await headOf(repo) };
  const clash = await git(repo, ['diff', '--name-only', '--diff-filter=U', '-z', '--no-ext-diff', '--no-textconv']);
  await git(repo, ['merge', '--abort']);
  const left = await git(repo, ['rev-parse', '--verify', '--quiet', 'MERGE_HEAD']);
  const clean = !left.ok && (await headOf(repo)) === before;
  const conflicts = clash.out.split('\0').filter(Boolean);
  return { ...failed({ ...ran, err: ran.err || ran.out }, clean ? 'the unit does not fit main, which was left as it was' : 'the merge failed and could not be undone'), conflicts, clean };
}

// What the unit's commits change against main, as text: { ok, diff, files, truncated }. Work that is not
// committed yet is not in it: commitAll first.
async function diffOf({ dir }) {
  const wrong = wrongFolder(dir);
  if (wrong) return wrong;
  const plain = ['--no-ext-diff', '--no-textconv', '--no-color', '--no-renames'];
  const names = await git(dir, ['diff', ...plain, '--name-only', '-z', 'main...HEAD', '--']);
  const ran = await git(dir, ['diff', ...plain, 'main...HEAD', '--'], { maxBytes: MOST_DIFF });
  if (!ran.ok || !names.ok) return failed(ran.ok ? names : ran, 'the changes could not be read');
  return { ok: true, diff: ran.out, files: names.out.split('\0').filter(Boolean), truncated: ran.truncated };
}

// Takes a unit's folder away; its branch stays in the repository. Only a folder git itself knows as a
// worktree of this repository, and never the repository.
async function removeWorktree({ repo, dir }) {
  const wrong = wrongFolder(repo, dir);
  if (wrong) return wrong;
  const avoid = [repo, dir];
  if (!fs.existsSync(dir)) { await git(repo, ['worktree', 'prune'], { avoid }); return { ok: true }; }
  const ran = await git(repo, ['worktree', 'remove', '--force', dir], { avoid });
  return ran.ok ? { ok: true } : failed(ran, 'the folder of the unit could not be taken away');
}

module.exports = { initRepo, addWorktree, commitAll, mergeUnit, diffOf, removeWorktree };
