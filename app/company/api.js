// One interface to the company, three ways to reach it. The screens never know which one is in use.
//   core:  the app's own shell (window.__TAURI__): it holds the key to the door, the page holds none
//   http:  ?door=<url>&token=<t>, for tests against a real door
//   sample: data handed in by the preview; nothing leaves the page
// Every read answers { ok, status, json, text }. A refusal is an answer, not an error; only a door that
// cannot be reached rejects.
(function () {
  'use strict';
  // What the playback's two buttons send. 'correct' is in the frozen requests; 'confirm' is its pair.
  const PLAYBACK = { yes: 'confirm', fix: 'correct' };
  const answer = (status, text) => {
    let json = null;
    try { json = JSON.parse(text); } catch { /* a document is plain text */ }
    return { ok: status >= 200 && status < 300, status, json, text: typeof text === 'string' ? text : '' };
  };
  const enc = encodeURIComponent;
  const paths = {
    home: () => 'company',
    project: (id) => `company/project?id=${enc(id)}`,
    doc: (id, path) => `company/doc?project=${enc(id)}&path=${enc(path)}`,
  };
  // Only a page served from this computer may be shown inside ours.
  function localOnly(url) {
    try { const u = new URL(url); return u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost') ? u.href : null; } catch { return null; }
  }

  function core(T) {
    const read = (what) => T.core.invoke('company_read', { what }).then((a) => answer(a[0], a[1]));
    const sent = (a) => (Array.isArray(a) ? answer(a[0], a[1]) : { ok: true, status: 200, json: a && typeof a === 'object' ? a : null, text: '' });
    return {
      kind: 'core', now: () => Date.now(),
      // The core takes its own short names, never the door's addresses (company.rs, read_address).
      home: () => read('home'), project: (id) => read(`project:${id}`), doc: (id, p) => read(`doc:${id}:${p}`),
      send: (what, body) => T.core.invoke('company_send', { what, body }).then(sent),
      gate: (g) => T.core.invoke('gate_decide', { gate: g.gate, decision: g.decision, text: g.text || '' }).then(sent),
      openResult: (project) => T.core.invoke('open_result', { project }).then(sent),
      planStatus: () => T.core.invoke('plan_status'),
      previewOf: () => null,
      // The core holds the line and tells of it as events, each [kind, status, words].
      listen(on) {
        const go = () => T.core.invoke('line_open').catch(() => on.down());
        if (this.heard) { this.heard.then(go); return; }
        this.heard = T.event.listen('town-line', (ev) => {
          const kind = Array.isArray(ev && ev.payload) ? ev.payload[0] : '';
          if (kind === 'open') on.open(); else if (kind === 'changed') on.changed(); else if (kind === 'refused' || kind === 'down') on.down();
        });
        this.heard.then(go, () => { this.heard = null; on.down(); });
      },
    };
  }

  function http(door, token) {
    const base = door.replace(/\/+$/, '') + '/';
    const ask = (path, o = {}) => fetch(base + path, {
      method: o.body ? 'POST' : 'GET', body: o.body && JSON.stringify(o.body), signal: o.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
      headers: { Authorization: `Bearer ${token}`, ...(o.body ? { 'Content-Type': 'application/json' } : {}) },
    });
    const full = (path, o) => ask(path, o).then((r) => r.text().then((t) => answer(r.status, t)));
    let line = null;
    return {
      kind: 'http', now: () => Date.now(),
      home: () => full(paths.home()), project: (id) => full(paths.project(id)), doc: (id, p) => full(paths.doc(id, p)),
      send: (what, body) => full(`company/${what}`, { body }),
      gate: (g) => full('company/gate', { body: { gate: g.gate, decision: g.decision, text: g.text || '' } }),
      openResult: async () => ({ ok: false, status: 501, json: null, text: '' }),
      planStatus: async () => [2, true, null],
      previewOf: (p) => { const url = p.result && localOnly(p.result.url); return url ? { url } : null; },
      async listen(on) {
        if (line) line.abort();
        const mine = line = new AbortController();
        try {
          const r = await ask('line', { signal: mine.signal });
          if (!r.ok) throw new Error('refused');
          const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
          for (;;) {
            const x = await reader.read();
            if (x.done) throw new Error('closed');
            buf += dec.decode(x.value, { stream: true });
            for (let k; (k = buf.indexOf('\n\n')) >= 0; buf = buf.slice(k + 2)) {
              const ev = buf.slice(0, k).split('\n').filter((l) => l.startsWith('event:')).map((l) => l.slice(6).trim())[0];
              if (ev === 'open') on.open(); else if (ev === 'changed') on.changed();
            }
            if (buf.length > 65536) buf = '';
          }
        } catch { if (line === mine) on.down(); }
      },
    };
  }

  // No shell and no door: the page says so, and shows nothing it does not know.
  const nowhere = () => { const no = () => Promise.reject(new Error('no engine')); return { kind: 'none', now: () => Date.now(), home: no, project: no, doc: no, send: no, gate: no, openResult: no, planStatus: no, previewOf: () => null, listen: (on) => on.down() }; };

  function choose() {
    if (globalThis.HWSample) return globalThis.HWSample.api({ answer });
    const T = globalThis.__TAURI__;
    if (T && T.core && typeof T.core.invoke === 'function' && T.event && typeof T.event.listen === 'function') return core(T);
    const q = new URLSearchParams(globalThis.location ? globalThis.location.search : '');
    const door = q.get('door') && localOnly(q.get('door'));
    return door ? http(door, q.get('token') || '') : nowhere();
  }
  globalThis.HWApi = { choose, core, http, answer, localOnly, PLAYBACK };
})();
