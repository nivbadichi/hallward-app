'use strict';
// The one file of the company that starts programs (docs/adr/0053): git, Node's own test runner, and a
// browser of this computer for page-check.js (docs/adr/0056).
// Claude is started by ../body-claude.js and by nothing here.
//
//   await runProgram({ kind: 'git' | 'node-test', args, cwd, limitMs, maxBytes, avoid })
//     -> { ok, code, out, err, truncated, why, report }
//
// `report` is for tests alone: { tests, passed, failed, cancelled } as test-preload.js signed them with a
// secret of this one run, or null when no such word came. What the tests print is for reading and proves nothing.
//
// Never a shell, never a name looked up by the system: the program is one absolute path outside the
// project's folders (`cwd` and every folder in `avoid`), so a file an agent wrote is never what "git"
// means. Its surroundings are built from a short list, not copied, so no key, no setting of git's and no
// NODE_OPTIONS reaches it. The words it may be given are held here too: git only the few commands the
// engine needs, none of which speaks to another computer, and Node only as a test runner with no
// permission but reading. A program that takes too long is stopped: its own child, and nothing else.

const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const windows = process.platform === 'win32';
// A folder of the engine's that holds nothing but an empty git settings file: git is told that its hooks
// are here (there are none) and that the person's own settings are that file.
const GIT_OFF = path.join(__dirname, 'git-off');
const GIT_EMPTY = path.join(GIT_OFF, 'empty.gitconfig');
const TEST_PRELOAD = path.join(__dirname, 'test-preload.js');

const GIT_COMMANDS = new Set(['init', 'add', 'commit', 'merge', 'diff', 'status', 'rev-parse', 'symbolic-ref', 'show-ref', 'worktree']);
// Before every git command: nothing that a file, a hook or a setting could make git start.
const GIT_SETTINGS = [
  `core.hooksPath=${GIT_OFF}`, 'core.fsmonitor=false', 'core.attributesFile=', 'core.excludesFile=', 'diff.external=', 'commit.gpgsign=false', 'protocol.allow=never',
  'safe.bareRepository=explicit', 'core.autocrlf=false', 'core.safecrlf=false', 'core.longpaths=true', 'core.symlinks=false', 'core.quotepath=false',
  'gc.auto=0', 'maintenance.auto=false', 'user.name=HallWard', 'user.email=company@hallward.invalid',
];
// What Node may be told as a test runner. Reading is named folder by folder; nothing else is ever permitted.
const NODE_FLAGS = /^--(permission|allow-fs-read=.+|test|test-isolation=none|no-experimental-sqlite)$/;

const within = (top, place) => { const rel = path.relative(path.resolve(top), path.resolve(place)); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)); };

function findProgram(kind, avoid) {
  const outside = (place) => path.isAbsolute(place) && !avoid.some((folder) => within(folder, place));
  const isFile = (place) => { try { return fs.statSync(place).isFile(); } catch { return false; } };
  if (kind === 'node-test') return outside(process.execPath) ? process.execPath : null;
  const name = windows ? 'git.exe' : 'git';
  const key = Object.keys(process.env).find((n) => n.toUpperCase() === 'PATH');
  const folders = String(key ? process.env[key] : '').split(path.delimiter).filter((p) => p && path.isAbsolute(p));
  // Where git usually is, for an app started with a short path of its own.
  folders.push(...(windows ? ['C:\\Program Files\\Git\\cmd'] : ['/usr/bin', '/usr/local/bin', '/opt/homebrew/bin']));
  return folders.map((folder) => path.join(folder, name)).find((place) => outside(place) && isFile(place)) || null;
}

function surroundings(kind) {
  const keep = windows ? ['SYSTEMROOT', 'WINDIR', ...(kind === 'git' ? ['TEMP', 'TMP'] : [])] : ['LANG', 'LC_ALL', ...(kind === 'git' ? ['TMPDIR'] : [])];
  const env = {};
  for (const [name, value] of Object.entries(process.env)) if (keep.includes(name.toUpperCase())) env[name] = value;
  // On Windows Node's own starter fills in these names from its own surroundings when they are missing: they
  // are named here, empty, so that they say nothing of the person.
  if (windows) for (const name of ['PATH', 'HOMEDRIVE', 'HOMEPATH', 'LOGONSERVER', 'USERDOMAIN', 'USERNAME', 'USERPROFILE', ...(kind === 'git' ? [] : ['TEMP'])]) env[name] = '';
  if (kind === 'git') Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: GIT_EMPTY, GIT_ATTR_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: ':', GIT_ALLOW_PROTOCOL: '' });
  else env.NO_COLOR = '1';
  return env;
}

function argsProblem(kind, args) {
  if (!Array.isArray(args) || !args.length || !args.every((a) => typeof a === 'string' && !a.includes('\0'))) return 'the words of a program are a list of texts';
  if (kind === 'git') return GIT_COMMANDS.has(args[0]) ? null : 'a git command that is not one the engine uses';
  const flags = args.filter((a) => a.startsWith('-'));
  const files = args.filter((a) => !a.startsWith('-'));
  if (!['--permission', '--test', '--test-isolation=none', '--no-experimental-sqlite'].every((a) => args.includes(a))) return 'Node is started only as a test runner held to its permissions';
  if (!flags.every((a) => NODE_FLAGS.test(a))) return 'a word for Node that is not one the engine uses';
  return files.length && files.every((a) => /^test\/[^*?[\]{}]+\.test\.mjs$/.test(a) && !a.split('/').includes('..')) ? null : 'a test is a file test/**/*.test.mjs';
}

// The one line signed with the secret of the run, or null.
function readReport(text, secret) {
  const lines = text.split('\n').filter((line) => line.startsWith(`${secret} `));
  const found = lines.length === 1 ? /^\S+ (\d+) (\d+) (\d+) (\d+)$/.exec(lines[0]) : null;
  return found && { tests: Number(found[1]), passed: Number(found[2]), failed: Number(found[3]), cancelled: Number(found[4]) };
}

function runProgram({ kind, args, cwd, limitMs = 60000, maxBytes = 4 * 1024 * 1024, avoid = [] }) {
  const no = (why) => Promise.resolve({ ok: false, code: null, out: '', err: '', truncated: false, why, report: null });
  if (kind !== 'git' && kind !== 'node-test') return no('a program the engine does not start');
  const wrong = argsProblem(kind, args);
  if (wrong) return no(wrong);
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) return no('a program needs a whole path to work in');
  if (kind === 'git' && !fs.existsSync(GIT_EMPTY)) return no('the engine\'s empty git settings are missing');
  const program = findProgram(kind, [cwd, ...avoid]);
  if (program === null) return no(kind === 'git' ? 'git was not found on this computer' : 'Node lies inside the project');
  const words = kind === 'git'
    ? [...GIT_SETTINGS.flatMap((s) => ['-c', s]), ...args]
    : ['--require', TEST_PRELOAD, `--allow-fs-read=${TEST_PRELOAD}`,
      '--test-reporter=tap', '--test-reporter-destination=stdout', `--test-reporter=${pathToFileURL(TEST_PRELOAD)}`, '--test-reporter-destination=stdout', ...args];
  // Handed over on standard input, which the preload empties before any file of the project is loaded: never
  // in the words of the command or in the surroundings, where the project could read it.
  const secret = kind === 'node-test' ? crypto.randomBytes(32).toString('hex') : null;
  return new Promise((resolve) => {
    let child;
    try { child = spawn(program, words, { cwd, env: surroundings(kind), shell: false, windowsHide: true, stdio: secret ? ['pipe', 'pipe', 'pipe', 'pipe'] : ['ignore', 'pipe', 'pipe'] }); } catch (error) { no(`the program could not be started: ${error.message}`).then(resolve); return; }
    let signed = '';
    if (secret) {
      child.stdin.on('error', () => {});
      child.stdin.end(secret);
      child.stdio[3].on('error', () => {});
      child.stdio[3].setEncoding('latin1').on('data', (data) => { if (signed.length < 65536) signed += data; });
    }
    const parts = { out: [], err: [] };
    const size = { out: 0, err: 0 };
    let truncated = false;
    let late = false;
    let done = false;
    let grace = null;
    const finish = (code, why) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearTimeout(grace);
      const text = (which) => Buffer.concat(parts[which]).toString('utf8');
      resolve({ ok: why === null && code === 0, code, out: text('out'), err: text('err'), truncated, why: why || (code === 0 ? null : `ended with code ${code}`), report: secret ? readReport(signed, secret) : null });
    };
    const tooLong = `took longer than ${Math.round(limitMs / 1000)} seconds and was stopped`;
    const timer = setTimeout(() => {
      late = true;
      child.kill('SIGKILL');
      grace = setTimeout(() => finish(null, tooLong), 3000);
    }, limitMs);
    for (const which of ['out', 'err']) {
      child[`std${which}`].on('data', (data) => {
        const room = maxBytes - size[which];
        if (data.length > room) truncated = true;
        if (room > 0) { parts[which].push(data.subarray(0, room)); size[which] += Math.min(room, data.length); }
      });
    }
    child.on('error', (error) => finish(null, `the program could not be started: ${error.message}`));
    child.on('close', (code) => finish(code, late ? tooLong : null));
  });
}

// ---- A browser, for page-check.js alone
// The browsers a page is tried in, where Windows keeps them. `driven` says whether the engine can steer it.
const BROWSERS = [
  { id: 'chrome', name: 'Chrome', driven: true, at: ['Google', 'Chrome', 'Application', 'chrome.exe'] },
  { id: 'edge', name: 'Edge', driven: true, at: ['Microsoft', 'Edge', 'Application', 'msedge.exe'] },
  { id: 'firefox', name: 'Firefox', driven: false, at: ['Mozilla Firefox', 'firefox.exe'] },
];
function findBrowsers() {
  const tops = windows ? ['ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA'].map((n) => process.env[n]).filter((p) => p && path.isAbsolute(p)) : [];
  return BROWSERS.map(({ id, name, driven, at }) => ({ id, name, driven, file: tops.map((top) => path.join(top, ...at)).find((file) => { try { return fs.statSync(file).isFile(); } catch { return false; } }) ?? null }));
}
// Every flag is written here and none comes from a caller. No flag may ever weaken the browser's own sandbox.
// No name can be looked up and the only way out is a proxy that cannot be found, so nothing is reached.
const browserFlags = (profile) => [
  '--headless=new', '--remote-debugging-pipe', `--user-data-dir=${profile}`,
  '--proxy-server=http://nowhere.invalid:9', '--proxy-bypass-list=<-loopback>', '--host-resolver-rules=MAP * ~NOTFOUND',
  '--disable-quic', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--webrtc-ip-handling-policy=disable_non_proxied_udp', '--dns-prefetch-disable',
  '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-component-extensions-with-background-pages', '--disable-default-apps', '--disable-sync',
  '--disable-background-networking', '--disable-component-update', '--disable-domain-reliability', '--disable-breakpad', '--metrics-recording-only', '--no-pings',
  // Edge hands its tabs to Windows for Alt+Tab, without a window too, and they stay there after it has ended.
  '--disable-features=msWindowTabManagerPublic',
  '--deny-permission-prompts', '--disable-notifications', '--mute-audio', '--no-service-autorun', '--password-store=basic', 'about:blank',
];
// Returns the child, with the pipe of the browser at stdio 3 and 4. Whoever asked for it stops it.
function startBrowser({ browser, profile, avoid = [] }) {
  const known = findBrowsers().find((b) => b.id === browser?.id && b.driven && b.file !== null);
  if (!known || avoid.some((folder) => within(folder, known.file))) throw new Error('a browser the engine does not start');
  const keep = ['SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'LOCALAPPDATA', 'USERPROFILE', 'PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMDATA'];
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => keep.includes(name.toUpperCase())));
  const child = spawn(known.file, browserFlags(profile), { cwd: profile, env, shell: false, windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  child.on('error', () => {});
  return child;
}

module.exports = { runProgram, findProgram, findBrowsers, startBrowser, browserFlags };
