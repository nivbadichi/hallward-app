'use strict';
// The preview (docs/adr/0054): what was built for one project, shown in the person's own browser.
// It is a second listener, apart from the door: it holds no token of the door, answers no question
// about the company and changes nothing. One listener serves one project's folder, read only.
//
//   createPreviews({ base, say }) -> { open(view, folder) -> { ok: true, url } | { ok: false, refused }, close() }
//
// - It listens on 127.0.0.1 only, on a free port, and answers only requests addressed to it there.
// - Every address starts with 64 random hex characters; without them there is nothing but "not found".
// - GET and HEAD only. No listing of a folder. Only the kinds of file a site is made of.
// - The file is looked for by its real place on the disk, and that place must be exactly the one
//   asked for: a link, a short Windows name or another spelling of the same name is not served.
//   Nor is a file with a second name on the disk (a hard link), whose other name may lie anywhere.
//   Names that begin with a dot, the tests (test/) and the papers (docs/) at the top never are.
// - The page policy lets a page load only from this folder, make no request from a script and send no
//   form. It does not hold the page here: a script or a link can still take the browser to any address,
//   and put what the page knows into that address.

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const HOST = '127.0.0.1';
const POLICY = "default-src 'self' 'unsafe-inline' data: blob:; connect-src 'none'; form-action 'none'; frame-ancestors 'none'";
const KINDS = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
});
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const VERSION = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,63}$/;
const PATH_MAX = 1024;

const refusal = (rule, message) => ({ ok: false, refused: [{ rule, message }] });
const realPlace = (where) => { try { return fs.realpathSync.native(where); } catch { return null; } };
const isFolder = (where) => { try { return fs.statSync(where).isDirectory(); } catch { return false; } };

const isPlain = (stat) => stat.isFile() && stat.nlink === 1;

// The real file under `root` for a path written with "/", or null. `root` is already a real place.
function fileUnder(root, asked) {
  if (typeof asked !== 'string' || !asked || asked.length > PATH_MAX || /[\\:*?"<>|\u0000-\u001f\u007f]/.test(asked)) return null;
  const parts = asked.split('/');
  // A trailing dot or space is dropped by Windows, so such a name is another spelling of a file.
  if (parts.some((part) => !part || part.startsWith('.') || /[. ]$/.test(part))) return null;
  const lower = parts.map((part) => part.toLowerCase());
  if (lower[0] === 'docs' || lower[0] === 'test') return null;
  if (!Object.hasOwn(KINDS, path.extname(lower.at(-1)))) return null;
  const real = realPlace(path.join(root, ...parts));
  if (real === null || path.relative(root, real) !== parts.join(path.sep)) return null;
  try { return isPlain(fs.statSync(real)) ? real : null; } catch { return null; }
}

function createPreviews({ base, say = () => {} }) {
  const open = new Map(); // project -> { root, server, url }

  // The folder shown for a project: the release when there is one, else the project's accepted work.
  // `named` is a folder the store itself named, when it does. All of them are held to the project's own folder.
  function rootFor(view, named) {
    const client = view.client && view.client.id;
    if (![view.id, client].every((id) => typeof id === 'string' && ID.test(id))) return null;
    const top = realPlace(base);
    const own = realPlace(path.join(base, 'clients', client, view.id));
    if (top === null || own === null || path.relative(top, own) !== path.join('clients', client, view.id)) return null;
    const version = view.result && VERSION.test(String(view.result.version)) ? view.result.version : null;
    const places = [named, version && path.join(own, 'release', version), path.join(own, 'release'), path.join(own, 'repo')];
    const entry = (view.result && view.result.entry) || 'index.html';
    for (const place of places) {
      if (typeof place !== 'string' || !place) continue;
      const real = realPlace(place);
      if (real === null || !isFolder(real)) continue;
      const inside = path.relative(own, real);
      if (!inside || path.isAbsolute(inside) || inside.split(path.sep).some((part) => part.startsWith('.'))) continue;
      if (fileUnder(real, entry)) return { root: real, entry };
    }
    return null;
  }

  function answer(req, res, { root, prefix, host }) {
    const head = {
      'content-security-policy': POLICY,
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'cross-origin-resource-policy': 'same-origin',
      'cache-control': 'no-store',
    };
    const no = (status, words, more = {}) => { res.writeHead(status, { ...head, 'content-type': 'text/plain; charset=utf-8', ...more }); res.end(req.method === 'HEAD' ? undefined : words); };
    if (String(req.headers.host || '').toLowerCase() !== host) { no(403, 'Not here.'); return; }
    if (req.method !== 'GET' && req.method !== 'HEAD') { no(405, 'Only reading.', { allow: 'GET, HEAD' }); return; }
    let asked;
    try { asked = decodeURIComponent(String(req.url).split(/[?#]/)[0]); } catch { asked = ''; }
    const given = Buffer.from(asked.slice(1, 1 + prefix.length));
    const right = Buffer.from(prefix);
    const known = given.length === right.length && crypto.timingSafeEqual(given, right) && asked[0] === '/' && asked[1 + prefix.length] === '/';
    const file = known ? fileUnder(root, asked.slice(prefix.length + 2)) : null;
    if (file === null) { no(404, 'Not found.'); return; }
    let handle;
    let size;
    try {
      handle = fs.openSync(file, 'r');
      const stat = fs.fstatSync(handle);
      if (!isPlain(stat)) throw new Error('not a plain file');
      size = stat.size;
    } catch { if (handle !== undefined) fs.closeSync(handle); no(404, 'Not found.'); return; }
    res.writeHead(200, { ...head, 'content-type': KINDS[path.extname(file).toLowerCase()], 'content-length': size });
    if (req.method === 'HEAD' || size === 0) { fs.closeSync(handle); res.end(); return; }
    // No more than the length that was said, also when the file grows meanwhile.
    const body = fs.createReadStream(null, { fd: handle, start: 0, end: size - 1 });
    body.on('error', () => res.destroy());
    res.on('close', () => body.destroy());
    body.pipe(res);
  }

  const shut = (one) => new Promise((resolve) => { one.server.close(() => resolve()); one.server.closeAllConnections(); });

  return {
    async open(view, named = null) {
      const found = view ? rootFor(view, named) : null;
      if (!found) return refusal('nothing-to-show', 'there is nothing built in this project to open yet');
      const address = (one) => `${one.url}/${found.entry.split('/').map(encodeURIComponent).join('/')}`;
      const had = open.get(view.id);
      if (had && had.root === found.root) return { ok: true, url: address(had) };
      const prefix = crypto.randomBytes(32).toString('hex');
      const serving = { root: found.root, prefix, host: '' };
      const server = http.createServer((req, res) => answer(req, res, serving));
      const listens = await new Promise((resolve) => {
        server.once('error', () => resolve(false));
        server.listen(0, HOST, () => resolve(true));
      });
      if (!listens) return refusal('cannot-listen', 'the result could not be opened on this computer');
      server.on('error', (error) => say(`A preview failed: ${error.message}.`));
      serving.host = `${HOST}:${server.address().port}`;
      const one = { root: found.root, server, url: `http://${serving.host}/${prefix}` };
      // Another press may have opened it meanwhile, or an older folder was shown: only the newest stays.
      const before = open.get(view.id);
      open.set(view.id, one);
      if (before) await shut(before);
      return { ok: true, url: address(one) };
    },
    async close() {
      const all = [...open.values()];
      open.clear();
      await Promise.all(all.map(shut));
    },
  };
}

module.exports = { createPreviews, fileUnder, POLICY };
