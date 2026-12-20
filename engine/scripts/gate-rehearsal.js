'use strict';
// The gatekeeper's side of a rehearsal (docs/adr/0032):  node engine/scripts/gate-rehearsal.js
// It runs in a container of its own, beside the container of the run. It starts a stand-in for
// Anthropic that only this container can reach, writes a pretend key to a file, and starts the
// real gatekeeper code with that file, pointed at the stand-in. No real key, no network, no
// Claude. When it is stopped it says what the stand-in for Anthropic saw.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createGatekeeper, readKeyFile } = require('../gatekeeper/gatekeeper');
const { createFakeAnthropic, pretendKey } = require('../test/fake-anthropic');

const keyFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gate-rehearsal-')), 'key');
fs.writeFileSync(keyFile, `${pretendKey()}\n`, { mode: 0o400 });

const anthropic = createFakeAnthropic({ expectedKey: pretendKey() });
anthropic.listen(0, '127.0.0.1', () => {
  const gatekeeper = createGatekeeper({
    key: readKeyFile(keyFile),
    upstream: { protocol: 'http:', host: '127.0.0.1', port: anthropic.address().port },
    log: (line) => console.log(`gatekeeper: ${line}`),
  });
  gatekeeper.listen(Number(process.env.GATEKEEPER_PORT || 8080), '0.0.0.0', () => console.log('The gatekeeper is up, with a pretend key and a stand-in for Anthropic.'));
  const stop = () => {
    const seen = anthropic.seen;
    console.log(`The stand-in for Anthropic was asked ${seen.length} time(s): ${seen.map((one) => `${one.method} ${one.url.split('?')[0]} with ${one.key_was === 'the real one' ? 'the right key' : `key ${one.key_was}`}`).join('; ') || 'never'}.`);
    process.exit(0);
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
});
