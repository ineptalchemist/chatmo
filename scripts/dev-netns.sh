#!/usr/bin/env bash
# Run the yapchat dev environment inside a private network namespace.
#
# Why: a confidential OAuth client's client_id must be https with no port, so
# the dev server has to listen on 443, a privileged port. Instead of changing a
# host setting, this runs everything in a user+net namespace where the low-port
# sysctl is local to the namespace and disappears with the process.
#
# Requirements: unprivileged user namespaces (unshare -r works). No root.
# Usage: nix develop -c pnpm dev          (serves the app)
#        nix develop -c pnpm dev:seeded   (same as dev for now; seeding pending #16)
#        nix develop -c pnpm e2e          (runs the browser e2e)
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -z "${YAPCHAT_DEV_CERT_DIR:-}" ]; then
  echo "set YAPCHAT_DEV_CERT_DIR to the directory with dev.pem / dev-key.pem" >&2
  exit 1
fi

hosts_file=$(mktemp)
trap 'rm -f "$hosts_file"' EXIT
cat >"$hosts_file" <<'EOF'
127.0.0.1 yapchat.localtest.me localhost
::1 localhost
EOF

export HOSTS_FILE="$hosts_file"
exec unshare -rmn -- bash -c '
  set -euo pipefail
  mount --bind "$HOSTS_FILE" /etc/hosts
  sysctl -qw net.ipv4.ip_unprivileged_port_start=443
  ip link set lo up
  exec "$@"
' bash node scripts/dev.mjs "$@"
