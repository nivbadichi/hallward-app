'use strict';
// What was read of the owner's Claude limits, kept in the town's own data (docs/adr/0050).
//
// One row for each reading: a probe made before work was chosen, or the reading a run reported when
// it ended. A row of a run also carries how far the run moved each window (in points of percent),
// worked out against the reading before it when both are of the same window; those are the
// measured runs the estimate of "what a run usually takes" rests on. Nothing here is a charge: the
// numbers are Claude's own, about the whole plan, and other Claude work moves them too.

const KEEP = 400;

const rowToReading = (row) => (row ? {
  session: row.session_pct === null ? null : { pct: row.session_pct, resetsAt: row.session_resets },
  week: row.week_pct === null ? null : { pct: row.week_pct, resetsAt: row.week_resets },
  at: row.ts,
} : null);

// The newest reading kept, or null.
function latest(db) {
  return rowToReading(db.prepare('SELECT * FROM usage_log ORDER BY id DESC LIMIT 1').get());
}

// How far a window moved between two readings of it: only when both state it and it is the same
// window (the same reset time). Never negative.
function moved(before, after) {
  if (!before || !after || before.resetsAt !== after.resetsAt) return null;
  return Math.max(0, Math.round((after.pct - before.pct) * 10) / 10);
}

// Writes one reading. `before` is the reading the run started from (for a row of a run).
function record(db, { ts, source, runId = null, kind = null, reading, before = null }) {
  if (!reading || (!reading.session && !reading.week)) return null;
  const s = reading.session;
  const w = reading.week;
  const info = db.prepare(`INSERT INTO usage_log (ts, source, run_id, kind, session_pct, session_resets, week_pct, week_resets, delta_session, delta_week)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(ts, source, runId, kind, s ? s.pct : null, s ? s.resetsAt : null, w ? w.pct : null, w ? w.resetsAt : null,
      before ? moved(before.session, s) : null, before ? moved(before.week, w) : null);
  db.prepare('DELETE FROM usage_log WHERE id <= ?').run(Number(info.lastInsertRowid) - KEEP);
  return Number(info.lastInsertRowid);
}

// The measured runs, newest first: [{ kind, session, week }].
function samples(db, limit = 60) {
  return db.prepare('SELECT kind, delta_session AS session, delta_week AS week FROM usage_log WHERE run_id IS NOT NULL AND (delta_session IS NOT NULL OR delta_week IS NOT NULL) ORDER BY id DESC LIMIT ?').all(limit);
}

module.exports = { latest, record, samples, moved, KEEP };
