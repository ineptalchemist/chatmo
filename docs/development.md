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

```sh
nix shell nixpkgs#nodejs_22 nixpkgs#pnpm nixpkgs#iproute2 \
          nixpkgs#playwright-driver.browsers nixpkgs#chromium --command \
  env YAPCHAT_DEV_CERT_DIR=~/.local/share/yapchat-dev-cert \
      YAPCHAT_DEV_CA=~/.local/share/mkcert/rootCA.pem \
      YAPCHAT_PDS_NODE=$(nix shell nixpkgs#nodejs_24 -c which node) \
      PLAYWRIGHT_BROWSERS_PATH=<nix store path of playwright browsers> \
      CHROMIUM_BIN=<nix store path of chromium> \
      bash scripts/dev-netns.sh            # add --e2e to run the browser test
```

`scripts/dev-netns.sh` sets up the namespace and runs `scripts/dev.mjs`, which
starts the local PDS+PLC fixture (`scripts/local-pds.mjs`) and the Astro dev
server, then optionally the Playwright flow (`scripts/e2e-signin.mjs`).

Notes:
- The PDS fixture needs Node >= 24 (`AsyncDisposableStack`); the app runs on 22.
  `YAPCHAT_PDS_NODE` picks the binary. `better-sqlite3`'s native binding is
  built for whichever Node last ran `pnpm rebuild better-sqlite3`.
- The local certificate comes from `mkcert`; the fixture trusts the CA through
  `NODE_EXTRA_CA_CERTS` (`YAPCHAT_DEV_CA`).
- The app needs `YAPCHAT_DEV_PLC_URL` (the fixture's PLC), `YAPCHAT_ORIGIN`, and
  `YAPCHAT_DEV_CERT_DIR`; `scripts/dev.mjs` wires the first two itself.
