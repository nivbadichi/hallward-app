'use strict';
// Reads the public pages of a site a client points at (docs/plan/company-app.md, section 15; ADR-0055).
//
//   readSite(url, { limits }) -> { status: 'read'|'partly'|'failed', reason, pages: [{ url, title, text, ok, reason, lang, dir, traits }],
//     sheets: [{ url, page, kind: 'linked'|'import'|'inline'|'attribute', text, ok, reason }] }
//
// It never throws. A reason is null or { code, he, en }. An address and a page are a stranger's words:
// every address is checked before a connection and after it, on every redirect, and nothing on a page
// is run, submitted or followed except up to four plain links of the same site and its style sheets. Style
// sheets may stand on another public host; each goes through the very same checks. No script, font or
// picture is ever fetched. A style sheet that fails is said in `sheets` and does not fail the reading.
//
// THE TEST SEAM. `lookup` and `connect` stand in for the name service and for the bare TCP connection.
// They are functions handed over in code, so nothing written as JSON (settings, a request to the door)
// and nothing in the environment can supply them; no caller in the product passes them. They also loosen
// nothing: `connect` is only ever called with an address that has passed the check, and what it returns
// is checked again. There is no switch that allows a local address. `limits` can only make a limit smaller.

const http = require('node:http');
const net = require('node:net');
const tls = require('node:tls');
const os = require('node:os');
const zlib = require('node:zlib');
const dns = require('node:dns');
const { cleanText, oneLine, decodeEntities, firstChars, PAGE_CHARS } = require('./references');

const LIMITS = Object.freeze({ pages: 5, bytes: 1024 * 1024, redirects: 5, pageMs: 10000, siteMs: 40000, chars: PAGE_CHARS, sheets: 12, sheetBytes: 512 * 1024, allSheetBytes: 2 * 1024 * 1024 });
const HEADER_BYTES = 32 * 1024;
const ADDRESS_CHARS = 2048;
const AGENT_TOKEN = 'hallwardreader';
const USER_AGENT = 'Mozilla/5.0 (compatible; HallWardReader/1.0)';

const REASONS = {
  bad_address: ['הכתובת לא תקינה', 'The address is not valid'],
  scheme: ['אפשר לקרוא רק כתובות http ו-https', 'Only http and https addresses can be read'],
  credentials: ['יש בכתובת שם משתמש או סיסמה', 'The address holds a user name or a password'],
  port: ['הכתובת פונה לפתח לא רגיל', 'The address uses an unusual port'],
  not_public: ['הכתובת אינה של אתר ציבורי', 'The address is not a public site'],
  not_found_name: ['לא נמצא אתר בשם הזה', 'No site was found under this name'],
  no_answer: ['האתר לא ענה', 'The site did not answer'],
  bad_certificate: ['לא ניתן לוודא את זהות האתר', 'The identity of the site could not be verified'],
  too_slow: ['האתר ענה לאט מדי', 'The site was too slow'],
  too_big: ['העמוד גדול מדי', 'The page is too big'],
  too_many_redirects: ['האתר מעביר מכתובת לכתובת בלי סוף', 'The site keeps sending the reader on'],
  bad_redirect: ['האתר מעביר לכתובת לא תקינה', 'The site sends the reader to an address that is not valid'],
  downgrade: ['האתר מעביר לחיבור לא מוצפן', 'The site sends the reader to a connection that is not encrypted'],
  off_site: ['הקישור מוביל לאתר אחר', 'The link leads to another site'],
  robots: ['האתר מבקש שלא לקרוא אותו באופן אוטומטי', 'The site asks not to be read automatically'],
  needs_sign_in: ['העמוד דורש כניסה עם חשבון', 'The page needs a sign-in'],
  forbidden: ['האתר לא מרשה לקרוא את העמוד', 'The site does not allow the page to be read'],
  too_many_requests: ['האתר ביקש להפסיק לפנות אליו כרגע', 'The site asked not to be contacted for now'],
  not_found: ['העמוד לא קיים', 'The page does not exist'],
  site_error: ['יש תקלה באתר', 'The site has a fault'],
  wrong_type: ['זה לא עמוד טקסט', 'This is not a page of text'],
  bad_encoding: ['לא ניתן לפענח את העמוד', 'The page could not be decoded'],
  bad_answer: ['האתר ענה תשובה לא תקינה', 'The site gave an answer that is not valid'],
  no_text: ['לא נמצא טקסט בעמוד, ייתכן שהוא נבנה רק בדפדפן', 'No text was found; the page may be built only in a browser'],
  some_pages: ['חלק מהעמודים לא נקראו', 'Some of the pages were not read'],
  internal: ['הקריאה נכשלה', 'The reading failed'],
};
const seamsOf = ({ lookup, connect }) => ({ lookup: typeof lookup === 'function' ? lookup : systemLookup, connect: typeof connect === 'function' ? connect : systemConnect });
const reasonOf = (code) => { const [he, en] = REASONS[code]; return { code, he, en }; };

class Refusal extends Error {
  constructor(code) { super(code); this.code = code; }
}

// ---- which addresses are public -----------------------------------------------------------------

const CLOSED = new net.BlockList();
for (const [address, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
  ['168.63.129.16', 32], // a cloud's own service address inside its machines
]) CLOSED.addSubnet(address, bits, 'ipv4');
// IPv6 is the other way round: only global unicast is open, which leaves out loopback, unspecified,
// mapped, compatible, NAT64, unique local, link-local and multicast without naming them.
const OPEN6 = new net.BlockList();
OPEN6.addSubnet('2000::', 3, 'ipv6');
const CLOSED6 = new net.BlockList();
for (const [address, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) CLOSED6.addSubnet(address, bits, 'ipv6');

/** The one spelling of an address, or null. */
function canonical(address) {
  if (typeof address !== 'string' || address.includes('%')) return null;
  const family = net.isIP(address);
  if (family === 4) return address;
  return family === 6 ? new URL(`http://[${address}]/`).hostname.slice(1, -1) : null;
}

/** This computer's own networks. A public IPv6 address may still be this computer or the one beside it. */
function ownNetworks(interfaces) {
  // A list for each family: one list for both answers wrongly (a rule for ::1/128 also catches IPv4).
  const lists = { ipv4: new net.BlockList(), ipv6: new net.BlockList() };
  for (const { address, family, cidr } of Object.values(interfaces).flat()) {
    const type = family === 'IPv4' || family === 4 ? 'ipv4' : 'ipv6';
    const plainAddress = address.split('%')[0];
    lists[type].addAddress(plainAddress, type);
    const bits = Number(String(cidr || '').split('/')[1]);
    if (bits >= (type === 'ipv4' ? 8 : 32)) lists[type].addSubnet(plainAddress, type === 'ipv6' ? Math.min(bits, 64) : bits, type);
  }
  return { check: (address, type) => lists[type].check(address, type) };
}

function isPublic(address, own = null) {
  const one = canonical(address);
  if (!one) return false;
  if (net.isIPv4(one)) return !CLOSED.check(one, 'ipv4') && !(own && own.check(one, 'ipv4'));
  // An IPv4 address tunnelled inside a public IPv6 one (ISATAP).
  if (/(^|:)(0|200)?:5efe:/.test(one)) return false;
  return OPEN6.check(one, 'ipv6') && !CLOSED6.check(one, 'ipv6') && !(own && own.check(one, 'ipv6'));
}

const CLOSED_NAMES = new Set(['localhost', 'local', 'localdomain', 'internal', 'intranet', 'private', 'corp', 'home', 'lan', 'test', 'invalid', 'onion', 'i2p', 'alt', 'arpa']);

/** The address as this reader will use it, or a refusal. Says nothing yet about where the name leads. */
function checkAddress(value, base) {
  let url;
  if (typeof value !== 'string' || value.length > ADDRESS_CHARS) throw new Refusal('bad_address');
  try { url = new URL(value, base); } catch { throw new Refusal('bad_address'); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Refusal('scheme');
  if (url.username || url.password) throw new Refusal('credentials');
  if (url.href.length > ADDRESS_CHARS) throw new Refusal('bad_address');
  // The URL class leaves out the usual port, so what is left is unusual unless it is the other usual one.
  if (url.port && url.port !== '80' && url.port !== '443') throw new Refusal('port');
  if (url.hostname.endsWith('.')) url.hostname = url.hostname.replace(/\.+$/, '');
  url.hash = '';
  const bare = url.hostname.replace(/^\[|\]$/g, '');
  if (!net.isIP(bare)) {
    const labels = bare.split('.');
    if (labels.length < 2 || labels.some((label) => !label) || CLOSED_NAMES.has(labels.at(-1))) throw new Refusal('not_public');
  }
  return url;
}

// ---- one request --------------------------------------------------------------------------------

/** Everything one page opens, and the moment it all ends whether or not the other side has finished. */
function lifetime(ms) {
  const things = new Set();
  let over = false;
  let expire;
  const late = new Promise((resolve, reject) => { expire = reject; });
  late.catch(() => {});
  const end = () => { over = true; clearTimeout(timer); for (const thing of things) thing.destroy(); things.clear(); };
  /** Ends it early for a reason; whoever is waiting is told. `end` alone is for when nobody waits any more. */
  const stop = (code) => { expire(new Refusal(code)); end(); };
  const timer = setTimeout(() => stop('too_slow'), Math.max(1, ms));
  return {
    end,
    stop,
    /** Remembers a stream and listens for its errors for good: one that comes late must not end the program. */
    keep(thing) {
      thing.on('error', () => {});
      if (over) { thing.destroy(); throw new Refusal('too_slow'); }
      things.add(thing);
      return thing;
    },
    race(promise) { promise.catch(() => {}); return Promise.race([promise, late]); },
  };
}

const systemLookup = (name) => dns.promises.lookup(name, { all: true, verbatim: true });
const systemConnect = ({ address, port }) => net.connect({ host: address, port, autoSelectFamily: false });

const opened = (stream, event, code) => new Promise((resolve, reject) => {
  stream.once(event, resolve);
  stream.once('error', () => reject(new Refusal(code)));
  stream.once('close', () => reject(new Refusal(code)));
});

/** A bare connection to the very address that was checked. `url` has been through checkAddress. */
async function connectChecked(url, life, seams) {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const port = Number(url.port) || (url.protocol === 'https:' ? 443 : 80);
  let addresses;
  if (net.isIP(host)) addresses = [host];
  else {
    let answer;
    try { answer = await life.race(Promise.resolve(seams.lookup(host))); } catch (error) { throw error instanceof Refusal ? error : new Refusal('not_found_name'); }
    addresses = (Array.isArray(answer) ? answer : []).map((item) => item && item.address);
    if (!addresses.length) throw new Refusal('not_found_name');
  }
  // One closed address among open ones is enough to refuse the name.
  const own = ownNetworks(os.networkInterfaces());
  if (!addresses.every((address) => isPublic(address, own))) throw new Refusal('not_public');
  addresses = [...new Set(addresses.map(canonical))].sort((a, b) => net.isIP(a) - net.isIP(b)).slice(0, 4);

  let socket = null;
  for (const address of addresses) {
    const attempt = life.keep(seams.connect({ address, port }));
    try { await life.race(opened(attempt, 'connect', 'no_answer')); } catch (error) {
      attempt.destroy();
      if (error.code === 'too_slow') throw error;
      continue;
    }
    // Where it really arrived, not where it was sent.
    if (canonical(attempt.remoteAddress) !== address || !isPublic(attempt.remoteAddress, own)) { attempt.destroy(); throw new Refusal('not_public'); }
    socket = attempt;
    break;
  }
  if (!socket) throw new Refusal('no_answer');
  return socket;
}

/** The same, with the site's identity verified for https. */
async function openConnection(url, life, seams) {
  const socket = await connectChecked(url, life, seams);
  if (url.protocol !== 'https:') return socket;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  // rejectUnauthorized is said aloud: left out, an environment variable could switch it off.
  const secure = life.keep(tls.connect({ socket, host, servername: net.isIP(host) ? '' : host, rejectUnauthorized: true, minVersion: 'TLSv1.2', ALPNProtocols: ['http/1.1'] }));
  await life.race(opened(secure, 'secureConnect', 'bad_certificate'));
  if (!secure.authorized) throw new Refusal('bad_certificate');
  return secure;
}

function ask(url, socket, life) {
  return life.race(new Promise((resolve, reject) => {
    // No agent: nothing is pooled and no proxy is taken from the environment.
    const request = life.keep(http.request({
      createConnection: () => socket, method: 'GET', path: `${url.pathname}${url.search}`, setHost: false,
      maxHeaderSize: HEADER_BYTES, insecureHTTPParser: false,
      headers: { Host: url.host, 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml,text/plain;q=0.8,text/css;q=0.8', 'Accept-Language': 'he,en;q=0.8', 'Accept-Encoding': 'gzip, br', Connection: 'close' },
    }));
    const bad = () => reject(new Refusal('bad_answer'));
    request.once('response', (response) => resolve(life.keep(response)));
    request.once('upgrade', (response, upgraded) => { upgraded.destroy(); bad(); });
    request.once('error', bad);
    request.once('close', bad);
    request.end();
  }));
}

/** The body, counted as it arrives and again as it opens up, and stopped at `most` bytes. */
function bodyOf(response, most, life, cut) {
  const encoding = String(response.headers['content-encoding'] || 'identity').trim().toLowerCase();
  let opener = null;
  if (encoding === 'gzip' || encoding === 'x-gzip') opener = zlib.createGunzip();
  else if (encoding === 'br') opener = zlib.createBrotliDecompress();
  else if (encoding !== 'identity' && encoding !== '') throw new Refusal('bad_encoding');
  if (opener) life.keep(opener);
  const source = opener || response;
  return life.race(new Promise((resolve, reject) => {
    const chunks = [];
    let arrived = 0;
    let size = 0;
    let finished = false;
    const stop = (code) => { finished = true; response.destroy(); if (opener) opener.destroy(); reject(new Refusal(code)); };
    source.on('data', (chunk) => {
      if (finished) return;
      size += chunk.length;
      if (size > most) {
        if (!cut) { stop('too_big'); return; }
        chunks.push(chunk.subarray(0, chunk.length - (size - most)));
        finished = true;
        response.destroy();
        resolve(Buffer.concat(chunks));
        return;
      }
      chunks.push(chunk);
    });
    source.once('end', () => { finished = true; resolve(Buffer.concat(chunks)); });
    if (opener) {
      opener.once('error', () => { if (!finished) stop('bad_encoding'); });
      response.on('data', (chunk) => { arrived += chunk.length; if (arrived > most && !finished) stop('too_big'); });
      response.pipe(opener);
    }
    response.once('error', () => { if (!finished) stop('bad_answer'); });
    response.once('close', () => { if (!response.complete && !finished) stop('bad_answer'); });
  }));
}

/**
 * GET with its redirects, each one checked from the start. `before(url)` runs ahead of every request.
 * With `cut` (robots.txt) a body that is too long is cut instead of refused.
 */
async function fetchChecked(first, { life, seams, limits, before = null, most = limits.bytes, cut = false }) {
  let url = first;
  for (let hops = 0; ; hops += 1) {
    if (before) await before(url);
    const response = await ask(url, await openConnection(url, life, seams), life);
    const status = response.statusCode;
    if (![301, 302, 303, 307, 308].includes(status)) return { url, status, headers: response.headers, body: () => bodyOf(response, most, life, cut) };
    response.destroy();
    if (hops >= limits.redirects) throw new Refusal('too_many_redirects');
    if (!response.headers.location) throw new Refusal('bad_redirect');
    // Header bytes arrive as latin1; a site that sends raw UTF-8 means UTF-8.
    const next = checkAddress(Buffer.from(response.headers.location, 'latin1').toString('utf8'), url);
    if (url.protocol === 'https:' && next.protocol === 'http:') throw new Refusal('downgrade');
    url = next;
  }
}

// ---- robots.txt ---------------------------------------------------------------------------------

/** One way of writing a path, so that a rule and an address can be compared. */
const samePath = (value) => value.replace(/[^\x21-\x7E]+/g, (part) => encodeURIComponent(part))
  .replace(/%[0-9a-f]{2}/gi, (code) => { const char = String.fromCharCode(parseInt(code.slice(1), 16)); return /[A-Za-z0-9._~-]/.test(char) ? char : code.toUpperCase(); });

/** `*` is anything and a last `$` is the end. Walks forward only, so no pattern can make it slow. */
function ruleMatches(rule, path) {
  const toEnd = rule.endsWith('$');
  const parts = (toEnd ? rule.slice(0, -1) : rule).split('*');
  if (!path.startsWith(parts[0])) return false;
  let at = parts[0].length;
  if (parts.length === 1) return !toEnd || at === path.length;
  const last = toEnd ? parts.pop() : null;
  for (const part of parts.slice(1)) {
    const found = path.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  return last === null || (path.length - last.length >= at && path.endsWith(last));
}

function robotsAllow(text, path) {
  const groups = { '*': null, [AGENT_TOKEN]: null };
  let current = [];
  let naming = false;
  for (const raw of text.split(/\r\n?|\n/)) {
    const line = raw.split('#')[0];
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === 'user-agent') {
      if (!naming) current = [];
      naming = true;
      const name = value.toLowerCase().split('/')[0].trim();
      if (Object.hasOwn(groups, name)) { groups[name] ||= []; current.push(groups[name]); }
    } else if (key === 'allow' || key === 'disallow') {
      naming = false;
      if (value) for (const group of current) group.push({ allow: key === 'allow', rule: value });
    }
  }
  const target = samePath(path);
  let best = { length: -1, allow: true };
  for (const { allow, rule } of groups[AGENT_TOKEN] || groups['*'] || []) {
    const written = samePath(rule);
    if (written.length < best.length || (written.length === best.length && !allow)) continue;
    if (ruleMatches(written, target)) best = { length: written.length, allow };
  }
  return best.allow;
}

function robotsKeeper({ seams, limits }) {
  const known = new Map(); // origin -> the text, or the code of a refusal
  return async (url, life) => {
    if (!known.has(url.origin)) {
      const answer = await fetchChecked(new URL('/robots.txt', url), { life, seams, limits, most: Math.min(limits.bytes, 512 * 1024), cut: true });
      // No file means no wishes. A file the site will not show, or cannot, is read as a no.
      if ([401, 403, 429].includes(answer.status) || answer.status >= 500) known.set(url.origin, { code: 'robots' });
      else known.set(url.origin, { text: answer.status === 200 ? new TextDecoder().decode(await answer.body()) : '' });
    }
    const { code, text } = known.get(url.origin);
    if (code || !robotsAllow(text, `${url.pathname}${url.search}`)) throw new Refusal('robots');
  };
}

// ---- from HTML to text --------------------------------------------------------------------------

const set = (words) => new Set(words.split(' '));
const VOID = set('area base br col embed hr img input link meta param source track wbr');
const RAW = set('script style xmp iframe noembed noframes title textarea');
const DROPPED = set('template noscript svg math canvas object audio video');
const BLOCK = set('address article aside blockquote body br button caption dd details dialog div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr label legend li main menu nav ol option p pre section select summary table tbody td textarea tfoot th thead tr ul');
const INSIDE_P = set('br button label select option');
const HOLDERS = set('ul ol menu dl table select');
const OPEN_ENDED = { li: set('li'), dt: set('dt dd'), dd: set('dt dd'), tr: set('tr tbody tfoot'), td: set('td th tr tbody tfoot'), th: set('td th tr tbody tfoot'), option: set('option optgroup') };
const KEPT = set('href alt title style hidden aria-hidden aria-label type value placeholder lang dir rel download media content name role for id');

const LANDMARKS = set('main nav header footer');
const LANDMARK_ROLES = { main: 'main', navigation: 'nav', banner: 'header', contentinfo: 'footer' };

const isSpace = (code) => code === 32 || (code >= 9 && code <= 13);
const isLetter = (code) => (code >= 97 && code <= 122);

/** Reads one tag at `<`. Only moves forward; a tag that never closes takes the rest of the page with it. */
function readTag(html, lower, start) {
  const closing = html[start + 1] === '/';
  let i = start + (closing ? 2 : 1);
  const from = i;
  while (i < html.length && !isSpace(html.charCodeAt(i)) && html[i] !== '/' && html[i] !== '>') i += 1;
  const tag = { name: lower.slice(from, i), closing, selfClosed: false, attributes: Object.create(null), end: html.length };
  while (i < html.length) {
    const char = html[i];
    if (char === '>') { tag.end = i + 1; return tag; }
    if (char === '/') { tag.selfClosed = html[i + 1] === '>'; i += 1; continue; }
    if (isSpace(html.charCodeAt(i))) { i += 1; continue; }
    const nameFrom = i;
    i += 1; // a stray "=" may start a name
    while (i < html.length && !isSpace(html.charCodeAt(i)) && html[i] !== '/' && html[i] !== '>' && html[i] !== '=') i += 1;
    const name = lower.slice(nameFrom, i);
    while (i < html.length && isSpace(html.charCodeAt(i))) i += 1;
    let value = '';
    if (html[i] === '=') {
      i += 1;
      while (i < html.length && isSpace(html.charCodeAt(i))) i += 1;
      if (html[i] === '"' || html[i] === "'") {
        const close = html.indexOf(html[i], i + 1);
        if (close < 0) return { ...tag, name: '' };
        value = html.slice(i + 1, close);
        i = close + 1;
      } else {
        const valueFrom = i;
        while (i < html.length && !isSpace(html.charCodeAt(i)) && html[i] !== '>') i += 1;
        value = html.slice(valueFrom, i);
      }
    }
    if (KEPT.has(name) && !(name in tag.attributes)) tag.attributes[name] = decodeEntities(value);
  }
  return { ...tag, name: '' };
}

function isHidden({ name, attributes }) {
  if (name === 'html' || name === 'body') return false; // hidden only until a script shows it
  if ('hidden' in attributes || (attributes['aria-hidden'] || '').trim().toLowerCase() === 'true') return true;
  const style = (attributes.style || '').replace(/\/\*[^*]*\*\//g, '').replace(/\s+/g, '').toLowerCase();
  return /(?:^|;)(?:display:none|visibility:(?:hidden|collapse))/.test(style);
}

function readHtml(html) {
  // Only A to Z: a full toLowerCase can change the length and move every place after it.
  const lower = html.replace(/[A-Z]+/g, (part) => part.toLowerCase());
  const out = [];
  const links = [];
  const styles = []; // { href, media } or { text, media }, in the order of the page
  const attributeStyles = [];
  const traits = { images: 0, described: 0, svg: 0, canvas: 0, video: 0, webgl: 0, fields: 0, named_fields: 0, headings: 0, first_headings: 0, buttons: 0, landmarks: [], zoom_blocked: false };
  const landmarks = new Set();
  let base = null;
  let title = null;
  let lang = '';
  let dir = '';
  let skip = null; // inside something hidden or dropped: { name, depth, holders }
  let link = null;
  const say = (text) => { if (!skip) out.push(text); };
  const endLink = () => {
    if (link && links.length < 1000) links.push({ href: link.href, words: firstChars(oneLine(out.slice(link.from).join('')), 200) });
    link = null;
  };
  let i = 0;
  while (i < html.length) {
    const open = html.indexOf('<', i);
    if (open < 0) { say(decodeEntities(html.slice(i))); break; }
    if (open > i) say(decodeEntities(html.slice(i, open)));
    const next = html[open + 1];
    if (next === '!' || next === '?') {
      const comment = html.startsWith('<!--', open);
      const close = comment ? html.indexOf('-->', open + 2) : html.indexOf('>', open);
      if (close < 0) break;
      i = close + (comment ? 3 : 1);
      continue;
    }
    if (!isLetter(lower.charCodeAt(next === '/' ? open + 2 : open + 1))) { say('<'); i = open + 1; continue; }
    const tag = readTag(html, lower, open);
    i = tag.end;
    if (!tag.name) break;
    const { name, closing, attributes } = tag;

    // Raw text ends only at its own closing tag, whatever stands inside.
    if (!closing && RAW.has(name)) {
      let close = lower.indexOf(`</${name}`, i);
      while (close >= 0 && !/[\s/>]/.test(lower[close + name.length + 2] || '>')) close = lower.indexOf(`</${name}`, close + 1);
      const inside = html.slice(i, close < 0 ? html.length : close);
      i = close < 0 ? html.length : readTag(html, lower, close).end;
      if (name === 'title' && title === null && !skip) title = firstChars(oneLine(decodeEntities(inside)), 300);
      if (name === 'style' && !(skip && skip.name === 'template')) styles.push({ text: inside, media: attributes.media || '' });
      if (name === 'script' && /["']webgl2?["']/.test(inside)) traits.webgl += 1;
      if (name === 'textarea' && !skip) { traits.fields += 1; if (attributes['aria-label'] || attributes.id) traits.named_fields += 1; }
      continue;
    }

    if (skip) {
      let over = false;
      if (!closing && !VOID.has(name)) {
        if (skip.holders === 0 && skip.name === 'p' && BLOCK.has(name) && !INSIDE_P.has(name)) over = true;
        else if (skip.holders === 0 && OPEN_ENDED[skip.name] && OPEN_ENDED[skip.name].has(name)) over = true;
        else {
          if (name === skip.name) skip.depth += 1;
          if (HOLDERS.has(name)) skip.holders += 1;
        }
      } else if (closing) {
        if (name === skip.name) { skip.depth -= 1; if (skip.depth === 0) { skip = null; continue; } }
        if (HOLDERS.has(name)) {
          if (skip.holders > 0) skip.holders -= 1;
          else if (OPEN_ENDED[skip.name]) over = true;
        }
      }
      if (!over) continue;
      skip = null;
    }

    if (closing) {
      if (name === 'a') endLink();
      if (BLOCK.has(name)) say('\n');
      continue;
    }
    if (name === 'base' && base === null && attributes.href) base = attributes.href;
    if (name === 'link' && attributes.href && /(?:^|\s)stylesheet(?:\s|$)/i.test(attributes.rel || '') && !/alternate/i.test(attributes.rel)) styles.push({ href: attributes.href, media: attributes.media || '' });
    if (name === 'meta' && (attributes.name || '').toLowerCase() === 'viewport' && /user-scalable\s{0,5}=\s{0,5}(?:no|0)|maximum-scale\s{0,5}=\s{0,5}1(?:\.0)?(?![\d.])/i.test(attributes.content || '')) traits.zoom_blocked = true;
    if (attributes.style && attributeStyles.length < 2000) attributeStyles.push(attributes.style.replace(/[{}]/g, ''));
    if (name === 'svg' || name === 'canvas' || name === 'video') traits[name] += 1;
    if (LANDMARKS.has(name)) landmarks.add(name);
    else if (Object.hasOwn(LANDMARK_ROLES, attributes.role || '')) landmarks.add(LANDMARK_ROLES[attributes.role]);
    if (name === 'html') { lang = attributes.lang || lang; dir = attributes.dir || dir; }
    if (name === 'body') dir = dir || attributes.dir || '';
    if (isHidden(tag) || DROPPED.has(name)) {
      if (!VOID.has(name) && !(tag.selfClosed && (name === 'svg' || name === 'math'))) skip = { name, depth: 1, holders: 0 };
      continue;
    }
    if (BLOCK.has(name)) say('\n');
    if (name === 'img') { traits.images += 1; if (attributes.alt !== undefined) traits.described += 1; }
    if (name === 'button') traits.buttons += 1;
    if ((name === 'input' && !/^(?:hidden|submit|button|image|reset)$/i.test(attributes.type || '')) || name === 'select') { traits.fields += 1; if (attributes['aria-label'] || attributes.id) traits.named_fields += 1; }
    if (/^h[1-6]$/.test(name)) { traits.headings += 1; if (name === 'h1') traits.first_headings += 1; }
    if (/^h[1-6]$/.test(name)) say(`${'#'.repeat(Number(name[1]))} `);
    else if (name === 'li') say('- ');
    else if (name === 'button') say('[button] ');
    else if (name === 'label' || name === 'legend') say('[field] ');
    else if (name === 'a') {
      endLink();
      const rel = (attributes.rel || '').toLowerCase();
      if (attributes.href && !('download' in attributes) && !rel.includes('nofollow')) link = { href: attributes.href, from: out.length };
      if (attributes['aria-label']) say(` ${attributes['aria-label']} `);
    } else if (name === 'img' && attributes.alt && attributes.alt.trim()) say(` [image: ${oneLine(attributes.alt)}] `);
    else if (name === 'input') {
      const type = (attributes.type || 'text').toLowerCase();
      if (type === 'submit' || type === 'button') { if (attributes.value) say(`\n[button] ${oneLine(attributes.value)}\n`); } else if (type !== 'hidden') {
        const words = attributes['aria-label'] || attributes.placeholder;
        if (words) say(`\n[field] ${oneLine(words)}\n`);
      }
    }
  }
  endLink();
  // Line ends inside the source are only spaces; the ones that count were written as pieces of their own.
  const text = cleanText(out.map((part) => (part === '\n' || part.startsWith('\n[') ? part : part.replace(/[\r\n\u2028\u2029\u0085\v\f]+/g, ' '))).join(''))
    .split('\n').filter((line) => line && !/^(?:-|#{1,6}|\[button\]|\[field\])$/.test(line)).join('\n');
  return { title: title || '', lang: /^[a-z]{2,3}(?:-[a-z0-9]{1,8}){0,3}$/i.test(lang.trim()) ? lang.trim().toLowerCase() : null, dir: dir.trim().toLowerCase(), text, links, base, styles, attributeStyles, traits: { ...traits, landmarks: [...landmarks] } };
}

function directionOf(said, text) {
  if (said === 'rtl' || said === 'ltr') return said;
  const sample = text.slice(0, 5000);
  return (sample.match(/[\u0590-\u08FF]/g) || []).length > (sample.match(/[A-Za-z]/g) || []).length ? 'rtl' : 'ltr';
}

function decodeBody(bytes, contentType) {
  let label = (/charset\s{0,5}=\s{0,5}["']?([^\s"';,]{1,40})/i.exec(contentType) || [])[1];
  if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) label = 'utf-8';
  else if (bytes[0] === 0xFE && bytes[1] === 0xFF) label = 'utf-16be';
  else if (bytes[0] === 0xFF && bytes[1] === 0xFE) label = 'utf-16le';
  else if (!label) label = (/<meta[^>]{0,200}charset\s{0,5}=\s{0,5}["']?([^\s"'>;/]{1,40})/i.exec(bytes.subarray(0, 2048).toString('latin1')) || [])[1];
  let decoder;
  try { decoder = new TextDecoder(label || 'utf-8'); } catch { decoder = new TextDecoder(); }
  const text = decoder.decode(bytes);
  // A few wrong letters are a sloppy page; many are not text in this encoding at all.
  const wrong = text.split('\uFFFD').length - 1;
  if (wrong > 20 && wrong > text.length / 10) throw new Refusal('bad_encoding');
  return text;
}

// ---- which links to follow ----------------------------------------------------------------------

const USEFUL = [
  /about|who-?we-?are|our-?story|company|team|אודות|מי ?אנחנו|עלינו|הסיפור/,
  /service|solution|what-?we-?do|feature|שירות|פתרונות|מה אנחנו עושים|תכונות/,
  /portfolio|projects|case-?stud|gallery|our-?work|\bworks?\b|עבודות|פרויקט|פרוייקט|תיק|גלריה/,
  /product|catalog|menu|מוצר|קטלוג|תפריט/,
  /pricing|price|plans|מחיר|תעריפ|מסלולים/,
  /contact|צור ?קשר|צרו ?קשר|יצירת ?קשר|דברו ?איתנו/,
];
const ACTION = /log-?(?:out|off|in)|sign-?(?:out|off|in|up)|register|delete|remove|destroy|cart|basket|checkout|unsubscribe|subscribe|cancel|confirm|approve|download|wp-json|admin|\b(?:add|buy|order|pay|print|share|vote|edit|reset|account)\b|התנתק|התחבר|הרשמה|הרשם|כניסה|מחיקה|מחק|הסרה|הסר|ביטול|בטל|עגלה|לקופה|תשלום|הזמנה|(?:^|[^\u0590-\u05FF])סל(?:$|[^\u0590-\u05FF])/;
const PAGE_ENDING = /\.(?:html?|xhtml|php|aspx?|jsp)$/;

function decoded(value) {
  let now = value;
  for (let i = 0; i < 3; i += 1) { try { const next = decodeURIComponent(now); if (next === now) break; now = next; } catch { break; } }
  return now.toLowerCase();
}

function linksToFollow(links, home, most, base = home) {
  const seen = new Set([home.pathname.replace(/\/+$/, '')]);
  const good = [];
  for (const { href, words } of links) {
    let url;
    try { url = checkAddress(href.trim(), base); } catch { continue; }
    // A question mark in an address is where actions live, so those links are left alone.
    if (url.origin !== home.origin || url.search || url.href.length > 500) continue;
    const path = decoded(url.pathname).replace(/[_+]/g, '-');
    const key = url.pathname.replace(/\/+$/, '');
    const said = words.toLowerCase();
    if (seen.has(key) || ACTION.test(path) || ACTION.test(said)) continue;
    const file = path.split('/').at(-1);
    if (file.includes('.') && !PAGE_ENDING.test(file)) continue;
    const kind = USEFUL.findIndex((pattern) => pattern.test(path) || pattern.test(said));
    if (kind < 0) continue;
    seen.add(key);
    good.push({ url, kind, depth: path.split('/').filter(Boolean).length, place: good.length });
  }
  // One of each kind first, and of a kind the one nearest the front.
  good.sort((a, b) => a.depth - b.depth || a.place - b.place);
  const turn = new Map();
  for (const item of good) { item.turn = turn.get(item.kind) || 0; turn.set(item.kind, item.turn + 1); }
  return good.sort((a, b) => a.turn - b.turn || a.kind - b.kind).slice(0, most).map((item) => item.url);
}

// ---- the site -----------------------------------------------------------------------------------

const STATUS_CODES = { 401: 'needs_sign_in', 407: 'needs_sign_in', 403: 'forbidden', 451: 'forbidden', 429: 'too_many_requests', 404: 'not_found', 410: 'not_found' };

async function readPage(url, { ms, origin = null, robots, seams, limits }) {
  const life = lifetime(ms);
  try {
    const before = async (step) => {
      if (origin && step.origin !== origin) throw new Refusal('off_site');
      await robots(step, life);
    };
    const answer = await fetchChecked(url, { life, seams, limits, before });
    if (answer.status !== 200) throw new Refusal(STATUS_CODES[answer.status] || (answer.status >= 500 ? 'site_error' : 'bad_answer'));
    const contentType = String(answer.headers['content-type'] || '');
    const type = contentType.split(';')[0].trim().toLowerCase();
    if (!['text/html', 'text/plain', 'application/xhtml+xml'].includes(type) || /^\s*attachment/i.test(answer.headers['content-disposition'] || '')) throw new Refusal('wrong_type');
    const source = decodeBody(await answer.body(), contentType);
    const page = type === 'text/plain' ? { title: '', lang: null, dir: '', text: cleanText(source), links: [], base: null, styles: [], attributeStyles: [], traits: null } : readHtml(source);
    const text = firstChars(page.text, limits.chars);
    const reason = text ? null : reasonOf('no_text');
    // The page may move its own starting point; it is only ever the start of an address that is checked.
    let base = answer.url;
    if (page.base) try { base = checkAddress(page.base.trim(), answer.url); } catch { /* the address of the page stays */ }
    return { final: answer.url, base, links: page.links, styles: page.styles, attributeStyles: page.attributeStyles, page: { url: answer.url.href, title: page.title, text, ok: !reason, reason, lang: page.lang, dir: directionOf(page.dir, text), traits: page.traits } };
  } catch (error) {
    return { final: url, base: url, links: [], styles: [], attributeStyles: [], page: { url: url.href, title: '', text: '', ok: false, reason: reasonOf(error instanceof Refusal ? error.code : 'internal'), lang: null, dir: null, traits: null } };
  } finally {
    life.end();
  }
}

// ---- style sheets -------------------------------------------------------------------------------

/** The addresses a sheet brings in. They can only stand at its start, so only its start is looked at. */
function importsOf(css) {
  const found = [];
  const start = css.slice(0, 65536).replace(/\/\*(?:[^*]|\*(?!\/))*(?:\*\/|$)/g, ' ');
  for (const match of start.matchAll(/@import\s{0,20}(?:url\(\s{0,20})?(?:"([^"\n]{1,2048})"|'([^'\n]{1,2048})'|([^\s"'();]{1,2048}))/gi)) found.push(match[1] || match[2] || match[3]);
  return found;
}

const forScreens = (media) => !/^\s*(?:only\s+)?(?:print|speech)\b[^,]*$/i.test(media);

/** The style sheets of the pages that were read: at most `limits.sheets` of them, and so many bytes in all. */
async function readSheets(read, { ends, robots, seams, limits }) {
  const sheets = [];
  const seen = new Set();
  let left = limits.allSheetBytes;
  let fetched = 0;
  const waiting = [];
  const own = (item, kind, text) => {
    const cut = firstChars(text, Math.min(limits.sheetBytes, left)); // characters, never more than the bytes they came from
    if (!cut.trim() || seen.has(cut)) return;
    seen.add(cut);
    left -= cut.length;
    sheets.push({ url: item.page.url, page: item.page.url, kind, text: cut, ok: true, reason: null });
    if (kind === 'inline') for (const href of importsOf(cut)) waiting.push({ href, base: item.base, page: item.page.url, kind: 'import' });
  };
  for (const item of read) {
    if (!item.page.ok) continue;
    for (const style of item.styles) {
      if (!forScreens(style.media)) continue;
      if (style.href) waiting.push({ href: style.href, base: item.base, page: item.page.url, kind: 'linked' });
      else own(item, 'inline', style.text);
    }
    if (item.attributeStyles.length) own(item, 'attribute', item.attributeStyles.map((style) => `*{${style}}`).join('\n'));
  }
  while (waiting.length && fetched < limits.sheets && left > 0 && ends - performance.now() >= 1) {
    const { href, base, page, kind } = waiting.shift();
    let url = null;
    const life = lifetime(Math.min(limits.pageMs, ends - performance.now()));
    try {
      url = checkAddress(href.trim(), base);
      if (seen.has(url.href)) continue;
      seen.add(url.href);
      fetched += 1;
      if (base.protocol === 'https:' && url.protocol === 'http:') throw new Refusal('downgrade');
      const answer = await fetchChecked(url, { life, seams, limits, before: (step) => robots(step, life), most: Math.min(limits.sheetBytes, left) });
      if (answer.status !== 200) throw new Refusal(STATUS_CODES[answer.status] || (answer.status >= 500 ? 'site_error' : 'bad_answer'));
      const contentType = String(answer.headers['content-type'] || '');
      if (contentType.split(';')[0].trim().toLowerCase() !== 'text/css') throw new Refusal('wrong_type');
      const bytes = await answer.body();
      left -= bytes.length;
      const text = decodeBody(bytes, contentType || 'charset=utf-8');
      sheets.push({ url: answer.url.href, page, kind, text, ok: true, reason: null });
      // What a sheet brings in comes before the next page's sheets: it belongs to this one.
      waiting.unshift(...importsOf(text).map((next) => ({ href: next, base: answer.url, page, kind: 'import' })));
    } catch (error) {
      if (url === null) fetched += 1;
      sheets.push({ url: url ? url.href : '', page, kind, text: '', ok: false, reason: reasonOf(error instanceof Refusal ? error.code : 'internal') });
    } finally { life.end(); }
  }
  return sheets;
}

function tightened(wanted) {
  const limits = { ...LIMITS };
  for (const key of Object.keys(LIMITS)) {
    const value = wanted && Object.hasOwn(wanted, key) ? wanted[key] : null;
    if (Number.isInteger(value) && value >= (key === 'redirects' ? 0 : 1)) limits[key] = Math.min(value, LIMITS[key]);
  }
  return limits;
}

async function readSite(address, options) {
  try {
    const { limits: wanted, lookup, connect } = options || {};
    const limits = tightened(wanted);
    const seams = seamsOf({ lookup, connect });
    const ends = performance.now() + limits.siteMs;
    const robots = robotsKeeper({ seams, limits });
    const read = (url, origin) => readPage(url, { ms: Math.min(limits.pageMs, ends - performance.now()), origin, robots, seams, limits });

    const home = await read(checkAddress(typeof address === 'string' ? address.trim() : address), null);
    const pages = [home.page];
    const items = [home];
    if (!home.page.ok) return { status: 'failed', reason: home.page.reason, pages, sheets: [] };
    for (const url of linksToFollow(home.links, home.final, limits.pages - 1, home.base)) {
      if (ends - performance.now() < 1) break;
      const item = await read(url, home.final.origin);
      const { page } = item;
      if (pages.some((earlier) => earlier.url === page.url)) continue;
      pages.push(page);
      items.push(item);
      // Asked to stop: the rest of the site is left alone too.
      if (page.reason && page.reason.code === 'too_many_requests') break;
    }
    const stopped = pages.some((page) => page.reason && page.reason.code === 'too_many_requests');
    const sheets = await readSheets(items, { ends, robots, seams, limits: stopped ? { ...limits, sheets: 0 } : limits });
    const whole = pages.every((page) => page.ok);
    return { status: whole ? 'read' : 'partly', reason: whole ? null : reasonOf('some_pages'), pages, sheets };
  } catch (error) {
    return { status: 'failed', reason: reasonOf(error instanceof Refusal ? error.code : 'internal'), pages: [], sheets: [] };
  }
}

module.exports = { readSite, isPublic, ownNetworks, checkAddress, robotsAllow, readHtml, linksToFollow, importsOf, connectChecked, lifetime, seamsOf, LIMITS, REASONS };
