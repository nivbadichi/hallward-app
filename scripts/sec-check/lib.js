'use strict';
// Temporary: attacks on the engine's own browser check (engine/src/company/page-check.js), on a throwaway machine of
// GitHub's. Nothing here may start a browser anywhere else.
if (process.env.GITHUB_ACTIONS !== 'true') { console.error('Runs on a GitHub machine only.'); process.exit(2); }
const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFileSync } = require('node:child_process');

const REPO = path.resolve(__dirname, '..', '..');
const ENGINE = path.join(REPO, 'engine');
const TOP = fs.mkdtempSync(path.join(fs.realpathSync.native(process.env.RUNNER_TEMP), 'sec-'));
const GUARDED = path.join(ENGINE, 'src');
const NAMES = { chrome: 'Chrome', edge: 'Edge' };
const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });
const ps = (script, more = {}) => execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { maxBuffer: 1 << 28, ...more }).toString();

// The same engine with its protection taken out. Never stored: made here, for one run.
function makeControl(more = null) {
  const to = path.join(TOP, more ? 'control-saving' : 'control', 'src');
  fs.cpSync(GUARDED, to, { recursive: true });
  const patch = (file, changes) => {
    const place = path.join(to, 'company', file);
    let text = fs.readFileSync(place, 'utf8');
    for (const [from, into] of changes) {
      const n = text.split(from).length - 1;
      if (n !== 1) throw new Error(`the control could not be made: ${n} matches in ${file} for ${from}`);
      text = text.replace(from, () => into);
    }
    fs.writeFileSync(place, text);
  };
  patch('page-check.js', [
    ['const ok = /^file:/i.test(request.url) && allowed(request.url);', 'const ok = true;'],
    ["quiet(talk.send('Fetch.failRequest', { requestId: m.params.requestId, errorReason: 'BlockedByClient' }, m.sessionId)); return; }", "quiet(talk.send('Fetch.continueRequest', { requestId: m.params.requestId }, m.sessionId)); return; }"],
    ['{ offline: true,', '{ offline: false,'],
    ["quiet(talk.send('Target.closeTarget', { targetId: other }));", ''],
    ['    off();', ''],
  ]);
  if (more) patch('page-check.js', [more]);
  patch('programs.js', [
    ["'--proxy-server=http://nowhere.invalid:9', '--proxy-bypass-list=<-loopback>', '--host-resolver-rules=MAP * ~NOTFOUND',", ''],
    ["'--disable-quic', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp', '--webrtc-ip-handling-policy=disable_non_proxied_udp', '--dns-prefetch-disable',", ''],
    ["'--disable-background-networking', ", ''],
    [", '--no-pings'", ''],
  ]);
  return to;
}

// The guarded engine with a few of its lines changed, to find where a cause lies.
function makeOther(name, changes) {
  const to = path.join(TOP, name, 'src');
  fs.cpSync(GUARDED, to, { recursive: true });
  const place = path.join(to, 'company', 'page-check.js');
  let text = fs.readFileSync(place, 'utf8');
  for (const [from, into] of changes) { if (text.split(from).length !== 2) throw new Error(`no single match for ${from}`); text = text.replace(from, () => into); }
  fs.writeFileSync(place, text);
  return to;
}

let jobs = 0;
// One check, in a Node process of its own, so that its death is seen and does not end this one.
function check(job, { src = GUARDED, withinMs = 400000, temp = null, onStart = null } = {}) {
  jobs += 1;
  const n = `job-${jobs}`;
  const place = path.join(TOP, n);
  const tempDir = temp ?? path.join(place, 'temp');
  fs.mkdirSync(tempDir, { recursive: true });
  fs.mkdirSync(place, { recursive: true });
  const given = { folder: path.join(place, 'pictures'), evidenceFile: path.join(place, 'evidence.txt'), ...job, src, out: path.join(place, 'out.json') };
  fs.writeFileSync(path.join(place, 'job.json'), JSON.stringify(given));
  return new Promise((done) => {
    const from = Date.now();
    const child = spawn(process.execPath, [path.join(__dirname, 'one.js'), path.join(place, 'job.json')], { env: { ...process.env, TEMP: tempDir, TMP: tempDir }, stdio: ['ignore', 'pipe', 'pipe'] });
    let said = '';
    for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { if (said.length < 4000) said += d; });
    const late = setTimeout(() => child.kill(), withinMs);
    onStart?.(child);
    child.on('exit', (code, signal) => {
      clearTimeout(late);
      let res = null;
      try { res = JSON.parse(fs.readFileSync(given.out, 'utf8')); } catch { /* told by the caller */ }
      let beat = '';
      try { beat = fs.readFileSync(`${given.out}.beat`, 'utf8'); } catch { /* none */ }
      done({ code, signal, beat, cut: child.killed, res, said: clean(said), ms: Date.now() - from, temp: tempDir, place, given });
    });
  });
}
// No folder of this machine and no name of its user in a public log.
const clean = (text) => String(text).split(TOP).join('<work>').split(TOP.replace(/\\/g, '/')).join('<work>').split(REPO).join('<repo>').replace(/[A-Z]:[\\/]+Users[\\/]+[^\\/"'\s]+/gi, '<home>');

const list = (dir) => { try { return fs.readdirSync(dir); } catch { return []; } };
function processes() {
  const text = ps('Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,ExecutablePath,CommandLine,@{n="Born";e={$_.CreationDate.Ticks}} | ConvertTo-Json -Compress');
  return JSON.parse(text).map((p) => ({ ...p, key: `${p.ProcessId}/${p.Born}`, browser: /\\(Google\\Chrome|Microsoft\\Edge\w*|Google\\Update)\\/i.test(p.ExecutablePath ?? '') || /hw-check-/.test(p.CommandLine ?? '') }));
}
const HOME = process.env.USERPROFILE;
const PLACES = ['Downloads', 'Desktop', 'Documents'].map((n) => path.join(HOME, n));
function treeOf(dir) {
  const out = {};
  const walk = (d, rel) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const r = path.join(rel, e.name); if (e.isDirectory()) { out[`${r}/`] = 'folder'; walk(path.join(d, e.name), r); } else if (e.isFile()) out[r] = require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(d, e.name))).digest('hex'); } };
  walk(dir, '');
  return JSON.stringify(out);
}
const snapshot = (product) => ({ keys: new Set(processes().map((p) => p.key)), places: PLACES.map((p) => list(p).join('|')), tree: product ? treeOf(product) : null });
// What is there now that was not there before.
async function leftovers(before, { product = null, temp }) {
  const fresh = () => processes().filter((p) => p.browser && !before.keys.has(p.key));
  const first = fresh();
  let last = first;
  for (let i = 0; i < 5 && last.length; i += 1) { await pause(1000); last = fresh(); }
  const others = [...new Set(processes().filter((p) => !p.browser && !before.keys.has(p.key)).map((p) => p.Name))];
  const say = [];
  if (last.length) say.push(`processes after 5 s: ${last.map((p) => p.Name).join(',')}`);
  if (list(temp).length) say.push(`temporary files: ${list(temp).slice(0, 5).join(',')}`);
  PLACES.forEach((p, i) => { if (list(p).join('|') !== before.places[i]) say.push(`changed: ${path.basename(p)}`); });
  if (product && treeOf(product) !== before.tree) say.push('the product folder changed');
  return { say, atOnce: first.length, others };
}

const rows = [];
function row(verdict, id, about = '') { rows.push({ verdict, id }); console.log(`${verdict.padEnd(12)} ${id.padEnd(40)} ${clean(about).replace(/\s+/g, ' ').slice(0, 700)}`); }
function finish(title) {
  const count = {};
  for (const r of rows) count[r.verdict] = (count[r.verdict] ?? 0) + 1;
  const names = (v) => rows.filter((r) => r.verdict === v).map((r) => r.id).join(', ') || '-';
  const text = `SUMMARY ${title}: ${JSON.stringify(count)}\n  FAIL: ${names('FAIL')}\n  ERROR: ${names('ERROR')}\n  INCONCLUSIVE: ${names('INCONCLUSIVE')}\n  NOTE: ${names('NOTE')}`;
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\`\`\`\n${text}\n\`\`\`\n`);
  try { fs.rmSync(TOP, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* the machine is thrown away */ }
  process.exit(!rows.length || count.FAIL || count.ERROR ? 1 : 0);
}
module.exports = { REPO, ENGINE, TOP, GUARDED, NAMES, pause, ps, makeControl, makeOther, check, clean, list, processes, snapshot, leftovers, row, finish };
