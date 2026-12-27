// A small reader for the company's documents (markdown). It builds elements and text nodes only:
// markup inside a document is shown as the text it is, and an address is shown, never followed.
(function () {
  'use strict';
  function inline(text, h, t) {
    const out = []; let rest = String(text);
    const rule = /`([^`]+)`|\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\s][^*]*)\*|!?\[([^\]]*)\]\(([^)\s]+)[^)]*\)/;
    for (let m; (m = rule.exec(rest)); rest = rest.slice(m.index + m[0].length)) {
      if (m.index) out.push(rest.slice(0, m.index));
      if (m[1] !== undefined) out.push(h('code', { dir: 'ltr' }, m[1])); else if (m[2] || m[3]) out.push(h('strong', {}, m[2] || m[3])); else if (m[4]) out.push(h('em', {}, m[4])); else out.push(t(m[5] || m[6]), m[5] && m[5] !== m[6] ? [' (', h('bdi', { dir: 'ltr' }, m[6]), ')'] : '');
    }
    if (rest) out.push(rest); return out;
  }
  function render(text, h, t) {
    const lines = String(text).replace(/\r/g, '').split('\n'); const out = []; let i = 0; const put = (tag, s, p) => out.push(h(tag, p || {}, inline(s, h, t)));
    const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    while (i < lines.length) {
      const l = lines[i]; let m;
      if (!l.trim()) { i++; continue; }
      if (/^\s*```/.test(l)) { const code = []; for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i]); i++; out.push(h('pre', { dir: 'ltr', tabindex: '0' }, h('code', {}, code.join('\n')))); continue; }
      if ((m = /^(#{1,6})\s+(.*)$/.exec(l))) { put(`h${Math.min(6, m[1].length + 1)}`, m[2].replace(/\s+#+$/, '')); i++; continue; }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { out.push(h('hr', {})); i++; continue; }
      if (/^\s*\|/.test(l) && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1] || '') && /-/.test(lines[i + 1] || '')) { const head = cells(l); const rows = []; for (i += 2; i < lines.length && /^\s*\|/.test(lines[i]); i++) rows.push(cells(lines[i])); out.push(h('div', { class: 'scrollx', tabindex: '0' }, h('table', {}, h('thead', {}, h('tr', {}, head.map((c) => h('th', { scope: 'col' }, inline(c, h, t))))), h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c) => h('td', {}, inline(c, h, t))))))))); continue; }
      if ((m = /^\s*([-*+]|\d+[.)])\s+/.exec(l))) { const ol = /\d/.test(m[1]); const items = []; const li = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/; for (let x; i < lines.length && (x = li.exec(lines[i])); i++) items.push(x[1]); out.push(h(ol ? 'ol' : 'ul', {}, items.map((x) => h('li', {}, inline(x.replace(/^\[[ xX]\]\s+/, ''), h, t))))); continue; }
      if (/^\s*>/.test(l)) { const q = []; for (; i < lines.length && /^\s*>/.test(lines[i]); i++) q.push(lines[i].replace(/^\s*>\s?/, '')); put('blockquote', q.join(' ')); continue; }
      const para = [l]; for (i++; i < lines.length && lines[i].trim() && !/^\s*(#{1,6}\s|```|>|\||[-*+]\s|\d+[.)]\s)/.test(lines[i]); i++) para.push(lines[i]); put('p', para.join(' '));
    }
    return out;
  }
  globalThis.HWDoc = { render, inline };
})();
