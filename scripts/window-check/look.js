'use strict';
// look.js <scenario> <title> : one engine look, in every browser, at a page whose title names the scenario. GitHub's machine only.
if (process.env.GITHUB_ACTIONS !== 'true') { console.error('only on GitHub'); process.exit(3); }
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { lookInBrowsers } = require('../../engine/src/company/page-check');
const { browserFlags, findBrowsers } = require('../../engine/src/company/programs');
const { spawn } = require('node:child_process');
const [, , what, title, before] = process.argv;
// "before": the same start without the flag that is under test.
const start = ({ browser, profile }) => {
  const flags = browserFlags(profile).filter((f) => !f.includes('msWindowTabManagerPublic'));
  if (flags.length !== browserFlags(profile).length - 1) throw new Error('the flag was not found');
  return spawn(findBrowsers().find((b) => b.id === browser.id).file, flags, { cwd: profile, windowsHide: true, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
};
const page = (body, script = '') => `<!doctype html><html lang="he" dir="rtl"><meta charset="utf-8"><title>${title}</title><body>${body}<button id="b">b</button><p>x</p><script>${script}</script></body></html>`;
const S = {
  plain: { html: page('') },
  popups: { html: page('', 'b.onclick=()=>{for(let i=0;i<5;i++){const w=window.open("about:blank","n"+i,"popup,width=300,height=200");try{w.document.title=document.title}catch{}}}'), looks: [{ name: 'n', steps: [{ do: 'click', on: '#b' }, { do: 'page' }] }] },
  selfpopup: { html: page('<a target=_blank id=q href="index.html">q</a>', 'b.onclick=()=>q.click()'), looks: [{ name: 'n', steps: [{ do: 'click', on: '#b' }, { do: 'page' }] }] },
  dialogs: { html: page('<input type=file id=f><select id=s><option>1<option>2</select>', 'b.onclick=()=>{alert(1);print();try{f.click()}catch{};try{s.showPicker()}catch{};document.documentElement.requestFullscreen()}'), looks: [{ name: 'n', steps: [{ do: 'click', on: '#b' }, { do: 'page' }] }] },
  hang: { html: page('', 'setTimeout(()=>{for(;;){}},50)'), limitMs: 9000 },
  stop: { html: page('', 'setTimeout(()=>{for(;;){}},50)'), limitMs: 6000, abort: 11000 },
  many: { html: page(''), looks: Array.from({ length: 12 }, (_, i) => ({ name: `n${i}`, steps: [{ do: 'page' }] })) },
  // The engine itself is ended in the middle, as when the app is closed by force.
  killed: { html: page('', 'setTimeout(()=>{for(;;){}},50)'), limitMs: 6000, die: 11000 },
}[what];
(async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'win-check-'));
  fs.writeFileSync(path.join(cwd, 'index.html'), S.html);
  const stop = new AbortController();
  if (S.abort) setTimeout(() => stop.abort(), S.abort);
  if (S.die) setTimeout(() => process.kill(process.pid, 'SIGKILL'), S.die);
  const saw = await lookInBrowsers({ cwd, folder: path.join(cwd, 'p'), signal: stop.signal, ...(before === 'before' ? { start } : {}), ...(S.looks ? { looks: S.looks } : {}), ...(S.limitMs ? { limitMs: S.limitMs } : {}) });
  console.log(saw.browsers.map((b) => `${b.name} ${b.version} tested=${b.tested} ${b.why ?? ''}`).join(' | '));
  fs.rmSync(cwd, { recursive: true, force: true });
  process.exit();
})();
