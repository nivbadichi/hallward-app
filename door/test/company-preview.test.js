'use strict';
// The preview listener (docs/adr/0054): one project's folder, read only, and nothing else of the disk.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tempFolder, ask } = require('./helpers');
const { createPreviews, POLICY } = require('../src/preview');

const VIEW = { id: 'p-1', client: { id: 'c-1' }, result: null };

async function shown(t, { release = false } = {}) {
  const base = path.join(tempFolder(t, 'hallward-preview-'), 'company');
  const project = path.join(base, 'clients', 'c-1', 'p-1');
  const write = (where, text) => { fs.mkdirSync(path.dirname(path.join(project, where)), { recursive: true }); fs.writeFileSync(path.join(project, where), text); };
  write('repo/index.html', '<p>accepted</p>');
  write('repo/css/site.css', 'p{}');
  write('repo/docs/hallward/prd.md', 'secret papers');
  write('repo/docs/guide.md', 'inside papers');
  write('repo/test/site.js', 'a test');
  write('repo/guide.md', 'open');
  write('repo/pages/docs/a.txt', 'a page of its own');
  write('repo/.env', 'x');
  write('repo/.git/config.txt', 'x');
  write('repo/run.exe', 'x');
  write('other.txt', 'outside');
  if (release) write('release/1.0.0/index.html', '<p>released</p>');
  fs.writeFileSync(path.join(base, 'company.txt'), 'the store');
  const previews = createPreviews({ base });
  t.after(() => previews.close());
  const made = await previews.open(release ? { ...VIEW, result: { version: '1.0.0', entry: 'index.html' } } : VIEW);
  assert.equal(made.ok, true, JSON.stringify(made));
  const url = new URL(made.url);
  const at = { host: url.hostname, port: Number(url.port) };
  const prefix = url.pathname.split('/')[1];
  const get = (where, more = {}) => ask(at, { path: `/${prefix}/${where}`, ...more });
  return { base, project, previews, url, at, prefix, get };
}

test('the entry and the site\'s own files are served, with the page policy and no cookie', async (t) => {
  const { url, get } = await shown(t);
  assert.equal(url.hostname, '127.0.0.1');
  assert.match(url.pathname, /^\/[0-9a-f]{64}\/index\.html$/);
  const page = await get('index.html');
  assert.equal(page.status, 200);
  assert.equal(page.raw, '<p>accepted</p>');
  assert.equal(page.headers['content-security-policy'], POLICY);
  assert.match(POLICY, /connect-src 'none'; form-action 'none'; frame-ancestors 'none'/);
  assert.equal(page.headers['x-content-type-options'], 'nosniff');
  assert.equal(page.headers['referrer-policy'], 'no-referrer');
  assert.equal(page.headers['set-cookie'], undefined);
  assert.equal(page.headers['access-control-allow-origin'], undefined);
  assert.equal((await get('css/site.css?v=1')).raw, 'p{}');
  assert.equal((await get('guide.md')).headers['content-type'], 'text/plain; charset=utf-8');
  assert.equal((await get('pages/docs/a.txt')).status, 200, 'only the top of the folder is closed');
  const head = await get('index.html', { method: 'HEAD' });
  assert.deepEqual([head.status, head.raw, head.headers['content-length']], [200, '', '15']);
});

test('nothing outside the folder, no paper of the company, no dot name, no listing', async (t) => {
  const { at, prefix, get } = await shown(t);
  for (const where of ['', 'css', 'css/', 'docs/', 'missing.html', 'docs/guide.md', 'Docs/guide.md', 'test/site.js', 'TEST/site.js', '.env', '.git/config.txt', 'run.exe',
    'docs/hallward/prd.md', 'DOCS/HallWard/prd.md', 'docs/hallward%2Fprd.md', 'docs/./hallward/prd.md', 'docs//hallward/prd.md', 'docs/hallward./prd.md', 'docs/hallward%20/prd.md', 'docs%5Challward%5Cprd.md', 'docs/HALLWA~1/prd.md',
    '../other.txt', '..%2Fother.txt', '%2e%2e/other.txt', '..%5Cother.txt', 'css/../../other.txt', '../../../../company.txt', '%2Fcompany.txt', 'C:/Windows/win.ini',
    'index.html::$DATA', 'index.html.', 'index.html%00.html', '%zz']) {
    const seen = await get(where);
    assert.equal(seen.status, 404, `${where}: ${seen.status}`);
    assert.equal(seen.raw, 'Not found.');
  }
  for (const where of ['/', '/index.html', `/${prefix}`, `/${prefix.slice(0, -1)}0x/index.html`, `/${'0'.repeat(64)}/index.html`, `//${prefix}/index.html`]) assert.equal((await ask(at, { path: where })).status, 404, where);
});

test('a link out of the folder, and a link within it, are not followed', async (t) => {
  const { project, get } = await shown(t);
  // A junction needs no special right on Windows; elsewhere it is an ordinary link.
  fs.symlinkSync(project, path.join(project, 'repo', 'up'), 'junction');
  fs.symlinkSync(path.join(project, 'repo', 'docs', 'hallward'), path.join(project, 'repo', 'papers'), 'junction');
  assert.equal(fs.readFileSync(path.join(project, 'repo', 'up', 'other.txt'), 'utf8'), 'outside', 'the link is there');
  for (const where of ['up/other.txt', 'papers/prd.md', 'up/repo/index.html']) assert.equal((await get(where)).status, 404, where);
});

test('a file with a second name on the disk is not served', async (t) => {
  const { project, get } = await shown(t);
  fs.linkSync(path.join(project, 'other.txt'), path.join(project, 'repo', 'hard.txt'));
  assert.equal((await get('hard.txt')).status, 404);
  assert.equal((await get('index.html')).status, 200);
});

test('only reading, and only when asked for by its own address', async (t) => {
  const { url, get } = await shown(t);
  for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH']) assert.equal((await get('index.html', { method })).status, 405, method);
  for (const host of ['evil.example', `evil.example:${url.port}`, 'localhost', `localhost:${url.port}`, '127.0.0.1']) assert.equal((await get('index.html', { setHost: false, headers: { host } })).status, 403, host);
});

test('the release is shown when there is one, the same address again, and each project has its own', async (t) => {
  const { get, previews, url, base } = await shown(t, { release: true });
  assert.equal((await get('index.html')).raw, '<p>released</p>');
  const again = await previews.open({ ...VIEW, result: { version: '1.0.0', entry: 'index.html' } });
  assert.equal(again.url, url.href);
  fs.cpSync(path.join(base, 'clients', 'c-1', 'p-1'), path.join(base, 'clients', 'c-1', 'p-2'), { recursive: true });
  const other = new URL((await previews.open({ ...VIEW, id: 'p-2' })).url);
  assert.notEqual(other.port, url.port);
  assert.notEqual(other.pathname, url.pathname);
});

test('a project with nothing built, a strange id or a folder named outside its own is not opened', async (t) => {
  const { previews, base, project } = await shown(t);
  for (const view of [null, { ...VIEW, id: 'p-7' }, { ...VIEW, id: '..' }, { ...VIEW, client: { id: '../c-1' } }, { ...VIEW, client: null }, { ...VIEW, result: { entry: '../other.txt' } }, { ...VIEW, result: { entry: 'docs/hallward/prd.md' } }]) {
    const seen = await previews.open(view);
    assert.equal(seen.refused && seen.refused[0].rule, 'nothing-to-show', JSON.stringify(view));
  }
  fs.rmSync(path.join(project, 'repo'), { recursive: true });
  fs.writeFileSync(path.join(base, 'index.html'), 'the company\'s own');
  assert.equal((await previews.open({ ...VIEW }, base)).ok, false, 'a folder above the project was served');
  assert.equal((await previews.open({ ...VIEW }, project)).ok, false, 'the whole project folder was served');
});
