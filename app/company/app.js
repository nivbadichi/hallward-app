// The company's screens. State in, elements out: every change builds the view again and `morph`
// carries only the differences onto the page, so focus, typing and a running preview are kept.
// Words from the engine enter as text nodes only. Nothing here ever parses markup.
(function () {
  'use strict';
  const { he, en } = globalThis.HWStrings;
  const LANG = { he, en };
  const api = globalThis.HWApi.choose();
  const { PLAYBACK } = globalThis.HWApi;
  const YOURS = ['open', 'interview', 'playback', 'approval', 'accept'];   // the steps a person takes part in
  const STEPS = ['open', 'interview', 'playback', 'requirements', 'approval', 'build', 'accept', 'deliver'];
  const PERSON = ['interview', 'playback', 'gate', 'questions'];           // what a project can wait for a person with
  const NEEDS = ['project', 'questions', 'playback', 'spec', 'refs', 'gate', 'doc'];   // the pages of one project
  const FILES = { max: 5, bytes: 5 * 1024 * 1024, ends: ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.pdf', '.txt', '.md', '.csv', '.docx'] };

  const S = { lang: null, home: null, project: {}, docs: {}, lost: false, at: null, busy: '', refused: null, toast: '', err: {}, drafts: {}, files: [], ui: {}, plan: undefined };
  let L = he;

  // ---------- small tools ----------
  const store = {   // the sample page keeps nothing: every look at it starts the same
    get(k) { if (api.kind === 'sample') return null; try { return JSON.parse(localStorage.getItem(`hw.${k}`)); } catch { return null; } },
    set(k, v) { if (api.kind === 'sample') return; try { if (v == null) localStorage.removeItem(`hw.${k}`); else localStorage.setItem(`hw.${k}`, JSON.stringify(v)); } catch { /* a full or closed store loses a draft, never the work */ } },
  };
  function h(tag, props, ...kids) {
    const el = tag === 'svg' || SVG.has(tag) ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'value') { el.value = v; if (tag === 'input') el.setAttribute('value', v); } else if (k === 'checked') { el.checked = true; el.setAttribute('checked', ''); } else if (k === 'srcdoc') el.srcdoc = v; else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false && kid !== '') el.append(kid);
    return el;
  }
  const SVG = new Set(['path', 'g', 'circle', 'rect']);
  // The direction of a text is the direction of most of its letters, so "PDF של התפריט" stays Hebrew.
  function dirOf(text) { const s = String(text); const r = (s.match(/[\u0590-\u06ff]/g) || []).length; const l = (s.match(/[A-Za-z]/g) || []).length; return !r && !l ? null : r * 2 >= l ? 'rtl' : 'ltr'; }
  const t = (text) => h('bdi', { dir: dirOf(text) }, String(text ?? ''));
  const say = (tag, cls, text) => h(tag, { class: `said ${cls || ''}`.trim(), dir: dirOf(text) }, String(text ?? ''));
  const act = (name, id) => ({ 'data-act': name, 'data-id': id });
  function btn(label, name, o = {}) {
    const wait = S.busy && S.busy === (o.busy || name);
    return h('button', { type: 'button', class: `btn ${o.kind || ''}`.trim(), ...act(name, o.id), disabled: (S.lost && !o.local) || o.disabled, 'aria-disabled': S.busy && !o.local ? 'true' : null, 'aria-busy': wait ? 'true' : null, 'aria-expanded': o.expanded, 'aria-label': o.aria, 'aria-pressed': o.pressed }, wait ? L.sending : label);
  }
  const link = (label, to, cls, id) => h('a', { href: S.lost && /\bbtn\b/.test(cls || '') ? null : `#/${to}`, 'aria-disabled': S.lost && /\bbtn\b/.test(cls || '') ? 'true' : null, class: cls || 'link', ...act('go', id || to) }, label);
  const same = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
  function when(ts) { if (!ts) return ''; const d = new Date(ts); const time = { hour: '2-digit', minute: '2-digit' }; return new Intl.DateTimeFormat(L.locale, same(d, api.now()) ? time : { day: 'numeric', month: 'long', ...time }).format(d); }
  const time = (ts) => h('time', { datetime: ts, class: 'num' }, when(ts));
  function ago(ts) { const m = Math.max(0, Math.round((api.now() - new Date(ts)) / 60000)); const f = new Intl.RelativeTimeFormat(L.locale, { numeric: 'auto' }); return m < 60 ? f.format(-m, 'minute') : m < 1440 ? f.format(-Math.round(m / 60), 'hour') : f.format(-Math.round(m / 1440), 'day'); }
  const since = (ts) => h('span', { 'data-ago': ts }, ago(ts));
  function resetAt(ts) { const d = new Date(ts); return new Intl.DateTimeFormat(L.locale, same(d, api.now()) ? { hour: '2-digit', minute: '2-digit' } : { weekday: 'long', hour: '2-digit', minute: '2-digit' }).format(d); }
  const sect = (title, id, ...kids) => h('section', { class: 'sect', 'aria-labelledby': `h-${id}` }, h('h2', { id: `h-${id}` }, title), kids);
  const mark = (state, word) => h('span', { class: `mark ${state}` }, h('i', { 'aria-hidden': 'true' }), word);
  function roleName(code) { const list = (S.home && S.home.roles) || []; const r = list.find((x) => x.code === code) || list.find((x) => x.code === String(code).split('-')[0]); return L.roles[code] || L.roles[String(code).split('-')[0]] || (r ? (S.lang === 'en' ? r.title_en : r.title_he) : L.roleSome); }
  function field(o) {   // a labelled box for words; its hint and its fault are tied to it
    const id = `f-${o.key.replace(/[^\w-]/g, '-')}`; const fault = S.err[o.key]; const v = S.drafts[o.key] || '';
    const ties = [o.hint && `${id}-h`, fault && `${id}-e`].filter(Boolean).join(' ') || null;
    const box = { id, name: id, 'data-field': o.key, class: 'box', placeholder: o.placeholder, 'aria-describedby': ties, 'aria-invalid': fault ? 'true' : null, value: v, dir: v ? dirOf(v) : null, autocomplete: 'off', disabled: S.lost, 'data-err': fault ? '' : null };
    return h('div', { class: `field ${o.cls || ''}` }, h('label', { for: id, class: o.quiet ? 'vh' : null }, o.label, o.optional && h('span', { class: 'opt' }, ` ${L.optional}`)), o.hint && h('p', { class: 'hint', id: `${id}-h` }, o.hint),
      o.line ? h('input', { type: 'text', ...box }) : h('textarea', { rows: o.rows || 3, ...box }), fault && h('p', { class: 'fault', id: `${id}-e` }, fault));
  }

  // ---------- the mark and the line ----------
  // Two posts and what passes between them: the H of HallWard, a gate, and Douglas's face.
  const logo = (cls) => h('svg', { class: cls, viewBox: '0 0 32 32', 'aria-hidden': 'true' }, h('rect', { x: 6, y: 4, width: 5, height: 24, rx: 1 }), h('rect', { x: 21, y: 4, width: 5, height: 24, rx: 1 }), h('rect', { class: 'bar', x: 1, y: 13.5, width: 30, height: 5, rx: 1 }));
  const face = () => h('span', { class: 'face', 'aria-hidden': 'true' }, h('svg', { viewBox: '0 0 32 32' }, h('rect', { x: 10, y: 8, width: 3.5, height: 9, rx: 1.75 }), h('rect', { x: 18.5, y: 8, width: 3.5, height: 9, rx: 1.75 }), h('path', { d: 'M10 21.5c3 2.6 9 2.6 12 0' })));
  function rowStep(p) {
    if (p.state === 'live' || p.state === 'closed') return 'deliver';
    if (p.waits_for === 'interview' || p.waits_for === 'playback') return p.waits_for;
    const n = Number(String(p.stage).slice(1)); const w = ((S.home && S.home.waiting) || []).find((x) => x.project === p.id && x.kind === 'gate');
    if (p.waits_for === 'gate' && w && w.gate) return /G[12]/.test(w.gate) ? 'approval' : /G[45]/.test(w.gate) ? 'accept' : 'build';
    return n === 0 ? 'open' : n === 1 ? 'interview' : n <= 3 ? 'requirements' : n <= 9 ? 'build' : n === 10 ? 'accept' : 'deliver';
  }
  const isYours = (p) => p.state === 'waiting' && PERSON.includes(p.waits_for);
  function path(p, mini) {
    const steps = (p.journey && p.journey.steps) || STEPS; const cur = p.journey ? p.journey.step : rowStep(p); const at = steps.indexOf(cur); const all = p.state === 'live' || p.state === 'closed';
    const stateOf = (i) => all || i < at ? 'done' : i > at ? 'todo' : isYours(p) ? 'turn' : p.state === 'active' ? 'now' : 'rest';
    const said = L.stepOf(at + 1, steps.length, L.steps[cur] || '');
    if (mini) return h('span', { class: 'path mini', role: 'img', 'aria-label': all ? L.state.live : said }, steps.map((s, i) => h('span', { class: `st ${stateOf(i)} ${YOURS.includes(s) ? 'gate' : 'run'}` }, h('i', {}))));
    return h('div', { class: 'pathbox' },
      h('ol', { class: 'path', 'aria-label': L.lineLabel }, steps.map((s, i) => { const st = stateOf(i); return h('li', { class: `st ${st} ${YOURS.includes(s) ? 'gate' : 'run'}`, 'aria-current': i === at && !all ? 'step' : null }, h('i', { 'aria-hidden': 'true' }), h('span', { class: 'nm' }, L.steps[s] || s), h('span', { class: 'vh' }, `, ${L.stepState[st === 'rest' ? 'now' : st]}`)); })),
      h('p', { class: 'path-short', 'aria-hidden': 'true' }, all ? L.state.live : said));
  }

  // ---------- parts used on several pages ----------
  function turnOf(p) { return `${p.waits_for === 'interview' || p.waits_for === 'questions' ? 'questions' : p.waits_for}/${p.id}`; }
  function turnCard(p, o = {}) {   // the one yellow field of a screen: what is yours to do now
    const k = p.waits_for;
    return h('section', { class: 'yours', 'aria-labelledby': 'turn-h', 'data-id': `turn-${p.id}` },
      h('div', { class: 'turn-t' }, h('h2', { id: 'turn-h' }, o.home ? t(p.title) : L.waits[k]), h('p', {}, o.home && h('strong', {}, L.waits[k], '. '), L.waitsWhy[k])),
      link(L.waitsDo[k], turnOf(p), 'btn act', `do-${p.id}`), o.home && path(p));
  }
  function stateWords(p) {
    if (isYours(p)) return mark('turn', L.waits[p.waits_for]);
    if (p.state === 'waiting') return mark('rest', L.waits[p.waits_for] || L.state.waiting);
    if (p.state === 'active') return p.now ? mark('now', h('span', {}, t(roleName(p.now.role)))) : mark('now', L.state.active);
    return mark(p.state === 'live' ? 'done' : 'rest', L.state[p.state] || '');
  }
  function row(p) {
    return h('li', {}, h('a', { class: 'row', href: `#/${isYours(p) ? turnOf(p) : `project/${p.id}`}`, ...act('go', `row-${p.id}`) }, h('span', { class: 'row-t' }, t(p.title)), path(p, true), stateWords(p), h('span', { class: 'row-w' }, time(p.updated))));
  }
  const talk = (list, none) => list.length ? h('ol', { class: 'talk' }, list.map((m) => { const d = m.who === 'douglas'; return h('li', { class: d ? 'douglas' : 'person' }, d && face(), h('div', {}, h('p', { class: 'who' }, d ? L.douglas.who.douglas : L.douglas.who.person, ' ', time(m.created)), say('p', '', m.text))); })) : h('p', { class: 'none' }, none);
  function checks(list) { return h('ul', { class: 'checks' }, list.map((c) => h('li', {}, mark(c.ok ? 'done' : 'bad', t(c.text)), !c.ok && h('span', { class: 'fault' }, ` ${L.gate.notOk}`)))); }
  function sample(p, label) {
    const v = api.previewOf(p); if (!v) return null;
    return sect(L.gate.preview, 'try', h('p', { class: 'hint' }, L.gate.previewNote), h('iframe', { class: 'live', title: label || L.gate.preview, sandbox: 'allow-scripts', ...(v.url ? { src: v.url } : { srcdoc: v.srcdoc }), 'data-id': 'live-preview' }));
  }

  // ---------- pages ----------
  const pages = {};
  function head(title, o = {}) { return h('header', { class: 'top' }, o.back, h('div', { class: 'top-r' }, h('h1', { tabindex: '-1' }, title), o.side), o.lead && h('p', { class: 'lead' }, o.lead)); }

  pages.home = () => {
    const H = S.home; const list = H.projects || [];
    const start = link(L.newProject, 'open', 'btn', 'new-project');
    if (!list.length) return [h('div', { class: 'first' }, h('h1', { tabindex: '-1' }, L.empty.title), h('p', { class: 'lead' }, L.empty.body), path({ id: 'none', state: 'waiting', waits_for: 'interview', journey: { step: 'open', steps: STEPS } }), start)];
    const mine = list.filter(isYours); const rest = list.filter((p) => !isYours(p)); const n = mine.length; const going = list.filter((p) => p.state === 'active').length;
    const cap = 8; const shown = S.ui.all ? rest : rest.slice(0, cap); const mineShown = S.ui.all ? mine.slice(1) : mine.slice(1, cap);
    const busy = (H.roles || []).filter((r) => r.busy); const last = (H.messages || []).filter((m) => m.who === 'douglas').slice(-1)[0];
    return [head(n === 0 ? L.count.none : n === 1 ? L.count.one : n === 2 ? L.count.two : L.count.many(n), { side: start, lead: n ? null : going ? L.noneSub(going) : L.noneIdle }),
      n > 0 && turnCard(mine[0], { home: true }),
      h('div', { class: 'cols' }, h('div', {},
        mineShown.length > 0 && sect(L.alsoWaiting, 'also', h('ul', { class: 'rows' }, mineShown.map(row))),
        rest.length > 0 && sect(n ? L.others : L.projects, 'projects', h('ul', { class: 'rows' }, shown.map(row))),
        !S.ui.all && (rest.length > cap || mine.length > cap) && btn(L.showAll(list.length), 'show-all', { kind: 'plain', local: true })),
      h('aside', { class: 'side' },
        last && h('section', { class: 'sect', 'aria-labelledby': 'h-dg' }, h('h2', { id: 'h-dg' }, L.douglas.title), h('div', { class: 'quote' }, face(), say('p', '', last.text)), link(L.project.talk, 'douglas', 'link', 'to-douglas')),
        sect(L.company.working, 'busy', busy.length ? h('ul', { class: 'who-now' }, busy.map((r) => { const p = list.find((x) => x.id === r.busy.project); return h('li', {}, mark('now', h('span', {}, h('strong', {}, t(roleName(r.code))), p && h('span', {}, ' ', L.company.on, ' ', t(p.title))))); })) : h('p', { class: 'none' }, L.company.nobody))))];
  };

  pages.open = () => {
    const O = L.open; const kind = S.drafts['open.kind'];
    return [head(O.title, { back: link(L.backHome, '', 'back'), lead: O.lead }), h('div', { class: 'cols wide' }, h('form', { class: 'form', 'data-act': 'form', 'data-id': 'open-form', novalidate: true },
      h('fieldset', { 'aria-describedby': 'kind-h' }, h('legend', {}, O.kind), h('p', { class: 'hint', id: 'kind-h' }, O.kindHint), h('div', { class: 'picks' }, Object.entries(O.kinds).map(([k, v]) => pick('open.kind', k, v, kind === k))), S.err['open.kind'] && h('p', { class: 'fault' }, S.err['open.kind'])),
      field({ key: 'open.need', label: O.need, hint: O.needHint, rows: 6, cls: 'big' }), field({ key: 'open.who_for', label: O.who, hint: O.whoHint, rows: 2, optional: true }),
      field({ key: 'open.have', label: O.have, hint: O.haveHint, rows: 2, optional: true }), field({ key: 'open.deadline', label: O.deadline, hint: O.deadlineHint, line: true, optional: true }),
      field({ key: 'open.links', label: O.links, hint: `${O.linksHint} ${L.refs.privacy}`, rows: 2, optional: true, cls: 'ltr' }),
      h('div', { class: 'field' }, h('span', { class: 'lbl', id: 'files-l' }, O.files, h('span', { class: 'opt' }, ` ${L.optional}`)), h('p', { class: 'hint', id: 'files-h' }, O.filesHint),
        h('input', { type: 'file', id: 'files', class: 'vh', multiple: true, accept: FILES.ends.join(','), 'data-field': 'files', 'aria-labelledby': 'files-l', 'aria-describedby': 'files-h', disabled: S.lost }), h('label', { for: 'files', class: 'btn quiet' }, O.filesPick),
        S.err.files && h('p', { class: 'fault', role: 'alert' }, S.err.files),
        S.files.length > 0 && h('ul', { class: 'files' }, S.files.map((f, i) => h('li', {}, t(f.name), h('button', { type: 'button', class: 'x', 'aria-label': O.fileRemove(f.name), ...act('file-remove', String(i)) }, cross()))))),
      h('div', { class: 'bar' }, h('p', { class: 'hint' }, O.saved), btn(O.submit, 'open-send', { kind: 'act' }))),
    h('aside', { class: 'side' }, sect(O.nextTitle, 'next', h('ol', { class: 'then' }, O.next.map((x) => h('li', {}, x))))))];
  };
  const cross = () => h('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' }, h('path', { d: 'M4 4l8 8M12 4l-8 8' }));
  const pick = (key, value, label, on, extra) => h('label', { class: `pick ${on ? 'on' : ''}` }, h('input', { type: 'radio', name: key, 'data-field': key, value, checked: on, disabled: S.lost, ...act('pick', `${key}.${value}`) }), h('span', { class: 'pick-t' }, label, extra));

  function projectHead(p, tab) {
    const J = p.journey; const live = p.state === 'live' || p.state === 'closed';
    return [h('header', { class: 'top' }, link(L.backHome, '', 'back'), h('div', { class: 'top-r' }, h('h1', { tabindex: '-1' }, t(p.title)), h('nav', { class: 'tabs', 'aria-label': p.title }, [['project', L.spec.overview], ['spec', L.spec.tab], (p.references || []).length > 0 && ['refs', L.refs.tab]].filter(Boolean).map(([k, v]) => h('a', { href: `#/${k}/${p.id}`, 'aria-current': tab === k ? 'page' : null, ...act('go', `tab-${k}`) }, v))))),
      path(p), J && !live && h('dl', { class: 'where' }, ['now', 'why', 'next', 'gets'].map((k) => h('div', {}, h('dt', {}, L.journey[k]), say('dd', '', J[k]))))];
  }
  const stepHead = (p, title, lead) => [h('header', { class: 'top' }, link([t(p.title)], `project/${p.id}`, 'back'), h('h1', { tabindex: '-1' }, title), lead && h('p', { class: 'lead', dir: dirOf(lead) }, lead)), path(p)];

  pages.project = (p) => {
    const P = L.project; const failed = (p.runs || []).slice(-1).find((r) => r.status === 'failed'); const box = (title, body, ...more) => h('section', { class: 'news', 'aria-labelledby': 'news-h' }, h('h2', { id: 'news-h' }, title), body, more);
    let news;
    if (isYours(p)) news = turnCard(p);
    else if (p.state === 'live') news = box(P.doneTitle, h('p', {}, P.doneBody), h('p', { class: 'hint' }, P.version, ' ', h('span', { class: 'num' }, p.result ? p.result.version : '')), p.result && btn(P.openResult, 'open-result', { kind: 'act', id: p.id }));
    else if (p.state === 'held') news = box(P.heldTitle, h('p', {}, p.hold_reason ? t(p.hold_reason) : P.heldBody), btn(P.resume, 'resume', { kind: 'act', id: p.id }));
    else if (p.state === 'closed' || p.state === 'rejected') news = box(P[`${p.state}Title`], p.hold_reason && say('p', '', p.hold_reason));
    else if (p.waits_for === 'usage') news = box(P.usageTitle, h('p', {}, P.usageBody), link(L.usage.title, 'usage'));
    else if (failed) news = box(P.failedTitle, h('p', {}, P.failedBody(roleName(failed.role))), h('p', { class: 'hint' }, time(failed.ended)));
    else if (p.now) news = box([mark('now', ''), P.nowActive(roleName(p.now.role))], h('p', {}, P.since, ' ', since(p.now.since), '. ', P.notNeeded));
    else news = box(L.waits[p.waits_for] || L.state[p.state], h('p', {}, P.nothing));
    const units = p.units || []; const mode = S.ui.talk || 'say'; const K = `${mode}.${p.id}`;
    return [projectHead(p, 'project'), h('div', { class: 'cols' }, h('div', {}, news, p.state === 'live' && sample(p, p.title),
      units.length > 0 && sect(P.parts, 'parts', h('ul', { class: 'units' }, units.map(unit))),
      p.package && sect(P.packageTitle, 'pack', h('ul', { class: 'checks two' }, p.package.parts.map((x) => h('li', {}, mark(x.ok ? 'done' : 'todo', P.parts6[x.n - 1] || ''))))),
      sect(L.spec.title, 'sum', specSummary(p)),
      sect(P.docs, 'docs', (p.documents || []).length ? h('ul', { class: 'rows docs' }, p.documents.map((d) => h('li', {}, h('a', { class: 'row', href: `#/doc/${p.id}/${encodeURIComponent(d.path)}`, ...act('go', `doc-${d.path}`) }, h('span', { class: 'row-t' }, t(d.title)), h('span', { class: 'row-w' }, time(d.updated)))))) : h('p', { class: 'none' }, P.docsNone)),
      decisions(p).length > 0 && sect(P.decisions, 'done', h('ul', { class: 'log' }, decisions(p).map((d) => h('li', {}, h('div', {}, h('strong', {}, d.person ? L.gate.did[d.decision] : L.gate.didCompany), d.person && h('span', {}, ': ', d.gates.map((g) => L.gate.names[g] || '').filter(Boolean).join(', ')), d.words && say('p', '', d.words)), time(d.decided)))))),
    h('aside', { class: 'side' }, h('section', { class: 'sect', 'aria-labelledby': 'h-talk' }, h('h2', { id: 'h-talk' }, P.talk), talk((p.messages || []).slice(-6), P.talkNone),
      (p.changes || []).length > 0 && h('div', {}, h('h3', {}, P.changes), h('ul', { class: 'plain' }, p.changes.map((c) => h('li', {}, t(c.text))))),
      !['closed', 'rejected'].includes(p.state) && h('div', { class: 'compose' }, h('div', { class: 'seg', role: 'group', 'aria-label': P.talk }, ['say', 'change'].map((m) => btn(P[m], 'talk-mode', { id: m, kind: 'segb', pressed: String(mode === m), local: true }))),
        field({ key: K, label: mode === 'say' ? P.sayHint : P.changeHint, quiet: true, placeholder: mode === 'say' ? P.sayHint : P.changeHint, rows: 2 }), mode === 'change' && h('p', { class: 'hint' }, P.changeNote), btn(mode === 'say' ? L.send : P.changeSend, mode === 'say' ? 'say' : 'change', { id: p.id, kind: 'quiet' }))),
      ['active', 'waiting'].includes(p.state) && btn(P.hold, 'hold', { kind: 'plain', id: p.id })))];
  };
  function unit(u) {
    const P = L.project; const st = { todo: 'todo', building: 'now', review: 'now', passed: 'done', stuck: 'bad' }[u.status] || 'todo'; const T = u.tests;
    return h('li', { class: 'unit' }, h('div', { class: 'unit-h' }, h('h3', {}, t(u.title)), mark(st, P.unit[u.status] || ''), u.rounds > 0 && h('span', { class: 'hint' }, P.rounds(u.rounds))),
      h('ul', { class: 'checks two' }, h('li', {}, mark(T ? (T.failed ? 'bad' : 'done') : 'todo', T ? P.tests(T.passed, T.failed) : P.testsNone)), ['code', 'qa', 'security'].map((k) => { const r = (u.reviews || []).find((x) => x.kind === k); return h('li', {}, mark(r ? (r.ok ? 'done' : 'bad') : 'todo', `${P.review[k]}: ${r ? (r.ok ? P.ok : P.bad) : P.wait}`)); })));
  }
  function decisions(p) {   // decisions given in one press are shown as one
    const out = [];
    for (const g of p.gates_done || []) { const l = out[out.length - 1]; if (l && l.decided === g.decided && l.decision === g.decision) l.gates.push(g.gate); else out.push({ gates: [g.gate], decision: g.decision, decided: g.decided, words: g.conditions, person: g.seat_kind !== 'engine' }); }
    return out.reverse();
  }
  function specSummary(p) {
    const f = (p.spec && p.spec.fields) || []; const known = f.filter((x) => x.status !== 'empty').length;
    return h('div', { class: 'sum' }, h('p', {}, p.spec && p.spec.complete ? L.spec.complete : L.spec.summary(known, f.length)), link(L.spec.openSpec, `spec/${p.id}`, 'link', 'to-spec'));
  }
  function known(p) {
    const f = ((p.spec && p.spec.fields) || []);
    return h('aside', { class: 'side' }, sect(L.round.known, 'known', f.some((x) => x.status !== 'empty') ? h('p', { class: 'hint' }, L.spec.summary(f.filter((x) => x.status !== 'empty').length, f.length)) : h('p', { class: 'none' }, L.round.knownNone), h('ul', { class: 'known' }, f.map((x) => h('li', {}, mark({ empty: 'todo', assumed: 'guess', confirmed: 'done' }[x.status], h('span', {}, h('strong', {}, t(x.title)), h('span', { class: 'vh' }, `, ${L.spec.status[x.status]}`), x.text && say('span', 'k', x.text)))))), link(L.spec.openSpec, `spec/${p.id}`, 'link', 'to-spec')), refsShort(p));
  }

  function openRound(p) {
    if (p.waits_for === 'questions' && p.questions) return { work: true, id: p.questions.id, items: p.questions.items };
    const r = ((p.interview && p.interview.rounds) || []).find((x) => x.status === 'open'); return r ? { work: false, id: r.id, n: r.n, intro: r.intro, items: r.items } : null;
  }
  const rk = (p, r, q) => `${r.work ? 'work' : 'round'}.${p.id}.${r.id}.${q.id}`;
  const answered = (k) => { const c = S.drafts[k]; return (c !== undefined && c !== '') || Boolean((S.drafts[`${k}.text`] || '').trim()); };
  pages.questions = (p) => {
    const r = openRound(p); const R = L.round;
    if (!r) return [stepHead(p, R.gone), link(L.backProject, `project/${p.id}`)];
    return [stepHead(p, r.work ? R.workTitle : R.title(r.n), r.intro), h('div', { class: 'cols wide' }, h('form', { class: 'form', 'data-act': 'form', 'data-id': 'round-form', novalidate: true },
      r.items.map((q) => { const k = rk(p, r, q); const v = S.drafts[k]; return h('fieldset', { class: 'q', 'data-id': q.id }, h('legend', { dir: dirOf(q.text) }, q.text), h('p', { class: 'why' }, h('span', {}, R.why, ': '), t(q.why), q.ref && (p.references || []).some((x) => x.id === q.ref) && [' ', L.refs.cameFrom, ' ', addr(p.references.find((x) => x.id === q.ref).url), '.']),
        h('div', { class: 'picks list' }, (q.options || []).map((o, i) => pick(k, String(i), t(o), v === String(i), i === q.recommended && h('span', { class: 'rec' }, h('b', {}, R.recommended), q.recommended_why && h('span', {}, '. ', t(q.recommended_why))))), q.allow_delegate !== false && pick(k, 'd', R.delegate, v === 'd', v === 'd' && h('span', { class: 'rec' }, R.delegateNote))),
        q.free_text !== false && field({ key: `${k}.text`, label: v && v !== 'd' ? R.freePlus : R.free, rows: 1, cls: 'free' }), S.err[k] && h('p', { class: 'fault', 'data-err': '' }, S.err[k])); }),
      h('div', { class: 'bar' }, h('p', { class: 'num', 'data-live': 'answered', 'aria-live': 'polite' }, R.answered(r.items.filter((q) => answered(rk(p, r, q))).length, r.items.length)), btn(R.later, 'later', { kind: 'plain', local: true, id: p.id }), btn(R.send, 'round-send', { kind: 'act', id: p.id })), h('p', { class: 'hint' }, r.work ? R.saved : `${R.saved} ${R.after}`)), known(p))];
  };

  pages.playback = (p) => {
    const B = p.playback; const V = L.playback; if (!B || B.status !== 'open') return [stepHead(p, V.gone), link(L.backProject, `project/${p.id}`)];
    const k = `playback.${p.id}`;
    return [stepHead(p, V.title, V.lead), h('div', { class: 'cols wide' }, h('div', {}, h('article', { class: 'sheet' }, B.sections.map((s) => h('section', {}, h('h2', { dir: dirOf(s.title) }, s.title), say('p', '', s.text)))), taken(p),
      B.assumptions.length > 0 && sect(V.assumptions, 'as', h('p', { class: 'hint' }, V.assumptionsLead), h('ul', { class: 'guesses' }, B.assumptions.map((a) => h('li', {}, mark('guess', h('span', {}, t(a.text), a.scope_changing && h('span', { class: 'hint' }, ` ${V.scope}`))))))),
      h('section', { class: 'yours ask', 'aria-labelledby': 'pb-h' }, h('h2', { id: 'pb-h' }, L.steps.playback), h('div', { class: 'two-b' }, btn(V.yes, 'playback-yes', { kind: 'act', id: p.id, disabled: S.ui.fix }), btn(V.fix, 'playback-fix', { kind: 'quiet', local: true, expanded: String(Boolean(S.ui.fix)) })),
        S.ui.fix && h('div', { class: 'more' }, field({ key: k, label: V.fixLabel, hint: V.fixHint, rows: 3 }), h('div', { class: 'two-b' }, btn(V.fixSend, 'playback-send', { kind: 'act', id: p.id }), btn(L.cancel, 'playback-fix', { kind: 'plain', local: true }))))), known(p))];
  };

  pages.spec = (p) => {
    const X = L.spec; const s = p.spec; if (!s) return [projectHead(p, 'spec')]; const st = { empty: 'todo', assumed: 'guess', confirmed: 'done' };
    const scope = (title, list, id) => h('div', {}, h('h3', { id }, title), list.length ? h('ul', { class: 'plain', 'aria-labelledby': id }, list.map((x) => h('li', {}, t(x)))) : h('p', { class: 'none' }, X.scopeNone));
    return [projectHead(p, 'spec'), h('div', { class: 'cols' }, h('div', {},
      sect(X.fields, 'fields', h('dl', { class: 'spec' }, s.fields.map((f) => h('div', { class: f.status, 'data-id': `field-${f.id}` }, h('dt', {}, t(f.title), !f.mandatory && h('span', { class: 'opt' }, ` ${X.notMandatory}`)), f.text ? say('dd', '', f.text) : h('dd', { class: 'none' }, X.emptyText), h('dd', { class: 'sm' }, mark(st[f.status], X.status[f.status])))))),
      sect(X.reqs, 'reqs', s.requirements.length ? h('ol', { class: 'reqs' }, s.requirements.map((r) => h('li', {}, h('div', { class: 'req-h' }, say('p', '', r.text), h('span', { class: `prio ${r.priority}` }, X.priority[r.priority] || '')), h('p', { class: 'hint' }, X.accept), h('ul', { class: 'accept' }, r.accept.map((a) => h('li', {}, t(a)))), sources(p, r.refs)))) : h('p', { class: 'none' }, X.reqsNone)),
      h('section', { class: 'sect scope' }, scope(X.inScope, s.in_scope, 'in'), scope(X.outScope, s.out_of_scope, 'out')),
      answers(p)),
    h('aside', { class: 'side' }, s.complete ? h('p', { class: 'whole' }, mark('done', X.complete)) : h('section', { class: 'sect lack', 'aria-labelledby': 'h-miss' }, h('h2', { id: 'h-miss' }, X.missing), h('ul', { class: 'plain' }, s.missing.map((m) => h('li', {}, t(m.text))))),
      s.assumptions.length > 0 && sect(X.assumptions, 'ass', h('ul', { class: 'guesses' }, s.assumptions.map((a) => h('li', {}, mark(a.confirmed ? 'done' : 'guess', h('span', {}, t(a.text), h('span', { class: 'hint' }, ` ${a.confirmed ? X.agreed : X.assumed}`))))))),
      s.open_questions.length > 0 && sect(X.open, 'oq', h('ul', { class: 'plain' }, s.open_questions.map((q) => h('li', {}, t(typeof q === 'string' ? q : q.text))))),
      p.opening && sect(X.need, 'need', say('blockquote', '', p.opening.need), ['who_for', 'have', 'deadline'].filter((k) => p.opening[k]).map((k) => h('p', { class: 'small' }, h('strong', {}, L.open[k === 'who_for' ? 'who' : k]), ' ', t(p.opening[k]))), [...(p.opening.links || []), ...(p.opening.files || []).map((f) => f.name)].map((x) => h('p', { class: 'small brk' }, h('bdi', { dir: 'ltr' }, x))))))];
  };
  function answers(p) {
    const X = L.spec; const C = S.ui.change; const done = ((p.interview && p.interview.rounds) || []).filter((r) => r.status === 'answered');
    const off = ['closed', 'rejected'].includes(p.state);
    return done.length > 0 && sect(X.answers, 'ans', h('ul', { class: 'answers' }, done.flatMap((r) => r.items.map((q) => {
      const a = q.answer || {}; const on = C && C.round === r.id && C.id === q.id; const k = `change.${p.id}.${r.id}.${q.id}`; const v = S.drafts[k];
      const words = [a.choice != null ? q.options[a.choice] : '', a.text].filter(Boolean).join('. ');
      return h('li', { 'data-id': `answer-${r.id}-${q.id}` }, h('div', { class: 'ans-h' }, h('div', {}, say('p', 'ans-q', q.text), h('p', {}, a.delegated && h('span', { class: 'hint' }, X.delegated, words && ': '), t(words))), !on && !off && btn(X.change, 'change-open', { kind: 'plain', local: true, id: `${r.id}.${q.id}`, aria: X.changeAria(q.text) })),
        on && h('div', { class: 'more' }, h('div', { class: 'picks list', role: 'radiogroup', 'aria-label': q.text }, q.options.map((o, i) => pick(k, String(i), t(o), v === String(i))), q.allow_delegate !== false && pick(k, 'd', L.round.delegate, v === 'd')), field({ key: `${k}.text`, label: L.round.free, rows: 1, cls: 'free' }), S.err[k] && h('p', { class: 'fault', role: 'alert' }, S.err[k]),
          C.effect ? h('div', { class: 'effect', role: 'status' }, h('h3', {}, X.effect), say('p', '', C.effect.text), C.effect.fields.length > 0 && h('p', {}, h('strong', {}, X.touches, ': '), C.effect.fields.map((id) => { const f = p.spec.fields.find((y) => y.id === id); return f ? f.title : ''; }).filter(Boolean).join(', ')), h('div', { class: 'two-b' }, btn(X.apply, 'change-apply', { kind: 'act', id: p.id }), btn(X.keep, 'change-close', { kind: 'plain', local: true })))
            : h('div', { class: 'two-b' }, btn(X.preview, 'change-preview', { kind: 'quiet', id: p.id }), btn(X.keep, 'change-close', { kind: 'plain', local: true }))));
    }))));
  }

  // ---------- the examples a person sent ----------
  const addr = (url) => h('bdi', { dir: 'ltr' }, url);   // shown, never opened from here
  const refMark = (r) => mark({ read: 'done', partly: 'guess', failed: 'bad', reading: 'now' }[r.status] || 'todo', L.refs.status[r.status] || '');
  function addLink(p) { const k = `link.${p.id}`; return h('div', { class: 'compose' }, field({ key: k, label: L.refs.add, line: true, quiet: false, hint: L.refs.privacy }), btn(L.refs.addSend, 'add-link', { kind: 'quiet', id: p.id })); }
  const early = (p) => ['open', 'interview', 'playback', 'requirements'].includes((p.journey || {}).step) && !['closed', 'rejected'].includes(p.state);
  function refsShort(p) {
    const list = p.references || []; if (!list.length && !early(p)) return null;
    return sect(L.refs.title, 'refs', list.length > 0 && h('ul', { class: 'refs-s' }, list.map((r) => h('li', {}, addr(r.url), refMark(r), r.reason && h('span', { class: 'hint' }, ' ', t(r.reason))))), list.length > 0 && link(L.refs.see, `refs/${p.id}`, 'link', 'to-refs'), early(p) && addLink(p));
  }
  const COLOUR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;   // the only shape of colour that may reach a style
  const SHOT = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
  function lookOf(r) {   // what the design of an example is made of, and how we know it
    const R = L.refs; const d = r.design; const how = r.look_from === 'screen' ? R.fromScreen : r.look_from === 'code' ? R.fromCode : R.unseen;
    if (!d) return h('p', {}, h('strong', {}, how));
    const src = (v) => h('span', { class: 'src' }, v.from === 'code' ? R.sure : R.guess); const kinds = ['colour', 'type', 'spacing', 'motion', 'layout']; const of = (k) => (d.values || []).filter((v) => (kinds.includes(v.kind) ? v.kind : 'layout') === k);
    const shots = (d.shots || []).map((x) => (typeof x === 'string' ? x : x.src || '')).filter((x) => SHOT.test(x));
    return h('section', { class: 'look', 'aria-label': R.parts.visual }, h('p', {}, h('strong', {}, how)), say('p', '', d.summary),
      shots.length > 0 && h('div', { class: 'shots' }, shots.map((x) => h('img', { src: x, alt: R.shot }))),
      of('colour').length > 0 && h('ul', { class: 'swatches' }, of('colour').map((v) => h('li', {}, COLOUR.test(v.value) && h('i', { class: 'swatch', style: `background-color:${v.value}`, 'aria-hidden': 'true' }), h('span', {}, t(v.name), ' ', h('bdi', { dir: 'ltr', class: 'num' }, v.value), src(v))))),
      h('dl', { class: 'look-v' }, kinds.slice(1).filter((k) => of(k).length).map((k) => h('div', {}, h('dt', {}, R.kinds[k]), of(k).map((v) => h('dd', {}, t(v.name), ': ', h('bdi', { dir: 'ltr', class: 'num' }, v.value), src(v)))))));
  }
  function point(p, r, x) {
    const R = L.refs; const id = `${r.id}/${x.id}`; const on = S.ui.point === id; const k = `ref.${p.id}.${id}`; const v = S.drafts[k]; const c = x.correction;
    return h('li', { 'data-id': `point-${id}` }, h('b', { class: x.decision }, R.decision[x.decision]), h('div', {}, say('p', '', x.text), h('p', { class: 'hint' }, t(x.why)), c && h('p', {}, h('strong', {}, R.corrected, ': '), t(typeof c === 'string' ? c : c.text || ''))), early(p) && !on && btn(R.fix, 'point-open', { kind: 'plain', local: true, id, aria: `${R.fix}: ${x.text}` }),
      on && h('div', { class: 'more' }, h('div', { class: 'picks', role: 'radiogroup', 'aria-label': x.text }, ['take', 'change', 'drop'].map((d) => pick(k, d, R.decision[d], v === d))), field({ key: `${k}.text`, label: R.fixLabel, rows: 1, cls: 'free', optional: true }), h('div', { class: 'two-b' }, btn(R.fixSend, 'point-send', { kind: 'act', id }), btn(L.cancel, 'point-open', { kind: 'plain', local: true, id }))));
  }
  pages.refs = (p) => {
    const R = L.refs; const list = p.references || []; const first = list.find((r) => r.points.length); const open = S.ui.ref === undefined ? first && first.id : S.ui.ref;
    return [projectHead(p, 'refs'), h('div', { class: 'cols' }, h('div', {}, h('p', { class: 'lead' }, R.lead), h('ul', { class: 'refs' }, list.map((r) => { const has = r.breakdown || r.pages.length; const on = open === r.id; const top = [has && chev(), h('span', { class: 'url' }, addr(r.url)), r.origin !== 'client' && h('span', { class: 'src' }, R.found), refMark(r)];
      return h('li', { class: 'ref', 'data-id': r.id }, has ? h('button', { type: 'button', class: 'linkb', 'aria-expanded': String(on), ...act('ref-open', r.id) }, top) : h('div', { class: 'ref-h' }, top), r.reason && h('p', { class: 'hint' }, R.reason, ' ', t(r.reason)),
        on && has && h('div', { class: 'ref-b' }, lookOf(r), r.breakdown && h('dl', { class: 'got' }, ['capabilities', 'content', 'structure'].filter((k) => r.breakdown[k]).map((k) => h('div', {}, h('dt', {}, R.parts[k]), say('dd', '', r.breakdown[k])))),
          r.points.length > 0 && h('div', {}, h('h3', {}, R.points), h('ul', { class: 'points' }, r.points.map((x) => point(p, r, x)))), h('p', { class: 'src' }, R.pages, ' ', r.pages.map((g, i) => [i > 0 && ', ', t(g.title || g.url), !g.ok && ` (${g.reason || R.status.failed})`]), '. ', time(r.read_at)))); }))),
    h('aside', { class: 'side' }, early(p) && sect(R.more, 'add', addLink(p)), h('p', { class: 'hint' }, R.inspire)))];
  };
  function taken(p) {   // what the examples gave, inside the playback
    const all = (p.references || []).flatMap((r) => r.points.map((x) => ({ r, x }))); const part = (title, id, list) => list.length > 0 && sect(title, id, h('ul', { class: 'plain' }, list.map(({ r, x }) => h('li', {}, t(x.text), h('span', { class: 'hint' }, '. ', t(x.why), ' (', addr(r.url), ')')))));
    return all.length > 0 && [part(L.refs.took, 'took', all.filter((a) => a.x.decision === 'take')), part(L.refs.differ, 'differ', all.filter((a) => a.x.decision !== 'take')), link(L.refs.see, `refs/${p.id}`, 'link', 'fix-refs')];
  }
  const sources = (p, refs) => (refs || []).map((id) => { const [rid, pid] = id.split('/'); const r = (p.references || []).find((y) => y.id === rid); const x = r && r.points.find((y) => y.id === pid); return r && h('p', { class: 'src' }, h('a', { class: 'link', href: `#/refs/${p.id}`, ...act('go', `src-${id}`) }, L.refs.from), ' ', addr(r.url), x && [': ', t(x.text)]); });

  pages.gate = (p) => {
    const G = L.gate; const g = p.gate; const rec = S.ui.recorded && S.ui.recorded.project === p.id ? S.ui.recorded : null;
    if (rec) return [stepHead(p, G.recorded), h('div', { class: 'cols' }, h('section', { class: 'news', role: 'status', 'data-id': 'recorded' }, h('h2', {}, G.did[rec.decision], ': ', t(rec.title)), rec.text && h('p', {}, h('strong', {}, G.words, ': '), t(rec.text)), h('p', { class: 'hint' }, time(rec.at)), h('h3', {}, G.then), h('p', {}, G.thenFor[rec.decision]), h('div', { class: 'two-b' }, link(L.backProject, `project/${p.id}`, 'btn act', 'gate-done'), link(L.backHome, '', 'btn plain', 'gate-home'))))];
    if (!g) return [stepHead(p, G.gone), link(L.backProject, `project/${p.id}`)];
    const open = S.ui.answer; const k = (a) => `gate.${g.id}.${a}`; const spec = g.covers.includes('G1') && p.spec;
    const other = g.actions.filter((a) => a !== 'go');
    return [stepHead(p, t(g.title)), h('div', { class: 'cols gatec' }, h('div', {},
      h('article', { class: 'sheet letter' }, h('div', { class: 'from' }, face(), h('span', {}, L.douglas.title, ' ', time(g.opened))), String(g.text).split(/\n{2,}/).map((x) => say('p', '', x)), g.recommendation && h('p', { class: 'recl' }, h('strong', {}, G.recommend, ' ', G.rec[g.recommendation], '.'))),
      g.covers.some((c) => c === 'G4' || c === 'G5') && (sample(p, g.title) || ((p.result || g.evidence.some((e) => e.kind === 'preview')) && sect(G.preview, 'try', h('p', {}, G.previewNone), btn(L.project.openResult, 'open-result', { kind: 'quiet', id: p.id })))),
      spec && p.spec.requirements.length > 0 && sect(L.spec.reqs, 'gr', h('ul', { class: 'plain' }, p.spec.requirements.map((r) => h('li', {}, t(r.text)))), link(L.spec.openSpec, `spec/${p.id}`, 'link', 'to-spec')),
      g.evidence.some((e) => e.kind !== 'preview') && sect(G.evidence, 'ev', h('ul', { class: 'evid' }, g.evidence.filter((e) => e.kind !== 'preview').map((e) => { const on = S.ui.doc === e.path; return h('li', {}, h('button', { type: 'button', class: 'linkb', 'aria-expanded': String(on), ...act('evidence', e.path) }, chev(), t(e.label)), on && docBody(p, e.path)); }))),
      g.checks.length > 0 && sect(G.checks, 'ch', checks(g.checks))),
    h('aside', { class: 'decide yours', 'aria-labelledby': 'dec-h' }, h('h2', { id: 'dec-h' }, G.decide), g.actions.includes('go') && h('div', { class: 'go' }, btn(G.act.go, 'decide', { kind: 'act', id: 'go', disabled: Boolean(open) }), h('p', { class: 'hint' }, G.hint.go)),
      h('ul', { class: 'others' }, other.map((a) => { const on = open === a; return h('li', { class: a }, h('button', { type: 'button', class: 'linkb', 'aria-expanded': String(on), ...act('answer', a), disabled: S.lost }, chev(), G.act[a]),
        on && h('div', { class: 'more' }, a === 'kill' ? [h('p', {}, h('strong', {}, G.killAsk)), h('p', {}, G.killBody), h('div', { class: 'two-b' }, btn(G.killYes, 'decide', { kind: 'stop', id: 'kill' }), btn(G.killNo, 'answer', { kind: 'plain', id: 'kill', local: true }))]
          : [h('p', { class: 'hint' }, G.hint[a]), G.textFor[a] && field({ key: k(a), label: G.textFor[a], rows: 3 }), btn(G.sendFor[a], 'decide', { kind: 'act', id: a })])); }))))];
  };
  const chev = () => h('svg', { class: 'chev', viewBox: '0 0 16 16', 'aria-hidden': 'true' }, h('path', { d: 'M4 6l4 4 4-4' }));

  function docBody(p, path) {
    const d = S.docs[`${p.id}|${path}`];
    if (!d) return h('div', { class: 'paper' }, skeleton(3)); if (d.fail) return h('div', { class: 'paper' }, h('p', { class: 'fault' }, L.project.docFail));
    return h('div', { class: 'paper', dir: dirOf(d.text) }, d.text.trim() ? globalThis.HWDoc.render(d.text, h, t) : h('p', { class: 'none' }, L.project.docEmpty));
  }
  pages.doc = (p, path) => { const d = (p.documents || []).find((x) => x.path === path); return [h('header', { class: 'top' }, link([t(p.title)], `project/${p.id}`, 'back'), h('h1', { tabindex: '-1' }, d ? t(d.title) : L.project.doc)), docBody(p, path)]; };

  pages.douglas = () => { const D = L.douglas; return [head(D.title, { lead: D.lead }), h('div', { class: 'room' }, talk((S.home.messages || []).filter((m) => !m.project), ''), h('div', { class: 'compose' }, field({ key: 'say.', label: D.input, quiet: true, placeholder: D.input, rows: 3 }), h('div', { class: 'two-b' }, btn(L.send, 'say', { kind: 'act', id: '' }))), h('p', { class: 'hint' }, D.newHint, ' ', link(L.newProject, 'open', 'link', 'new-project')))]; };

  pages.company = () => {
    const C = L.company; const roles = S.home.roles || []; const busy = roles.filter((r) => r.busy); const free = roles.filter((r) => !r.busy);
    const line = (r) => { const p = r.busy && (S.home.projects || []).find((x) => x.id === r.busy.project); return h('li', { 'data-id': `role-${r.code}` }, r.code === 'AM' ? face() : null, h('div', {}, h('h3', {}, t(roleName(r.code)), r.code === 'AM' && ` (${L.douglas.title})`), say('p', '', r.purpose)), p && h('p', { class: 'on' }, mark('now', h('span', {}, link([t(p.title)], `project/${p.id}`, 'link', `role-p-${r.code}`), ' ', since(r.busy.since))))); };
    return [head(C.title, { lead: C.lead }), sect(C.working, 'cw', busy.length ? h('ul', { class: 'roles' }, busy.map(line)) : h('p', { class: 'none' }, C.nobody)), sect(C.free, 'cf', h('ul', { class: 'roles free' }, free.map(line)))];
  };

  function meter(w, line, label) {
    const U = L.usage; return h('section', { class: 'meter', 'aria-label': label }, h('h2', {}, label), h('p', { class: 'big num' }, h('bdi', { dir: 'ltr' }, `${w.pct}%`), h('span', {}, ` ${U.used}`)), h('div', { class: 'gauge', role: 'img', 'aria-label': `${w.pct}% ${U.used}. ${U.line(line)}` }, h('i', { style: `inline-size:${Math.min(100, w.pct)}%`, class: w.pct >= line ? 'over' : null }), h('b', { style: `inset-inline-start:${line}%` })), h('p', { class: 'hint' }, U.resets, ' ', h('time', { datetime: w.resets_at }, resetAt(w.resets_at))));
  }
  pages.usage = () => {
    const U = L.usage; const u = S.home.usage; const v = Number(S.drafts['usage.pause'] ?? u.pause_pct);
    return [head(U.title, { lead: U.lead }), u.readable ? h('div', { class: 'meters' }, meter(u.session, u.pause_pct, U.session), meter(u.week, u.pause_pct, U.week)) : h('section', { class: 'news' }, h('h2', {}, U.unreadable), h('p', {}, U.unreadableBody)),
      sect(U.control, 'pl', h('p', { class: 'lead2' }, U.controlHint), h('div', { class: 'stepper' }, btn(minus(), 'pause-step', { id: '-5', kind: 'quiet sq', aria: U.less, disabled: v <= 50 }), h('input', { type: 'range', min: 50, max: 95, step: 5, value: String(v), 'data-field': 'usage.pause', 'aria-label': U.control, 'aria-valuetext': `${v}%`, disabled: S.lost }), btn(plus(), 'pause-step', { id: '5', kind: 'quiet sq', aria: U.more, disabled: v >= 95 }), h('output', { class: 'num', 'data-live': 'pause' }, h('bdi', { dir: 'ltr' }, `${v}%`)), btn(U.save, 'pause-save', { kind: 'act', disabled: v === u.pause_pct })))];
  };
  const minus = () => h('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' }, h('path', { d: 'M3 8h10' })); const plus = () => h('svg', { viewBox: '0 0 16 16', 'aria-hidden': 'true' }, h('path', { d: 'M3 8h10M8 3v10' }));

  const langPick = () => h('fieldset', {}, h('legend', {}, L.settings.language), h('div', { class: 'picks' }, Object.entries(LANG).map(([k, v]) => pick('lang', k, h('span', { lang: k }, v.name), S.lang === k))));
  pages.settings = () => {
    const G = L.settings; const o = S.home.engine && S.home.engine.old_town; const theme = store.get('theme') || S.ui.theme || 'auto';
    return [head(G.title), h('div', { class: 'form narrow' }, langPick(), h('fieldset', {}, h('legend', {}, G.theme), h('div', { class: 'picks' }, ['auto', 'light', 'dark'].map((k) => pick('theme', k, G.themes[k], theme === k)))), field({ key: 'name', label: G.name, hint: G.nameHint, line: true }), btn(G.save, 'name-save', { kind: 'act' }),
      o && o.found && sect(G.old, 'old', h('p', {}, o.backup ? G.oldYes : G.oldNo), o.backup && o.backup.at && h('p', { class: 'hint' }, G.oldAt, ' ', time(o.backup.at))), S.home.engine && h('p', { class: 'hint' }, G.about, ' ', h('bdi', { dir: 'ltr' }, S.home.engine.version)))];
  };

  pages.start = () => {
    const B = L.start; const pl = S.plan; const ok = Array.isArray(pl) && pl[0] === 2 && pl[1] === true; const named = Boolean(nameOf(S.home.settings)); const at = !ok ? 1 : !named ? 2 : 3;
    const step = (n, title, ...kids) => h('li', { class: n < at ? 'done' : n === at ? 'now' : 'todo', 'aria-current': n === at ? 'step' : null }, h('i', { 'aria-hidden': 'true' }), h('div', {}, h('h2', {}, title), n <= at && kids));
    return [h('div', { class: 'first' }, h('h1', { tabindex: '-1' }, B.title), h('p', { class: 'lead' }, B.lead), h('ol', { class: 'begin' },
      step(1, B.s1, h('p', { role: 'status' }, pl === undefined ? B.s1wait : ok ? B.s1ok : !pl || pl[0] === 1 ? B.s1silent : pl[0] === 0 ? B.s1no : B.s1out), !ok && pl !== undefined && btn(B.recheck, 'plan-check', { kind: 'act' })),
      step(2, B.s2, at === 2 && [langPick(), field({ key: 'name', label: L.settings.name, hint: L.settings.nameHint, line: true }), btn(B.next, 'name-save', { kind: 'act' })]),
      step(3, B.s3, h('p', {}, B.s3body), link(L.newProject, 'open', 'btn act', 'new-project'))))];
  };

  // ---------- the frame ----------
  const skeleton = (n) => h('div', { class: 'skel', 'aria-hidden': 'true' }, Array.from({ length: n }, () => h('i', {})));
  function route() { const [name, id, ...rest] = decodeURI(location.hash.replace(/^#\/?/, '')).split('/'); return { name: name || 'home', id, rest: rest.length ? decodeURIComponent(rest.join('/')) : null }; }
  // Until the person gives a name the engine answers with its own word for "the client".
  const nameOf = (s) => { const n = (s && s.client_name) || ''; return n === 'הלקוח' ? '' : n; };
  const isFirst = () => S.home && !(S.home.projects || []).length && !nameOf(S.home.settings);
  function view() {
    const r = route(); let name = pages[r.name] ? r.name : 'home'; let body;
    if (name === 'home' && (isFirst() || S.ui.starting)) name = 'start';
    const needs = NEEDS.includes(name);
    if (!S.home) body = S.lost ? null : [h('p', { class: 'vh', role: 'status' }, L.loading), skeleton(5)];
    else if (needs) { const p = S.project[r.id]; body = p === undefined ? (S.lost ? null : [h('p', { class: 'vh', role: 'status' }, L.loading), skeleton(5)]) : p === null ? [h('h1', { tabindex: '-1' }, L.notFound), link(L.backHome, '')] : pages[name](p, r.rest); } else body = pages[name]();
    const u = S.home && S.home.usage; const nav = [['', 'home', L.nav.home], ['douglas', 'douglas', L.nav.douglas], ['company', 'company', L.nav.company], ['usage', 'usage', L.nav.usage], ['settings', 'settings', L.nav.settings]];
    const here = needs || name === 'open' || name === 'start' ? 'home' : name; const waiting = S.home ? (S.home.projects || []).filter(isYours).length : 0;
    return h('div', { class: 'app', id: 'app' }, h('a', { class: 'skip', href: '#main', ...act('skip') }, L.skip),
      h('header', { class: 'shell' }, h('a', { class: 'brand', href: '#/', ...act('go', 'brand') }, logo('logo'), h('span', { translate: 'no' }, 'HallWard')),
        h('nav', { 'aria-label': L.nav.label }, nav.map(([to, k, v]) => h('a', { href: `#/${to}`, 'aria-current': here === k ? 'page' : null, ...act('go', `nav-${k}`) }, icon(k), h('span', {}, v), k === 'home' && waiting > 0 && h('b', { class: 'num', 'aria-label': waiting === 1 ? L.count.one : L.count.many(waiting) }, String(waiting))))),
        u && u.readable && h('a', { class: 'mini-use', href: '#/usage', ...act('go', 'mini-usage') }, h('span', {}, L.usage.title), h('span', { class: 'gauge', 'aria-hidden': 'true' }, h('i', { style: `inline-size:${Math.min(100, u.session.pct)}%` }), h('b', { style: `inset-inline-start:${u.pause_pct}%` })), h('span', { class: 'num' }, h('bdi', { dir: 'ltr' }, `${u.session.pct}%`), ` ${L.usage.used}`))),
      h('main', { id: 'main', tabindex: '-1' },
        S.lost && h('section', { class: 'alert', role: 'alert', 'data-id': 'lost' }, h('div', {}, h(S.home ? 'h2' : 'h1', {}, L.lost.title), h('p', {}, S.at && S.home ? [L.lost.body, ' ', L.lost.at, ' ', time(new Date(S.at).toISOString()), '.'] : L.lost.first)), btn(L.lost.retry, 'retry', { kind: 'quiet', local: true })),
        !S.lost && u && u.state === 'paused' && name !== 'usage' && h('section', { class: 'alert calm', role: 'status', 'data-id': 'usage-paused' }, h('div', {}, h('h2', {}, L.usage.pausedShort), h('p', {}, L.usage.pausedBody(resetAt((u.session.pct >= u.pause_pct ? u.session : u.week).resets_at)))), link(L.usage.title, 'usage', 'btn quiet', 'paused-usage')),
        S.refused && h('section', { class: 'alert', role: 'alert', 'data-id': 'refused' }, h('div', {}, h('h2', {}, L.refused), say('p', '', S.refused)), h('button', { type: 'button', class: 'x', 'aria-label': L.toastClose, ...act('refused-close') }, cross())),
        h('div', { class: `page p-${name}`, 'data-key': `${name}/${r.id || ''}/${r.rest || ''}/${body && S.home ? 1 : 0}` }, body)),
      h('p', { class: `toast ${S.toast ? 'on' : ''}`, role: 'status', 'data-id': 'toast' }, S.toast));
  }
  const ICON = { home: 'M3 5h14M3 10h14M3 15h9', douglas: 'M7.5 6v4M12.5 6v4M6.5 13.5c2 1.6 5 1.6 7 0', company: 'M6 9a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM14 9a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM2 16c0-2.5 1.8-4 4-4s4 1.5 4 4M12 12.3c.6-.2 1.300-.3 2-.3 2.200 0 4 1.500 4 4', usage: 'M3 14a7 7 0 0114 0M10 14l3-4', settings: 'M3 6h8M15 6h2M3 14h2M9 14h8M13 4v4M7 12v4' };
  const icon = (k) => h('svg', { class: 'ic', viewBox: '0 0 20 20', 'aria-hidden': 'true' }, h('path', { d: ICON[k] }));

  // ---------- drawing ----------
  function morph(a, b) {
    if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName || (a.nodeType === 1 && a.getAttribute('data-key') !== b.getAttribute('data-key'))) { a.replaceWith(b); return; }
    if (a.nodeType === 3) { if (a.data !== b.data) a.data = b.data; return; }
    if (a.nodeName === 'IFRAME' && a.srcdoc === b.srcdoc && a.src === b.src) return;   // a running preview is never started over
    for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
    for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
    if (a.nodeName === 'TEXTAREA' || a.nodeName === 'INPUT') { if (a.type === 'radio') a.checked = b.checked; else if (a.type !== 'file' && a.value !== b.value) a.value = b.value; return; }
    const from = [...a.childNodes]; const to = [...b.childNodes];
    to.forEach((n, i) => { if (from[i]) morph(from[i], n); else a.append(n); });
    from.slice(to.length).forEach((n) => n.remove());
  }
  function paint() {
    L = LANG[S.lang || 'he']; const root = document.documentElement;
    root.lang = S.lang || 'he'; root.dir = L.dir;
    const theme = store.get('theme') || S.ui.theme; if (theme && theme !== 'auto') root.dataset.theme = theme; else delete root.dataset.theme;
    const next = view(); const now = document.getElementById('app'); const wasKey = now && now.querySelector('.page') && now.querySelector('.page').dataset.key;
    if (now) morph(now, next); else document.getElementById('root').append(next);
    const key = document.querySelector('.page').dataset.key; const h1 = document.querySelector('.page h1');
    document.title = h1 ? `${h1.textContent} · HallWard` : 'HallWard';
    if (wasKey && wasKey !== key && !/\/0$/.test(wasKey)) { scrollTo(0, 0); if (h1) h1.focus({ preventScroll: true }); }
  }
  function toast(words) { S.toast = words; clearTimeout(toast.t); toast.t = setTimeout(() => { S.toast = ''; paint(); }, 5000); }

  // ---------- reading ----------
  let reading = false; let again = false;
  const WAIT = 15000;   // a door that says nothing this long is a lost door, never a frozen screen
  const timed = (call, wait = WAIT) => { let id; return Promise.race([call, new Promise((_, no) => { id = setTimeout(() => no(new Error('no answer')), wait); })]).finally(() => clearTimeout(id)); };
  async function read() {
    if (reading) { again = true; return; } reading = true;
    try {
      const r = route(); const a = await timed(api.home()); if (!a.ok || !a.json) throw new Error('home');
      S.home = a.json; if (!S.lang) S.lang = LANG[a.json.settings && a.json.settings.language] ? a.json.settings.language : 'he';
      if (S.drafts.name === undefined) S.drafts.name = nameOf(a.json.settings);
      if (r.id && NEEDS.includes(r.name)) { const p = await timed(api.project(r.id)); if (p.ok && p.json) S.project[r.id] = p.json; else if (p.status === 404) S.project[r.id] = null; else throw new Error('project'); if (r.name === 'doc' && r.rest) loadDoc(r.id, r.rest); }
      S.at = api.now(); S.lost = false;
    } catch { S.lost = true; }
    reading = false; paint(); if (isFirst() && S.plan === undefined) checkPlan();
    if (again) { again = false; read(); }
  }
  async function loadDoc(id, path) {
    const k = `${id}|${path}`; let d;
    try { const a = await api.doc(id, path); d = a.ok ? { text: a.json && typeof a.json.text === 'string' ? a.json.text : a.text } : { fail: true }; } catch { d = { fail: true }; }
    S.docs[k] = d; paint();
  }
  async function checkPlan() { S.plan = undefined; S.ui.starting = true; paint(); const slow = new Promise((ok) => setTimeout(() => ok([1, false, null]), 8000)); try { S.plan = await Promise.race([api.planStatus(), slow]); } catch { S.plan = [1, false, null]; } S.ui.starting = false; paint(); }
  let retry = 0;
  function lost() { S.lost = true; paint(); clearTimeout(retry); retry = setTimeout(connect, 5000); }
  function connect() { api.listen({ open: read, changed: read, down: lost }); }

  // ---------- sending ----------
  function refusal(a) {
    const list = (a.json && Array.isArray(a.json.refused) && a.json.refused) || []; const r = list[0];
    return !r ? L.refusedPlain : L.refusedRules[r.rule] || (dirOf(r.message) === L.dir ? r.message : `${L.refusedPlain} (${r.message})`);
  }
  async function press(name, call) {   // one press, one request; a refusal is shown and what was typed is kept
    if (S.busy || S.lost) return null; S.busy = name; S.refused = null; S.err = {}; paint(); let a = null;
    try { a = await (name === 'decide' || name === 'open-result' ? call() : timed(call(), 2 * WAIT)); } catch { S.busy = ''; lost(); return null; }
    S.busy = ''; if (!a.ok) { S.refused = refusal(a); paint(); document.querySelector('[data-id=refused]').scrollIntoView({ block: 'nearest' }); return null; } return a;
  }
  const newKey = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  function drop(prefix) { for (const k of Object.keys(S.drafts)) if (k.startsWith(prefix)) delete S.drafts[k]; store.set('drafts', S.drafts); }
  const go = (to) => { location.hash = `#/${to}`; };
  function faults(e) { S.err = e; paint(); const f = document.querySelector('[data-err], .fault'); if (f) { const box = f.matches('textarea,input') ? f : f.closest('fieldset, .field').querySelector('input:not([type=file]), textarea'); if (box) box.focus(); } }
  const drafted = (k, q) => { const v = S.drafts[k]; const text = (S.drafts[`${k}.text`] || '').trim(); return { id: q.id, choice: v !== undefined && v !== '' && v !== 'd' ? Number(v) : null, text, delegated: v === 'd' }; };
  const b64 = (f) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok({ name: f.name, base64: String(r.result).split(',')[1] || '' }); r.onerror = no; r.readAsDataURL(f); });

  const on = {
    skip: () => document.getElementById('main').focus(),
    retry: () => connect(), 'refused-close': () => { S.refused = null; paint(); }, 'show-all': () => { S.ui.all = true; paint(); },
    'file-remove': (i) => { S.files.splice(Number(i), 1); S.err = {}; paint(); }, 'plan-check': checkPlan,
    async 'open-send'() {
      const d = (k) => (S.drafts[`open.${k}`] || '').trim(); const e = {};
      if (!d('kind')) e['open.kind'] = L.open.kindMissing; if (d('need').length < 3) e['open.need'] = L.open.needMissing; if (Object.keys(e).length) return faults(e);
      S.ui.key = S.ui.key || newKey();
      const a = await press('open-send', async () => api.send('open', { key: S.ui.key, kind: d('kind'), need: S.drafts['open.need'], who_for: d('who_for'), have: d('have'), deadline: d('deadline'), links: d('links').split(/\s*\n\s*/).filter(Boolean), files: await Promise.all(S.files.map(b64)) }));
      if (!a) return; S.ui.key = null; S.files = []; drop('open.'); const j = a.json || {}; const id = (j.project && j.project.id) || j.project || j.id; go(id ? `project/${id}` : ''); read();
    },
    later: () => { store.set('drafts', S.drafts); toast(L.round.savedToast); go(''); },
    async 'round-send'(id) {
      const p = S.project[id]; const r = openRound(p); const e = {}; for (const q of r.items) if (!answered(rk(p, r, q))) e[rk(p, r, q)] = L.round.missing; if (Object.keys(e).length) return faults(e);
      const list = r.items.map((q) => ({ q, ...drafted(rk(p, r, q), q) }));
      const a = await press('round-send', () => r.work ? api.send('answers', { project: id, questions: r.id, answers: list.map(({ q, choice, text, delegated }) => ({ id: q.id, text: delegated ? q.options[q.recommended] || L.round.delegate : [choice != null ? q.options[choice] : '', text].filter(Boolean).join('. ') })) }) : api.send('round', { project: id, round: r.id, answers: list.map(({ q, ...x }) => x) }));
      if (a) { drop(`${r.work ? 'work' : 'round'}.${id}.${r.id}.`); go(`project/${id}`); read(); }
    },
    'playback-yes': async (id) => { const p = S.project[id]; if (await press('playback-yes', () => api.send('playback', { project: id, n: p.playback.n, decision: PLAYBACK.yes, text: '' }))) { go(`project/${id}`); read(); } },
    'playback-fix': () => { S.ui.fix = !S.ui.fix; S.err = {}; paint(); if (S.ui.fix) document.querySelector('.ask textarea').focus(); },
    async 'playback-send'(id) { const k = `playback.${id}`; const text = (S.drafts[k] || '').trim(); if (!text) return faults({ [k]: L.playback.fixMissing }); if (await press('playback-send', () => api.send('playback', { project: id, n: S.project[id].playback.n, decision: PLAYBACK.fix, text }))) { drop(k); S.ui.fix = false; go(`project/${id}`); read(); } },
    'change-open': (x) => { const [round, id] = x.split('.'); S.ui.change = { round: Number(round), id, effect: null }; const p = S.project[route().id]; const q = p.interview.rounds.find((r) => r.id === Number(round)).items.find((y) => y.id === id); const k = `change.${p.id}.${round}.${id}`; S.drafts[k] = q.answer && q.answer.delegated ? 'd' : q.answer && q.answer.choice != null ? String(q.answer.choice) : ''; S.drafts[`${k}.text`] = (q.answer && q.answer.text) || ''; paint(); const f = document.querySelector('.answers .more input'); if (f) f.focus(); },
    'change-close': () => { const c = S.ui.change; S.ui.change = null; S.err = {}; paint(); if (c) { const b = document.querySelector(`[data-act=change-open][data-id="${c.round}.${c.id}"]`); if (b) b.focus(); } },
    'change-preview': (id) => changeAnswer(id, true), 'change-apply': (id) => changeAnswer(id, false),
    'ref-open': (id) => { const b = document.querySelector(`[data-act=ref-open][data-id="${id}"]`); S.ui.ref = b.getAttribute('aria-expanded') === 'true' ? null : id; paint(); },
    'point-open': (id) => { const pid = route().id; const k = `ref.${pid}.${id}`; const was = S.ui.point; S.ui.point = was === id ? null : id; if (S.ui.point) { const [r, x] = id.split('/'); S.drafts[k] = S.project[pid].references.find((y) => y.id === r).points.find((y) => y.id === x).decision; } paint(); const f = S.ui.point ? document.querySelector('.points .more input') : document.querySelector(`[data-act=point-open][data-id="${id}"]`); if (f) f.focus(); },
    async 'point-send'(id) { const pid = route().id; const [reference, x] = id.split('/'); const k = `ref.${pid}.${id}`; if (await press('point-send', () => api.send('correct-reference', { project: pid, reference, point: x, decision: S.drafts[k], text: (S.drafts[`${k}.text`] || '').trim() }))) { S.ui.point = null; drop(k); toast(L.refs.saved); await read(); } },
    async 'add-link'(id) { const k = `link.${id}`; let url = (S.drafts[k] || '').trim(); if (url && !/^[a-z]+:/i.test(url)) url = `https://${url}`; try { const u = new URL(url); if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) throw new Error('address'); } catch { return faults({ [k]: L.refs.badLink }); } if (await press('add-link', () => api.send('add-link', { project: id, url }))) { drop(k); toast(L.refs.added); await read(); } },
    evidence: (path) => { const id = route().id; S.ui.doc = S.ui.doc === path ? null : path; paint(); if (S.ui.doc && !S.docs[`${id}|${path}`]) loadDoc(id, path); },
    answer: (a) => { S.ui.answer = S.ui.answer === a ? null : a; S.err = {}; paint(); if (S.ui.answer) { const f = document.querySelector(`.others .${a} textarea`) || document.querySelector(`.others .${a} .more .btn:last-child`); if (f) f.focus(); } },
    async decide(d) {
      const id = route().id; const p = S.project[id]; const g = p.gate; const k = `gate.${g.id}.${d}`; const text = (S.drafts[k] || '').trim(); if (L.gate.textFor[d] && !text) return faults({ [k]: L.gate.textMissing });
      if (!await press('decide', () => api.gate({ gate: g.id, decision: d, text }))) return;
      S.ui.recorded = { project: id, gate: g.id, title: g.title, decision: d, text, at: new Date(api.now()).toISOString() }; S.ui.answer = null; drop(`gate.${g.id}.`); await read();
      const done = (S.project[id].gates_done || []).filter((x) => g.covers.includes(x.gate) && x.decision === d).slice(-1)[0]; if (done) S.ui.recorded.at = done.decided; paint(); scrollTo(0, 0); document.querySelector('.page h1').focus({ preventScroll: true });
    },
    'talk-mode': (m) => { S.ui.talk = m; paint(); },
    async say(id) { const k = `say.${id || ''}`; const text = (S.drafts[k] || '').trim(); if (!text) return; if (await press('say', () => api.send('say', { key: newKey(), text, project: id || null }))) { drop(k); paint(); read(); } },
    async change(id) { const k = `change.${id}`; const text = (S.drafts[k] || '').trim(); if (!text) return; if (await press('change', () => api.send('change', { project: id, text }))) { delete S.drafts[k]; store.set('drafts', S.drafts); paint(); read(); } },
    hold: async (id) => { if (await press('hold', () => api.send('hold', { project: id }))) read(); }, resume: async (id) => { if (await press('resume', () => api.send('resume', { project: id }))) read(); },
    'open-result': async (id) => { if (await press('open-result', () => api.openResult(id))) { toast(L.project.opened); paint(); } },
    'pause-step': (x) => { const v = Number(S.drafts['usage.pause'] ?? S.home.usage.pause_pct); S.drafts['usage.pause'] = String(Math.min(95, Math.max(50, v + Number(x)))); paint(); },
    'pause-save': () => settings({ pause_pct: Number(S.drafts['usage.pause']) }, L.usage.saved, () => { delete S.drafts['usage.pause']; }),
    'name-save': () => { const name = (S.drafts.name || '').trim(); if (!name) return faults({ name: L.start.nameMissing }); settings({ client_name: name, language: S.lang }, L.settings.saved); },
  };
  async function settings(change, words, then) { const s = S.home.settings || {}; const a = await press(change.pause_pct ? 'pause-save' : 'name-save', () => api.send('settings', { language: s.language, client_name: s.client_name, pause_pct: s.pause_pct, ...change })); if (a) { if (then) then(); toast(words); await read(); } }
  async function changeAnswer(id, preview) {
    const c = S.ui.change; const p = S.project[id]; const q = p.interview.rounds.find((r) => r.id === c.round).items.find((x) => x.id === c.id); const k = `change.${id}.${c.round}.${c.id}`; const n = drafted(k, q); const was = q.answer || {};
    if (n.choice === was.choice && n.text === (was.text || '') && n.delegated === Boolean(was.delegated)) return faults({ [k]: L.spec.same });
    const a = await press(preview ? 'change-preview' : 'change-apply', () => api.send('change-answer', { project: id, round: c.round, ...n, preview })); if (!a) return;
    if (preview) { S.ui.change = { ...c, effect: (a.json && a.json.effect) || { fields: [], text: '' } }; paint(); document.querySelector('[data-act=change-apply]').focus(); } else { S.ui.change = null; drop(k); toast(L.spec.changed); await read(); }
  }

  // ---------- events ----------
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (!b || b.disabled) return; const f = on[b.dataset.act]; if (f) { if (b.dataset.act === 'skip') e.preventDefault(); f(b.dataset.id); } });
  document.addEventListener('submit', (e) => e.preventDefault());
  document.addEventListener('input', (e) => {
    const k = e.target.dataset.field; if (!k || e.target.type === 'radio' || e.target.type === 'file') return;
    S.drafts[k] = e.target.value; store.set('drafts', S.drafts); const d = dirOf(e.target.value); if (e.target.type !== 'range') { if (d) e.target.dir = d; else e.target.removeAttribute('dir'); }
    if (S.ui.change && k.startsWith('change.')) S.ui.change.effect = null;
    if (e.target.type === 'range' || S.err[k] || /^(round|work|change)\./.test(k)) { delete S.err[k]; delete S.err[k.replace(/\.text$/, '')]; paint(); }
  });
  document.addEventListener('change', (e) => {
    const k = e.target.dataset.field; if (e.target.type === 'file') { take([...e.target.files]); e.target.value = ''; return; } if (!k || e.target.type !== 'radio') return;
    if (k === 'lang') { S.lang = e.target.value; if (S.home && !isFirst() && !S.lost) settings({ language: S.lang }, LANG[S.lang].settings.saved); paint(); return; }
    if (k === 'theme') { S.ui.theme = e.target.value; store.set('theme', e.target.value); paint(); return; }
    S.drafts[k] = e.target.value; delete S.err[k]; store.set('drafts', S.drafts); if (S.ui.change) S.ui.change.effect = null; paint();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && e.target.matches('textarea')) { const b = e.target.closest('.compose, .more, form'); const s = b && b.querySelector('.btn.act, .compose .btn.quiet'); if (s) s.click(); } if (e.key === 'Escape' && S.ui.answer) on.answer(S.ui.answer); });
  function take(list) {
    S.err = {}; const next = [...S.files];
    for (const f of list) { if (!FILES.ends.some((x) => f.name.toLowerCase().endsWith(x))) { S.err.files = L.open.filesType(f.name); continue; } next.push(f); }
    if (next.length > FILES.max) S.err.files = L.open.filesMany; else if (next.reduce((n, f) => n + f.size, 0) > FILES.bytes) S.err.files = L.open.filesBig; else S.files = next; paint();
  }
  addEventListener('hashchange', () => { S.ui = { theme: S.ui.theme, key: S.ui.key, talk: 'say' }; S.err = {}; S.refused = null; paint(); if (!S.lost) read(); });
  setInterval(() => { for (const x of document.querySelectorAll('[data-ago]')) x.textContent = ago(x.dataset.ago); }, 20000);
  S.drafts = store.get('drafts') || {}; delete S.drafts.name;
  if (globalThis.HWSample) globalThis.HWSample.attach({ S, read, paint, go, lost });
  paint(); connect();
})();
