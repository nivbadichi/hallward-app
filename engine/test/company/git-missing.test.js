'use strict';
// A computer without git is told so at the opening form, and no project starts.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const programs = require('../../src/company/programs');

test('without git no project is opened, and the refusal has a name the screens know', async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'hallward-git-'));
  t.mock.method(programs, 'findProgram', () => null);
  delete require.cache[require.resolve('../../src/company/index.js')];
  const { openCompanyDoor } = require('../../src/company/index.js');
  const door = openCompanyDoor({ base, seams: { runRole: async () => ({}) } });
  t.after(async () => { await door.close(); fs.rmSync(base, { recursive: true, force: true }); });
  assert.deepEqual(door.company.openProject({}).refused.map((r) => r.rule), ['git-missing']);
  assert.equal(door.company.home().projects.length, 0);
});
