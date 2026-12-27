'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { loadCompany, roleFor, skillsFor } = require('../../src/company/roles');

const root = path.resolve(__dirname, '..', '..', '..');
const file = path.join(root, 'engine', 'company', 'company.json');
const builder = () => import(pathToFileURL(path.join(root, 'scripts', 'build-company.mjs')).href);

function damaged(t, change) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hallward-company-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  change(data);
  const out = path.join(dir, 'company.json');
  fs.writeFileSync(out, JSON.stringify(data));
  return () => loadCompany({ file: out });
}

test('the stored company file is what the handbook gives, whatever the line ends', async () => {
  const { build, isCurrent, render } = await builder();
  const fresh = build(root);
  const onDisk = fs.readFileSync(file, 'utf8');
  assert.ok(isCurrent(onDisk, fresh), 'run: node scripts/build-company.mjs');
  assert.ok(isCurrent(render(fresh).replaceAll('\n', '\r\n'), fresh), 'Windows line ends are not drift');
  assert.ok(!isCurrent(onDisk.replace('"maxMinutes": 25', '"maxMinutes": 99'), fresh));
  assert.ok(!isCurrent(null, fresh));
});

test('a page with Windows line ends gives the same roles and the same hashes', async (t) => {
  const { build, render } = await builder();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hallward-handbook-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const from of build(root).built_from) {
    const to = path.join(dir, from.path);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, fs.readFileSync(path.join(root, from.path), 'utf8').replace(/\r?\n/g, '\r\n'));
  }
  assert.equal(render(build(dir)), render(build(root)));
  // And a change on a page is seen.
  const page = path.join(dir, 'docs/handbook/roles/qa-engineer.md');
  fs.appendFileSync(page, 'x');
  assert.notEqual(render(build(dir)), render(build(root)));
  fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace('## רף איכות', '## אחר'));
  assert.throws(() => build(dir), /has no part/);
});

test('all twenty roles, each whole and short enough to hand to an agent', () => {
  const { roles, version } = loadCompany();
  assert.match(version, /^\d+\.\d+$/);
  assert.deepEqual(Object.keys(roles).sort(), ['AM', 'ARCH', 'BE', 'DATA', 'DM', 'FE', 'FIN', 'KM', 'LEG', 'MOB', 'OPS', 'PM', 'QA', 'REL', 'SEC', 'SRE', 'SUP', 'TW', 'UI', 'UXR']);
  for (const role of Object.values(roles)) {
    assert.ok(role.instructions.length > 1500 && role.instructions.length <= 9000, role.code);
    assert.ok(fs.existsSync(path.join(root, role.page)), role.page);
    assert.match(role.instructions, /לעולם לא|אף פעם/, `${role.code}: what it never does`);
  }
});

test('no role has a shell or other agents, a reviewer only reads, and only the researcher searches', () => {
  const { roles } = loadCompany();
  for (const role of Object.values(roles)) for (const [name, mode] of Object.entries(role.modes)) {
    assert.ok(!mode.tools.some((x) => ['Bash', 'Agent', 'WebFetch'].includes(x)));
    if (name === 'none') { assert.deepEqual(mode.tools, []); continue; }
    if (name === 'search') { assert.equal(role.code, 'UXR'); assert.deepEqual(mode.tools, ['WebSearch']); continue; }
    if (name === 'look') { assert.equal(role.code, 'UXR'); assert.deepEqual(mode.tools, ['Read']); continue; }
    for (const tool of mode.tools) assert.ok(['Read', 'Grep', 'Glob', 'Edit', 'Write'].includes(tool), `${role.code} ${name} ${tool}`);
    if (name === 'review') assert.deepEqual(mode.tools, ['Read', 'Grep', 'Glob']);
  }
  assert.deepEqual(Object.keys(roles.UXR.modes).sort(), ['look', 'none', 'search', 'write']);
  assert.deepEqual(Object.keys(roles.QA.modes).sort(), ['plan', 'review']);
  assert.deepEqual(Object.keys(roles.FE.modes).sort(), ['build', 'review']);
  assert.deepEqual(Object.keys(roles.ARCH.modes).sort(), ['review', 'write']);
  assert.equal(roles.FIN.modes.review.model, 'sonnet', 'the page gives the check in S3 the balanced model');
  assert.equal(roles.FE.modes.build.maxMinutes, 25);
  assert.equal(roles.QA.modes.review.maxMinutes, 12);
});

test('a damaged company file is refused', (t) => {
  assert.throws(damaged(t, (d) => d.roles.FE.modes.build.tools.push('Bash')), /Bash is not allowed/);
  assert.throws(damaged(t, (d) => { d.roles.QA.modes.review.tools.push('Write'); }), /reviewer cannot/);
  assert.throws(damaged(t, (d) => { d.roles.UXR.modes.none.tools.push('Read'); }), /exactly/);
  assert.throws(damaged(t, (d) => { d.roles.UXR.modes.search.tools.push('Read'); }), /exactly/);
  assert.throws(damaged(t, (d) => { d.roles.UXR.modes.write.tools.push('WebSearch'); }), /not allowed/);
  assert.throws(damaged(t, (d) => { d.roles.PM.modes.search = d.roles.UXR.modes.search; }), /only UXR/);
  assert.throws(damaged(t, (d) => { delete d.roles.PM.instructions; }), /PM: instructions is missing/);
  assert.throws(damaged(t, (d) => { d.roles.PM.modes = {}; }), /PM: modes are missing/);
  assert.throws(damaged(t, (d) => { d.roles.PM.modes.write.model = ''; }), /model is missing/);
  assert.throws(damaged(t, (d) => { d.roles.PM.modes.write.maxTurns = 0; }), /maxTurns/);
  assert.throws(damaged(t, (d) => { d.roles.PM.modes.free = d.roles.PM.modes.write; }), /unknown mode/);
  assert.throws(damaged(t, (d) => { d.roles.UXR.modes.look.tools.push('Write'); }), /exactly/);
  assert.throws(damaged(t, (d) => { d.roles.FE.modes.look = d.roles.UXR.modes.look; }), /only UXR may look/);
  assert.throws(damaged(t, (d) => { d.skills['hw-motion'] = 'x'.repeat(6001); }), /longer than 6000/);
  assert.throws(damaged(t, (d) => { delete d.skills; }), /skills are missing/);
  assert.throws(damaged(t, (d) => { delete d.version; }), /version is missing/);
  assert.throws(damaged(t, (d) => { delete d.process; }), /process is missing/);
});

test('a role is asked for by code and mode, and cannot be changed', () => {
  const company = loadCompany();
  const role = roleFor(company, 'FE', 'review');
  assert.equal(role.mode, 'review');
  assert.deepEqual(role.tools, ['Read', 'Grep', 'Glob']);
  assert.ok(role.instructions && role.maxTurns > 0 && !('modes' in role));
  assert.throws(() => roleFor(company, 'SEC', 'build'), /no mode build/);
  assert.throws(() => roleFor(company, 'constructor', 'build'), /no role/);
  assert.throws(() => { company.roles.FE.modes.review.tools.push('Write'); }, TypeError);
  assert.throws(() => { role.tools.push('Write'); }, TypeError);
});

test('the design skills are carried without their front matter, and each role gets its own', async (t) => {
  const { build } = await builder();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hallward-skills-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const put = (file, text) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); };
  for (const from of build(root).built_from.filter((f) => !f.path.startsWith('skills/'))) put(from.path, fs.readFileSync(path.join(root, from.path), 'utf8'));
  assert.deepEqual(build(dir).skills, {}, 'a skill that is not written yet is left out');
  put('skills/hw-motion/SKILL.md', '---\r\nname: hw-motion\r\n---\r\n\r\n# Motion\r\n\r\nSlow in.\r\n');
  put('skills/hw-interface-design/SKILL.md', '---\nname: hw-interface-design\n---\n# Interface\n');
  const company = build(dir);
  assert.ok(company.built_from.some((f) => f.path === 'skills/hw-motion/SKILL.md'));
  assert.deepEqual(skillsFor(company, 'UI'), [{ name: 'hw-interface-design', text: '# Interface' }, { name: 'hw-motion', text: '# Motion\n\nSlow in.' }]);
  assert.deepEqual(skillsFor(company, 'UXR'), []);
  assert.deepEqual(skillsFor(company, 'FE'), []);
  assert.throws(() => skillsFor(company, 'XX'), /no role/);
  put('skills/hw-reference-design/SKILL.md', `# Long\n${'x'.repeat(6000)}`);
  assert.throws(() => build(dir), /6000/);
});
