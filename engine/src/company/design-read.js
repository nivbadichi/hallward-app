'use strict';
// The design of a page, read from its code (docs/plan/company-app.md, section 15, point 6; ADR-0055).
//
//   readDesign(pages, sheets, { lang }) -> { summary_facts: [text], values: [{ kind, name, value, from: 'code'|'inferred', where, count }] }
//
// Pure: nothing is opened, run or drawn. A style sheet is a stranger's text, so nothing of it is passed
// on as it stands. A value leaves here only when every word in it is a word of CSS from the lists below,
// a number, a colour, or the name of a typeface from a list of known ones. Names of rules, of
// custom properties and of files are replaced by words of our own unless they are made of known words.
// What is left cannot carry a sentence.

const MOST_VALUES = 60;
const MOST_DECLARATIONS = 60000;
const MOST_DEPTH = 50;
const MOST_EACH = { colour: 12, type: 10, spacing: 6, layout: 6, breakpoint: 5, corner: 4, border: 3, shadow: 3, mode: 2, property: 8, state: 5, motion: 6, media: 4, direction: 2, access: 6 };

const set = (words) => new Set(words.split(' '));

// ---- the reader of style sheets -----------------------------------------------------------------

/** Where a string ends. An unclosed one ends with its line, as in CSS. */
function afterString(css, start) {
  const quote = css[start];
  let i = start + 1;
  while (i < css.length) {
    if (css[i] === '\\') { i += 2; continue; }
    if (css[i] === quote) return i + 1;
    if (css[i] === '\n') return i;
    i += 1;
  }
  return css.length;
}

/** Every declaration with the rule it stands in. One pass, forward only. */
function declarationsOf(css, where) {
  const found = [];
  let rule = { selector: '', media: '', frames: false, parent: null };
  let depth = 0;
  let written = ''; // what was read since the last ; { or }
  let from = 0;
  let i = 0;
  const take = (to) => { const piece = (written + css.slice(from, to)).trim(); written = ''; return piece; };
  const declare = (piece) => {
    const colon = piece.indexOf(':');
    if (colon < 1 || colon > 80 || piece.length > 1000 || found.length >= MOST_DECLARATIONS) return;
    const property = piece.slice(0, colon).trim();
    if (!/^-{0,2}[A-Za-z][\w-]*$/.test(property)) return;
    found.push({ property: property.startsWith('--') ? property : property.toLowerCase().replace(/^-(?:webkit|moz|ms|o)-/, ''), value: piece.slice(colon + 1).replace(/!\s*important\s*$/i, '').replace(/\s+/g, ' ').trim(), rule, where });
  };
  while (i < css.length) {
    const char = css[i];
    if (char === '/' && css[i + 1] === '*') {
      written += css.slice(from, i);
      const close = css.indexOf('*/', i + 2);
      i = close < 0 ? css.length : close + 2;
      from = i;
    } else if (char === '"' || char === "'") {
      // Words in quotes are kept only for the names of typefaces, and those are checked later.
      i = afterString(css, i);
    } else if (char === '\\') i += 2;
    else if (char === '(' && /url$/i.test(css.slice(Math.max(from, i - 3), i))) {
      // An address is dropped whole: it is no value of a design, and it may hold ; and }.
      let end = i + 1;
      while (end < css.length && (css[end] === ' ' || css[end] === '\n')) end += 1;
      if (css[end] === '"' || css[end] === "'") end = afterString(css, end);
      const close = css.indexOf(')', end);
      written += `${css.slice(from, i)}()`;
      i = close < 0 ? css.length : close + 1;
      from = i;
    } else if (char === ';') { declare(take(i)); i += 1; from = i; } else if (char === '{') {
      const prelude = take(i).slice(0, 2000).toLowerCase();
      depth += 1;
      i += 1;
      from = i;
      // No real sheet goes this deep: what is inside is read as if it stood at the last level.
      if (depth > MOST_DEPTH) continue;
      rule = {
        parent: rule,
        selector: prelude.startsWith('@') ? rule.selector : prelude,
        media: /^@(?:media|container)/.test(prelude) ? `${rule.media} ${prelude}`.slice(0, 2000) : rule.media,
        frames: rule.frames || /^@(?:-\w+-)?keyframes/.test(prelude),
        starts: prelude,
      };
      if (/^@(?:media|(?:-\w+-)?keyframes)/.test(prelude) && found.length < MOST_DECLARATIONS) found.push({ property: '@', value: prelude, rule, where });
    } else if (char === '}') {
      declare(take(i));
      if (depth > 0) depth -= 1;
      if (depth < MOST_DEPTH) rule = rule.parent || rule;
      i += 1;
      from = i;
    } else i += 1;
  }
  declare(take(css.length));
  return found;
}

// ---- what may leave -----------------------------------------------------------------------------

const UNITS = 'px rem em ex ch lh rlh cap ic vw vh vmin vmax svh lvh dvh svw lvw dvw vi vb cqw cqh cqi cqb pt pc cm mm in fr s ms deg turn rad grad e';
const NUMERIC = set(`${UNITS} calc min max clamp`);
const LAYOUT = set(`${UNITS} calc min max clamp minmax repeat auto-fit auto-fill auto min-content max-content fit-content none subgrid span dense row column`);
const COLOURS = set('black silver gray grey white maroon red purple fuchsia magenta green lime olive yellow navy blue teal aqua cyan orange gold pink crimson coral salmon tomato brown chocolate tan beige ivory khaki lavender violet indigo plum orchid turquoise skyblue steelblue royalblue dodgerblue darkblue midnightblue slategray slategrey darkgray darkgrey lightgray lightgrey dimgray dimgrey gainsboro whitesmoke snow linen wheat rebeccapurple seagreen forestgreen darkgreen darkred firebrick hotpink deeppink');
const COLOUR_WORDS = set('rgb rgba hsl hsla hwb lab lch oklab oklch color srgb display-p3 deg turn none from in');
const LINES = set(`${UNITS} solid dashed dotted double groove ridge inset outset none hidden thin medium thick`);
const SHADOW = set(`${UNITS} inset none rgb rgba hsl hsla oklch oklab lab lch`);
const EASING = 'ease ease-in ease-out ease-in-out linear step-start step-end steps cubic-bezier jump-start jump-end jump-none jump-both start end';
const MOTION = set(`s ms e infinite alternate alternate-reverse normal reverse both forwards backwards none paused running ${EASING}`);
const ANIMATED = set('all none opacity transform translate scale rotate color background background-color background-position background-size border border-color border-radius box-shadow text-shadow outline outline-color outline-offset width height max-width max-height min-height top right bottom left inset margin margin-top padding fill stroke stroke-dashoffset filter backdrop-filter clip-path visibility display font-size font-weight letter-spacing text-decoration text-decoration-color grid-template-rows grid-template-columns flex gap z-index offset-distance');
const TYPEFACES = new Map(['Arial', 'Arial Hebrew', 'Helvetica', 'Helvetica Neue', 'Times New Roman', 'Times', 'Georgia', 'Garamond', 'EB Garamond', 'Courier New', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Segoe UI', 'San Francisco', 'SF Pro Display', 'SF Pro Text', 'SF Mono', 'Roboto', 'Roboto Mono', 'Roboto Slab', 'Roboto Condensed', 'Open Sans', 'Noto Sans', 'Noto Serif', 'Noto Sans Hebrew', 'Noto Serif Hebrew', 'Open Sans Hebrew', 'Source Sans Pro', 'Source Sans 3', 'Source Serif Pro', 'Source Serif 4', 'Source Code Pro', 'IBM Plex Sans', 'IBM Plex Sans Hebrew', 'IBM Plex Mono', 'IBM Plex Serif', 'Playfair Display', 'DM Sans', 'DM Serif Display', 'DM Mono', 'Work Sans', 'Fira Sans', 'Fira Code', 'PT Sans', 'PT Serif', 'Space Grotesk', 'Space Mono', 'Plus Jakarta Sans', 'Libre Franklin', 'Libre Baskerville', 'Nunito Sans', 'Public Sans', 'Instrument Sans', 'Instrument Serif', 'Cormorant Garamond', 'Frank Ruhl Libre', 'David Libre', 'Miriam Libre', 'Varela Round', 'Secular One', 'Suez One', 'Amatic SC', 'Font Awesome', 'JetBrains Mono', 'Geist Mono', 'Geist Sans', 'Be Vietnam Pro', 'Red Hat Display', 'Bebas Neue', 'Alegreya Sans', 'Crimson Pro', 'Crimson Text', 'Josefin Sans', 'Exo 2', 'Baloo 2'].map((name) => [name.toLowerCase(), name]));
for (const name of ['Heebo', 'Assistant', 'Rubik', 'Alef', 'Arimo', 'Tinos', 'Cousine', 'Inter', 'Poppins', 'Montserrat', 'Lato', 'Oswald', 'Raleway', 'Nunito', 'Ubuntu', 'Merriweather', 'Lora', 'Mulish', 'Manrope', 'Outfit', 'Sora', 'Urbanist', 'Karla', 'Barlow', 'Cabin', 'Quicksand', 'Figtree', 'Lexend', 'Geist', 'Satoshi', 'Futura', 'Avenir', 'Gotham', 'Proxima Nova', 'Didot', 'Bodoni', 'Baskerville', 'Palatino', 'Cambria', 'Calibri', 'Consolas', 'Menlo', 'Monaco', 'Courier', 'Candara', 'Optima', 'David', 'Miriam', 'Narkisim', 'Gisha', 'Fredoka', 'Comfortaa', 'Bitter', 'Archivo', 'Epilogue', 'Fraunces', 'Newsreader', 'Spectral', 'Vollkorn', 'Cardo', 'Inconsolata', 'Anton', 'Pacifico', 'Lobster', 'Caveat', 'Impact']) TYPEFACES.set(name.toLowerCase(), name);
const OTHER_TYPEFACE = 'other typeface';
const GENERIC = set('serif sans-serif monospace cursive fantasy system-ui ui-sans-serif ui-serif ui-monospace ui-rounded -apple-system blinkmacsystemfont');
const NAME_WORDS = set('color colour colors bg background fg foreground text body heading title link accent primary secondary tertiary brand base surface card border outline ring muted subtle strong soft light dark white black gray grey neutral blue red green yellow orange purple pink teal success warning danger error info hover active focus disabled button btn input nav header footer container content page section space spacing gap padding margin size font family weight line height width max min radius rounded shadow elevation duration ease easing transition animation speed z index xs sm md lg xl xxl small medium large default main on inverse overlay');
const FILE_WORDS = set('main style styles app index theme global globals site base bundle vendor vendors screen layout components common core all reset normalize fonts font typography colors tokens variables utilities print home page landing custom bootstrap tailwind');

/** The value itself when it is made only of numbers, signs and the given words; otherwise null. */
function made(value, words, most = 80) {
  if (!value || value.length > most || !/^[\w\s.,%()+*/#-]+$/.test(value)) return null;
  const lower = value.toLowerCase().trim();
  for (const [word] of lower.replace(/#[0-9a-f]{3,8}\b/g, ' ').matchAll(/-?[a-z_][a-z0-9_-]*/g)) if (!words.has(word) && !words.has(word.replace(/^-/, ''))) return null;
  if (/[_#]/.test(lower.replace(/#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b/g, ''))) return null;
  return lower.replace(/\s*,\s*/g, ', ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')');
}

function colourOf(value) {
  const lower = value.toLowerCase().trim();
  if (COLOURS.has(lower)) return lower;
  if (/^#[0-9a-f]{3,4}$/.test(lower)) return `#${[...lower.slice(1)].map((c) => c + c).join('')}`;
  if (/^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/.test(lower)) return lower;
  return /^(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)$/.test(lower) ? made(lower, COLOUR_WORDS) : null;
}

/** The colours written inside a longer value, such as a gradient or a border. */
function coloursIn(value) {
  const found = [];
  for (const [piece] of value.toLowerCase().matchAll(/#[0-9a-f]{3,8}\b|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]{1,80}\)|[a-z][a-z-]*/g)) {
    const colour = colourOf(piece);
    if (colour) found.push(colour);
    if (found.length >= 12) break;
  }
  return found;
}

function typefaceOf(value) {
  const first = value.split(',')[0].trim().replace(/^["']|["']$/g, '').trim();
  const lower = first.toLowerCase();
  if (GENERIC.has(lower)) return lower.includes('apple') || lower.includes('blink') ? 'system-ui' : lower;
  if (TYPEFACES.has(lower)) return TYPEFACES.get(lower);
  // A name that is not known may be a stranger's words, so it is only counted.
  return first && !CSS_WIDE.has(lower) ? OTHER_TYPEFACE : null;
}

const CSS_WIDE = set('inherit initial unset revert revert-layer');
const length = (value) => (/^-?(?:\d{1,5}(?:\.\d{1,4})?|\.\d{1,4})(?:px|rem|em|ch|vw|vh|svh|dvh|vmin|vmax|cqw|cqi|%|pt)$/.test(value) ? value.replace(/^(-?)\./, '$10.') : null);
const sizeOf = (value) => length(value.toLowerCase()) || (/^(?:clamp|min|max|calc)\(/i.test(value) ? made(value, NUMERIC) : null);

/** The parts of a value at its outer level, split at spaces or at commas. */
function parts(value, at) {
  const out = [];
  let depth = 0;
  let piece = '';
  for (const char of value) {
    if (char === '(') depth += 1;
    else if (char === ')') depth -= 1;
    if (char === at && depth <= 0) { if (piece.trim()) out.push(piece.trim()); piece = ''; } else piece += char;
  }
  if (piece.trim()) out.push(piece.trim());
  return out.slice(0, 24);
}

// ---- the words ----------------------------------------------------------------------------------

const WORDS = {
  text: ['טקסט', 'text'], heading_colour: ['כותרות', 'headings'], page: ['רקע העמוד', 'page background'], surface: ['משטחים', 'surfaces'], line: ['קווים', 'lines'], link: ['קישורים', 'links'],
  button_back: ['רקע כפתורים', 'button background'], button_text: ['טקסט בכפתורים', 'button text'], drawing: ['ציורים', 'drawings'], gradient: ['צבע במעבר', 'colour in a gradient'],
  h1: ['כותרת ראשית', 'main heading'], h2: ['כותרת משנה', 'second heading'], h3: ['כותרת שלישית', 'third heading'], body: ['טקסט רגיל', 'body text'], button_type: ['כפתורים', 'buttons'],
  typeface: ['גופן', 'typeface'], size: ['גודל טקסט', 'text size'], spacing: ['מרווח', 'spacing'], gap: ['מרווח בין פריטים', 'gap between items'], width: ['רוחב תוכן', 'content width'], columns: ['טורים', 'columns'],
  display: ['סידור פריטים', 'arrangement'], breakpoint: ['נקודת שינוי', 'breakpoint'], corner: ['עיגול פינות', 'corner radius'], border: ['מסגרת', 'border'], shadow: ['צל', 'shadow'], mode: ['מצב תצוגה', 'colour scheme'],
  property: ['משתנה עיצוב', 'design variable'], hover: ['במעבר עכבר', 'on hover'], focus: ['במיקוד', 'on focus'], active: ['בלחיצה', 'on press'], disabled: ['לא זמין', 'disabled'], checked: ['נבחר', 'selected'],
  transition: ['מעבר', 'transition'], animation: ['הנפשה', 'animation'], frames: ['מה זז', 'what moves'], svg: ['ציורי SVG', 'SVG drawings'], canvas: ['משטח ציור', 'canvas'], video: ['וידאו', 'video'], webgl: ['תלת ממד', 'WebGL'],
  direction: ['כיוון', 'direction'], language: ['שפה', 'language'], alt: ['תיאור לתמונות', 'picture descriptions'], fields: ['שמות לשדות', 'named fields'], landmarks: ['אזורי העמוד', 'page landmarks'], zoom: ['הגדלה', 'zoom'],
  outline: ['סימון מיקוד', 'focus mark'], reduced: ['כיבוד הפחתת תנועה', 'reduced motion'], main_heading: ['כותרת ראשית אחת', 'one main heading'],
};

// ---- the design ---------------------------------------------------------------------------------

const BUTTON = /(?:^|[\s,>+~])(?:button|\.(?:btn|button|cta)[\w-]*|\[type=["']?submit)/;
const STATES = [[/:hover/, 'hover'], [/:focus/, 'focus'], [/:active/, 'active'], [/:disabled|\[disabled|aria-disabled/, 'disabled'], [/:checked|aria-selected|aria-checked/, 'checked']];
const COLOUR_ROLES = { color: 'text', background: 'surface', 'background-color': 'surface', 'border-color': 'line', border: 'line', 'border-top': 'line', 'border-bottom': 'line', 'outline-color': 'line', fill: 'drawing', stroke: 'drawing' };
const headingOf = (selector) => { const m = /(?:^|[\s,>])(h1|h2|h3|body|html|button)(?=$|[\s,:.])/.exec(selector); return m && (m[1] === 'html' ? 'body' : m[1] === 'button' ? 'button_type' : m[1]); };

function readDesign(pages, sheets, { lang = 'he' } = {}) {
  const word = (key) => WORDS[key][lang === 'en' ? 1 : 0];
  const read = (Array.isArray(pages) ? pages : []).filter((page) => page && page.ok !== false);
  const declarations = [];
  let number = 0;
  for (const sheet of Array.isArray(sheets) ? sheets : []) {
    if (!sheet || sheet.ok === false || typeof sheet.text !== 'string') continue;
    number += 1;
    if (declarations.length >= MOST_DECLARATIONS) break;
    // An attribute rule says how one element looks, never what the page's own rule is.
    for (const item of declarationsOf(sheet.text, placeOf(sheet, number))) declarations.push(item);
  }

  const values = new Map();
  const add = (kind, key, value, from, where, name = word(key)) => {
    if (!value) return;
    const id = `${kind}\n${name}\n${value}`;
    const known = values.get(id);
    if (known) { known.count += 1; if (from === 'code') known.from = from; } else values.set(id, { kind, name, value, from, where, count: 1 });
  };

  // Custom properties: one value everywhere is the value; more than one depends on the page.
  const properties = new Map();
  for (const { property, value } of declarations) {
    if (!property.startsWith('--')) continue;
    if (!properties.has(property)) properties.set(property, new Set());
    if (properties.get(property).size < 4) properties.get(property).add(value);
  }
  const resolved = new Map(); // the same words are written many times in one sheet
  const resolve = (value) => {
    if (!resolved.has(value)) resolved.set(value, resolveOnce(value));
    return resolved.get(value);
  };
  const resolveOnce = (value) => {
    let now = value;
    let from = 'code';
    for (let turn = 0; turn < 5 && /var\(/i.test(now); turn += 1) {
      now = now.replace(/var\(\s*(--[\w-]{1,80})\s*(?:,\s*([^()]{0,100}))?\)/gi, (whole, name, other) => {
        const known = properties.get(name);
        if (known && known.size === 1) return [...known][0];
        from = 'inferred';
        return known ? [...known][0] : other || ' ';
      });
      if (now.length > 2000) return { value: '', from };
    }
    // light-dark() holds two values; the light one is shown, and the choice is the reader's own setting.
    const light = now.replace(/light-dark\(\s*((?:[^(),]|\([^()]*\))*),(?:[^()]|\([^()]*\))*\)/gi, (whole, first) => { from = 'inferred'; return first.trim(); });
    return { value: /var\(/i.test(light) ? '' : light.trim(), from };
  };

  const type = new Map();
  const typeAt = (key, where) => { if (!type.has(key)) type.set(key, { size: new Set(), line: new Set(), weight: new Set(), from: 'code', where }); return type.get(key); };
  const states = new Map();
  let darkMedia = null;
  let darkSelector = null;
  let logical = 0;

  for (const { property, value: raw, rule, where } of declarations) {
    if (property === '@') {
      if (/keyframes/.test(raw.slice(0, 30))) continue;
      for (const [, side, size] of raw.matchAll(/(min|max)-(?:device-)?width\s{0,5}:\s{0,5}([\d.]{1,8}(?:px|em|rem))\b/g)) if (length(size)) add('breakpoint', 'breakpoint', `${side}-width ${size}`, 'code', where);
      for (const [, sign, size] of raw.matchAll(/width\s{0,5}([<>]=?)\s{0,5}([\d.]{1,8}(?:px|em|rem))\b/g)) if (length(size)) add('breakpoint', 'breakpoint', `${sign[0] === '>' ? 'min' : 'max'}-width ${size}`, 'code', where);
      if (/prefers-color-scheme\s*:\s*dark/.test(raw)) darkMedia ||= where;
      if (/prefers-reduced-motion/.test(raw)) add('access', 'reduced', lang === 'en' ? 'respected' : 'מכובד', 'code', where);
      continue;
    }
    if (CSS_WIDE.has(raw.toLowerCase())) continue;
    const { value, from: written } = resolve(raw);
    if (!value) continue;
    const { selector, media, frames } = rule;
    const dark = /prefers-color-scheme\s*:\s*dark/.test(media) || /(?:^|[\s,.[])(?:dark|theme-dark|dark-mode|data-theme=["']?dark)/.test(selector);
    if (dark && !/prefers-color-scheme/.test(media)) darkSelector ||= where;
    // Under a condition the value holds only sometimes.
    const from = media ? 'inferred' : written;
    if (frames) { if (ANIMATED.has(property)) add('motion', 'frames', property, 'code', where); continue; }

    if (property.startsWith('--')) {
      const words = property.slice(2).toLowerCase().split(/[-_]+|(?<=[a-z])(?=\d)/).filter(Boolean);
      const known = words.length > 0 && words.length <= 5 && words.every((part) => NAME_WORDS.has(part) || /^\d{1,4}$/.test(part));
      const shown = colourOf(value) || sizeOf(value) || made(value, MOTION, 60);
      if (shown) add('property', 'property', shown, from, where, known ? `--${words.join('-')}` : word('property'));
      continue;
    }

    const state = STATES.find(([pattern]) => pattern.test(selector));
    if (state) {
      if (!states.has(state[1])) states.set(state[1], { counts: new Map(), where });
      const { counts } = states.get(state[1]);
      if (ANIMATED.has(property)) counts.set(property, (counts.get(property) || 0) + 1);
      if (state[1] === 'focus' && /^(?:outline|box-shadow)/.test(property)) {
        const none = property === 'outline' && /^(?:none|0(?:px)?)$/.test(value.toLowerCase());
        add('access', 'outline', none ? (lang === 'en' ? 'removed in some places' : 'הוסר בחלק מהמקומות') : (lang === 'en' ? 'its own' : 'סימון משלו'), 'code', where);
      }
    }

    if (Object.hasOwn(COLOUR_ROLES, property) && !dark) {
      const gradient = /gradient\(/i.test(value);
      let role = COLOUR_ROLES[property];
      if (gradient) role = 'gradient';
      else if (BUTTON.test(selector)) role = role === 'surface' ? 'button_back' : role === 'text' ? 'button_text' : role;
      else if (role === 'surface' && /(?:^|[\s,])(?:body|html|:root)(?:$|[\s,])/.test(selector)) role = 'page';
      else if (role === 'text' && /(?:^|[\s,>])a(?=$|[\s,:.])/.test(selector)) role = 'link';
      else if (role === 'text' && /(?:^|[\s,>])h[1-3](?=$|[\s,:.])/.test(selector)) role = 'heading_colour';
      for (const colour of coloursIn(value)) add('colour', role, colour, from, where);
    }

    if (property === 'font-family') add('type', 'typeface', typefaceOf(value), from, where);
    if (/^font(?:-size|-weight)?$|^line-height$/.test(property)) {
      let size = null; let line = null; let weight = null;
      if (property === 'font') {
        const short = /(?:^|\s)((?:[\d.]+(?:px|rem|em|pt|vw|%))|clamp\([^()]*\))(?:\s*\/\s*([\d.]+(?:px|rem|em|%)?))?\s+(.+)$/i.exec(value);
        if (short) {
          size = sizeOf(short[1]); line = short[2] || null;
          weight = (/(?:^|\s)([1-9]00|bold)(?=\s)/i.exec(value.slice(0, short.index + 1)) || [])[1] || null;
          add('type', 'typeface', typefaceOf(short[3]), from, where);
        }
      } else if (property === 'font-size') size = sizeOf(value);
      else if (property === 'line-height') line = /^[\d.]{1,6}(?:px|rem|em|%)?$/.test(value) ? value : null;
      else weight = /^(?:[1-9]\d{0,2}|bold|bolder|lighter|normal)$/i.test(value) ? value.toLowerCase() : null;
      const key = state ? null : headingOf(selector);
      if (key) {
        const at = typeAt(key, where);
        if (size) at.size.add(size);
        if (line) at.line.add(line);
        if (weight) at.weight.add(weight);
        if (from === 'inferred' || !/^(?:h[1-3]|body|html|button)$/.test(selector)) at.from = 'inferred';
      } else if (size) add('type', 'size', size, from, where);
    }

    if (/^(?:margin|padding)(?:-|$)/.test(property)) { for (const part of parts(value, ' ')) if (!/^-|^0/.test(part)) add('spacing', 'spacing', sizeOf(part), from, where); }
    if (/^(?:row-|column-|grid-)?gap$/.test(property)) for (const part of parts(value, ' ')) add('spacing', 'gap', sizeOf(part), from, where);
    if (/^(?:margin|padding|inset|border)-(?:inline|block)/.test(property)) logical += 1;
    if (property === 'max-width' || property === 'max-inline-size') { const size = sizeOf(value); if (size && !/%$/.test(size)) add('layout', 'width', size, from, where); }
    if (property === 'grid-template-columns') add('layout', 'columns', made(value, LAYOUT), from, where);
    if (property === 'display' && /^(?:inline-)?(?:grid|flex)$/.test(value.toLowerCase())) add('layout', 'display', value.toLowerCase().replace('inline-', ''), from, where);
    if (property === 'border-radius') add('corner', 'corner', made(value, NUMERIC), from, where);
    if (/^border(?:-(?:top|right|bottom|left|width|inline|block))?$/.test(property)) {
      const line = parts(value, ' ').filter((part) => made(part, LINES) && !colourOf(part)).join(' ').toLowerCase();
      if (line && !/^(?:0|none)/.test(line)) add('border', 'border', line, from, where);
    }
    if (property === 'box-shadow' && value.toLowerCase() !== 'none') add('shadow', 'shadow', made(value, SHADOW, 160), from, where);
    if (property === 'color-scheme') add('mode', 'mode', made(value, set('light dark only normal')), from, where);
    if (/^(?:transition|animation)(?:-duration)?$/.test(property)) {
      for (const one of parts(value, ',')) {
        // The name of an animation is the site's own word and is left out.
        const timing = parts(one, ' ').filter((part) => /^[\d.]+m?s$/i.test(part) || EASINGS.has(part.toLowerCase().split('(')[0])).map((part) => made(part, MOTION)).filter(Boolean).slice(0, 3);
        if (timing.length && !/^0m?s$/.test(timing[0])) add('motion', property.startsWith('t') ? 'transition' : 'animation', timing.join(' '), from, where);
      }
    }
  }

  for (const [key, at] of type) {
    const one = (all) => [...all].at(-1) || '-';
    if (!at.size.size && !at.weight.size) continue;
    const several = at.size.size > 1 || at.line.size > 1 || at.weight.size > 1;
    add('type', key, `${one(at.size)} / ${one(at.line)} / ${one(at.weight)}`, several ? 'inferred' : at.from, at.where);
  }
  for (const [key, { counts, where }] of states) {
    const most = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 4);
    if (!most.length) continue;
    add('state', key, most.map(([property]) => property).join(', '), 'code', where);
    values.get(`state\n${word(key)}\n${most.map(([property]) => property).join(', ')}`).count = [...counts.values()].reduce((a, b) => a + b, 0);
  }
  if (darkMedia || darkSelector) add('mode', 'mode', lang === 'en' ? 'light and dark' : 'בהיר וכהה', darkMedia ? 'code' : 'inferred', darkMedia || darkSelector);

  // What the pages themselves say. Only counts and words of our own.
  const where = lang === 'en' ? 'page' : 'העמוד';
  const total = (key) => read.reduce((sum, page) => sum + (page.traits && Number.isInteger(page.traits[key]) ? page.traits[key] : 0), 0);
  const fact = (kind, key, value, count = 1, from = 'code') => values.set(`${kind}\n${key}`, { kind, name: word(key), value, from, where, count });
  for (const key of ['svg', 'canvas', 'video', 'webgl']) if (total(key)) fact('media', key, String(total(key)), total(key), key === 'webgl' ? 'inferred' : 'code');
  const first = read[0];
  if (first && (first.dir === 'rtl' || first.dir === 'ltr')) fact('direction', 'direction', logical ? `${first.dir}, ${lang === 'en' ? 'with logical sides' : 'עם צדדים לוגיים'}` : first.dir, read.length);
  if (first && typeof first.lang === 'string' && /^[a-z]{2,3}(?:-|$)/.test(first.lang)) fact('direction', 'language', first.lang.split('-')[0], read.length);
  if (total('images')) fact('access', 'alt', `${total('described')}/${total('images')}`, total('images'));
  if (total('fields')) fact('access', 'fields', `${total('named_fields')}/${total('fields')}`, total('fields'), 'inferred');
  const marks = [...new Set(read.flatMap((page) => (page.traits && Array.isArray(page.traits.landmarks) ? page.traits.landmarks : [])))].filter((mark) => ['main', 'nav', 'header', 'footer'].includes(mark));
  if (marks.length) fact('access', 'landmarks', marks.join(', '));
  if (read.some((page) => page.traits && page.traits.zoom_blocked === true)) fact('access', 'zoom', lang === 'en' ? 'blocked' : 'חסומה');

  const each = {};
  const sorted = [...values.values()].sort((a, b) => b.count - a.count);
  const kept = sorted.filter(({ kind }) => { each[kind] = (each[kind] || 0) + 1; return each[kind] <= MOST_EACH[kind]; }).slice(0, MOST_VALUES);
  const different = (kind, key) => sorted.filter((v) => v.kind === kind && (!key || v.name === word(key)));
  const colours = new Set(different('colour').map((v) => v.value)).size;
  const facts = lang === 'en'
    ? [`${colours} different colours`, `${different('type', 'typeface').length} typefaces`, `${different('breakpoint').length} breakpoints`, `${different('motion', 'transition').length + different('motion', 'animation').length} different timings of motion`, `${number} style sheets were read`]
    : [`${colours} צבעים שונים`, `${different('type', 'typeface').length} גופנים`, `${different('breakpoint').length} נקודות שינוי`, `${different('motion', 'transition').length + different('motion', 'animation').length} תזמוני תנועה שונים`, `${number} גיליונות עיצוב נקראו`];
  return { summary_facts: facts, values: kept };
}

const EASINGS = set(EASING);

/** Where a value was found, in words that are ours: the file's name only when it is an ordinary one. */
function placeOf(sheet, number) {
  if (sheet.kind === 'inline') return 'inline';
  if (sheet.kind === 'attribute') return 'style attribute';
  const file = /\/([a-z]{2,12})(?:[.-][a-z0-9_-]{0,40}){0,3}\.css$/i.exec(String(sheet.url || '').split(/[?#]/)[0]);
  return file && FILE_WORDS.has(file[1].toLowerCase()) ? `${file[1].toLowerCase()}.css` : `sheet-${number}.css`;
}

module.exports = { readDesign, declarationsOf };
