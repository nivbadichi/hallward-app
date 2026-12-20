'use strict';
// The door listens on this computer only. Any other address is refused before anything listens,
// with the reason, unless the setting that allows it was given on purpose.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { placeFor, doorFor, ask } = require('./helpers');
const { reachProblem, LOOPBACK, DEFAULT_HOST } = require('../src/reach');
const { openDoor } = require('../src/door');
const { main } = require('../bin/door');

const BEYOND = ['0.0.0.0', '::', '192.168.1.20', '10.0.0.5', '203.0.113.9', 'localhost', 'example.com', '127.0.0.2', ''];

test('only the loopback address is allowed; every other address is refused with the reason', () => {
  assert.equal(DEFAULT_HOST, '127.0.0.1');
  for (const host of LOOPBACK) assert.equal(reachProblem(host), null, host);
  for (const host of BEYOND) {
    const why = reachProblem(host);
    assert.ok(why, `"${host}" must be refused`);
  }
  assert.match(reachProblem('0.0.0.0'), /listens only on this computer \(127\.0\.0\.1 or ::1\)\. "0\.0\.0\.0" could let another computer reach it, so nothing was opened\. To allow that on purpose, give the setting --beyond-this-computer/);
  // Only the setting given on purpose allows it.
  assert.equal(reachProblem('0.0.0.0', { beyond: true }), null);
  assert.ok(reachProblem('0.0.0.0', { beyond: 'yes' }));
});

test('a door asked to listen beyond this computer opens nothing and writes no token', async (t) => {
  const place = placeFor(t);
  for (const host of ['0.0.0.0', '::', '192.168.1.20', 'localhost']) {
    const opened = await openDoor({ townDir: place.dir, dataDir: place.data, host, port: 0 });
    // A door that did open is closed at once, so a broken rule fails here instead of hanging the run.
    if (opened.ok) await opened.door.close();
    assert.equal(opened.ok, false, host);
    assert.equal(opened.refused[0].rule, 'beyond-this-computer');
    assert.equal(opened.door, undefined);
  }
  assert.equal(fs.existsSync(place.data), false, 'nothing was written, not even the data folder');

  const out = [];
  const said = await main([place.dir, '--data', place.data, '--host', '0.0.0.0', '--port', '0'], { out: (line) => out.push(line), env: {} });
  if (said.door) await said.door.close();
  assert.equal(said.code, 1);
  assert.match(out.join('\n'), /^The door was not opened: the door listens only on this computer/m);
});

test('by default the door listens on 127.0.0.1, and answers there', async (t) => {
  const place = placeFor(t);
  const { door, token } = await doorFor(t, place);
  assert.equal(door.host, '127.0.0.1');
  assert.match(door.url, /^http:\/\/127\.0\.0\.1:[0-9]+$/);
  assert.equal((await ask(door, { path: '/town', token })).status, 200);
});
