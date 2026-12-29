'use strict';
// One call of lookInBrowsers, as told in a file. Writes what came back, when browsers were started, and how the process fared.
if (process.env.GITHUB_ACTIONS !== 'true') process.exit(2);
const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const job = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const { lookInBrowsers } = require(path.join(job.src, 'company', 'page-check'));
const programs = require(path.join(job.src, 'company', 'programs'));
const from = Date.now();
const starts = [];
let lag = 0;
let rss = 0;
let last = Date.now();
setInterval(() => { const now = Date.now(); lag = Math.max(lag, now - last - 50); last = now; rss = Math.max(rss, process.memoryUsage().rss); }, 50).unref();
// Signs of life, for the case that this process never comes to its end.
let beat = 0;
setInterval(() => { beat = Date.now() - from; try { fs.writeFileSync(`${job.out}.beat`, `last sign of life at ${beat} ms, memory ${Math.round(rss / 1048576)} MB, longest silence ${lag} ms, browsers started ${plain(starts.map((s) => [s.id, s.at, s.ended?.at ?? 'runs']))}`); } catch { /* the next one */ } }, 500).unref();
// What was read, whole, before it is cut for the reader.
const raws = [];
const plain = JSON.stringify;
JSON.stringify = (value, how, gap) => { if (gap === 1 && Array.isArray(value)) raws.push(value); return plain(value, how, gap); };

const act = (what, pid) => execFile('powershell', ['-NoProfile', '-File', path.join(__dirname, 'act.ps1'), what, String(pid)], (error, out) => { hurt.push(`${what}: ${String(error ? error.message : out).trim().slice(0, 200)} at ${Date.now() - from}`); });
const hurt = [];
const start = (given) => {
  let child;
  if (job.flags) {
    const known = programs.findBrowsers().find((b) => b.id === given.browser.id);
    child = spawn(known.file, [...job.flags, ...programs.browserFlags(given.profile)], { cwd: given.profile, windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  } else child = programs.startBrowser(given);
  starts.push({ id: given.browser.id, at: Date.now() - from, pid: child.pid });
  child.once('exit', (code, signal) => { starts.find((s) => s.pid === child.pid).ended = { at: Date.now() - from, code, signal }; });
  if (job.told) fs.writeFileSync(job.told, plain(starts));
  if (job.hurt && job.hurt.id === given.browser.id) { const open = setInterval(() => { if (!fs.existsSync(path.join(job.folder, `${given.browser.id}-1.png`))) return; clearInterval(open); act(job.hurt.what, child.pid); }, 50); }
  return child;
};
let aborted = job.abortAfter < 0 ? -1 : null;
const stop = new AbortController();
if (job.abortAfter !== undefined) { if (job.abortAfter < 0) stop.abort(); else setTimeout(() => { aborted = Date.now() - from; stop.abort(); }, job.abortAfter); };
(async () => {
  const all = programs.findBrowsers();
  const browsers = job.browsers.map((id) => all.find((b) => b.id === id));
  let saw = null;
  let threw = null;
  try { saw = await lookInBrowsers({ cwd: job.cwd, ...(job.looks ? { looks: job.looks } : {}), folder: job.folder, evidenceFile: job.evidenceFile, browsers, start, signal: stop.signal, ...(job.limitMs ? { limitMs: job.limitMs } : {}) }); } catch (error) { threw = error.message; }
  // `raws` holds only browsers that were tested, at least in part, in their order.
  const read = {};
  let k = 0;
  for (const b of saw?.browsers ?? []) if (b.tested || b.partly) { read[b.name] = raws[k]; k += 1; }
  fs.writeFileSync(job.out, plain({ saw: saw && { browsers: saw.browsers, text: saw.text.slice(0, 200000), length: saw.text.length }, threw, read: plain(read).length < 3e7 ? read : null, starts, hurt, aborted, lag, rssMb: Math.round(rss / 1048576), ms: Date.now() - from }));
  process.exit(0);
})();
