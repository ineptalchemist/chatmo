# 2026-12-25 - Friend state, invite rendezvous and mutual-rule design (#89/#95)

Status: settled design (D34 in [`docs/decisions.md`](../docs/decisions.md));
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

## Sources

- AT Protocol Permissions: https://atproto.com/specs/permission (checked
  2026-12-25).
- AT Protocol XRPC / service auth: https://atproto.com/specs/xrpc (checked
  2026-12-25).
- Service auth audience proposal and PR:
  https://github.com/bluesky-social/proposals/blob/main/0014-service-auth-revised/README.md,
  https://github.com/bluesky-social/atproto/pull/4992 (checked 2026-12-25).
- D33/D34 in [decisions.md](../docs/decisions.md), [friends.md](../docs/friends.md),
  and the read-only review memo `/home/user/chatmo-review-friend-state-design.md`.
