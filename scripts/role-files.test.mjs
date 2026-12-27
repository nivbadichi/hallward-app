// The role agent files (agents/hw-*.md) and role skills (skills/hw-*/SKILL.md) against the Hebrew role pages
// (docs/handbook/roles), which are the source of truth (handbook: roles/overview.md, "קבצי הסוכן והכישורים").
// Reviewer and read-only roles must have no write tools: that is enforced here, not only written.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');

function front(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n/);
  assert.ok(m, 'no front matter');
  const out = {};
  let key = null;
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^(\w+):\s*(.*)$/);
    if (kv) { key = kv[1]; out[key] = kv[2]; if (kv[2] === '') out[key] = []; }
    else if (key && /^\s+- /.test(line)) out[key].push(line.replace(/^\s+- /, '').trim());
  }
  return out;
}
const list = (s) => String(s).split(',').map((x) => x.trim()).filter(Boolean);

const agentFiles = fs.readdirSync(path.join(root, 'agents')).filter((f) => /^hw-.*\.md$/.test(f));
const WRITE = ['Write', 'Edit', 'NotebookEdit', 'Agent'];
// Roles that judge, evaluate, audit or sort: read-only by the role pages.
const READ_ONLY = new Set(['hw-architect-reviewer', 'hw-frontend-reviewer', 'hw-qa-evaluator', 'hw-technical-writer-review', 'hw-security-engineer', 'hw-support-triage', 'hw-internal-auditor']);
// The roles pilot 1 (portfolio site) needs: every role the pilot plan lists, none it excludes.
const PILOT_ROLES = ['account-manager', 'delivery-manager', 'finance-cost-control', 'product-manager', 'ux-researcher', 'ui-designer', 'architect', 'frontend-engineer', 'qa-engineer', 'technical-writer', 'security-engineer', 'devops-platform-engineer', 'release-manager', 'sre-operations-engineer', 'support-maintenance', 'knowledge-quality-manager'];
const TOOL_WORDS = { Read: ['Read', 'קריאה'], Grep: ['Grep', 'חיפוש'], Glob: ['Glob'], Bash: ['Bash'], Edit: ['Edit'], Write: ['Write', 'כתיבה'], WebSearch: ['WebSearch'], WebFetch: ['WebFetch'], Agent: ['Agent'] };
const EFFORT_WORDS = { low: ['low', 'נמוך'], medium: ['medium', 'בינוני'], high: ['high', 'גבוה'] };

test('there is an agent file for every role of pilot 1, and the role pages of the roles it does not need have none', () => {
  const pages = new Set(agentFiles.map((f) => read(`agents/${f}`).match(/docs\/handbook\/roles\/([\w-]+)\.md/)?.[1]));
  for (const page of PILOT_ROLES) assert.ok(pages.has(page), `no agent file for ${page}`);
  for (const page of ['backend-engineer', 'mobile-engineer', 'data-ai-engineer']) assert.ok(!pages.has(page), `${page} is not needed by pilot 1`);
});

for (const file of agentFiles) {
  const name = file.replace(/\.md$/, '');
  test(`${name}: fields are whole and match the role page`, () => {
    const text = read(`agents/${file}`);
    const f = front(text);
    assert.equal(f.name, name);
    assert.ok(f.description && f.description.length > 20, 'description');
    const tools = list(f.tools);
    const dis = list(f.disallowedTools);
    assert.ok(tools.length > 0 && dis.length > 0, 'tools and disallowedTools');
    assert.deepEqual(tools.filter((t) => dis.includes(t)), [], 'a tool is both allowed and denied');
    assert.match(f.maxTurns, /^\d+$/);
    assert.ok(['sonnet', 'opus', 'haiku'].includes(f.model), 'model alias');
    assert.ok(EFFORT_WORDS[f.effort], 'effort');
    assert.deepEqual(f.skills.filter((s) => !fs.existsSync(path.join(root, 'skills', s, 'SKILL.md'))), [], 'skill exists');

    const page = text.match(/docs\/handbook\/roles\/([\w-]+)\.md/)[1];
    const pageText = read(`docs/handbook/roles/${page}.md`);
    const section = pageText.slice(pageText.indexOf('## שדות קובץ הסוכן'));
    const end = section.indexOf('\n## ', 5);
    const fields = end === -1 ? section : section.slice(0, end);
    assert.ok(fields.includes(name), `the page ${page} does not name ${name}`);
    for (const t of tools) assert.ok(TOOL_WORDS[t].some((w) => fields.includes(w)), `the page does not give ${t} to ${name}`);
    assert.ok(fields.includes(f.model), `the page does not give model ${f.model}`);
    assert.ok(new RegExp(`(^|\\D)${f.maxTurns}(\\D|$)`).test(fields), `the page does not give maxTurns ${f.maxTurns}`);
    assert.ok(EFFORT_WORDS[f.effort].some((w) => fields.includes(w)), `the page does not give effort ${f.effort}`);
  });

  if (READ_ONLY.has(name)) {
    test(`${name}: has no write tool, and denies them`, () => {
      const f = front(read(`agents/${file}`));
      assert.deepEqual(list(f.tools).filter((t) => WRITE.includes(t)), []);
      for (const w of WRITE) assert.ok(list(f.disallowedTools).includes(w), `${w} must be denied`);
    });
  }
}

test('every read-only role exists, and no other role is read-only by accident of name', () => {
  for (const n of READ_ONLY) assert.ok(agentFiles.includes(`${n}.md`), n);
  for (const f of agentFiles) {
    if (/reviewer|evaluator|auditor/.test(f)) assert.ok(READ_ONLY.has(f.replace(/\.md$/, '')), `${f} must be listed as read-only`);
  }
});

// Skills a role reads for one kind of step, beside its own.
const STEP_SKILLS = ['hw-interface-design', 'hw-motion', 'hw-reference-design'];
test('each role skill has the five sections of the handbook and stays under 500 lines', () => {
  const dirs = fs.readdirSync(path.join(root, 'skills')).filter((d) => d.startsWith('hw-'));
  for (const d of STEP_SKILLS) assert.ok(dirs.includes(d), d);
  assert.equal(dirs.filter((d) => !STEP_SKILLS.includes(d)).length, PILOT_ROLES.length);
  for (const d of dirs) {
    const text = read(`skills/${d}/SKILL.md`);
    assert.ok(text.split('\n').length <= 500, d);
    assert.equal(front(text).name, d);
    for (const s of ['Overview', 'What is required', 'Procedure', 'Done conditions', 'Tips and forbidden actions']) assert.ok(text.includes(`## ${s}`), `${d}: ${s}`);
  }
});
