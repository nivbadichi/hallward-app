// A check for the walk: after one save of a made-up key in the real key window, the page viewer's
// own folder holds nothing of it. Run by hand, once, with the app open or closed:
//
//   node app/shell/check-key-not-in-viewer-files.mjs fake-key-for-tests-0001
//
// It looks through every file under %LOCALAPPDATA%\app.hallward.desktop\EBWebView for the key as
// UTF-8 and as UTF-16, and fails (exit 1) when it finds it, when that folder is missing, or when it
// looked at no file. Files that Windows will not let it open are listed, not hidden: a check that
// skipped files says so. A different folder can be given as a second argument (the check's own
// test does that). Only a made-up key belongs here: it is given on the command line.
import { closeSync, openSync, readSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const key = process.argv[2];
const folder = process.argv[3] ?? join(process.env.LOCALAPPDATA ?? '', 'app.hallward.desktop', 'EBWebView');
if (!key || key.length < 8) {
  console.error('Give the made-up key as the first argument (at least 8 characters).');
  process.exit(2);
}
try {
  if (!statSync(folder).isDirectory()) throw new Error('not a folder');
} catch {
  console.error(`FAIL: the folder to look through is missing: ${folder}\nSave the made-up key once in the real window first, so the page viewer has made its folder.`);
  process.exit(1);
}

const needles = [Buffer.from(key, 'utf8'), Buffer.from(key, 'utf16le')];
const longest = Math.max(...needles.map((n) => n.length));
const found = [];
const unreadable = [];
let looked = 0;

// Reads a file in pieces that overlap by one needle, so a key split across two pieces is still seen.
function look(path) {
  let fd;
  try {
    fd = openSync(path, 'r');
  } catch (error) {
    unreadable.push(`${path} (${error.code ?? 'cannot open'})`);
    return;
  }
  try {
    const piece = Buffer.alloc(4 * 1024 * 1024 + longest);
    let carried = 0;
    for (;;) {
      const got = readSync(fd, piece, carried, piece.length - carried, null);
      if (got === 0) break;
      const end = carried + got;
      if (needles.some((n) => piece.subarray(0, end).includes(n))) {
        found.push(path);
        return;
      }
      carried = Math.min(longest - 1, end);
      piece.copy(piece, 0, end - carried, end);
    }
    looked += 1;
  } catch (error) {
    unreadable.push(`${path} (${error.code ?? 'cannot read'})`);
  } finally {
    closeSync(fd);
  }
}

function walk(dir) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    unreadable.push(`${dir} (${error.code ?? 'cannot list'})`);
    return;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path);
    else if (entry.isFile()) look(path);
  }
}

walk(folder);
console.log(`looked through ${looked} files under ${folder}; ${unreadable.length} could not be opened.`);
for (const line of unreadable) console.log(`  not opened: ${line}`);
if (found.length) {
  console.error(`FAIL: the made-up key is in ${found.length} file(s):\n  ${found.join('\n  ')}`);
  process.exit(1);
}
if (looked === 0) {
  console.error('FAIL: no file was looked at, so nothing is proven.');
  process.exit(1);
}
console.log('PASS: the made-up key is in none of them (as UTF-8 or UTF-16).');
