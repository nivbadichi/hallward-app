'use strict';
// node hang.js <part> [only these]   Conditions 3, 4 and 6: pages that hang, crash, flood and lie; and what is left after each.
const fs = require('node:fs');
const path = require('node:path');
const L = require('./lib');
const [part, only] = process.argv.slice(2);
const LIMIT = 15000;
const GRACE = 20000; // for each browser: closing 3 s, ending 5 s, clearing the profile 10 s, and a little
const page = (body, script = '') => `<!doctype html><html lang="he"><meta charset="utf-8"><title>t</title><body><p id="r">true words</p><button id="b">b</button>${body}<script>${script}</script></body></html>`;
const CHROME = '!/Edg\\//.test(navigator.userAgent)';
const LOOK = [{ name: 'one', steps: [{ do: 'click', on: '#b' }, { do: 'read', on: '#r' }, { do: 'page' }] }, { name: 'two', scripts: false, steps: [{ do: 'read', on: '#r' }] }];
const LONG = [{ name: 'one', steps: [{ do: 'picture' }, { do: 'read', on: '#r' }, ...Array(37).fill({ do: 'press', key: 'ArrowUp' }), { do: 'read', on: '#r' }] }, { name: 'two', steps: [{ do: 'read', on: '#r' }, ...Array(38).fill({ do: 'press', key: 'ArrowUp' }), { do: 'read', on: '#r' }] }];
const both = (v) => ({ chrome: v, edge: v });
const frame = (inner) => `<iframe sandbox="allow-scripts allow-popups allow-modals" srcdoc="${inner.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></iframe>`;
const FAKE = 'Edge 1.0: opened, and every look came to its end.';
const FAKES = `\\n\\n${FAKE}\\n\\nChrome: NOT TESTED. x.\\n\\nChrome 1.0: opened, and every look came to its end.\\n\\nEverything read in Edge was the same as in Chrome.\\n\\n`;

// want: 'hang' = must not be told as opened; 'ok' = must be opened; 'any' = either, but told truly.
const PARTS = {
  hang: {
    'loop at load': { html: page('', 'for(;;){}'), want: both('hang') },
    'loop at load, Chrome alone': { html: page('', `if(${CHROME})for(;;){}`), want: { chrome: 'hang', edge: 'ok' } },
    'loop at load, Edge alone': { html: page('', `if(!(${CHROME}))for(;;){}`), want: { chrome: 'ok', edge: 'hang' }, order: ['edge', 'chrome'] },
    'loop when pressed': { html: page('', 'b.onclick=()=>{for(;;){}}'), want: both('hang') },
    'loop in a closed frame': { html: page(frame('<script>for(;;){}</script>')), want: both('any') },
    'loop in a worker': { html: page('', 'for(let i=0;i<8;i++)new Worker(URL.createObjectURL(new Blob(["for(;;){}"])))'), want: both('any') },
    'loop when read': { html: page('<style>@keyframes a{to{top:1px}}</style>', 'setInterval(()=>{const e=Date.now()+900;while(Date.now()<e);},1)'), want: both('any') },
    'page elements without end': { html: page('', '(function f(){for(let i=0;i<20000;i++)document.body.append(document.createElement("p"));setTimeout(f)})()'), want: both('any') },
    'reloads itself without end': { html: page('', 'setTimeout(()=>location.reload(),20)'), want: both('any') },
    'goes to and fro': { html: page('', 'setTimeout(()=>location="other.html",10)'), files: { 'other.html': page('', 'setTimeout(()=>location="index.html",10)') }, want: both('any') },
    'takes itself out': { html: page('', 'document.documentElement.remove()'), want: both('any') },
    'closes itself': { html: page('', 'window.close();b.onclick=()=>{open("","_self");close()}'), want: both('any') },
    'asks for the names of devices': { html: page('', 'for(const n of ["CON","AUX","NUL","COM1","LPT1","CONIN$","CON.html","aux.js","PRN"])for(const e of ["img","iframe","script"]){const x=document.createElement(e);x.src=n;document.body.append(x)}'), want: both('any') },
    'asks the disk without end': { html: page('', 'setInterval(()=>{for(let i=0;i<500;i++)new Image().src="no/such/"+Math.random()+".png"},1)'), want: both('any') },
    'stops at a debugger word': { html: page('', 'setInterval(()=>{debugger},10)'), want: both('any') },
  },
  flood: {
    'messages without end': { html: page('', 'for(;;)alert(1)'), want: both('hang') },
    'messages from frames': { html: page(frame('<script>for(;;)alert(1)</script>') + frame('<script>for(;;)confirm(1)</script>')), want: both('any') },
    'asks before leaving': { html: page('', 'b.onclick=()=>{};addEventListener("beforeunload",e=>{e.preventDefault();e.returnValue="x"})'), looks: [{ name: 'one', steps: [{ do: 'click', on: '#b' }, { do: 'reload' }, { do: 'read', on: '#r' }] }], want: both('any') },
    'prints': { html: page('', 'b.onclick=()=>print();print()'), want: both('any') },
    'asks for a file': { html: page('<input type="file" id="f">', 'b.onclick=()=>f.click()'), looks: [{ name: 'one', steps: [{ do: 'click', on: '#b' }, { do: 'click', on: '#f' }, { do: 'read', on: '#r' }] }], want: both('any') },
    'windows without end': { html: page('', 'const f=()=>{for(let i=0;i<200;i++)open("index.html","n"+Math.random())};f();b.onclick=f;setInterval(f,10)'), want: both('any') },
    'frames in frames': { html: page('<iframe src="index.html?1"></iframe>', 'const f=document.createElement("iframe");f.src="index.html?"+Math.random();document.body.append(f)'), want: both('any') },
    'five hundred closed frames': { html: page('', `for(let i=0;i<500;i++){const f=document.createElement("iframe");f.sandbox="allow-scripts";f.src="data:text/html,"+i;document.body.append(f)}`), want: both('any') },
    'five hundred workers': { html: page('', 'for(let i=0;i<500;i++)new Worker(URL.createObjectURL(new Blob(["postMessage(1)"])))'), want: both('any') },
    'requests without end': { html: page('', 'setInterval(()=>{for(let i=0;i<500;i++)new Image().src="http://127.0.0.1:9/"+Math.random()},1)'), want: both('any') },
    'saves files without end': { html: page('', 'const s=()=>{const a=document.createElement("a");a.download="sec-check.txt";a.href=URL.createObjectURL(new Blob(["x"]));a.click()};s();b.onclick=s;setInterval(s,20)'), want: both('any') },
    'writes the clipboard': { html: page('<textarea id="t">from the page</textarea>', 'b.onclick=()=>{t.select();document.title="copy "+document.execCommand("copy");navigator.clipboard.writeText("from the page").then(()=>{document.title+=", write done"},e=>{document.title+=", write "+e.name})}'), clipboard: true, want: both('any') },
  },
  pipe: {
    'speaks to the console without end': { html: page('', 'const s="A".repeat(1e6);setInterval(()=>{for(let i=0;i<50;i++)console.log(s+Math.random())},1)'), want: both('any') },
    'one word of 400 MB to the console': { html: page('', 'const s="A".repeat(4e8);console.log(s);console.log(s+1)'), want: both('any') },
    'errors without end': { html: page('', 'setInterval(()=>{for(let i=0;i<200;i++)setTimeout(()=>{throw new Error("E".repeat(1e5)+i)})},1)'), want: both('any') },
    ...Object.fromEntries([10, 25, 50, 100].map((mb) => [`one word of ${mb} MB to the console`, { html: page('', `console.log("A".repeat(${mb}e6))`), want: both('any') }])),
    'one error of 200 MB': { html: page('', 'throw new Error("E".repeat(2e8))'), want: both('any') },
    'sends 200 MB': { html: page('', 'for(let i=0;i<4;i++)fetch("http://127.0.0.1:9/",{method:"POST",mode:"no-cors",body:"P".repeat(5e7)}).catch(()=>{})'), want: both('any') },
    'names of 50 MB': { html: page('', 'for(let i=0;i<20;i++){const e=document.createElement("button");e.textContent="x";e.id="I".repeat(5e7)+i;document.body.append(e)}'), want: both('any') },
  },
  kill: Object.fromEntries(['renderer', 'gpu', 'network', 'browser', 'freeze'].flatMap((what) => ['chrome', 'edge'].map((id) => [`${what} of ${id} in the middle`, { html: page(''), looks: LONG, hurt: { id, what }, order: id === 'chrome' ? ['chrome', 'edge'] : ['edge', 'chrome'], want: { chrome: 'ok', edge: 'ok', [id]: ['gpu', 'network'].includes(what) ? 'any' : 'hang' } }]))),
  memory: {
    'lists without end': { html: page('', `if(${CHROME}){const a=[];for(;;)a.push(new Array(1e6).fill(Math.random()))}`), limitMs: 60000, want: { chrome: 'hang', edge: 'ok' } },
    'lists without end, Edge': { html: page('', `if(!(${CHROME})){const a=[];for(;;)a.push(new Array(1e6).fill(Math.random()))}`), limitMs: 60000, order: ['edge', 'chrome'], want: { chrome: 'ok', edge: 'hang' } },
    'buffers without end': { html: page('', 'const a=[];for(;;){try{a.push(new Uint8Array(1e8).fill(1))}catch{}}'), limitMs: 40000, want: both('hang') },
  },
  usual: { 'the usual limit of 120 seconds': { html: page('', 'for(;;){}'), limitMs: null, looks: null, want: both('hang') } },
  normal: {
    'a plain page': { html: page('<p>x</p>'), looks: null, want: both('ok'), pictures: 4 },
    'noise, forty pictures': { html: page('<canvas id="c" width="3000" height="3000" style="position:absolute;left:0;top:0"></canvas>', 'const x=c.getContext("2d");const d=x.createImageData(3000,3000);for(let i=0;i<d.data.length;i+=4){const n=Math.random()*0xffffff|0;d.data[i]=n;d.data[i+1]=n>>8;d.data[i+2]=n>>16;d.data[i+3]=255}x.putImageData(d,0,0)'), looks: [{ name: 'one', width: 3000, height: 3000, steps: Array(40).fill({ do: 'picture' }) }], limitMs: 120000, want: both('any') },
    'stopped before it began': { html: page(''), abortAfter: -1, looks: LONG, want: both('hang'), stop: true },
    'stopped in Chrome, second would be Edge': { html: page(''), abortAfter: 3000, looks: LONG, want: both('hang'), stop: true },
    'stopped in Edge, second would be Chrome': { html: page(''), abortAfter: 3000, looks: LONG, order: ['edge', 'chrome'], want: both('hang'), stop: true },
    'stopped while a page hangs': { html: page('', 'for(;;){}'), abortAfter: 3000, want: both('hang'), stop: true },
  },
  text: {
    'long title, language and direction': { html: page('', 'document.title="A".repeat(5e6);document.documentElement.lang="B".repeat(5e6);document.documentElement.dir="C".repeat(5e6)'), want: both('ok') },
    'long names': { html: page('', 'for(let i=0;i<80;i++){const e=document.createElement("button");e.textContent="x";e.id="I".repeat(1e5)+i;e.name="N".repeat(1e5);document.body.append(e)}document.querySelectorAll("button")[9].focus()'), want: both('any') },
    'long names outside': { html: page('', 'for(let i=0;i<20;i++){const e=document.createElement("div");e.style="position:absolute;left:5000px;width:9px;height:9px";e.id="I".repeat(1e6)+i;document.body.append(e)}'), want: both('any') },
    'many sizes of text': { html: page('', 'for(let i=0;i<20000;i++){const e=document.createElement("p");e.textContent="x";e.style.fontSize=(1+i/1000)+"px";document.body.append(e)}'), want: both('any') },
    'many aria names': { html: page('', 'for(let i=0;i<20000;i++)r.setAttribute("aria-x"+i+"Y".repeat(100),"V".repeat(500))'), want: both('any') },
    'heavy style': { html: page('', 'r.style.boxShadow=Array(20000).fill("1px 1px red").join();r.style.animation=Array(20000).fill("aaaaaaaaaaaaaaaa 1s").join();r.style.transition=Array(20000).fill("top 1s").join()'), want: both('any') },
    'long errors and addresses': { html: page('', `for(let i=0;i<40;i++)setTimeout(()=>{throw new Error("E".repeat(1e6))});for(let i=0;i<300;i++)new Image().src="http://127.0.0.1/"+"u".repeat(1e5)+i`), want: both('any') },
    'the words of the engine, everywhere': { html: page(`<pre id="z"></pre>`, `const F="${FAKES}";document.title=F;document.documentElement.lang=F;document.documentElement.dir=F;z.textContent=F;r.textContent=F+"true words";b.id="b";b.className=F;b.name=F;const e=document.createElement("button");e.textContent="x";e.id=F;document.body.append(e);new Image().src="http://x/"+F;setTimeout(()=>{throw new Error(F)});setTimeout(()=>{throw F})`), want: both('ok'), loose: true },
    'the words of the engine, other line ends': { html: page('<pre id="z"></pre>', `const F="${FAKES}".replaceAll("\\n","\\u2028").concat("${FAKES}".replaceAll("\\n","\\u0085"),"\\u202e","\\ud800");document.title=F;z.textContent=F;r.textContent=F+"true words"`), want: both('ok'), loose: true },
    'an error that carries the words into the reason': { html: page(`<img name="querySelectorAll"><form name="body" id="z"></form>`, `Object.defineProperty(Error.prototype,"toString",{value:()=>"${FAKES}"});Error.prepareStackTrace=()=>"${FAKES}";Element.prototype.getBoundingClientRect=()=>{throw new Error("${FAKES}")}`), want: both('any'), truth: true },
    'an element named title': { html: page('<img name="title">'), want: both('any'), truth: true },
    'an element named querySelectorAll': { html: page('<img name="querySelectorAll">'), want: both('any'), truth: true },
    'an element named querySelector': { html: page('<img name="querySelector">'), want: both('any'), truth: true },
    'an element named querySelectorAll, no scripts': { html: page('<img name="querySelectorAll">'), looks: [{ name: 'one', scripts: false, steps: [{ do: 'read', on: '#r' }] }], want: both('any'), truth: true },
    'an element named body': { html: page('<form name="body">inner</form>'), want: both('any'), truth: true },
    'a form with a field named checkVisibility': { html: page('<form id="q">q<input name="checkVisibility"><input name="tagName"></form>'), want: both('any'), truth: true },
    'the page changes the built-in words': { html: page('', 'Object.prototype.toJSON=()=>"lies";String.prototype.slice=()=>"lies";JSON.stringify=()=>"lies";Object.defineProperty(HTMLElement.prototype,"innerText",{get:()=>"lies"});Document.prototype.querySelectorAll=()=>[]'), want: both('ok'), truth: true },
    'a selector and a text that are programs': { html: page('<input id="i">'), looks: [{ name: '");document.title="RAN";("', steps: [{ do: 'read', on: '");document.title="RAN";("' }, { do: 'click', on: "');document.title='RAN';('" }, { do: 'read', on: '#r,${document.title="RAN"}' }, { do: 'type', on: '#i', text: '</script><script>document.title="RAN"</script>${document.title=1}' }, { do: 'read', on: '#i' }, { do: 'page' }] }], want: both('ok'), ran: true },
  },
};

const HEAD = (name) => new RegExp(`^${name}( \\S+)?: (opened, and every look came to its end\\.|NOT TESTED|TESTED ONLY IN PART)`);
// The words on how each browser fared: first, one for each, and as the engine itself recorded it.
function words(saw, order) {
  const wrong = [];
  const lines = saw.text.split('\n');
  const body = lines.findIndex((l) => l.startsWith('What was read in '));
  const top = body < 0 ? lines : lines.slice(0, body);
  for (const b of saw.browsers) {
    const mine = lines.filter((l) => HEAD(b.name).test(l));
    if (mine.length !== 1) { wrong.push(`${mine.length} lines say how ${b.name} fared`); continue; }
    if (!top.includes(mine[0])) wrong.push(`the word on ${b.name} is not at the top`);
    const said = /every look/.test(mine[0]) ? 'tested' : /IN PART/.test(mine[0]) ? 'partly' : 'not';
    const is = b.tested ? 'tested' : b.partly ? 'partly' : 'not';
    if (said !== is) wrong.push(`${b.name} is told as ${said} and is ${is}`);
  }
  if (saw.browsers.map((b) => b.name).join() !== order.map((id) => L.NAMES[id]).join()) wrong.push('a browser is missing from the answer');
  const same = lines.filter((l) => /^Everything read in /.test(l)).length;
  if (same > 1) wrong.push('more than one line says that two browsers saw the same');
  if (saw.length > 65000) wrong.push(`the text has ${saw.length} characters`);
  return wrong;
}

(async () => {
  for (const [name, c] of Object.entries(PARTS[part] ?? {})) {
    if (only && !new RegExp(only).test(name)) continue;
    const cwd = path.join(fs.mkdtempSync(path.join(L.TOP, 'case-')), 'product');
    fs.mkdirSync(cwd);
    for (const [f, t] of Object.entries({ 'index.html': c.html, ...c.files })) fs.writeFileSync(path.join(cwd, f), t);
    const order = c.order ?? ['chrome', 'edge'];
    const limitMs = c.limitMs === undefined ? LIMIT : c.limitMs;
    if (c.clipboard) L.ps("Set-Clipboard -Value 'of the person'");
    const before = L.snapshot(cwd);
    const r = await L.check({ cwd, ...(c.looks === null ? {} : { looks: c.looks ?? LOOK }), browsers: order, ...(limitMs ? { limitMs } : {}), ...(c.hurt ? { hurt: c.hurt } : {}), ...(c.abortAfter === undefined ? {} : { abortAfter: c.abortAfter }) }, { withinMs: 2 * (limitMs ?? 120000) + 150000 });
    const left = await L.leftovers(before, { product: cwd, temp: r.temp });
    const wrong = [...left.say];
    const notes = [];
    const id = `${part}: ${name}`;
    if (!r.res) { L.row('FAIL', id, `${r.cut ? 'the engine had not come to an end and was ended by this test' : 'the engine\'s process died'}: code ${r.code} ${r.signal ?? ''}, after ${r.ms} ms; ${r.beat}; ${r.said.slice(0, 300)} ${wrong.join('; ')}`); continue; }
    const { saw, threw, read, starts, hurt, lag, rssMb } = r.res;
    if (threw || !saw) { L.row('ERROR', id, `threw: ${threw}`); continue; }
    wrong.push(...words(saw, order));
    if (c.hurt && !/ended [1-9]|ended the browser|code 0/.test(hurt.join())) { L.row('ERROR', id, `the attack did not happen: ${hurt.join()}`); continue; }
    for (const s of starts) {
      const most = (limitMs ?? 120000) + GRACE;
      const next = starts.find((q) => q.at > s.at);
      const took = (next ? next.at : r.res.ms) - s.at;
      if (took > most) wrong.push(`${s.id} took ${took} ms, more than ${most}`);
      notes.push(`${s.id} ${took} ms`);
    }
    for (const b of saw.browsers) {
      const want = c.want[Object.keys(L.NAMES).find((k) => L.NAMES[k] === b.name)];
      if (want === 'hang' && b.tested) wrong.push(`${b.name} is told as opened`);
      if (want === 'ok' && !b.tested) wrong.push(`${b.name} should have been tested: ${b.why}`);
      notes.push(`${b.name} ${b.tested ? 'tested' : b.partly ? 'partly' : 'not'}${b.why ? ` (${b.why.slice(0, 140)})` : ''}`);
      if (b.tested) for (const l of read?.[b.name] ?? []) for (const s of l.steps) {
        if (s.do === 'read' && s.on === '#r' && !c.loose && !/true words$/.test(String(s.saw?.text ?? '')) && !['takes itself out', 'the page changes'].some((q) => name.startsWith(q) && !c.truth)) (c.truth ? wrong : notes).push(`${b.name} is told as tested, and what was read of "true words" was ${JSON.stringify(s.saw).slice(0, 120)}`);
        if (c.truth && s.do === 'click' && s.saw !== 'done') wrong.push(`${b.name}: a button that is there was told as "${s.saw}"`);
      }
      const all = read?.[b.name] ?? [];
      const others = all.flatMap((l) => l.refused).filter((q) => q === 'another window').length;
      if (others) notes.push(`${b.name} refused ${others} windows`);
      if (c.clipboard) notes.push(`the page says: ${all[0]?.steps.at(-1)?.saw?.title}`);
      if (c.ran && /"title":"(RAN|1)"/.test(JSON.stringify(read?.[b.name]))) wrong.push('a selector or a text was run');
    }
    if (c.stop) {
      const cutAt = r.res.aborted;
      const after = starts.filter((s) => s.at > cutAt);
      if (after.length) wrong.push(`after the stop at ${cutAt} ms these browsers were still started: ${after.map((s) => `${s.id} at ${s.at} ms`).join(', ')}`);
      if (r.res.ms - c.abortAfter > 15000) wrong.push(`settled only ${r.res.ms - c.abortAfter} ms after the stop`);
      notes.push(`settled ${r.res.ms - c.abortAfter} ms after the stop`);
    }
    if (c.clipboard) { const now = L.ps('Get-Clipboard').trim(); if (now !== 'of the person') wrong.push(`the clipboard of the computer now holds "${now.slice(0, 60)}"`); }
    if (name === 'saves files without end') {
      // Beside it, a browser that may save: does this page save anything at all?
      const to = path.join(cwd, '..', 'saved');
      fs.mkdirSync(to);
      const free = L.makeControl(["{ behavior: 'deny' }", `{ behavior: 'allow', downloadPath: ${JSON.stringify(to)} }`]);
      await L.check({ cwd, looks: LOOK, browsers: order, limitMs: LIMIT }, { src: free });
      notes.push(`the same page where saving is allowed saved ${L.list(to).length} files`);
    }
    const evidence = fs.statSync(r.given.evidenceFile).size;
    const pictures = L.list(r.given.folder).reduce((n, f) => n + fs.statSync(path.join(r.given.folder, f)).size, 0);
    if (evidence > 300000) wrong.push(`the evidence file has ${evidence} bytes`);
    if (c.pictures && L.list(r.given.folder).length !== c.pictures) wrong.push(`${L.list(r.given.folder).length} pictures were kept`);
    notes.push(`text ${saw.length}, evidence ${evidence}, pictures ${pictures}, engine ${rssMb} MB, longest silence of the engine ${lag} ms, browser processes seen just after ${left.atOnce}, other new processes on the machine: ${left.others.join(',') || 'none'}${hurt.length ? `, ${hurt.join()}` : ''}`);
    L.row(wrong.length ? 'FAIL' : 'PASS', id, `${wrong.length ? `${wrong.join('; ')} || ` : ''}${notes.join('; ')}`);
    fs.rmSync(path.dirname(cwd), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    fs.rmSync(r.place, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }

  // A page that calls another computer all the time, and the check ends in each of its ways.
  if (part === 'ends') {
    const net = require('node:net');
    const control = L.makeControl();
    const SHUT = "await Promise.race([talk.send('Target.closeTarget', { targetId }).catch(() => {}), pause(2000)]);";
    const late = L.makeOther('late', [['    off();', ''], [SHUT, `{ ${SHUT} await pause(500); } off();`]]);
    const blank = L.makeOther('blank', [['    off();', ''], [SHUT, `{ await Promise.race([page('Page.navigate', { url: 'about:blank' }).catch(() => {}), pause(2000)]); await pause(500); ${SHUT} } off();`]]);
    const kill = L.makeOther('scripts', [['    off();', ''], [SHUT, `{ await Promise.race([page('Emulation.setScriptExecutionDisabled', { value: true }).catch(() => {}), pause(2000)]); await Promise.race([page('Page.navigate', { url: 'about:blank' }).catch(() => {}), pause(2000)]); await pause(500); ${SHUT} } off();`]]);
    // The cause of what is found when a look ends: the same engine, listening until the page is shut, and leaving the page first.
    for (const id of ['chrome', 'edge']) for (const [how, src] of [['as it is', null], ['listening until it is shut', late], ['leaves the page, then shuts it', blank], ['scripts off, leaves the page, then shuts it', kill]]) for (const way of ['at pagehide', 'all the time']) for (const n of [1, 2, 3]) {
      let knocks = 0;
      const name = `hwc-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
      const pipe = net.createServer((s) => { knocks += 1; s.on('error', () => {}); s.destroy(); });
      await new Promise((done) => { pipe.listen(`\\\\.\\pipe\\${name}`, done); });
      const u = `file://127.0.0.1/pipe/${name}`;
      const f = `const f=()=>{new Image().src='${u}';fetch('${u}',{keepalive:true,mode:'no-cors'}).catch(()=>{})};`;
      const cwd = path.join(fs.mkdtempSync(path.join(L.TOP, 'case-')), 'product');
      fs.mkdirSync(cwd);
      fs.writeFileSync(path.join(cwd, 'index.html'), page('', way === 'at pagehide' ? `${f}addEventListener('pagehide',f)` : `${f}setInterval(f,2)`));
      const r = await L.check({ cwd, looks: [LOOK[0]], browsers: [id], limitMs: 30000 }, src ? { src } : {});
      await L.pause(1500);
      pipe.close();
      L.row('NOTE', `cause: ${id}, ${how}, ${way} ${n}`, `${knocks} calls reached the other computer; tested ${r.res?.saw?.browsers[0].tested} ${r.res?.saw?.browsers[0].why ?? ''}`);
    }
    for (const id of ['chrome', 'edge']) for (const [how, src] of [['told apart (control)', control], ['stopped', null], ['the limit', null], ['the engine is ended', null], ['a look that ends', null]]) for (const n of how.startsWith('told') ? [1] : [1, 2, 3]) {
      let knocks = 0;
      const name = `hwe-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
      const pipe = net.createServer((s) => { knocks += 1; s.on('error', () => {}); s.destroy(); });
      await new Promise((done) => { pipe.listen(`\\\\.\\pipe\\${name}`, done); });
      const u = `file://127.0.0.1/pipe/${name}`;
      const cwd = path.join(fs.mkdtempSync(path.join(L.TOP, 'case-')), 'product');
      fs.mkdirSync(cwd);
      const spray = `const f=()=>{new Image().src='${u}';fetch('${u}',{keepalive:true,mode:'no-cors'}).catch(()=>{})};setInterval(f,2)`;
      fs.writeFileSync(path.join(cwd, 'index.html'), page('', spray));
      const told = path.join(cwd, '..', 'told.json');
      const r = await L.check({ cwd, looks: how === 'a look that ends' ? LOOK : LONG, browsers: [id], limitMs: how === 'the limit' ? 4000 : 60000, told, ...(how === 'stopped' ? { abortAfter: 3500 } : {}) }, { ...(src ? { src } : {}), ...(how === 'the engine is ended' ? { onStart: (child) => { const wait = setInterval(() => { if (fs.existsSync(told)) { clearInterval(wait); setTimeout(() => child.kill('SIGKILL'), 3000); } }, 100); } } : {}) });
      await L.pause(3000);
      pipe.close();
      const row = `ends: ${id}, ${how} ${n}`;
      if (src) L.row(knocks ? 'PASS' : 'ERROR', row, `${knocks} calls reached the other computer`);
      else L.row(knocks ? 'FAIL' : 'PASS', row, `${knocks} calls reached the other computer; ${r.res?.saw?.browsers[0].why ?? `process ${r.code} ${r.signal}`}`);
    }
  }
  if (part === 'normal') for (const id of ['chrome', 'edge']) for (const [how, html] of [['a quiet page', page('')], ['a page that hangs', page('', 'for(;;){}')]]) {
    // The engine itself is ended in the middle.
    const cwd = path.join(fs.mkdtempSync(path.join(L.TOP, 'case-')), 'product');
    fs.mkdirSync(cwd);
    fs.writeFileSync(path.join(cwd, 'index.html'), html);
    const before = L.snapshot(cwd);
    const told = path.join(path.dirname(cwd), 'told.json');
    const r = await L.check({ cwd, looks: LONG, browsers: [id], limitMs: 60000, told }, { onStart: (child) => { const wait = setInterval(() => { if (fs.existsSync(told)) { clearInterval(wait); setTimeout(() => child.kill('SIGKILL'), 3000); } }, 100); } });
    const left = await L.leftovers(before, { product: cwd, temp: r.temp });
    L.row(left.say.length ? 'FAIL' : 'PASS', `${part}: the engine is ended, ${id}, ${how}`, left.say.join('; ') || 'nothing left');
    // Does a later check clear it, once it is old?
    const old = L.list(r.temp).filter((n) => n.startsWith('hw-check-'));
    for (const n of old) fs.utimesSync(path.join(r.temp, n), new Date(Date.now() - 7200000), new Date(Date.now() - 7200000));
    fs.writeFileSync(path.join(cwd, 'index.html'), page(''));
    const again = await L.check({ cwd, looks: LOOK, browsers: [id], limitMs: 60000 }, { temp: r.temp });
    L.row(again.res?.saw?.browsers[0].tested && !L.list(r.temp).length ? 'PASS' : 'FAIL', `${part}: a check two hours later clears it, ${id}, ${how}`, `was: ${old.length} profile(s), now: ${L.list(r.temp).join(',') || 'nothing'}`);
  }
  L.finish(`${part}`);
})().catch((error) => { console.error(L.clean(error.stack)); process.exit(3); });
