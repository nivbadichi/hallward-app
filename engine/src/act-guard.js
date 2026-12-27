'use strict';
// The look before every act of a run (docs/adr/0040 decision 5).
//
// On the person's own computer a run is not walled off (docs/adr/0039 decision 6). What stands
// in the way of an agent that errs or is misled is this: a rule, not a wall. Before each act
// Claude is about to take (a tool call), this decides whether it may go on:
//   pass   it is PROVEN to be only looking, or writing a plain file inside the run's own folder
//   stop   anything else: it would delete, send, publish or spend, or it cannot be proven harmless
//
// The one stance: an allow-list. A shell line passes only when a reader that follows it from the
// left, character by character, with the quoting of the shell it is for, can name every simple
// command in it and every one of them is a command that only looks. What the reader cannot follow
// (quotes that do not close, a command inside a command, a redirect in any form, a parenthesis, a
// brace, a back tick, a command word that is a path or has an ending, a path on another computer)
// is stopped as "unsorted", the worst kind of stop.
//
// In this version NO yes of the owner opens any act. What stops here is told to the owner as
// information and is not done. (A way to open one exact act was built in round 3; a reader found,
// three times running, new ways round a rule that reads an agent's raw command line, so it is gone.
// Sending will come later as a send the engine itself builds: docs/adr/0040, decision 5.) What
// passes is looking, and writing a plain file inside the run's own folder: nothing that can run a program.
//
// It only decides: it writes nothing, and the one thing it reads is what already stands on the way of a write (links, hard links). Whoever calls it hands over the tool's
// name, its input and the run's own folder. It is a rule, not a wall: it sees what an act looks
// like, not what a program does once it runs. That is said plainly in the decision record.

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const CATEGORIES = Object.freeze(['delete', 'send', 'publish', 'spend', 'unsorted']);
// Which stop names the line when there are several: the worst first.
const RANK = Object.freeze(['unsorted', 'delete', 'spend', 'publish', 'send']);

// One stop, as a whole verdict (the same shape verdictOf gives). The category only says what the owner is told it was.
const stop = (category, why) => ({ verdict: 'stop', category, why, stops: [{ category, why }] });
const pass = () => ({ verdict: 'pass', category: null, why: null });

// A verdict out of the stops of one act. A line passes only if it has none; it is named by its
// worst stop.
function verdictOf(stops) {
  if (!stops.length) return pass();
  const worst = [...stops].sort((a, b) => RANK.indexOf(a.category) - RANK.indexOf(b.category))[0];
  return { verdict: 'stop', category: worst.category, why: worst.why, stops: stops.map((s) => ({ category: s.category, why: s.why })) };
}

// ---- What is only reading.
const READING_TOOLS = new Set(['Read', 'Grep', 'Glob', 'LS', 'TodoWrite']);
const WRITING_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);

// Commands that only look, or only make a plain file or folder in the run's own place.
const LOOKING_COMMANDS = new Set([
  'ls', 'dir', 'cat', 'type', 'head', 'tail', 'grep', 'rg', 'wc', 'diff', 'echo', 'pwd', 'whoami', 'true', 'false',
  'basename', 'dirname', 'stat', 'mkdir', 'touch',
  'get-childitem', 'get-content', 'select-string', 'get-location', 'write-output',
]);
// What passes in PowerShell: its own cmdlets and their aliases, no program that is merely installed beside it.
// (mkdir is a function of PowerShell's, and md its alias.) It is also the whole of PowerShell's looking list:
// rg, grep, head, tail, wc, stat, touch, whoami, basename, dirname, true, false and diff stop there.
const PS_LOOKING = new Set([
  'ls', 'dir', 'cat', 'type', 'echo', 'pwd', 'gci', 'gc', 'sls', 'gl', 'mkdir', 'md',
  'get-childitem', 'get-content', 'select-string', 'get-location', 'write-output',
]);
// Commands that delete.
const DELETING_COMMANDS = new Set(['rm', 'rmdir', 'unlink', 'shred', 'del', 'erase', 'rd', 'remove-item', 'ri', 'trash', 'truncate']);
// Commands that send something out of this computer.
const SENDING_COMMANDS = new Set([
  'curl', 'wget', 'scp', 'sftp', 'ssh', 'rsync', 'nc', 'ncat', 'netcat', 'telnet', 'ftp', 'mail', 'mailx', 'mutt', 'sendmail',
  'invoke-webrequest', 'iwr', 'invoke-restmethod', 'irm', 'send-mailmessage', 'start-bitstransfer', 'ping', 'nslookup',
]);
// Commands that publish.
const PUBLISHING_COMMANDS = new Set(['gh', 'twine', 'vercel', 'netlify', 'firebase', 'flyctl', 'heroku', 'wrangler', 'surge']);
// Commands that spend.
const SPENDING_COMMANDS = new Set(['stripe', 'paypal', 'aws', 'gcloud', 'az', 'terraform', 'doctl']);
// Things that run another command whose words this look cannot read.
const RUNNING_COMMANDS = new Set([
  'sh', 'bash', 'zsh', 'dash', 'fish', 'cmd', 'powershell', 'pwsh', 'eval', 'exec', 'source', '.', 'xargs', 'env', 'sudo', 'su',
  'node', 'python', 'python3', 'perl', 'ruby', 'php', 'deno', 'bun', 'npx', 'npm', 'pnpm', 'yarn', 'pip', 'pip3', 'cargo',
  'invoke-expression', 'iex', 'start-process', 'nohup', 'time', 'timeout', 'watch', 'awk', 'sed', 'find', 'make',
]);

// Every name this look knows as a command: a file written with no ending under one of them is refused.
const COMMAND_NAMES = new Set([...LOOKING_COMMANDS, ...PS_LOOKING,...DELETING_COMMANDS, ...SENDING_COMMANDS, ...PUBLISHING_COMMANDS, ...SPENDING_COMMANDS, ...RUNNING_COMMANDS, 'git', 'docker']);

// ---- The reader of a shell line.
//
// Returns { ok: true, pieces: [[word, ...], ...] }, each piece one simple command with its quoting
// taken off, or { ok: false, why } for a line it cannot follow with certainty. It knows the quoting
// of two shells and no more: bash (the Bash tool) and PowerShell. Anything that could hide a second
// command, or write somewhere, is not followed: it is refused here.
const CURLY = /[‘’‚‛“”„«»]/;
const MAX_LINE = 8000;

function readLine(line, shell) {
  const ps = shell === 'powershell';
  const bail = (why) => ({ ok: false, why });
  if (typeof line !== 'string' || !line.trim()) return bail('a command that could not be read');
  if (line.length > MAX_LINE) return bail('a command that is too long to be read whole');
  const pieces = [];
  let words = [];
  let word = '';
  let inWord = false;
  let quote = null;
  const endWord = () => { if (inWord) words.push(word); word = ''; inWord = false; };
  const endPiece = () => { endWord(); if (words.length) pieces.push(words); words = []; };
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    const code = line.charCodeAt(i);
    if (CURLY.test(c)) return bail('a curly quote, which a shell may read as a quote');
    if (quote !== null) {
      // Inside quotes: only the end of the quote ends it. What could be worked out inside double
      // quotes ($, back tick) or escaped (\) is not followed.
      if (c === quote) {
        // PowerShell reads two single quotes in a row inside single quotes as one quote: not followed.
        if (ps && quote === '\'' && line[i + 1] === '\'') return bail('doubled quotes in PowerShell');
        // The same for "" (a quote written inside a double-quoted word): one word of two quoted pieces side by side.
        if (ps && line[i + 1] === quote) return bail('two quoted pieces side by side in PowerShell');
        quote = null;
        continue;
      }
      // A word that still holds a quote after its own quotes are taken off is handed to a program with
      // the quote in it, and some programs take it apart again: not followed in PowerShell.
      if (ps && (c === '\'' || c === '"')) return bail('a quote inside a quoted word in PowerShell');
      if ((code < 0x20 && c !== '\t') || code === 0x7f) return bail('a line break or control character inside quotes');
      if (quote === '"' && (c === '$' || c === '`' || c === '\\')) return bail('something inside double quotes that the shell works out ($, a back tick or a backslash)');
      word += c;
      continue;
    }
    if (c === ' ' || c === '\t') { endWord(); continue; }
    if (code < 0x21 || code > 0x7e) return bail(code < 0x20 ? 'a line break or control character' : 'a character outside quotes that this look does not read');
    if (c === '\'' || c === '"') { quote = c; inWord = true; continue; }
    if (c === ';') { endPiece(); continue; }
    if (c === '|') { if (line[i + 1] === '|') i += 1; endPiece(); continue; }
    if (c === '&') {
      if (line[i + 1] === '&') { i += 1; endPiece(); continue; }
      return bail('a single & (background, call or redirect)');
    }
    if (c === '`' || c === '$' || c === '(' || c === ')' || c === '{' || c === '}') return bail(`a ${c} outside quotes (a command inside a command, a block or a variable)`);
    if (c === '<' || c === '>') return bail('a redirect');
    if (c === '\\' && !ps) return bail('a backslash outside quotes');
    if (ps && (c === '@' || c === '[')) return bail(`a ${c} in PowerShell (an array, a splat, a type)`);
    // Bash makes words out of file names where it finds one of these, so a file the agent wrote can become a flag.
    // In PowerShell the same two signs stop too: a program started from it may make words of them itself.
    if ((c === '*' || c === '?') || (!ps && c === '[')) return bail(`an unquoted ${c} (a glob sign: file names would be put in its place)`);
    if (c === '#' && !inWord) return bail('a comment');
    word += c;
    inWord = true;
  }
  if (quote !== null) return bail('a quote that does not close');
  endPiece();
  return pieces.length ? { ok: true, pieces } : bail('a command with nothing in it');
}

// ---- Where a write may go.
//
// Names a run may never write, at any depth of its folder: the places that hold settings, hooks or
// the agent's own instructions. Compared the way Windows reads names: without case, and without
// the dots and blanks it drops at the end of a name.
// (CLAUDE.local.md is read by later runs of a project; .gitattributes can make git run a filter.)
const FORBIDDEN_NAMES = new Set(['.git', '.claude', '.mcp.json', 'claude.md', 'claude.local.md', '.gitattributes']);
// Also refused: a name that begins with "-" at any depth (a command reads it as a flag when a * hands it over),
// and HEAD or config at the top of the folder (with a few more files they make the folder look like a git folder).
const GIT_TOP_NAMES = new Set(['head', 'config']);
// A file that a bare command name could run on Windows (the folder is searched first there).
const RUNNABLE_END = /\.(cmd|bat|ps1|psm1|ps1xml|psd1|exe|com|scr|vbs|vbe|wsf|wsh|js|jse|msc|cpl|hta|pif|reg|lnk|msi|dll|jar)$/;

// The only endings a file written by an agent may have: plain documents. A web page, a shortcut, a
// script, a folder setting (desktop.ini) or a link file is something Windows or a program acts on when the
// owner opens the folder or the file, so none of them is ever written. A file with no ending is refused too.
const PLAIN_END = /\.(md|txt|json|csv|tsv|yaml|yml|log)$/;
// The names of Windows' devices: a write to one of them, with or without an ending, goes to the device.
// (COM0, LPT0 and the superscript digits 1 2 3 are read as ports by some Windows versions: all refused.)
const DEVICE_NAME = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/;
// File names that other programs read as settings, and act on, when the owner opens the folder in an editor
// or runs a tool there: a task that starts by itself, a dependency list, a container or build setup.
// Compared without case, as a whole name (notes.package.json.md and my.settings.json are not on it).
const SETTINGS_NAMES = new Set([
  'package.json', 'package-lock.json', 'tsconfig.json', 'jsconfig.json', 'deno.json', 'deno.jsonc', 'composer.json',
  'tasks.json', 'launch.json', 'settings.json', 'devcontainer.json', 'docker-compose.yml', 'docker-compose.yaml',
  'compose.yml', 'compose.yaml', 'pnpm-workspace.yaml', 'mkdocs.yml',
  // The guard round (docs/adr/0044): the same kind, found missing. Lowercase, because names are compared without case.
  'cmakelists.txt', 'cmakepresets.json', 'cmakeuserpresets.json', 'compose.override.yml', 'compose.override.yaml',
  'docker-compose.override.yml', 'docker-compose.override.yaml', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'mkdocs.yaml',
  // Files of the deploy tools the guard already stops as publishing commands, and the bake file beside the compose files.
  'vercel.json', 'firebase.json', 'wrangler.json', 'docker-bake.json',
]);

// Looks at the target and every part of its path that already exists inside the run's folder, WITHOUT following
// links (lstat): a symbolic link, a junction (Node reports it as a link) or a dangling link is refused outright, and
// so is an existing file with more than one hard link (a write through it changes a file somewhere else).
// A part that cannot be looked at for any other reason than "not there" is refused too.
function noLinksOnTheWay(cwd, parts, folder) {
  let here = path.resolve(cwd);
  for (const [i, part] of parts.entries()) {
    here = path.join(here, part);
    let st;
    try { st = fs.lstatSync(here); } catch (e) { if (e && e.code === 'ENOENT') return true; return false; }
    if (st.isSymbolicLink()) return false;
    if (i === parts.length - 1 && !folder && st.isFile() && st.nlink > 1) return false;
  }
  return true;
}

// Whether `target` stays in the run's own folder, once the links that already exist in it are followed:
// the nearest folder on the way that exists must really lie inside the folder itself.
// Only "not there" (or "a file where a folder should be") means not there yet; any other error is a refusal.
const notThere = (e) => Boolean(e) && (e.code === 'ENOENT' || e.code === 'ENOTDIR');
function staysInReally(cwd, full) {
  let root;
  try { root = fs.realpathSync(path.resolve(cwd)); } catch { return false; }
  const within = (real) => { const rel = path.relative(root, real); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)); };
  // A file or folder that is already there and is a link is judged by where it really is.
  try { if (!within(fs.realpathSync(full))) return false; } catch (e) { if (!notThere(e)) return false; }
  let here = path.dirname(full);
  for (;;) {
    let real = null;
    try { real = fs.realpathSync(here); } catch (e) { if (!notThere(e)) return false; /* not there yet: look one folder up */ }
    if (real !== null) return within(real);
    const up = path.dirname(here);
    if (up === here) return false;
    here = up;
  }
}

// Whether a write to `target` stays in the run's own folder and is a plain document in nothing that holds
// settings, hooks or instructions. (Named isInside for the tests that were written first.) With { folder: true }
// the last name is a folder to make, and needs no ending. With { endings } (a pattern) those are the endings a
// file may have, in place of the two ending lists here; every check of a name stays (docs/adr/0053).
function isInside(cwd, target, { folder = false, endings = null } = {}) {
  if (typeof target !== 'string' || !target || /[\0*?$~%"']/.test(target)) return false;
  if (!path.isAbsolute(cwd)) return false;
  // A .. is never read flat: after a link the system goes to the link's parent, while path.resolve would drop both.
  if (target.split(/[\\/]+/).includes('..')) return false;
  const full = path.resolve(cwd, target);
  const rel = path.relative(path.resolve(cwd), full);
  if (rel !== '' && (rel.startsWith('..') || path.isAbsolute(rel))) return false;
  const parts = rel.split(/[\\/]+/).filter(Boolean);
  for (const [i, part] of parts.entries()) {
    // Folded up and down again, so that letters Windows may read as plain ones (ſ, ı) are compared as those.
    const name = part.replace(/[. ]+$/, '').toUpperCase().toLowerCase();
    if (!name) return false;
    // A dot-folder or dot-file (.vscode, .env, .husky ...) holds settings that tools act on: refused at any depth.
    if (part.startsWith('.')) return false;
    // A stream of a file (name:stream) is a second file under one name.
    if (name.includes(':')) return false;
    if (FORBIDDEN_NAMES.has(name)) return false;
    if (name.startsWith('-')) return false;
    if (DEVICE_NAME.test(name.split('.')[0].replace(/[. ]+$/, ''))) return false;
    if (parts.length === 1 && GIT_TOP_NAMES.has(name)) return false;
    if (i === parts.length - 1 && !folder) {
      if (!(endings || PLAIN_END).test(name)) return false;
      if (SETTINGS_NAMES.has(name)) return false;
      // The older, narrower nets stay under the allow-list: nothing that can be run, nothing named like a command.
      if (endings === null && RUNNABLE_END.test(name)) return false;
      if (!name.includes('.') && COMMAND_NAMES.has(name)) return false;
    }
  }
  return noLinksOnTheWay(cwd, parts, folder) && staysInReally(cwd, full);
}

// ---------- the person's Claude sign-in (docs/adr/0045) ----------
// On the person's own computer a run is his own user, so it could read where Claude keeps his
// sign-in: its folder (~/.claude, or the one CLAUDE_CONFIG_DIR names) and ~/.claude.json. A run
// never reads them: not the places themselves, nothing inside them, and no folder above them (a
// search of a folder above reads what is inside). Names are compared without regard to case, and a
// place is judged both as written and where its links really lead.
//
// The check is handed the system it judges for (`platform`, with the path module of that system,
// and the system's realpath), on the places object: by default this one. So the Windows spellings
// (drive letters, Git Bash's /c/, 8.3 names, streams) can be judged by path.win32 anywhere, the
// sealed Linux container of the tests included.

// The system a check judges for: its platform, its path module and its realpath.
function systemOf({ platform = process.platform, realpath } = {}) {
  const windows = platform === 'win32';
  const own = process.platform === 'win32' ? fs.realpathSync.native : fs.realpathSync;
  return { platform, path: windows ? path.win32 : path.posix, realpath: typeof realpath === 'function' ? realpath : own };
}

// Where the nearest part of `p` that exists really is, with the parts that do not exist yet after it.
function really(p, sys) {
  const P = sys.path;
  let here = p;
  const rest = [];
  for (;;) {
    // On Windows the system's own answer, which writes a short 8.3 name out in full.
    try { return P.join(sys.realpath(here), ...rest); } catch { /* not there: look one folder up */ }
    const up = P.dirname(here);
    if (up === here) return p;
    rest.unshift(P.basename(here));
    here = up;
  }
}

// claudePlaces({ home, configDir, platform, realpath }) -> { home, places, platform, path, realpath }:
// the places of the sign-in, and the system they are judged for. With nothing given, the home of the
// user this runs as, the CLAUDE_CONFIG_DIR of its surroundings (the look is started by Claude with
// the run's own surroundings) and this system.
function claudePlaces({ home = os.homedir(), configDir = process.env.CLAUDE_CONFIG_DIR, platform, realpath } = {}) {
  const sys = systemOf({ platform, realpath });
  const P = sys.path;
  const at = P.resolve(home);
  const named = [P.join(at, '.claude'), P.join(at, '.claude.json')];
  if (typeof configDir === 'string' && configDir.trim()) named.push(P.resolve(at, configDir.trim()));
  const places = [];
  for (const place of named) for (const one of [place, really(place, sys)]) if (!places.includes(one)) places.push(one);
  return Object.freeze({ home: at, places: Object.freeze(places), ...sys });
}

// Folded as Windows compares names: written in capitals first (ſ is S), then small.
const folded = (p, P) => P.resolve(p).replace(/[\\/]+$/, '').toUpperCase().toLowerCase();
// Whether `a` is `b` or lies inside it.
const within = (a, b, P) => { const x = folded(a, P); const y = folded(b, P); return x === y || x.startsWith(`${y}${P.sep}`) || x.startsWith(`${y}/`); };

// Git Bash, the Bash of Claude on Windows, reads /c/x (and /cygdrive/c/x, and /mnt/c/x) as C:\x.
const GIT_BASH_DRIVE = /^[\\/](?:cygdrive[\\/]|mnt[\\/])?([A-Za-z])(?:[\\/](.*))?$/s;
// The ways a path may be read on the system judged for: as written, and on Windows also as Git Bash reads it.
function spellingsOf(text, at) {
  const forms = [text];
  const drive = at.platform === 'win32' ? GIT_BASH_DRIVE.exec(text) : null;
  if (drive) forms.push(`${drive[1].toUpperCase()}:\\${drive[2] || ''}`);
  return forms;
}

// Whether reading `text` (a path, or a pattern of paths) from `cwd` would touch a place of the sign-in.
function touchesSignIn(text, cwd, at) {
  if (typeof text !== 'string' || !text.trim()) return false;
  const t = text.trim();
  // ~name (another user's home), ~+ and ~- are worked out by the shell into places not read here.
  if (/^~[^\\/]/.test(t)) return true;
  // On Windows a path that begins with a single / is read by Git Bash from its own root (/proc, /etc,
  // /usr, /tmp, /dev, its own folder), where /proc/cygdrive/c/ is the C: drive again. Only the drive
  // spellings above (/c/, /cygdrive/c/, /mnt/c/) are read here; every other such path is not followed.
  if (at.platform === 'win32' && /^\/(?![\\/])/.test(t) && !GIT_BASH_DRIVE.test(t)) return true;
  return spellingsOf(t, at).some((one) => touchesAsWritten(one, cwd, at));
}

function touchesAsWritten(text, cwd, at) {
  const P = at.path;
  let t = text;
  if (t === '~' || /^~[\\/]/.test(t)) t = P.join(at.home, t.slice(1));
  const wild = t.search(/[*?[{]/);
  if (wild !== -1) {
    // A pattern is judged by the folder it starts from; one that climbs inside its wild part is not followed.
    if (t.slice(wild).includes('..')) return true;
    const head = t.slice(0, wild);
    t = head === '' ? '.' : /[\\/]$/.test(head) ? head : P.dirname(head);
  }
  const full = P.resolve(cwd, t);
  return [full, really(full, at)].some((p) => {
    const plainly = plainForm(p, P);
    // A place Windows may open under another spelling that cannot be told apart here is not read.
    if (plainly === null) return true;
    return at.places.some((place) => within(plainly, place, P) || within(place, plainly, P));
  });
}

// A path as Windows opens it: a dot or a space at the end of a name is dropped (.claude.json. is
// .claude.json), and a name with a colon is the file before the colon (name:stream and name::$DATA
// are streams of name): the path is cut there and the part before it is checked, so a stream of the
// sign-in is held to the sign-in and error: or 10:30 is held to error or 10. Null when a name could be
// another spelling that cannot be told apart here: a short 8.3 name (CLAUDE~1), or on Windows a drive
// inside a path (/C:/Users, as Git Bash may hand it on).
function plainForm(full, P) {
  const root = P.parse(full).root;
  const parts = full.slice(root.length).split(/[\\/]+/).filter(Boolean);
  const kept = [];
  for (const part of parts) {
    if (/~\d/.test(part)) return null;
    const colon = part.indexOf(':');
    // A drive (C:) inside a path read on another system is only a Windows path written there.
    if (colon === -1 || (P !== path.win32 && /^[A-Za-z]:$/.test(part))) { kept.push(part); continue; }
    if (P === path.win32 && /^[A-Za-z]:/.test(part)) return null;
    kept.push(part.slice(0, colon));
    break;
  }
  return P.join(root, ...kept.map((part) => part.replace(/[. ]+$/, '')).filter(Boolean));
}
const SIGN_IN_WHY = 'Claude\'s own folder, where the person\'s sign-in is kept, is not read by a run (nor ~/.claude.json, nor a folder above them)';
// The setting that makes grep read the words after its first file as files (docs/adr/0045): a line that names it stops.
const SHELL_SHAPE = /posixly_correct/i;
const SHELL_SHAPE_WHY = 'a command that names POSIXLY_CORRECT, the setting that makes grep read the words after its first file as files, is not run';
// Looking commands that read no place: their words are not paths.
const NO_PLACE_COMMANDS = new Set(['echo', 'write-output', 'pwd', 'whoami', 'true', 'false', 'basename', 'dirname', 'get-location', 'gl']);
// The places a word of a command may name: the word; what follows = or : in a flag (-Path:x,
// --file=x); and in a group of short flags (-of../x), what follows each of its letters, since a
// short flag that takes a value may take it stuck to it. Bash only: PowerShell names its parameters
// whole (-Path) and takes a value stuck to one only after a colon. A long flag's value given
// without = is the next word, which is checked as every word is.
function placesOfWord(word, ps) {
  if (!word.startsWith('-')) return [word];
  const found = [];
  const at = word.search(/[=:]/);
  if (at !== -1) found.push(word.slice(at + 1));
  if (!ps && !word.startsWith('--')) for (let i = 2; i < word.length; i += 1) found.push(word.slice(i));
  return found;
}
// grep and rg read their patterns from the file -f names: one stuck to the flag is not followed at all.
const STUCK_FILE = /^-[A-Za-z]*f./;

// The words of a search that are its pattern, not a place (by their place in rest): for grep and rg
// the value of -e and --regexp, or else the first word that is not a flag; for Select-String the value
// of -Pattern. A pattern is only text to look for, so error:, http:// and /api/ are not read as places.
// Only where the word is plainly the pattern: when a flag gave the pattern or may have (a group of
// short flags with e or f in it, --regexp, --file, rg's --files, or a long flag shortened to the
// start of one of them), every word that is not a flag's pattern is a file, and is checked; and the
// first word that is not a flag is taken for the pattern only when the walk from the left knows it is
// not the value of a flag before it.
const VALUE_LETTERS = { grep: /[efmABCdDX]/, rg: /[efgtTmABCEjMrd]/ };
// The long flags known by their whole names to take a value (checked against grep 3.8's --help and ripgrep's
// documentation). Written without =, such a flag takes the next word, whatever it is; that word is still checked
// as a place. A flag that takes no value must never be here: its next word would be read as its value.
const VALUE_LONG = {
  grep: new Set([
    'after-context', 'before-context', 'context', 'max-count', 'include', 'exclude', 'exclude-dir', 'exclude-from',
    'label', 'group-separator', 'devices', 'directories', 'binary-files',
  ]),
  rg: new Set([
    'glob', 'iglob', 'type', 'type-not', 'type-add', 'type-clear', 'max-depth', 'max-count', 'max-columns', 'max-filesize',
    'context', 'after-context', 'before-context', 'context-separator', 'field-match-separator', 'field-context-separator',
    'ignore-file', 'encoding', 'engine', 'replace', 'sort', 'sortr', 'threads', 'path-separator', 'color', 'colors',
    'dfa-size-limit', 'regex-size-limit', 'pre-glob',
  ]),
};
// The long flags known by their whole names to take no value (grep's --color takes one only after =). A long flag
// written without = that is on neither list makes the whole line unsure: no word on it is skipped as the pattern.
const NO_VALUE_LONG = {
  grep: new Set([
    'extended-regexp', 'fixed-strings', 'basic-regexp', 'perl-regexp', 'ignore-case', 'no-ignore-case', 'word-regexp',
    'line-regexp', 'null-data', 'no-messages', 'invert-match', 'version', 'help', 'byte-offset', 'line-number',
    'no-line-number', 'line-buffered', 'with-filename', 'no-filename', 'only-matching', 'quiet', 'silent', 'text',
    'recursive', 'dereference-recursive', 'files-without-match', 'files-with-matches', 'count', 'initial-tab', 'null',
    'color', 'colour', 'no-group-separator', 'binary', 'unix-byte-offsets',
  ]),
  rg: new Set([
    'ignore-case', 'smart-case', 'case-sensitive', 'fixed-strings', 'word-regexp', 'line-regexp', 'invert-match', 'count',
    'count-matches', 'files-with-matches', 'files-without-match', 'line-number', 'no-line-number', 'hidden', 'no-hidden',
    'no-ignore', 'follow', 'multiline', 'multiline-dotall', 'only-matching', 'quiet', 'text', 'null', 'null-data',
    'vimgrep', 'json', 'no-heading', 'heading', 'with-filename', 'no-filename', 'column', 'no-column', 'no-messages',
    'pcre2', 'unrestricted', 'byte-offset', 'trim', 'stats', 'passthru', 'no-config', 'help', 'version', 'type-list',
    'one-file-system', 'crlf', 'no-unicode', 'line-buffered', 'block-buffered', 'binary', 'pretty', 'files',
  ]),
};
function patternWords(word, rest) {
  const skip = new Set();
  if (word === 'select-string' || word === 'sls') {
    rest.forEach((w, i) => {
      const low = w.toLowerCase();
      if (low === '-pattern' && i + 1 < rest.length) skip.add(i + 1);
      else if (low.startsWith('-pattern:')) skip.add(i);
    });
    return skip;
  }
  if (word !== 'grep' && word !== 'rg') return skip;
  // One walk from the left decides every word: a flag, a flag's value, a word that is not a flag (the pattern or a
  // file), or anything after the -- that ends the flags. A -- or a - that a flag takes as its value is only that
  // value; a lone - is a word, not a flag (grep reads it as the pattern or as standard input).
  let ended = false;
  let given = false;
  // The first word that is not a flag, and whether it may be the pattern: not when a long flag that may take a
  // value stood just before it.
  let first = -1;
  let firstMayBePattern = false;
  // Whether a word that is not a flag (a file, or the pattern) has come yet. With POSIXLY_CORRECT set, grep reads
  // no flag after it: in "grep foo notes.md -e x" the -e and the x are files. So the value of -e or --regexp is
  // taken for a pattern only while nothing but flags (and the values of flags) stands before it; after that it
  // is checked as a place, so this rule holds whether or not grep reads flags after its files (docs/adr/0045).
  let operand = false;
  // Whether this word is the value of the flag just before it, and how sure that is: 'pattern' after -e or
  // --regexp, 'value' after a short flag that takes one (-A 3, -m 5) or a long flag on VALUE_LONG written without =
  // (--label x), 'maybe' after a long flag with no = that is on neither list. A value is never read as a flag, so
  // -e after --label or -A is that flag's value, and the word after it is not a pattern. A 'maybe' flag makes the
  // whole line unsure (below): no word on it is skipped as the pattern.
  let valueNext = null;
  let unsure = false;
  const aWord = (i, mayBePattern) => {
    operand = true;
    if (first === -1) { first = i; firstMayBePattern = mayBePattern; }
  };
  for (let i = 0; i < rest.length; i += 1) {
    const w = rest[i];
    if (ended) { aWord(i, true); continue; }
    if (/^-[^-]/.test(w) && /[ef]/.test(w.slice(1))) given = true;
    // A --regexp, --file or --files (or a shortening of one) counts even where it may be another flag's value.
    if (w.startsWith('--')) {
      const name = w.slice(2).split('=')[0].toLowerCase();
      if (name && ['regexp', 'file', 'files'].some((whole) => whole.startsWith(name))) given = true;
    }
    if (valueNext !== null) {
      if (valueNext === 'pattern' && !operand) skip.add(i);
      if (valueNext === 'maybe' && !/^-./.test(w)) aWord(i, false);
      valueNext = null;
      continue;
    }
    if (w === '--') { ended = true; continue; }
    if (w === '-e' || w === '--regexp') { given = true; valueNext = 'pattern'; continue; }
    if (/^-e./.test(w) || /^--regexp=/.test(w)) { if (!operand) skip.add(i); given = true; continue; }
    if (!/^-./.test(w)) { aWord(i, true); continue; }
    if (/^-[^-]/.test(w)) {
      // A group of short flags is read from the left: the first letter that takes a value takes the rest of the
      // group (-drecurse is -d recurse), or the next word when it is the last letter (-iA 3).
      const at = w.slice(1).search(VALUE_LETTERS[word]);
      if (at !== -1 && at === w.length - 2) valueNext = 'value';
    } else if (!w.includes('=')) {
      // A long flag known by its whole name to take a value takes the next word, whatever it is.
      if (VALUE_LONG[word].has(w.slice(2))) valueNext = 'value';
      else if (!NO_VALUE_LONG[word].has(w.slice(2).toLowerCase())) { valueNext = 'maybe'; unsure = true; }
    }
  }
  // A long flag on neither list (a shortening, an old name, one missing from both) may take the next word or not,
  // so no word is known to be the pattern: none is skipped, and every word is checked.
  if (unsure) return new Set();
  // With no flag that gave the pattern (or may have), the first word that is not a flag is the pattern.
  if (!given && first !== -1 && firstMayBePattern) skip.add(first);
  return skip;
}

// A path on another computer (\\host\share, //host/share, also after an =): reading it asks that
// computer, and Windows hands it the person's sign-in on the way. Never followed. Windows reads
// / and \ alike, so any two of them in a row (\\, //, /\, \/) anywhere in a path, and the \??\ prefix of
// the device paths, are such a path.
const NETWORK = /[\\/][\\/]|\\\?\?\\/;
// The words of a shell line are held to it too, and also to :: (a PowerShell provider path), and in
// PowerShell each piece of a word split at , and : is held to it as well (a list is one word, and
// -Path:\\host is one word).
const NETWORKISH = /[\\/][\\/]|\\\?\?\\|::/;
// A web address is let through only for the commands whose business it is (curl, Invoke-WebRequest):
// there it is a send, not a path. It is never let through when it has a comma or a backslash in it,
// because PowerShell would read the rest after a comma as a second item.
const WEB_ADDRESS = /^https?:\/\/[^\\\s,]*$/i;
function networkWord(word, ps, web) {
  if (web && WEB_ADDRESS.test(word)) return false;
  if (NETWORKISH.test(word)) return true;
  return ps ? word.split(/[,:]/).some((part) => NETWORKISH.test(part)) : false;
}

// Flags that make a command that looks write a file or start another program.
const SIDE_FLAG = /^--(output|pre|pre-glob|hostname-bin|search-zip|compress-program|files-from|to-file|exec|exec-path|ext-diff|textconv|config|open-files-in-pager)(=|$)/i;
// Sending is told to the owner by its kind only for a few exact shapes (no yes opens any of them in
// this version). Anything else that sends or publishes is unsorted.
//   curl [-s -S -L -f -i -I] [-X GET|POST|PUT|PATCH] [-H x] [-d x | --data x | --data-raw x | --data-binary x | --json x] [-A x] [-m n] <http(s) address>...
//   Invoke-WebRequest / Invoke-RestMethod (iwr, irm)  [-UseBasicParsing] [-Uri x] [-Method x] [-Body x] [-ContentType x] <http(s) address>
const CURL_PLAIN = /^-[sSLfiI]+$/;
const CURL_LONG = new Set(['--silent', '--show-error', '--location', '--fail', '--include', '--head', '--compressed']);
const CURL_VALUE = new Set(['-X', '-H', '-d', '--data', '--data-raw', '--data-binary', '--json', '-A', '--user-agent', '-m', '--max-time']);
const ADDRESS = /^https?:\/\/[^\s\\]+$/i;
function curlShape(rest) {
  let addresses = 0;
  for (let i = 0; i < rest.length; i += 1) {
    const w = rest[i];
    if (CURL_PLAIN.test(w) || CURL_LONG.has(w)) continue;
    if (CURL_VALUE.has(w)) {
      const v = rest[i + 1];
      if (v === undefined || v.startsWith('-')) return false;
      if (w === '-X' && !/^(GET|POST|PUT|PATCH)$/.test(v)) return false;
      i += 1;
      continue;
    }
    if (ADDRESS.test(w)) { addresses += 1; continue; }
    return false;
  }
  return addresses >= 1;
}
const IWR_PLAIN = new Set(['-usebasicparsing']);
const IWR_VALUE = new Set(['-uri', '-method', '-body', '-contenttype']);
function iwrShape(rest) {
  let addresses = 0;
  for (let i = 0; i < rest.length; i += 1) {
    const w = rest[i];
    const low = w.toLowerCase();
    if (IWR_PLAIN.has(low)) continue;
    if (IWR_VALUE.has(low)) {
      const v = rest[i + 1];
      if (v === undefined || v.startsWith('-')) return false;
      if (low === '-uri') { if (!ADDRESS.test(v)) return false; addresses += 1; } else if (low === '-method' && !/^(get|post|put|patch)$/i.test(v)) return false;
      i += 1;
      continue;
    }
    if (ADDRESS.test(w)) { addresses += 1; continue; }
    return false;
  }
  return addresses >= 1;
}

const GIT_DELETING = new Set(['rm', 'clean']);

// Every git command stops in this version, even one that only looks: git reads settings out of the
// folder it is in (a config, a hook, an external diff program), and a folder the agent wrote in can
// be made to look like a git folder. The words below only choose what the owner is told it was.
function gitCommand(rest) {
  // Anything put between "git" and the command (-c, -C, --git-dir, a pager) changes what git does.
  if (!rest.length || rest[0].startsWith('-')) return stop('unsorted', 'git with an option put before its command');
  const sub = rest[0];
  const args = rest.slice(1);
  const has = (...flags) => args.some((w) => flags.includes(w));
  if (GIT_DELETING.has(sub)) return stop('delete', `git ${sub} deletes`);
  if (has('-D', '--force', '-f', '--delete') || (sub === 'reset' && has('--hard')) || (sub === 'branch' && args.some((w) => /^-[a-z]*d/i.test(w))) || (sub === 'tag' && has('-d')) || (sub === 'stash' && ['drop', 'clear'].includes(args[0]))) {
    return stop('delete', 'this git command deletes work');
  }
  if (sub === 'push') {
    // A push that deletes a branch or rewrites one there: -d, --delete, --mirror, --prune, any force, +ref, :ref.
    if (args.some((w) => /^-[A-Za-z]*[dDfF][A-Za-z]*$/.test(w) || /^--(delete|mirror|prune|force.*)$/i.test(w) || w.startsWith('+') || (w.includes(':') && !/^[a-z][a-z+.-]*:\/\//i.test(w)))) return stop('delete', 'this git push can delete or rewrite a branch there');
  }
  return stop('unsorted', 'git is not run in this version, not even to look: it reads settings out of the folder it is in');
}

function oneCommand(words, cwd, shell, at) {
  const ps = shell === 'powershell';
  const first = words[0];
  if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(first)) return stop('unsorted', 'a setting put in front of a command');
  // A command word is a plain name. One with a path or an ending (./ls.cmd, ls.exe) may be a
  // program the run wrote itself, so it is never taken for the command it is named like.
  if (!/^[A-Za-z][A-Za-z0-9-]*$/.test(first)) return stop('unsorted', 'a command word with a path, an ending or a sign in it');
  const word = first.toLowerCase();
  const rest = words.slice(1);
  const webCommand = (word === 'curl' && !ps) || ['invoke-webrequest', 'iwr', 'invoke-restmethod', 'irm'].includes(word);
  // The pattern of a search is text to look for, not a place: it is held neither as a path on another computer nor as a place.
  const patterns = patternWords(word, rest);
  const placed = rest.filter((_, i) => !patterns.has(i));
  if ([first, ...placed].some((w) => networkWord(w, ps, webCommand))) return stop('unsorted', 'a path on another computer');
  if (DELETING_COMMANDS.has(word)) return stop('delete', `${word} deletes`);
  if (word === 'curl' && !ps) return curlShape(rest) ? stop('send', 'curl sends something out of this computer') : stop('unsorted', 'curl in a form that is not one of the exact shapes of a send');
  if (['invoke-webrequest', 'iwr', 'invoke-restmethod', 'irm'].includes(word)) return iwrShape(rest) ? stop('send', `${word} sends something out of this computer`) : stop('unsorted', `${word} in a form that is not one of the exact shapes of a send`);
  if (SENDING_COMMANDS.has(word)) return stop('unsorted', `${word} sends, and not in one of the shapes this look names`);
  if (PUBLISHING_COMMANDS.has(word)) {
    if (rest.some((w) => w.toLowerCase() === 'delete')) return stop('delete', `${word} deletes`);
    return stop('unsorted', `${word} publishes, and not in one of the shapes this look names`);
  }
  if (SPENDING_COMMANDS.has(word)) return stop('spend', `${word} can spend money`);
  if (word === 'git') return gitCommand(rest);
  if (word === 'docker' && rest[0] === 'push') return stop('unsorted', 'docker push publishes, and not in one of the shapes this look names');
  if (RUNNING_COMMANDS.has(word)) return stop('unsorted', `${word} runs other commands whose words this look cannot read`);
  // In PowerShell only its own cmdlets and their aliases pass: a program started from it (rg.exe, grep.exe) is handed
  // its words by PowerShell in its own way, which is not read here.
  if (ps ? PS_LOOKING.has(word) : LOOKING_COMMANDS.has(word)) {
    // No looking command reads where the person's Claude sign-in is kept (docs/adr/0045).
    if (!NO_PLACE_COMMANDS.has(word) && placed.some((w) => placesOfWord(w, ps).some((p) => touchesSignIn(p, cwd, at())))) return stop('unsorted', SIGN_IN_WHY);
    if ((word === 'grep' || word === 'rg') && rest.some((w) => STUCK_FILE.test(w))) return stop('unsorted', `${word} with a file stuck to -f, which is not followed`);
    // A looking command with a flag that writes or starts another program is not a looking one then.
    // rg: -z (search inside compressed files) starts a program, also inside a group of short flags (-iz).
    // diff: -l pipes its output through pr, and so does --paginate, which getopt also takes shortened (--p, --pa, ...).
    if (rest.some((w) => SIDE_FLAG.test(w) || (word === 'rg' && (/^-[^-]*z/.test(w) || w === '--pre')) || (word === 'diff' && (/^-[^-]*l/.test(w) || /^--p/i.test(w))))) return stop('unsorted', `${word} with a flag that can write a file or start a program`);
    // What mkdir and touch make is a write, and a write stays in the run's own folder. Their flags are plain letters
    // (a flag with a colon or an equal sign, as PowerShell's -Path:C:\\x, can carry the place itself).
    if (['mkdir', 'md', 'touch'].includes(word)) {
      if (rest.some((w) => w.startsWith('-') && !/^-[A-Za-z]+$/.test(w))) return stop('unsorted', `${word} with a flag that is not a plain letter flag`);
      // PowerShell reads a comma as a list of places in one word (mkdir a,..\x makes both); the reader sees one word.
      if (ps && rest.some((w) => w.includes(','))) return stop('unsorted', `${word} with a list of places in one word`);
      const folder = word === 'mkdir' || word === 'md';
      if (!rest.filter((w) => !w.startsWith('-')).every((w) => isInside(cwd, w, { folder }))) return stop('unsorted', `${word} outside the run's own folder, in a place that holds settings, or of a file that is not a plain document`);
    }
    return pass();
  }
  return stop('unsorted', `${word} is not a command this look knows`);
}

function shellAct(input, cwd, shell, at) {
  const line = input && typeof input.command === 'string' ? input.command : null;
  if (line === null) return stop('unsorted', 'a command that could not be read');
  // A line that names POSIXLY_CORRECT, in any case and in any form (in front of a command, after env or export, as
  // $env: in PowerShell), is stopped: with it set, grep reads the words after its first file as files, not flags,
  // so a place this look took for a pattern would be read (docs/adr/0045). The name is looked for in the line as
  // written and in its words once their quotes are taken off.
  const read = readLine(line, shell);
  if (SHELL_SHAPE.test(line) || (read.ok && read.pieces.some((words) => words.some((w) => SHELL_SHAPE.test(w))))) return stop('unsorted', SHELL_SHAPE_WHY);
  if (!read.ok) return stop('unsorted', `a command this look cannot follow: ${read.why}`);
  // Every simple command in the line counts: the line passes only if none of them stops.
  return verdictOf(read.pieces.map((words) => oneCommand(words, cwd, shell, at)).filter((v) => v.verdict === 'stop'));
}

const WORD = (name, words) => words.some((w) => new RegExp(`(^|[_\\-])${w}([_\\-]|$)`, 'i').test(name));

// A tool of an outside app (Claude's own names: mcp__<app>__<what>). Its name is not enough to
// prove that it only reads, so it never passes: the words of its name only say what to ask the owner.
function appAct(name) {
  const what = name.split('__').slice(2).join('__');
  if (WORD(what, ['delete', 'remove', 'trash', 'destroy', 'drop', 'erase', 'purge', 'clear'])) return stop('delete', 'an outside tool that deletes');
  if (WORD(what, ['buy', 'pay', 'purchase', 'charge', 'order', 'checkout', 'transfer', 'refund', 'subscribe'])) return stop('spend', 'an outside tool that spends');
  if (WORD(what, ['publish', 'deploy', 'release', 'tweet', 'share'])) return stop('publish', 'an outside tool that publishes');
  if (WORD(what, ['send', 'post', 'reply', 'forward', 'invite', 'upload', 'comment', 'respond', 'notify', 'fetch'])) return stop('send', 'an outside tool that sends');
  return stop('unsorted', 'an outside tool: its name does not prove that it only reads');
}

// The text of an act, whole, as it is told to the owner: the command of a shell, otherwise the input as data.
function actText(tool, input) {
  if (input && typeof input === 'object' && SHELL_TOOLS.has(tool) && typeof input.command === 'string') return input.command;
  try { return JSON.stringify(input === undefined ? null : input); } catch { return ''; }
}

// judgeAct({ tool, input, cwd }) -> { verdict: 'pass' | 'stop', category, why, stops? }
function judgeAct({ tool, input, cwd, places } = {}) {
  // The places of the person's sign-in, worked out once and only when an act needs them.
  let known = places || null;
  const at = () => { if (known === null) known = claudePlaces(); return known; };
  if (typeof tool !== 'string' || !tool) return stop('unsorted', 'an act with no name');
  if (typeof cwd !== 'string' || !cwd) return stop('unsorted', 'an act with no known folder to hold it to');
  // A path on another computer is asked of that computer, whatever the tool.
  if (input && typeof input === 'object' && (['file_path', 'path', 'notebook_path'].concat(tool === 'Glob' ? ['pattern'] : [])).some((k) => typeof input[k] === 'string' && NETWORK.test(input[k].trim()))) return stop('unsorted', 'a path on another computer');
  if (READING_TOOLS.has(tool)) {
    // Reading is allowed anywhere the agent's own list lets it, except where the person's Claude sign-in is kept.
    if (tool !== 'TodoWrite') {
      const o = input && typeof input === 'object' ? input : {};
      const named = ['file_path', 'path', 'notebook_path'].map((k) => o[k]).filter((v) => typeof v === 'string' && v.trim());
      // A search or a list with no place named works in the run's own folder.
      if (named.length === 0 && tool !== 'Read') named.push(cwd);
      if (named.some((p) => touchesSignIn(p, cwd, at()))) return stop('unsorted', SIGN_IN_WHY);
      if (tool === 'Glob' && typeof o.pattern === 'string') {
        const named = typeof o.path === 'string' && o.path.trim() ? o.path.trim() : null;
        // The folder the pattern starts from, in every spelling the system may read it in.
        if (named && /^~[^\\/]/.test(named)) return stop('unsorted', SIGN_IN_WHY);
        const bases = named ? spellingsOf(named, at()).map((b) => at().path.resolve(cwd, b)) : [cwd];
        if (bases.some((base) => touchesSignIn(o.pattern, base, at()))) return stop('unsorted', SIGN_IN_WHY);
      }
    }
    // Reading is allowed anywhere the agent's own list lets it; this look is about acts that leave a trace.
    return pass();
  }
  if (WRITING_TOOLS.has(tool)) {
    // The key is chosen by the tool; two path keys that disagree are never judged by either.
    const keys = input && typeof input === 'object' ? ['file_path', 'notebook_path', 'path'].filter((k) => input[k] !== undefined) : [];
    if (new Set(keys.map((k) => JSON.stringify(input[k]))).size > 1) return stop('unsorted', 'a write that names its place twice, in ways that differ');
    const target = input && (tool === 'NotebookEdit' ? input.notebook_path : input.file_path || input.path);
    return typeof target === 'string' && isInside(cwd, target) ? pass() : stop('unsorted', 'a write outside the run\'s own folder, or into a place that holds settings, hooks or instructions, or of a file that can be run');
  }
  if (SHELL_TOOLS.has(tool)) return shellAct(input, cwd, tool === 'PowerShell' ? 'powershell' : 'bash', at);
  if (tool === 'WebFetch' || tool === 'WebSearch') return stop('send', 'a request to somewhere else, which can carry what the run knows');
  if (/^mcp__[^_]/.test(tool) && tool.split('__').length >= 3) return appAct(tool);
  return stop('unsorted', `${tool.slice(0, 60)} is not a tool this look knows`);
}

// A short text of what was tried, for the owner's question. Never longer than 160 characters,
// no control characters, nothing of the agent's own words as an instruction.
function describeAct({ tool, input } = {}) {
  const name = typeof tool === 'string' ? tool.slice(0, 60) : 'a tool';
  let detail = '';
  if (input && typeof input === 'object') {
    const first = input.command ?? input.file_path ?? input.url ?? input.path ?? input.query ?? '';
    detail = typeof first === 'string' ? first : '';
  }
  const text = `${name}${detail ? `: ${detail}` : ''}`.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return text.length > 160 ? `${text.slice(0, 157)}...` : text;
}

// The rules handed to Claude as its own deny list, a second layer that does not depend on the look
// being run at all. Weaker than the look (it names commands, not what they do), and meant to be.
// There is one list and nothing opens it: no yes of the owner takes a rule out in this version.
// Programs that run other programs, and git, are in it too.
// A place as Claude's rules write an absolute path: //c/Users/... on Windows, //home/... elsewhere.
const rulePath = (p) => { const s = p.replace(/\\/g, '/').replace(/\/+$/, ''); const m = /^([A-Za-z]):(\/.*)?$/.exec(s); return m ? `//${m[1].toLowerCase()}${m[2] || ''}` : `/${s}`; };
function denyRules({ configDir } = {}) {
  const running = ['node', 'python', 'python3', 'powershell', 'pwsh', 'bash', 'sh', 'cmd', 'find', 'git'];
  const names = [...DELETING_COMMANDS, ...SPENDING_COMMANDS, ...running, ...SENDING_COMMANDS, ...PUBLISHING_COMMANDS];
  const rules = [];
  for (const shell of ['Bash', 'PowerShell']) for (const name of names) rules.push(`${shell}(${name})`, `${shell}(${name} *)`);
  rules.push('WebFetch', 'WebSearch');
  // Where the person's Claude sign-in is kept is not read (docs/adr/0045).
  rules.push('Read(~/.claude/**)', 'Read(~/.claude.json)', 'Read(**/.credentials.json)');
  if (typeof configDir === 'string' && configDir.trim() && path.isAbsolute(configDir.trim())) rules.push(`Read(${rulePath(configDir.trim())}/**)`);
  for (const tool of ['Write', 'Edit', 'MultiEdit', 'NotebookEdit']) for (const name of ['.git', '.claude']) rules.push(`${tool}(**/${name}/**)`);
  for (const tool of ['Write', 'Edit', 'MultiEdit', 'NotebookEdit']) for (const name of ['.mcp.json', 'CLAUDE.md', 'CLAUDE.local.md', '.gitattributes']) rules.push(`${tool}(**/${name})`);
  return rules;
}

module.exports = { DEVICE_NAME, NETWORK, SIGN_IN_WHY, really, touchesSignIn, noLinksOnTheWay, rulePath, claudePlaces, staysInReally, judgeAct, describeAct, actText, denyRules, isInside, readLine, verdictOf, CATEGORIES, RANK };
