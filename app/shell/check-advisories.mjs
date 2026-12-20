// Checks every package in Cargo.lock against the public list of known security
// advisories (osv.dev, which carries the Rust project's own advisory list).
// Run from app/shell:  node check-advisories.mjs
// It sends package names and versions, which are public, and nothing else.
// A weakness fails the check. A note that is not a weakness (a package nobody
// maintains any more) is printed and passes only while it is named in KNOWN_NOTES,
// so a new one is seen by a person before it is accepted.
import fs from 'node:fs';

const KNOWN_NOTES = new Set([
  'RUSTSEC-2026-0543', // chrono: unmaintained, every version; brought by serde_with under tauri-utils (shown to the owner 2026-12-08)
]);

const lock = fs.readFileSync(new URL('./Cargo.lock', import.meta.url), 'utf8');
const packages = [...lock.matchAll(/\[\[package\]\]\r?\nname = "([^"]+)"\r?\nversion = "([^"]+)"\r?\nsource = "([^"]+)"/g)]
  .map((m) => ({ name: m[1], version: m[2], source: m[3] }));
// every package but this program itself must name where it comes from; one that does not would not be checked
const all = (lock.match(/^\[\[package\]\]/gm) || []).length;
if (all !== packages.length + 1) throw new Error((all - packages.length) + ' packages in the locked list name no source; only this program itself may');
if (packages.length < 100) throw new Error('the locked list was not read: only ' + packages.length + ' packages found');
const elsewhere = packages.filter((p) => p.source !== 'registry+https://github.com/rust-lang/crates.io-index');
if (elsewhere.length) throw new Error('a package comes from somewhere other than crates.io: ' + elsewhere.map((p) => p.name).join(', '));

const ask = async (url, body) => {
  const r = await fetch(url, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error('osv.dev answered ' + r.status + ' for ' + url);
  return r.json();
};
const found = [];
let page = packages.map((p) => ({ p, token: undefined }));
while (page.length) { // an answer cut short comes with a token to ask for the rest
  const answer = await ask('https://api.osv.dev/v1/querybatch', {
    queries: page.map(({ p, token }) => ({ package: { ecosystem: 'crates.io', name: p.name }, version: p.version, page_token: token })),
  });
  if (answer.results.length !== page.length) throw new Error('the answers do not match the list');
  const next = [];
  answer.results.forEach((x, i) => {
    for (const v of x.vulns || []) found.push({ p: page[i].p, id: v.id });
    if (x.next_page_token) next.push({ p: page[i].p, token: x.next_page_token });
  });
  page = next;
}

let bad = 0;
for (const { p, id } of found) {
  const full = await ask('https://api.osv.dev/v1/vulns/' + encodeURIComponent(id));
  const kind = (full.affected || []).map((a) => a.database_specific && a.database_specific.informational).find(Boolean);
  const note = kind && KNOWN_NOTES.has(id);
  if (!note) bad++;
  console.log((note ? 'note     ' : 'ADVISORY ') + p.name + ' ' + p.version + '  ' + id + '  ' + (kind || 'weakness') + ': ' + (full.summary || '').trim());
}
console.log('checked ' + packages.length + ' packages: ' + bad + ' to act on, ' + (found.length - bad) + ' known notes');
process.exitCode = bad ? 1 : 0;
