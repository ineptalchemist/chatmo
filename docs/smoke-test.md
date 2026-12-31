# Smoke test

Status: draft - written 2026-12-18. First real-network run 2026-12-23 at
https://chatmo.space (production build behind a Cloudflare named tunnel, two
bsky.social accounts): sign-in, personal-space creation, stories, media,
mutuals, comments and unfriend worked; declined invites, expiry cleanup and
the quick-tunnel steps remain unverified. See "First real run - 2026-12-23"
below. The D39 direct-message smoke addendum ran 2026-12-26 against the same
production origin (evidence: `plan/2026-12-26-d39-live-smoke.md`).

## Why

The local e2e passes, but only against the fixture (`scripts/local-pds.mjs`) and
the dev origin `https://chatmo.localtest.me`, which lives inside a
loopback-only network namespace behind an mkcert certificate
(`scripts/dev-netns.sh`, docs/development.md). A real PDS - bsky.social is the
obvious first one - resolves the member's handle and DID over public DNS and
PLC, then fetches `{origin}/client-metadata.json` from the public origin. It
cannot reach the dev origin, so everything we have verified against the fixture
is unverified against a real PDS.

The client is confidential ([decisions/foundations.md](decisions/foundations.md) D9): `client_id` is
`${CHATMO_ORIGIN}/client-metadata.json` and `redirect_uri`
`${CHATMO_ORIGIN}/oauth/callback` (`src/server/config.ts`). Both must share a
portless `https:` origin, and the client signs with a private key JWK - from
`CHATMO_CLIENT_KEY` in production; the smoke run below uses `astro dev`
(development), so it may read `.dev-keys/client-key.json` (generated if
absent; this checkout already has one) unless `CHATMO_CLIENT_KEY` is set
(`src/server/config.ts`, `src/server/oauth.ts`). A built production server
refuses to start without a valid `CHATMO_CLIENT_KEY` and portless `https`
`CHATMO_ORIGIN` (`scripts/start.mjs`). A smoke run needs a real, publicly
reachable https origin and a real key.

## Decision

A cloudflared quick tunnel: `cloudflared tunnel --url <local>` mints an
ephemeral `https://<random>.trycloudflare.com` origin, free, no Cloudflare
account, via `nixpkgs#cloudflared`. The URL is random per run; the client_id
changes with it, which also sidesteps PDS client-metadata caching per origin
(the fixture caches it too - plan/2026-12-16-client-spike.md). Nothing is
exposed that outlives the run.

Known risk from the last attempt: on 2026-12-16 this host could not resolve a
`trycloudflare` name at all (plan/2026-12-16-client-spike.md, "Blocked on").
Step 1 of the runbook is to retest that before anything else.

## Automated live tier

The repeatable version of this run is `pnpm live:check` (`scripts/live-check.mjs`,
never in CI): public endpoint checks by default, saved-state read-only signed-in
checks, and `--mutating` for the two-account story/media/mutual/comment/unfriend
flow; `pnpm live:state A|B` captures the browser states once. See
[plan/2026-12-23-test-harness.md](../plan/2026-12-23-test-harness.md) and
[development.md](development.md#test-harness-fixture-tier-and-live-tier). The
manual runbook below remains for a human walkthrough and the consent screen.

## First real run - 2026-12-23

The first end-to-end run used the real domain rather than a quick tunnel: a
Cloudflare named tunnel (`cloudflared tunnel create chatmo`, `route dns chatmo
chatmo.space`) and the production build (`pnpm build` + `pnpm start` /
`scripts/start.mjs`) at `https://chatmo.space` on `main` `2df98c6a`, with a
fresh `CHATMO_CLIENT_KEY` and a fresh `CHATMO_DATA_DIR`. Details and evidence
are in [plan/2026-12-23-first-live-run.md](../plan/2026-12-23-first-live-run.md).

Verified: step 5 metadata/jwks from outside; step 6 sign-in at bsky.social
(browser-bound state, opaque `sid` cookie, server-side OAuth session),
personal-space lazy creation; step 7: three image stories posted and read
back (media through `/media/...`, HTTP 200 `image/jpeg` 1.3 MB); a second
bsky.social account invited by DID and accepted - acceptance queued its half
of the membership (`pending_membership`), which applied on the inviter's next
signed-in request, after which both accounts saw the other's stories in the
circle feed; story comments written into the story owner's space and read
back through `listStoryComments` and the expanded page; unfriend, where the
unfriending account's roster cleared immediately, the other half queued and
applied on the other account's next sign-in, both feeds went back to own
stories only, and the unfriended account's comments were no longer listed
(their records remain in the owner's space). `/stories` and `/profile`
signed-in; anonymous `/stories`, `/profile` and `/friends` redirect to `/`,
`/friends` redirects to `/profile` when signed in, `/media` returns 401;
styled 404; security headers and `Cache-Control: private, no-store` on
signed-in pages.

Not verified in this run: the quick-tunnel steps 1-4 and `astro dev` were not
used; the consent screen wording was not recorded; declined/cancelled invites
and 24h expiry cleanup (story and comment) remain open; comments were
exercised in one direction only (the first account commenting on the second
account's story - the same code path serves both); sign-out on the live origin
and a full devtools leak check remain open. The first sign-in attempt failed
at the callback with no server log and the immediate retry succeeded - the
logging follow-up is #71.

## D39 direct-message smoke addendum (run 2026-12-26)

Status: **run 2026-12-26** against https://chatmo.space on `main` `708a3c3f`
(after both lexicons were published and deployed) with throwaway accounts
`chatmotest1.bsky.social` (A) and `chatmotest2.bsky.social` (B). Evidence,
timings, deviations and the left-behind account state are in
[plan/2026-12-26-d39-live-smoke.md](../plan/2026-12-26-d39-live-smoke.md).
Checks 1-6 ran (B stood in for the non-mutual third account after unfriend);
check 7 was only partly observable from outside (rendered page wording
checked; production DB/log inspection was not available).

| # | Check | How | Pass when |
|---|---|---|---|
| 1 | **Consent shows the scopes** | Fresh sign-in as A; inspect the PDS consent screen and `GET /client-metadata.json` scope. | Scope lists `atproto`, the three image blob grants, 15 `space:space.chatmo.community` grants (including the D42 `space.chatmo.home` self create/update/delete grants) and the 5 `space:space.chatmo.direct` grants (own-space `read_self` + `manage=create`, own-space `read_self` + `manage=update`, `space.chatmo.message` create, `space.chatmo.message` delete, and `authority=*` read); wording says direct messages / members-only, never "private" or "encrypted". Stale-scope web sessions sign in again. D42 home grants apply only after `home` and the updated `community` declaration are published. |
| 2 | **New space type and `dm-<hex>` skey** | A opens `/messages/<B-did>` via B's `Message` link on `/profile` and sends the first message; inspect `listSpaces({ spaceType: "space.chatmo.direct" })` and the created record. | A's outbox is `at:space/<A-did>/space.chatmo.direct/dm-<32 lowercase hex>` (sha256 of the sorted DIDs, each followed by a NUL byte, then `space.chatmo.direct`; first 16 bytes lowercase hex); authority A; members A read+write and B read-only; record is `space.chatmo.message` (key `tid`) with payload `{"v":1,"text":"..."}` in A's repo; nothing is written to `space.chatmo.community`. |
| 3 | **Read-only member accepted, write refused** | B signs in and opens `/messages/<A-did>`; then run an authenticated probe as B against A's outbox. | B's thread lists A's message through the read-only membership; a B credential can `space.list` A's outbox, but writes to A's repo (`space.create`/`put`/`delete` with `repo` = A) and membership changes are refused (403 / authority error). B's own-repo writes under A's authority space are accepted locally by B's PDS; A's host refuses the write notification, so B never joins A's writer set (`listWriters` stays [A]). Chatmo reads only A's repo in A's outbox. Record the refusal status/error and `listWriters`. |
| 4 | **Computed-URI read** | B opens A's thread (no pointer/lookup record exists); watch server logs/trace and the merge. | B reads `at:space/<A-did>/space.chatmo.direct/<dm-hex>/<A-did>/space.chatmo.message/<rkey>` plus B's own outbox at the same `dm-<hex>` skey and sees the thread; the peer outbox is probed with first-page `space.list` only, never `getSpace`. |
| 5 | **Reply, delete, inbox and latency** | B replies; both accounts reload `/messages/<peer>` and `/messages`; A and B delete their own messages; time `/messages` on a cold first load and a warm reload. | Thread merges both outboxes ascending `(createdAt, uri)`; inbox rows are newest last-message first with preview and relative time; deleting an own message removes it on both reloads while a peer rkey delete is a no-op; no server-side message store is created. Record cold/warm inbox TTFB and total render; flag if cold first load exceeds ~2 s or the probe fan-out grows with mutual count (first load pays delegation + credential + list per peer; probe cache is short-TTL). |
| 6 | **Non-mutual and unfriend revocation timing** | C (not mutual) opens A's thread and tries a direct POST send; A unfriends B; watch both UIs and time a credential minted before the unfriend against B's read. | C sees the not-mutual error card and no message text; direct send is refused (fixed error, nothing written). After unfriend, both UIs hide the thread immediately and inbox rows disappear; a **new credential mint is refused immediately**; an already-issued **cached credential** (<= 600 s, 60 s renewal margin, plus the BFF credential cache) can keep reading for **up to ~10 min** - record the actual denial time. The actor's view of the counterpart's outbox ends at the counterpart's D34 grace cleanup (>= 2 syncs + 24 h; usually not waited in a smoke run - note UI hide + timing evidence). |
| 7 | **Wording and plaintext boundary** | Page source, alerts, HTML and `data/chatmo.sqlite` checked. | No "private"/"encrypted" copy; message rows/thread text never stored in the BFF database (only sessions/rendezvous/friend-local state); message plaintext remains readable to the author PDS, peer PDS via a valid credential, space host and web BFF operator as stated in [trust.md](trust.md); no message body in logs. |

Result: **passed with documented deviations** - see
[plan/2026-12-26-d39-live-smoke.md](../plan/2026-12-26-d39-live-smoke.md):
`dm-<hex>` skey and outbox/membership/record shape verified; read-only read
works and writes to the peer's repo/membership are refused; computed-URI read,
merged thread, delete/peer-delete no-op, inbox and sub-second inbox loads
verified; unfriend hides both UIs at once, a fresh credential mint is refused
immediately (`SpaceNotFound`), and a held credential was denied 608 s after
mint (`401 JwtExpired`, ~600 s after unfriend). Expected PDS behavior (not a
D39 gap): own-repo writes under another authority's space are accepted by the
writer's PDS while the author's host refuses the write notification, so the
writer never joins the writer set; write membership is a host tracking
control, not a local write gate. Deviations: the consent page shows only the
grouped Spaces summary; no separate third account.

## Gates and preconditions

- **#28 (forgeable `did` cookie) was fixed on `main`.** Sessions are now an
  opaque `sid` cookie backed by a server-side session store
  (`src/server/session.ts`, SHA-256 id persisted in `src/server/db.ts`); the
  cookie never carries a DID, so there is nothing forgeable left.
- #29 (persistent sessions) is done the same way: app sessions, OAuth state
  and OAuth sessions persist in `data/chatmo.sqlite` (`CHATMO_DATA_DIR`
  overrides the directory), so a restart mid-run no longer drops them.
- Do not set `CHATMO_DATA=fake`: in dev it swaps in-memory fixtures for the
  real PDS (`src/server/space-view.ts`).
- A real atproto test account with spaces enabled (handles, consent screen, and
  what a spaces PDS shows are unverified - the fixture's consent screen is the
  only one seen so far).
- A smoke client key in `CHATMO_CLIENT_KEY` (a JWK JSON, never committed).
  The smoke run uses `astro dev` (development), so without one the existing
  `.dev-keys/client-key.json` dev key is reused (it signs for any
  `CHATMO_ORIGIN`; a fresh key per run is cleaner). A built server would
  require `CHATMO_CLIENT_KEY` instead.
- `CHATMO_ORIGIN` set to the tunnel host per run.

## Runbook

Run from the repo root in the nix devShell (`nix develop`). Unverified steps
are marked. (The 2026-12-23 first run used the named tunnel and production
build described above, so steps 1-4 below are still unverified.)

1. **Retest egress/DNS.** `getent hosts trycloudflare.com api.trycloudflare.com`
   (and, if those resolve, `curl -sSI https://www.cloudflare.com`). Expected:
   addresses and an HTTP response - the tunnel also needs the Cloudflare edge.
   If DNS still fails, this host cannot run the smoke check - stop and record
   it in `plan/`. *(unverified: whether the 2026-12-16 failure reproduces)*
2. **Get cloudflared.** `nix shell nixpkgs#cloudflared` puts it on `$PATH`
   without touching the flake. *(follow-up: add it to the flake devShell)*
3. **Start the tunnel** against the local address the app will use (it may
   return 502/530 until the app is up):

   ```sh
   nix shell nixpkgs#cloudflared -c cloudflared tunnel --url http://127.0.0.1:8080
   ```

   The quick-tunnel URL `https://<random>.trycloudflare.com` is printed on
   startup - copy it. *(unverified: exact output line and whether the URL needs
   parsing from a log)*
4. **Start the app** in a second shell, pointed at the tunnel:

   ```sh
   export CHATMO_ORIGIN=https://<random>.trycloudflare.com
   unset CHATMO_DEV_PLC_URL CHATMO_DEV_CERT_DIR
   pnpm exec astro dev --port 8080
   ```

   - Unset `CHATMO_DEV_PLC_URL` so DID resolution uses the real PLC. In
     `astro dev` without it, the OAuth dev DID resolver in
     `src/server/oauth.ts` still passes `allowHttp: true` (pointing at the real
     PLC); setting the variable switches to the fixture PLC and the
     public-profile/lex-space loopback resolver and default fetch.
   - Unset `CHATMO_DEV_CERT_DIR` so Vite serves plain HTTP locally; cloudflared
     terminates the public TLS. The netns is **not** needed here (see below).
   - `astro.config.mjs` pins port 443, so pass `--port 8080`.
   - **Vite `server.allowedHosts` is likely needed** for the tunnel host (Vite
     rejects requests with unrecognized `Host` headers); `astro.config.mjs`
     sets nothing. Mark: add the tunnel host - or `true` for the smoke branch -
     to `vite.server` before starting (an alternative is a cloudflared
     `--http-host-header localhost` flag; also unverified). *(unverified:
     whether Astro 7's dev server enforces it)*
5. **Check the metadata from outside the machine** (phone, or `curl` with
   `--resolve` if only one device exists):

   ```sh
   curl -fsS https://<tunnel>/client-metadata.json
   curl -fsS https://<tunnel>/jwks.json
   ```

   Pass: `client_id` is exactly `https://<tunnel>/client-metadata.json`,
   `redirect_uris` is `["https://<tunnel>/oauth/callback"]`, `jwks_uri`
   matches `https://<tunnel>/jwks.json`, the scope contains `atproto`, the
   explicit `blob:` scopes and the `space:space.chatmo.community?...` scopes
   (read + `read_self`, `manage` create/update, and the per-collection
   create/delete actions - compare with `SPACE_SCOPES` in
   `src/server/config.ts`), and `jwks.json` returns the ES256 key. *(verified
   2026-12-23 at chatmo.space; expected values from `src/server/oauth.ts` and
   `src/server/config.ts`)*
6. **Sign in.** Browser to `https://<tunnel>/`, submit the test account's
   handle, approve the PDS consent screen, land back on the app with an opaque
   `sid` cookie and a redirect to `/stories`. *(verified 2026-12-23 at
   chatmo.space with bsky.social; consent screen wording not recorded)* The first
   `/stories` load lazily creates the account's personal space
   (`at:space/<did>/space.chatmo.community/self`, service
   `createCommunitySpace`) - the smoke check therefore exercises exactly the
   key D17 assumption: a real PDS hosts and serves a personal space for an
   ordinary account (no `@atproto/lex-space` listSpaces/memberspace
   machinery involved). A session signed in before the D18 scope changes is
   cleared and asked to re-consent (`sessionHasCurrentScope`,
   `src/server/config.ts`).
7. **Exercise what exists today**, in order (all under D17/D18: personal
   story spaces, mutuals, comments):

   | Do | Pass when |
   |---|---|
   | `/stories` - first signed-in load | the page renders (empty state with Invite friends CTA → `/profile`, main-menu dock available — `stories` active, camera chooser, `messages` tab, no hint copy, no own story yet); no space-creation error |
   | `/stories` - upload one image with a caption | the story appears under Your story and in the viewer, served through `/media/...` |
   | `/profile` - see read-only identity (name, handle, short DID), the stories top-bar profile button (avatar circle framed by three sparkles) and Settings `Sign out`; `/friends` redirects to `/profile` | identity and profile button render; friends list and sign-out live on `/profile`; `/friends` lands on `/profile` |
   | `/profile` - invite a second test account by handle | the invite is pending in the rendezvous only (no space write yet) |
   | Second account: sign in, `/profile`, accept | the invitee's own half is written; the invite is accepted in the rendezvous |
   | First account: `/profile` (or `/stories`) | the inviter's own half is applied; both `/profile` pages list the pair as mutuals |
   | Second account: `/stories` - view the first account's story and comment on it | the story renders with its image; the comment is accepted |
   | First account: `/stories` | the comment is listed with the second account's display name |

   Each write lands in the account's real repo inside its own personal space
   on the real PDS - use throwaway test accounts, and expect the records to
   stay there. The retired `/feed`, `/post` and `/members` routes have been
   removed.
8. **Leak check** (same as the spike's checklist): devtools, page source and
   response headers contain no OAuth session tokens, no delegation token, no
   space credential - only rendered HTML and the `sid` cookie.
9. **Cleanup.** Ctrl-C cloudflared and the dev server. The URL dies with the
   tunnel; a PDS may keep cached metadata for the dead origin, which is
   harmless for an ephemeral client_id.

### The netns question

The dev netns exists to bind port 443 for `chatmo.localtest.me`
(docs/development.md). The smoke origin is the portless tunnel URL, so the app
can listen on a high local port and the netns is unnecessary - that is why the
runbook skips it. If the app and cloudflared should still share one (to keep
the environment contained), note that `scripts/dev-netns.sh` is loopback-only:
cloudflared needs outbound to Cloudflare's edge, so the namespace would need
user-mode networking (e.g. pasta/slirp4netns) or a veth + NAT setup. Neither is
set up here; unverified, and not worth doing until a run needs it.

## Alternatives considered

- **Tailscale funnel** - a stable origin, but needs a tailnet and the tailscale
  daemon; `tailscale` is not installed on this host. Revisit when a tailnet is
  available or a stable smoke URL is wanted.
- **Hosted preview deployment** - the eventual answer, but it needs a hosting
  decision. Revisit when hosting is chosen.
- **Cloudflare named tunnel** (with an account) - stable URL, but that is
  exactly what the per-run random URL avoids: a stable origin accumulates PDS
  client-metadata cache and a standing public endpoint. Revisit only if
  generating a fresh URL per run becomes the friction.

## Follow-ups

- `scripts/smoke.sh` / `pnpm smoke`: generate or load the smoke key, start the
  tunnel, parse the URL, start the app, run the step-5 checks, wait for a human
  for the browser steps.
- Add cloudflared to the flake devShell (`flake.nix`).
- Decide on a hosted preview (needs a hosting decision).
- Cadence: manual, before releases and after any auth or space-credential
  change - not CI, while the browser steps stay human.
- `/dev/*` is gated to dev builds (`src/middleware.ts`, 404 in production); a
  smoke run uses `astro dev`, so the helpers stay reachable to signed-in test
  sessions during the run. They are optional now: `/stories` creates the
  personal space lazily, so `/dev/create-space` is only a manual inspection
  shortcut.

## Decision record

Settled as [D13 in decisions/foundations.md](decisions/foundations.md#d13---real-network-smoke-check-cloudflared-quick-tunnel).
