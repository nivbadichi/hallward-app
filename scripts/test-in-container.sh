#!/usr/bin/env sh
# Run HallWard's tests inside the sealed workbench container.
# Usage, from the repository root:  sh scripts/test-in-container.sh
# The tests are never run directly on Windows: one of them starts a program in a way
# that opens a code file in the editor there (docs/adr/0005-tests-run-in-a-sealed-container.md).
set -eu

IMAGE="hallward-workbench:local"

docker build --file docker/test.Dockerfile --tag "$IMAGE" .

# Git Bash on Windows rewrites paths such as /tmp into Windows paths; this turns that off.
# It does nothing on Linux or macOS.
export MSYS_NO_PATHCONV=1

# No network, nothing of this computer mounted in, an ordinary user, nothing kept afterwards.
docker run --rm --network none --read-only --tmpfs /tmp:exec,uid=1000,gid=1000 --tmpfs /home/node:uid=1000,gid=1000 --cap-drop ALL --security-opt no-new-privileges "$IMAGE"
