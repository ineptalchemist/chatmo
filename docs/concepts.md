# Concepts

Status: draft

chatmo is built on atproto spaces. These are the pieces, in the order they nest.

## The five layers

```
identities   alice (did:plc:...) - each account is also its own space authority
   |
servers      bsky.social / blacksky / northsky (PDS hosts); a space host
   |
storage      alice's space repo on her PDS, bob's on his, the authority's own
   |
spaces       the access boundary: (authority DID, space type NSID, space key)
   |
groups       optional: a DID that owns roles, membership and many spaces
```

- **PDS (Personal Data Server)**: stores an account's repos and blobs and
  signs its commits. Bluesky, Blacksky and Northsky are PDS *hosts* - servers,
  not spaces.
- **Space**: an authorization and sync boundary identified by
  `(authority, type, key)`. It is not a server: each member's records live in
  their own repo on their own PDS, and the space is the shared rule over them.
  Every record belongs to exactly one space.
- **Space repo**: one user's records within one space, stored on that user's
  PDS.
- **Space host**: the service answering for a space - issuing credentials,
  keeping the writer set, routing notifications. Often the authority's PDS.
- **Space authority**: the DID at the root of a space, deciding who is admitted.
- **Group**: a DID that collectively owns spaces and formalizes membership,
  roles, invites and moderation. A group always has at least `meta/self` and
  `members/self` spaces. chatmo does not use one - each account owns its own
  `space.chatmo.community` space with key `literal:self`
  (`at:space/<did>/space.chatmo.community/self`).

## Access control

Reading a space needs a **space credential**:

1. the app asks the member's PDS for a **delegation token**
   (`com.atproto.space.getDelegationToken`) - single-use, 60 s;
2. the app exchanges it (and optionally a client attestation) at the space host
   (`com.atproto.space.authorizeSpaceSync`) for a **space credential** - about
   10 minutes, bound to a P-256 key, renewable.

The authority decides whether to issue. Membership is binary; apps layer roles
on top.

Write access is a host tracking control, not a local write gate: a member's
`write` flag (or `publicWrite`) decides whether the space host tracks that
account's repo in the writer set (`listWriters`) and notifies syncers of its
writes (proposal 0016, checked 2026-12-26). A PDS still accepts records an
account writes into its own repo under any space; the host rejects the write
notification (403, not retried) when the repo is not authorized, leaving it
out of the writer set. Views decide which repos they include: chatmo reads the
authority's repo for owner data, roster-derived commenter repos for story
comments, and only the outbox authority's repo for direct messages (D39);
writer-set entries are never a trust input.

## Addressing

`at:space/{authority}/{spaceType}/{skey}/{author}/{collection}/{rkey}`

## Sync

There is no relay or firehose for space data. A writer's PDS notifies the space
host, the host notifies registered sync services, and each sync service pulls
records from the writers' PDSes with a credential. Tooling:
`@atproto/lex-space` (SpaceClient, SpaceReader) and the Go service
`jetstream-spaces` (one Jetstream-shaped stream with a `space` field).

## Records

A `space.chatmo.community` space holds seven record collections: `post`, `story`,
`media`, `profile`, `member`, `storyComment`, `home` (D14, D18, D42). Direct messages (D39,
[decisions/messages.md](decisions/messages.md)) use a separate space type,
`space.chatmo.direct`, whose per-author spaces hold `space.chatmo.message`
records (the same envelope, text payload; one author per space). Each content record is a typed
plaintext envelope (timestamps, `reply` refs, blob refs, record key) plus one
opaque `payload` string - a `{ "v": 1, ... }` JSON object today, a ciphertext
string if a space later opts into encryption. `member` is the exception: a
typed roster/policy record (`{ subject, role, addedAt }`), never opaque.
`storyComment` references the story it replies to with a strongRef and carries
a server-copied `expiresAt`. The shapes are settled in
[decisions/records.md](decisions/records.md) (D14, D18); the encryption outline is deferred
there.

## What chatmo does with them

- **Personal story spaces**: every account has one `space.chatmo.community`
  space of its own, created lazily on the first stories load. Stories live
  only in the owner's personal space and the app lists only owner-authored
  stories; a signed-in viewer sees their own stories plus their friends'. Each
  account is the authority of its own space - there is no shared community
  space. The `space.chatmo.community` declaration sets `title: "chatmo"`, the
  short name a PDS shows on the OAuth consent screen in place of the raw NSID
  (https://atproto.com/specs/lexicon, checked 2026-12-23).
- **Friends**: a friendship is mutual and starts with an invitation
  (`/profile`, D35; the retired `/friends` redirects there), made by handle
  (resolved through
  `com.atproto.identity.resolveHandle`) or DID. The invite is a short-lived
  directed row in the thin rendezvous (D34); accepting claims it with a lease,
  writes only the invitee's own `space.chatmo.member` record + memberspace
  entry in their personal space, and confirms. The inviter applies their own
  half on their next signed-in sync; a mutual edge exists only when both
  authoritative roster halves verify. Unfriending removes the actor's own half
  immediately and hides stories/comments; the counterpart hides at once and
  removes its stale half only after the 24h/two-sync grace rule. Legacy
  `friend_invite`/`pending_membership` SQLite rows are read-only migration
  input until drained and dropped.
- **Roster**: within a space, membership is the friend relation. Accepting an
  invite adds a `space.chatmo.member` record (`role: friend`) in the space
  authority's repo; the roster is enforced on writes, so only the owner and
  accepted mutuals can write in a personal space. When a mutual connection is
  applied, each member's current profile/self text is copied into their repo
  inside the other's space (no avatar; views fall back to the DID).
- **Comments**: a mutual comments on the owner's active story by writing a
  `storyComment` record into the owner's space from the commenter's own repo.
  Comments are hidden once the story expires or the commenter stops being a
  mutual; the commenter deletes their own expired comments best-effort with
  their `storyComment action=delete` scope. Posting a comment also ensures the
  commenter's profile text is present in the owner's space so comments can show
  a display name.
- **Direct messages** (D39): a verified mutual writes
  `space.chatmo.message` records in their own `space.chatmo.direct` outbox
  space for that friend (authority = self; the friend is a read-only member);
  a thread merges both authors' outboxes. No server storage, no E2EE; the
  counterpart's outbox is read with a space credential from their PDS
  ([messages.md](messages.md)).
- **Blobs**: story images (and legacy media/profile blobs; comments are
  text-only) reach the browser through the web app's `/media/{repo}/{cid}` proxy,
  which reads the author's personal space with the signed-in viewer's own space
  credential, and the browser never sees blob URLs or any app credential
  (native clients fetch blobs directly with their own space credential, D33). Known
  missing/forbidden blobs answer 404, while other upstream/storage failures are
  logged (structured fields only, no secrets) and surface as a 500. The legacy
  shared-space fallback remains only for the retained legacy shared-space
  server modules/tests (D21, non-mutual reads); it cannot mask a personal-space
  failure. Until encryption exists the app accepts image blobs only (the
  lexicons already list `application/octet-stream` for future encrypted blobs).
- **Story expiry**: expired stories are hidden on read; the signed-in author's
  own expired story records are also deleted best-effort when their stories
  are listed (only the author's session can delete their records), using the
  story `action=delete` grant. Comments inherit the story's `expiresAt`, so
  they expire with it.

## What "private" means here

Access control, not confidentiality. The space host, each member's PDS, and any
admitted app can read the data. chatmo uses "members-only" or "exclusive" for
this, and "private" only where encryption would be the point. Records are
shaped so app-level encryption can be turned on per space later without
changing addressing or structure (D11) - but encryption itself is deferred for
v1 (D16): the first version trusts the space host and PDS and makes no
confidentiality claim. Direct messages (D39) follow the same rule:
members-only, never called private.

## Sources (read 2026-12-16)

- https://atproto.com/specs/space
- https://atproto.com/guides/spaces
- https://atproto.com/guides/spaces-data
- https://atproto.com/guides/space-sync
- https://atproto.com/guides/moderating-spaces
- https://github.com/bluesky-social/proposals/blob/main/0016-permissioned-data/README.md
- https://atproto.com/blog/the-spaces-public-beta-is-now-live
