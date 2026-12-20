'use strict';
// Awake and dormant (docs/adr/0036). The owner's ruling: "if a job is active it needs to stay
// awake, if not stay dormant". Nothing looks at the town by the clock.
//
//   stayAwake({ townDir, dataDir, body, ... })   one waking: work until nothing is active, then let go
//   awakeState(db, now)                          looking only: is somebody awake for this town?
//
// Dormant means that no program is running for the town at all: nothing is held, nothing is
// spent. Something arriving (an event, the owner's answer) is followed by one call of `wake`.
// That call becomes the town's one waker, or, when a waker is already at work, only leaves a
// knock for it and ends.
//
// One waking is a loop of passes. A pass is: one look for stuck work, then every job that may
// start, one after another, then the letters for the owner. After a pass the waker decides,
// with the town held:
//   - something changed while it worked (a knock, or the jobs are not as they were when the
//     pass began): another pass;
//   - a job waits for a moment that is known (its next try, the end of quiet hours, the new day
//     that brings money, a job another program is working on): the waker stays awake and waits
//     for that moment, with one timer. A knock ends the wait early;
//   - otherwise the town goes dormant, in that same held step.
// A job that waits for the owner (his yes, a frozen town, a paused agent, a budget he never
// set) keeps nobody awake: his own act is what arrives next.
//
// No arrival is lost between "nothing left" and "dormant": the knock and the letting go are
// both written with the town held, so one of them is first. A knock that is first is seen and
// brings another pass; a waker that came after the letting go is the new waker.
//
// A waker that dies stops renewing its hold on being awake. The next waker takes over once
// that hold has run out, and what the dead one left is put back by the look at the start of
// its first pass.

const crypto = require('node:crypto');
const { loadTown } = require('./town');
const { DEFAULT_LEASE_MS } = require('./jobs');
const { startNext, spentOn } = require('./worker');
const { supervise } = require('./supervisor');
const { post } = require('./letterbox');
const { isQuiet, localTime, townDay, isTimeZone } = require('./guard');
const { isPlainObject } = require('./record');
const { dataFolderProblem, withTownHeld, openData } = require('./data-folder');

const MINUTE_MS = 60 * 1000;
// How many passes in a row may start nothing and still not settle before the waker gives up.
const MAX_IDLE_PASSES = 20;

const rowOf = (db) => {
  db.prepare('INSERT OR IGNORE INTO awake (id) VALUES (1)').run();
  return db.prepare('SELECT * FROM awake WHERE id = 1').get();
};

// Is somebody awake for this town? A hold that ran out counts as nobody.
function awakeState(db, now) {
  const row = rowOf(db);
  const live = Boolean(row.holder) && row.lease_until >= now;
  return { awake: live, holder: live ? row.holder : null, since: live ? row.since : null, left: Boolean(row.holder) && !live };
}

// Becomes the town's waker, or leaves a knock for the one that is. Call it with the town held.
function claim(db, { holder, now, leaseMs = DEFAULT_LEASE_MS }) {
  const row = rowOf(db);
  if (row.holder && row.holder !== holder && row.lease_until >= now) {
    db.prepare('UPDATE awake SET knocks = knocks + 1 WHERE id = 1').run();
    return { mine: false, holder: row.holder, since: row.since };
  }
  db.prepare('UPDATE awake SET holder = ?, since = ?, lease_until = ? WHERE id = 1').run(holder, now, now + leaseMs);
  return { mine: true, knocks: row.knocks, tookOver: Boolean(row.holder) && row.holder !== holder };
}

// Renews the hold on being awake. mine is false when another waker took over meanwhile.
function renew(db, { holder, now, leaseMs = DEFAULT_LEASE_MS }) {
  const changed = db.prepare('UPDATE awake SET lease_until = ? WHERE id = 1 AND holder = ?').run(now + leaseMs, holder).changes === 1;
  return { mine: changed, knocks: rowOf(db).knocks };
}

const letGo = (db, holder) => db.prepare('UPDATE awake SET holder = NULL, since = NULL, lease_until = NULL WHERE id = 1 AND holder = ?').run(holder).changes === 1;

// The jobs as they stand, in one line: two moments with the same line had no job made, started,
// ended, parked, released or put off between them.
function jobsPrint(db) {
  return JSON.stringify(db.prepare('SELECT status, COUNT(*) AS n, MAX(id) AS last, MAX(next_run) AS next, SUM(attempts) AS tries FROM jobs GROUP BY status ORDER BY status').all());
}

const zoneOf = (settings) => (isTimeZone(settings.time_zone) ? settings.time_zone : 'UTC');
const toMinutes = (clock) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));

// The known moment the town waits for, or null when no job waits for one. Looking only.
function nextMoment(db, town, now, { beatMs }) {
  const settings = town.settings;
  const count = (sql, ...args) => db.prepare(sql).get(...args).n;
  if (count("SELECT COUNT(*) AS n FROM jobs WHERE status = 'running'") > 0) {
    return { at: now + Math.max(beatMs, 1000), why: 'a job is being worked on by another program' };
  }
  const next = db.prepare("SELECT id, next_run FROM jobs WHERE status = 'queued' AND next_run > ? ORDER BY next_run ASC, id ASC LIMIT 1").get(now);
  if (next) return { at: next.next_run, why: `job ${next.id} is tried again at ${new Date(next.next_run).toISOString()}` };
  // What follows waits for the clock only in a town that is open: in a frozen or paused town
  // every job waits for the owner, whatever the hour.
  if (settings.switch !== 'open') return null;
  const at = new Date(now);
  const minute = now - (now % MINUTE_MS);
  const local = localTime(at, zoneOf(settings));
  if (count("SELECT COUNT(*) AS n FROM jobs WHERE status = 'queued' AND next_run <= ?", now) > 0 && isQuiet(settings, at) && isPlainObject(settings.quiet_hours)) {
    const left = ((toMinutes(settings.quiet_hours.to) - local.minutes + 1440) % 1440) || 1440;
    return { at: minute + left * MINUTE_MS, why: `quiet hours end at ${settings.quiet_hours.to}` };
  }
  // Money that was used up comes back with the new day. A purse that was never given a budget
  // has spent nothing today: its jobs wait for the owner, not for midnight.
  if (count("SELECT COUNT(*) AS n FROM jobs WHERE status = 'waiting_budget'") > 0 && spentOn(db, townDay(settings, at)).total > 0) {
    return { at: minute + (1440 - local.minutes) * MINUTE_MS, why: 'today\'s money is used up; a new day brings more' };
  }
  return null;
}

// What still waits when the town goes dormant, by what it waits for.
function waitingFor(db) {
  const n = (status) => db.prepare('SELECT COUNT(*) AS n FROM jobs WHERE status = ?').get(status).n;
  return { yes: n('waiting_approval'), money: n('waiting_budget'), queued: n('queued') };
}

const realSleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// One waking. clock and sleep are passed in by a test that cannot wait; say is told what happens.
async function stayAwake({
  townDir, dataDir, body, boxDir = null, clock = () => Date.now(), sleep = realSleep,
  holder = `waker-${process.pid}-${crypto.randomBytes(4).toString('hex')}`,
  leaseMs = DEFAULT_LEASE_MS, beatMs = Math.floor(leaseMs / 3), busyMs, say = () => {},
} = {}) {
  if (typeof body !== 'function') throw new Error('a waking needs a body to do the jobs');
  const refused = (rule, message, extra = {}) => ({ ok: false, refused: [{ rule, message }], ...extra });
  const wrongPlace = dataFolderProblem(townDir, dataDir);
  if (wrongPlace) return refused('data-folder', wrongPlace);
  const BUSY = 'another program is changing this town right now; nothing was started, try again';
  const line = (db, kind, text) => db.prepare('INSERT INTO timeline (ts, agent, job_id, kind, text) VALUES (?, ?, ?, ?, ?)').run(clock(), null, null, kind, text);

  const first = withTownHeld(dataDir, (db) => {
    const got = claim(db, { holder, now: clock(), leaseMs });
    if (got.mine) line(db, 'awake', got.tookOver ? 'the town woke; the waker before this one had stopped without letting go' : 'the town woke');
    return got;
  }, { busyMs });
  if (first.busy) return refused('town-busy', BUSY);
  if (!first.result.mine) return { ok: true, woke: false, already: true, since: first.result.since };
  say({ what: 'woke', tookOver: first.result.tookOver });

  // While a body works for a long time, the hold on being awake is renewed beside it.
  const beat = () => {
    let db;
    try { db = openData(dataDir, { busyMs: 0 }); renew(db, { holder, now: clock(), leaseMs }); } catch { /* held for a moment; the next beat renews */ } finally { if (db) db.close(); }
  };
  const beating = beatMs > 0 ? setInterval(beat, beatMs) : null;
  if (beating) beating.unref();
  // Whatever ends this waking, the hold is let go, so a waker that was refused does not look awake.
  const leave = (why) => withTownHeld(dataDir, (db) => { if (letGo(db, holder)) line(db, 'dormant', `the town went dormant: ${why}`); }, { busyMs: 60000 });

  let started = 0;
  let passes = 0;
  let idle = 0;
  try {
    for (;;) {
      passes += 1;
      // What the jobs looked like, and how many knocks there were, before this pass looked.
      const mark = withTownHeld(dataDir, (db) => ({ ...renew(db, { holder, now: clock(), leaseMs }), print: jobsPrint(db) }), { busyMs: 60000 });
      if (mark.busy) { leave('the town stayed held by another program'); return refused('town-busy', BUSY, { started, passes }); }
      if (!mark.result.mine) return { ok: true, woke: true, lost: true, started, passes };

      const looked = supervise({ townDir, dataDir, now: new Date(clock()), busyMs });
      if (!looked.ok) { leave('it cannot be worked on as it stands'); return { ...looked, started, passes }; }
      say({ what: 'looked', seen: looked });

      let startedNow = 0;
      for (;;) {
        const result = await startNext({ townDir, dataDir, body, now: new Date(clock()), worker: holder, busyMs, leaseMs });
        if (!result.ok) { leave('it cannot be worked on as it stands'); return { ...result, started, passes }; }
        say({ what: 'attempt', result });
        if (!result.started) break;
        startedNow += 1;
      }
      started += startedNow;
      idle = startedNow ? 0 : idle + 1;

      if (boxDir) {
        const db = openData(dataDir);
        try { say({ what: 'posted', done: post(db, { boxDir }) }); } finally { db.close(); }
      }

      const town = loadTown(townDir);
      const decided = withTownHeld(dataDir, (db) => {
        const now = clock();
        const mine = renew(db, { holder, now, leaseMs });
        if (!mine.mine) return { lost: true };
        if (mine.knocks !== mark.result.knocks || jobsPrint(db) !== mark.result.print) return { again: true };
        const moment = nextMoment(db, town, now, { beatMs });
        if (moment) return { wait: moment, knocks: mine.knocks };
        const waits = waitingFor(db);
        letGo(db, holder);
        line(db, 'dormant', `the town went dormant: ${started} job(s) were started in this waking; ${waits.yes} wait for the owner's yes, ${waits.money} for money, ${waits.queued} for something he must change`);
        return { dormant: true, waits };
      }, { busyMs: 60000 });
      if (decided.busy) { leave('the town stayed held by another program'); return refused('town-busy', BUSY, { started, passes }); }
      const next = decided.result;
      if (next.lost) return { ok: true, woke: true, lost: true, started, passes };
      if (next.dormant) return { ok: true, woke: true, dormant: true, started, passes, waits: next.waits };
      if (next.again) {
        if (idle >= MAX_IDLE_PASSES) { leave('it did not settle'); return refused('did-not-settle', `after ${idle} looks in a row that started nothing the jobs still kept changing; the waker stopped`, { started, passes }); }
        continue;
      }

      // Awake and waiting for a known moment, with one timer. A knock ends the wait early.
      idle = 0;
      say({ what: 'waits', until: next.wait.at, why: next.wait.why });
      for (;;) {
        const left = next.wait.at - clock();
        if (left <= 0) break;
        await sleep(Math.min(left, Math.max(beatMs, 1000)));
        const still = withTownHeld(dataDir, (db) => renew(db, { holder, now: clock(), leaseMs }), { busyMs });
        if (still.busy) continue;
        if (!still.result.mine) return { ok: true, woke: true, lost: true, started, passes };
        if (still.result.knocks !== next.knocks) break;
      }
    }
  } finally {
    if (beating) clearInterval(beating);
  }
}

module.exports = { stayAwake, awakeState, claim, renew, nextMoment, jobsPrint, MAX_IDLE_PASSES };
