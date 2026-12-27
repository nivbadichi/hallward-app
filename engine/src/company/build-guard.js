'use strict';
// The look before every act of a role of the company (docs/adr/0053).
//
// Like act-guard.js it is an allow-list and a rule, not a wall, and nobody's yes opens what it stops.
// It differs in two ways. Reading is held to the folders the run was given (the old look let a read go
// anywhere but the sign-in). And a builder may write source files, inside its own unit's folder only:
// it has no shell, so what it writes is run by the engine's own test runner and by nothing else.
//
//   judge({ mode, tool, input, cwd, roots, places }) -> { verdict: 'pass' | 'stop', category, why }
//     mode    'build' (source, never the tests), 'tests' (the tests and nothing else), 'review' or 'write' (reads only)
//     cwd     the unit's own folder; roots: every folder that may be read, cwd among them. Real, full paths.
//     places  the places of the person's Claude sign-in (act-guard.js claudePlaces), worked out when not given

const fs = require('node:fs');
const path = require('node:path');
const { isInside, DEVICE_NAME, NETWORK, SIGN_IN_WHY, really, touchesSignIn, noLinksOnTheWay, claudePlaces } = require('../act-guard');

const MODES = Object.freeze(['build', 'tests', 'review', 'write']);
const READING = Object.freeze(['Read', 'Grep', 'Glob', 'LS', 'TodoWrite']);
const WRITING = Object.freeze(['Write', 'Edit', 'MultiEdit']);
// Every key under which a tool may name a place. All that are there are judged, whichever the tool reads.
const PLACE_KEYS = Object.freeze(['file_path', 'path', 'notebook_path', 'filePath', 'directory', 'dir', 'cwd']);

const SOURCE_END = /\.(html|css|js|mjs|svg|md|txt|json|csv|webmanifest)$/;
// Beside the names act-guard refuses: instructions other agents read, dependency lists, and the set-up
// files a build tool runs by itself when somebody starts it in the folder.
const REFUSED_FILES = new Set(['agents.md', 'agents.local.md', 'gemini.md', 'copilot-instructions.md', 'requirements.txt', 'bower.json', 'lerna.json', 'nx.json', 'turbo.json', 'angular.json', 'project.json', 'import_map.json', 'jsr.json', 'netlify.json', 'now.json', 'renovate.json', 'gulpfile.js', 'gulpfile.mjs', 'gruntfile.js', 'jakefile.js']);
const TOOL_CONFIG = /\.(config|conf|setup|workspace)\.(js|mjs|json)$/;

const windows = process.platform === 'win32';
const stop = (why, category = 'unsorted') => ({ verdict: 'stop', category, why });
const pass = () => ({ verdict: 'pass', category: null, why: null });
const OUTSIDE = 'a place outside the folders this run was given';
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// Where `full` lies inside `root`, or null. Only plain letters are compared without case, and only on
// Windows: any other pair of letters that some rule folds together may be two different folders.
function inside(root, full) {
  const low = (s) => (windows ? s.replace(/[A-Z]/g, (c) => c.toLowerCase()) : s);
  const top = root.replace(/[\\/]+$/, '');
  if (low(full) === low(top)) return '';
  return low(full).startsWith(low(top) + path.sep) ? full.slice(top.length + 1) : null;
}

// A name folded as strictly as any system may read it, for comparing with a refused name.
const fold = (name) => name.normalize('NFKC').replace(/[. ]+$/, '').toUpperCase().toLowerCase();

// A place an act names, read the one way it can be read: { ok: true, full, rel, root } or { ok: false, why }.
function placeOf(text, { cwd, roots, places }) {
  const no = (why) => ({ ok: false, why });
  if (typeof text !== 'string' || !text) return no('a place that could not be read');
  if (text.length > 2000 || text !== text.trim() || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(text)) return no('a place with a sign in it that does not show');
  if (NETWORK.test(text)) return no('a path on another computer');
  if (text.startsWith('~')) return no(OUTSIDE);
  if (text.split(/[\\/]/).some((part) => part.replace(/[. ]+$/, '') === '' && part.startsWith('..'))) return no('a path that climbs (..)');
  // On Windows \x, /c/x and C:x are read in more than one way: only C:\x and a path with no root are followed.
  if (windows ? /^[\\/]|^[A-Za-z]:(?![\\/])/.test(text) : text.includes('\\')) return no('a path whose root is not plain');
  const full = path.resolve(cwd, text);
  let rel = null;
  const root = roots.find((r) => { rel = inside(r, full); return rel !== null; });
  if (root === undefined) return no(OUTSIDE);
  const parts = rel.split(path.sep).filter(Boolean);
  for (const part of parts) {
    const name = fold(part);
    if (!name || part.includes(':') || /[. ]$/.test(part) || /~\d/.test(part)) return no('a name that may be read as another file');
    if (DEVICE_NAME.test(name.split('.')[0].trim())) return no('the name of a device');
    if (name === '.git' || name === '.claude') return no('a folder that holds settings');
  }
  if (touchesSignIn(full, cwd, places())) return no(SIGN_IN_WHY);
  // No link of any kind on the way, and the real place still lies in the real folder.
  if (!noLinksOnTheWay(root, parts, false)) return no('a link, or a file that has a second name elsewhere');
  const real = windows ? fs.realpathSync.native : fs.realpathSync;
  let top;
  try { top = real(root); } catch { return no('a folder that is not there'); }
  if (inside(top, really(full, { path, realpath: real })) === null) return no(OUTSIDE);
  return { ok: true, full, rel: parts.join('/'), root };
}

// Why a file pattern is not followed, or null. Braces, brackets and back slashes are also read as if they
// were not there, so that "{.,x}./" and "[.][.]/" are seen for the .. they may become.
function patternProblem(text) {
  if (typeof text !== 'string' || !text || text.length > 2000 || /[\p{Cc}\p{Cf}]/u.test(text)) return 'a pattern that could not be read';
  const bare = text.replace(/[{}[\]()|,@+!\\]/g, '');
  if (text.includes('..') || bare.includes('..')) return 'a pattern that climbs (..)';
  if (/(^|[{,(|!])\s*([\\/~]|[A-Za-z]:)/.test(text) || /^\s*([\\/~]|[A-Za-z]:)/.test(bare) || NETWORK.test(text)) return 'a pattern that starts outside the folder';
  if (/(^|[\\/{,(|!])\.(git|claude)([\\/},)|]|$)/i.test(text)) return 'a folder that holds settings';
  return null;
}

function writeProblem(mode, place) {
  const parts = place.rel.split('/');
  const names = parts.map(fold);
  const last = names[names.length - 1];
  if (/[*?$~%"'<>|{}[\]`;&!#^\\:]/.test(place.rel)) return 'a file name with a sign in it that a program may read as more than a name';
  if (!isInside(place.root, parts.join(path.sep), { endings: SOURCE_END })) return 'a file that is not a plain source file, or a name that holds settings, hooks or instructions';
  if (REFUSED_FILES.has(last) || TOOL_CONFIG.test(last)) return 'a name that other programs read as settings or instructions';
  // Checked again folded: letters that only look like the plain ones do not make a new name here.
  if (!isInside(place.root, names.join(path.sep), { endings: SOURCE_END })) return 'a name that may be read as one that holds settings';
  if (names.includes('node_modules')) return 'a folder of outside packages, and none are installed in this version';
  if (names[0] === 'docs' && names[1] === 'hallward') return 'the engine\'s own records of the project';
  if (mode === 'build') return names[0] === 'test' ? 'the tests: the builder does not write what it is judged by' : null;
  const test = parts[0] === 'test' && ((parts.length > 1 && /\.test\.mjs$/.test(parts[parts.length - 1])) || (parts.length === 3 && parts[1] === 'fixtures'));
  return test ? null : 'a file that is not a test: this run writes only test/**/*.test.mjs and test/fixtures/*';
}

function judge({ mode, tool, input, cwd, roots, places } = {}) {
  if (!MODES.includes(mode)) return stop('a run with no known mode');
  if (typeof tool !== 'string' || !tool) return stop('an act with no name');
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd) || !Array.isArray(roots) || !roots.length || !roots.every((r) => typeof r === 'string' && path.isAbsolute(r))) return stop('an act with no known folder to hold it to');
  if (!isObject(input)) return stop('an act whose input could not be read');
  const writing = WRITING.includes(tool);
  if (!writing && !READING.includes(tool)) {
    const kind = /^Web/.test(tool) ? 'send' : 'unsorted';
    return stop(`${tool.slice(0, 60)} is not a tool this run has`, kind);
  }
  if (tool === 'TodoWrite') return pass();
  if (writing && mode !== 'build' && mode !== 'tests') return stop('a write by a run that only reads');

  let known = places || null;
  const at = { cwd, roots: writing ? [cwd] : roots, places: () => { if (known === null) known = claudePlaces(); return known; } };
  const named = PLACE_KEYS.filter((key) => input[key] !== undefined);
  const needs = writing || tool === 'Read' ? 'file_path' : null;
  if (needs && !named.includes(needs)) return stop('an act that does not name its file');
  for (const key of named) {
    const place = placeOf(input[key], at);
    if (!place.ok) return stop(place.why);
    const wrong = writing ? writeProblem(mode, place) : null;
    if (wrong) return stop(wrong);
  }
  // A search with no place named works in the run's own folder.
  if (!named.length) { const place = placeOf(cwd, at); if (!place.ok) return stop(place.why); }
  // Glob's pattern and Grep's glob are patterns of paths; Grep's pattern is only text to look for.
  for (const key of ['glob', ...(tool === 'Glob' ? ['pattern'] : [])]) {
    if (input[key] === undefined && key === 'glob') continue;
    const wrong = patternProblem(input[key]);
    if (wrong) return stop(wrong);
  }
  return pass();
}

module.exports = { judge, MODES, SOURCE_END };
