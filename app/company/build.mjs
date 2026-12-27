// Joins the screens into one page that needs nothing beside it.
//   node app/company/build.mjs             writes company.html (made by the build, never stored)
//   node app/company/build.mjs --preview   writes preview/preview.html too (stored: anyone can open it)
// It reads files and writes files. It starts nothing and reaches no network.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (...p) => fs.readFileSync(path.join(here, ...p), 'utf8').replace(/\r\n/g, '\n');
const FIXTURES = path.join(here, '..', '..', 'engine', 'test', 'company', 'fixtures');
// A script inside a page must not hold the words that would end it early.
const safe = (code) => code.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

export function page({ extra = [], strip = '', css = '' } = {}) {
  const scripts = safe([read('strings.js'), read('api.js'), read('doc.js'), ...extra, read('app.js')].join('\n'));
  const put = (html, mark, text) => { if (html.split(mark).length !== 2) throw new Error(`the page has no single place for ${mark}`); return html.replace(mark, () => text); };
  let html = put(read('index.src.html'), '/*__STYLES__*/', read('styles.css') + css);
  html = put(html, '<!--__STRIP__-->\n', strip);
  return put(html, '/*__SCRIPTS__*/', scripts);
}
export function fixtures() {
  return Object.fromEntries(fs.readdirSync(FIXTURES).filter((f) => f.endsWith('.json')).sort().map((f) => [f.slice(0, -5), JSON.parse(fs.readFileSync(path.join(FIXTURES, f), 'utf8'))]));
}
export function preview() {
  return page({ extra: [`globalThis.HWFixtures = ${JSON.stringify(fixtures())};`, read('preview', 'sample.js')], strip: read('preview', 'strip.html'), css: read('preview', 'strip.css') });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.writeFileSync(path.join(here, 'company.html'), page());
  if (process.argv.includes('--preview')) fs.writeFileSync(path.join(here, 'preview', 'preview.html'), preview());
}
