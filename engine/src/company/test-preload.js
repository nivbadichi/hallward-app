'use strict';
// Loaded by the engine before the tests of a project (docs/adr/0053), so that they do not speak to a
// network. A rule and not a wall: Node 24's permission model holds files, programs, workers, addons and
// the inspector, and has nothing for the network. What is here closes the doors Node itself offers.

const Module = require('node:module');

const refuse = (name) => function refused() {
  const error = new Error(`${name} is closed: a test of a project does not use the network`);
  error.code = 'ERR_HALLWARD_NETWORK';
  throw error;
};

// The test runner writes its report through a pipe, which Node makes out of node:net the first time it is
// used: made now, before that is closed.
void process.stdout;
void process.stderr;

const close = (holder, name, what) => {
  const had = Object.getOwnPropertyDescriptor(holder, name);
  if (!had) return;
  Object.defineProperty(holder, name, { value: refuse(what), writable: false, configurable: false, enumerable: had.enumerable });
};
const closeAll = (holder, which, label) => { for (const name of Object.getOwnPropertyNames(holder)) if (which.test(name) && typeof holder[name] === 'function') close(holder, name, `${label}.${name}`); };

const net = require('node:net');
const tls = require('node:tls');
const dgram = require('node:dgram');
const dns = require('node:dns');
close(net.Socket.prototype, 'connect', 'net.Socket.connect');
close(net.Server.prototype, 'listen', 'net.Server.listen');
for (const name of ['bind', 'connect', 'send']) close(dgram.Socket.prototype, name, `dgram.${name}`);
for (const own of [dns.Resolver.prototype, dns.promises.Resolver.prototype]) for (const proto of [own, Object.getPrototypeOf(own)]) if (proto !== Object.prototype) closeAll(proto, /^(resolve|reverse|query)/, 'dns');
closeAll(net, /^(connect|createConnection|createServer)$/, 'net');
closeAll(tls, /^(connect|createServer)$/, 'tls');
closeAll(dgram, /^createSocket$/, 'dgram');
closeAll(dns, /^(lookup|resolve|reverse)/, 'dns');
closeAll(dns.promises, /^(lookup|resolve|reverse)/, 'dns');
closeAll(require('node:http2'), /^(connect|createServer|createSecureServer|performServerHandshake)$/, 'http2');
for (const [label, holder] of [['http', require('node:http')], ['https', require('node:https')]]) closeAll(holder, /^(request|get|createServer)$/, label);
try { closeAll(require('node:inspector'), /^(open|url|waitForDebugger)$/, 'inspector'); } catch { /* the permission model refuses it already */ }
// The same doors for "import { connect } from 'node:net'".
Module.syncBuiltinESMExports();
for (const name of ['fetch', 'WebSocket', 'EventSource']) {
  Object.defineProperty(globalThis, name, { value: refuse(name), writable: false, configurable: false, enumerable: true });
}
