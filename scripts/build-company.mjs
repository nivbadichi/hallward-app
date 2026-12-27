#!/usr/bin/env node
// Compiles the handbook into engine/company/company.json: the roles and the size table the engine works by.
// The handbook (docs/handbook) is the one source; nothing here is written a second time by hand.
//
//   node scripts/build-company.mjs           writes the file
//   node scripts/build-company.mjs --check   exits 1 when the file on disk is not what the handbook gives (CI)
//
// A page that lost a heading, or a table cell that is not understood, stops the build: a guess would
// reach every project.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const OUT = 'engine/company/company.json';
const ROLES = 'docs/handbook/roles';
const LIFECYCLE = 'docs/handbook/process/lifecycle.md';
const TAILORING = 'docs/handbook/process/tailoring-framework.md';
const MAX_INSTRUCTIONS = 9000;

// Line ends are made the same first, so Windows and Linux give the same bytes and the same hashes.
export const lf = (text) => text.replace(/\r\n/g, '\n');
const need = (value, what) => { if (!value) throw new Error(`build-company: ${what}`); return value; };

// The role pages come in two families of headings; each part is found under either name.
const PARTS = {
  mission: ['ייעוד בשורה אחת', 'ייעוד ומשימה בשורה אחת'],
  scope: ['תחום אחריות'],
  duties: ['אחריות', 'תחומי אחריות'],
  limits: ['סמכויות החלטה וגבולות', 'זכויות החלטה ומגבלות'],
  quality: ['רף איכות', 'רף איכות והגדרת סיום'],
  reviews: ['יחסי סקירה'],
  never: ['דפוסים אסורים', 'דפוסים פסולים'],
  escalate: ['הסלמה'],
};
const OPTIONAL = new Set(['scope']);

// The tools a role can have in this engine. Everything else on a page or in an agent file (a shell,
// other agents, the network) is left out: the engine runs the tests, git and every program itself.
const ENGINE_TOOLS = { Read: ['Read', 'קריאה'], Grep: ['Grep', 'חיפוש'], Glob: ['Glob'], Edit: ['Edit'], Write: ['Write'] };
const READ_ONLY = ['Read', 'Grep', 'Glob'];
const MINUTES = { write: 12, review: 12, plan: 12, build: 25, none: 12, search: 12, look: 12 };
// Design knowledge written by us, carried whole so an installed copy needs nothing else (plan, section 15, 6d).
const ROLE_SKILLS = { UXR: ['hw-reference-design'], UI: ['hw-interface-design', 'hw-motion'] };
const MAX_SKILL = 6000;
const BUILDERS = new Set(['FE', 'BE', 'MOB', 'DATA', 'OPS']);

const sections = (text) => new Map(text.split(/\n(?=## )/).slice(1).map((s) => {
  const end = s.indexOf('\n');
  return [s.slice(3, end).trim(), s.slice(end + 1).trim()];
}));
const row = (body, field) => body.split('\n').map((l) => l.split('|').map((c) => c.trim())).find((c) => c[1]?.includes(field))?.[2];
const toolsIn = (words) => Object.keys(ENGINE_TOOLS).filter((t) => ENGINE_TOOLS[t].some((w) => words.includes(w)));
const canWrite = (tools) => tools.includes('Write') || tools.includes('Edit');
const mode = (name, tools, model, maxTurns) => ({ tools: name === 'review' ? READ_ONLY.filter((t) => tools.includes(t)) : tools, model, maxTurns, maxMinutes: MINUTES[name] });

function agentFile(text, file) {
  const field = (name) => need(text.match(new RegExp(`^${name}: *(.+)$`, 'm'))?.[1], `${file} has no ${name}`);
  return {
    code: need(text.match(/^Role ([A-Z]+)\b/m)?.[1], `${file} names no role`),
    name: field('name'), tools: toolsIn(field('tools').split(',').map((t) => t.trim())), model: field('model'), maxTurns: Number(field('maxTurns')),
  };
}

function modesFromAgents(code, agents) {
  const modes = {};
  for (const a of agents) {
    const name = a.name.endsWith('-planner') ? 'plan' : !canWrite(a.tools) ? 'review' : BUILDERS.has(code) ? 'build' : 'write';
    need(!modes[name], `two agent files give ${code} the mode ${name}`);
    modes[name] = mode(name, a.tools, a.model, a.maxTurns);
  }
  return modes;
}

// A role whose agent file is not written yet: the same fields stand in the table on its page.
function modesFromPage(code, parts) {
  const table = need(parts.get('שדות קובץ הסוכן'), `${code} has no agent fields`);
  const tools = toolsIn(need(row(table, '(tools)'), `${code} has no tools`));
  const models = need(row(table, '(model)'), `${code} has no model`);
  const turns = Number(need(row(table, '(maxTurns)')?.match(/\d+/)?.[0], `${code} has no maxTurns`));
  need(models.includes('sonnet') && models.includes('opus'), `${code}: a model for work and one for review`);
  const work = BUILDERS.has(code) ? 'build' : 'write';
  return { [work]: mode(work, tools, 'sonnet', turns), review: mode('review', tools, 'opus', turns) };
}

function rolePage(text, file, agentsOf) {
  const parts = sections(text);
  const card = text.slice(0, text.indexOf('\n## ', text.indexOf('\n## ') + 1)) + (parts.get('כרטיס התפקיד') ?? '');
  const code = need(card.match(/קוד(?: התפקיד)?:? ([A-Z]+)/)?.[1], `${file} has no code`);
  const titleHe = need(text.match(/^# הגדרת תפקיד: (.+)$/m)?.[1], `${file} has no title`).trim();
  // Six pages give no English name; the page's own file name is then the name.
  const slug = path.basename(file, '.md').replaceAll('-', ' ');
  const titleEn = card.match(/באנגלית:? ([A-Za-z][A-Za-z ]*[A-Za-z])/)?.[1] ?? slug[0].toUpperCase() + slug.slice(1);
  const found = {};
  for (const [part, names] of Object.entries(PARTS)) {
    const heading = names.find((n) => parts.get(n));
    if (!heading && OPTIONAL.has(part)) continue;
    found[part] = [need(heading, `${file} has no part "${names[0]}"`), parts.get(heading)];
  }
  const mission = found.mission[1];
  const purpose = (mission.match(/^משימה: (.+)$/m)?.[1] ?? mission.split('\n')[0]).trim();
  const instructions = [`# ${titleHe} (${code})`, ...Object.values(found).map(([h, body]) => `## ${h}\n\n${body}`)].join('\n\n');
  need(instructions.length <= MAX_INSTRUCTIONS, `${file} gives ${instructions.length} characters of instructions, more than ${MAX_INSTRUCTIONS}`);
  const agents = agentsOf(code);
  const modes = agents.length ? modesFromAgents(code, agents) : modesFromPage(code, parts);
  // The handbook has finance check the cost model before G2; a check reads and never writes.
  // The page gives stage S3 its own model, and the page wins over the agent file.
  if (code === 'FIN' && !modes.review) {
    const model = need(row(parts.get('שדות קובץ הסוכן') ?? '', '(model)')?.match(/S3[^;]*\((\w+)\)/)?.[1], 'FIN has no model for stage S3');
    modes.review = mode('review', modes.write.tools, model, modes.write.maxTurns);
  }
  // Reading references (plan, section 15): the researcher that gets the text of other people's pages has no
  // tool at all, the one that searches can do nothing else, and the one that looks only opens the pictures.
  if (code === 'UXR') for (const [name, tools] of [['none', []], ['search', ['WebSearch']], ['look', ['Read']]]) modes[name] = mode(name, tools, modes.write.model, modes.write.maxTurns);
  return { code, title_he: titleHe, title_en: titleEn, purpose, page: file, instructions, modes };
}

// The table "variants by size" in the lifecycle page, as facts the process is compiled from.
function sizesOf(text) {
  const table = need(sections(text).get('וריאנטים לפי דרגת גודל'), 'the lifecycle has no size table');
  const lines = table.split('\n').filter((l) => l.startsWith('|')).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
  const names = lines[0].slice(1).map((c) => c.replace('דרגה ', ''));
  const read = (label, rules) => {
    const cells = need(lines.find((c) => c[0] === label), `the size table has no row "${label}"`).slice(1);
    return cells.map((cell) => need(rules.find(([start]) => cell.startsWith(start)), `"${label}": "${cell}" is not understood`)[1]);
  };
  const rows = {
    qualified_by: read('שער G0', [['מנהל לקוח', 'AM'], ['מנהל משאבים', 'DM']]),
    discovery: read('גילוי ובדיקת יציאה', [['אין', false], ['קצר', true], ['מלא', true]]),
    g1_with_g2: read('שערים G1 ו-G2', [['משולבים', true], ['נפרדים', false]]),
    g3_with_g4: read('שער G3', [['מתמזג בשער G4', true], ['נפרד', false]]),
    r1: read('נקודת R1', [['אין', false], ['בדיקה קצרה', true], ['מלאה', true]]),
    g4_with_g5: read('שער G4', [['מתמזג בהודעת שער G5', true], ['נפרד', false], ['מלא', false]]),
    g5: read('שער G5', [['תמיד', true]]),
  };
  return Object.fromEntries(names.map((size, i) => [size, Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, v[i]]))]));
}

const versionOf = (text, file) => need(text.match(/· גרסה ([\d.]+) ·/)?.[1], `${file} has no version`);

function processOf(lifecycle, tailoring) {
  const pkg = need(lifecycle.split('**כלל PKG-01')[1]?.split('**כלל PKG-02')[0], 'the lifecycle has no rule PKG-01');
  const parts = [...pkg.matchAll(/^ {2}(\d)\. ([^:,\n]+)/gm)].map((m) => ({ n: Number(m[1]), title_he: m[2].trim() }));
  need(parts.length === 6 && parts.every((p, i) => p.n === i + 1), 'rule PKG-01 does not list six parts');
  const floor = [...tailoring.matchAll(/^\| (.+?), מזהה `(floor\.[\w.-]+)` \| (.+?) \|/gm)].map((m) => ({ id: m[2], title_he: m[1], text_he: m[3] }));
  need(floor.length >= 18, `only ${floor.length} floor items were found`);
  return { version: versionOf(lifecycle, LIFECYCLE), sizes: sizesOf(lifecycle), package_parts: parts, floor };
}

export function build(root) {
  const read = (file) => lf(fs.readFileSync(path.join(root, file), 'utf8'));
  const list = (dir, match) => fs.readdirSync(path.join(root, dir)).filter((f) => match.test(f)).sort().map((f) => `${dir}/${f}`);
  const pages = list(ROLES, /\.md$/);
  const agentPaths = list('agents', /^hw-.*\.md$/);
  const agents = agentPaths.map((f) => agentFile(read(f), f));
  const roles = {};
  for (const file of pages.filter((f) => !f.endsWith('/overview.md'))) {
    const role = rolePage(read(file), file, (code) => agents.filter((a) => a.code === code));
    need(!roles[role.code], `two pages have the code ${role.code}`);
    roles[role.code] = role;
  }
  // The list of roles on the overview page and the pages themselves must name the same roles.
  const overview = read(`${ROLES}/overview.md`);
  const listed = [...overview.matchAll(/^\| .+? \| קוד ([A-Z]+) \|/gm)].map((m) => m[1]).sort();
  need(listed.join() === Object.keys(roles).sort().join(), 'the overview page and the role pages do not name the same roles');
  for (const a of agents) need(roles[a.code], `${a.name} names the role ${a.code}, which has no page`);
  // A skill that is not written yet is left out; once its file is there, --check asks for it.
  const skillPaths = Object.values(ROLE_SKILLS).flat().sort().map((name) => `skills/${name}/SKILL.md`).filter((f) => fs.existsSync(path.join(root, f)));
  const skills = {};
  for (const file of skillPaths) {
    const text = read(file).replace(/^---\n[\s\S]*?\n---\n/, '').trim();
    need(text && text.length <= MAX_SKILL, `${file} has ${text.length} characters; it needs 1 to ${MAX_SKILL}`);
    skills[file.split('/')[1]] = text;
  }
  const from = [...pages, ...agentPaths, ...skillPaths, LIFECYCLE, TAILORING];
  return {
    version: versionOf(overview, 'overview.md'),
    built_from: from.map((file) => ({ path: file, sha256: createHash('sha256').update(read(file)).digest('hex') })),
    process: processOf(read(LIFECYCLE), read(TAILORING)),
    roles,
    skills,
    role_skills: ROLE_SKILLS,
  };
}

export const render = (company) => `${JSON.stringify(company, null, 2)}\n`;
// Git may give the file Windows line ends on checkout; that is not drift.
export const isCurrent = (onDisk, company) => onDisk !== null && lf(onDisk) === render(company);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = path.resolve(import.meta.dirname, '..');
  const out = path.join(root, OUT);
  const company = build(root);
  if (process.argv.includes('--check')) {
    const same = isCurrent(fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : null, company);
    console.log(same ? `${OUT} matches the handbook.` : `${OUT} is not what the handbook gives. Run: node scripts/build-company.mjs`);
    process.exitCode = same ? 0 : 1;
  } else {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, render(company));
    console.log(`${OUT}: ${Object.keys(company.roles).length} roles, process ${company.process.version}.`);
  }
}
