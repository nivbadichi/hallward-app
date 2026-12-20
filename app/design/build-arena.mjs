// Builds app/design/first-page.html from arena.src.html by putting the 3D
// models and the drawing library inside the page, so the page is one file that
// opens anywhere. Run from the repository root:  node app/design/build-arena.mjs
// It reads files and writes one file. It starts nothing and reaches no network.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const V = path.join(here, 'vendor');
const b64 = (p) => fs.readFileSync(p).toString('base64');
const text = (p) => fs.readFileSync(p, 'utf8');

// the building pieces the page uses; a piece not named here is left out
const PIECES = ['pillar', 'pillar_decorated', 'column', 'banner_patternA_red', 'banner_patternA_blue', 'banner_patternA_green', 'banner_patternA_yellow', 'banner_patternA_white', 'banner_patternA_brown', 'banner_shield_yellow', 'banner_shield_red', 'torch_lit', 'barrel_large', 'barrel_small_stack', 'box_large', 'crates_stacked', 'chest_gold', 'coin_stack_large', 'coin_stack_medium', 'coin_stack_small', 'sword_shield', 'sword_shield_gold', 'stool', 'keg_decorated', 'stairs_wide', 'bed_floor', 'table_medium_decorated_A', 'trunk_medium_A', 'table_long_decorated_A', 'shelf_small_candles', 'chair'];

// The library is written as modules, and a page that is one file cannot load a
// module from its own text everywhere (a strict page refuses it). So the three
// files are turned into one ordinary script here: each file becomes a function,
// its "import" lines read from what the function is given, and its "export"
// lines become what the function returns. The files in vendor/ are not changed.
const pairs = (list) => list.split(',').map((x) => x.trim()).filter(Boolean).map((x) => x.split(/\s+as\s+/));
const fromThree = (code) => code.replace(/import\s*\{([^}]*)\}\s*from\s*'three';/, (m, l) => 'const {' + pairs(l).map(([a, b]) => (b ? a + ':' + b : a)).join(',') + '} = THREE;');
const exportsToReturn = (code) => {
  const found = [];
  code = code.replace(/^export\s+function\s+(\w+)/gm, (m, n) => { found.push(n); return 'function ' + n; });
  let last = false;
  code = code.replace(/export\s*\{([^}]*)\}\s*;?\s*$/, (m, l) => { last = true; return 'return {' + pairs(l).map(([a, b]) => (b ? b + ':' + a : a)).concat(found).join(',') + '};'; });
  if (!last) throw new Error('a library file has no export list at its end');
  return code;
};
const three = exportsToReturn(text(path.join(V, 'three', 'three.module.min.js')));
const bgu = exportsToReturn(fromThree(text(path.join(V, 'three', 'BufferGeometryUtils.js'))));
const gltf = exportsToReturn(fromThree(text(path.join(V, 'three', 'GLTFLoader.js'))).replace(/import\s*\{([^}]*)\}\s*from\s*'\.\.\/utils\/BufferGeometryUtils\.js';/, (m, l) => 'const {' + l + '} = BGU;'));
for (const [n, c] of [['three', three], ['BufferGeometryUtils', bgu], ['GLTFLoader', gltf]]) if (/^\s*(import|export)\b/m.test(c)) throw new Error(n + ' still has an import or export line');
// createImageBitmap is hidden from the loader on purpose: without it the loader
// reads a model's pictures through an ordinary image, which a strict page allows.
const lib = ('window.__LIB=(function(){var THREE=(function(){"use strict";' + three + '\n})();var BGU=(function(THREE){"use strict";' + bgu + '\n})(THREE);var G=(function(THREE,BGU,createImageBitmap){"use strict";' + gltf + '\n})(THREE,BGU);return{THREE:THREE,GLTFLoader:G.GLTFLoader}})();')
  .replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
// the rewriting above is by pattern; this reads the result as a browser would, so a
// library file it does not fit stops the build here and not in the page
try { new vm.Script(lib, { filename: 'the library as one script' }); } catch (e) { throw new Error('the library did not survive being made into one script: ' + e.message); }

const art = { m: {} };
for (const c of ['Knight', 'Barbarian', 'Mage', 'Rogue', 'Rogue_Hooded']) art.m[c] = b64(path.join(V, 'kaykit', 'characters', c + '.glb'));
for (const p of PIECES) art.m[p] = b64(path.join(V, 'kaykit', 'dungeon', p + '.glb'));
art.m.colosseum = b64(path.join(V, 'colosseum', 'colosseum.glb'));

const libMark = '/*__LIB__*/';
const mark = '"__ART__"';
const raw = text(path.join(here, 'arena.src.html'));
if (!raw.includes(mark) || !raw.includes(libMark)) throw new Error('the page has no place for the models or the library');
const json = JSON.stringify(art);
// for trying the page locally: node app/design/build-arena.mjs --split <folder>
// writes a small page and the models and library beside it as a second file, into that folder
const split = process.argv.indexOf('--split');
if (split > 0) {
  const dir = process.argv[split + 1];
  fs.writeFileSync(path.join(dir, 'arena-art.js'), lib + '\nwindow.__ART=' + json + ';');
  fs.writeFileSync(path.join(dir, 'arena-test.html'), '<!doctype html><meta charset="utf-8"><script src="arena-art.js"></script>' + raw.replace(mark, () => 'window.__ART'));
  console.log('split test page written to', dir);
}
const out = raw.replace(libMark, () => lib).replace(mark, () => json);
fs.writeFileSync(path.join(here, 'first-page.html'), out);
console.log('first-page.html written:', Math.round(out.length / 1024), 'KB,', Object.keys(art.m).length, 'models');
