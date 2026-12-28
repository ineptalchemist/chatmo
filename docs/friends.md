# Friends, invites and the mutual rule

Status: settled and implemented for the web BFF (D34, 2026-12-25;
#95/#98/#99). Web BFF reads verify friendships from authority rosters +
membership for the mutual rule (feed, comments, avatars, blobs, friend list;
`shared/mutual-rules.ts` (re-exported by `src/server/mutual-rules.ts`) and `space.ts`). The thin rendezvous service,
service-auth verifier, native XRPC routes, web-session API, capability-link
landing and the web UI invite/accept/decline/cancel/unfriend flow are
implemented; legacy SQLite friend rows are read-only migration input until
drained and dropped. Native integration is implemented under D38 (direct
rendezvous calls via service-auth, targeted invites only in v1;
`native/src/data/friends.ts`, `invites.ts`, `native/src/screens/profile-screen.ts`)
and live-verified on the emulator and the S23 (2026-12-26, `docs/native.md`).
Related: D33 (native direct clients), D17/D18 (personal story spaces and the
original handshake), issues #89, #95, #98, #99, #77, #32, #93, #96, #97.
Direct messages (D39, [messages.md](messages.md)) are mutual-gated and live in
separate per-author `space.chatmo.direct` outboxes; the friend lifecycle hooks
below also maintain direct-space membership.

## Model

- Each account owns one personal space,
  `at:space/<did>/space.chatmo.community/self`, on its own PDS.
- **Friendship half:** a member's half of a friendship is a
  `space.chatmo.member` record (`subject`: friend DID, `role: "friend"`,
  `addedAt`) in their own repo inside their own personal space, together with
  the memberspace entry granting that friend read + write
  (`putMembers`). It is durable in the member's PDS and survives losing or
  switching app instances.
- **Direct-message spaces (D39):** a verified mutual writes
  `space.chatmo.message` records in their own `space.chatmo.direct` outbox for
  that pair; the peer is a read-only member. Accepting or re-friending also
  adds the peer read-only to the actor's own direct outbox when it exists
  (best effort, missing-space tolerant), and unfriend removes that membership
  ([messages.md](messages.md)).
- **Mutual edge:** a friendship exists only when both members' halves verify
  (see the contract below). One-sided state is pending, never mutual.
- **Pending invites are delivery state, not friendship state.** They live in a
  thin chatmo rendezvous service with a short TTL, plus device-local state.
  Accepted friendships live only in the two signed space halves; losing the
  rendezvous or an app instance can lose a pending invite (it can be re-sent),
  never an accepted friendship.
- **No server applies another member's half.** Each client writes only its
  own space's membership/roster. There is no server `pending_membership`
  queue and no cross-user session use.

The architecture-gate spike showed that a space host enforces access per
space only: one-sided membership lets B read and comment in A's space while A
cannot read B's. The mutual rule is therefore a client/reader responsibility,
not something the host enforces.

## Roster record

- Shape is unchanged (`lexicons/space/chatmo/member.json`, key `any`):
  `{ "subject": <did>, "role": "friend", "addedAt": <datetime> }`.
- **Read only the space authority's repo.** `space.chatmo.member` is a
  collection in `space.chatmo.community`, so write members can create records
  in their own repo inside the owner's space. Only records in the owner's repo
  (`repo = space authority DID`) are roster entries; every other repo's
  member records are ignored.
- **Key convention:** use the friend's DID as the record rkey (valid under key
  `any` for the blessed DID methods), so create/delete are idempotent and
  duplicates cannot accumulate. Tolerate and repair legacy TID-keyed member
  records: dedupe by `subject`, delete all matching keys when removing a
  friend, and run a repair pass on sync if membership and roster disagree.
- Write order: `putMembers` first, then the member record; removal:
  `removeMembers` first, then delete the member record(s). A partial failure
  is repaired on the next signed-in sync: a member without a valid roster
  record completes the add (DID-keyed record), a roster record without
  membership is deleted (completes the removal), and duplicate records for a
  friend collapse to the DID-keyed record. No server queue stores it; the web
  BFF runs the repair pass in `reconcileOwnFriendChanges` (`space.ts`).
- The owner's half is verified from the owner's own membership list
  (`MemberspacePolicyManager.listMembers()`/`members()` in `@atproto/lex-space`)
  plus the authority roster record. For the counterpart's half, a non-authority
  cannot list their members, so readability of their space with the viewer's
  credential plus their authority roster record is the verification.
- Roster records are space records: every member of a space can read the
  owner's roster records. `docs/trust.md` discloses this and that deleted
  records may persist in PDS/space sync history.

## Mutual-rule contract (#95)

Shared by the web BFF and native clients, with shared conformance fixtures
(`fixtures/mutual-rules.json`, pure evaluator `shared/mutual-rules.ts`,
re-exported by `src/server/mutual-rules.ts`; unit coverage in `mutual-rules.unit.test.ts`).

### Verification predicate

```
mutual(viewer, other):
  viewer == other -> self (not a mutual check)

  ownHalf   = viewer's personal space membership list includes `other`
              (read + write putMembers entry)
              AND viewer's authority-repo roster has a valid member record
              with subject == other
  otherHalf = other's personal space is readable with viewer's credential
              (the space host enforces membership)
              AND other's authority-repo roster has a valid member record
              with subject == viewer

  mutual = ownHalf && otherHalf
```

- Never infer mutual from a single side's roster, a profile copy, a follow, a
  cached list, or a SQLite row. If either half is missing or unverified, the
  viewer treats the other member as non-mutual for that read.
- Every client applies the same predicate before rendering or acting on
  mutual-only content.

### Content and action rules

- **Stories:** only `space.chatmo.story` records authored by the space
  authority in its own personal space; non-owner story records are ignored;
  only `expiresAt > now` stories are active. The owner sees their own stories
  (D30 own-story comments included).
- **Comments:** creation requires the writer to be the story owner (D30) or
  a verified mutual of the story owner (both halves verified by the writer);
  the strongRef target (story URI + CID) must resolve to an active owner story
  in that space and `expiresAt` must copy/match it. Display for a viewer (the
  owner or a verified mutual of the owner) validates the record, target,
  expiry and that the commenter is in the **story owner's authority roster**
  (or is the owner). A third-party viewer is not a member of the commenter's
  space and cannot read the commenter's own half; the owner's roster plus the
  signed comment record is the readable gate, and the writer enforces the
  mutual rule at creation. Comments are hidden once expired, the story is gone,
  or the author leaves the owner's authority roster (the owner removes it on
  unfriend; grace cleanup hides it after the counterpart detects removal).
  Only the commenter deletes their own comment record; the story owner cannot
  delete another repo's record and hides comments by expiry or roster/membership
  removal.
- **Profiles and avatars:** profile/self copies read from inside the viewer's
  accessible spaces; public profile lookups use public endpoints; avatar
  requests require a signed-in viewer and membership/mutual as today (#76).
- **Blobs:** fetched with a space credential + membership, with image
  MIME/size/magic-byte checks; the web BFF proxies `/media` and `/avatar`,
  native clients fetch directly with their own space credential (D33).
- **Failures:** a failed/unverifiable half is hidden immediately for that
  read; transient PDS/network errors never delete membership or roster
  records. Content from a one-sided member is never rendered.

### Destructive cleanup and unfriend

- Unfriending by A: A removes B from A's space (`removeMembers`) and deletes
  A's authority roster record(s) for B immediately; B can no longer read A's
  space, and A's client hides B at once via the mutual check.
- B's cleanup is eventual: when B verifies the edge and sees the other half
  definitively denied, B hides A immediately. B removes A from B's own
  space/roster only when the edge was **previously verified mutual** and the
  denial persists across at least two syncs separated by a grace period (at
  least 24 hours; syncs run on Friends page loads and story feed loads);
  never during a pending or in-flight acceptance. (A single
  denial is ambiguous during the accept window and for transient errors, so
  destructive cleanup requires the grace confirmation.)
- **Direct-message membership (D39):** `addMemberInOwnSpace` and
  `removeMemberFromOwnSpace` also add/remove the friend in the actor's own
  `space.chatmo.direct` outbox for that pair (best effort, missing-space
  tolerant). Unfriend therefore removes the peer's read-only direct membership
  on the actor's side immediately, covering accept, unfriend and the D34 grace
  cleanup; sending, thread reads and inbox listing are gated on verified
  mutuals, and the web UI hides the thread on both sides at once. New
  credential mints for the removed peer are refused immediately, while an
  already-issued credential (plus the BFF cache) can keep reading for up to
  ~10 minutes; the counterpart's outbox membership ends at their grace cleanup
  (>= 2 syncs + 24 h). Re-friending restores the peer's read-only membership in
  the actor's own outbox on the friend-add path or when a thread is opened
  ([trust.md](trust.md), [messages.md](messages.md)).
- Until B applies its half, A may still technically hold membership in B's
  space; `docs/trust.md` states this and that deleted records may persist in
  PDS/space sync history.
- No `unfriendNotice` message is sent in v1; B's next sync verification plus
  grace cleanup is the mechanism. A small authenticated notice can be added
  later if faster revocation is needed.
- Accepted-but-never-mutual invites: if the invitee applied its half after an
  accepted response and the inviter's half never appears before the invite TTL
  (7 days), the invitee's client hides the counterpart and rolls back its own
  unverified half (idempotent remove), so stale one-sided memberships do not
  linger. The invitee can re-invite.

### Caching and performance

- Per-request memoization of verification results plus a short-TTL bounded
  cache (invalidated on local accept/unfriend/notice actions); keep the
  existing viewer+space credential cache. Roster verification is combined with
  the same reads used to load stories/comments where possible.
- Negative/error results are cached only very briefly.

### GET-side-effect policy (web BFF, #159)

Routine web BFF `GET` routes must not trigger unbounded PDS/space writes or
repeat full repair scans on every navigation. Each GET-triggered maintenance
path has an explicit trigger, freshness/cooldown rule, and invalidation boundary:

| Path | Triggered by | Policy | Invalidation / concurrency |
|---|---|---|---|
| `reconcileOwnFriendChanges` | `/stories`, `/messages`, `/profile`, `getFriendsState` | Local SQLite checks (`pending_membership`, accepted invites, legacy drain) run synchronously on `/stories`, `/messages`, `/profile` (0 PDS calls when empty). `repairOwnHalf` is gated by a per-viewer `clock()`-based 5-minute cooldown on `/stories` and `/messages`, and runs unconditionally on `getFriendsState`. | Cooldown invalidated synchronously on local friend writes (accept, unfriend, invite ack, legacy drain). |
| `maybeCleanupOwnHalf` | `/stories`, `getFriendsState` | `verifyMutual` stays fail-closed on every read (non-mutual content is never rendered). `readOtherHalfDetailed` during the 24h D34 grace window is gated by a per-pair `clock()`-based 60s probe cooldown. | Keyed by `(viewerDid, peerDid)`; transient errors do not advance destructive cleanup. |
| `repairOwnDirectMembership` | `/messages/[did]` thread `GET` | Bounded `(did, peerDid)` verified-membership cache. On cache miss, check `manager.getMembers()` and write `putMembers` only if `peerDid` is missing. | Invalidated synchronously on `unfriend`, `removeFriendFromDirectSpace`, and `sendDirectMessage`. |
| `deleteExpiredStories` | Story feed / profile `GET` | Awaited only when `cleanup.length > 0` (no-op when nothing is expired). | Deletes bound-parallelized at `SPACE_READ_CONCURRENCY`. |
| `syncOwnProfileCopy` & `fanOutOwnProfileCopy` | Profile / friend actions | `syncOwnProfileCopy` is removed from the `getFriendsState` critical path; driven from `putProfile` + `applyOwnHalf` / `acceptInvite` (or non-blocking best-effort). | `fanOutOwnProfileCopy` bounded with `mapBounded(..., SPACE_READ_CONCURRENCY)`. |
| `stories.astro` expanded-carousel comments | `/stories` `GET` & slide navigation | SSR renders comments only for the selected slide; navigating slides fetches comments on demand via authenticated `GET /api/stories/comments`. | Enforces the same mutual-rule and roster gates per request. |
| `astro.config.mjs` prefetch | Client navigation | Stays `prefetch: false` until Slice 4 (viewer-partitioned invalidation for `private, no-store` personalized HTML). | Re-evaluated only after Slice 3 and Slice 4 land. |

### Short-lived read-cache & invalidation policy (web BFF, #160)

Short-lived in-memory read caches in the web BFF accelerate repeat navigation
within a single process without delaying access-control checks or serving stale
mutations. Every cache is bounded, viewer-partitioned (keys include viewer DID,
target/subject/kind, and required epoch), and uses deterministic `clock()` TTLs
(5s–30s). `verifyMutual` remains fail-closed on every gated read before any
cached content is served.

| Trigger / event | Scope & invalidation | Freshness / SWR policy |
|---|---|---|
| Local friend accept / unfriend / invite ack (`acceptInvite`, `unfriend`, `applyOwnHalf`, `repairOwnHalf`, legacy/outgoing acks) | Synchronous invalidation of friend-graph and peer read caches + `viewerEpoch` bump for both sides. | No SWR. |
| Invite create / cancel / decline (`inviteFriend`, `cancelInvite`, `declineInvite`) | Synchronous invalidation of `friendsStateCache` + `invalidateFriendReadCaches`. | No SWR. |
| Profile save (`putProfile`) | Synchronous invalidation of `avatarCacheEpoch`, `ownProfileCache`, subject `peerProfileCache`, `feedEpoch`, and `storyFeedCache`. | No SWR for own/space profile (`public-profiles.ts` retains SWR for public Bluesky fallback only). |
| Home save / delete (`putHome`, `deleteHome`) | Synchronous invalidation of `ownHomeCache` + subject `peerHomeCache`. | No SWR. |
| Story create / delete | Synchronous invalidation of `storyFeedCache` + `feedEpoch`; story deletion also bumps `commentsEpoch` and invalidates `storyCommentsCache` visibility. | No SWR. |
| DM send / delete | Synchronous invalidation of `directProbeCache`, `directThreadCache` (both directions), `directThreadsCache` (both directions), and `ownDirectSpaceUrisCache`. | No SWR. |
| Slice 5 DM send replay | `sendDirectMessage` invalidates `invalidateDirectThreadPair` on both new writes and replayed winners; delete is a missing-record/absent-outbox tolerant no-op but always invalidates the same pair. | Replay returns the original record and no second write. |
| Slice 5 story comment | `storyCommentsCache` is bounded (128 entries), viewer-partitioned, and uses the normal short read TTL. New `createStoryComment` writes and story deletion bump `commentsEpoch`; unfriend/removal and `clearViewerCaches` invalidate affected comment visibility. Replay performs no write and does not invalidate. | No SWR; errored reads are never cached. `listStoryComments` reads at most 64 repos, 50 valid matching comments per repo, and returns at most 200 sorted comments. |
| Counterpart external change | Bounded `clock()` TTLs (5s–30s); `verifyMutual` always runs fail-closed before serving gated reads (`directThreadCache`, `peerHomeCache`). | No SWR on mutual gate, DMs, or feed. |
| Grace cleanup (`maybeCleanupOwnHalf`) | Synchronous removal invalidation + `viewerEpoch` bump. | No SWR. |
| Session revocation / auth lifecycle (`logout`, `signOutEverywhere`, `oauth/callback`, `resolveViewer` error/miss) | `clearViewerCaches(did)` clears `invalidateVerifiedOAuthSession(did)`, `spaceCredentialCache`, and viewer caches (`restoreVerifiedOAuthSession` stays request-local only). | No SWR; fail-closed on missing/revoked session. |
| Process restart & `clock()` TTL expiry | In-memory only, disposable across restarts; deterministic `clock()` expiry. | Cold miss re-reads authoritative PDS/space state. |

`astro.config.mjs` stays `prefetch: false` in Slice 4 (client-side speculative
prefetch of personalized `Cache-Control: private, no-store` HTML remains
disabled).

## Pending invites and the thin rendezvous

Pending invites cannot live in a space record: all space members (mutuals)
can read space records, leaking who is being invited, and the invitee is not
yet a member so cannot read the inviter's space. A public repo record would
broadcast the invite graph. A second private inbox space type is extra scope
and publication cost for a short-lived, re-sendable object. Pending invites
therefore live in a small stateful chatmo rendezvous service (D33's thin
server role), with minimal metadata and no content.

### Data

| Field | Invite |
|---|---|
| `id` | random opaque id, unguessable (>=128 bits) |
| parties | `inviterDid`, optional `inviteeDid` (null = open link invite) |
| times | `createdAt`, `expiresAt`, `respondedAt` |
| status | `pending` / `accepting` (short claim lease) / `accepted` / `declined` / `cancelled` / `expired` |
| responder | `responderDid` when accepted/claimed |
| link | hash of an optional capability secret (secret never stored or logged) |

No message body, content, tokens, space credentials or authoritative friend
graph. Invited/friendship halves are never derived from rendezvous rows.

### Authentication

- **Web BFF:** existing opaque `app_session` cookie; the server already knows
  the signed-in DID and calls the rendezvous store server-side. No new web
  scope.
- **Native clients:** atproto **service-auth JWT** from the member's PDS:
  `com.atproto.server.getServiceAuth` with `aud` =
  `did:web:chatmo.space#chatmo` and `lxm` = the rendezvous endpoint NSID.
  The OAuth grant includes a granular `rpc` permission with the same combined
  audience, URL-encoded in the scope string, e.g.
  `rpc:<nsid>?aud=did:web:chatmo.space%23chatmo` (or
  `rpc?lxm=<nsid1>&lxm=<nsid2>&aud=did:web:chatmo.space%23chatmo`).
  Bare-DID audience is invalid for OAuth `rpc` scopes; the JWT `aud` is the
  combined `did#service` string. No chatmo session or token is stored for
  native; the JWT is short-lived and audience-bound.
- **Verifier requirements:** require `iss` DID and `aud` exact match, require
  the `lxm` claim present and equal to the endpoint NSID, bound `iat`/`exp`
  (PDS default ~60 s; max 1 h with lxm), enforce `jti` replay protection,
  accept only the issuer DID document's `#atproto` verification method, reject
  OAuth access-token types (`at+jwt`, `refresh+jwt`, `dpop+jwt`), resolve DIDs
  with caching/single-flight/safe fetch, and rate-limit. Observed token header
  on bsky.social: `{ "alg": "ES256K", "typ": "JWT" }` with no `kid`; the
  verifier must read the issuer's `#atproto` Multikey. Do not assume
  `@atproto/lex-server`'s `serviceAuth()` helper accepts the combined `aud` as
  currently written; implement/verify a chatmo verifier and tests. Clients
  cache per-endpoint service tokens for roughly 50 seconds.
- **Service identity:** `did:web:chatmo.space` is served at
  `https://chatmo.space/.well-known/did.json` with the `#chatmo` service entry
  (`type: ChatmoService`, endpoint `https://chatmo.space`; published
  2026-12-25).
- **Capability links:** `https://chatmo.space/invite/<id>#<secret>` (secret
  >=128 bits, stored only as a hash, constant-time compare, single-use).
  Fragments are not sent to servers; the invite landing page uses a minimal
  inline script to read the fragment and POST it in the request body (with
  `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, no third-party
  assets), or puts the secret in a path with equivalent log redaction/no-store
  headers. Open-invite responses must present the capability secret; targeted
  invites only accept the addressed DID (link secret optional).
- **Probe gate (passed 2026-12-25 on bsky.social):** using temporary public
  native metadata (loopback redirect) and `chatmotest1.bsky.social`, consent
  granted 19 scopes including `rpc:space.chatmo.inviteList?aud=...`; the token
  was scoped to the caller DID + PDS. `getServiceAuth` returned 200 with a
  60 s ES256K JWT (`typ: JWT`, no `kid`) whose `iss` matched the caller DID,
  `aud` was `did:web:chatmo.space#chatmo`, `lxm` was
  `space.chatmo.inviteList`, and `jti` was present; the chatmo verifier
  accepted the signature against the issuer's DID document `#atproto` key.
  Wrong lxm, bare aud and missing lxm each returned 403 `ScopeMissingError`.
  The temporary metadata was removed and sign-out revoked the grant. PDSes
  that do not support the `rpc` scope/service auth fall back to link-only
  invites (#94).
- **PDS enforcement assumption:** OAuth callers are checked against the `rpc`
  scope by the PDS; legacy app-password credentials can mint service-auth
  tokens for arbitrary audiences, so this must be recorded in the trust model
  and checked cross-PDS (#94).

### Method NSIDs

Rendezvous XRPC NSIDs use the existing `space.chatmo` authority

- `space.chatmo.inviteCreate`
- `space.chatmo.inviteList`
- `space.chatmo.inviteClaim`
- `space.chatmo.inviteConfirm`
- `space.chatmo.inviteAbort`
- `space.chatmo.inviteDecline`
- `space.chatmo.inviteCancel`
- `space.chatmo.inviteAck`

The #98 live probe used the single endpoint scope
`rpc:space.chatmo.inviteList?aud=did:web:chatmo.space%23chatmo` in temporary
native metadata (removed after the probe).

The eight method schemas are authored in `lexicons/space/chatmo/invite*.json`
(`inviteCreate.json`, `inviteList.json`, `inviteClaim.json`,
`inviteConfirm.json`, `inviteAbort.json`, `inviteDecline.json`,
`inviteCancel.json`, `inviteAck.json`; `inviteList` is a query, the other seven
are procedures). They are published as `com.atproto.lexicon.schema` records
from the same publisher account as the record schemas (2026-12-26, #112); see
`docs/development.md` "Publishing lexicons".

### Rendezvous API implementation (2026-12-25, #98)

- **Store:** `src/server/rendezvous.ts` opens a separate SQLite database
  `data/chatmo-rendezvous.sqlite` (0600, WAL) with `rendezvous_invite`,
  `rendezvous_rate` (per-DID and SHA-256-hashed per-IP create buckets, 24 h
  window) and `rendezvous_cooldown` (unordered pair, 24 h). Invite ids are
  128-bit base64url; open-link secrets are 256-bit base64url returned once and
  stored only as SHA-256 hex, compared in constant time. The store is pruned on
  every operation (throttled) and by an unref'd 10-minute timer in
  `src/server/rendezvous-runtime.ts`; defaults are 7-day pending TTL, 2-minute
  claim lease, 7-day terminal retention, 20 creates/DID/day, 60 creates/IP/day,
  5 pending outgoing, 5 pending open links, 24 h cooldown, 50,000-row cap.
  `cancelled` is an immediate delete (no row); expired leases revert to
  `pending`; terminal rows are removed by inviter ack or retention.
- **Verifier:** `src/server/service-auth.ts` requires `Authorization: Bearer
  <JWT>`, checks `iss` (DID), exact `aud` (`did:web:chatmo.space#chatmo`),
  required `lxm` == endpoint NSID, `iat`/`exp` (positive lifetime <= 1 h,
  default 60 s, 60 s skew for future `iat`), `jti` presence and replay (keyed by
  issuer + jti until `exp`), header `alg` matching the issuer `#atproto` key
  (`ES256K`/`ES256`), no non-`JWT` `typ` (rejects `at+jwt` etc.), optional `kid`
  only if `#atproto`/`<iss>#atproto`, and signature over the exact signing
  input. DID documents are resolved lazily through `@atproto-labs/did-resolver`
  (cached) with a 5 s timeout and a safe fetch (HTTPS default port only,
  public unicast IPs only, redirects rejected). Errors map to 401/503 without
  detail.
- **Native XRPC:** `src/pages/xrpc/[nsid].ts` exposes the eight NSIDs at
  `https://chatmo.space/xrpc/<nsid>` with the fields above. `inviteList` is
  `GET` (query `direction=incoming|outgoing|all`, `limit` 1..100, `cursor`);
  the other seven are `POST` with a JSON object body, max 16 KiB. Responses are
  JSON `Cache-Control: no-store`; CORS allows `*`, `GET, POST, OPTIONS`,
  `authorization, content-type` for the WebView client. `create` takes
  `{ inviteeDid?: string }` (omit/null = open link) and returns
  `{ invite, secret: string|null, reused }`; `claim`/`abort`/`decline` take
  `{ id, secret? }`; `confirm`/`cancel`/`ack` take `{ id }`; single-invite
  actions return `{ invite }`, `cancel` returns `{ id, status: 'cancelled' }`,
  `ack` returns `{ id, acknowledged: true }`. Invite views are
  `{ id, inviterDid, inviteeDid, status, createdAt, expiresAt, respondedAt?,
  claimExpiresAt?, requiresSecret }`, and lists return
  `{ invites, nextCursor? }`. Errors are JSON `{ error, message }` with 400
  `InvalidRequest`, 404 `NotFound`, 409 `Conflict`, 429 `RateLimited`, 401
  `Unauthorized`, 503 `ServiceUnavailable`, 413 `PayloadTooLarge`.
- **Web-session API:** `src/pages/api/invites/[action].ts` +
  `src/server/rendezvous-web.ts` expose the same actions on
  `/api/invites/<create|list|claim|confirm|abort|decline|cancel|ack>` using
  the `sid` app-session cookie resolved server-side (never a DID in the body).
  It is same-origin only (no CORS headers), requires `application/json` for
  POSTs, and returns the same JSON shapes/errors.
- **Capability landing and accept:** `src/pages/invite/[id].astro` is a
  self-contained page (no third-party assets, nonce-based CSP for its single
  inline script and style, `Referrer-Policy: no-referrer`, `Cache-Control:
  private, no-store`). Its script keeps the fragment in `sessionStorage` for
  the tab, removes it with `history.replaceState`, validates the secret, and
  POSTs `{ id, secret }` to `/api/invites/accept`
  (`src/pages/api/invites/accept.ts`). The endpoint claims the invite, writes
  only the signed-in visitor's own half, confirms (or aborts and rolls the
  half back) and rolls back if confirmation is rejected. A 401 asks the
  visitor to sign in and return in the same tab; a successful accept shows a
  Go to profile link (`/profile`, D35). `/profile` posts use the same server-side accept path
  with the targeted invite id.

### States and flows

1. **Create:** inviter's client resolves a handle to a DID with its own
   resolver, calls `inviteCreate` (targeted `inviteeDid` or open link). The
   server stores a `pending` invite and returns its id + optional link secret.
   No space writes.
2. **List:** authenticated DID lists incoming/outgoing invites where it is a
   party, with pagination and rate limits.
3. **Accept (race-safe):**
   - invitee calls `inviteClaim(id)` -> server atomically moves
     `pending` -> `accepting` with a short lease (~2 minutes) and binds the
     responder DID; cancel/decline are refused while the claim is live.
   - invitee writes its own half: `putMembers(inviter)` + authority
     `space.chatmo.member` record for the inviter (and its own profile copy
     later when membership allows).
   - invitee calls `inviteConfirm(id)` -> `accepting` -> `accepted` (only the
     claim owner, before the lease expires).
   - if the space write fails or confirmation is rejected, the invitee calls
     `inviteAbort(id)` (returns to `pending` or cancels as appropriate) and
     rolls back its own half (removeMembers + delete member record,
     idempotent), unless the invite was accepted by a concurrent attempt.
     Lease expiry without confirm returns the invite to `pending`. Before
     writing its half the invitee records a pending-half marker expiring with
     the claim lease; after a crash the next signed-in sync keeps the half if
     an accepted invite exists (the marker moves to the invite TTL) and
     otherwise rolls the unconfirmed half back once the lease has expired
     (the invite itself stays pending so accept can be retried).
   - the inviter's client learns of acceptance from `inviteList` (or by
     probing the invitee's space roster for a pending target) and applies the
     inviter's own half; then the mutual check passes both ways.
4. **Decline:** invitee moves `pending` -> `declined`; no space writes.
5. **Cancel:** inviter moves a still-`pending` invite -> `cancelled` (refused
   while `accepting`; if already `accepted`, the inviter must apply its half
   or unfriend later). Cancelled invites are deleted immediately.
6. **Expiry:** pending/accepting invites expire after 7 days (lease expiry
   returns to pending); clients roll back unconfirmed halves.
7. **Cross-invites:** two opposite-direction invites are two consents; both
   halves may be applied independently and converge to one mutual edge. There
   is no single-pair SQLite row anymore; duplicate invite statuses are
   harmless and closed when the edge verifies.
8. **Unfriend:** see the destructive-cleanup section above; no notice in v1.

### Limits and retention (v1 defaults; configurable)

- Per inviter DID: 20 creates/day, 5 pending outgoing invites; per IP limit
  (literal `CF-Connecting-IP` else socket address; `docs/security.md`);
  dedupe pending `(inviter, invitee)`; 24 h cooldown after decline/cancel
  with the same pair; up to 5 active open-link invites; list pagination and
  rate limits; uniform errors so creation is not a DID-existence oracle.
- Ids/secrets >=128 bits; hashes only; constant-time checks; no request body
  or secret logging; `Cache-Control: no-store` on invite responses.
- Pending: 7-day TTL. Accepting lease: ~2 minutes. Terminal
  accepted/declined rows: kept until the inviter acknowledges or <=7 days,
  then deleted; cancelled deleted immediately; scheduled prune plus table cap.
- Store rendezvous rows separately from web sessions (separate table/DB with
  scoped retention) so backups and account deletion (#97) can target them;
  document backup retention in `docs/trust.md`. Pruning is by scheduled task,
  not only on read/startup.

## Web BFF transition

- Read mutuals from verified rosters, never SQLite. `space.ts` verifies
  mutual edges from authority rosters + own membership list (30 s positive /
  5 s negative cache, invalidated on local add/remove).
- Invite actions use the rendezvous (web session) and apply only the
  signed-in user's own half: invite/create writes a directed rendezvous row;
  accept claims with a lease, writes `putMembers` + the member record in the
  invitee's own space, confirms (abort/rollback on failure), and records the
  accepted invite for the inviter; the inviter's next signed-in reconciliation
  applies their own half and acknowledges the accepted row. Decline, cancel,
  direct cross-invites (two consents), unfriend (own half immediately) and the
  D34 grace/TTL cleanups follow the model above. UI states cover pending,
  accepting, declined (dismiss) and expired/missing (fixed copy); invite
  limits/cooldown map to a fixed rate-limit message.
- Legacy migration (`src/server/legacy-friends.ts`): existing SQLite accepted
  rows may have zero, one or both halves applied. On each involved member's
  signed-in visit the server applies that member's own half (marked per viewer
  so an unfriend cannot be undone), drains `pending_membership` through the
  owner's own session, imports live pending invites into the rendezvous
  keeping their original TTL, deletes terminal old rows, and removes an old
  accepted row once the edge verifies mutually. The old tables are read-only
  and can be dropped once production shows them drained; no new code writes
  them and `src/server/friends.ts` is removed. Cross-invites are directed
  (two consents) rather than one collapsed row.
- Local observations for grace/TTL cleanup live in `data/chatmo.sqlite`'s
  ephemeral `friend_local_state` table (`src/server/friend-local-state.ts`:
  previously-verified timestamp, first-denial time + sync count, accepted
  pending-half expiry, legacy migration marker). It is per-viewer local
  evidence, never authoritative friendship state, cleared on own-half removal
  and removed with the rest on deletion (#97). `app_session` and
  `oauth_session` stay for the web BFF.

## Implementation slices

1. **#95 contract + fixtures (landed 2026-12-25):** `mutual-rules.ts`,
   `fixtures/mutual-rules.json`, unit vectors, and web BFF roster-based
   verification in `space.ts` (feed, comments, avatars, blobs, friend list;
   member records keyed by friend DID; cache invalidation). SQLite remains
   only for the pending invite flow until #99.
2. **Probe + rendezvous service (implemented 2026-12-25):**
   `did:web:chatmo.space` is published, the bsky.social `rpc`/service-auth
   probe passed, lexicons were published (#32), and the thin rendezvous
   (`rendezvous.ts`), verifier (`service-auth.ts`), XRPC routes, web-session
   API, capability landing, limits/TTL/pruning and tests are in place.
3. **Web BFF friend flow migration (implemented 2026-12-25, #99):**
   invites/accept/decline/cancel/unfriend via rendezvous + rosters, one-sided
   own profile copy, landing accept/rollback, grace/TTL cleanup and local
   observations, legacy drain (`legacy-friends.ts`), tests/e2e/docs. Old
   SQLite friend tables are read-only migration input and drop after the
   production drain check.
4. **Native integration (with #93/#96):** consume shared fixtures and
   rendezvous via service-auth; invite links/App Links; per-PDS fallback.
5. Later: optional unfriend notice, content-blind push relay, operator-blind
   invite payloads if wanted.

## Sources

- AT Protocol Permissions: https://atproto.com/specs/permission (checked
  2026-12-25) - `rpc` permissions, `getServiceAuth`, combined audience DID
  reference.
- AT Protocol XRPC inter-service authentication:
  https://atproto.com/specs/xrpc (checked 2026-12-25) - service-auth JWT
  `iss`/`aud`/`exp`/`iat`/`lxm`/`jti` rules.
- Service auth audience proposal/PR: https://github.com/bluesky-social/proposals/blob/main/0014-service-auth-revised/README.md
  and https://github.com/bluesky-social/atproto/pull/4992 (checked
  2026-12-25).
- AT Protocol OAuth: https://atproto.com/specs/oauth (checked 2026-12-25).
- Record keys: https://atproto.com/specs/record-key (checked 2026-12-25).
- D33/D34 in [decisions/native-and-friends.md](decisions/native-and-friends.md), design review history in
  [plan/2026-12-25-friend-state-design.md](../plan/2026-12-25-friend-state-design.md),
  issues #89/#95/#77/#32/#93/#94/#96/#97.
