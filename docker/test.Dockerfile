# The workbench: one sealed place where HallWard's tests run the same way everywhere.
# The engine and the door have no dependencies. Git alone is installed, while the image is built, since the company keeps
# its projects in it and its tests use the real one. Tests run with no network.
FROM node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530

ENV NODE_ENV=test \
    CI=1 \
    TZ=Europe/Athens

WORKDIR /work
RUN chown node:node /work && apt-get update && apt-get install -y --no-install-recommends git && rm -rf /var/lib/apt/lists/*
USER node

# The engine has no dependencies at all: nothing is fetched for it, it is only copied in.
COPY --chown=node:node engine/ /work/engine/

# The door has no dependencies either. It sits beside the engine and requires the engine's own files.
COPY --chown=node:node door/ /work/door/

# The door's page-logic test reads the page's own source, at app/design/arena.src.html beside the door. Only that one file enters.
COPY --chown=node:node app/design/arena.src.html /work/app/design/arena.src.html

# What the company's tests compare it with: the handbook it is made from, the agents, the skills, and the scripts that make and read it.
COPY --chown=node:node docs/handbook/ /work/docs/handbook/
COPY --chown=node:node docs/quick-start.md docs/quick-start.he.md /work/docs/
COPY --chown=node:node skills/ /work/skills/
COPY --chown=node:node agents/ /work/agents/
COPY --chown=node:node scripts/check-company.mjs scripts/build-company.mjs /work/scripts/

# The image itself is read-only when it runs. The tests need to write beside the code (one of them
# marks its stand-in program as runnable), so they work on a scratch copy that is thrown away.
# Order: the engine's suite, then the check command on the sample town, then the
# compile command on it twice: the first run writes the seven agent files, the second finds them unchanged.
# Last, the tour: every command that manages a town, typed once on a throwaway copy of the sample town,
# then the trigger, event and job commands on a throwaway data folder. Then the door's suite: the door
# listens on 127.0.0.1 only, which works with no network.
CMD ["sh", "-c", "cp -r /work/engine /work/door /work/app /work/scripts /work/docs /work/skills /work/agents /tmp/ && cd /tmp/engine && npm run check && npm test && npm run check-town && npm run compile-town && npm run compile-town && npm run tour && cd /tmp/door && npm run check && npm test"]
