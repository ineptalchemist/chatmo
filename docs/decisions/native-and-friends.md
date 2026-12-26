# Decisions: native and friends

Native clients and PDS-backed friends (D33, D34, D36). Status: settled for v1. Part of the [decisions index](../decisions.md); each decision names its revisit trigger. D numbers are stable and referenced across docs and code.

## D33 - Native clients are direct public OAuth clients; thin server; web stays BFF (2026-12-25)

Decision (2026-12-25, owner-approved direction after the architecture-gate
spike): native chatmo apps are **public atproto OAuth clients** that hold their
DPoP key and OAuth session on the device and call members' PDSes and space
hosts directly. The web app stays on the confidential-client BFF (D9) as a
temporary hybrid. The chatmo server is no longer in the credential or content
path for native clients and keeps only thin helper roles.

- **Spike evidence (2026-12-24/25, bsky.social):** a public loopback client
  (no client secret, `token_endpoint_auth_method=none`, PKCE + DPoP) received
  all 18 scopes requested at the time (`atproto`, three image blob scopes, 14
  space grants; #32 later published the space declaration and narrowed the
  list to 12 space grants, D39 added 5 direct-message grants and D42 added 2
  home grants, so the
  current base list is 23 scopes - `atproto`, 3 blob and 19 space grants - plus
  the eight native invite rendezvous `rpc` permissions). PAR, refresh
  rotation, space delegation-token exchange, the
  ~10-minute space-credential renewal, blob upload, story create/read, media
  fetch, mutual comments, MIME-scope rejection and sign-out revocation all
  passed. A Capacitor 9.2.1 Android shell using
  `@atproto/oauth-client-browser`, `@atproto/lex` and `@atproto/lex-space`
  (metadata served from chatmo.space, redirect `space.chatmo:/callback`)
  passed the seven self-test steps on an API 37 emulator and a physical
  Galaxy S23 Ultra (Android 16): Custom Tabs returned to the app, session
  restore survived force-stop, and a new space credential was minted at the
  10-minute renewal point without re-auth. Evidence and limits:
  [plan/2026-12-25-architecture-gate.md](../../plan/2026-12-25-architecture-gate.md).
- **Native clients:** device-held OAuth session and DPoP key, direct HTTPS to
  the member's PDS and each space host (delegation token -> space credential).
  No chatmo server secret, session, token or space credential is involved in
  native sign-in or data access. Production storage is Android Keystore /
  iOS Keychain-backed (not WebView IndexedDB), pending OAuth state survives
  process death, backups exclude it, and release builds never log callback
  URLs or auth codes. Public native metadata lives at a stable path separate
  from the web client's `/client-metadata.json`
  (`https://chatmo.space/native/client-metadata.json`), with the redirect set
  fixed from first publication (`space.chatmo:/callback` for the custom scheme
  and `https://chatmo.space/native/callback` for Android App Links / iOS
  Universal Links before store release).
- **Web app:** keeps the confidential-client BFF (D9): server-side OAuth
  session store, SQLite app state, server-rendered pages and the `/media` and
  `/avatar` proxies. This is a supported hybrid, not a second-class path.
  Migrating web to a browser-held public client is deferred and needs its own
  decision (arbitrary-PDS CORS, XSS on the app origin, SSR reading space
  content, refresh/offline behavior).
- **Thin server roles (no native tokens, no native content):**
  1. public client metadata hosting and the App Links/Universal Links files
     (#96);
  2. invite rendezvous / offline mailbox for the two-sided friend handshake
     (#89/#77) - store-and-forward only, not the authoritative friend graph,
     retaining minimal metadata;
  3. later a content-blind push relay (wake the app, never story text/media);
  4. the existing web BFF (and any optional web-only proxy endpoints);
  5. the public lexicon authority domain (`_lexicon.chatmo.space` TXT plus
     `com.atproto.lexicon.schema` records, #32).
  It stores no native OAuth sessions, native space credentials, stories,
  comments, images or authoritative native friend edges.
- **Friend and invite state (#89, D34):** the SQLite `friend_invite` and
  `pending_membership` tables are transitional web-BFF state. Each member's
  authoritative half of a friendship is their `space.chatmo.member` roster
  record plus memberspace entry; pending invites are ephemeral rendezvous
  delivery state. See D34 and [docs/friends.md](../friends.md).
- **Client/reader mutual rule contract:** the space host only gates access
  per space; the spike showed one-sided membership lets B read and comment in
  A's space while A cannot read B's. Every client and reader enforces the app
  rules itself: show a member's stories/comments only when both sides'
  rosters/memberships establish the mutual edge (or the viewer is the owner),
  enforce owner-only stories, validate comment strongRefs/CIDs and
  `expiresAt`, and rely on MIME-scoped blob uploads. A shared contract with
  shared conformance fixtures keeps the web BFF and native apps identical
  (#95).
- **Trust boundaries (D16 unchanged):** native tokens and keys are
  device-held, so a chatmo server compromise cannot act as a native user and
  the server does not see native content fetches. The device, OS and app
  bundle enter the trust path; whoever controls the device can use its grants
  until revoked. A compromised server can still serve tampered metadata or
  app updates, relay mail or push notifications; native sign-in keeps PKCE,
  DPoP and state/issuer checks. PDS/space host still read plaintext content;
  native does not change the members-only, not-confidential claim. Handle
  resolution must not default to `public.api.bsky.app` (leaks handles/IPs);
  use a stateless chatmo resolver or direct/DoH resolution.
- **Hardening gates before real apps (#93):** durable Keystore-backed pending
  auth and session storage (the spike's cold-start pending auth failed with
  `Unknown authorization session` because WebView IndexedDB did not survive
  force-stop), backups off for secrets, callback/token log redaction, a
  non-debuggable release smoke test, an own handle resolver, a cross-PDS
  probe (#94: Blacksky's rsky DPoP vs HTTP Message Signatures, Northsky and a
  self-hosted PDS; CORS), and a native stack choice (Capacitor plus native
  plugins vs an alternative). Android first; iOS needs macOS/cloud signing.
- **Migration order:** (0) this decision and docs/issues; (1) #32 publish
  lexicons, narrow scopes, stable native metadata and resolver; (2) #89
  PDS-backed friend/invite state and web BFF migration off SQLite authority;
  (3) native hardening, cross-PDS probe and stack choice, then the Android
  app; (4) optional later web public-client migration. Account deletion is a
  store gate (#97); story deletion stays #92.

Because: the gate proved a device-held public client can use the space scopes
and call PDS/space hosts directly, while the space host only enforces
per-space access. Moving native credentials and eventual friend state out of
the chatmo server removes its largest source of authority without rewriting
the live web app.

Revisit when: a PDS refuses public-client space scopes or DPoP/HTTP Message
Signatures diverge across PDSes, CORS blocks a target PDS, the web app moves
to a public client, invite rendezvous retains more metadata than needed, or
the native hardening/stack review finds Capacitor insufficient.

Sources: AT Protocol OAuth, https://atproto.com/specs/oauth (checked
2026-12-25); AT Protocol Spaces, https://atproto.com/specs/space and
https://atproto.com/guides/spaces (checked 2026-12-25); architecture-gate
spike evidence, 2026-12-24/25.

## D34 - PDS-backed friend state, invite rendezvous and mutual-rule contract (2026-12-25)

Decision (2026-12-25, owner-approved after independent design review): a
friendship is two signed per-member halves in the members' own personal
spaces; pending invitations are ephemeral rendezvous delivery state; the
mutual rule is a shared client/reader contract. Full specification:
[docs/friends.md](../friends.md); design history and review:
[plan/2026-12-25-friend-state-design.md](../../plan/2026-12-25-friend-state-design.md).

- **Authoritative halves:** each member's half is a `space.chatmo.member`
  record in their own repo inside their personal space plus the memberspace
  entry (`putMembers` read+write). A mutual edge exists only when both halves
  verify: the viewer's own membership list + authority roster entry, and the
  counterpart's space readable with the viewer's credential + authority roster
  entry. Rosters are read only from the space authority's repo, never from
  other members' repos. Use the friend DID as the member record rkey (key
  `any`) for idempotent writes; tolerate/repair legacy TID-keyed records.
  There is no server `pending_membership` queue and no cross-user writes.
- **Pending invites are not space records:** space records are readable by
  all mutuals and not by a non-member invitee, public repo records broadcast
  the graph, and a private inbox space type is unnecessary for re-sendable
  state. They live in a thin chatmo rendezvous service (D33 role) with
  minimal metadata (inviter/invitee DIDs or open link, status, timestamps,
  capability-secret hash; no content/tokens), 7-day TTL, immediate delete on
  cancel/ack, scheduled pruning, concrete rate limits, and separate storage
  for scoped backups/account deletion (#97). Link-only open invites are
  offered alongside the DID-addressed mailbox. No `unfriendNotice` in v1.
- **Native rendezvous auth (probe-gated):** native clients obtain an atproto
  service-auth JWT via `com.atproto.server.getServiceAuth` with combined
  audience `did:web:chatmo.space#chatmo` and the rendezvous endpoint `lxm`.
  The native OAuth grant adds a granular `rpc` permission with the combined
  aud (URL-encoded `%23` in the scope). chatmo verifies the JWT itself
  (required exact `lxm`, bounded `iat`/`exp`, `jti` replay, `#atproto` key,
  cached DID resolution, token-type checks); it stores no native session or
  token. Publish `did:web:chatmo.space` at `/.well-known/did.json`. Web BFF
  routes use the existing app session. A live probe on bsky.social must pass
  before implementation; PDSes that refuse the scope/permission fall back to
  link-only invites (also covered by #94).
- **Race-safe accept:** the invitee takes a short server claim lease
  (`pending -> accepting`) before writing its own space half, then confirms
  (`accepted`) or aborts and rolls back (idempotent remove); cancel/decline
  are refused while claimed; lease expiry and crash recovery reconcile from
  invite state and roll back unconfirmed halves. Accepted-but-never-mutual
  halves roll back after the invite TTL.
- **Mutual-rule contract (#95):** shared by web BFF and native clients with
  shared conformance fixtures. Hide on any failed/unverifiable half
  immediately; never show one-sided content. Content rules: authority-authored
  owner-only stories; comment creation requires the writer to verify both
  halves with the story owner; comment display validates the owner's authority
  roster + signed record (a third-party viewer cannot generally read the
  commenter's space) and the target strongRef/CID/active/`expiresAt`;
  commenter-only deletion; profiles/avatars/blobs as specified in
  `docs/friends.md`. Destructive own-half cleanup only for a previously
  verified mutual whose counterpart denies access across repeated syncs with
  a grace period (at least 24 h), never during pending/accept.
- **Unfriend and trust disclosure:** the actor removes their own half
  immediately; the counterpart hides at once on verification failure and
  removes its own half after the grace rule. Until then full revocation is
  not immediate; roster records are visible to all space members and deleted
  records may persist in PDS/space sync history. `docs/trust.md` states these
  and the rendezvous retention/backup exposure.
- **Web BFF migration:** read mutuals from verified rosters, never SQLite
  (landed for web reads 2026-12-25); accepted SQLite rows may have
  zero/one/both halves, so probe and apply the signed-in user's own half while
  sessions are live, drain `pending_membership`, then drop
  `friend_invite`/`pending_membership`. Directed invites replace the old
  one-row-per-pair cross-invite model.
- **Implementation status (2026-12-25):** #95 landed the shared contract,
  fixtures and roster-based web reads; #98 landed the rendezvous, service-auth
  verifier, XRPC/web API and landing; #99 landed the web BFF flow/UI
  (`space.ts`, `friend-local-state.ts`, `legacy-friends.ts`, friends page and
  `/api/invites/accept`), with `friend_invite`/`pending_membership` read-only
  migration input to drop after the production drain check. Local web
  cleanup observations live in the ephemeral `friend_local_state` table (never
  authoritative). Native integration remains with #93/#96.

Because: D33 native clients cannot rely on a server-owned friend graph, the
architecture-gate spike showed space hosts enforce only per-space access, and
the independent review found the original draft's immediate cleanup,
accept/cancel race and service-auth audience details unsafe or wrong. The
revised design keeps accepted friendships durable in members' own PDS records
while limiting the thin server to minimal ephemeral delivery.

Revisit when: the live service-auth/rpc probe fails on bsky.social or a
cross-PDS target (#94), grace-based unfriend cleanup proves too slow or
error-prone, users need operator-blind invite metadata, or a PDS cannot host
the required spaces/memberspaces.

Sources: AT Protocol Permissions, https://atproto.com/specs/permission (checked
2026-12-25); AT Protocol XRPC service auth, https://atproto.com/specs/xrpc
(checked 2026-12-25); service-auth audience proposal/PR, checked 2026-12-25;
D33 and architecture-gate spike evidence.

## D36 - Native app: Capacitor Android-first, in-repo, Keystore-wrapped secrets, on-device handle resolution (2026-12-25)

Decision (2026-12-25, owner-approved): the first native app is an Android
client built as a Capacitor shell with first-party native plugins, kept in
this repository under `native/`. Full design and hardening checklist:
[docs/native.md](../native.md); working note and evidence:
[plan/2026-12-25-native-hardening.md](../../plan/2026-12-25-native-hardening.md).

- **Stack and layout:** Capacitor shell + small first-party native plugins on
  the Capacitor 9 / Vite / TypeScript spike stack (`@atproto/oauth-client`,
  `@atproto/lex`, `@atproto/lex-space`). The app is its own package under
  `native/` with its own build/deps and no imports from `src/server/`; it
  consumes the shared pure contracts (lexicons, payload codec,
  `fixtures/mutual-rules.json`, design tokens). iOS is deferred to post-v1 and
  tracked in #102 (needs an Apple Developer account and macOS/cloud signing).
- **Identity:** display name `chatmo`; Android applicationId `space.chatmo`
  (permanent; derived from the owned domain); custom callback scheme
  `space.chatmo:/callback`; OAuth `client_name` chatmo; stable public-client
  metadata at `https://chatmo.space/native/client-metadata.json` and App Links
  (#96). The release signing key stays with the owner and never enters the repo
  or CI artifacts.
- **OAuth client and secret storage:** build on the core
  `@atproto/oauth-client` with custom native-backed session/state stores and a
  runtime plugin (not `BrowserOAuthClient`'s IndexedDB database). Every secret
  - pending authorization state/PKCE verifier, session JSON/tokens, and the
  DPoP private key - is encrypted at rest under a non-exportable Android
  Keystore AES-256-GCM key and decrypted only into app memory when the SDK
  needs it; never in WebView storage, backups, logs or crash output. Pending
  auth and session restore must survive process death/force-stop. The DPoP key
  is a JS-generated P-256 key wrapped by the same store for v1; a
  hardware-bound non-exportable Keystore DPoP signer (a custom
  `RuntimeImplementation.createKey` / `Key.createJwt` subclass signing via the
  native bridge) is the documented hardening upgrade if/when that is worth the
  extra custom-SDK work.
- **Handle resolution:** on-device direct resolution - HTTPS
  `https://<handle>/.well-known/atproto-did`, then DNS TXT
  `_atproto.<handle>` through a small native helper (system resolver, or a
  chosen DoH endpoint); never default to `public.api.bsky.app`, and no chatmo
  handle-logging resolver in v1.
- **Release hardening:** backups off or explicit backup/data-extraction rules
  excluding secrets; no cleartext traffic; release build non-debuggable;
  callback URL/auth-code/token log redaction; WebView locked to the local app
  bundle origin (no arbitrary navigation, no mixed content, WebView debugging
  off in release); minimal exported components. Release smoke on an API 37
  emulator and the physical S23 covers pending-auth force-stop survival,
  refresh/rotation, upload/story/media, credential renewal, invite
  service-auth, sign-out/revocation, backup exclusion and a logcat scan; the
  evidence is recorded without secrets.
- **v1 scope:** Android only, verified on bsky.social only. The cross-PDS
  public-client probe (#94) is deferred by the owner until after v1 launch
  (the web BFF remains the fallback for other PDS hosts); revisit before
  promoting cross-PDS native support or widening the store release.
- **Account deletion and metadata:** device-wipe and server-state deletion are
  #97; App Links/assetlinks and native metadata are #96.

Because: the architecture-gate spike proved Capacitor + the official TS SDKs
on the emulator and an S23 while exposing the real gaps (IndexedDB secrets,
pending-auth loss on force-stop, debug leaks, third-party handle lookups).
Keystore-wrapped secret storage closes the at-rest/backup/IndexedDB gaps with
the least custom-SDK risk and leaves a clean upgrade path to a hardware-bound
DPoP signer; on-device handle resolution avoids creating a central handle log;
an in-repo `native/` package keeps shared lexicons, contracts and fixtures
atomic for a single maintainer, and can be extracted later.

Revisit when: WebView performance/security or store policy forces a stack
change; a hardware-bound DPoP signer is wanted or a WebView compromise becomes
a material concern; the iOS signing path is available (#102); cross-PDS
support is scheduled (#94) or a non-bsky PDS fails with the public client.

Sources: [plan/2026-12-25-architecture-gate.md](../../plan/2026-12-25-architecture-gate.md),
`@atproto/oauth-client` 0.12.0 / `@atproto/jwk` 0.9.0 interfaces inspected
2026-12-25; AT Protocol OAuth https://atproto.com/specs/oauth and handle
resolution https://atproto.com/specs/handle (checked 2026-12-25).

## D38 - Native v1 feature architecture: shared contracts, direct data layer, plain-TS screens (2026-12-25)

Decision (2026-12-25, owner-approved after a decision-by-decision design
walkthrough): the Android v1 app (D36) is built as a layered native client on
the direct PDS/space path (D33): pure shared contracts at the repo root, one
typed native data layer, and plain-TS screens. No feature UI is ported from
the Astro web app; product behaviour (D18, D31, D32, D34, D35) is matched, not
the web markup. Working plan and slice list:
[plan/2026-12-25-native-v1.md](../../plan/2026-12-25-native-v1.md).

- **Shared pure contracts (`shared/`):** the zero-dependency pure modules move
  from `src/server/` to a top-level `shared/` folder - `payload.ts`,
  `mutual-rules.ts`, `image-type.ts`, `media-limits.ts` - plus a
  platform-neutral `story-submission.ts` (Web Crypto instead of `node:crypto`).
  `src/server/*.ts` re-export them so web code and tests keep their imports.
  Native imports only `shared/`, the generated `src/lexicons/` and `fixtures/`
  (`fixtures/mutual-rules.json`, design tokens); a native unit test forbids any
  `src/server/` import. Lexicons stay generated into `src/lexicons/` by
  `pnpm lex:build` (D14/D29); web-only helpers stay in `src/server/`.
- **Native data layer (`native/src/data/`):** one module per contract, unit-
  testable with injected fetch/agent fakes.
  - `session`/`credentials`: one session object per signed-in DID; one
    session-scoped space credential provider caching a credential per space
    URI, reusing it until the SDK's `needsRenewal` (~60 s before the ~600 s
    lifetime), single-flighting concurrent mints and supporting `renew` (the
    spike's per-call recreation bug is excluded by construction).
  - `spaces`/`records`: personal space
    `at:space/<did>/space.chatmo.community/self`, lazy create with the
    memberspace policy, opening other spaces, typed
    `space.chatmo.story|storyComment|member|profile` reads/writes via
    `@atproto/lex`/`@atproto/lex-space`, blob upload/fetch with the shared
    magic-byte and 10 MiB checks.
  - `identity`: on-device handle/DID resolution (D36 resolver), DID document ->
    handle + PDS, public `app.bsky.actor.profile/self` record and avatar bytes
    with bounded positive/negative caches; never `public.api.bsky.app`.
  - `stories`/`comments`/`cleanup`: mirror the web BFF's observable rules
    (`src/server/space.ts`): own + verified-mutual story feed, non-owner story
    records ignored, only active (`expiresAt > now`) stories shown, D32
    submission-id rkey idempotent create, comment creation only by the owner or
    a verified mutual against the matching story URI/CID with the copied
    `expiresAt`, comment display limited to the owner's roster, own expired
    stories/comments cleaned up opportunistically (best effort, own repo only).
  - `friends`: D34 halves in the member's own space - `putMembers` (read+write)
    then the authority `space.chatmo.member` record keyed by the friend DID;
    removal `removeMembers` then delete matching records; repair pass for
    missing/stale/duplicate records; accepted outgoing invites apply the own
    half and ack; mutual verification only from the authority roster (authority
    repo only) plus the viewer's own members list and the counterpart's
    readable space + roster; hide immediately on any failed half; grace
    cleanup (>=24 h, >=2 syncs, previously verified) driven by a non-secret
    app-private local observation store.
  - `invites`: rendezvous XRPC client for the 8 `space.chatmo.invite*`
    endpoints with a per-NSID service-auth JWT from
    `com.atproto.server.getServiceAuth` (`aud=did:web:chatmo.space#chatmo`,
    cached ~50 s); claim -> write own half -> confirm, abort and roll back on
    failure, crash/TTL reconciliation. Native v1 supports targeted invites by
    handle/DID only; open-link invites stay web (#77), and PDSes refusing the
    rpc scope/service-auth fall back to web invites (#94).
  - `errors`: classify failures (definitive denial, scope/auth, transient) with
    timeouts and bounded retry; never log URLs, tokens or response bodies.
- **Native UI (`native/src/screens/`, `native/src/views/`):** plain TypeScript
  + DOM screens (no client framework added for v1) with pure typed view models
  per screen (loading / signed-out / error / empty / ready, explicit `now`) so
  logic is unit-tested without a DOM. Behaviour follows D18/D31/D32/D35 in
  native form: onboarding/sign-in, stories rail, expanded story photo view
  with the comments/chat sheet, composer (native camera/gallery via
  `@capacitor/camera` if its hardening audit passes, else a first-party picker
  plugin; preview, caption, submit lock, D32 submission id), and the profile
  hub (identity, friends/invites, settings sign-out). Design tokens come from
  the `design/tokens.json` output; the auth status screen becomes the
  signed-out/onboarding surface and diagnostics leave the release UI.
- **Local state:** secrets stay only in the Keystore-backed secret store
  (D36). Non-secret caches (DID documents, handles, public profiles, OAuth
  metadata, friend cleanup observations) live in app-private storage and are
  shape-validated on read; nothing authoritative is cached.
- **Explicitly out of v1:** own-story deletion (#92, deferred until shared
  web+native delete semantics are designed), invite links/deep links (#77),
  account deletion/device wipe (#97), iOS (#102), cross-PDS (#94).
- **Tests:** native Vitest unit/contract suites (fake space host, fetch, clock,
  secret store; shared fixtures and shared pure modules), the native CI job,
  and live two-account emulator/S23 flows (chatmotest1/chatmotest2) for
  sign-in, mutual invite, stories/comments/media, renewal, force-stop restore,
  sign-out/revoke and logcat/backup sweeps. Shared-contract changes also run
  the web suites.

Because: D36 landed a hardened auth shell; the native app cannot use the web
BFF, and porting Astro markup would fight the no-server, no-framework
constraints. One shared pure contract plus one typed data layer keeps the
native client's rules identical to the web BFF (the D34 mutual rule, D32
idempotency, payload and media limits), while pure view models and plain DOM
keep the UI testable and small.

Revisit when: a second native UI framework is wanted, pure contracts outgrow
relative `shared/` imports (then publish an internal package), the WebView
blocks a required native interaction, or a PDS refuses the
public-client/service-auth path (#94).

Sources: D33/D34/D36 above; [docs/friends.md](../../docs/friends.md);
AT Protocol Lexicon https://atproto.com/specs/lexicon and Space
https://atproto.com/specs/space (checked 2026-12-25).
