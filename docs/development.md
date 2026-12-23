# Development

Status: current

## The port problem

A confidential OAuth client's `client_id` must be an `https:` URL with no port,
so the dev server listens on 443 - a privileged port. Rather than changing a
host-wide setting, chatmo runs its dev environment inside a private network
namespace (`scripts/dev-netns.sh`):

- `unshare -rmn` gives a user + mount + network namespace (no root needed);
- inside it, `/etc/hosts` is overridden (so `chatmo.localtest.me` resolves to
  127.0.0.1), loopback is brought up, and `net.ipv4.ip_unprivileged_port_start`
  is lowered to 443 - all local to the namespace, gone when it exits.

## Running it

The environment is a Nix flake devShell on Node 24 (`flake.nix`): Node 24, pnpm,
mkcert, iproute2 and chromium (plus a C toolchain and Python). The shell exports
everything the dev environment needs; nothing else has to be set by hand.

```sh
nix develop                     # Node 24, pnpm, mkcert, chromium, iproute2
pnpm install                    # install dependencies
pnpm dev                        # serve the app in the private netns
pnpm dev:seeded                 # seed the space (alice, bob, carol, dave) then serve
pnpm e2e                        # run the Playwright browser flow in the netns
pnpm check                      # astro check (types + templates)
pnpm test                       # unit + protocol + node tests
pnpm test:unit                  # vitest unit tests (src/**/*.unit.test.ts)
pnpm test:protocol              # in-process dev-env PDS protocol tests (test/protocol/)
pnpm test:node                  # node:test suites (lexicons + payload)
pnpm test:lex                   # lexicon validation/type tests only
```

First run only: create the local CA and certificate with `mkcert` (the devShell
exports `CHATMO_DEV_CERT_DIR` = `~/.local/share/chatmo-dev-cert` and
`CHATMO_DEV_CA` = `~/.local/share/mkcert/rootCA.pem`):

```sh
mkcert -install
mkdir -p ~/.local/share/chatmo-dev-cert
mkcert -cert-file ~/.local/share/chatmo-dev-cert/dev.pem \
  -key-file ~/.local/share/chatmo-dev-cert/dev-key.pem \
  chatmo.localtest.me localhost 127.0.0.1 ::1
```

Any of these can also be run non-interactively with `nix develop -c ...`, e.g.
`nix develop -c pnpm e2e` or `nix develop -c pnpm check`.

`scripts/dev-netns.sh` sets up the private namespace and runs either the dev
server or the tests inside it. `pnpm dev` / `pnpm dev:seeded` run
`scripts/dev.mjs`, which starts the local PDS+PLC fixture (`scripts/local-pds.mjs`)
and the Astro dev server; with `--seeded` it first runs `scripts/seed.mjs`.
`pnpm e2e` runs the Playwright runner (`playwright.config.ts`, `e2e/*.spec.ts`)
inside the same namespace: its global setup starts the PDS fixture and seed, its
webServer starts Astro on 443, and Chromium comes from `CHROMIUM_BIN`. A failure
leaves a trace under `test-results/` (ignored).

With `--seeded` (`pnpm dev:seeded`), `scripts/dev.mjs` runs `scripts/seed.mjs`
against the fresh in-memory fixture before starting the app (D17 seed): alice,
bob, carol and dave each get their own personal `space.chatmo.community` space
and profile, with accepted mutual pairs alice-bob, alice-carol and bob-carol
(spoken in both directions as space memberships, `role: friend` roster records
and profile copies, plus `friend_invite` rows in the app database). Bob and
Carol each have one active story in their own space and three seeded comments
sit on those stories. Dave has no mutuals and no stories, and the fake fixtures
give him one incoming pending invite. Fixture accounts are alice, bob, carol
and dave (`*.test`, password `hunter2hunter2`). Because the PDS is in-memory,
every `pnpm dev:seeded` start reseeds from scratch with the same content (fixed
timestamps, texts and TID rkeys).

Notes:
- Everything runs on Node 24 (the PDS fixture needs >= 24 for
  `AsyncDisposableStack`), so `scripts/dev.mjs` starts the fixture with its own
  `process.execPath`; `CHATMO_PDS_NODE` can still override that binary. The app
  database uses the built-in `node:sqlite` module, so there is no native
  database build step.
- The local certificate comes from `mkcert`; the fixture trusts the CA through
  `NODE_EXTRA_CA_CERTS` and the e2e raw HTTPS helper verifies it with
  `CHATMO_DEV_CA` instead of disabling certificate validation.
- The app needs `CHATMO_DEV_PLC_URL`, `CHATMO_ORIGIN`, and
  `CHATMO_DEV_CERT_DIR`; the devShell and `scripts/dev.mjs` wire these
  themselves.

## State on disk

App sessions, OAuth state/sessions, friend invitations and queued membership
changes persist in SQLite through the built-in `node:sqlite` module
(`src/server/db.ts`): `data/chatmo.sqlite` by default, with
`CHATMO_DATA_DIR` overriding the directory. The database is opened
lazily - fake mode and routes that never touch auth leave no file behind - and
is created 0600 with WAL. `src/server/session.ts` maps the browser's opaque
`sid` cookie to a DID through a SHA-256 session id stored in the database; the
cookie never carries a DID, and the browser sees no credential. The friend
tables (`src/server/friends.ts`) are `friend_invite` (the pending/accepted
invitation rows; an accepted row is the authoritative mutual edge) and
`pending_membership` (desired-state add/remove entries per owner+friend that
the app retries when the owner's session is next available).

## Fake data mode

Pages depend on the `SpaceView` interface (`src/server/space-view.ts`). With
`CHATMO_DATA=fake` in development, the selector returns an in-memory view
seeded from `fixtures/*.json` (`src/server/fake-space.ts`) instead of the
PDS-backed one, so UI work needs no OAuth session or space data (dev still
boots the fixture). In fake mode there is no OAuth login: the viewer is always
the fixture viewer from `fixtures/space.json`, and any `sid` cookie value is
ignored (the cookie never selects or carries a DID). The personal-space fake view covers friends and comments too -
`fixtures/friends.json` holds the fixture viewer's friends, incoming and
outgoing invites, and `fixtures/comments.json` the comments on the fixture
stories. Story images come from `src/server/fake-blobs.ts` -
deterministic PNG bytes with real CIDv1 raw sha256 CIDs, served through the
same `/media/[repo]/[cid]` route as real blobs. Fixture stories and comments
in `fixtures/stories.json` / `fixtures/comments.json` use dev-only relative
timing fields (`createdMinutesAgo`, `expiresInMinutes`, and a comment's
`createdMinutesAgo`) resolved once by `fake-space.ts` at load against the
process clock, so the demo always opens with active stories at varied
remaining times and recent comments instead of hard-coded dates. Posts and
stories made through the pages live only in memory for that dev server process.
The branch is gated on `import.meta.env.DEV`, so production builds drop it.

Run it by exporting the variable in the shell - `CHATMO_DATA=fake pnpm dev`
(Astro's dev server does not load `.env` into `process.env`).

## Production vs development configuration

"Development" is explicit: `astro dev` (`import.meta.env.DEV`) or the local
PDS/PLC fixture (`CHATMO_DEV_PLC_URL` set). A built server started with
`pnpm start` (or `node dist/server/entry.mjs`) without the fixture is
production:

- `CHATMO_ORIGIN` is required and must be an `https` origin with no port, path,
  query or credentials (for example `https://chatmo.example`).
- `CHATMO_CLIENT_KEY` is required and must be a valid ES256 private JWK. Any
  `kid` or `alg` field must match `chatmo-client-key-1` / `ES256`. Production
  never reads or generates `.dev-keys/client-key.json`.
- `pnpm start` runs `scripts/start.mjs`, which validates the config before the
  server listens and exits 1 with a clear message (printing no key material) if
  it is invalid. Starting `node dist/server/entry.mjs` directly skips that
  up-front preflight; the same validation runs when config is first read, so
  prefer `pnpm start` for a fail-fast boot.
- Development (`astro dev`, `pnpm dev`, `pnpm e2e`, the cloudflared smoke run)
  keeps the dev default origin and may generate/read `.dev-keys/client-key.json`.

## Upgrading a checkout from before the rename

A development signing key generated before the chatmo rename carries the old
key id and is rejected when loaded (with a `kid` message, at preflight time
under `pnpm start`). Delete `.dev-keys/client-key.json`; the next start
generates a new one.
