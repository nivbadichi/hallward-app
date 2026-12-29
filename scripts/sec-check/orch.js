'use strict';
// node orch.js [only these]   Condition 5: hold and stop of a project through the engine. Stand-in agents, real browsers.
const fs = require('node:fs');
const path = require('node:path');
const L = require('./lib');
const TEMP = path.join(L.TOP, 'temp');
fs.mkdirSync(TEMP);
process.env.TEMP = TEMP; process.env.TMP = TEMP;
const { setUp, runOut, standInTests, standInGit, TIP } = require(path.join(L.ENGINE, 'test', 'company', 'stand-ins'));
const pc = require(path.join(L.ENGINE, 'src', 'company', 'page-check'));
const { startBrowser } = require(path.join(L.ENGINE, 'src', 'company', 'programs'));
const SOON = 15000; // set before the first run
const html = (script) => `<!doctype html><html lang="he"><meta charset="utf-8"><title>t</title><body><p id="r">one</p><button id="b">b</button><script>${script}</script></body></html>`;
const ASKED = [{ name: 'a', steps: [{ do: 'click', on: '#b' }, { do: 'page' }] }, { name: 'c', steps: Array(30).fill({ do: 'press', key: 'ArrowUp' }) }];
let died = null;
process.on('unhandledRejection', (e) => { died = `unhandled: ${e?.message}`; });

async function scene(name, { script = '', when, how, after = 3000, asked = false }) {
  const before = L.snapshot(null);
  let cut = 0;
  let e = null;
  let stopping = null;
  const looks = [];
  const starts = [];
  const calls = [];
  const go = () => { if (cut) return; cut = Date.now(); if (how === 'hold') { const r = e.company.hold({ project: e.id }); if (r?.ok === false) calls.push({ step: `HOLD REFUSED ${JSON.stringify(r.refused)}`, at: cut }); } else stopping = e.flow.stop(); };
  const start = (g) => { starts.push({ id: g.browser.id, at: Date.now() }); return startBrowser(g); };
  const browsers = { problemWith: pc.problemWith, lookInBrowsers: async (g) => {
    const k = { kind: g.looks ? 'asked' : 'first', step: calls.at(-1)?.step, from: Date.now(), abortedAtStart: g.signal.aborted };
    looks.push(k);
    if (when === k.kind) setTimeout(go, after);
    const saw = await pc.lookInBrowsers({ ...g, start });
    k.ms = Date.now() - k.from;
    k.b = saw.browsers.map((b) => `${b.name}:${b.tested ? 'tested' : b.partly ? 'partly' : 'not'}`).join();
    return saw;
  } };
  const plainTests = standInTests();
  const slow = { async runTests(a) { if (when === 'package tests' && /main\.txt$/.test(a.evidenceFile)) { setTimeout(go, 300); await L.pause(1500); } return plainTests.runTests(a); } };
  const git = standInGit();
  const slowGit = { ...git, async diffOf(a) { if (when === 'the diff before qa' && calls.some((c) => c.step === 'code-review')) { setTimeout(go, 100); await L.pause(1000); } return git.diffOf(a); } };
  e = setUp({
    script: { build: [({ cwd }) => { fs.writeFileSync(path.join(cwd, 'index.html'), html(script)); fs.writeFileSync(path.join(cwd, 'tip.mjs'), TIP); return { summary: 'x', files: ['index.html', 'tip.mjs'], handoff: 'x' }; }], qa: when === 'odd' ? [{ raw: { text: '```json\n{"look":[{"name":"n","steps":[{"do":"press","key":{"toString":"Tab"}}]}]}\n```' } }] : asked ? [() => ({ look: ASKED })] : [] },
    before: ({ step, signal }) => { calls.push({ step, at: Date.now(), aborted: signal?.aborted === true }); },
    seams: { browsers, tests: slow, git: slowGit },
  });
  const v = await runOut({ ...e, until: () => cut > 0 }).catch((x) => ({ state: `ERROR ${x.message}` }));
  if (stopping) await stopping;
  const settled = Date.now() - cut;
  await L.pause(3000); // does anything go on by itself?
  await e.flow.settled();
  const facts = e.company.facts(e.id);
  const last = facts?.runs?.at(-1);
  const wrong = [];
  const id = `orchestrator: ${name}`;
  if (when === 'odd') {
    const qa = facts.runs.filter((r) => r.step === 'qa');
    const told = /The answer could not be used/.test(qa[0]?.error ?? '');
    L.row(told ? 'PASS' : 'FAIL', id, `the run of the reviewer is written as ${qa[0]?.status}: ${qa[0]?.error}; the engine said: ${e.said.join(' / ')}; project ${v.state}`);
  } else if (!cut) { L.row('ERROR', id, `the moment never came; state ${v.state}; steps ${calls.map((c) => c.step).join()}`); } else {
    if (settled > SOON) wrong.push(`settled only after ${settled} ms`);
    const late = starts.filter((s) => s.at > cut);
    if (late.length) wrong.push(`a browser was started after the ${how}: ${late.map((s) => `${s.id} ${s.at - cut} ms after`).join(', ')}`);
    const steps = calls.filter((c) => c.at > cut);
    if (steps.some((c) => !c.aborted)) wrong.push(`a role was asked after the ${how}, and was not told to stop: ${steps.filter((c) => !c.aborted).map((c) => `${c.step} ${c.at - cut} ms after`).join(', ')}`);
    if (new Set(steps.map((c) => c.step)).size > 1) wrong.push(`more than one step went on: ${steps.map((c) => c.step).join()}`);
    const running = (facts?.runs ?? []).filter((r) => r.status === 'running');
    if (running.length) wrong.push(`${running.length} run(s) are still written as running`);
    const mid = ['first', 'asked'].includes(when);
    if (mid && !(last?.status === 'interrupted')) wrong.push(`the last run is written as ${last?.status} (${last?.error})`);
    if (last?.status === 'done' && steps.length) wrong.push('a step came to its end after the stop');
    if (how === 'hold' && facts?.project.state !== 'held') wrong.push(`the project is ${facts?.project.state}`);
    if (died) wrong.push(died);
    const left = await L.leftovers(before, { temp: path.join(TEMP, 'none') });
    wrong.push(...left.say);
    const profiles = L.list(TEMP).filter((n) => n.startsWith('hw-check-'));
    if (profiles.length) wrong.push(`profiles left: ${profiles.length}`);
    L.row(wrong.length ? 'FAIL' : 'PASS', id, `${wrong.join('; ')} || settled ${settled} ms after; looks ${JSON.stringify(looks.map(({ kind, step, ms, b, abortedAtStart }) => ({ kind, step, ms, b, abortedAtStart })))}; starts ${starts.map((s) => `${s.id}@${s.at - cut}`).join()}; last run ${last?.step} ${last?.status} ${last?.error}; roles after: ${steps.map((c) => `${c.step}${c.aborted ? ' (told to stop)' : ''}`).join() || 'none'}`);
  }
  await e.flow.stop();
  e.clean();
}
const SCENES = {};
for (const how of ['hold', 'stop']) Object.assign(SCENES, {
  [`${how}, first look, a page that hangs`]: { script: 'for(;;){}', when: 'first', how },
  [`${how}, first look, a quiet page, in the first browser`]: { when: 'first', how, after: 700 },
  [`${how}, first look, in the second browser`]: { script: 'if(/Edg/.test(navigator.userAgent))for(;;){}', when: 'first', how, after: 11000 },
  [`${how}, asked look, a page that hangs`]: { script: 'b.onclick=()=>{for(;;){}}', when: 'asked', how, asked: true },
  [`${how}, asked look, a quiet page`]: { when: 'asked', how, asked: true, after: 1500 },
  [`${how}, before the look, while the diff is made`]: { when: 'the diff before qa', how },
  ...(how === 'stop' ? { 'stop is not touched: a look asked with an odd key': { how, when: 'odd', asked: true } } : {}),
  [`${how}, before the look, while the last tests run`]: { when: 'package tests', how },
});
(async () => {
  for (const [name, s] of Object.entries(SCENES)) if (!process.argv[2] || new RegExp(process.argv[2]).test(name)) await scene(name, s);
  L.finish('orchestrator');
})().catch((error) => { console.error(L.clean(error.stack)); process.exit(3); });
