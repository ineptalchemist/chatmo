# Concepts

Status: draft

Yapchat is built on atproto spaces. These are the pieces, in the order they nest.

## The five layers

```
identities   alice (did:plc:...), the yapchat community (did:plc:...)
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
  `members/self` spaces. Yapchat's first version does not need one - a plain
  `memberspace` under a community authority DID is enough.

## Access control

Reading a space needs a **space credential**:

1. the app asks the member's PDS for a **delegation token**
   (`com.atproto.space.getDelegationToken`) - single-use, 60 s;
2. the app exchanges it (and optionally a client attestation) at the space host
   (`com.atproto.space.authorizeSpaceSync`) for a **space credential** - about
   10 minutes, bound to a P-256 key, renewable.

The authority decides whether to issue. Membership is binary; apps layer roles
on top.

## Addressing

`at:space/{authority}/{spaceType}/{skey}/{author}/{collection}/{rkey}`

## Sync

There is no relay or firehose for space data. A writer's PDS notifies the space
host, the host notifies registered sync services, and each sync service pulls
records from the writers' PDSes with a credential. Tooling:
`@atproto/lex-space` (SpaceClient, SpaceReader) and the Go service
`jetstream-spaces` (one Jetstream-shaped stream with a `space` field).

## Records

A space holds five record collections: `post`, `story`, `media`, `profile`,
`member` (D14). Each content record is a typed plaintext envelope (timestamps,
`reply` refs, blob refs, record key) plus one opaque `payload` string - a
`{ "v": 1, ... }` JSON object today, a ciphertext string if a space later opts
into encryption. `member` is the exception: a typed roster/policy record
(`{ subject, role, addedAt }`), never opaque. The shapes are settled in
[decisions.md](decisions.md) (D14); the encryption outline is deferred there.

## What yapchat does with them

- **Timeline**: the feed is one merged, newest-first timeline of `post` and
  `media` records, paged by an opaque cursor (`ListResult { items, cursor?,
  errors }`, D15). `profile` records are joined server-side so feed cards can
  show the author's display name and avatar.
- **Roster**: members are the `com.yapchat.member` records in the space
  authority's repo - `{ subject, role, addedAt }` with a role string (the
  fixtures use `admin` and `member`). Writes are allowlist-enforced: a DID not
  on the roster cannot post, reply, upload media, or write its profile. While
  the roster is empty the authority may still write, so it can bootstrap the
  space.
- **Blobs**: story and media images reach the browser through the app's
  `/media/{repo}/{cid}` proxy, fetched with the signed-in viewer's own space
  credential. The browser never sees blob URLs or any app credential. Until
  encryption exists the app accepts image blobs only (the lexicons already
  list `application/octet-stream` for future encrypted blobs).
- **Story expiry**: expired stories are hidden on read; the signed-in author's
  own expired story records are also deleted best-effort when their stories are
  listed (only the author's session can delete their records), using the story
  `action=delete` grant.

## What "private" means here

Access control, not confidentiality. The space host, each member's PDS, and any
admitted app can read the data. Yapchat uses "members-only" or "exclusive" for
this, and "private" only where encryption would be the point. Records are
shaped so app-level encryption can be turned on per space later without
changing addressing or structure (D11) - but encryption itself is deferred for
v1 (D16): the first version trusts the space host and PDS and makes no
confidentiality claim.

## Sources (read 2026-12-16)

- https://atproto.com/specs/space
- https://atproto.com/guides/spaces
- https://atproto.com/guides/spaces-data
- https://atproto.com/guides/space-sync
- https://atproto.com/guides/moderating-spaces
- https://github.com/bluesky-social/proposals/blob/main/0016-permissioned-data/README.md
- https://atproto.com/blog/the-spaces-public-beta-is-now-live
