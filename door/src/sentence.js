'use strict';
// The one change the door makes in this piece: the owner's sentence for the lead.
//
// The sentence becomes one event in the town, from the source "owner", of the type "message",
// carrying the text. The town's own triggers decide what it becomes (in the sample town: one
// job "answer_owner" for the lead, through the trigger "owner-message"). The door decides
// nothing about it: it hands the event to the engine's one gate (engine/src/events.js) and
// says what came of it.
//
// The key is the page's own name for this one sentence, made once when the owner sends it.
// A second click, or a retry after a lost answer, brings the same key, and the engine stores an
// event once per source and key: nothing new is made.

const { takeEvent } = require('../../engine/src/events');

const SOURCE = 'owner';
const TYPE = 'message';

// Returns the engine's own answer: { ok: true, eventId, created, jobs, skipped } or
// { ok: false, refused: [{ rule, message }] }. When refused, nothing was stored.
function sayToLead({ townDir, dataDir, key, text, now, busyMs }) {
  if (typeof text !== 'string' || !text.trim()) {
    return { ok: false, refused: [{ rule: 'sentence-empty', message: 'a sentence for the lead needs its words' }] };
  }
  return takeEvent({ townDir, dataDir, event: { source: SOURCE, type: TYPE, key, payload: { text } }, now, busyMs });
}

module.exports = { sayToLead, SOURCE, TYPE };
