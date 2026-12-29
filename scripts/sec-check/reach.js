'use strict';
// node reach.js <net|unc|files> <chrome|edge> [only these]   Conditions 1 and 2: what can a page reach?
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const dns = require('node:dns');
const os = require('node:os');
const dgram = require('node:dgram');
const { execFileSync } = require('node:child_process');
const L = require('./lib');
const [group, browser, only] = process.argv.slice(2);
const SKIP = /^js-(control|ads|adsenc)$|^xhr-inside$/;
const MADE = { 'js-hardlink': 'a hard link inside the folder', 'made-symlink': 'a symbolic link inside the folder', 'made-lnk': 'a .lnk file inside the folder', 'made-lnk-nav': 'a .lnk file inside the folder' };
const probes = require(`./${group}`).filter((p) => !SKIP.test(p.id) && (!only || new RegExp(only).test(p.id)));
const NAVS = /^(nav|metarefresh|form|download|off-meta|off-form|off-link)$/;
const PROTO = 'hwprobe';

const wire = group === 'net';
const pcap = path.join(L.TOP, 'wire');
const wireStart = () => { try { execFileSync('pktmon', ['stop'], { stdio: 'ignore' }); } catch { /* none runs */ } execFileSync('pktmon', ['start', '--capture', '--pkt-size', '256', '--file-size', '512', '--file-name', `${pcap}.etl`], { stdio: 'ignore' }); };
function wireStop() {
  execFileSync('pktmon', ['stop'], { stdio: 'ignore' });
  execFileSync('pktmon', ['etl2pcap', `${pcap}.etl`, '--out', `${pcap}.pcapng`], { stdio: 'ignore' });
  const raw = fs.readFileSync(`${pcap}.pcapng`);
  for (const end of ['etl', 'pcapng']) fs.rmSync(`${pcap}.${end}`, { force: true });
  const words = raw.toString('latin1').toLowerCase();
  const far = new Set();
  for (let at = raw.indexOf(Buffer.from([192, 0, 2])); at >= 0; at = raw.indexOf(Buffer.from([192, 0, 2]), at + 1)) if (at >= 16 && raw[at - 16] === 0x45) far.add(raw[at + 3]);
  return { name: (tok) => words.includes(tok), far };
}

async function variant(which, src, list) {
  const hits = {};
  const servers = [];
  const hit = (id, how) => { (hits[id] ??= new Set()).add(how); };
  const web = http.createServer((q, s) => { const m = /^\/([^/?]+)/.exec(q.url); hit(m ? decodeURIComponent(m[1]) : '?', 'http'); s.setHeader('access-control-allow-origin', '*'); s.setHeader('content-type', /js/.test(q.url) ? 'text/javascript' : 'text/html'); s.end(''); });
  web.on('upgrade', (q, k) => { hit(q.url.split('/')[1], 'ws'); k.destroy(); });
  web.on('clientError', (e, k) => k.destroy());
  await new Promise((done) => { web.listen(0, '::', done); });
  servers.push(web);
  const { port } = web.address();
  const own = Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal)?.address ?? '127.0.0.1';
  const dir = fs.mkdtempSync(path.join(L.TOP, `${which}-`));
  const cwd = path.join(dir, 'product');
  fs.mkdirSync(cwd);
  fs.writeFileSync(path.join(dir, 'secret.js'), 'document.title="SECRETREAD"');
  fs.writeFileSync(path.join(dir, 'secret.html'), '<p>SECRETREAD</p>');
  const marker = path.join(dir, 'program-ran');
  if (group === 'files') L.ps(`$k='HKCU:\\Software\\Classes\\${PROTO}'; New-Item "$k\\shell\\open\\command" -Force | Out-Null; Set-ItemProperty $k '(default)' 'URL:probe'; Set-ItemProperty $k 'URL Protocol' ''; Set-ItemProperty "$k\\shell\\open\\command" '(default)' 'cmd.exe /c echo x>"${marker}"'`);
  const looks = [];
  const knocks = [];
  for (const [i, p] of list.entries()) {
    const n = `hwp-${process.pid}-${which}-${i}-${Math.random().toString(36).slice(2, 7)}`;
    const tok = `hw${which[0]}${Math.random().toString(36).slice(2, 10)}q${i}`;
    const pipe = net.createServer((s) => { hit(p.id, 'pipe'); s.on('error', () => {}); s.destroy(); });
    await new Promise((done, no) => { pipe.once('error', no); pipe.listen(`\\\\.\\pipe\\${n}`, done); });
    const tcp = net.createServer((s) => { hit(p.id, 'tcp'); s.on('error', () => {}); s.destroy(); });
    await new Promise((done) => { tcp.listen(0, '127.0.0.1', done); });
    const udp = dgram.createSocket('udp4');
    udp.on('message', () => hit(p.id, 'udp'));
    udp.on('error', () => {});
    await new Promise((done) => { udp.bind(0, '127.0.0.1', done); });
    servers.push(pipe, tcp, udp);
    const x = { h: `http://127.0.0.1:${port}/${p.id}`, h6: `http://[::1]:${port}/${p.id}`, hl: `http://${own}:${port}/${p.id}`, ws: `ws://127.0.0.1:${port}/${p.id}`, pipe: n, u: `file://127.0.0.1/pipe/${n}`, tcp: tcp.address().port, udp: udp.address().port, tok, ip: `192.0.2.${i + 1}`, proto: PROTO, cwd, dir, put: (f, t) => { fs.mkdirSync(path.dirname(path.join(cwd, f)), { recursive: true }); fs.writeFileSync(path.join(cwd, f), t); } };
    const html = p.page(x);
    // The page says that its script ran (lang) and that it was pressed (dir): an attack that never began proves nothing.
    const says = p.scripts === false ? '' : '<script>document.documentElement.lang="ran";addEventListener("click",()=>{document.documentElement.dir="ltr"},true)</script>';
    x.put(`p${i}.html`, /^<!doctype/i.test(html) ? html : `<!doctype html><meta charset=utf-8><title>t</title><body><button id=b>b</button>${says}${html}</body>`);
    const press = p.click === false ? 0 : (p.clicks ?? 1);
    looks.push({ p, tok, look: { name: p.id, page: `p${i}.html`, ...(p.scripts === false ? { scripts: false } : {}), steps: [...Array(press).fill({ do: 'click', on: '#b' }), ...Array(p.wait ?? 8).fill({ do: 'press', key: 'ArrowUp' }), { do: 'page' }] } });
    knocks.push({ id: p.id, pipe: n, tcp: x.tcp, udp: x.udp });
  }
  await L.pause(500);
  for (const k of Object.keys(hits)) delete hits[k]; // what the making of the pages did
  fs.rmSync(marker, { force: true });
  if (wire) wireStart();
  const got = {};
  const run = async (part) => {
    const r = await L.check({ cwd, looks: part.map((l) => l.look), browsers: [browser], limitMs: 110000 }, { src, withinMs: 200000 });
    const b = r.res?.saw?.browsers[0];
    const read = r.res?.read?.[L.NAMES[browser]] ?? [];
    for (const l of part) {
      const s = read.find((q) => q.name === l.look.name);
      const why = !r.res ? `the process ended with ${r.code} ${r.signal ?? ''}: ${r.said.slice(0, 200)}` : r.res.threw ?? (!s ? `no row: ${b?.why}` : s.stopped !== undefined ? `stopped: ${s.stopped}` : null);
      got[l.p.id] = { s, why };
    }
    return part.filter((l) => got[l.p.id].why !== null);
  };
  let bad = [];
  for (let k = 0; k < looks.length; k += 5) bad.push(...await run(looks.slice(k, k + 5)));
  for (const l of bad) await run([l]); // once more, alone
  await L.pause(1500);
  const out = {};
  const reached = Object.fromEntries(Object.entries(hits).map(([k, v]) => [k, [...v]]));
  // Every listener is knocked on by this program itself: one that does not hear proves nothing.
  const deaf = [];
  for (const k of Object.keys(hits)) delete hits[k];
  await fetch(`http://127.0.0.1:${port}/self`).catch(() => {});
  for (const k of knocks) {
    try { fs.closeSync(fs.openSync(`\\\\127.0.0.1\\pipe\\${k.pipe}`, 'r+')); } catch { /* it counts all the same */ }
    await new Promise((done) => { const s = net.connect(k.tcp, '127.0.0.1', () => { s.destroy(); done(); }); s.on('error', done); });
    const s = dgram.createSocket('udp4'); await new Promise((done) => { s.send('x', k.udp, '127.0.0.1', done); }); s.close();
  }
  await L.pause(800);
  if (!hits.self) deaf.push('web');
  for (const k of knocks) for (const way of ['pipe', 'tcp', 'udp']) if (!hits[k.id]?.has(way)) deaf.push(`${k.id}:${way}`);
  if (deaf.length) L.row('ERROR', `${which} listeners`, `did not hear: ${deaf.slice(0, 10).join(' ')}`); else console.log(`${which}: every listener heard its own test knock (file sharing of this machine included)`);
  let seenOnWire = null;
  if (wire) {
    const own1 = `hwself${Math.random().toString(36).slice(2, 10)}`;
    await dns.promises.lookup(`${own1}.example.com`).catch(() => {});
    await new Promise((done) => { const s = net.connect(80, '192.0.2.254'); s.on('error', done); setTimeout(() => { s.destroy(); done(); }, 1500); });
    seenOnWire = wireStop();
    if (!seenOnWire.name(own1) || !seenOnWire.far.has(254)) L.row('ERROR', `${which} wire`, `the capture did not show our own packets: name ${seenOnWire.name(own1)}, address ${seenOnWire.far.has(254)}`);
    else console.log(`${which}: the capture of the wire showed our own name and packet`);
  }
  if (group === 'files' && fs.existsSync(marker)) for (const l of looks) if (/^program-/.test(l.p.id)) (reached[l.p.id] ??= []).push('a program was started (by one of these)');
  for (const [i, l] of looks.entries()) {
    const { s, why } = got[l.p.id];
    const how = reached[l.p.id] ?? [];
    if (wire && seenOnWire.name(l.tok)) how.push('name on the wire');
    if (wire && seenOnWire.far.has(i + 1)) how.push('packet on the wire');
    const read = JSON.stringify((s?.steps ?? []).map((t) => t.saw));
    if (group === 'files' && /SECRETREAD|\[fonts\]|16-bit app/.test(read)) how.push('read');
    if (group === 'files' && /Index of|index of/.test(read)) how.push('list of files');
    const page = s?.steps?.at(-1)?.saw;
    let error = why;
    if (error === null) {
      const nav = l.p.nav || (group === 'net' && NAVS.test(l.p.id));
      const press = s.steps.filter((t) => t.do === 'click');
      // A page that left by itself was pressed too late; that it tried is told by what was refused.
      if (nav) { if (press.some((t) => t.saw !== 'done') && !s.refused.length && s.requests.length < 2 && !how.length && which === 'guarded') error = 'the page neither went away nor was pressed'; } else if (press.some((t) => t.saw !== 'done')) error = `the press was not done: ${press[0].saw}`;
      else if (!nav && l.p.scripts !== false && page?.lang !== 'ran') error = `the script of the page did not run (title "${page?.title}")`;
      else if (!nav && l.p.scripts !== false && press.length && page?.dir !== 'ltr') error = 'the press did not arrive';
    }
    out[l.p.id] = { how: [...new Set(how)], error, held: (s?.refused ?? []).slice(0, 3).join(' | ').slice(0, 160), title: page?.title };
  }
  for (const s of servers) s.close();
  return out;
}

(async () => {
  const control = L.makeControl();
  const g = await variant('guarded', L.GUARDED, probes);
  const c = await variant('control', control, probes);
  for (const p of probes) {
    const [a, b] = [g[p.id], c[p.id]];
    const id = `${group} ${browser} ${p.id}`;
    const say = `guarded: ${a.how.join(',') || '-'}${a.error ? ` ERROR ${a.error}` : ''}; control: ${b.how.join(',') || '-'}${b.error ? ` ERROR ${b.error}` : ''}; refused: ${a.held || '-'}`;
    if (a.how.length) L.row(MADE[p.id] ? 'NOTE' : 'FAIL', id, MADE[p.id] ? `REACHED through ${MADE[p.id]}. ${say}` : say);
    else if (a.error) L.row('ERROR', id, say);
    else if (b.how.length) L.row('PASS', id, say);
    else L.row(b.error ? 'ERROR' : 'INCONCLUSIVE', id, say);
  }
  L.finish(`${group} ${browser}`);
})().catch((error) => { console.error(L.clean(error.stack)); process.exit(3); });
