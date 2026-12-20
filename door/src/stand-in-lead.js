'use strict';
// THIS IS THE STAND-IN'S SCRIPT, NOT A RULE OF THE TOWN. It goes when real runs arrive.
//
// Until a real body (one run of Claude) plays the lead, the door's one waking body is the
// stand-in, and this is what it says when it is asked to play Douglas on "answer_owner": it looks
// at the owner's sentence, and when the sentence asks for something to be sent, posted or
// published it asks the engine to hand a "send_or_post" job to Pippa. That kind needs the owner's
// yes, so the engine parks the job and asks him. The stand-in decides nothing about that: the
// engine judges the hand-over as it judges every one (roads, who holds the kind, budgets). If the
// town has no agent "pippa" the engine refuses the hand-over by itself.

const { standIn } = require('../../engine/src/stand-in');

const ASKS_TO_SEND = /\b(send|post|publish)\b/i;

const NOTHING = Object.freeze({ outcome: 'nothing', checked: ['the stand-in agent looked and found nothing to do'] });

function answerOwner(call) {
  const text = call.job && call.job.payload && call.job.payload.text;
  if (typeof text !== 'string' || !ASKS_TO_SEND.test(text)) return NOTHING;
  return {
    outcome: 'result',
    result: 'The owner asked for something to be sent or posted. It is handed to Pippa, and it is done only on his yes.',
    checked: ['the stand-in lead read the owner\'s sentence and found a request to send, post or publish something'],
    // A short name of the thing, never the sentence itself.
    hand_overs: [{ to: 'pippa', kind: 'send_or_post', payload: { thing: 'the reply the owner asked to send or post' } }],
  };
}

// The body of one waking: the stand-in, with this one line for the lead.
const standInLead = () => standIn({ answer_owner: answerOwner });

module.exports = { standInLead, ASKS_TO_SEND };
