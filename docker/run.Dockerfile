# The place for a real run: the engine and Claude's own program, in one container.
# It is apart from the workbench (docker/test.Dockerfile) on purpose: the tests never see Claude,
# and this image is used only when the owner starts a real job himself (docs/adr/0020, 0021).
#
# Building needs the network once, to fetch Claude's official package at one exact version.
# Nothing here signs in: the owner signs in himself, once, inside a running container, and what
# that leaves stays in a volume of his own that no image holds.
FROM node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530

ENV TZ=Europe/Athens \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    DISABLE_AUTOUPDATER=1

# Claude Code, from Anthropic's own package, pinned. A newer one is a change to this line.
RUN npm install --global --no-audit --no-fund @anthropic-ai/claude-code@2.1.333

# An ordinary user; its home is where the owner's sign-in will live (a volume mounted over it).
RUN mkdir -p /work /town /data /runs && chown node:node /work /town /data /runs /home/node
USER node
WORKDIR /work

# The engine has no dependencies: it is only copied in.
COPY --chown=node:node engine/ /work/engine/

# With no command given the container only says what it is for.
CMD ["sh", "-c", "echo 'HallWard, the place for a real run. See scripts/real-run-in-container.sh.' && claude --version"]
