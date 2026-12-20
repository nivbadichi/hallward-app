'use strict';
// The watchdog: one look at a town for work that a dead worker left behind (docs/adr/0019).
//
//   lookAfter({ townDir, dataDir, now })
//
// A worker that dies stops renewing its hold on its job. One look finds every job whose hold
// ran out, puts it back in the queue (or marks it dead when it has no tries left), closes the
// run it left open as failed, and writes one line for the owner. A job whose worker is alive
// is never touched: only what died is put back.
//
// It starts nothing. Putting a job back is not running it: the guard still decides, at the next
// `work` or `start`. And it does not run by itself: something outside the engine calls it on a
// clock, and that something is not switched on before slice 7b.

const { createRuns } = require('./runs');
const { dataFolderProblem, withTownHeld } = require('./data-folder');

function lookAfter({ townDir, dataDir, now, busyMs } = {}) {
  const at = new Date(now);
  if (now === undefined || now === null || Number.isNaN(at.getTime())) throw new Error('a look at the town needs the time, passed in');
  const ms = at.getTime();
  const wrongPlace = dataFolderProblem(townDir, dataDir);
  if (wrongPlace) return { ok: false, refused: [{ rule: 'data-folder', message: wrongPlace }] };

  const held = withTownHeld(dataDir, (db) => {
    const found = createRuns(db, { now: () => ms }).closeAbandoned();
    const alive = db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE status = 'running'").get().n;
    if (found.requeued || found.dead || found.closed) {
      db.prepare('INSERT INTO timeline (ts, agent, job_id, kind, text) VALUES (?, ?, ?, ?, ?)').run(ms, null, null, 'watchdog',
        `a worker stopped in the middle: ${found.requeued} job(s) put back in the queue, ${found.dead} out of tries, ${found.closed} run(s) closed as failed`);
    }
    return { ok: true, ...found, alive };
  }, { busyMs });
  if (held.busy) return { ok: false, refused: [{ rule: 'town-busy', message: 'another program is changing this town right now; look again' }] };
  return held.result;
}

module.exports = { lookAfter };
