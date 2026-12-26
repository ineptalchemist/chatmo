#!/usr/bin/env bash
# Run the chatmo dev environment inside a private network namespace.
#
# Why: a confidential OAuth client's client_id must be https with no port, so
# the dev server has to listen on 443, a privileged port. Instead of changing a
# host setting, this runs everything in a user+net namespace where the low-port
# sysctl is local to the namespace and disappears with the process.
#
# Requirements: unprivileged user namespaces (unshare -r works). No root.
# Usage: nix develop -c pnpm dev          (serves the app)
#        nix develop -c pnpm dev:seeded   (seeds then serves the app)
#        nix develop -c pnpm e2e          (runs the Playwright e2e in the netns)
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -z "${CHATMO_DEV_CERT_DIR:-}" ]; then
  echo "set CHATMO_DEV_CERT_DIR to the directory with dev.pem / dev-key.pem" >&2
  exit 1
fi

hosts_file=$(mktemp)
trap 'rm -f "$hosts_file"' EXIT
cat >"$hosts_file" <<'EOF'
127.0.0.1 chatmo.localtest.me localhost
::1 localhost
EOF

export HOSTS_FILE="$hosts_file"

# #154's performance harness owns its local PDS lifecycle, so this branch only
# supplies the low-port/hosts namespace before the runner starts its fixture.
if [ "${1:-}" = "--perf" ]; then
  shift
  unset CHATMO_DATA
  exec unshare -rmn -- bash -c '
    set -euo pipefail
    mount --bind "$HOSTS_FILE" /etc/hosts
    sysctl -qw net.ipv4.ip_unprivileged_port_start=443
    ip link set lo up
    export CHATMO_PERF_IN_NETNS=1
    exec node scripts/perf-web.mjs "$@"
  ' bash "$@"
fi

# The Playwright runner must itself run inside the namespace: its globalSetup
# starts the PDS fixture, its webServer starts astro on port 443, and the
# browser resolves https://chatmo.localtest.me there.
if [ "${1:-}" = "--e2e" ]; then
  shift
  # e2e always runs the real PDS fixture, never fixture-only fake mode.
  unset CHATMO_DATA
  exec unshare -rmn -- bash -c '
    set -euo pipefail
    mount --bind "$HOSTS_FILE" /etc/hosts
    sysctl -qw net.ipv4.ip_unprivileged_port_start=443
    ip link set lo up
    exec "$@"
  ' bash pnpm exec playwright test "$@"
fi

exec unshare -rmn -- bash -c '
  set -euo pipefail
  mount --bind "$HOSTS_FILE" /etc/hosts
  sysctl -qw net.ipv4.ip_unprivileged_port_start=443
  ip link set lo up
  exec "$@"
' bash node scripts/dev.mjs "$@"
