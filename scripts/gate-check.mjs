#!/usr/bin/env node
// One command that runs the mandatory deterministic checks of a gate (handbook: systems/quality-management.md,
// the gate's check list; policies/writing-and-copy.md COPY-06, COPY-07, COPY-18; policies/security-and-secrets.md).
//
//   node scripts/gate-check.mjs [--check secrets|rtl|tests|all] [--root <folder>] [--tests] [paths...]
//
// Exit 0: every check passed. Exit 1: a check failed (each finding is one line: check, file, line, what).
// Exit 2: the command itself was used wrongly. It has no dependencies and changes nothing.
//
// Checks
//   secrets  no key, token or private key in a text file (patterns for the keys this company can hold)
//   rtl      Hebrew text: every line that has Hebrew starts with a Hebrew word (a heading, list or table mark first is
//            fine), no long dash, no exclamation mark, no emoji, no direction-override character (COPY-06)
//   tests    with --tests: `npm test` in engine and door (the product's own tests; heavy, so opt in)

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const TEXT = /\.(md|txt|json|js|mjs|cjs|rs|toml|yml|yaml|html|css|sh|ps1|cfg|ini|env)$/i;
const SKIP_DIRS = new Set(['node_modules', '.git', 'target', 'compiled', 'dist', 'vendor']);
const MAX_BYTES = 2 * 1024 * 1024;

const SECRET_PATTERNS = [
  ['an Anthropic key', /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ['an OpenAI-style key', /\bsk-[A-Za-z0-9]{32,}\b/],
  ['a GitHub token', /\b(?:ghp|gho|ghs|ghu|github_pat)_[A-Za-z0-9_]{30,}/],
  ['an AWS access key id', /\bAKIA[0-9A-Z]{16}\b/],
  ['a private key block', /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/],
  ['a Slack token', /\bxox[abprs]-[A-Za-z0-9-]{20,}/],
  ['a key set in a file', /\b(?:api[_-]?key|secret|token|password)\s*[:=]\s*["'][A-Za-z0-9+/_=-]{24,}["']/i],
];

const HEBREW = /[\u0590-\u05FF]/;
const LONG_DASH = /[\u2014\u2015]/;
const OVERRIDES = /[\u202A-\u202E\u2066-\u2069]/;
const EMOJI = /\p{Extended_Pictographic}/u;

function* walk(target) {
  const stat = fs.statSync(target);
  if (stat.isFile()) { yield target; return; }
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) yield* walk(path.join(target, entry.name));
    } else {
      yield path.join(target, entry.name);
    }
  }
}

const textFiles = (paths) => paths.flatMap((p) => [...walk(p)]).filter((f) => TEXT.test(f) && fs.statSync(f).size <= MAX_BYTES);

// Test folders hold made-up keys on purpose, and a line may say so: "made-up", "example" or the mark `gate-check: allow`.
const MADE_UP = /made-up|example|gate-check: allow/i;
const IN_TESTS = /(^|[\\/])test[\\/]/;

export function checkSecrets(files) {
  const found = [];
  for (const file of files) {
    if (IN_TESTS.test(file)) continue;
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    lines.forEach((line, i) => {
      if (MADE_UP.test(line)) return;
      for (const [what, pattern] of SECRET_PATTERNS) {
        if (pattern.test(line)) found.push({ check: 'secrets', file, line: i + 1, what: `looks like ${what}` });
      }
    });
  }
  return found;
}

// The line without its markdown marks (heading, list item, quote, table bar, bold), so the first word is what is read first.
const bare = (line) => line.replace(/^[\s>|#*\-+\d.)]+/, '').replace(/^[*_`|\s]+/, '');

export function checkRtl(files) {
  const found = [];
  for (const file of files.filter((f) => /\.md$/i.test(f))) {
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    // A file with no Hebrew is not in scope.
    if (!lines.some((l) => HEBREW.test(l))) continue;
    let fenced = false;
    lines.forEach((line, i) => {
      if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; return; }
      if (fenced || !HEBREW.test(line)) return;
      const add = (what) => found.push({ check: 'rtl', file, line: i + 1, what });
      if (OVERRIDES.test(line)) add('a direction-override character');
      if (LONG_DASH.test(line)) add('a long dash');
      if (/!/.test(line.replace(/<!--.*?-->/g, '').replace(/\]\(\S*\)/g, ''))) add('an exclamation mark');
      if (EMOJI.test(line)) add('an emoji');
      if (/^\s*\|?\s*:?-{3,}/.test(line)) return;
      const first = bare(line).replace(/^["'(\[“”«]+/, '');
      if (first && !HEBREW.test(first[0]) && !/^<\/?(div|p|details|summary|bdi|span)\b/.test(first)) {
        add('the line does not start with a Hebrew word');
      }
    });
  }
  return found;
}

export function checkTests(root) {
  const found = [];
  for (const folder of ['engine', 'door']) {
    const dir = path.join(root, folder);
    if (!fs.existsSync(path.join(dir, 'package.json'))) continue;
    const ran = spawnSync('npm', ['test'], { cwd: dir, shell: process.platform === 'win32', encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    if (ran.status !== 0) found.push({ check: 'tests', file: folder, line: 0, what: `npm test failed (exit ${ran.status})` });
  }
  return found;
}

export function run(argv, out = console.log) {
  const args = [...argv];
  let which = 'all';
  let root = process.cwd();
  let withTests = false;
  const paths = [];
  while (args.length) {
    const a = args.shift();
    if (a === '--check') which = args.shift();
    else if (a === '--root') root = path.resolve(args.shift() || '');
    else if (a === '--tests') withTests = true;
    else if (a.startsWith('--')) { out(`unknown option ${a}`); return 2; }
    else paths.push(path.resolve(a));
  }
  if (!['all', 'secrets', 'rtl', 'tests'].includes(which)) { out(`unknown check ${which}`); return 2; }
  const scope = paths.length ? paths : [root];
  for (const p of scope) if (!fs.existsSync(p)) { out(`no such path: ${p}`); return 2; }
  const files = textFiles(scope);
  const findings = [];
  if (which === 'all' || which === 'secrets') findings.push(...checkSecrets(files));
  if (which === 'all' || which === 'rtl') findings.push(...checkRtl(files));
  if (which === 'tests' || (which === 'all' && withTests)) findings.push(...checkTests(root));
  for (const f of findings) out(`${f.check}: ${path.relative(root, f.file) || f.file}${f.line ? `:${f.line}` : ''}: ${f.what}`);
  out(findings.length ? `gate-check: ${findings.length} finding(s): the gate does not pass` : `gate-check: ${files.length} file(s) checked, nothing found`);
  return findings.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))) {
  process.exit(run(process.argv.slice(2)));
}
