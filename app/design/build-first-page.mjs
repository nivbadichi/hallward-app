// Builds app/design/first-page.html from first-page.src.html by putting the
// pictures inside the page, so the page is one file that opens anywhere.
// Run from the repository root:  node app/design/build-first-page.mjs
// It reads files and writes one file. It starts nothing and reaches no network.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const V = path.join(here, 'vendor', 'pixel-agents');
const png = (p) => 'data:image/png;base64,' + fs.readFileSync(p).toString('base64');
const json = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

const art = { floors: [], wall: '', furn: {}, chr: {}, swaps: {}, neutral: {}, bubbles: {}, pets: {} };

for (let i = 0; i < 9; i++) art.floors.push(png(path.join(V, 'assets', 'floors', `floor_${i}.png`)));
art.wall = png(path.join(V, 'assets', 'walls', 'wall_0.png'));

const furnDir = path.join(V, 'assets', 'furniture');
for (const dir of fs.readdirSync(furnDir)) {
  const m = json(path.join(furnDir, dir, 'manifest.json'));
  const walk = (node, inh) => {
    const o = { ...inh };
    for (const k of ['orientation', 'state']) if (node[k] !== undefined) o[k] = node[k];
    if (node.type === 'asset') {
      art.furn[node.id] = {
        src: png(path.join(furnDir, dir, node.file || node.id + '.png')),
        w: node.width, h: node.height, fw: node.footprintW, fh: node.footprintH,
        bg: m.backgroundTiles || 0, cat: m.category, ori: o.orientation || '', state: o.state || '',
      };
    }
    for (const c of node.members || []) walk(c, o);
  };
  walk(m, {});
}

const artDir = path.join(V, 'characters', 'art');
const eat = (dir, prefix) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) eat(p, prefix + e.name + '/');
    else if (e.name.endsWith('.png')) art.chr[prefix + e.name.slice(0, -4)] = png(p);
  }
};
eat(artDir, '');
const wardrobe = json(path.join(artDir, 'wardrobe.json'));
for (const [cat, parts] of Object.entries(wardrobe.parts)) {
  art.swaps[cat] = {};
  for (const p of parts) {
    if (p.swaps) art.swaps[cat][p.id] = p.swaps;
    if (p.neutral) art.neutral[cat + '/' + p.id] = 1;
  }
}

for (const name of ['permission', 'waiting']) {
  const b = json(path.join(V, 'bubbles', `bubble-${name}.json`));
  art.bubbles[name] = b.pixels.map((row) => row.map((k) => b.palette[k] || ''));
}
for (const pet of fs.readdirSync(path.join(V, 'assets', 'pets'))) art.pets[pet] = png(path.join(V, 'assets', 'pets', pet, 'pet.png'));

const src = fs.readFileSync(path.join(here, 'first-page.src.html'), 'utf8');
const mark = '"__ART__"';
if (!src.includes(mark)) throw new Error('the page has no place for the pictures');
const out = src.replace(mark, () => JSON.stringify(art));
fs.writeFileSync(path.join(here, 'first-page.html'), out);
console.log('first-page.html written:', Math.round(out.length / 1024), 'KB,', Object.keys(art.furn).length, 'furniture pictures,', Object.keys(art.chr).length, 'character layers');
