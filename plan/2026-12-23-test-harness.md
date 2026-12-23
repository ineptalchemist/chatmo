# 2026-12-23 - test harness (fixture tier + live tier)

Status: working note. Pragmatic v1 of the test harness that replaces the
ad-hoc manual checks from the first live run
([2026-12-23-first-live-run.md](2026-12-23-first-live-run.md)). Two tiers:
the deterministic fixture tier runs in CI, and the on-demand live tier runs a
chosen origin with an explicit opt-in for anything that writes to a real space.

## Fixture tier (always, in CI)

Commands (run from the repo root, inside `nix develop`):

```sh
nix develop -c pnpm check
nix develop -c pnpm test
TMPDIR=/tmp pnpm e2e
```

What was added or extended:

- Protocol (`test/protocol/space-service.test.ts`): declined and cancelled
  invites move `friend_invite` to `declined`/`cancelled` with no membership,
  roster, pending-queue or feed writes; the queued handshake test now covers
  both feeds and a comment through the story owner's space after the queued
  half applies; a new unfriend test covers own-roster removal, the queued other
  half, hidden comments while the raw comment record stays in the owner's
  space, and non-mutual media/comment denial before and after unfriend.
- E2e (`e2e/chatmo.spec.ts`): signed-out `/friends` redirect; a raw HTTPS
  request with a mismatched `Host` header proves `/logout` and
  `/oauth/callback` redirects use `CHATMO_ORIGIN` (the `/login` error redirect
  is the separate #72 fix and is deliberately not asserted); the two-account
  browser flow now exercises a queued inviter handshake (the only session for
  the inviter is signed out so acceptance queues that half), mutual stories in
  both feeds and `/media/...` bytes, two-way comments, both-sided unfriend with
  immediate own-roster/feed/comment clearing, the other side's queued removal
  on its next visit, and non-mutual media 404 after unfriend.
- Public surface checks that fit outside the browser already live in the e2e
  and unit suites: security headers and `Cache-Control: private, no-store`,
  anonymous redirects and media 401, oversized form 413 (declared and chunked),
  styled 404, media caching/304, sign-out/replay rejection, and the production
  `/dev/*` gate decision in `src/server/dev-gate.unit.test.ts`.

The browser flow stays serial: the fixture accounts share the in-process app
database, and the story-upload test signs Dave out so his OAuth grant can be
revoked cleanly for the queued-handshake case.

## Live tier (on demand, never in CI)

Commands:

```sh
nix develop -c pnpm live:check                  # public + read-only signed-in checks
nix develop -c pnpm live:check --mutating       # also write scenarios (opt-in)
nix develop -c pnpm live:state A                # capture signed-in state once
nix develop -c pnpm live:state B
```

`pnpm live:check` defaults `CHATMO_LIVE_ORIGIN` to `https://chatmo.space` (or
`--origin`); it never runs from a CI workflow. A local production build works
with a different fetch target:

```sh
# built server listens on http://127.0.0.1:18080 with CHATMO_ORIGIN=https://chatmo.example
CHATMO_LIVE_ORIGIN=https://chatmo.example \
CHATMO_LIVE_BASE_URL=http://127.0.0.1:18080 \
pnpm live:check
```

`CHATMO_LIVE_BASE_URL` only changes where the script sends HTTP; the expected
origin (metadata `client_id`, redirects, `jwks_uri`) stays
`CHATMO_LIVE_ORIGIN`. Account/browser checks need the base URL and origin to
match because cookies are scoped to the origin.

### Public checks (no accounts)

- `/client-metadata.json`: exact `client_id`, one `redirect_uris` entry
  `${origin}/oauth/callback`, `jwks_uri` `${origin}/jwks.json`, and the exact
  scope token set from `src/server/config.ts` (`atproto`, blob scopes and the
  space scopes).
- `/jwks.json`: at least one public EC P-256 key with
  `kid=chatmo-client-key-1`, no private `d` component; `alg` is optional and
  must be `ES256` when present.
- `/` HTML security headers (`frame-ancestors 'none'`, `X-Frame-Options: DENY`,
  `nosniff`, `Referrer-Policy: same-origin`) and `Cache-Control: private,
  no-store`.
- Anonymous `/stories` and `/friends` redirect to `/`; anonymous
  `/media/<repo>/<cid>` -> 401 `sign in first`; styled 404; `/dev/gallery`,
  `/dev/stories` and `/dev/create-space` -> 404 in a production build;
  oversized form POST to `/login`, `/logout`, `/friends` -> 413 `payload too
  large`; `/logout` and `/oauth/callback?state=bad&code=bad` redirect with the
  configured origin (not a request Host/localhost URL). `/login`'s error
  redirect is not checked until #72 lands.

### Account setup (saved browser states)

1. Use two throwaway test accounts with spaces enabled. Account B needs a
   handle or DID known to you (`CHATMO_LIVE_ACCOUNT_B` / `--invite-b`).
2. Once each, run `pnpm live:state A` (then B), sign in as that account in the
   opened Chromium window, approve OAuth consent, and wait until `/stories`.
   The script saves Playwright `storageState` (cookies only, never printed) to
   `${XDG_CONFIG_HOME:-~/.config}/chatmo/live-state-a.json` / `-b.json` with
   mode 0600, refusing paths inside the repository. Override with
   `CHATMO_LIVE_STATE_A` / `CHATMO_LIVE_STATE_B` or `--out`.
3. When a state expires, signed-in checks fail with an "ended at /" style
   evidence line; rerun `pnpm live:state A` for that account.

### Read-only default (with state files present)

Each saved account must reach `/stories` and `/friends` with status 200 and a
valid signed-in page (security headers and `private, no-store`), and the first
active story image in its feed must load through `/media/...` (200 image/*,
`private, no-cache`); if the feed has no story images the media row reports
SKIP. Missing state files report SKIP rows with the capture command, not a
failure.

### Mutating opt-in (`--mutating`)

Requires both states, `CHATMO_LIVE_BASE_URL == origin`, and
`CHATMO_LIVE_ACCOUNT_B` (handle or DID). Before writing anything it clears an
existing A-B edge/pending invite so a previous failed run does not poison the
run. Scenarios and evidence rows:

- A and B each upload one unique-caption image story (PNG) and read it back
  through `/media/...` (200 image/*, bytes non-empty).
- B's non-mutual read of A's media returns 404 before the mutual.
- A invites B by handle/DID; B accepts; A's next visit shows the mutual (the
  queued half applies on visit if A's stored session was unavailable).
- Both feeds show the other's story; mutual media loads 200 both ways; B
  comments on A's story and A (owner) sees the comment.
- A unfriends B: A's roster clears immediately, A's feed drops B's story and
  B's comment is no longer listed; B's next visit clears B's roster/feed and
  B's read of A's media returns 404.

The script never prints tokens, cookies, authorization codes or storageState
contents, and never writes secrets to the repo. Mutating runs leave two story
records (and their blobs) until their 24h expiry and one comment record in A's
space (hidden after unfriend, record remains); the friendship edge and both
memberships/rosters are removed. Failed mutating runs may leave an edge or
invite behind; the next run's pre-cleanup removes it, or remove it by hand in
`/friends`.

## Verified in this change

- `nix develop -c pnpm check`, `nix develop -c pnpm test`,
  `TMPDIR=/tmp pnpm e2e` and `nix develop -c node scripts/check-doc-links.mjs`.
- `pnpm live:check` against a local production build (`CHATMO_ORIGIN` +
  `CHATMO_LIVE_BASE_URL`): all 10 public checks passed; account rows skipped
  without state files.
- `pnpm live:check` read-only and `--mutating` against the local dev fixture
  with real OAuth sign-in for two fixture accounts (saved states): all account
  and mutating rows passed; the production-only `/dev/* == 404` row reports
  FAIL on `astro dev` by design (dev routes are enabled there). A real
  `https://chatmo.space` account run was not executed here because there are
  no production account credentials in this workspace.

Still open: a real-account live run at `chatmo.space`; consent-screen capture;
24h story expiry and expired-comment cleanup; #72's login redirect test once
that fix lands; declined/cancelled UI copy (status transitions are covered in
the protocol suite).
