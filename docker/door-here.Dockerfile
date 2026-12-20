# The door on a throwaway copy of the sample town, for scripts/open-town-here.sh only.
# A stand-in for the app's shell until it exists (docs/adr/0037, 0038): the engine and the door,
# and nothing else. No package is fetched (neither has any dependency), no Claude, no gateway.
# The town is copied to a throwaway place inside the running container; nothing of this computer
# is mounted in, and nothing is kept after the container ends.
FROM node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530

ENV TZ=Europe/Athens

USER node
WORKDIR /work

# The engine and the door, as they are in the repository (.dockerignore keeps out what never enters).
COPY --chown=node:node engine/ /work/engine/
COPY --chown=node:node door/ /work/door/

CMD ["sh", "-c", "echo 'HallWard, the door on a throwaway sample town. See scripts/open-town-here.sh.'"]
