'use strict';
// A stand-in for Anthropic's servers, for tests and rehearsals of the gatekeeper. It answers
// every request, spends nothing, and says what it saw: whether the key on the request was the
// one it expects, another, or none, and whether a sign-in header came with it. It never says
// the key itself. Everything it was sent is kept in `seen`, for a test to read.
const http = require('node:http');
const crypto = require('node:crypto');

// The pretend key of a rehearsal. It is worked out when asked for and written in no file, so a
// stand-in that searches every file it can read finds it only if somebody handed it over.
const pretendKey = () => `PRETEND-${crypto.createHash('sha256').update('the gatekeeper rehearsal of docs/adr/0032').digest('hex').slice(0, 40)}`;

function createFakeAnthropic({ expectedKey } = {}) {
  const seen = [];
  const server = http.createServer((req, res) => {
    const pieces = [];
    req.on('data', (piece) => pieces.push(piece)).on('end', () => {
      const body = Buffer.concat(pieces).toString('utf8');
      const key = req.headers['x-api-key'];
      const entry = {
        method: req.method,
        url: req.url,
        host: req.headers.host,
        key_was: key === undefined ? 'missing' : key === expectedKey ? 'the real one' : 'another',
        sign_in_header: req.headers.authorization === undefined && req.headers.cookie === undefined ? 'absent' : 'present',
        headers: Object.keys(req.headers).sort(),
        body,
      };
      seen.push(entry);
      // A request that asks for it is never answered, to try what the gatekeeper does then.
      if (body.includes('"slow":true')) return;
      if (body.includes('"stream":true')) {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'set-cookie': 'tracking=1' });
        res.write('event: message_start\ndata: {"type":"message_start"}\n\n');
        setTimeout(() => res.end(`event: message_stop\ndata: ${JSON.stringify({ type: 'message_stop', key_was: entry.key_was })}\n\n`), 20);
        return;
      }
      const answer = JSON.stringify({ type: 'message', key_was: entry.key_was, sign_in_header: entry.sign_in_header, path: req.url, size: body.length });
      res.writeHead(body.includes('"refuse":true') ? 429 : 200, { 'content-type': 'application/json', 'request-id': 'req-stand-in', 'set-cookie': 'tracking=1' });
      res.end(answer);
    });
  });
  server.seen = seen;
  return server;
}

module.exports = { createFakeAnthropic, pretendKey };
