#!/usr/bin/env sh
# Known vulnerabilities and licences in the libraries (OSV-Scanner), from the lock files.
# Usage, from the repository root:  sh scripts/scan-osv.sh
# One advisory is accepted on purpose, the same one the app shell's CI check accepts
# (app/shell/check-advisories.mjs): see osv-scanner.toml.
set -eu
exec osv-scanner scan source --config osv-scanner.toml -r .
