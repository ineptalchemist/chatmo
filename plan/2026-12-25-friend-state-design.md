# 2026-12-25 - Friend state, invite rendezvous and mutual-rule design (#89/#95)

Status: settled design (D34 in [`docs/decisions/native-and-friends.md`](../docs/decisions/native-and-friends.md));
the reference specification is [`docs/friends.md`](../docs/friends.md). Slice
1 (contract/fixtures + web BFF roster-based reads), slice 2 (#98: did:web,
live service-auth probe, thin rendezvous store, verifier, XRPC/web API,
capability landing, limits/TTL/pruning, tests), #32 lexicon publication/scope
narrowing, and slice 3 (#99: web BFF friend flow/UI migration, landing accept,
local cleanup state, legacy migration) have landed (2026-12-25). Legacy
SQLite friend tables are read-only migration input pending a production drain
check; native integration remains. This note records the design work, the
independent review and the slices.

## Outcome

- **Authoritative friend state is per-member signed records.** Each member's
  half of a friendship is their `space.chatmo.member` record in the space
  authority repo plus the memberspace entry (`putMembers`). A mutual edge
  exists only when both halves verify. Roster reads use only the authority's
  repo; the friend DID is the record rkey; duplicates/legacy records are
  repaired on sync.
- **Pending invites are ephemeral delivery state** in a thin chatmo
  rendezvous (D33 role), with minimal metadata and short TTL. They cannot live
  in space records (readable by all mutuals; unreadable to a non-member
  invitee), a public repo (broadcast), or a new private space type (cost for a
  re-sendable object). Link-only open invites are offered alongside the
  DID-addressed mailbox. `unfriendNotice` is dropped for v1.
- **Native rendezvous auth is service-auth.** The native grant adds a granular
  `rpc` permission (`aud=did:web:chatmo.space%23chatmo`); the client calls
  `com.atproto.server.getServiceAuth` with the combined audience and endpoint
  NSID and chatmo verifies the JWT itself (required `lxm`, bounded
  `iat`/`exp`, `jti` replay, `#atproto` key, DID resolution caching). The
  service DID document is published at `/.well-known/did.json`. Web BFF routes
  use the existing session. A live probe on bsky.social gates
  implementation; per-PDS fallback is link-only.
- **Acceptance is race-safe.** Invitee claims a short lease
  (`pending -> accepting`) before writing its own space half, confirms
  (`accepted`) or aborts/rolls back; cancel is refused while claimed; lease
  expiry and crash recovery reconcile through the invite state and idempotent
  rollback. No server pending-membership queue.
- **Mutual rule is shared and strict.** Hide on any unverified half. Unfriend
  is immediate only on the actor's side; the other side hides at once and
  removes its own half only after a previously verified mutual edge sees
  repeated denial across at least two syncs / >=24h grace. Never destructive
  cleanup during pending/accept; accepted-but-never-mutual halves roll back
  after the invite TTL.
- **Web BFF migrates dual-read first:** accepted SQLite rows can have zero,
  one or both halves; probe/apply the signed-in user's own half while sessions
  are live, drain `pending_membership`, then drop both SQLite friend tables.

## Independent review (2026-12-25)

An independent read-only architecture reviewer (child agent, architect
persona; memo `/home/user/chatmo-review-friend-state-design.md`) reviewed the
draft against D33/D9/D16/D17/D18, the specs and the current code. Verdict:
the architecture shape is right; Q1 agreed with controls; Q2 feasible with
audience/verifier corrections; Q3 immediate auto-cleanup unsafe; Q4 agreed
with recovery caveat. Findings folded into D34/docs/friends.md:

- **Q3 blocker:** invitee applies its own half before the inviter, so reading
  the inviter's space legitimately fails during the accept window; error
  classifiers also mix denial with scope/credential errors. Hide immediately
  on failure; only previously verified mutuals get grace-based cleanup; never
  during pending/accept.
- **Accept/cancel race blocker:** cancel/expire winning after the invitee's
  space write left the inviter with membership. Added the short claim lease,
  confirm/abort, rollback and sync reconciliation.
- **Service-auth blocker:** OAuth `rpc` scope and `getServiceAuth` request
  `aud` must be the combined `did#service` (`%23`), and the JWT `aud` is
  combined; PR #4992's bare-DID note is only the phase-1 proxy path. Added
  required `lxm`, `iat`/`exp`, `jti` replay, `#atproto` key, own verifier
  (because `@atproto/lex-server` serviceAuth rejects combined aud), DID doc
  publication and probe steps.
- **Majors:** authority-repo-only roster reads; member rkey = DID with repair
  pass; trust disclosures (roster visibility, unfriend asymmetry, deletion
  history, backups, TTLs); capability-link fragment handling (minimal script
  or path token with no-referrer/no-store/log redaction; open invites require
  secret); concrete limits/retention/separate storage; dual-read migration
  (accepted rows may have partial halves); memoization and service-token
  caching; dropping `unfriendNotice` for v1; per-PDS fallback.

## Live probe before rendezvous implementation

1. Publish `https://chatmo.space/.well-known/did.json` with `#chatmo` service
   entry.
2. Temporary public native metadata with existing scopes plus
   `rpc:<nsid>?aud=did:web:chatmo.space%23chatmo` (and a two-lxm variant).
3. Sign in on bsky.social with a throwaway account: confirm consent shows the
   rpc permission, granted scope string, and no other scope change.
4. Call `getServiceAuth` with `{ aud: "did:web:chatmo.space#chatmo", lxm:
   "<nsid>" }`, decode the JWT (`iss`, combined `aud`, `lxm`, `iat`, `exp`,
   `jti`).
5. Negative checks: non-granted lxm, bare aud, missing lxm.
6. Verify with chatmo's verifier (DID resolution, `#atproto` key, exact
   aud/lxm, exp, jti replay); check pinned `@atproto/lex-server` behavior.
7. Clean up grants/temp metadata/rows.

## Implementation slices

1. **#95 contract + fixtures (landed):** shared mutual-rule fixtures and web
   BFF roster-based verification.
2. **Probe + rendezvous (#98, landed):** DID document, live probe, thin
   rendezvous service (states, claim lease, rollback/reconciliation,
   capability links, limits, retention/pruning, verifier), web routes, tests.
3. **Web BFF friend-flow migration (#99, landed; legacy tables pending
   production drain drop):** invites/accept/decline/cancel/unfriend via rosters
   + rendezvous, landing accept/rollback, one-sided profile copy, grace/TTL
   cleanup with `friend_local_state`, legacy drain, tests/e2e/docs.
4. **Native integration (with #93/#96):** shared fixtures + rendezvous via
   service-auth; invite links/App Links; per-PDS fallback.
5. Later: optional unfriend notice, content-blind push relay, operator-blind
   invite payloads.

## Post-landing audit (#98/#99, 2026-12-25)

A focused read-only audit of the landed #98/#99 code and production config
found five defects, fixed with regression tests, plus residuals recorded for
follow-up.

Fixed:

- Service-auth DID fetch policy treated IPv4-mapped/compatible/NAT64/6to4 IPv6
  forms (`::ffff:7f00:1`, expanded variants, `::7f00:1`) as public, bypassing
  the SSRF filter (`src/server/service-auth.ts`). `isPublicIp` now uses
  `net.BlockList` ranges with a separate mapped-IPv6 check (Node matches IPv4
  lookups against mapped IPv6 rules).
- The D34 own-half repair pass was documented but not implemented; partial
  `putMembers`/record writes or removals stayed divergent forever.
  `repairOwnHalf` in `reconcileOwnFriendChanges` (`src/server/space.ts`) now
  completes an interrupted add (member without roster record -> DID-keyed
  record), completes a removal (roster record without membership -> delete),
  and collapses duplicate legacy records to the DID-keyed one.
- Accept crash/lease recovery was missing: a crash between the own-half write
  and confirm left an uncleaned half with no local evidence. `acceptInvite`
  now records a pending-half marker expiring with the claim lease before the
  write, moves it to the invite TTL after confirm, keeps an accepted invite's
  half while the accepted row exists, and lets cleanup roll back an
  unconfirmed half once the lease has expired. Rollback now skips when a
  concurrent accept already confirmed the invite, and clears the marker on a
  successful rollback.
- Verified-mutual evidence and grace/TTL cleanup ran only on `getFriendsState`;
  feed-only users never recorded `previously_verified_at` and never cleaned up
  stale halves. `getStoryFeed` now records verified mutuals and runs
  `maybeCleanupOwnHalf` for unverified candidates.
- The web invite route never supplied a client IP, so the documented per-IP
  create cap only applied to XRPC creates. Both routes now share
  `rendezvousClientIp` (`CF-Connecting-IP` literal-IP check, socket fallback).

Verified read-only in production: `chatmo` unit runs as user `chatmo` with
`ProtectSystem=strict` and `ReadWritePaths=/var/lib/chatmo`; data dir 0700 and
all SQLite files (including WAL/SHM) 0600; the rendezvous DB is separate with
only its three tables; legacy `friend_invite`/`pending_membership` are dropped
and `friend_local_state` exists; the daily backup copies only `chatmo.sqlite`
(14-day retention); live `did.json`, XRPC 401 with CORS/no-store, web invite
401, and `/invite/<id>` with `no-referrer`, nonce CSP and HTML no-store all
match the docs.

Residual findings (not changed here): docs still describe the legacy SQLite
friend tables as pending the production drain check although they were dropped
(docs/trust.md, friends.md, architecture.md, concepts.md, development.md,
shape.md, decisions.md and this note); cleanup requires a signed-in sync
(Friends page or story feed; no background job); service-auth DID resolution
and list endpoints have no per-IP rate limit or concurrency cap; the replay
cache caps at 100k entries and then answers 503 Busy for everyone; DID
documents are cached for 1h without refresh-on-signature-failure; the
`/invite/<id>` landing's sign-in link goes to `/` (the user returns in the
same tab); open capability-link creation is XRPC-only (no web UI); the
profile-copy success cache is set even when the best-effort copy failed (retry
after 24h); `safeFetch` checks DNS then calls `fetch`, leaving a narrow
DNS-rebinding window until the connection pins the validated address.

## Sources

- AT Protocol Permissions: https://atproto.com/specs/permission (checked
  2026-12-25).
- AT Protocol XRPC / service auth: https://atproto.com/specs/xrpc (checked
  2026-12-25).
- Service auth audience proposal and PR:
  https://github.com/bluesky-social/proposals/blob/main/0014-service-auth-revised/README.md,
  https://github.com/bluesky-social/atproto/pull/4992 (checked 2026-12-25).
- D33/D34 in [decisions/native-and-friends.md](../docs/decisions/native-and-friends.md), [friends.md](../docs/friends.md),
  and the read-only review memo `/home/user/chatmo-review-friend-state-design.md`.
