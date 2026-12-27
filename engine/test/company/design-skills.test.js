'use strict';
// The three design skills are ours, short, and shaped like the other skills/hw-*.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('the design skills have front matter, the five sections and at most 6000 characters', () => {
  for (const name of ['hw-reference-design', 'hw-interface-design', 'hw-motion']) {
    const text = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'skills', name, 'SKILL.md'), 'utf8').replace(/\r\n/g, '\n');
    assert.ok(text.length <= 6000, name);
    assert.match(text, new RegExp(`^---\\nname: ${name}\\ndescription: .{40,}\\n---\\n`));
    for (const section of ['Overview', 'What is required', 'Procedure', 'Done conditions', 'Tips and forbidden actions']) assert.ok(text.includes(`\n## ${section}\n`), `${name}: ${section}`);
    assert.doesNotMatch(text, /https?:\/\/|[A-Z]:\\/);
  }
});
