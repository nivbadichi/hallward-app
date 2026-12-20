'use strict';
// The one file of the engine's tests that may start a program, for the tests of the person's own
// computer (docs/adr/0040). It starts only programs of this repository, with Node's own program:
// the look before an act as Claude would call it, and the gatekeeper as the app would start it.
// The two structural tests that hold "no file of the engine or its tests starts a program"
// (body-claude.test.js and compile.test.js) name this file, and no other, as the one exception.
// Tests run only in the sealed container (docs/adr/0005).
const { spawn, spawnSync } = require('node:child_process');

module.exports = { spawn, spawnSync };
