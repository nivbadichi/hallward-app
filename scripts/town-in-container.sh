#!/usr/bin/env sh
# The engine's own command, run in a container on a town's lasting data (docs/adr/0029).
# The engine's command is never run directly on Windows; this is how the owner's commands that
# only read and write the town's memory are run instead.
#
# Usage, from the repository root:
#   sh scripts/town-in-container.sh <folder to read from> <engine command and its words...>
# Example: look at what a list would bring in from an older memory, then bring it in:
#   sh scripts/town-in-container.sh /path/to/folder seed-look /work/engine/sample-town --from /in/list.json --source /in/memory
#   sh scripts/town-in-container.sh /path/to/folder seed      /work/engine/sample-town --from /in/list.json --source /in/memory
#   sh scripts/town-in-container.sh /path/to/folder notes     /work/engine/sample-town --search "<words>"
#
# - The town's data lives in a volume of its own on this computer, hallward-town-data, in no image
#   and in no repository. Nothing else is kept after the command ends.
# - The folder you name is mounted at /in, read-only: the engine can read it and cannot change it.
# - No network. No Claude is started: this script is for the memory commands, not for runs.
set -eu

IMAGE="hallward-run:local"
export MSYS_NO_PATHCONV=1

if [ "$#" -lt 2 ]; then
  echo "Usage: sh scripts/town-in-container.sh <folder to read from> <engine command and its words...>" >&2
  exit 2
fi
IN="$1"
shift
case "$1" in
  start|work) echo "This script starts no job: use scripts/real-run-in-container.sh for a real run." >&2; exit 2 ;;
esac

docker run --rm --network none --read-only --tmpfs /tmp:exec,uid=1000,gid=1000 --tmpfs /home/node:uid=1000,gid=1000 \
  --cap-drop ALL --security-opt no-new-privileges \
  -v hallward-town-data:/data -v "$IN:/in:ro" --env HALLWARD_DATA=/data \
  "$IMAGE" node /work/engine/bin/hallward.js "$@"
