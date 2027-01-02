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
pnpm dev:preview                # fake-mode previews on http://127.0.0.1:4321 (no netns)
pnpm e2e                        # run the Playwright browser flow in the netns
pnpm check                      # astro check (types + templates)
pnpm test                       # unit + protocol + node tests
pnpm test:unit                  # vitest unit tests (src/**/*.unit.test.ts)
pnpm test:protocol              # in-process dev-env PDS protocol tests (test/protocol/)
pnpm test:node                  # node:test suites (lexicons, payload, cf-assets, Worker)
pnpm test:lex                   # lexicon validation/type tests only
pnpm design:check               # design manifest, baselines, preview screens, specs and tokens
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
leaves a trace under `test-results/` (ignored). The fixture PDS also serves the
repo's `lexicons/space/chatmo/` schemas from a local `lex-authority.test`
account (`lexicon.didAuthority`), so OAuth tokens expand bare
`space:space.chatmo.community` read/manage grants offline inside the netns
without DNS or network access.

With `--seeded` (`pnpm dev:seeded`), `scripts/dev.mjs` runs `scripts/seed.mjs`
against the fresh in-memory fixture before starting the app (D17 seed): alice,
bob, carol and dave each get their own personal `space.chatmo.community` space
and profile, with accepted mutual pairs alice-bob, alice-carol and bob-carol
(spoken in both directions as space memberships, `role: friend` roster records
and profile copies; the PDS roster halves are the only friendship authority). Bob and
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

The on-demand responsiveness harness uses the same dev-shell and fixture rules:
`pnpm perf:web --mode fake --samples 3` runs without the namespace or PDS,
`local` re-enters `scripts/dev-netns.sh --perf` and owns a seeded PDS/BFF pair,
and `live` only navigates with saved account A state and reports a clean SKIP
without it. Results under the ignored `test-results/perf/` directory are
sanitized; do not treat fake timings as evidence about a PDS. No timing value
is a CI gate. Full report fields and privacy guarantees are in
[testing.md](testing.md#web-responsiveness-measurement).

## Test harness: fixture tier and live tier

The deterministic **fixture tier** is what CI runs: `pnpm test` (unit,
protocol, node) and `pnpm e2e` (Playwright against the seeded local PDS
fixture). The two-account flows live there: invite/accept through the
rendezvous (the invitee writes its own half; the inviter applies its own half
on next signed-in sync), mutual stories in both feeds, comments through the
story owner's space, decline/cancel status transitions, grace-based unfriend
cleanup, non-mutual media denial, and the HTTP surface checks
(security headers, anonymous redirects/401, body cap 413, styled 404,
origin-based auth redirects, production `/dev/*` gate). The mobile-native
responsive/touch matrix is in the same tier (`e2e/0*-*.spec.ts`,
`e2e/1*-*.spec.ts`, `src/styles/mobile-polish.unit.test.ts`); its verified sizes, breakpoint
audit and remaining real-device checks are recorded in
[plan/2026-12-24-mobile-polish-verification.md](../plan/2026-12-24-mobile-polish-verification.md).

The **live tier** runs on demand against a real origin or a local production
build, never in CI:

```sh
nix develop -c pnpm live:check                  # public + read-only signed-in checks
nix develop -c pnpm live:check --mutating       # write scenarios (explicit opt-in)
nix develop -c pnpm live:state A                # capture saved browser state once
nix develop -c pnpm live:state B
```

`CHATMO_LIVE_ORIGIN` selects the expected origin (default
`https://chatmo.space`); `CHATMO_LIVE_BASE_URL` overrides only the HTTP fetch
target for a local production build. Account scenarios reuse Playwright
`storageState` files at `CHATMO_LIVE_STATE_A` / `CHATMO_LIVE_STATE_B` (default
`${XDG_CONFIG_HOME:-~/.config}/chatmo/live-state-a.json` and `-b.json`, mode
0600, outside the repo). `pnpm live:state A|B` opens Chromium for one OAuth
consent and saves that file. Account B's handle or DID for the mutating invite
is `CHATMO_LIVE_ACCOUNT_B` (or `--invite-b`). Missing states produce SKIP rows;
`--mutating` requires both states and the B identifier. Mutating runs write two
24h stories and one comment record to the test accounts' spaces and remove the
friendship/memberships; the script never prints tokens, cookies or state
values. Details, the full check list and verification notes are in
[plan/2026-12-23-test-harness.md](../plan/2026-12-23-test-harness.md).

## Native Android package

The Android app lives in `native/` as its own pnpm package (`native/package.json`
and `native/pnpm-lock.yaml`; the root web install and lockfile are untouched).
The package scripts and source live in `native/`; see
[`native/README.md`](../native/README.md). The repo's devShell supplies Node 24
and pnpm; Android builds use the pinned flake at
`/home/user/Projects/android-env` (JDK 21, SDK 37, emulator) and the project's
Gradle wrapper 9.8.2.

```sh
nix develop -c bash -lc 'cd native && pnpm install --frozen-lockfile'
nix develop -c bash -lc 'cd native && pnpm test'          # 44 Vitest tests
nix develop -c bash -lc 'cd native && pnpm build'         # tsc --noEmit + vite build
nix develop -c bash -lc 'cd native && pnpm sync'          # cap sync android (after build)
nix develop -c bash -lc 'cd native && pnpm audit --prod'
nix develop /home/user/Projects/android-env -c bash -lc \
  'cd native/android && ./gradlew assembleDebug'
nix develop /home/user/Projects/android-env -c bash -lc \
  'cd native/android && ./gradlew assembleRelease'       # unsigned unless release env vars set
```

The debug APK lands at
`native/android/app/build/outputs/apk/debug/app-debug.apk`; an unsigned release
APK lands at `native/android/app/build/outputs/apk/release/app-release-unsigned.apk`.
For the API 37 emulator, start `android-emulator` from the `android-env` shell
in another terminal, then `adb install -r` the APK and launch
`space.chatmo/.MainActivity`; stop it with `adb emu kill`. The app reads the
OAuth client metadata URL from the screen or the build-time
`VITE_CHATMO_CLIENT_METADATA_URL`; the web app publishes the production
metadata at `/native/client-metadata.json` (and the https hand-off at
`/native/callback`), both derived from `CHATMO_ORIGIN`. The DoH endpoint
defaults to Cloudflare and can be overridden with `VITE_CHATMO_DOH_ENDPOINT`.

Server-side native env vars: `CHATMO_ANDROID_SIGNING_SHA256` (comma-separated
release signing certificate SHA-256 fingerprints, colon or no-colon; unset
serves the valid empty placeholder `[]` at `/.well-known/assetlinks.json`; see
[docs/native.md](native.md) for the keystore/App Links steps). Android release
builds read `CHATMO_RELEASE_KEYSTORE`, `CHATMO_RELEASE_KEYSTORE_PASSWORD`,
`CHATMO_RELEASE_KEY_ALIAS` and `CHATMO_RELEASE_KEY_PASSWORD` at build time;
when any is missing the release build stays unsigned without failing. Never
commit a signing keystore, passwords, fingerprints, `local.properties` or
secrets; build outputs, `.gradle`, `.kotlin` and synced web assets are ignored
by `native/.gitignore`.

## State on disk

App sessions and OAuth state/sessions persist in SQLite through the built-in
`node:sqlite` module (`src/server/db.ts`): `data/chatmo.sqlite` by default,
with `CHATMO_DATA_DIR` overriding the directory. The database is opened
lazily - fake mode and routes that never touch auth leave no file behind - and
is created 0600 with WAL. `src/server/session.ts` maps the browser's opaque
`sid` cookie to a DID through a SHA-256 session id stored in the database; the
cookie never carries a DID, and the browser sees no credential. Friend state is
PDS-backed: `friend_local_state` (`src/server/friend-local-state.ts`) holds
only ephemeral per-viewer cleanup observations (previously verified, denial
syncs/grace, accepted pending-half expiry, legacy migration marker), and
`data/chatmo-rendezvous.sqlite` holds ephemeral invites plus rate/cooldown
rows. Legacy `friend_invite`/`pending_membership` tables (`legacy-friends.ts`)
are read-only migration input when present; new code never writes them and
they drop after the production drain check.

## Fake data mode

Pages depend on the `SpaceView` interface (`src/server/space-view.ts`). With
`CHATMO_DATA=fake` in development, the selector returns an in-memory view
seeded from `fixtures/*.json` (`src/server/fake-space.ts`) instead of the
PDS-backed one, so UI work needs no OAuth session or space data (dev still
boots the fixture). In fake mode there is no OAuth login: the viewer is always
the fixture viewer from `fixtures/space.json`, and any `sid` cookie value is
ignored (the cookie never selects or carries a DID). The personal-space fake view covers friends and comments too -
`fixtures/friends.json` holds the fixture viewer's friends, incoming and
outgoing invites, `fixtures/comments.json` the comments on the fixture
stories, and `fixtures/messages.json` the demo D39 direct-message thread
between Bob (the viewer) and Alice as two per-author outboxes keyed by the
deterministic pair key. `fixtures/homes.json` holds one sample D42 home for
Alice (none for the viewer or Carol). Story images come from
`src/server/fake-blobs.ts` -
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

## Live design previews

`pnpm dev:preview` (`scripts/dev-preview.mjs`) serves the app in fake data mode
on `http://127.0.0.1:4321` outside the private netns, with
`CHATMO_DEV_CERT_DIR`/`CHATMO_DEV_CA` unset and no PDS fixture or OAuth login.
It runs `astro dev --host 127.0.0.1 --port 4321 --ignore-lock`, so it can run
next to a `pnpm dev` demo server (port 443 in its namespace, or 4322).

```sh
pnpm dev:preview
```

Open in a host browser:

- `http://127.0.0.1:4321/dev` - index of every `/dev/*` preview and its screens
- `http://127.0.0.1:4321/dev/primitives` - live D45 token/knob specimen plus
  the shared D46 handles and classes used by live `/stories`, `/messages` and
  `/profile`
- `http://127.0.0.1:4321/dev/design` - design contact sheet: every committed
  baseline in `design/manifest.json` grouped by surface
- `http://127.0.0.1:4321/dev/stories?screen=mobile-rail`
- `http://127.0.0.1:4321/dev/messages?screen=desktop-thread`
- `http://127.0.0.1:4321/dev/gallery`
- `http://127.0.0.1:4321/dev/profile`
- `http://127.0.0.1:4321/profile` - the fake-data profile hub

The `/dev/design` contact sheet groups every entry of
[`design/manifest.json`](../design/manifest.json), the index of the committed
screenshot baseline states, and shows its baseline thumbnail, viewport/theme,
live preview route, spec anchor link and e2e test (plus `designRef` where the
docs name a real `chatmo-design` export). Each entry has `id`, `surface`,
`title`, `route` (`/dev/<surface>?screen=<key>`), `viewport` (`390×844` or
`1440×900`), `theme` (`light` or `dark`), `baseline`
(`e2e/__screenshots__/<file>.png`), `spec` (`docs/...#<anchor>`), `test`
(`{ file, title }`) and optional `designRef`. The contact sheet reads the
manifest and baseline PNGs from the repo at request time; the thumbnails are
served by the dev-only `/dev/design-baseline/<file>.png` route (an allowlist of
manifest baselines over `e2e/__screenshots__`), so no baseline copies are
emitted into the production build.

`pnpm design:check` (`scripts/check-design-manifest.mjs`) validates the
manifest: every committed `e2e/__screenshots__/*.png` is listed and present,
each route's `src/pages/dev/<surface>.astro` declares the `screen` key, the e2e
spec contains `toHaveScreenshot('<baseline file>')` and the test title, the
spec markdown file and heading anchor resolve, ids/baselines are unique,
viewports/themes are valid, and `src/styles/tokens.css` matches
`design/tokens.json` (the `node scripts/build-tokens.mjs --check` comparison).

`/dev/*` is blocked in production builds, and fake mode only works under
`astro dev`; both themes follow `prefers-color-scheme`. The `/dev` preview
pages do not use `Base.astro` (they render their own deterministic frames), so
they do not mount the D41 `<ClientRouter />`; the real app routes do, and
`CHATMO_DATA=fake pnpm dev` serves them with the same router/guardrail
contract as the PDS fixture. When touching navigation, scripts or inner
scrollers in a slice (D41), run the click-driven e2e flows as well as `pnpm
check`/`pnpm test`: script init moves to idempotent per-root setup on
`astro:page-load` with once-guarded per-window document/window listeners
(`data-composer-ready`/`data-enhanced` guards; the carousel uses an
`AbortController` signal per root to tear down listeners after a swap),
persisted-dock triggers resolve their current `.story-composer` root at event
time via `data-composer-target`, forms with fragment redirects carry
`data-astro-reload`, and inner scroll flushes on `astro:before-swap` and
restores from `sessionStorage` on `astro:page-load` (`.rail-track`
`scrollLeft` included; `.expanded-track` stays hash-driven)

## Production vs development configuration

"Development" is explicit: `astro dev` (`import.meta.env.DEV`). The local
PDS/PLC fixture flag (`CHATMO_DEV_PLC_URL` set) is honored only in a
development build. `pnpm start` rejects it in the up-front preflight; a built
server started directly with `node dist/server/entry.mjs` skips that preflight
but `loadConfig()` throws on first config read if it is set. A built server is
production:

- `CHATMO_ORIGIN` is required and must be an `https` origin with no port, path,
  query or credentials (for example `https://chatmo.example`).
- `CHATMO_CLIENT_KEY` is required and must be a valid ES256 private JWK. Any
  `kid` or `alg` field must match `chatmo-client-key-1` / `ES256`. Production
  never reads or generates `.dev-keys/client-key.json`.
- `pnpm start` runs `scripts/start.mjs`, which validates the config before the
  server listens and exits 1 with a clear message (printing no key material) if
  it is invalid. It also attaches the public-asset cache policy
  (`src/server/static-assets.ts`): hashed `/_astro/` output gets
  `public, max-age=31536000, immutable`; unhashed static extensions copied from
  `public/` get `public, max-age=3600`, allowing replacement within an hour.
  HTML stays `private, no-store` and member `/media` + `/avatar` stay
  `private, no-cache` with ETag/304. Starting `node dist/server/entry.mjs`
  directly skips that
  up-front preflight and leaves public assets on the adapter default
  (`public, max-age=0`); the same validation runs when config is first read, so
  prefer `pnpm start` for a fail-fast boot.
- Public asset names copied from `public/` are fixed (no content hashes yet),
  so they use a one-hour cache rather than the one-year immutable policy
  reserved for Vite-hashed `/_astro/` files (#108).
- Development (`astro dev`, `pnpm dev`, `pnpm e2e`, the cloudflared smoke run)
  keeps the dev default origin, may set `CHATMO_DEV_PLC_URL` for the local
  PDS/PLC fixture (e2e runs `astro dev`), and may generate/read
  `.dev-keys/client-key.json`.

## Production deployment

`https://chatmo.space` runs on a single Debian 13 VPS (Node 24, pnpm 11)
behind the Cloudflare named tunnel `chatmo` (`cloudflared-chatmo.service`):
the app listens on `127.0.0.1:8080` only and `ufw` allows SSH inbound alone.

- `/srv/chatmo` - git checkout owned by `deploy`; `pnpm build` runs there.
- `/etc/chatmo/chatmo.env` - root-only environment (`CHATMO_ORIGIN`,
  `CHATMO_CLIENT_KEY` - the same production ES256 key - and
  `CHATMO_DATA_DIR=/var/lib/chatmo/data`).
- `chatmo.service` - runs `node scripts/start.mjs` as the `chatmo` system
  user with a read-only system and writable `/var/lib/chatmo` plus private
  `/tmp`.
- `chatmo-backup.timer` - daily at 03:30 UTC, `sqlite3 .backup` snapshot to
  `/var/backups/chatmo/` (14-day retention, integrity-checked). There is no
  offsite copy yet.
- `/etc/cloudflared/` - tunnel credentials and ingress config
  (`chatmo.space` -> `http://127.0.0.1:8080`, fallback `http_status:404`).

`.github/workflows/deploy.yml` deploys on every push to `main`: it waits up
to 15 minutes for the ten required checks on that commit, then SSHes as
`deploy` with the `production` environment secrets and runs `git fetch`/`git reset --hard`,
`pnpm install --frozen-lockfile`, `pnpm build`, `systemctl restart chatmo`,
waits for the service to be active and checks `/client-metadata.json` on the
server. Manual dispatch is accepted only for `refs/heads/main` (other refs fail
before waiting) and runs the same check wait on that commit; there is no bypass.

To restore a backup: `sqlite3 <file> 'PRAGMA integrity_check;'`, `systemctl
stop chatmo`, replace `/var/lib/chatmo/data/chatmo.sqlite` with the chosen
snapshot (remove any `-wal`/`-shm` files), `chown chatmo:chatmo` it, then
`systemctl start chatmo`.

### Cloudflare edge assets

Static files from each build's `dist/client` (Vite-hashed `/_astro/*`,
`fonts/*`, `icons/*`, `login/*`, `og.png`) are served at the edge by the
`chatmo-assets` Worker. Its source of truth is
`cloudflare/chatmo-assets-worker.mjs`: it serves GET/HEAD from the Workers
assets store, appends a UTF-8 charset to text types lacking one, sets
`X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin` and
`Cache-Control` (`public, max-age=31536000, immutable` for `/_astro/*`, else
`public, max-age=3600`), falls back to the origin for a missing or non-OK
asset, and answers other methods with 405. `scripts/cf-assets.mjs` builds the
manifest from `dist/client`, uploads assets and the Worker module using the
captured live settings (`compatibility_date` `2027-01-02`, the `ASSETS`
binding, `html_handling`/`not_found_handling` `none`, `run_worker_first:
true`), and reconciles the five routes (`chatmo.space/_astro/*`,
`chatmo.space/fonts/*`, `chatmo.space/icons/*`, `chatmo.space/login/*`,
`chatmo.space/og.png`) to `chatmo-assets`.

Required settings in the GitHub `production` environment (branch policy
limited to `main`):

- secret `CLOUDFLARE_API_TOKEN` - a scoped token with Account Workers Scripts
  Edit, Zone Workers Routes Edit and Zone Read, limited to account
  `7ec36ccf18b56d64fdc21bc3bf5a2d13` and zone `chatmo.space`
  (`f1e14d5554adc8b4eba811f9b1222fad`); no DNS, mail or media permissions;
- variables `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_ZONE_ID`.

Check the manifest summary and desired routes offline, with no credentials and
no network requests:

```sh
pnpm build
node scripts/cf-assets.mjs --dry-run
```

A real run needs `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` and
`CLOUDFLARE_ZONE_ID` in the environment (`node scripts/cf-assets.mjs`). It
prints only counts, route patterns and sanitized Cloudflare error messages -
never the token, upload/completion JWTs, Authorization headers, response
bodies or base64 asset content.

The deploy workflow waits for the ten required checks, checks out the exact
target SHA, installs with `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`, runs
`pnpm build`, and then runs `cf-assets` with the Cloudflare credentials on that
step only - **before** the SSH deploy. Routing preflight happens before any
Cloudflare write: if a desired pattern is owned by another script or exists
twice, the script aborts with zero Cloudflare changes and the origin stays
untouched. A missing/expired token or Cloudflare outage therefore blocks the
production deploy until it is fixed; an SSH failure after the Cloudflare step
leaves the new Worker assets live with origin fallback until a rerun succeeds.
Re-runs are idempotent: unchanged routes are left alone and unrelated routes
are never deleted.

To roll back static traffic manually to the origin, delete the five
`chatmo-assets` routes and the `chatmo-assets` Worker script in Cloudflare;
the origin serves the same static assets. Deleting the Worker script can
break the next automated deploy (the upload session is opened against an
existing script), so recreate `chatmo-assets` before deploying again.

## Publishing lexicons

`lexicons/space/chatmo/` holds eighteen `space.chatmo.*` schemas: ten
non-invite schemas (the two space types `community` and `direct`, and eight
records `home`, `media`, `member`, `message`, `post`, `profile`, `story`,
`storyComment`) and eight invite rendezvous XRPC method schemas
(`inviteCreate`, `inviteList`, `inviteClaim`, `inviteConfirm`, `inviteAbort`,
`inviteDecline`, `inviteCancel`, `inviteAck`; `inviteList` is a query, the
other seven are procedures). All eighteen are published as
`com.atproto.lexicon.schema` records (rkey = NSID) from the publisher account
`chatmo.bsky.social`
(`did:plc:yykl2qldpspy4hcqzaif4jdb`); the Cloudflare TXT
`_lexicon.chatmo.space = did=did:plc:yykl2qldpspy4hcqzaif4jdb` is set. The
seven non-D39 schemas (community plus media, member, post, profile, story,
storyComment) were published and verified with `goat` v0.2.11 on 2026-12-25;
the eight invite method schemas (`invite*.json`) followed on 2026-12-26
(#112), the two direct-message schemas (`direct` and `message`, D39, #113) the
same day, and the D42 `home` schema plus the updated `community` schema (whose
`collections` now includes `space.chatmo.home`) on 2026-12-26 evening. Since
then `goat lex status lexicons/space/chatmo/` is green for all eighteen,
`goat lex resolve --did` returns the publisher DID for each, and the publisher
PDS serves the records. The NSID
authority is `space.chatmo`, reversed to `chatmo.space` (publishing guide,
checked 2026-12-23).
`space.chatmo.community` carries `"title": "chatmo"`, which a PDS shows on the
OAuth consent screen in place of the raw NSID (Lexicon spec, checked
2026-12-23).

`lexicons/` also holds `com.atproto.repo.strongRef` and
`com.atproto.identity.resolveHandle` for local validation. They are atproto's,
not ours: publish `lexicons/space/chatmo/` (or individual files), never the
whole `lexicons/` directory.

### Owner steps (publisher account and DNS)

1. Create or choose the dedicated publisher account (any PDS; bsky.social is
   fine - these are public repo records, not space records) and give its DID
   to whoever runs the publish. The app password used for publishing stays in
   a password manager, never in the repo; bsky.social: Settings -> App
   Passwords.
2. In Cloudflare DNS for `chatmo.space`, add a TXT record: name `_lexicon`
   (the dashboard shows `_lexicon.chatmo.space`), content
   `did=<publisher DID>`, TTL auto. Verify:

   ```sh
   dig +short TXT _lexicon.chatmo.space
   # "did=did:plc:..."
   ```

### Install goat

`nixpkgs#goat` is a different program (a Markdeep SVG diagram CLI), not
Bluesky's atproto CLI. Use a release binary from
https://github.com/bluesky-social/goat/releases (v0.2.11 has Linux x86_64 and
arm64 tarballs, macOS tarballs and checksums):

```sh
mkdir -p ~/.local/bin
# use goat_Linux_arm64.tar.gz on aarch64
curl -fsSL https://github.com/bluesky-social/goat/releases/download/v0.2.11/goat_Linux_x86_64.tar.gz \
  | tar -xz -C ~/.local/bin goat
~/.local/bin/goat --version
```

`go install github.com/bluesky-social/goat@latest` also works with a current Go
toolchain; goat's `go.mod` asks for Go 1.27.3 while the pinned nixpkgs has Go
1.26.10, so the release binary is the simpler path.

### Preflight, publish, verify

Run from the repo root. Preflight needs no credentials:

```sh
goat lex check-dns lexicons/space/chatmo/   # all lexicon schema NSIDs resolved successfully
goat lex status lexicons/space/chatmo/      # all eighteen schemas green (published 2026-12-26)
goat lex lint lexicons/space/chatmo/        # home, community, direct and message green; older records warn missing description, invite methods warn reserved field name `id`
```

The lint warnings (missing descriptions on the older records, and reserved
field name `id` on the invite methods) are style-only and do not block
publishing (add descriptions if changing those records anyway; it is a lasting
public commitment).

Authenticate with the publisher's app password without putting it in the repo
or shell history (goat also autoloads a `.env` in the current directory, so do
not keep it there either):

```sh
export GOAT_USERNAME='<publisher handle or DID>'
printf 'publisher app password: '; read -r -s GOAT_PASSWORD; echo
export GOAT_PASSWORD
goat lex publish --update lexicons/space/chatmo/  # publishes new/changed schemas; unchanged schemas skipped
unset GOAT_USERNAME GOAT_PASSWORD
```

On the owner's machine the publisher app password is saved (mode 0600) at
`~/.config/chatmo/publisher-app-password`, so it never has to be typed or
echoed. In fish (the owner's shell; bash's `read -r -s` is not a fish option):

```fish
cd ~/Projects/chatmo
set -gx GOAT_USERNAME 'chatmo.bsky.social'
set -gx GOAT_PASSWORD (cat ~/.config/chatmo/publisher-app-password | string trim)
goat lex publish --update lexicons/space/chatmo/
set -e GOAT_USERNAME GOAT_PASSWORD
goat lex status lexicons/space/chatmo/
```

To type the password by hand in fish instead use
`read -s -P 'publisher app password: ' GOAT_PASSWORD` followed by
`set -gx GOAT_PASSWORD $GOAT_PASSWORD`. `goat lex status` colours: green = in
sync, purple = local and remote differ, orange = local only, red circle =
remote only; a fresh publish can show purple briefly until the PDS catches
up, so re-run `goat lex status` before worrying.

Environment credentials are used for an ephemeral session. `goat account
login` is the alternative, but it stores the app password and tokens in
cleartext at `$XDG_STATE_HOME/goat/auth-session.json` (0600; remove with `goat
account logout`). `goat lex publish` writes one `com.atproto.lexicon.schema`
record per NSID with `putRecord`; it refuses by default without matching DNS
and skips existing schemas unless `--update` is passed. Do not use
`--skip-dns-check` for a first publish: it can overwrite records under a
namespace this account does not control.

Verify:

```sh
dig +short TXT _lexicon.chatmo.space
goat lex resolve --did space.chatmo.post   # the publisher DID
for nsid in community direct home media member message post profile story storyComment \
  inviteCreate inviteList inviteClaim inviteConfirm inviteAbort \
  inviteDecline inviteCancel inviteAck; do
  printf 'space.chatmo.%s ' "$nsid"
  goat lex resolve --did "space.chatmo.$nsid"
done
goat lex resolve space.chatmo.community | grep -F '"title": "chatmo"'
goat lex status lexicons/space/chatmo/      # after publish: eighteen green
goat get "at://<publisher DID>/com.atproto.lexicon.schema/space.chatmo.community"
```

DNS and record propagation can take a moment; re-run `check-dns`/`resolve`
if a just-published namespace is not visible yet.

### Later changes and rollback

Before changing a published schema, check evolution rules with
`goat lex breaking lexicons/space/chatmo/`; then edit the JSON, run `pnpm
lex:build`, and publish with `goat lex publish --update
lexicons/space/chatmo/`. Rollback deletes the schema records with `goat lex
unpublish <nsid>...` and removes the TXT record; caches may lag and third
parties may already have resolved the shapes.

The 2026-12-25 #32 follow-up is done in `src/server/config.ts`: read/manage
grants omit `collection` and rely on the PDS expanding the published
`space.chatmo.community` declaration at token issuance (the direct-message
grants rely on the same mechanism for `space.chatmo.direct`, D39); the dormant
post/media create grants were removed; `SPACE_SCOPES` now has 20 space grants
(14 own-space, 6 cross-space: 15 `space.chatmo.community` and 5
`space.chatmo.direct`). The three D42 `space.chatmo.home` self
create/update/delete grants are pending publication of `home` and the updated
`community` declaration before the scope change is deployed. `scopeCoversConfig` parses expanded token scopes
(including resolved `authority=self` and repeated `collection` parameters) and
deliberately requires re-consent for tokens carrying the old `collection=*`
wildcard on read/manage grants. The next real web OAuth sign-in shows the
updated consent screen (`chatmo` + narrowed grants); existing sessions with
the old wildcard grants sign out and re-consent (`sessionHasCurrentScope`).

## Upgrading a checkout from before the rename

A development signing key generated before the chatmo rename carries the old
key id and is rejected when loaded (with a `kid` message, at preflight time
under `pnpm start`). Delete `.dev-keys/client-key.json`; the next start
generates a new one.


## OAuth session encryption key

Production requires `CHATMO_SESSION_KEY` as exactly
`<keyId>:<base64-or-base64url-32-byte-key>`. `keyId` must be 1-32 characters
from `[A-Za-z0-9_-]`; the decoded key must be exactly 32 bytes. Generate a new
key on an operator machine without putting the value in shell history or a
repo file. One operator-side one-liner for `/etc/chatmo/chatmo.env` is:

```sh
umask 077; printf 'CHATMO_SESSION_KEY=k1:%s\n' "$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64url"))')" >> /etc/chatmo/chatmo.env
```

Write/protect that environment file for the service user with the deployment's
normal secret-management path; do not paste the generated line into commits,
logs or issue/PR text. Development with no configured key instead creates
`.dev-keys/session-key.json` at mode 0600 and reuses it on later starts.

To rotate without signing everyone out, generate `k2`, deploy with
`CHATMO_SESSION_KEY=k2:<new-key>` and set
`CHATMO_SESSION_PREVIOUS_KEYS=k1:<old-key>`. Restart, then allow normal session
reads to re-encrypt old rows under `k2`. Keep the previous entry for the
lifetime of all sessions that could still be stored under `k1`; remove it only
after those rows have been rewritten or are expected to require sign-in.
Back up and restore `CHATMO_SESSION_KEY` history separately from SQLite: a
backup containing only `chatmo.sqlite` cannot be read without the matching
external key. Restore the key(s) first and verify service startup, then restore
the database; while rotating, the active plus previous keys must cover every
envelope key id in the restored DB. A missing key is deliberately fail-closed
at startup. Rows from the pre-encryption clean slate (plaintext JSON), rows
with no configured key id, and tampered rows are unreadable and are deleted on
read, so affected users sign in again.

The threat boundary is narrow: encryption protects a stolen DB/backup from
someone who does not also obtain the configured key. It cannot protect against
compromise of the live web process, service account or root host, because they
can read the key and plaintext in memory. Store the key outside database
backups and limit/read-audit access to the service environment.
