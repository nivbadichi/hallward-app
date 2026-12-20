'use strict';
// Shared by the door's tests: a throwaway copy of the engine's sample town with a data folder
// beside it, a door opened on it on this computer, and requests to it. No other program is
// started; the door listens on 127.0.0.1, on a port the system picks.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { openDoor } = require('../src/door');
const { openData } = require('../../engine/src/data-folder');
const { operate } = require('../../engine/src/operations');

const SAMPLE_TOWN = path.join(__dirname, '..', '..', 'engine', 'sample-town');

// A new empty folder, removed when the test ends.
function tempFolder(t, prefix = 'hallward-door-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// A copy of the sample town, its data folder and its agent files, all apart, in one throwaway folder.
function placeFor(t) {
  const home = tempFolder(t);
  const dir = path.join(home, 'town');
  fs.cpSync(SAMPLE_TOWN, dir, { recursive: true });
  return { dir, data: path.join(home, 'data'), out: path.join(home, 'agent-files') };
}

// One operation by the owner, through the engine's own road, as the command does it.
function asOwner(place, name, change) {
  const result = operate(place.dir, name, change, { out: place.out, data: place.data, now: new Date(), who: 'owner' });
  if (!result.ok) throw new Error(`${name} was refused: ${JSON.stringify(result.refused)}`);
  return result;
}

// Opens the town and gives the lead, his district and the town a budget, so a waking can do his job.
// With { pippa: true } her district and she get a budget too: without it her job would wait for
// money and no question would be asked (the app's side must give them these).
function openWithMoney(place, { pippa = false } = {}) {
  const budgets = [['town', null, 20], ['district', 'town-hall', 4], ['agent', 'douglas', 2]];
  if (pippa) budgets.push(['district', 'people', 4], ['agent', 'pippa', 2]);
  for (const [scope, id, amount] of budgets) asOwner(place, 'budget', { scope, id, amount });
  asOwner(place, 'open', {});
}

// A door on the place, closed when the test ends. Returns the door and its token, read from its file.
async function doorFor(t, place, settings = {}) {
  const opened = await openDoor({ townDir: place.dir, dataDir: place.data, port: 0, ...settings });
  if (!opened.ok) throw new Error(`the door did not open: ${JSON.stringify(opened.refused)}`);
  const { door } = opened;
  // close() does not wait for a waking; the test does, before its folders are removed.
  t.after(async () => { await door.close(); await door.settled(); });
  return { door, token: fs.readFileSync(door.tokenFile, 'utf8').trim() };
}

// One request to the door. Returns { status, headers, body } with the body read as JSON when it is.
function ask(door, { method = 'GET', path: where = '/town', token = null, headers = {}, body, setHost = true } = {}) {
  return new Promise((resolve, reject) => {
    const sent = { ...headers };
    if (token !== null) sent.authorization = `Bearer ${token}`;
    let text = null;
    if (body !== undefined) {
      text = typeof body === 'string' ? body : JSON.stringify(body);
      if (!Object.keys(sent).some((name) => name.toLowerCase() === 'content-type')) sent['content-type'] = 'application/json';
    }
    const req = http.request({ host: door.host, port: door.port, method, path: where, headers: sent, agent: false, setHost }, (res) => {
      const parts = [];
      res.on('data', (part) => parts.push(part));
      res.on('end', () => {
        const raw = Buffer.concat(parts).toString('utf8');
        let parsed = raw;
        try { parsed = JSON.parse(raw); } catch { /* not JSON */ }
        resolve({ status: res.statusCode, headers: res.headers, body: parsed, raw });
      });
    });
    req.on('error', reject);
    if (text !== null) req.write(text);
    req.end();
  });
}

// Opens the line of changes. Returns { status, next(name): the next event of that name, close() }.
function openLine(door, token, headers = {}) {
  return new Promise((resolve, reject) => {
    const sent = { ...headers };
    if (token !== null) sent.authorization = `Bearer ${token}`;
    const req = http.request({ host: door.host, port: door.port, method: 'GET', path: '/line', headers: sent, agent: false }, (res) => {
      const seen = [];
      const waiting = [];
      let buffer = '';
      const deliver = () => {
        for (let i = 0; i < waiting.length; i += 1) {
          const at = seen.findIndex((e) => e.event === waiting[i].name);
          if (at >= 0) { waiting[i].resolve(seen.splice(at, 1)[0]); waiting.splice(i, 1); i -= 1; }
        }
      };
      res.setEncoding('utf8');
      res.on('data', (part) => {
        buffer += part;
        let cut;
        while ((cut = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, cut);
          buffer = buffer.slice(cut + 2);
          const event = /^event: (.*)$/m.exec(block);
          const data = /^data: (.*)$/m.exec(block);
          if (event) seen.push({ event: event[1], data: data ? JSON.parse(data[1]) : null });
        }
        deliver();
      });
      resolve({
        status: res.statusCode,
        headers: res.headers,
        next: (name) => new Promise((done) => { waiting.push({ name, resolve: done }); deliver(); }),
        events: () => seen.slice(),
        close: () => req.destroy(),
      });
    });
    req.on('error', (error) => { if (error.code !== 'ECONNRESET') reject(error); });
    req.end();
  });
}

// What the engine itself reads from the data folder, to hold the door's reads against.
function fromData(place, read) {
  const db = openData(place.data);
  try { return read(db); } finally { db.close(); }
}

module.exports = { SAMPLE_TOWN, tempFolder, placeFor, asOwner, openWithMoney, doorFor, ask, openLine, fromData };
