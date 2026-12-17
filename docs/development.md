# Development

Status: current

## The port problem

A confidential OAuth client's `client_id` must be an `https:` URL with no port,
so the dev server listens on 443 - a privileged port. Rather than changing a
host-wide setting, yapchat runs its dev environment inside a private network
namespace (`scripts/dev-netns.sh`):

- `unshare -rmn` gives a user + mount + network namespace (no root needed);
- inside it, `/etc/hosts` is overridden (so `yapchat.localtest.me` resolves to
  127.0.0.1), loopback is brought up, and `net.ipv4.ip_unprivileged_port_start`
  is lowered to 443 - all local to the namespace, gone when it exits.

## Running it

The environment is a Nix flake devShell on Node 24 (`flake.nix`): Node 24, pnpm,
mkcert, iproute2 and chromium (plus a C toolchain and Python for `node-gyp`).
The shell exports `CHROMIUM_BIN`, `PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS`,
`YAPCHAT_DEV_CERT_DIR` and `YAPCHAT_DEV_CA`; nothing else needs to be set by hand.

```sh
nix develop                     # Node 24, pnpm, mkcert, chromium, iproute2
pnpm install                    # builds better-sqlite3 for Node 24
scripts/dev-netns.sh            # add --e2e to run the browser test
```

Each command can also be run non-interactively with `nix develop -c ...`, e.g.
`nix develop -c scripts/dev-netns.sh --e2e`.

`scripts/dev-netns.sh` sets up the namespace and runs `scripts/dev.mjs`, which
starts the local PDS+PLC fixture (`scripts/local-pds.mjs`) and the Astro dev
server, then optionally the Playwright flow (`scripts/e2e-signin.mjs`).

Notes:
- Everything runs on Node 24 (the PDS fixture needs >= 24 for
  `AsyncDisposableStack`), so `scripts/dev.mjs` starts the fixture with its own
  `process.execPath`; `YAPCHAT_PDS_NODE` can still override that binary.
  `better-sqlite3`'s native binding is built for the Node that ran `pnpm install`.
- The local certificate comes from `mkcert`; the fixture trusts the CA through
  `NODE_EXTRA_CA_CERTS` (`YAPCHAT_DEV_CA`).
- The app needs `YAPCHAT_DEV_PLC_URL` (the fixture's PLC), `YAPCHAT_ORIGIN`, and
  `YAPCHAT_DEV_CERT_DIR`; `scripts/dev.mjs` wires the first two itself.
