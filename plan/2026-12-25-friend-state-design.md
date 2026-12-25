# 2026-12-25 - Friend state, invite rendezvous and mutual-rule contract (#89/#95)

Status: draft design for owner review; promotes to a decision once approved.
No code changes yet. Related: D33 in [`docs/decisions.md`](../docs/decisions.md),
D17/D18, issues #89, #95, #77, #32, #93, #96.

## Current behaviour and why it changes

Today the web BFF's SQLite tables are authoritative for friendships:
`friend_invite` holds one row per unordered DID pair (pending/accepted/
declined/cancelled) and `pending_membership` queues add/remove writes for both
sides. On accept the server tries to add both members to each other's personal
spaces, using each member's stored OAuth session; if one session is missing,
the other half is queued (`src/server/friends.ts`, `src/server/space.ts`).
That is incompatible with D33: native clients hold their own credentials and
expect signed PDS/space records to be the durable state, so a thin chatmo
server cannot own or apply the other side's membership.

The architecture-gate spike also showed the space host gates **per-space**
access only: one-sided membership lets B read/comment in A's space while A
cannot read B's. Mutual-only is therefore a client/reader rule (#95), not
something the host enforces.

## Target model

1. **Each member's signed half lives in their own personal space.** A
   friendship half is the existing `space.chatmo.member` record
   (`{ subject: friendDid, role: "friend", addedAt }`) in the owner's repo
   inside their personal space, together with the actual memberspace entry
   (`putMembers` read+write) for that friend. The half is durable on the
   owner's PDS and survives losing/switching app instances.
2. **A mutual edge exists only when both halves verify.** Viewer/reader checks
   both sides (below). One-sided state is pending, never mutual; neither
   stories nor comments are shown from a one-sided edge.
3. **Pending invites, declines, cancels and unfriend notices are delivery
   state, not authoritative friendship state.** They live in a thin chatmo
   rendezvous service with short TTLs (D33's "invite rendezvous / offline
   mailbox") and optionally as capability invite links (#77). Accepted
   friendships are never stored only there: the two signed space halves are
   the durable record. Losing the rendezvous or an app instance can lose a
   pending invite (re-sendable), never an accepted friendship.
4. **No server applies another member's half.** Each client applies only its
   own space membership/roster when online. There is no `pending_membership`
   queue on the server. Work that is pending on the other side is derived
   from the viewer's own state plus rendezvous responses and roster probes.

### Records

- Reuse `space.chatmo.member` unchanged (key `any`, fields `subject`, `role`,
  `addedAt`). One record per friend is expected; clients check the roster
  before creating, tolerate a duplicate under concurrent writes, treat any
  matching record as the roster entry, and delete all records for a subject
  on unfriend (the existing code already writes putMembers + member record
  together).
- No new space collection is needed for pending invites. Pending invites stay
  out of space records deliberately:
  - every space record is readable by all members of that space (all current
    mutuals), so an invite record in the inviter's space leaks who the inviter
    is inviting to existing friends;
  - the invitee is not yet a member and cannot read the inviter's space at all;
  - a public repo record would broadcast the invite graph to the public
    network (against the "nothing broadcast" model);
  - a second private "inbox" space type would add a published space type and
    scopes for a short-lived object that is re-sendable.
  Accepted halves remain in per-member spaces; pending state is intentionally
  ephemeral and rendezvous-delivered.

## Invite rendezvous (thin server role)

The existing chatmo origin (`chatmo.space`) serves a small, stateless-looking
mailbox for invites and unfriend notices. It holds no content, no OAuth tokens
and no authoritative friend graph, and it cannot add members to any space.

### Authentication

- **Native clients** authenticate with an atproto **service-auth JWT** obtained
  from the member's PDS via `com.atproto.server.getServiceAuth` (audience
  chatmo's service DID, `lxm` = the rendezvous endpoint NSID). The server
  verifies the JWT signature against the issuer DID document (`#atproto` key),
  checks `iss` = user DID, `aud`, `lxm` and `exp`, and uses `iss` as the
  caller DID. No chatmo OAuth session or token is stored or issued for native.
  This needs a granular `rpc` permission in the native OAuth grant, e.g.
  `rpc:<rendezvous-nsid>?aud=did:web:chatmo.space%23chatmo` (exact scope set
  settled with the probe below).
- **Web BFF** routes use the existing opaque `app_session` cookie; the server
  already knows the signed-in DID and can call the same rendezvous store
  server-side. No extra scope is needed for web users.
- **Invite links** carry a capability token (`id` + unguessable secret, secret
  kept out of server logs and sent in the request body). The token lets the
  recipient fetch/answer that one invite; responding still requires
  authentication (service-auth or web session) so the response is bound to a
  DID. Targeted invites only accept the addressed DID; open link invites
  accept the first authenticated DID that answers.
- **Service identity:** publish `did:web:chatmo.space` at
  `https://chatmo.space/.well-known/did.json` (with the `#chatmo` service
  entry) for the `aud` reference and server identity.

**Probe gate before implementation:** verify on bsky.social that a public
OAuth client can be granted the `rpc` permission, call
`com.atproto.server.getServiceAuth`, and that chatmo's verifier accepts the
resulting JWT (`aud` format may be the bare DID in the JWT while the OAuth
scope uses `did#service`, per atproto PR #4992). If public clients cannot
obtain `rpc` scopes, fall back to capability invite links only (no DID-
addressed mailbox) until resolved.

### Rendezvous data (minimal, transient)

| Field | Invite | Unfriend notice |
|---|---|---|
| `id` | random opaque id | random opaque id |
| who | `inviterDid`, optional `inviteeDid` (null for open link) | `fromDid`, `toDid` |
| when | `createdAt`, `expiresAt` | `createdAt`, `expiresAt` |
| status | `pending` / `accepted` / `declined` / `cancelled`; `responderDid`, `respondedAt` | delivered/ack state |
| link | hash of optional capability secret | — |

Rules: no message body/content; invite default TTL 7 days; accepted/declined
responses kept only until the inviter acknowledges or TTL; cancelled invites
deleted on cancel; declined/cancelled/expired never touch spaces; lists are
authenticated per DID; per-DID/per-IP rate limits and a cap on pending
outgoing invites; prune on read/startup. Exact limits and TTLs are
configuration, not protocol constants. The thin server is trusted for
delivery/availability, not for truth: clients must still verify roster state
(the mutual rule) before showing mutual content.

### API outline (names proposed; final names settled with the lexicons)

- `inviteCreate`: inviter (authenticated) creates an invite for `inviteeDid`
  or an open link; returns invite id and optional link secret.
- `inviteList`: authenticated DID lists incoming pending invites, outgoing
  pending/resolved invites, and recent status; callers only see invites they
  are party to.
- `inviteRespond`: invitee (authenticated, matching `inviteeDid` when
  targeted, or first authenticated responder for an open invite) accepts or
  declines a pending invite. Atomic transition from `pending`; a concurrent
  cancel loses to an accept already recorded and vice versa. Accepted response
  is recorded only after the invitee's client has applied the invitee's own
  space half (see flow), so a status of accepted means the invitee's half was
  written.
- `inviteCancel`: inviter cancels a still-pending invite.
- `unfriendNotice`: authenticated member notifies the counterpart after
  removing the counterpart from their own space; delivered on the
  recipient's next sync and deleted after acknowledgement/TTL.
- Optional `inviteRedeem` for capability links (no DID listing; secret is the
  capability).

### Flows

1. **Invite by handle or DID (targeted):** inviter's client resolves the
   handle to a DID (own resolver, not `public.api.bsky.app`), calls
   `inviteCreate`. No space writes. The invitee's client lists incoming
   invites on load (`inviteList`) and renders the inviter by DID/profile.
2. **Open invite link (#77):** inviter creates an open invite; the app shares
   `https://chatmo.space/invite/<id>` with the secret in the fragment (or a
   deep link/App Link, #96). The recipient signs in, redeems the token, and
   accepts/declines.
3. **Accept:** invitee's client first applies the invitee's own half - add
   inviter to invitee's personal space (`putMembers` read+write) and create
   the `space.chatmo.member` record for the inviter - then posts
   `inviteRespond(accept)`. If the space write fails (unsupported PDS, outage)
   the response is not posted and the invite stays pending with a clear error.
   The inviter's client learns the response from `inviteList` (or by probing
   the invitee's space roster/membership for the pending target) and applies
   the inviter's own half. The mutual edge exists when both halves verify.
4. **Acceptance recovery:** if the invitee's response is lost, the inviter's
   pending outgoing invite still carries the invitee's DID; probing that
   member's space shows the invitee's roster entry for the inviter (the
   invitee added the inviter, so the inviter can read the space), letting the
   inviter apply its half and finish the edge without the server response.
5. **Decline / cancel:** no space writes. The status transition is atomic;
   the requester's UI shows the outcome or lets it expire. Re-inviting after a
   terminal state creates a new invite subject to rate limits.
6. **Cross-invite:** two invites in opposite directions are two consents. If B
   accepts A's invite, B writes B's half; A's own invite to B is A's consent,
   so A's client applies A's half when it sees B's half/acceptance. Duplicate
   invite records/statuses are harmless; one roster record per subject.
7. **Unfriend:** A removes B from A's personal space (`removeMembers`) and
   deletes A's `space.chatmo.member` record(s) for B immediately, then sends
   an `unfriendNotice` to B. B's client on notice (or on definite membership
   denial) removes A from B's own space/roster, hides A, and acknowledges.
   B's content is hidden from A immediately by A's own half removal (A cannot
   read B's space? A can read B's space until B applies its half because B's
   space still includes A; A's client hides B by the mutual-rule check. B's
   client removes A on notice/denial to revoke access fully).
8. **Failure fallback:** a definitive membership denial from a counterpart's
   space (SpaceNotFound/permission denied, not a transient network error) when
   the viewer's own roster lists them means the counterpart removed the
   viewer. The viewer hides them immediately and applies its own removal
   best-effort, so both sides revoke even if a notice was lost. Transient
   errors hide content for that read but never delete membership/roster.

## Mutual-rule contract and reader validation (#95)

A shared contract (web BFF and native clients) with shared conformance
fixtures:

- **Mutual check:** viewer sees another member's stories/comments only if
  (a) viewer's own space roster has a `space.chatmo.member` record for the
  other DID and the own space membership includes them (own half), and
  (b) the other's space is readable with the viewer's credential and its
  roster has a `space.chatmo.member` record for the viewer (their half).
  Never infer mutual from a single side, a profile copy, a follow, or a
  cached roster without re-verifying. Own stories/comments remain visible to
  the owner (D30). If either half cannot be verified, treat as non-mutual for
  that read.
- **Stories:** only `space.chatmo.story` records authored by the space
  authority in its own personal space; ignore non-owner story records; active
  only while `expiresAt > now`.
- **Comments:** target story strongRef (URI + CID) must resolve to an active
  owner story in that space; the commenter must be a verified mutual (or the
  owner); `expiresAt` must match the story's; comments are hidden when
  expired, story gone, or author no longer a mutual; only the commenter (or
  owner as space authority? keep existing delete rules) may delete; author
  profile copy is read from inside the story owner's space with fallback.
- **Profiles/avatars:** profile/self copies inside the viewer's accessible
  spaces; public profile reads use public endpoints; avatar endpoint requires
  session and membership/mutual as today.
- **Blobs:** space credential + membership; image MIME/size/magic checks;
  native direct fetch follows the same checks (D33).
- **Failure states:** one-sided membership, removed mutual, expired story,
  non-owner story, wrong CID, transient PDS error, and unsupported PDS each
  have a defined outcome (hide vs error vs write refused); no one-sided
  content is ever rendered.
- **Fixtures:** JSON scenarios with viewer/author/space/roster/membership/
  records and expected visibility/allow/deny shared by server unit/protocol
  tests and the native client conformance runner (issue #95).

## Profile copies

Current code copies both members' profiles into the other's space using each
stored session. Under D33 each client can write only its own repo records in
spaces where it is a member: on accept/adding a friend each side ensures its
own `space.chatmo.profile` copy exists in the counterpart's space once it has
membership/read access (e.g., before first comment or on sync), best-effort.
Missing copies fall back to public profile/avatar/DID as today.

## Web BFF migration

- New mutual reads compute from rosters/verification (via the shared contract),
  not from `friend_invite`. Invite actions call the rendezvous (web session
  auth) and apply only the signed-in user's own half; no cross-user writes and
  no `pending_membership`.
- Transitional: keep existing `friend_invite`/`pending_membership` tables as a
  migration source until their rows are drained (accepted rows already
  correspond to both space halves in the normal path; queued
  `pending_membership` rows apply on the owner's next signed-in request;
  pending invites can be imported into the rendezvous or left to expire).
  Once drained/pruned, drop both tables and remove the SQLite friend module.
- Re-consent implications: none for web; native adds the rendezvous `rpc`
  scope if the probe passes.

## Implementation slices (for #89/#95)

1. **Contract + tests:** write `docs/friends.md` (or docs section) with the
   mutual/reader contract; add shared fixture matrix; update web BFF mutual
   verification and tests to use rosters; keep SQLite migration path.
2. **Service-auth probe:** verify the `rpc` permission + `getServiceAuth`
   flow on bsky.social (or local dev-env as far as it goes), publish chatmo
   DID document/route, settle scope syntax and endpoint NSIDs.
3. **Rendezvous:** implement thin service (storage, TTL/pruning, rate limits,
   auth verifiers, link tokens), web routes, tests (unit/protocol/e2e),
   docs/trust updates; no content or OAuth sessions stored.
4. **Web BFF friend flow migration:** use rendezvous + rosters for
   invite/list/accept/decline/cancel/unfriend, one-sided profile sync,
   dual-read/transition, drain and drop SQLite tables; update UX copy for
   pending/mutual states.
5. **Native client integration (later, with #93):** consume the same contract
   fixtures and rendezvous via service-auth; invite links/App Links (#96).
6. **Story deletion (#92) and expiry cleanup (#78)** reuse the same
   own-record deletion patterns and skip non-mutual reads.

## Open questions for owner

1. **Rendezvous metadata:** accept that the thin chatmo server temporarily
   sees inviter/invitee DIDs and timestamps (no content, short TTL, deleted on
   cancel/ack) to keep invite-by-handle notifications and offline delivery?
   (Link-only invites avoid DID-addressed storage but require sharing a link
   out of band.)
2. **Native auth scope:** okay to add a granular `rpc` service-auth permission
   for the chatmo rendezvous to the native OAuth grant (extra consent item),
   pending the probe?
3. **Automatic unfriend cleanup:** on definitive membership denial, should the
   viewer's client automatically remove the counterpart from its own
   space/roster (recommended), or only hide content and wait for a notice?
4. **Pending invites durable?** Confirm pending invites can stay ephemeral/
   rendezvous-only (accepted edges are durable in PDS records; no private
   inbox space type).

## Sources

- AT Protocol Permissions: https://atproto.com/specs/permission (checked
  2026-12-25) — `rpc` permission, `getServiceAuth`, audience DID reference.
- AT Protocol OAuth: https://atproto.com/specs/oauth (checked 2026-12-25).
- Service-auth audience change for OAuth scopes:
  https://github.com/bluesky-social/atproto/pull/4992 (checked 2026-12-25).
- AT Protocol architecture draft (service auth overview):
  https://github.com/bluesky-social/ietf-drafts/blob/main/draft-newbold-at-architecture.md
  (checked 2026-12-25).
- D33, plan/2026-12-25-architecture-gate.md, issues #89/#95/#77/#32/#93/#96.
