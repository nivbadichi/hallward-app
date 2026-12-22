#!/usr/bin/env sh
# A STAND-IN FOR THE APP'S SHELL, for stage 1 only, until the real app shell exists (docs/adr/0037, 0038).
# The town it opens is a THROWAWAY COPY OF THE SAMPLE TOWN, made inside the container and gone when it ends.
# The link it prints HOLDS THE DOOR'S TOKEN for that throwaway town: it opens the design page in door mode.
# Do not paste it anywhere else; it is worth nothing once the container has ended.
#
# The page is not stored built: run  node app/design/build-arena.mjs  first.
# Usage, from the repository root, then open the link it prints (the design page must be served at
# that origin, as the local preview serves app/design at http://127.0.0.1:8771):
#   sh scripts/open-town-here.sh
# Settings:
#   HALLWARD_PAGE_ORIGIN   the one origin of the page that may use the door (default http://127.0.0.1:8771)
#   HALLWARD_DOOR_PORT     the port on this computer the door is reached at (default 4790)
# Stop it with Ctrl+C, or from another terminal: docker stop hallward-door-here
#
# What it does:
# - builds a small image with the engine and the door (docker/door-here.Dockerfile; nothing is fetched
#   but the pinned Node base image the other images use, and no Claude is in it);
# - inside the container only: copies engine/sample-town to /tmp, opens it and gives it money with the
#   engine's own commands (the town 20, the town hall 4, Douglas 2, as the door's tests do), so the
#   lead's job is done by the stand-in instead of waiting; the stand-in spends nothing real;
# - starts the door there. Inside the container it must listen beyond the container's own loopback
#   (0.0.0.0, with --beyond-this-computer), or the published port could not reach it. The port is
#   published to 127.0.0.1 of THIS computer ONLY, so no other computer can knock. The door allows
#   exactly one page origin;
# - waits for the door's token file and prints the link to open, with the door's address and token in
#   the fragment (the page reads it once, removes it from the address bar and keeps the token in memory).
# Nothing of this computer is mounted in. The container cannot run with no network at all, because a
# published port needs one: it sits on Docker's default network, so it COULD reach out to other hosts,
# though nothing in it does (the engine runs only its stand-in, and the door only answers). The engine
# and the door are never run directly on Windows.
# The image hallward-door-here:local stays on this computer after the container ends; remove it by
# hand with: docker image rm hallward-door-here:local
set -eu

IMAGE="hallward-door-here:local"
NAME="hallward-door-here"
ORIGIN="${HALLWARD_PAGE_ORIGIN:-http://127.0.0.1:8771}"
PORT="${HALLWARD_DOOR_PORT:-4790}"
export MSYS_NO_PATHCONV=1

case "$ORIGIN" in
  http://127.0.0.1:*|http://localhost:*|http://\[::1\]:*) ;;
  *) echo "HALLWARD_PAGE_ORIGIN must be a page on this computer, such as http://127.0.0.1:8771." >&2; exit 2 ;;
esac
case "$PORT" in
  ''|*[!0-9]*) echo "HALLWARD_DOOR_PORT is a whole number, such as 4790." >&2; exit 2 ;;
esac
if docker ps --quiet --filter "name=^${NAME}$" | grep -q .; then
  echo "A door from this script is already open. Stop it first: docker stop ${NAME}" >&2
  exit 1
fi

docker build --file docker/door-here.Dockerfile --tag "$IMAGE" .

# Runs inside the container, as its ordinary user. Everything it makes is in /tmp, a tmpfs.
INSIDE='
set -eu
T=/tmp/here/town; D=/tmp/here/data; O=/tmp/here/agent-files
mkdir -p /tmp/here
cp -r /work/engine/sample-town "$T"
H="node /work/engine/bin/hallward.js"
$H budget "$T" town 20 --data "$D" --out "$O" >/dev/null
$H budget "$T" district town-hall 4 --data "$D" --out "$O" >/dev/null
$H budget "$T" agent douglas 2 --data "$D" --out "$O" >/dev/null
$H open "$T" --data "$D" --out "$O" >/dev/null
echo "A throwaway copy of the sample town is open, with money, inside the container."
node /work/door/bin/door.js "$T" --data "$D" --host 0.0.0.0 --beyond-this-computer --allow-origin "$PAGE_ORIGIN" &
DOOR=$!
trap "kill -TERM $DOOR 2>/dev/null || true; wait $DOOR 2>/dev/null || true; exit 0" INT TERM
n=0
while [ ! -s "$D/door-token" ]; do
  if ! kill -0 "$DOOR" 2>/dev/null; then wait "$DOOR" || true; echo "The door did not open." >&2; exit 1; fi
  n=$((n + 1))
  if [ "$n" -gt 150 ]; then echo "The door did not write its token within 15 seconds." >&2; kill -TERM "$DOOR" 2>/dev/null || true; exit 1; fi
  sleep 0.1
done
echo
echo "The door listens. On this computer it is at http://127.0.0.1:$HOST_PORT, for the page at $PAGE_ORIGIN only."
echo "Open this link (it holds the token of this throwaway town):"
echo "  $PAGE_ORIGIN/first-page.html#door=http://127.0.0.1:$HOST_PORT&token=$(cat "$D/door-token")"
echo "Stop it with Ctrl+C, or: docker stop '"$NAME"'"
echo
wait "$DOOR"
'

# --init passes Ctrl+C to the script inside, which closes the door; --rm leaves nothing behind.
exec docker run --rm --init --name hallward-door-here --read-only --tmpfs /tmp:uid=1000,gid=1000 --tmpfs /home/node:uid=1000,gid=1000 --cap-drop ALL --security-opt no-new-privileges --publish "127.0.0.1:${PORT}:4790" --env "PAGE_ORIGIN=${ORIGIN}" --env "HOST_PORT=${PORT}" hallward-door-here:local sh -c "$INSIDE"
