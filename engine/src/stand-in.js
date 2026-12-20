'use strict';
// The stand-in body: it plays the agent, so the whole road of a job can be walked with no
// Claude, no other program and no cost (the design's requirement E9).
//
// A body is one function. The worker calls it with the agent as pinned, the job, the tools the
// guard allowed and the level, and it answers how the attempt ended:
//   { outcome: 'result' | 'nothing' | 'failed', result, checked, error, cost }
// The real body (one run of Claude) arrives in slice 3c with this same shape.
//
// standIn(script) answers from a script: { <job kind>: an answer, or a function that gives one }.
// With no line for a kind it "looks and finds nothing". It remembers every call it got in
// `.calls`, so a test can see exactly what an agent was handed.

const NOTHING = Object.freeze({ outcome: 'nothing', checked: ['the stand-in agent looked and found nothing to do'] });

function standIn(script = {}) {
  const calls = [];
  const body = async (call) => {
    calls.push(structuredClone({ agent: call.agent.id, version: call.agent.version, job: call.job, tools: call.tools, level: call.level }));
    const line = Object.hasOwn(script, call.job.kind) ? script[call.job.kind] : NOTHING;
    return structuredClone(typeof line === 'function' ? await line(call) : line);
  };
  body.calls = calls;
  body.label = 'the stand-in agent';
  return body;
}

module.exports = { standIn };
