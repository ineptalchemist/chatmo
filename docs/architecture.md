# Architecture

Status: current for the web app and thin invite rendezvous on `main`
(2026-12-25); the native direct-client architecture in D33 is settled and D36
sets the Android-first stack, storage and hardening ([native.md](native.md))
but native app code has not landed yet. D34 settles friend state; #98 implemented the
rendezvous service, service-auth verifier, XRPC/web-session routes and
capability-link landing, and #99 migrated the web BFF friend flow/UI to
rosters + rendezvous (legacy SQLite friend rows are read-only migration input
pending a production drain check).

How chatmo is put together and how a request moves through it. The code map is
[shape.md](shape.md); the settled choices are in [decisions.md](decisions.md)
(D9, D11, D12, D14, D16, D17, D18, D33, D34). The production outlook and rough
hosting costs are in [the production hosting note](../plan/2026-12-21-production-hosting-and-costs.md).

## The shape

```
browser
  |  HTTPS; rendered HTML + opaque sid cookie (no credential)
  v
chatmo web app  (Astro 7 SSR on Node; confidential OAuth client)
  |  server-side OAuth session; space credential per (viewer, space)
  v
member's PDS  (OAuth provider, repo + blobs, host of the member's personal space)
  ^
  |  records in each member's own repo inside the owner's space
other members' PDSes (accepted mutuals)
```

One small web app does everything: sign-in, rendered pages, the media proxy and
the space calls. Every record and blob lives on members' PDSes; the app's
SQLite database holds only app state. There is no community server, media
bucket, feed indexer, sync stream or chat service in v1.


### Native direct clients (D33/D38, Android v1 built)

```
native app (Android/iOS, public OAuth client)
  |  device-held DPoP key + OAuth session; direct HTTPS
  v
member's PDS  (OAuth provider, repo + blobs, host of the member's personal space)
  ^
  |  records in each member's own repo inside the owner's space
other members' PDSes (accepted mutuals)

  thin chatmo server: public client metadata / App Links, invite rendezvous,
  later content-blind push relay, web BFF for web users; lexicon authority
```

Native apps hold their OAuth session and DPoP key on the device (Keystore-
wrapped secret storage on Android per D36), resolve handles on-device
(well-known then DNS TXT), exchange the member's PDS delegation token for a
space credential and call the PDS and space host directly (`docs/native.md`). No chatmo server
secret, token, space credential or content proxy sits in the native path
(D33). The server keeps only thin helper roles: public native client metadata
and App Links (#96), the invite rendezvous (D34, `docs/friends.md`), later a
content-blind push relay, the web BFF for web users, and the lexicon authority
domain (#32). Friend state moves from SQLite to per-member PDS/space roster
halves plus an ephemeral rendezvous (D34); clients/readers enforce the mutual
rule from both verified halves because the space host only gates per-space
access (#95).

## Pieces

| Piece | What it is | Who runs it |
|---|---|---|
| Web app (D9 BFF; hybrid in D33) | Pages, OAuth client, session store, credential cache, blob proxy, the view over spaces | us (one shared instance) |
| Native app (D33/D38, Android v1) | Public OAuth client on Android/iOS; device-held DPoP key and tokens; direct PDS/space calls | the member (app store build) |
| Thin server helpers (D33/D34) | `did:web:chatmo.space` + invite rendezvous (implemented, `src/server/rendezvous.ts`, `/xrpc/*`, `/api/invites/*`, `/invite/<id>`); public native client metadata + App Links, later content-blind push relay (planned) | us |
| Member's PDS | OAuth provider; stores that member's repos and blobs; hosts their personal space | the member's PDS host (bsky.social, Blacksky, ...) |
| Personal space | Access boundary `at:space/<did>/space.chatmo.community/self`; authority is the account DID | hosted by the member's PDS |
| Space credential | Short-lived proof exchanged from a delegation token that authorizes space reads/writes | issued by the space host (the member's PDS in v1) |
| App database | `data/chatmo.sqlite`: web app sessions, OAuth state/sessions, ephemeral friend-local sync observations; legacy `friend_invite`/`pending_membership` read-only until dropped; separate `data/chatmo-rendezvous.sqlite`: ephemeral invite rendezvous, rate/cooldown rows (D34, #98) | us |
| Relay / AppView | Indexes the public network only; carries no space data | not involved |

The "space" is not a server. It is an authorization and sync boundary over each
member's own repo: the story owner's records sit in the owner's repo, and a
friend's comment sits in the commenter's repo *inside the owner's space*
([decisions/records.md](decisions/records.md#d18---record-shapes-and-handshake-for-personal-story-spaces)).

## Sign-in and sessions

The web BFF flow below is implemented; native sign-in (D33/D38, Android v1) uses a
public OAuth client (PKCE + DPoP) with device-held tokens and no server-side
callback or app session. A native handle resolver must not default to
`public.api.bsky.app`.

- Any atproto account works on any PDS. `POST /login` posts a handle,
  creates a short-lived random browser-binding token in an HttpOnly
  `SameSite=Lax` cookie (`Secure` on https) and puts its SHA-256 hash into the
  OAuth state's `appState`, then redirects to that account's PDS via atproto
  OAuth (`src/pages/login.ts`, `src/server/oauth-binding.ts`). `GET
  /oauth/callback` verifies the cookie against the state row before exchanging
  the authorization code; a missing or mismatched cookie gets the generic
  sign-in error without calling `client.callback`, so no OAuth grant is
  created. The binding cookie is cleared after every callback attempt.
- chatmo is a confidential OAuth client: `client_id` is
  `https://<origin>/client-metadata.json`, authentication is `private_key_jwt`
  (ES256) with `/jwks.json`, tokens are DPoP-bound, and the private JWK comes
  from `CHATMO_CLIENT_KEY` (development writes `.dev-keys/client-key.json`)
  (`src/server/oauth.ts`, `src/server/config.ts`). Development is explicitly
  `astro dev` (`import.meta.env.DEV`); the local fixture (`CHATMO_DEV_PLC_URL`)
  is honored only in a development build, and production builds reject it at
  config load. A built server is production and requires a valid
  `CHATMO_CLIENT_KEY` and a portless `https` `CHATMO_ORIGIN`, failing fast
  with no key material printed (`scripts/start.mjs` preflights `pnpm start`;
  starting `dist/server/entry.mjs` directly skips the preflight and validates
  on first config use). A `kid`/`alg` present on the key must match
  `chatmo-client-key-1` / `ES256`.
- The OAuth callback stores the OAuth session in SQLite (`oauth_session`) and
  sets an opaque random `sid` cookie; only its SHA-256 hash is stored
  (`app_session`, 30 days absolute with a 7-day idle timeout)
  (`src/server/session.ts`, `src/pages/oauth/callback.ts`). The browser never
  supplies a trusted DID and never receives an OAuth token, delegation token or
  space credential.
- Restoring a session checks that its granted scope covers the currently
  configured scope list; otherwise the viewer is signed out and must re-consent
  (`src/server/config.ts`, `src/server/space-view.ts:337`).
- `app_session` rows have a 30-day absolute lifetime and a 7-day idle timeout
  (`SESSION_IDLE_TTL_MS`): a row idle for seven days is rejected and deleted on
  resolve/list/startup, signing that browser out, while activity slides the
  idle deadline without extending the absolute one. The session store lists only active rows owned by the
  authenticated DID and returns a separately derived, compact action id rather
  than the stored cookie hash; the id selects a row only inside that DID-scoped
  operation and is not an authentication credential.
  `/settings/sessions` shows only created, last-used and absolute-expiry UTC
  timestamps, marks the row created from the current `sid`, permits revocation of
  another active row, and never offers current-row revocation.
  There is no device name, user agent or IP metadata.
- Signing out at `/profile` keeps the existing one-browser behavior: it drops
  that row and revokes the OAuth grant only when no other active app session
  remains. `signOutEverywhere` at `/settings/sessions` instead serializes per DID,
  removes every app-session row, awaits web OAuth grant revocation and clears the
  browser cookies. If local deletion fails, the browser keeps its current cookie
  and the route renders fixed failure copy; if remote revocation fails after
  local deletion, local rows stay removed and the browser still signs out; that
  remote failure is logged generically.
- Consent covers `atproto`, image blob scopes, and 20 space grants: 14
  own-space grants with `authority=self` and 6 cross-space grants with
  `authority=*` (read friends' spaces, profile copies, story-comment
  create/delete, and read friends' direct-message outboxes). Own-space writes
  cover the personal space and membership, stories, the D42 home record
  create/update/delete, friend roster records and the direct-message outbox. Read and
  manage grants omit `collection` and let the PDS expand the published
  `space.chatmo.community` and `space.chatmo.direct` declarations; dormant
  post/media create grants are not requested; the seven `space.chatmo.*`
  schemas published 2026-12-25 from `chatmo.bsky.social` (#32) are joined by
  `space.chatmo.direct` and `space.chatmo.message` (D39, published 2026-12-26)
  and the not-yet-published `space.chatmo.home` (D42; pending along with the
  updated `community` declaration).

## Spaces and credentials

- Each account is the authority of its own personal space,
  `at:space/<did>/space.chatmo.community/self`, hosted by its own PDS (ordinary
  third-party PDS hosting and memberspace support is still unverified, D18).
  The space is created lazily on the first `/stories` load with a memberspace
  policy (`ensureOwnSpaceWith`, `src/server/space.ts`).
- Space access uses the protocol's credential dance (`docs/concepts.md`): the
  member's PDS issues a single-use ~60 s delegation token; the space host
  exchanges it (`authorizeSpaceSync`) for a ~10-minute, P-256-bound space
  credential that can be renewed.
- The app uses `@atproto/lex-space` providers and keeps a process-level cache
  keyed by viewer DID + space URI (bounded to 256 entries, pending calls
  deduplicated), so reading N mutuals' spaces does not repeat the exchange N
  times per request (`credentialProviderFor`, `src/server/space.ts`).
- In production and plain `astro dev` without the fixture, space clients use
  the hardened DID resolver (`safeFetch`, `allowHttp: false`) and
  `safeOAuthFetch` for `SpaceClient.openSpace`/`createSpace` and
  `buildSpaceCredentialProvider`, so hosts named by member/space-authority DID
  documents are resolved and fetched under the SSRF policy in
  `docs/security.md`; `CHATMO_DEV_PLC_URL` switches to the loopback fixture
  resolver and the SDK default fetch. `SpaceManager.open` and other lex-client
  calls ride the OAuth session's fetch handler (hardened in production).

## Records

Seven collections under the `space.chatmo.community` space type: `story`,
`storyComment`, `profile`, `member`, `home`, plus dormant `post` and `media`
([decisions/records.md](decisions/records.md) D14, D18, D42).

Direct messages (D39; [messages.md](messages.md)) use a separate space type
`space.chatmo.direct` (key `any`, one collection `space.chatmo.message`) with
per-author outbox spaces; nothing is added to `space.chatmo.community`, and
there is no server-side message store.

Content records are a plaintext typed envelope (timestamps, strong refs, blob
refs) plus one opaque `payload` string - today a JSON object such as
`{"v":1,"text":"..."}`, validated and normalized by `shared/payload.ts` (re-exported by `src/server/payload.ts`)
with explicit grapheme and UTF-8 byte limits and control-character stripping.
`enc1:` is reserved for a future encryption layer; the envelope seams keep that
a per-space policy rather than a rewrite (D11, D16). `member` is a typed roster
record (`subject`, `role`, `addedAt`), not a payload envelope.

D16 ships v1 unencrypted: **members-only / exclusive is access control, not
confidentiality.** The member's PDS, the space host and the app operator can
read stored content.

## Friends

Friendships are explicit mutual invitations - not Bluesky follows and not
public records. The settled model (D34, [friends.md](friends.md)) is PDS-backed:
each member's half of a friendship is their `space.chatmo.member` record in
their own repo inside their personal space plus a read+write memberspace entry;
a mutual edge exists only when both halves verify, and readers enforce the
mutual rule themselves (#95). Pending invites are ephemeral delivery state in
the thin chatmo rendezvous; the target has no server `pending_membership` queue.

Web BFF reads verify mutual edges from authority rosters (feed, comments,
avatars, blobs, friend list) via `shared/mutual-rules.ts` (re-exported by
`src/server/mutual-rules.ts`) and `space.ts`.
The thin rendezvous is implemented (#98, 2026-12-25) in
`src/server/rendezvous.ts` (separate SQLite store and state machine),
`src/server/service-auth.ts` (native service-auth JWT verifier),
`src/pages/xrpc/[nsid].ts` (native XRPC) and
`src/pages/api/invites/[action].ts` + `src/pages/api/invites/accept.ts` +
`src/pages/invite/[id].astro` (web session API, link accept and capability
landing). Web UI invitations, accept, decline, cancel and unfriend use the
rendezvous + own-half writes (#99, 2026-12-25): create writes a directed
rendezvous invite; accept claims it with a lease, writes only the invitee's
own half, confirms (abort/rollback on failure), and the inviter's next
signed-in reconciliation applies their own half and acknowledges the accepted
row; decline/cancel are rendezvous transitions; unfriend removes the actor's
own half immediately. Grace cleanup and accepted-never-mutual rollback use
short-lived per-viewer observations in `friend_local_state`
(`src/server/friend-local-state.ts`). Legacy `friend_invite` and
`pending_membership` rows (`src/server/legacy-friends.ts`) are read-only
migration input: each signed-in member's own half is applied once, live
pending invites are imported keeping their TTL, accepted rows drain once
verified, and the old tables can be dropped after the production drain check.
Cross-invites are directed (two consents). Native clients apply only their
own half; acceptance races are handled by the rendezvous claim lease and
rolled back on cancel/expire.

## Stories, comments, blobs and expiry

- **Story:** validate the upload by content (magic bytes must be JPEG, PNG or
  WebP and match the declared type; max 10 MB, caption limits),
  restore the author's session, ensure their personal space, upload the blob to
  their PDS, and create `space.chatmo.story` with `createdAt` and
  `expiresAt = now + 24h` (`createOwnStory`, `src/server/space.ts`).
  A valid composer `submissionId` (13-char TID-shaped id, D32) becomes the
  record rkey; a replay finds and returns that existing own story before
  uploading, and a concurrent `RecordAlreadyExists` resolves to the same
  record. Missing/invalid ids fall back to a server-generated TID; a failed
  POST re-renders the composer with the posted id preserved.
- **Read:** `/stories` processes pending friend changes, reads the viewer's own
  space plus each accepted mutual's space on demand, keeps records with
  `expiresAt > now`, joins profiles from inside that space, sorts, and reports
  per-repo errors (`getStoryFeed`, `src/server/space.ts`).
- **Comments:** a mutual writes `space.chatmo.storyComment` into the story
  owner's space from the commenter's repo. The server checks the mutual edge in
  SQLite, fetches the target story, verifies its URI and CID and that it is
  active, copies `expiresAt`, and ensures the commenter's profile record exists
  in the owner's space (`createStoryComment`, `src/server/space.ts`). Comments are hidden once
  expired or when their author is no longer a mutual.
- **Expiry:** app-level, not protocol-level. Reads filter expired stories and
  comments and retain opportunistic deletion. The web BFF also starts a
  non-overlapping, concurrency-bounded sweep (30 minutes by default, configurable
  with `CHATMO_EXPIRY_SWEEP_MS`) over active OAuth session subjects, deleting each
  author's own expired stories and comments best-effort
  (`src/server/expiry-worker.ts`, `src/server/story-cleanup.ts`). Deleted records
  may persist in PDS or sync infrastructure.
- **Blobs:** the browser only requests `/media/{repo}/{cid}`. The route
  requires a signed-in viewer, fetches the blob through the viewer's space
  credential from the author's personal space, serves images only, and sets
  ETag, `Cache-Control: private, no-cache`, `X-Content-Type-Options: nosniff`
  (`src/pages/media/[repo]/[cid].ts`). Missing/forbidden blobs answer 404; other
  upstream blob failures are logged (no secrets) and answer a plain 500. The
  legacy shared-space fallback is kept only for non-mutual reads of the
  retained legacy shared-space server modules/tests (D21) and never masks a
  personal-space error. Middleware adds the baseline security headers
  (including `frame-ancestors 'none'` and `X-Frame-Options: DENY`) to every
  response; HTML is `private, no-store` (`src/server/security-headers.ts`).

## Presentation layer and streaming (D37)

Pages render from a pure, explicit-`now` view model instead of ad-hoc template
state. The first module is `src/server/views/stories-view.ts`: it returns a
discriminated union of the `/stories` states (`feed`, `expanded`, `empty`,
`no-mutuals`, `expired`, `error`) carrying only their data and validates the
composer/comment POST once (`parseStoriesPostForm`) with an `ok`/`error` union
and fixed error copy. `stories.astro` switches on `view.kind`; read helpers
stay pure and unit-tested beside their modules.

The `/stories` response is a streaming shell: frontmatter awaits only the
session restore and any POST mutation, while the feed, per-slide comments,
friends-state probe and viewer profile are started without blocking and
resolved by promise expressions in the template after the first flush. The
`Base` head, top bar (count skeleton), no-JS fallback, `StoriesRailSkeleton`,
dock and hidden composer flush first; the rail/expanded carousel or empty/
expired/error body then streams in, and CSS `:has()` swaps the skeleton and
applies the expanded layout once the carousel arrives. No client UI
framework, server islands or speculation/prefetch are added, and HTML stays
`private, no-store`; `/dev/stories` previews stay deterministic and the no-JS
path still renders the rail/slides, expanded states, `?compose=1` popup and
comment forms. D41 (2026-12-26) adds Astro's `<ClientRouter />` in `Base`
with `prefetch: false`: server routes, middleware and view models are
unchanged, cold loads keep the streaming shell, and client-side navigations
buffer the whole streamed response (old screen stays visible until it
completes). The shared D40 dock is persisted with `transition:persist`
(then an extracted shared top bar), scripts re-initialize idempotently on
`astro:page-load`, inner scroll restores from `sessionStorage`, and
`/login`, `/logout` and story/comment POST forms with fragment redirects use
`data-astro-reload` (see D41 in `docs/decisions/story-screens.md`). D41 S4
(#150) keeps the swaps accessible without changing their look: the outgoing
`#main` is marked `aria-busy` while the next HTML buffers (cleared on the
swap, including superseded navigations), focus lands on the swapped-in
content when nothing survived in persisted chrome, and Astro's hidden route
announcer reads the new page title (per-page titles are distinct). The
router's client payload, measured from a production `pnpm build`, is the
14.9 KB raw / 5.1 KB gzip `ClientRouter` chunk (prefetch tree-shaken off)
plus the ~3.4 KB raw / 1.5 KB gzip inlined Base enhancement script
(scroll memory + swap polish).

## Profiles, handles and avatars

Member handles and public Bluesky profiles are read on demand from public
atproto endpoints; this needs no new OAuth scopes and writes nothing to
members' repos (`src/server/public-profiles.ts`, issue #76).

- **Handle:** the DID document's `alsoKnownAs` entries (`at://<handle>`) are
  resolved through the PLC/DID resolver (default `plc.directory` in
  production; the local fixture PLC in development), normalized and validated
  (https://atproto.com/specs/did, checked 2026-12-24). Production DID documents
  and PDS profile/avatar fetches use the pinned public-HTTPS-only fetch in
  `src/server/safe-outbound-fetch.ts` (see `docs/security.md`). The handle is
  used for `@handle` display even when the member has no chatmo profile copy.
- **Bluesky display name/avatar:** the DID document's `#atproto_pds` service
  endpoint yields the member's PDS. The public
  `com.atproto.repo.getRecord?repo=<did>&collection=app.bsky.actor.profile&rkey=self`
  record supplies `displayName` and the optional avatar blob ref; avatar bytes
  come from the PDS's public `com.atproto.sync.getBlob?did=<did>&cid=<cid>`
  endpoint. A PDS with no such record (non-Bluesky or no profile) simply
  yields no Bluesky fields.
- **Fallback and merge (D42):** for each field, the member's set
  `space.chatmo.profile` wins over the public Bluesky profile on chatmo
  surfaces: displayName = space displayName → Bluesky displayName → `@handle`
  → shortened DID (rendered in the UI), avatar = space profile avatar →
  Bluesky avatar → rich placeholder chip; bio stays from the space profile. The avatar
  proxy (`getAvatar`) resolves the space profile avatar for the owner or a
  verified mutual first, falling back to the public Bluesky avatar. Identity
  failures never fail a page render.
- **Cache and bounds:** resolved identities live in a process-local bounded
  TTL cache (512 DIDs; 10 minutes positive, 5 minutes resolved-but-no-profile,
  60 seconds for resolver/fetch failures; in-flight lookups deduplicated,
  `lookupMany` capped at 6 concurrent lookups). Avatar bytes are cached in
  memory separately (32 entries, 8 MiB total, 5 minutes). Nothing is persisted
  to the app database or written to a PDS.
- **Profile hub and identity source (D35, #101; D42):** `SpaceView.getMemberProfile(did, subject?)`
  (`src/server/space.ts`, fake `src/server/fake-space.ts`) reuses the same
  sources and merge for the signed-in viewer and members: for the owner or a
  verified mutual it reads the subject's own `space.chatmo.profile` from their
  personal space (display name, bio, avatar blob ref), falling back to the
  viewer-space copy; the public DID-document handle and public Bluesky
  displayName/avatar are merged with the D42 chatmo-first precedence (a set
  space profile display name/avatar win, the public profile is the fallback,
  bio is space-only), returning the fields that resolved or `null` (never
  throwing into page rendering). `/profile` renders the
  read-only identity header (avatar via `/avatar/<did>` or rich placeholder chip,
  display name, `@handle`, short DID), the friends list/invites (the former
  `/friends` screen) and Settings with `Sign out` (POST `/logout`); the
  top-bar `ProfileButton` on `/stories` and `/profile` uses the same source.
  `/friends` redirects to `/profile`, signed-out `/profile` redirects to `/`;
  the invite landing's `#continue` link and the 64 KiB body cap list point at
  `/profile`. Profile editing lives in the D42 builder at `/profile/home`
  ("Your profile": display name, bio, avatar), reached from the `Your home`
  card; the Settings section still reserves room for later session management
  (#86) and account deletion (#97).
- **Avatar proxy:** the browser only requests `/avatar/{did}`
  (`src/pages/avatar/[did].ts`, `src/server/avatar-handler.ts`). The route
  requires a signed-in viewer, accepts only a DID path parameter (any query
  string is ignored; no client-supplied URL), resolves the Bluesky avatar
  first and otherwise the member's space profile avatar only when the viewer
  is that member or their mutual. Bytes are capped at 2 MiB, validated by
  magic number (JPEG/PNG/WebP) with a 2.5 s outbound timeout, served with the
  detected `Content-Type`, an ETag derived from the blob CID,
  `Cache-Control: private, no-cache`, `X-Content-Type-Options: nosniff` and
  `Content-Security-Policy: default-src 'none'`. Malformed DIDs answer 400,
  missing sessions 401, missing/invalid avatars 404; no third-party avatar URL
  ever reaches HTML. The story/media pipeline at `/media/{repo}/{cid}` is
  unchanged.

## App state and deployment

- `data/chatmo.sqlite` (`node:sqlite`, WAL, mode 0600) holds `app_session`,
  `oauth_state`, `oauth_session` and ephemeral `friend_local_state` cleanup
  observations; legacy `friend_invite`/`pending_membership` rows exist only
  as read-only migration input until they drain and are dropped. Under
  D33/D34 native clients create no server OAuth sessions, the thin helpers
  store no content or native tokens, and authoritative friend state lives in
  per-member PDS/space roster halves plus the ephemeral rendezvous.
  `data/chatmo-rendezvous.sqlite` (same permissions) holds only ephemeral
  invite rows and rate/cooldown buckets, with lazy + 10-minute scheduled
  pruning. No story/comment/profile/blob content lives in the app databases;
  the web OAuth sessions and local web state still need backup protection.
- The app is one Astro SSR (`output: 'server'`) Node standalone process
  (`astro.config.mjs`, `@astrojs/node`), with a domain and TLS on an `https`
  origin with no port so `client_id` is valid. It needs outbound HTTPS to
  members' PDSes and space hosts, plus the client private key and a persistent
  data directory. Its request body limits are 12 MiB globally (a 10 MiB story
  image plus multipart overhead) and 64 KiB on `/login`, `/logout`, `/profile`
  and `/messages` (and its subpaths) (`src/server/request-limits.ts`,
  `src/middleware.ts`).
- **Response caching (D37, #107):** HTML stays `Cache-Control: private,
  no-store` and member-only `/media` and `/avatar` stay `private, no-cache`
  with ETag/304 revalidation (`src/server/security-headers.ts`,
  `src/server/media-handler.ts`, `src/server/avatar-handler.ts`).
  `@astrojs/node` standalone already serves hashed `/_astro/*` files with
  `public, max-age=31536000, immutable`; `scripts/start.mjs` starts the
  standalone server itself and prepends the request listener
  `src/server/static-assets.ts`, which applies the same long immutable policy
  to copied `public/` assets (fonts, icons, login art, `og.png`, font
  licences) by extension without matching HTML, JSON, extension-less routes or
  `/media`/`/avatar`. Starting `dist/server/entry.mjs` directly keeps the
  adapter default (`public, max-age=0` for public files).
- **Cloudflare edge assets:** the `chatmo-assets` Worker
  (`cloudflare/chatmo-assets-worker.mjs`) sits on five routes
  (`chatmo.space/_astro/*`, `/fonts/*`, `/icons/*`, `/login/*`, `/og.png`)
  and serves `dist/client` GET/HEAD from Workers assets with one-year
  immutable caching for `/_astro/*`, one-hour caching for other assets, a
  UTF-8 charset appended to text types, `nosniff`/`same-origin` referrer
  policy, and 405 for other methods. Missing or non-OK assets fall back to the
  origin so a new hashed asset never 404s before upload. `scripts/cf-assets.mjs`
  (run by `deploy.yml`) uploads the manifest and Worker source and reconciles
  the five routes after an ownership preflight; the origin static handling and
  cache policy above remain as the fallback.
- Development substitutes a local PDS fixture and mkcert certificates inside a
  private network namespace (`docs/development.md`); `CHATMO_DATA=fake` renders
  fixtures with no PDS.


## Web OAuth session persistence

`SqliteSessionStore` serializes each delegated `NodeSavedSession` and encrypts
it before SQLite storage. The envelope is
`enc:v1:<keyId>:<ivBase64url>:<tagBase64url>:<ciphertextBase64url>`: a fresh
12-byte IV and 16-byte AES-256-GCM authentication tag are produced on every
write, and `oauth_session:<sub>` is authenticated associated data. That binds a
ciphertext to its DID row, so copying it to another `sub` fails authentication.

The current external `CHATMO_SESSION_KEY` is used for writes. Reads may also use
`CHATMO_SESSION_PREVIOUS_KEYS` during rotation; when an old key decrypts a row,
the store best-effort rewrites it with the current key. Unknown versions,
malformed envelopes, plaintext, unknown key ids and authentication failures are
not accepted: the row is deleted and OAuth restore sees a missing session, so
the user signs in again. This clean-slate policy means pre-encryption rows do
not migrate through automatic plaintext parsing.

Production config fails closed without the external 32-byte key. Local
development generates and persists one in `.dev-keys/session-key.json` (mode
0600), excluded from version control. The boundary protects stolen SQLite files
and backups only when their matching key remains unavailable; a compromised
live process, service account or host root can read that key and decrypt in
memory.
