# ADR-0032: The key stays outside the run: a gatekeeper adds it, and a run can reach the gatekeeper and nothing else

**Status:** Accepted
**Date:** 2026-12-02
**Deciders:** the lead of the main line, inside slice 7b of the approved plan, from the security review's finding 2 and the owner's ruling of the same day that the always-on town pays by a paid key he makes himself

## Context

- The security review (finding 2, high): a run can read the sign-in it runs with, and can reach the
  network. An agent that may read files can read the key; one that may run commands can send it
  anywhere. A refusal list in Claude's own settings is a second wall only: it binds Claude's file
  tools, not a command an agent runs.
- Anthropic's own guide, "Securely deploying AI agents"
  (https://code.claude.com/docs/en/agent-sdk/secure-deployment), read in full on 2026-12-02. What was
  taken from it:
  - "The recommended approach is to run a proxy outside the agent's security boundary that injects
    credentials into outgoing requests." The agent never sees the key; the proxy can hold a list of
    what may pass, and log every request.
  - Claude Code is pointed at such a proxy with one setting, `ANTHROPIC_BASE_URL`. The proxy then
    gets the request in plain form and can change it. The other way (`HTTPS_PROXY`) gives the proxy
    only a sealed tunnel, so it could add nothing.
  - The run's container gets no network of its own, and is hardened: no extra rights, a read-only
    system, limits on memory and on the number of processes.
  - Its warning: with a key for an allowed place, make sure the agent cannot use that place to carry
    things out. So the list of what may pass is kept as short as thinking needs.
- Claude Code's page on its settings (https://code.claude.com/docs/en/env-vars), read the same day
  for four names: `ANTHROPIC_API_KEY` ("in non-interactive mode (-p), the key is always used when
  present", sent as the `X-Api-Key` header), `ANTHROPIC_BASE_URL`, `ANTHROPIC_AUTH_TOKEN` and
  `CLAUDE_CODE_OAUTH_TOKEN` (other ways to hand over a sign-in), and
  `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`.
- The guide names ready-made proxies (Envoy, mitmproxy, Squid, LiteLLM). Each is an install and a
  dependency. What is needed here is small: one fixed place to send to, one header to add, a short
  list of what may pass. The engine keeps no dependencies, and Node's own parts are enough.

## Decision

1. **A gatekeeper, as a program of its own** (`engine/gatekeeper/gatekeeper.js`, Node's own `http`,
   `https` and `fs`, nothing else). No part of the engine uses it, and the engine itself still
   listens to nothing and speaks to no network; a test holds both.
2. **One fixed place.** The program sends to `api.anthropic.com` and nowhere else. It reads three
   settings (the key's file, its port, the address it listens on) and none of them is where to send.
   Only a test or a rehearsal builds a gatekeeper that points at a stand-in.
3. **A short list of what may pass:** `POST /v1/messages` and `POST /v1/messages/count_tokens`.
   Everything else is refused at the gatekeeper and never reaches Anthropic: other paths, other
   methods, a request for a whole address, a tunnel (`CONNECT`), a change of protocol.
4. **Whatever key or sign-in a request brings is thrown away** (`x-api-key`, `authorization`,
   `proxy-authorization`, `cookie`), and the real key is put on. So a run cannot use somebody else's
   account through this door to carry things out. A cookie that Anthropic sets does not reach the run.
5. **The key is read once, from a file,** and is never printed, logged or sent back. The log is one
   line per request: the method, the path and how it ended. What went wrong on the way to Anthropic
   is not passed back to the run.
6. **A run is never handed a key.** Before any run starts, the real body takes off whatever its own
   surroundings hold under `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`,
   `ANTHROPIC_BASE_URL` and `ANTHROPIC_CUSTOM_HEADERS`. With `--gate <address>` the run is handed the
   gatekeeper's address, a placeholder where the key would be (`held-by-the-gatekeeper`), and the
   setting that turns off what Claude does not need to think.
7. **Two containers and a closed network** (`scripts/real-run-in-container.sh`). The run's container
   sits only on a network that leads nowhere (Docker's `--internal`), where the gatekeeper is the only
   thing that answers. The gatekeeper's container is the one that may reach the internet; it runs as
   an ordinary user with no rights, a read-only system and limits on memory and processes. The key
   lives in a volume of the owner's own (`hallward-key`), mounted read-only into the gatekeeper and
   never into a run.
8. **The owner puts the key in himself** (`sh scripts/real-run-in-container.sh key`, in his own
   terminal): it is asked for without being shown and written into his volume. No script and nobody
   else types or reads it.

## Options considered

| Option | For | Against | Outcome |
|---|---|---|---|
| A small gatekeeper of our own, with `ANTHROPIC_BASE_URL` | No install, no dependency; the maker's recommended pattern; small enough to test every rule | Ours to keep right | Chosen |
| A ready-made proxy (Envoy, LiteLLM, Squid) | Widely used | An install and a download (the owner's yes), far more than is needed, its own settings to get wrong | Not now |
| `HTTPS_PROXY` with a sealed tunnel | Covers every program | The proxy cannot add the key, so the run would still hold it | Refused |
| Claude Code's own sandbox mode and refusal lists | Built in | Seen in search only; a second wall, not a boundary outside the run | Left for a later try with real Claude |
| No network at all for the run, and a socket file to the gatekeeper | The guide's strictest form | A relay inside the run's container to turn the socket into an address; more parts | Not now: a closed network gave the same result in the rehearsal |

## Consequences

- An agent that is talked into looking for the key finds a placeholder. One that tries to send
  anything anywhere finds one door, and that door leads to Anthropic's thinking and nothing else.
- What is not closed: a run can still send what it knows to Anthropic as part of a request made with
  the owner's own key. That is the same place every job's text already goes.
- A run behind the gatekeeper cannot fetch a web page or reach an outside app. An agent that needs
  the web or a connector needs a decision of its own (a list of allowed places at the gatekeeper, or
  a tool that runs outside the run). Not built.
- The key is one made for the town alone, with a spending cap set at Anthropic's side, so it can be
  thrown away without touching anything else. Making it is the owner's act.
- Runs started by hand with the owner's own sign-in (`run`, `project`) still work as before and are
  not behind the gatekeeper. The always-on town must use the gatekeeper; that is wired at switching on.

## Proof

- In the sealed container: 37 old and 540 engine tests pass (517 before). The 23 new tests hold each
  rule above against a stand-in for Anthropic that runs inside the test.
- Broken on purpose (a key the run brings was kept, any path under the allowed one passed, the run
  was handed the engine's own key): 6 of the new tests failed. Put back: all pass.
- The rehearsal, `sh scripts/real-run-in-container.sh gate-rehearse`: two containers on a closed
  network, a pretend key, a stand-in for Anthropic, and a stand-in agent that goes looking, started
  by the engine as the run's own user. It thought through the gatekeeper (the stand-in for Anthropic
  saw the right key); its own key was thrown away; 7 of 7 other requests were refused; it reached
  nothing outside (no name resolved, no address answered); it did not find the key in what it was
  handed, in any file it could read, or in anything the gatekeeper sent back.
- The same rehearsal on an open network, once, by hand: it reported what it reached and ended as failed.
- **Not proven:** real Claude through the gatekeeper with a real key (`gate-run` is written and not
  tried: it needs the owner's key and his yes, and costs money). Whether Claude needs any request
  beyond the two on the list: the gatekeeper's log will name what it refused. Whether the closed
  network behaves the same on the server's Docker as on the owner's computer: run the rehearsal there.

## Undo

Revert the commits. No table changed. A run started without `--gate` behaves as before, except that
it is no longer handed a key from the engine's own surroundings; nothing used that.
