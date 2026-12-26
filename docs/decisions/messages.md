# Decisions: direct messages

Direct messages (D39). Status: settled for v1. Part of the [decisions index](../decisions.md); each decision names its revisit trigger. D numbers are stable and referenced across docs and code.

## D39 - Direct messages v1: per-author direct spaces, no E2EE (2026-12-25)

Decision (2026-12-25, owner-approved): chatmo v1 ships 1:1 direct messages
between verified mutuals as space records, with no new server or service. Each
pair of accounts gets two per-author "outbox" spaces under a new space type
`space.chatmo.direct` (authority = author; the author's own PDS is the space
host), holding `space.chatmo.message` records that only the author writes, in
their own repo. Membership is memberspace: the author read+write, the peer
read-only. A thread is the merge of the two outboxes by `(createdAt, uri)`.
Direct messages are members-only (access control, D16): never called
"private" or "encrypted".

Why: spaces are the only access boundary and membership is per space; a
personal space is readable by every mutual, so a 1:1 thread needs its own
space whose member list is just the pair. Per-author spaces (rather than one
shared per-pair space) make each side the authority of what it writes, let
each side revoke its own side on unfriend without the other's cooperation,
avoid the creator race, and match D34's "each client writes only its own
space".

### Records and addressing

- Space type `space.chatmo.direct`: `key: "any"`, `title: "chatmo direct"`,
  `collections: ["space.chatmo.message"]`; `space.chatmo.community` is
  unchanged.
- Record `space.chatmo.message`: key `tid`; `createdAt` (datetime) and
  `payload` (string, maxLength 12000) - the D14 opaque envelope. Unencrypted:
  `{ "v": 1, "text": "..." }`, 1..1000 graphemes and <= 4000 UTF-8 bytes;
  control characters stripped except newline/tab; `enc1:` stays reserved and
  rejected. No author field (the repo identifies the author), no replies, no
  blobs. D14's size table gains the message row (4,000 B text -> 8,017 B JSON
  worst case -> 10,733 B ciphertext, fits 12000).
- Pair key: `skey = "dm-" + lowercase hex of the first 16 bytes of
  sha256(min(a,b) + "\0" + max(a,b) + "\0space.chatmo.direct")`; the same skey
  under either author's authority. Space URI
  `at:space/<author>/space.chatmo.direct/<skey>`; record URI appends
  `/<author>/space.chatmo.message/<rkey>`.
- Spaces are created lazily on the first message; no index server and no
  pointer records. `createdAt` is author-chosen (a peer can backdate); accepted
  for v1.

### Rules

- Gate: verified mutuals only, on send, thread read and inbox listing.
- Send: ensure own outbox (`createSpace`, tolerate `SpaceAlreadyExists`),
  `putMembers` the peer read-only (idempotent; repair on send), then typed
  `space.create` of the message. Partial failures retry idempotently.
- Read and inbox: `listDirectThread` merges the two outboxes;
  `listDirectThreads` lists own outboxes from `listSpaces` plus a first-page
  list each, probes each peer outbox with a first-page `space.list` (never
  `getSpace`, which is authority-only), keeps only `SpaceNotFound` as absent
  and reports transient failures; probe results are cached (short TTL,
  bounded, per viewer) because a probe costs a delegation token + credential
  exchange + list and failed exchanges are not cached.
- Delete: the author deletes their own message record; the next load drops it
  on both sides. No edits, receipts, typing, expiry or push in v1 (poll on
  load, D5).
- Read-only membership is a host tracking control, not a local write gate: a
  peer's own PDS accepts records the peer writes into their own repo under the
  author's space, but the author's space host refuses the write notification
  (the peer never joins the writer set). D39 does not rely on it: each outbox
  is read from its authority's repo only, and the chatmo OAuth grant allows
  `space.chatmo.message` writes only at `authority=self` (proposal 0016
  §Baseline policies, checked 2026-12-26; [concepts](../concepts.md) Access
  control).
- Friends: `addMemberInOwnSpace` / `removeMemberFromOwnSpace` also add/remove
  the peer in the actor's direct space (best effort, missing-space tolerant);
  this covers accept, unfriend and the D34 grace cleanup. Re-friending
  restores the owner's own-outbox membership on the friend-add path or when a
  thread is opened; send-time `putMembers` is repair.
- Revocation timing (accepted and documented 2026-12-25): membership is
  checked at credential mint, not per read, so after unfriend a removed peer's
  already-issued credential (<= 600 s, 60 s renewal margin; plus the BFF
  credential cache) can keep reading for up to ~10 minutes, while new mints
  are refused immediately. The actor's view of the counterpart's outbox ends
  at the counterpart's grace cleanup (D34: >= 2 syncs + 24 h). The UI hides the
  thread on both sides immediately (mutual check). Stated in `docs/trust.md`.
- OAuth: five `space:space.chatmo.direct` grants - own-space `read_self` +
  `manage=create`, `read_self` + `manage=update`, message create, message
  delete, and `authority=*` read. They join the shared `SPACE_SCOPES`
  (`BASE_SCOPES`), so web and native metadata both gain them. Token issuance
  expands every bare named-type grant from the published
  `space.chatmo.direct` declaration, so the two new lexicons must be published
  before the scopes are deployed; stale-scope web sessions sign in again.
- Naming: "direct messages", never "private" or "encrypted" (D16 unchanged:
  the PDS host, space host and web BFF operator can read the plaintext).

### Rejected

One shared per-pair space (single authority; the non-authority cannot revoke
or leave, and the creator race needs two-candidate lookups); records in a
personal space (readable by all mutuals); server/BFF storage (breaks the
PDS-owned model); Bluesky `chat.bsky.convo` (Bluesky-hosted, not spaces, no
third-party scope path found); E2EE (D16 - a separate product workstream).

Revisit when: group chats, attachments, receipts/typing or push are wanted;
E2EE becomes a promise (D16 trigger); a PDS refuses the space type, read-only
member or computed-URI reads; inbox probe fan-out needs a sync service; or the
beta spaces terms change.
