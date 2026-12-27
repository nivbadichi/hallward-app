'use strict';
// Opens the door for one town (docs/adr/0038).
//
//   node door/bin/door.js <town folder> --data <folder> [--host <address>] [--port <number>]
//                         [--allow-origin <origin>]... [--beyond-this-computer]
//   node door/bin/door.js <town folder> --data <folder> --token-from-stdin
//
// The second form is for the app on the person's own computer (docs/adr/0039 decision 3). The
// program that starts the door hands it the token as the first line of standard input. The door
// then writes no token file, listens on 127.0.0.1 on a free port the system picks, allows no page
// origin, and prints that port as its first line: HALLWARD_DOOR_PORT=<number>. When its standard
// input ends, the program that started it is gone, and the door closes.
//
// Standard input stays a private channel from that program for as long as it is open. After the
// token line it is read line by line (a line longer than 2048 characters is dropped whole, and
// said on standard error without repeating it). One line means something:
//   owner-key <n> <e>   the owner's public RSA key, the modulus and the exponent, big-endian, each
//                       as base64url without padding (docs/adr/0039 decision 4). It is set once per
//                       door life; the same key again is taken again, a different one is refused.
//                       The door answers each such line with one line on standard output,
//                       HALLWARD_OWNER_KEY=taken or HALLWARD_OWNER_KEY=refused, and says why on
//                       standard error, never the key. A key line may come with the token, before
//                       the door listens, or at any time later. Every other line is ignored.
//   gatekeeper <address> <secret>   only with --own-computer (docs/adr/0040): where the gatekeeper is,
//                       "http://127.0.0.1:<port>", and the launch secret its runs bring where a key would go. Once
//                       per door life; the same again is taken again. Answered HALLWARD_GATEKEEPER=taken or
//                       refused. Until it is taken, a sentence that asks for a real run is refused by name.
// With --own-computer the door says, right after the port, which way its real runs go and nothing
// secret: HALLWARD_REAL_RUNS=plan (with --plan, docs/adr/0045: the person's own Claude program, signed
// in to his own Claude plan; no gatekeeper line is taken) or HALLWARD_REAL_RUNS=key (the key way,
// through the gatekeeper named on a later line).
// Without --token-from-stdin there is no way to hand the door a key.
//
//
//   node door/bin/door.js --company <folder> [--towns <folder>] --claude <command> --plan [--test-seat] --token-from-stdin
//
// The third form opens the company and not a town (docs/adr/0054): its folder, the folder of the old
// towns (copied, never written to), and the person's own Claude program. The lines on standard output
// are the same: the port first, then the way of its real runs, which is always plan. With --test-seat,
// never given by the released app, an answer at a gate is also taken without a signature and is
// recorded as a test's.
//
// It prints the address and where the token file is, never the token itself. It ends with 0
// when it was closed, 1 when it refused to open, 2 when it was misused.

const { openDoor } = require('../src/door');
const { DEFAULT_HOST, DEFAULT_PORT, BEYOND_FLAG } = require('../src/reach');
const { givenTokenProblem } = require('../src/proof');
const { dataFolderFrom, ENV_NAME } = require('../../engine/src/data-folder');

const STDIN_FLAG = '--token-from-stdin';
const OWN_FLAG = '--own-computer';
const PLAN_FLAG = '--plan';
const COMPANY_FLAG = '--company';
const TEST_SEAT_FLAG = '--test-seat';
const WAY_LINE = 'HALLWARD_REAL_RUNS=';
const GATE_LINE = 'HALLWARD_GATEKEEPER=';
const GATE_WORD = 'gatekeeper';
const GATE_SHAPE = /^gatekeeper (http:\/\/127\.0\.0\.1:[0-9]{1,5}) ([A-Za-z0-9_-]+)$/;
const PORT_LINE = 'HALLWARD_DOOR_PORT=';
const KEY_LINE = 'HALLWARD_OWNER_KEY='; // gitleaks:allow (the label of a line, not a key)
const TOKEN_LINE_MAX = 1024;
const LINE_MAX = 2048;
const OWNER_KEY_WORD = 'owner-key';
const OWNER_KEY = /^owner-key ([A-Za-z0-9_-]+) ([A-Za-z0-9_-]+)$/;

const USAGE = [
  'Usage: node door/bin/door.js <town folder> --data <folder> [--host <address>] [--port <number>]',
  `                             [--allow-origin <origin>]... [${BEYOND_FLAG}]`,
  `       node door/bin/door.js <town folder> --data <folder> ${STDIN_FLAG}`,
  `  --data          the town's private data folder (or the setting ${ENV_NAME}); the token file is written there`,
  `  --host          the address to listen on: ${DEFAULT_HOST} (the default) or ::1. Any other only with ${BEYOND_FLAG}`,
  `  --port          the port, ${DEFAULT_PORT} by default`,
  '  --allow-origin  a page origin that may use the door, such as http://127.0.0.1:5173; may be given again',
  `  ${STDIN_FLAG}  for the app: the token is the first line of standard input and no token file is written;`,
  `                  the door takes a free port on ${DEFAULT_HOST} and prints it first, as ${PORT_LINE}<number>;`,
  `                  a later line "owner-key <n> <e>" hands the owner's public key (answered ${KEY_LINE}taken or refused);`,
  '                  it takes none of --host, --port, --allow-origin and the setting for beyond this computer',
  `       node door/bin/door.js <town folder> --data <folder> ${STDIN_FLAG} ${OWN_FLAG} --work <folder> [--claude <command>]`,
  `  ${OWN_FLAG}  the setting of the person's own computer: a sentence may ask for a real run, once a later line`,
  `                  "gatekeeper http://127.0.0.1:<port> <launch secret>" names a gatekeeper (answered ${GATE_LINE}taken or refused)`,
  '                  that holds a key; --work is the folder each real run works in',
  `  ${PLAN_FLAG}          with ${OWN_FLAG}: real runs go on the person's own Claude plan, through the Claude program he`,
  '                  signed in to himself; no gatekeeper line is taken',
  `       node door/bin/door.js ${COMPANY_FLAG} <folder> [--towns <folder>] --claude <command> ${PLAN_FLAG} [${TEST_SEAT_FLAG}] ${STDIN_FLAG}`,
  `  ${COMPANY_FLAG}       for the app: opens the company in this folder and no town; --towns is the folder of the old towns, copied and left as it is`,
  `  ${TEST_SEAT_FLAG}     for tests: an answer at a gate is also taken unsigned, and is recorded as a test's`,
  `                  With ${OWN_FLAG} the line after the port says the way: ${WAY_LINE}plan or ${WAY_LINE}key`,
].join('\n');

function parse(words) {
  const plain = [];
  const flags = { origins: [] };
  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    if (!word.startsWith('--')) { plain.push(word); continue; }
    if (word === BEYOND_FLAG) { flags.beyond = true; continue; }
    if (word === STDIN_FLAG) { flags.handed = true; continue; }
    if (word === OWN_FLAG) { flags.own = true; continue; }
    if (word === PLAN_FLAG) { flags.plan = true; continue; }
    if (word === TEST_SEAT_FLAG) { flags.testSeat = true; continue; }
    const name = word.slice(2);
    const value = words[i + 1];
    if (!['data', 'host', 'port', 'allow-origin', 'work', 'claude', 'company', 'towns'].includes(name)) return { error: `"${word}" is not known.` };
    if (value === undefined || value.startsWith('--')) return { error: `"${word}" needs a value.` };
    i += 1;
    if (name === 'allow-origin') { flags.origins.push(value); continue; }
    if (Object.hasOwn(flags, name)) return { error: `"${word}" is given twice.` };
    flags[name] = value;
  }
  return { plain, flags };
}

// Reads the input: the first line is the token, and every line after it is kept for whoever asks
// for them (`lines(fn)`: the lines that came already, then each one as it comes, for as long as the
// input is open). Returns, once the first line came, { ok: true, token, ended, lines } where ended is
// settled once the input has ended, or { ok: false, message }. The message never repeats what was read.
// A line after the token that is longer than LINE_MAX characters is dropped whole and said once on
// `err`, without repeating it.
function tokenLine(input, err = () => {}) {
  return new Promise((resolve) => {
    let text = '';
    let settled = false;   // the token line was dealt with
    let stopped = false;   // no token: nothing more is read
    let dropping = false;  // in the middle of a line that was too long
    let take = null;       // who takes the lines after the token
    const waiting = [];    // those that came before anyone took them
    let end;
    const ended = new Promise((settle) => { end = settle; });
    const finish = (answer) => { if (!settled) { settled = true; text = ''; resolve(answer); } };
    const lines = (fn) => { take = fn; while (waiting.length) fn(waiting.shift()); };
    const aLine = (line) => { if (take) take(line); else waiting.push(line); };

    const endOfLine = () => {
      if (dropping) { dropping = false; text = ''; return; }
      const line = text.replace(/\r$/, '');
      text = '';
      if (settled) { aLine(line); return; }
      const wrong = givenTokenProblem(line);
      if (wrong) { stopped = true; finish({ ok: false, message: wrong }); return; }
      finish({ ok: true, token: line, ended, lines });
    };
    const tooLong = () => {
      text = '';
      if (!settled) { stopped = true; finish({ ok: false, message: 'the first line of standard input is too long to be a token' }); return; }
      dropping = true;
      err('A line on standard input was too long and was dropped.');
    };

    input.setEncoding('utf8');
    input.on('data', (part) => {
      if (stopped) return;
      let rest = part;
      while (rest.length && !stopped) {
        const at = rest.indexOf('\n');
        const piece = at < 0 ? rest : rest.slice(0, at);
        rest = at < 0 ? '' : rest.slice(at + 1);
        if (!dropping) {
          text += piece;
          if (text.length > (settled ? LINE_MAX : TOKEN_LINE_MAX)) tooLong();
        }
        if (at >= 0) endOfLine();
      }
    });
    const over = () => { end(); finish({ ok: false, message: 'no token came on standard input' }); };
    input.on('end', over);
    input.on('close', over);
    input.on('error', over);
  });
}

// What the door does with one line after the token. Only an owner-key line means anything.
function handleLine(line, { door, out, err }) {
  // "gatekeeper <address> <launch secret>": where the gatekeeper is, once, in the setting of the person's own computer.
  if (line === GATE_WORD || line.startsWith(`${GATE_WORD} `)) {
    const named = GATE_SHAPE.exec(line);
    const taken = named ? door.setGatekeeper({ address: named[1], secret: named[2] }) : { ok: false, reason: 'the line is not "gatekeeper <address> <launch secret>"' };
    if (taken.ok) { out(`${GATE_LINE}taken`); return; }
    out(`${GATE_LINE}refused`);
    err(`The gatekeeper was refused: ${taken.reason}.`);
    return;
  }
  if (line !== OWNER_KEY_WORD && !line.startsWith(`${OWNER_KEY_WORD} `)) return;
  const words = OWNER_KEY.exec(line);
  const keyed = words ? door.setOwnerKey({ n: words[1], e: words[2] }) : { ok: false, reason: 'the line is not "owner-key <n> <e>"' };
  if (keyed.ok) { out(`${KEY_LINE}taken`); return; }
  out(`${KEY_LINE}refused`);
  err(`The owner key was refused: ${keyed.reason}.`);
}

// Why the words of the company's door do not fit together, or null.
function companyMisuse(plain, flags) {
  if (flags.company === undefined) return flags.towns !== undefined || flags.testSeat ? `--towns and ${TEST_SEAT_FLAG} go with ${COMPANY_FLAG}.` : null;
  if (plain.length || flags.data !== undefined || flags.own || flags.work !== undefined) return `${COMPANY_FLAG} opens the company and no town: it takes no town folder, --data, ${OWN_FLAG} or --work.`;
  if (!flags.plan || flags.claude === undefined) return `${COMPANY_FLAG} needs --claude <command> and ${PLAN_FLAG}.`;
  if (!flags.handed) return `${COMPANY_FLAG} goes with ${STDIN_FLAG}: it is for the app on this computer.`;
  return null;
}

// Opens the door. Returns { code } when it did not open, or { code: 0, door } when it did;
// the door stays open until it is closed. With the token handed in, the answer also carries
// ended: settled once the input has ended.
async function main(argv, { out = (line) => console.log(line), err = (line) => console.error(line), env = process.env, input = process.stdin } = {}) {
  const misuse = (message) => { out(message ? `${message}\n${USAGE}` : USAGE); return { code: 2 }; };
  const parsed = parse(argv);
  if (parsed.error) return misuse(parsed.error);
  const { plain, flags } = parsed;
  const forCompany = flags.company !== undefined;
  const wrongCompany = companyMisuse(plain, flags);
  if (wrongCompany) return misuse(wrongCompany);
  if (!forCompany && plain.length !== 1) return misuse();
  const data = forCompany ? null : dataFolderFrom({ flag: flags.data, env });
  if (!forCompany && data === null) return misuse(`The door needs the town's data folder: --data <folder>, or the setting ${ENV_NAME}.`);
  if ((flags.work !== undefined || flags.claude !== undefined || flags.plan) && !flags.own && !forCompany) return misuse(`--work, --claude and ${PLAN_FLAG} go with ${OWN_FLAG}.`);
  if (flags.own && !flags.handed) return misuse(`${OWN_FLAG} goes with ${STDIN_FLAG}: it is for the app on this computer.`);
  if (flags.own && flags.work === undefined) return misuse(`${OWN_FLAG} needs --work <folder>, the folder each real run works in.`);
  if (flags.handed) {
    if (flags.port !== undefined || flags.host !== undefined || flags.beyond || flags.origins.length) {
      return misuse(`${STDIN_FLAG} is for the app on this computer: it takes no --host, --port, --allow-origin or ${BEYOND_FLAG}.`);
    }
    const handed = await tokenLine(input, err);
    if (!handed.ok) {
      // Nothing more is read: an input left open must not keep a door that never opened alive.
      if (typeof input.destroy === 'function') input.destroy();
      out(`The door was not opened: ${handed.message}.`);
      return { code: 1 };
    }
    // The company speaks of itself on standard error: the first line of standard output is the port's.
    const opens = forCompany
      ? { say: err, company: { base: flags.company, townsDir: flags.towns === undefined ? null : flags.towns, claude: flags.claude, plan: true, testSeat: flags.testSeat === true } }
      : { say: out, townDir: plain[0], dataDir: data };
    const opened = await openDoor({ ...opens, host: DEFAULT_HOST, port: 0, origins: [], token: handed.token, ...(flags.own ? { ownComputer: { work: flags.work, claude: flags.claude, ...(flags.plan ? { plan: true } : {}) } } : {}) });
    if (!opened.ok) {
      for (const r of opened.refused) out(`The door was not opened: ${r.message}.`);
      return { code: 1 };
    }
    // The port comes first and alone on its line: the program that started the door reads it there.
    out(`${PORT_LINE}${opened.door.port}`);
    // In the setting of the person's own computer, the way its real runs go, and nothing secret.
    if (opened.door.realRuns !== null) out(`${WAY_LINE}${opened.door.realRuns}`);
    out(`The door is open at ${opened.door.url}, on this computer only, for the program that started it. No token file was written.`);
    // The lines that came after the token, and every later one: the door exists now.
    handed.lines((line) => handleLine(line, { door: opened.door, out, err }));
    return { code: 0, door: opened.door, ended: handed.ended };
  }
  let port = DEFAULT_PORT;
  if (flags.port !== undefined) {
    if (!/^[0-9]{1,5}$/.test(flags.port)) return misuse('--port is a whole number from 0 to 65535.');
    port = Number(flags.port);
  }

  const opened = await openDoor({
    townDir: plain[0],
    dataDir: data,
    host: flags.host === undefined ? DEFAULT_HOST : flags.host,
    port,
    beyond: flags.beyond === true,
    origins: flags.origins,
    say: out,
  });
  if (!opened.ok) {
    for (const r of opened.refused) out(`The door was not opened: ${r.message}.`);
    return { code: 1 };
  }
  const { door } = opened;
  out(`The door is open at ${door.url}, on this computer${flags.beyond ? ' and beyond it, as the setting asked' : ' only'}.`);
  out(`Its token is in ${door.tokenFile} (a new one each time the door opens). Send it in the Authorization header: Bearer <token>.`);
  if (flags.origins.length) out(`Pages from these origins may use it: ${flags.origins.join(', ')}.`);
  return { code: 0, door };
}

if (require.main === module) {
  main(process.argv.slice(2)).then(({ code, door, ended }) => {
    if (!door) { process.exitCode = code; return; }
    // Once the server is closed the program ends, also in the middle of a waking: a waking that is
    // cut is taken over by the next waker (docs/adr/0036).
    const shut = () => { door.close().then(() => { console.log('The door is closed.'); process.exit(0); }); };
    process.once('SIGINT', shut);
    process.once('SIGTERM', shut);
    // The program that handed the token holds the other end of standard input until it ends.
    if (ended) ended.then(shut);
  });
}

module.exports = { main, USAGE, COMPANY_FLAG, TEST_SEAT_FLAG, STDIN_FLAG, OWN_FLAG, PLAN_FLAG, PORT_LINE, KEY_LINE, GATE_LINE, WAY_LINE };
