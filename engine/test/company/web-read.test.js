'use strict';
// Reading a site, with a local server standing in for the public one. The names look public and lead to
// a public address by the `lookup` seam; `connect` carries the bare connection to the local server and
// says it arrived where it was sent. Everything between the two is the product's own code.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const zlib = require('node:zlib');
const { readSite, readHtml, linksToFollow, robotsAllow, importsOf, LIMITS } = require('../../src/company/web-read');

// Time of this process, not of the clock on the wall: a busy computer must not decide the result.
const spent = () => { const { user, system } = process.cpuUsage(); return (user + system) / 1000; };

const PUBLIC = '93.184.216.34';

async function site(t, routes) {
  const asked = [];
  const server = http.createServer((req, res) => {
    asked.push({ host: req.headers.host, url: req.url, method: req.method, headers: req.headers });
    const route = routes[`${req.headers.host}${req.url}`] ?? routes[req.url];
    if (typeof route === 'function') { route(req, res); return; }
    if (route === undefined) { res.writeHead(404).end(); return; }
    const { status = 200, type = 'text/html; charset=utf-8', body = '', headers = {} } = typeof route === 'string' ? { body: route } : route;
    res.writeHead(status, { 'content-type': type, ...headers }).end(body);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const seams = {
    lookup: async () => [{ address: PUBLIC, family: 4 }],
    connect: ({ address }) => {
      const socket = net.connect({ host: '127.0.0.1', port: server.address().port });
      Object.defineProperty(socket, 'remoteAddress', { get: () => address });
      return socket;
    },
  };
  return { asked, read: (url, limits) => readSite(url, { ...seams, limits }) };
}

test('a site is read: first page, useful links of each kind, and nothing else', async (t) => {
  const page = (words) => `<title>${words}</title><p>${words} text</p>`;
  const { asked, read } = await site(t, {
    '/': `<html lang="he" dir="rtl"><title>דף &amp; בית</title><h1>שלום</h1>
      <a href="/logout">about logout</a><a href="/cart/delete">services</a><a href="/about.pdf">about</a>
      <a href="https://other.example.com/about">about</a><a href="/about?x=1">about</a>
      <a href="/%D7%90%D7%95%D7%93%D7%95%D7%AA">אודות</a><a href="/services">Services</a><a href="/services/one">Service one</a>
      <a href="/work">Our work</a><a href="/pricing">Pricing</a><a href="/contact">Contact</a><a href="/news">News</a>`,
    '/%D7%90%D7%95%D7%93%D7%95%D7%AA': page('about'), '/services': page('services'), '/work': page('work'), '/pricing': page('pricing'), '/contact': page('contact'),
  });
  const result = await read('https://cafe.example.com/'.replace('https', 'http'));
  assert.equal(result.status, 'read');
  assert.equal(result.reason, null);
  assert.equal(result.pages.length, 5);
  assert.deepEqual([result.pages[0].title, result.pages[0].lang, result.pages[0].dir, result.pages[0].ok], ['דף & בית', 'he', 'rtl', true]);
  assert.deepEqual(asked.map((r) => r.url), ['/robots.txt', '/', '/%D7%90%D7%95%D7%93%D7%95%D7%AA', '/services', '/work', '/pricing']);
  for (const { method, headers } of asked) {
    assert.equal(method, 'GET');
    for (const name of ['cookie', 'authorization', 'referer', 'origin']) assert.equal(headers[name], undefined);
  }
});

test('one failed page makes it partly read, with a reason in both languages', async (t) => {
  const { read } = await site(t, { '/': '<p>hi</p><a href="/about">About</a><a href="/contact">Contact</a>', '/contact': '<p>call</p>' });
  const result = await read('http://cafe.example.com/');
  assert.equal(result.status, 'partly');
  assert.equal(result.reason.code, 'some_pages');
  assert.deepEqual(result.pages.map((p) => p.reason && p.reason.code), [null, 'not_found', null]);
  assert.match(result.pages[1].reason.he, /[א-ת]/);
  assert.match(result.pages[1].reason.en, /[a-z]/);
});

test('encodings: gzip, brotli, windows-1255 and a charset said only in the page', async (t) => {
  const hebrew = Buffer.from([0xF9, 0xEC, 0xE5, 0xED]);
  const { read } = await site(t, {
    '/gz': { body: zlib.gzipSync('<p>zipped</p>'), headers: { 'content-encoding': 'gzip' } },
    '/br': { body: zlib.brotliCompressSync('<p>brotli</p>'), headers: { 'content-encoding': 'br' } },
    '/header': { type: 'text/html; charset=windows-1255', body: hebrew },
    '/meta': { type: 'text/html', body: Buffer.concat([Buffer.from('<meta charset="windows-1255"><p>'), hebrew]) },
    '/odd': { type: 'text/html; charset=no-such-thing', body: '<p>שלום</p>' },
    '/plain': { type: 'text/plain; charset=utf-8', body: 'a <b> line\nand another' },
  });
  for (const [path, text] of [['/gz', 'zipped'], ['/br', 'brotli'], ['/header', 'שלום'], ['/meta', 'שלום'], ['/odd', 'שלום'], ['/plain', 'a <b> line\nand another']]) {
    assert.equal((await read(`http://cafe.example.com${path}`)).pages[0].text, text, path);
  }
});

test('redirects are followed to a public site and the final address is kept', async (t) => {
  const { read } = await site(t, {
    'example.com/': { status: 301, headers: { location: 'http://www.example.com/home' } },
    'www.example.com/home': '<p>home</p>',
  });
  const result = await read('http://example.com');
  assert.deepEqual([result.status, result.pages[0].url], ['read', 'http://www.example.com/home']);
});

test('style sheets: linked, imported, inline and in attributes; no script, font or picture', async (t) => {
  const { asked, read } = await site(t, {
    'cafe.example.com/': `<link rel="stylesheet" href="/main.css"><link rel=stylesheet href="http://cdn.example.net/kit.css"><link rel="stylesheet" media="print" href="/print.css">
      <link rel="icon" href="/i.png"><link rel="preload" href="/f.woff2"><script src="/app.js"></script><style>body{color:#111}</style><img src="/p.png" alt=""><p style="color:red">hi</p>`,
    '/main.css': { type: 'text/css', body: '/* @import "/no.css"; */ @import url("part.css"); @font-face{src:url(/g.woff2)} a{color:blue}' },
    '/part.css': { type: 'text/css', body: '@import "/main.css"; h1{font-size:40px}' },
    'cdn.example.net/kit.css': { type: 'text/css', body: 'b{color:green}' },
  });
  const { status, sheets } = await read('http://cafe.example.com/');
  assert.equal(status, 'read');
  assert.deepEqual(sheets.map((s) => [s.kind, s.url, s.ok]), [
    ['inline', 'http://cafe.example.com/', true], ['attribute', 'http://cafe.example.com/', true],
    ['linked', 'http://cafe.example.com/main.css', true], ['import', 'http://cafe.example.com/part.css', true], ['linked', 'http://cdn.example.net/kit.css', true],
  ]);
  assert.deepEqual(asked.map((r) => r.url).filter((u) => !/robots|css|^\/$/.test(u)), []);
});

test('limits can be made smaller and never larger', async (t) => {
  const { asked, read } = await site(t, { '/': '<p>x</p><a href="/about">about</a>', '/about': '<p>y</p>', '/big': `<p>${'a'.repeat(LIMITS.bytes)}</p>` });
  assert.equal((await read('http://cafe.example.com/', { pages: 1 })).pages.length, 1);
  assert.equal(asked.length, 2);
  for (const limits of [{ bytes: 1e12 }, { bytes: Infinity }, { bytes: '9999999' }, { bytes: -1 }, null, 7]) {
    assert.equal((await read('http://cafe.example.com/big', limits)).reason.code, 'too_big');
  }
});

test('html to text: what is seen stays, what is hidden or run goes', () => {
  const cases = [
    ['<h2>Title</h2><ul><li>one<li>two</ul>', '## Title\n- one\n- two'],
    ['a<script>if (a < b) "</div>"</script>b<style>x{}</style>c<!-- no --><template>no</template>d', 'abcd'],
    ['<div hidden>no<div>no</div>no</div>yes', 'yes'],
    ['<p style="color:red; DISPLAY : none">no<p>yes', 'yes'],
    ['<ul><li hidden>no<ul><li>no</ul><li>yes</ul>after', '- yes\nafter'],
    ['<span aria-hidden="true">no</span><input hidden placeholder=no>yes', 'yes'],
    ['<label>Name</label><input placeholder="Full name"><input type=submit value=Send><button>Go</button>', '[field] Name\n[field] Full name\n[button] Send\n[button] Go'],
    ['<img alt="A cat" src=x><img alt="">', '[image: A cat]'],
    ['a\u200b\u202eb&#x202e;c&#8203;d\u{E0041}', 'abcd'],
    ['&lt;b&gt; 3 < 4 &#0; &#xD800; &nope;', '<b> 3 < 4 &nope;'],
    ['x<a href="never closed', 'x'],
    ['<SCRIPT>no</scriptx>no</SCRIPT >yes', 'yes'],
  ];
  for (const [html, text] of cases) assert.equal(readHtml(html).text, text, html);
  assert.equal(readHtml('<svg><title>icon</title></svg><title>Real</title>').title, 'Real');
});

test('html to text stays quick on a million characters of anything', () => {
  for (const piece of ['<', '<a ', '<!--', '<!', '&', '<a b="', '<a b=', '<div>', '<div hidden>', '</p>', '<title>', '<script>', '</script', '<a href=x>', '<p hidden><b>', '&#', '=', '<style>@import "', '\u0130<b>']) {
    const html = piece.repeat(Math.ceil(LIMITS.bytes / piece.length));
    const start = spent();
    readHtml(html);
    assert.ok(spent() - start < 3000, JSON.stringify(piece));
  }
});

test('links that act, download or leave are never chosen', () => {
  const home = new URL('https://example.com/');
  const bad = ['/logout', '/log-out', '/about/delete', '/contact/unsubscribe', '/services/add-to-cart', '/%6Cogout-about', '/about.zip', '/about.exe', 'javascript:about', 'mailto:contact@example.com', '//evil.example.net/about', 'http://example.com/about', '/about?delete=1', 'https://example.com:8443/about', '/wp-admin/about', '/אודות/מחק'];
  assert.deepEqual(linksToFollow(bad.map((href) => ({ href, words: 'about services' })), home, 4), []);
  assert.deepEqual(linksToFollow([{ href: '/x', words: 'התנתק אודות' }, { href: '/y', words: 'Contact' }], home, 4).map(String), ['https://example.com/y']);
});

test('robots.txt: groups, longest rule, wildcards', () => {
  const cases = [
    ['', '/a', true],
    ['User-agent: *\nDisallow: /', '/a', false],
    ['User-agent: *\nDisallow:', '/a', true],
    ['User-agent: Googlebot\nDisallow: /', '/a', true],
    ['User-agent: x\nUser-agent: *\nDisallow: /a\nAllow: /a/b', '/a/b/c', true],
    ['User-agent: x\nUser-agent: *\nDisallow: /a\nAllow: /a/b', '/a/c', false],
    ['User-agent: *\nDisallow: /*.php$', '/x/y.php', false],
    ['User-agent: *\nDisallow: /*.php$', '/x/y.php/z', true],
    ['User-agent: *\nDisallow: /אודות', '/%d7%90%d7%95%d7%93%d7%95%d7%aa', false],
    ['User-agent: *\nDisallow: /a\nUser-agent: HallWardReader\nDisallow: /b', '/a', true],
    ['User-agent: HallWardReader/1.0\nDisallow: /b # not here', '/b', false],
  ];
  for (const [text, path, allowed] of cases) assert.equal(robotsAllow(text, path), allowed, `${text} ${path}`);
});

test('imports are found at the start of a sheet', () => {
  assert.deepEqual(importsOf('@import "a.css";@import url(b.css) screen;@import url( \'c.css\' );'), ['a.css', 'b.css', 'c.css']);
  const start = spent();
  importsOf('/*'.repeat(500000)); importsOf('@import '.repeat(100000)); importsOf('/***'.repeat(200000));
  assert.ok(spent() - start < 2000);
});
