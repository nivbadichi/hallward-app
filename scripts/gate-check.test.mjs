import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { run, checkRtl, checkSecrets } from './gate-check.mjs';

function folder(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-check-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}
const say = () => { const lines = []; const out = (l) => lines.push(l); out.lines = lines; return out; };

test('a clean Hebrew file and a clean code file pass, exit 0', (t) => {
  const dir = folder(t, { 'a.md': '# כותרת\n\n- פריט ראשון\n| תא | תא שני |\n|---|---|\n| שם Claude באמצע | עוד |\n', 'b.js': 'const x = 1;\n' });
  const out = say();
  assert.equal(run(['--root', dir, dir], out), 0);
  assert.match(out.lines.at(-1), /nothing found/);
});

test('a key in a file fails the gate, exit 1, and the line says where', (t) => {
  const key = 'sk-ant-' + 'a'.repeat(30);
  const dir = folder(t, { 'src/app.js': `const k = "${key}";\n`, 'key.pem': 'x' });
  const out = say();
  assert.equal(run(['--check', 'secrets', '--root', dir, dir], out), 1);
  assert.match(out.lines[0], /^secrets: src[\\/]app\.js:1: looks like an Anthropic key/);
  assert.match(out.lines.at(-1), /does not pass/);
});

test('a private key block and a GitHub token are found; a made-up key in a test folder or marked as made up is not', (t) => {
  const dir = folder(t, {
    'x.txt': '-----BEGIN PRI' + 'VATE KEY-----\n',
    'y.md': 'token ghp_' + 'b'.repeat(36) + '\n',
    'test/z.js': 'const k = "sk-ant-' + 'c'.repeat(30) + '";\n',
    'ok.js': 'const k = "sk-ant-' + 'd'.repeat(30) + '"; // made-up\n',
  });
  const found = checkSecrets([path.join(dir, 'x.txt'), path.join(dir, 'y.md'), path.join(dir, 'test/z.js'), path.join(dir, 'ok.js')]);
  assert.deepEqual(found.map((f) => path.basename(f.file)).sort(), ['x.txt', 'y.md']);
});

test('Hebrew that breaks COPY-06 fails: a line that starts in English, a long dash, an exclamation mark, an emoji, a direction override', (t) => {
  const dir = folder(t, {
    'bad.md': [
      'Claude מותקן במחשב',
      'זה בסדר \u2014 אבל לא כאן',
      'עצור!',
      'כל הכבוד \u{1F600}',
      'שורה \u202Eהפוכה',
      'שורה תקינה',
    ].join('\n') + '\n',
  });
  const found = checkRtl([path.join(dir, 'bad.md')]);
  assert.deepEqual(found.map((f) => [f.line, f.what]), [
    [1, 'the line does not start with a Hebrew word'],
    [2, 'a long dash'],
    [3, 'an exclamation mark'],
    [4, 'an emoji'],
    [5, 'a direction-override character'],
  ]);
  const out = say();
  assert.equal(run(['--check', 'rtl', '--root', dir, dir], out), 1);
});

test('what is not in scope is left alone: English files, code fences, table rules, a Hebrew file with a tag line', (t) => {
  const dir = folder(t, {
    'en.md': 'Plain English! with a bang \u2014 and a dash\n',
    'he.md': '<div dir="rtl" lang="he">\n\n# התחלה\n\n```js\nconst a = 1; // עברית\n```\n\n|---|---|\n</div>\n',
  });
  assert.equal(run(['--check', 'rtl', '--root', dir, dir], say()), 0);
});

test('wrong use is exit 2: an unknown option, an unknown check, a missing path', (t) => {
  const dir = folder(t, { 'a.md': 'x\n' });
  assert.equal(run(['--nope'], say()), 2);
  assert.equal(run(['--check', 'magic', '--root', dir], say()), 2);
  assert.equal(run([path.join(dir, 'missing')], say()), 2);
});

test('the handbook and the Hebrew Quick Start of this repository pass the gate', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const out = say();
  assert.equal(run(['--check', 'rtl', '--root', root, path.join(root, 'docs', 'handbook'), path.join(root, 'docs', 'quick-start.he.md')], out), 0, out.lines.join('\n'));
});
