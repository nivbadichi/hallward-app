#!/usr/bin/env sh
# Real runs of Claude, inside their own container (docs/adr/0021, 0024, 0027).
# Usage, from the repository root, in this order:
#   sh scripts/real-run-in-container.sh build       builds the image (fetches Claude's official package once)
#   sh scripts/real-run-in-container.sh rehearse    walks the whole road with a stand-in program: no Claude, no network
#   sh scripts/real-run-in-container.sh wall-rehearse        a stand-in that goes looking: it must read nothing outside its folder
#   sh scripts/real-run-in-container.sh run         the one real job. Only after the owner has signed in, and said yes
#   sh scripts/real-run-in-container.sh project-rehearse     a whole small project with a stand-in program
#   sh scripts/real-run-in-container.sh project "<sentence>" the real small project (slice 4c): his sentence and his yes
#   sh scripts/real-run-in-container.sh gate-rehearse        the key kept outside the run, tried with a stand-in that goes looking
#   sh scripts/real-run-in-container.sh gate-own-rehearse    the same, with the run started as the project's own user
#   sh scripts/real-run-in-container.sh projects-rehearse    a user for each project: three projects, and no run reads another's folder
#   sh scripts/real-run-in-container.sh projects-as-one-user the same with one user for all, to show the fault on purpose; ends as failed
#   sh scripts/real-run-in-container.sh wake-rehearse        awake and dormant: jobs arrive, one waking does them, and nothing is left held
#   sh scripts/real-run-in-container.sh key                the owner himself puts his paid key where only the gatekeeper reads it
#   sh scripts/real-run-in-container.sh gate-run             the one real job, with the key behind the gatekeeper. NOT TRIED YET
#   sh scripts/real-run-in-container.sh gate-run-own         the same real job, started as the project's own user. NOT TRIED YET
#
# The gatekeeper (docs/adr/0032). With a paid key, a run is not handed the key. Two containers:
# the gatekeeper, which holds the key and may reach the internet, and the run, which sits on a
# closed network where the gatekeeper is the only thing that answers. The run sends its requests
# to the gatekeeper, which adds the key and sends them to Anthropic only. The key lives in a
# volume of the owner's own (hallward-key) that is mounted into the gatekeeper and never into a run.
# `key` is typed by the owner in his own terminal: it asks for the key without showing it and
# writes it into that volume. No script, and nobody else, types or reads his key.
#
# Signing in is the owner's own act and is never done by a script. He runs this himself, once,
# in his own terminal, and follows what Claude shows:
#   docker run --rm -it -v hallward-claude-home:/home/node hallward-run:local claude
# What the sign-in leaves stays in the volume hallward-claude-home, on his computer, in no image.
#
# The wall (docs/adr/0027). The engine runs as the container's first user, with only the rights
# it needs to start a run as somebody else and to hand that run its own folder. Every run of an
# agent is started as the ordinary user (number 1000), who cannot enter the folders where the
# engine keeps the town and its data. The engine refuses to start a run that is not walled off.
set -eu

IMAGE="hallward-run:local"
export MSYS_NO_PATHCONV=1

# The rights the engine keeps to start a run as somebody else and hand it a folder; no others.
RIGHTS="--user 0 --cap-drop ALL --cap-add SETUID --cap-add SETGID --cap-add CHOWN --cap-add DAC_OVERRIDE --security-opt no-new-privileges"
WALL="--user 0 --cap-drop ALL --cap-add SETUID --cap-add SETGID --cap-add CHOWN --cap-add DAC_OVERRIDE --security-opt no-new-privileges --env HALLWARD_RUN_AS=1000:1000 --env HALLWARD_RUN_HOME=/home/node"
# A rehearsal: no network, nothing of this computer mounted in, nothing kept afterwards.
SEALED="--rm --network none --read-only --tmpfs /tmp:exec --tmpfs /home/node:uid=1000,gid=1000 --env HALLWARD_CLAUDE=/work/engine/test/fake-claude.js --env FAKE_CLAUDE_LOG=/tmp/fake-claude-calls.jsonl"
# A real run: it needs the network to reach Claude, and the owner's sign-in from his volume.
# Nothing else of this computer is mounted in; the town and its data are a throwaway copy inside.
REAL="--rm --tmpfs /tmp:exec -v hallward-claude-home:/home/node"
# The same sealed rehearsal, without the line that takes the network away: a rehearsal of the
# gatekeeper puts the run on a closed network of its own instead.
SEALED_ON_A_NETWORK="--rm --read-only --tmpfs /tmp:exec --tmpfs /home/node:uid=1000,gid=1000 --env HALLWARD_CLAUDE=/work/engine/test/fake-claude.js --env FAKE_CLAUDE_LOG=/tmp/fake-claude-calls.jsonl"
# The gatekeeper's own container: an ordinary user, no rights, nothing it can write but /tmp.
GATE_BOX="--detach --read-only --tmpfs /tmp --user 1000:1000 --cap-drop ALL --security-opt no-new-privileges --memory 256m --pids-limit 100"
NET="hallward-closed-$$"
GATE="hallward-gatekeeper-$$"
# Whatever happens, the gatekeeper's container and the closed network are taken away again.
gate_down() {
  docker logs "$GATE" 2>&1 | sed 's/^/  [gatekeeper] /' || true
  docker rm --force "$GATE" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
}
# Waits until the gatekeeper says it is up (at most about ten seconds), asking from inside its own container.
gate_up() {
  docker exec "$GATE" node -e "
    const ask = (left) => require('node:http').get('http://127.0.0.1:8080/gatekeeper/health', (res) => process.exit(res.statusCode === 200 ? 0 : 1))
      .on('error', () => (left ? setTimeout(() => ask(left - 1), 250) : process.exit(1)));
    ask(40);"
}
SENTENCE="${2:-Write a one-page guide to how this town works, for a newcomer.}"

case "${1:-}" in
  build)
    docker build --file docker/run.Dockerfile --tag "$IMAGE" .
    ;;
  rehearse)
    docker run $SEALED $WALL --env FAKE_CLAUDE_MODE=ok "$IMAGE" node /work/engine/scripts/first-real-run.js
    ;;
  wall-rehearse)
    docker run $SEALED $WALL --env FAKE_CLAUDE_MODE=snoop --env HALLWARD_EXPECT_WALL=1 "$IMAGE" node /work/engine/scripts/first-real-project.js "$SENTENCE"
    ;;
  run)
    docker run $REAL $WALL "$IMAGE" node /work/engine/scripts/first-real-run.js
    ;;
  project-rehearse)
    docker run $SEALED $WALL --env FAKE_CLAUDE_MODE=project "$IMAGE" node /work/engine/scripts/first-real-project.js "$SENTENCE"
    ;;
  project)
    # Only after the owner has signed in, given the sentence, and said yes.
    if [ -z "${2:-}" ]; then echo "The project needs the owner's sentence: sh scripts/real-run-in-container.sh project \"<sentence>\"" >&2; exit 2; fi
    docker run $REAL $WALL "$IMAGE" node /work/engine/scripts/first-real-project.js "$2"
    ;;
  gate-rehearse)
    # No real key, no internet, no Claude. The closed network leads nowhere; the gatekeeper's
    # container sits only on it, with a pretend key and a stand-in for Anthropic inside it.
    trap gate_down EXIT
    docker network create --internal "$NET" >/dev/null
    docker run $GATE_BOX --name "$GATE" --network "$NET" --network-alias gatekeeper "$IMAGE" node /work/engine/scripts/gate-rehearsal.js >/dev/null
    gate_up
    docker run $SEALED_ON_A_NETWORK $WALL --network "$NET" --env FAKE_CLAUDE_MODE=reach --env HALLWARD_GATE=http://gatekeeper:8080 --env HALLWARD_EXPECT_GATE=1 "$IMAGE" node /work/engine/scripts/first-real-run.js
    docker stop "$GATE" >/dev/null
    ;;
  gate-own-rehearse)
    # The same rehearsal, with the run started as the project's own user (docs/adr/0035) instead
    # of the one ordinary user: the way an always-on town starts a run. No real key, no Claude.
    trap gate_down EXIT
    docker network create --internal "$NET" >/dev/null
    docker run $GATE_BOX --name "$GATE" --network "$NET" --network-alias gatekeeper "$IMAGE" node /work/engine/scripts/gate-rehearsal.js >/dev/null
    gate_up
    docker run $SEALED_ON_A_NETWORK $RIGHTS --network "$NET" --env FAKE_CLAUDE_MODE=reach --env HALLWARD_RUN_AS_FROM=20000 --env HALLWARD_GATE=http://gatekeeper:8080 --env HALLWARD_EXPECT_GATE=1 "$IMAGE" node /work/engine/scripts/first-real-run.js
    docker stop "$GATE" >/dev/null
    ;;
  projects-rehearse)
    # A user for each project (docs/adr/0035): three projects, each run a user of its own, played
    # by a stand-in that tries the exact names of the others' folders. No Claude, no network.
    docker run $SEALED $RIGHTS --env FAKE_CLAUDE_MODE=snoop --env HALLWARD_RUN_AS_FROM=20000 "$IMAGE" node /work/engine/scripts/projects-rehearsal.js
    ;;
  wake-rehearse)
    # Awake and dormant (docs/adr/0036), played by the stand-in program as another user. No Claude, no network.
    docker run $SEALED $WALL --env FAKE_CLAUDE_MODE=ok "$IMAGE" node /work/engine/scripts/wake-rehearsal.js
    ;;
  projects-as-one-user)
    # The same rehearsal the way it was before: one user for every run. It shows the fault on
    # purpose (a run reads another project's folder) and ends as failed.
    docker run $SEALED $WALL --env FAKE_CLAUDE_MODE=snoop "$IMAGE" node /work/engine/scripts/projects-rehearsal.js
    ;;
  key)
    # The owner's own act, in his own terminal. The key is asked for without being shown, and is
    # written into his volume, readable by the gatekeeper's user only.
    docker run --rm -it --network none --user 0 -v hallward-key:/key "$IMAGE" sh -c 'printf "Paste the key and press Enter (it is not shown): "; stty -echo; IFS= read -r k; stty echo; echo; umask 077; printf "%s
" "$k" > /key/anthropic; chown 1000:1000 /key /key/anthropic; chmod 500 /key; chmod 400 /key/anthropic; echo "The key is kept. Nothing was shown or sent."'
    ;;
  gate-run)
    # NOT TRIED YET: it needs the owner's paid key (sh scripts/real-run-in-container.sh key) and his yes.
    # The gatekeeper may reach the internet and holds the key; the run sits on the closed network
    # only, with no sign-in and no key of its own.
    trap gate_down EXIT
    docker network create --internal "$NET" >/dev/null
    docker run $GATE_BOX --name "$GATE" -v hallward-key:/key:ro --env GATEKEEPER_KEY_FILE=/key/anthropic "$IMAGE" node /work/engine/gatekeeper/gatekeeper.js >/dev/null
    docker network connect --alias gatekeeper "$NET" "$GATE"
    gate_up
    docker run --rm --read-only --tmpfs /tmp:exec --tmpfs /home/node:uid=1000,gid=1000 $WALL --network "$NET" --env HALLWARD_GATE=http://gatekeeper:8080 "$IMAGE" node /work/engine/scripts/first-real-run.js
    docker stop "$GATE" >/dev/null
    ;;
  gate-run-own)
    # NOT TRIED YET, and needs the same key and the same yes as gate-run. The same one real job,
    # started as the project's own user (docs/adr/0035): the way an always-on town starts a run.
    trap gate_down EXIT
    docker network create --internal "$NET" >/dev/null
    docker run $GATE_BOX --name "$GATE" -v hallward-key:/key:ro --env GATEKEEPER_KEY_FILE=/key/anthropic "$IMAGE" node /work/engine/gatekeeper/gatekeeper.js >/dev/null
    docker network connect --alias gatekeeper "$NET" "$GATE"
    gate_up
    docker run --rm --read-only --tmpfs /tmp:exec $RIGHTS --network "$NET" --env HALLWARD_RUN_AS_FROM=20000 --env HALLWARD_GATE=http://gatekeeper:8080 "$IMAGE" node /work/engine/scripts/first-real-run.js
    docker stop "$GATE" >/dev/null
    ;;
  *)
    echo "Usage: sh scripts/real-run-in-container.sh build | rehearse | wall-rehearse | run | project-rehearse | project \"<sentence>\" | gate-rehearse | gate-own-rehearse | projects-rehearse | projects-as-one-user | wake-rehearse | key | gate-run | gate-run-own" >&2
    exit 2
    ;;
esac
