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
The shell exports everything the dev environment needs; nothing else has to be
set by hand.

```sh
nix develop                     # Node 24, pnpm, mkcert, chromium, iproute2
pnpm install                    # builds better-sqlite3 for Node 24
pnpm dev                        # serve the app in the private netns
pnpm dev:seeded                 # same as dev for now (seed script is #16)
pnpm e2e                        # run the browser sign-in/posting flow
pnpm check                      # astro check (types + templates)
pnpm test:lex                   # lexicon validation/type tests
```

Any of these can also be run non-interactively with `nix develop -c ...`, e.g.
`nix develop -c pnpm e2e` or `nix develop -c pnpm check`.

`scripts/dev-netns.sh` sets up the namespace and runs `scripts/dev.mjs`, which
starts the local PDS+PLC fixture (`scripts/local-pds.mjs`) and the Astro dev
server; with `--e2e` (used by `pnpm e2e`) it also runs the Playwright flow
(`scripts/e2e-signin.mjs`) and exits with its status.

Notes:
- Everything runs on Node 24 (the PDS fixture needs >= 24 for
  `AsyncDisposableStack`), so `scripts/dev.mjs` starts the fixture with its own
  `process.execPath`; `YAPCHAT_PDS_NODE` can still override that binary.
  `better-sqlite3`'s native binding is built for the Node that ran `pnpm install`.
- The local certificate comes from `mkcert`; the fixture trusts the CA through
  `NODE_EXTRA_CA_CERTS`.
- The app needs `YAPCHAT_DEV_PLC_URL`, `YAPCHAT_ORIGIN`, and
  `YAPCHAT_DEV_CERT_DIR`; the devShell and `scripts/dev.mjs` wire these
  themselves.

## Fake data mode

Pages depend on the `SpaceView` interface (`src/server/space-view.ts`). With
`YAPCHAT_DATA=fake` in development, the selector returns an in-memory view
seeded from `fixtures/*.json` (`src/server/fake-space.ts`) instead of the
PDS-backed one, so UI work needs no OAuth or PDS. In fake mode a missing `did`
cookie is treated as the fixture viewer from `fixtures/space.json`; posts and
stories made through the pages live only in memory for that dev server process.
The branch is gated on `import.meta.env.DEV`, so production builds drop it.

Run it by exporting the variable in the shell - `YAPCHAT_DATA=fake pnpm dev`
(Astro's dev server does not load `.env` into `process.env`).
