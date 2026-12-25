# 2026-12-25 - Direct messages v1 design (D39)

Status: settled; implemented via issues #113-#117. Owner direction 2026-12-25:
v1 1:1 friend messaging inside chatmo, no E2EE, piggyback existing
infrastructure, inbox included. Settled decision: `docs/decisions/messages.md`
(D39); current-layer page `docs/messages.md`.

## Outcome

- **Model:** per-author "outbox" spaces under a new `space.chatmo.direct` space
  type (authority = author, memberspace: author read+write, peer read-only),
  holding `space.chatmo.message` records (D14 envelope, text 1..1000 graphemes
  / <= 4000 B, payload maxLength 12000). Deterministic pair key
  `dm-<16-byte hex sha256(pair)>`; a thread merges both outboxes by
  `(createdAt, uri)`. Created lazily on first send; no server store, no index.
- **Inbox (in v1, owner-approved):** own outboxes via `listSpaces`, peer
  outboxes probed by computed URI first-page `space.list` with a short-TTL
  bounded per-viewer cache.
- **Revocation (owner-approved, documented):** unfriend removes the peer from
  the actor's direct space through the existing add/remove-own-space hooks;
  UI hides immediately; new credential mints refused immediately, but an
  already-issued credential (<= 600 s + cache) can read for up to ~10 min; the
  actor's view of the counterpart's outbox ends at the counterpart's D34 grace
  cleanup. Trust doc carries this caveat.
- **Scopes:** five `space:space.chatmo.direct` grants added to shared
  `SPACE_SCOPES` (`BASE_SCOPES`) per owner direction that scopes are shared
  infrastructure (native consent widens now; native DM UI is a later slice).
  Publish `space.chatmo.direct` + `space.chatmo.message` before deploying the
  scopes - token issuance expands bare named-type grants from the published
  declaration. Stale web sessions sign in again.
- **Rejected:** shared per-pair space, personal-space records, BFF storage,
  `chat.bsky.convo`, E2EE (D16).

## Architect review (dm-design-review, 2026-12-25) - corrections folded

- `getSpace` is authority-only and not on `SpaceClient`: probes must use
  `space.list(collection, { repo })`; `SpaceNotFound` = absent/denied.
- Publication is a hard prerequisite for all five grants (not just read);
  stale-scope web sessions are signed out, not re-prompted.
- Revocation is not instant (credential checked at mint; <= 600 s, 60 s
  renewal margin; cache) and the counterpart's side persists to grace cleanup.
- Re-friending needs own-outbox `putMembers` in `addMemberInOwnSpace` /
  thread-open; send-time putMembers is repair.
- D4 must be explicitly superseded; D14 size row added; `trust.md:138` "no
  grant for ... direct messages" line and scope-count docs update at
  implementation; `/friends` is a redirect so the entry is the `/profile` hub.
- Minors: `createSpace` has no rate-limit points (createRecord 3, putMembers
  2/member, deleteRecord 1, 5,000/h budget); lexicon dir is 17 files (9
  non-invite schemas) after the two additions; prefer typed `space.create` /
  `space.delete`; `createdAt` is author-chosen.

## Issues

- #113 lexicons, payload helpers and direct-message scopes (+ owner publish)
- #114 space service methods and friend lifecycle hooks
- #115 fake space, fixtures, seed and protocol tests
- #116 web UI: inbox, thread view, composer, profile-hub entry
- #117 e2e flow, screenshots, live two-account smoke and docs pass

All Todo / P1-next; sizes M, L, M, L, M.

## Unverified until the live two-account smoke (#117)

1. memberspace `{read:true, write:false}` accepted + credential + list works
   for a non-author, non-writer peer; write refused.
2. New space type + `dm-<hex>` skey created live (`createSpace`,
   `SpaceAlreadyExists`); publish -> consent expansion of the five scopes.
3. Computed-URI read of a never-written peer outbox; absent/denied all
   `SpaceNotFound`.
4. Revocation timing live (new mints refused at once; cached credential
   lifetime observed).
5. Cross-PDS (#94) remains out of scope.
