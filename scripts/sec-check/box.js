'use strict';
// node box.js   Condition 8: is the program of the page really held by Windows? Read from its token, beside one without a sandbox.
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const L = require('./lib');
(async () => {
  const cwd = path.join(L.TOP, 'product');
  fs.mkdirSync(cwd);
  fs.writeFileSync(path.join(cwd, 'index.html'), '<!doctype html><title>t</title><p id=r>x</p><iframe sandbox="allow-scripts" srcdoc="<p>y</p>"></iframe>');
  const looks = [{ name: 'one', steps: Array(40).fill({ do: 'press', key: 'ArrowUp' }) }, { name: 'two', steps: Array(40).fill({ do: 'press', key: 'ArrowUp' }) }];
  for (const id of ['chrome', 'edge']) for (const flags of [null, ['--no-sandbox']]) {
    const told = path.join(L.TOP, `told-${id}-${flags ? 'open' : 'held'}.json`);
    let seen = null;
    await L.check({ cwd, looks, browsers: [id], limitMs: 60000, told, ...(flags ? { flags } : {}) }, { onStart: () => {
      const wait = setInterval(() => {
        if (!fs.existsSync(told)) return;
        clearInterval(wait);
        setTimeout(() => execFile('powershell', ['-NoProfile', '-File', path.join(__dirname, 'token.ps1'), String(JSON.parse(fs.readFileSync(told, 'utf8'))[0].pid)], (error, out, err) => { try { seen = JSON.parse(out); } catch { seen = { error: `${error?.message} ${err}`.slice(0, 300) }; } }), 3000);
      }, 100);
    } }).then(async (r) => { for (let i = 0; i < 20 && !seen; i += 1) await L.pause(500); if (!r.res?.saw?.browsers[0].tested) console.log(`  (the look: ${r.res?.saw?.browsers[0].why ?? r.said})`); });
    const all = [seen].flat();
    const pages = all.filter((p) => p?.kind === 'renderer');
    const about = all.map((p) => (p?.kind ? `${p.kind}: integrity ${p.level}, restricted ${p.restricted}, in a job ${p.job}` : JSON.stringify(p))).join(' | ');
    const held = pages.length > 0 && pages.every((p) => p.level === 0 && p.restricted && !p.open);
    if (!pages.length) L.row('ERROR', `sandbox: ${id}${flags ? ' without it (control)' : ''}`, about);
    else if (flags) L.row(held ? 'ERROR' : 'PASS', `sandbox: ${id} without it (control)`, `the measure ${held ? 'does not tell them apart' : 'tells them apart'}: ${about}`);
    else L.row(held ? 'PASS' : 'FAIL', `sandbox: ${id}`, about);
  }
  L.finish('sandbox');
})().catch((error) => { console.error(L.clean(error.stack)); process.exit(3); });
