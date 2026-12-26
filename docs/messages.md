# Direct messages

Status: implemented (D39, 2026-12-25; #113-#117). The web app, lexicons,
service and fixture tier have landed; the live two-account smoke ran 2026-12-26
and passed with documented deviations
([smoke-test.md](smoke-test.md#d39-direct-message-smoke-addendum-run-2026-12-26);
evidence in [plan/2026-12-26-d39-live-smoke.md](../plan/2026-12-26-d39-live-smoke.md)).
Related: D4 (amended), D14, D16, D17, D18, D34, [trust.md](trust.md),
[friends.md](friends.md).

1:1 text messages between verified mutual friends, stored as space records on
the two members' own PDSes. Members-only access control, not confidentiality
(D16): never described as "private" or "encrypted"; the PDS hosts, space host
and web BFF operator can read messages.

## Model

A thread between Alice and Bob is two "outbox" spaces, one per author, under
the `space.chatmo.direct` space type:

```
Alice's outbox                          Bob's outbox
at:space/<alice>/space.chatmo.direct/<skey>    at:space/<bob>/space.chatmo.direct/<skey>
  authority: alice                        authority: bob
  members: alice read+write, bob read     members: bob read+write, alice read
  alice's repo -> space.chatmo.message    bob's repo -> space.chatmo.message

thread = both outboxes merged ascending by (createdAt, uri)
```

- `skey = "dm-" + lowercase hex of the first 16 bytes of
  sha256(min(a,b) + "\0" + max(a,b) + "\0space.chatmo.direct")`: the same key
  under either author's authority, so both sides compute both URIs without an
  index server or pointer records.
- Each side is authority of the space it writes in; its own PDS is the space
  host. An outbox holds only its author's records.
- A space is created lazily on the first message: `createSpace` (memberspace
  policy), `putMembers` the peer read-only, then the message record.
- `space.chatmo.message`: key `tid`, `createdAt` (datetime) and `payload`
  (string, maxLength 12000) - the D14 opaque envelope, unencrypted
  `{ "v": 1, "text": "..." }`, 1..1000 graphemes, <= 4000 UTF-8 bytes. No
  author field (the repo identifies the author), no replies, no blobs. Full
  shape: [decisions/messages.md](decisions/messages.md) (D39).

## Flows

- **Send**: verified mutuals only (`verifyMutual`); ensure own outbox
  (`createSpace`, tolerate `SpaceAlreadyExists`), `putMembers` the peer
  read-only, `space.create` the message. Partial failures retry idempotently
  on the next send; no server queue.
- **Thread**: own outbox plus the peer's outbox opened by computed URI; list
  `space.chatmo.message` from each author's repo, decode, skip malformed,
  merge by `(createdAt, uri)`. Only `SpaceNotFound` (absent or denied) is an
  empty thread; transient failures are reported per repo.
- **Inbox** (`/messages`): iterate verified mutuals; own outboxes from
  `listSpaces({ spaceType: "space.chatmo.direct" })` plus a first-page list
  each; probe each peer's outbox with a first-page `space.list` (never
  `getSpace`, which is authority-only). Positive and negative probes are cached
  per viewer with a short TTL. No unread indicator, receipts, typing or push in
  v1 (refresh on load, D5).
- **Delete**: the author deletes their own record; the next load drops it on
  both sides. The web BFF stores no messages. No edits, expiry or space
  deletion in v1.
- **Unfriend**: `addMemberInOwnSpace` / `removeMemberFromOwnSpace` also
  add/remove the peer in the actor's direct space (best effort, missing-space
  tolerant), covering accept, unfriend and the D34 grace cleanup. The thread
  hides on both sides immediately. Revocation is not instant: membership is
  checked at credential mint, so a removed peer's already-issued credential
  (<= 600 s, 60 s renewal margin; plus the BFF credential cache) can keep
  reading for up to ~10 min while new mints are refused immediately; the
  actor's view of the counterpart's outbox ends at the counterpart's grace
  cleanup (>= 2 syncs + 24 h). Re-friending restores membership and resumes
  the thread.
- **Gate**: a non-mutual's outbox is never opened or shown.

## OAuth and publication

Five `space:space.chatmo.direct` grants (D39): own-space `read_self` +
`manage=create`, `read_self` + `manage=update`, message create, message delete,
and `authority=*` read for friends' outboxes. They join the shared
`SPACE_SCOPES` (`BASE_SCOPES`), so web and native client metadata both gain
them. The bare named-type grants expand at token issuance from the published
`space.chatmo.direct` declaration, so the two new lexicons must be published
before the scopes are deployed; stale-scope web sessions sign in again.

## Verification

- Fixture tier: `nix develop -c pnpm check`, `pnpm test` (unit view/streaming,
  protocol direct-space and node lexicon/payload suites) and `pnpm e2e`
  (`e2e/12-messages.spec.ts`: send/reply, delete own message, non-mutual denial
  and unfriend hiding; `e2e/messages.spec.ts`: inbox/thread screenshot
  baselines rendered on Linux CI from `/dev/messages`).
- Live two-account smoke (scope consent, read-only member write refusal,
  committed outbox type/`dm-<hex>` skey, computed-URI read, revocation timing
  and inbox latency): run 2026-12-26 on production; results and deviations in
  [plan/2026-12-26-d39-live-smoke.md](../plan/2026-12-26-d39-live-smoke.md).
