# Decisions

Status: settled for v1. Each decision names its revisit trigger.

## D1 - Domain layout: subdomain

The app lives at `club.example.com`; `example.com` stays Mastodon. atproto OAuth
requires `client_id` and `redirect_uri` to share one origin, with no port on
`client_id`. Development uses `https://yapchat.localtest.me` on port 443 inside
a private network namespace (`docs/development.md`); a loopback `http://localhost`
origin is not accepted for a confidential client. A wildcard certificate covers
future subdomains (a PDS/space host, group handles).

Revisit when: the real domain is chosen, or a second atproto service is deployed.

## D2 - Space model: memberspace first

Start with a baseline `memberspace` under the community authority. The product
goal is a tool that lets anyone easily host their own memberspace app for their
friends. An Atmosphere Group (roster, roles, invites, moderation queue) comes
later, when roles or self-serve invites are needed.

Revisit when: roles (moderators), join requests, or cross-app group identity
are wanted.

## D3 - Space authority: a dedicated community account

Not the admin's personal account: the community gets its own atproto account
(its own DID, handle and keys), which can be backed up, transferred, and survive
the admin leaving. Honest limit: whoever holds the keys controls the space;
spaces have no multi-signature authority today.

Revisit when: a group host can formalize collective control.

## D4 - Messaging: message records in the space

The community room is space records, so messages stay inside the members-only
boundary and are self-hostable. No real-time for free: poll first, then the sync
stream. Reuse `chat.bsky.convo` only for one-to-one DMs if those are added.

Revisit when: DMs, read receipts, or typing indicators are requested.

## D5 - Sync: poll first

Read member repos on demand. `jetstream-spaces` (durable stream, live feed,
notifications) is the documented next step. The view layer sits behind an
interface so switching is one module.

Revisit when: member count makes a feed page slow, or notifications are needed.

## D6 - Admission: allowlist + admin

The admin adds member DIDs from an admin page. A join-request queue is future
work (and a group feature).

Revisit when: people outside the admin's circle ask to join.

## D7 - Moderation: authority tools only

`!takedown` labels written into the space, plus `removeWriter` /
`memberspace.removeMembers`, from the admin page. No report queue or appeals.

Revisit when: the community outgrows the admin knowing everyone.

## D8 - Lexicons: `com.yapchat.*`

Start with three records (`post`, `story`, `member`) and one space type
(`community`), under the domain prefix once the domain is settled. Add new
NSIDs rather than changing record shapes.

Amended by D14 (2026-12-18, pre-launch): the v0 `post` / `story` shapes were
reshaped in place into the D11 payload form and the set grew to five records
(`post`, `story`, `media`, `profile`, `member`). The append-only rule applies
from v1 launch onward.

Revisit when: never after v1 launch.

## D9 - Client: a confidential client (BFF)

The browser never holds OAuth sessions or space credentials; a server-side
client does the credential dance (60 s delegation token, 10 min space
credential, renewal) and renders pages. The client framework is Astro (D12).

## D10 - Trust model: community trust, expandable

v1 assumes "your friends host the server, you trust your friends, and everything
shared is meant for the invited circle." The architecture should not block
stronger models later (self-hosting, encryption, collective key control) - the
expansion options are tracked in open-questions.

## D11 - Keep record payloads opaque

Even though space data is unencrypted today, records are designed so an
application can later encrypt payloads without changing the addressing or the
space structure: the record key and any routing metadata stay in plaintext
Lexicon fields, while the content a member shares lives in one clearly marked
payload field (a string of ciphertext when encryption is on, structured JSON
when it is off). The app decrypts at the edge.

Why: spaces provide access control, not confidentiality; app-level encryption
is the only path to confidentiality from the host, and it is incompatible with
server-side search, indexing and moderation of payloads. Keeping payloads in
one field means turning it on later is a per-space policy, not a rewrite.

Cost accepted: the server cannot search or moderate inside payloads when a space
opts into encryption.

Revisit when: a space wants encryption, or search inside content becomes more
important than the trust model.

## D12 - Client framework: Astro

The spike ran the whole confidential-client checklist in Astro 5 (SSR, Node
adapter) against a local PDS: sign-in, space credential, read, write, and no
credential in the browser. The atproto work lives in framework-agnostic
libraries, and Astro's server endpoints host it cleanly; the local Astro dev
environment also already exists.

Revisit when: the app needs a component model Astro fights, or an atproto
example ecosystem matters more than the local setup.

## D13 - Real-network smoke check: cloudflared quick tunnel

The local e2e runs against a fixture and a loopback-only dev origin, so it
cannot prove what a real PDS (e.g. bsky.social) sees: a public
`client-metadata.json` fetch over HTTPS. The smoke check runs the app behind a
cloudflared quick tunnel - a free, ephemeral `https://<random>.trycloudflare.com`
origin, no account, `YAPCHAT_ORIGIN` set per run. The random URL sidesteps PDS
client-metadata caching per origin. Gated on the forgeable `did` cookie being
fixed: no public origin is exposed until it is signed or opaque.

Revisit when: trycloudflare is unreachable from the host again (it was on
2026-12-16), a stable origin is wanted (tailscale funnel or a named tunnel, both
needing accounts), or hosting is chosen for a hosted preview.

## D14 - Record shapes: typed envelope + opaque payload

Amends D8 (pre-launch): the v0 `com.yapchat.post` / `com.yapchat.story` lexicons are unshipped sketches with no production records. Reshaping them in place and growing the record set from three to five (`post`, `story`, `media`, `profile`, `member`) is a pre-launch change; D8's append-only rule ("add new NSIDs rather than changing record shapes") applies from v1 launch onward.

### 1. Problem & D11 constraint

D11 requires record keys and routing metadata to stay in plaintext Lexicon fields while member-shared content lives in one clearly marked `payload` field (structured JSON `{ "v": 1, ... }` when unencrypted; ciphertext string when a space opts into encryption).

The v0 lexicons in `lexicons/com/yapchat/*.json` (re-exported via `src/server/lexicons.ts`) predated D11:

- `com.yapchat.post` (`lexicons/com/yapchat/post.json`): plaintext `text` (`maxLength: 3000`) and `createdAt`.
- `com.yapchat.story` (`lexicons/com/yapchat/story.json`): `image` blob (`maxSize: 10485760`), plaintext `text` (`maxLength: 2000`), `createdAt`, `expiresAt`.
- `com.yapchat.member` (`lexicons/com/yapchat/member.json`): `{ subject, role, addedAt }` with `key: "any"`.
- `com.yapchat.community` (`lexicons/com/yapchat/community.json`): space `collections` lists `post`, `story`, and `member` only.
- Media and member profiles did not have lexicons yet, and `src/server/config.ts:11-12` only requested OAuth `create` scopes for `com.yapchat.post` and `com.yapchat.story`.

### 2. Options compared

| Option | Cost & validation | Versioning & encryption migration | Failure modes / tradeoffs |
|---|---|---|---|
| **1. Single record type + `kind` + opaque `payload`** | One lexicon and one OAuth scope, but loses per-kind Lexicon validation (`expiresAt`, blob constraints, `literal:self` profile key) and loses `space.listAll(collection)` filtering. | Uniform `payload` field, but adding a new kind or envelope field weakens a shared schema. | Every reader must fetch all records and filter by `kind` in app code; easy to write malformed kind/envelope combinations. |
| **2. Separate fully typed records** | Strongest Lexicon validation and no JSON-in-string overhead. | **Violates D11**: enabling encryption later forces a schema migration - the cost D8's append-only rule exists to avoid after launch - or breaks existing clients. | Content fields leak in plaintext; cannot toggle per-space encryption without a schema migration. |
| **3. Hybrid: per-kind NSIDs + typed plaintext envelope + opaque `payload` (Recommended)** | Each NSID keeps its own key rule, OAuth collection scope, `space.listAll(collection)` queryability, and typed routing envelope. | Content evolves inside `payload.v` without breaking Lexicon validation; encryption swaps `payload` from JSON to ciphertext per-space with zero addressing/routing changes. | Requires app-edge schema validation for `payload` JSON; `payload` `maxLength` must budget for JSON + future ciphertext overhead. |

**Recommendation:** Option 3 (hybrid). The user has already selected separate `com.yapchat.media` and `com.yapchat.profile` NSIDs while keeping `com.yapchat.member` as the admin roster/policy record.

### 3. v1 record shapes

#### `com.yapchat.post` (`key: "tid"`)

Plaintext routing envelope (`createdAt`, optional `reply` thread ref so reply trees can be assembled without decrypting `payload`) plus `payload`:

```json
{
  "lexicon": 1,
  "id": "com.yapchat.post",
  "defs": {
    "main": {
      "type": "record",
      "key": "tid",
      "record": {
        "type": "object",
        "required": ["createdAt", "payload"],
        "properties": {
          "createdAt": { "type": "string", "format": "datetime" },
          "reply": { "type": "ref", "ref": "#replyRef" },
          "payload": { "type": "string", "maxLength": 5000 }
        }
      }
    },
    "replyRef": {
      "type": "object",
      "required": ["root", "parent"],
      "properties": {
        "root": { "type": "ref", "ref": "com.atproto.repo.strongRef" },
        "parent": { "type": "ref", "ref": "com.atproto.repo.strongRef" }
      }
    }
  }
}
```

Unencrypted `payload` JSON: `{ "v": 1, "text": "..." }` (`text` required, `1..300` graphemes and at most `3000` UTF-8 bytes).

`reply` (optional) is a `#replyRef` `{ root, parent }` of two `com.atproto.repo.strongRef`s (Bluesky-style): a reply to a top-level post sets both to that post; a reply to a reply copies `root` from the post it answers.

#### `com.yapchat.story` (`key: "tid"`)

Plaintext `image` blob, `createdAt`, and `expiresAt` (so expiry filtering in `src/server/space.ts:101` works without decrypting `payload`), plus a required `payload` for caption/text (`{ "v": 1 }` when empty):

```json
{
  "lexicon": 1,
  "id": "com.yapchat.story",
  "defs": {
    "main": {
      "type": "record",
      "key": "tid",
      "record": {
        "type": "object",
        "required": ["image", "createdAt", "expiresAt", "payload"],
        "properties": {
          "image": {
            "type": "blob",
            "accept": ["image/jpeg", "image/png", "image/webp", "application/octet-stream"],
            "maxSize": 10485760
          },
          "createdAt": { "type": "string", "format": "datetime" },
          "expiresAt": { "type": "string", "format": "datetime" },
          "payload": { "type": "string", "maxLength": 4000 }
        }
      }
    }
  }
}
```

Unencrypted `payload` JSON: `{ "v": 1, "text": "..." }` (`text` up to `200` graphemes and at most `2000` UTF-8 bytes; a caption-less story carries `{ "v": 1 }`).

#### `com.yapchat.media` (`key: "tid"`)

Plaintext blob ref(s) and `createdAt` in the envelope; alt text and caption in `payload`:

```json
{
  "lexicon": 1,
  "id": "com.yapchat.media",
  "defs": {
    "main": {
      "type": "record",
      "key": "tid",
      "record": {
        "type": "object",
        "required": ["blobs", "createdAt", "payload"],
        "properties": {
          "blobs": {
            "type": "array",
            "minLength": 1,
            "maxLength": 4,
            "items": {
              "type": "blob",
              "accept": ["image/jpeg", "image/png", "image/webp", "application/octet-stream"],
              "maxSize": 10485760
            }
          },
          "createdAt": { "type": "string", "format": "datetime" },
          "payload": { "type": "string", "maxLength": 10000 }
        }
      }
    }
  }
}
```

Unencrypted `payload` JSON: `{ "v": 1, "caption"?: "...", "alt"?: ["..."] }` (`caption` up to `300` graphemes / `3000` bytes; `alt` has one string per blob, each up to `300` graphemes / `1000` bytes; empty media metadata is `{ "v": 1 }`).

#### `com.yapchat.profile` (`key: "literal:self"` recommended)

One profile per member per space (`literal:self`). Spaces give each member a separate space repo per space (`docs/concepts.md`: a space repo is one user's records within one space; record URIs include the space), so `profile/self` in two communities cannot collide. Verify with a two-space write in the protocol tests (#13).

```json
{
  "lexicon": 1,
  "id": "com.yapchat.profile",
  "defs": {
    "main": {
      "type": "record",
      "key": "literal:self",
      "record": {
        "type": "object",
        "required": ["updatedAt", "payload"],
        "properties": {
          "updatedAt": { "type": "string", "format": "datetime" },
          "avatar": {
            "type": "blob",
            "accept": ["image/jpeg", "image/png", "image/webp", "application/octet-stream"],
            "maxSize": 2097152
          },
          "payload": { "type": "string", "maxLength": 4000 }
        }
      }
    }
  }
}
```

Unencrypted `payload` JSON: `{ "v": 1, "displayName": "...", "bio"?: "..." }` (`displayName` `1..64` graphemes / `256` bytes; `bio` up to `256` graphemes / `1000` bytes). `avatar` is the optional envelope `blob` (2 MiB, PDS-pinned); it is not repeated in `payload`.

#### `com.yapchat.member` (`key: "any"`)

**Explicitly not opaque content.** Remains a typed roster/policy record (`{ subject, role, addedAt }`) as already defined in `lexicons/com/yapchat/member.json`, because membership and role checks are space-authority policy metadata.

#### `com.yapchat.community`

Update `collections` in `lexicons/com/yapchat/community.json` to include:
`com.yapchat.post`, `com.yapchat.story`, `com.yapchat.media`, `com.yapchat.profile`, `com.yapchat.member`.

#### Payload conventions

- **Version field (`v`):** Every unencrypted `payload` JSON object includes `"v": 1` at the root so app-level decoders can evolve fields without changing Lexicons.
- **Size limits:** atproto lexicon `maxLength` counts UTF-8 **bytes**, not characters; where users see a counter, a matching `maxGraphemes` is enforced in app validation. Content fields carry both: `post.text` 300 graphemes / 3000 bytes, `story.text` 200 / 2000, `media.caption` 300 / 3000, `media.alt` each 300 / 1000, `profile.displayName` 64 / 256, `profile.bio` 256 / 1000. The envelope `payload` `maxLength` budgets the encrypted, base64 form - `ceil(4/3 x (JSON bytes + 28))` (28 = nonce + tag) - rounded up: post 3,017 B JSON -> 4,060 B (limit 5000); story 2,017 B -> 2,728 B (4000); media ~7,040 B -> 9,424 B (10000); profile ~1,289 B -> 1,756 B (4000). App validation strips control characters other than newline and tab, and checks the encoded `payload` string length before writing.
- **Blob ref handling:** AT Protocol PDSes only pin blobs referenced by `type: "blob"` fields in the Lexicon record. Blob refs (`story.image`, `media.blobs`, `profile.avatar`) therefore stay in the plaintext envelope; captions and alt text live in `payload`. The blob `accept` lists include `application/octet-stream` now so an encrypted space can upload ciphertext blobs later without a schema change; until encryption exists the app accepts only the image types.
- **Required vs optional:** Envelope fields needed for routing, expiry, or blob pinning (`createdAt`, `updatedAt`, `expiresAt`, `image`/`blobs`) are required in the Lexicon; `reply` is optional; `payload` is required on every content record (`post`, `story`, `media`, `profile`) and is `{ "v": 1 }` when there is no text. Inside `payload`, `v` is always required; `post.text` and `profile.displayName` are required.
- **Plaintext routing vs encrypted later:** Record keys (`tid` / `literal:self`), timestamps (`createdAt`, `updatedAt`, `expiresAt`), `reply` refs, blob refs, and `com.yapchat.member` stay plaintext; only `payload` switches from JSON string to ciphertext string per D11.

#### Encryption scenario (outline - reexamine in detail before implementing)

> **Status (2026-12-18): deferred for v1 by D16.** The outline below records the
> shape the record formats already assume, so a later opt-in can stay a
> service/UI branch rather than a schema rewrite.

Encryption is deferred until there is a working app demo. This outline records the shape the record formats above already assume, so no later schema break is needed.

- **Switch:** a per-space policy flag in a space-level settings record owned by the space authority (new NSID, e.g. `com.yapchat.settings`, or a field on the community record); default off. Existing plaintext records stay readable; a space turns encryption on for new writes.
- **Payload format:** `payload` holds `{ "v": 1, ... }` JSON when encryption is off, and a marked ciphertext string when on (e.g. `enc1:<base64 nonce || ciphertext || tag>`, AES-256-GCM, with the record URI and NSID as additional authenticated data). The marker lets a reader tell JSON from ciphertext; the `payload` `maxLength` budgets already cover base64 ciphertext (see Payload conventions).
- **What stays plaintext:** record key, timestamps (`createdAt`, `updatedAt`, `expiresAt`), `reply` refs, blob refs and blob metadata (size, MIME type), `com.yapchat.member`, and the settings record itself. The server can still route, expire, paginate and list members, but cannot search or moderate inside encrypted content (accepted in D11).
- **Blobs:** image bytes are encrypted client-side with the space key and uploaded as `application/octet-stream` into the existing `type: "blob"` fields (why `accept` lists include it now). MIME type and alt text move inside `payload` ciphertext. No server thumbnails, EXIF stripping or moderation of encrypted images.
- **Key model (to design):** one random content key per space, wrapped to each member's public key (a member key record) and shared by the admin; rotating the key and re-encrypting after a member is removed is unsolved and must be decided before implementing - removal does not un-share what a member already read.
- **Who decrypts (open redline):** decrypting in the server/BFF is simple but only hides content from the PDS, not from the community host; real host confidentiality requires browser-side decryption (WebCrypto + client JavaScript + keys in the browser), which cuts against the current server-rendered, no-JS-framework direction. Decide before implementing encryption.

### 4. Deferred

- **Encryption detail:** browser-side vs server-side decryption, and member key sharing/rotation - deferred until a working app demo exists (see the encryption outline).

### 5. Follow-up issues (all landed 2026-12-18)

1. Reshape `lexicons/com/yapchat/post.json`, `story.json`, and `community.json`, and regenerate types (`pnpm lex:build`).
2. Add `lexicons/com/yapchat/media.json` and `lexicons/com/yapchat/profile.json`, and add their OAuth collection scopes in `src/server/config.ts` (`create` for media; `create` + `update` for profile).
3. Implement `payload` `v: 1` JSON schemas, encode/decode/validation helpers, and unit tests.
4. Update `SpaceView` / `src/server/space.ts` for `payload`-based posts/stories and add reply, media, and profile methods.
5. Update `docs/` (`concepts.md`, `stories.md`, `shape.md`, `open-questions.md`) to match D14.
6. Protocol test (#13): one member writes `com.yapchat.profile/self` in two community spaces; each space reads back its own record.

## D15 - Feed timeline: merged posts and media with list contracts

Decision: the feed is one merged timeline of `com.yapchat.post` and
`com.yapchat.media` records as standalone entries, newest first. Ordering uses
parsed `createdAt` descending (invalid/missing last) with a deterministic
repo/rkey tie-break, so paging is stable even when timestamps are identical.
Media is not folded into posts: a media record is its own entry with its own
`repo`, `rkey` and `cid`.

Decision: the feed, story and media list methods return a list contract instead
of a bare array: `ListResult<T> = { items: T[]; cursor?: string; errors:
ListError[] }`, with `ListError = { repo?: string; message: string }` and
`ListOptions = { limit?: number; cursor?: string }`. `limit` defaults to 50 and
is capped at 100. `cursor` is an opaque base64url token encoding the last
returned item's position and is present only when more items exist; an invalid
cursor throws `Error('invalid cursor')`. Per-repo read failures are returned in
`errors` and the remaining repos/collections still load; malformed payloads are
still skipped.

Decision: `listFeed`, `listStories` and `listMedia` join author profiles
server-side once per call into `author?: PublicProfile` (`displayName`, `bio`,
`avatar`), so pages do not resolve profiles per DID. `listReplies` and
`listThread` keep their existing array return types.

Because: the feed needs media entries, predictable paging, visible partial
failures and author names without N+1 page-side profile lookups. Revisit when:
sync moves to a durable stream, or a list needs server-side search/filtering.

## D16 - No encryption in v1: trust the space host and PDS

Decision (2026-12-18): the first product version/demo relies on atproto Spaces
access control plus the member allowlist and ships without encryption.
"Members-only" / "exclusive" are the only privacy claims: content is readable
by the member's PDS, the space host and the community server/operator. Product
copy and docs must not call a space private or encrypted until encryption
ships.

Why: confidentiality from both the PDS and the community host requires
browser-held keys - member key distribution, recovery and multi-device flow,
removal/rotation and re-encryption rules, client-side decryption in a
server-rendered app, and giving up server-side search, previews, pre-upload
validation and content moderation. That is a separate product workstream;
doing it halfway (server-side encryption) would hide content from the PDS but
not from the community host while adding complexity and a misleading
confidentiality signal. Shipping on Spaces access control first lets us learn
the member and UX model before committing to a key system.

What stays unchanged: the D11/D14 envelope seams. Content remains in the
opaque `payload` string; envelope fields stay routing/time metadata only;
`enc1:` stays reserved and rejected, and payload size budgets keep covering
base64 ciphertext; lexicons keep `application/octet-stream` blob accepts; blobs
stay behind the BFF proxy. Do not add content to the plaintext envelope or
build server-side content features (full-text search, server thumbnails, body
moderation) for v1. Adding an opt-in encrypted space later is a service/UI
branch, not a schema rewrite, and existing plaintext spaces stay readable.

Rejected for v1: server/BFF-side encryption (hides content from the PDS but not
from the community host) and partial E2EE. Revisit when: any one is true - the
app is hosted for communities whose operator is untrusted by members; real
members will share sensitive content; confidentiality becomes a product
promise; a community or partner requires E2EE. D3 (dedicated community
authority account) stays on the alpha path because future key custody belongs
to the authority.

## D17 - Working product idea: personal story spaces with mutual invitations

Decision (2026-12-19): the first product is a friends-only stories app built
around each account's personal story space, reached through explicit mutual
invitations. This supersedes the single central community space as the default
shape for this product; the protocol pieces stay the same.

- **Personal space per account.** Each atproto account gets one personal
  community space (authority = the account DID; space host = the account's PDS,
  subject to real-PDS smoke-test verification), created lazily when they first
  sign in. Stories, the space's comments and the member roster live there; each
  member's records and blobs live in their own repo on their own PDS. Rooms are
  not a UI concept: nobody browses or switches spaces; the personal space is
  hidden plumbing.
- **Mutual invitations are explicit in-app connections, not Bluesky follows.**
  A user invites another by handle/DID; when both sides accept, the app adds
  each account to the other's personal space (read access to watch stories;
  write access to comment), signed with each account's own authority session
  (needs `manage=update` in the space OAuth scopes). Removing a mutual removes
  them from your space; membership is dropped when the relevant account next
  signs in. Public follow graphs, AppView mutuals and follow-to-membership
  automation are out of scope for the MVP.
- **Only the owner posts stories in their space.** A user's stories are always
  written to their own personal space. Mutuals may comment on those stories
  (comment records in the author's space) but never post stories into someone
  else's space; the app does not display non-owner stories from a space.
  Stories expire after 24 hours as before, with the existing opportunistic
  cleanup.
- **One aggregated story feed.** The home screen lists active stories from the
  viewer's mutuals in one ring / feed (one bubble per mutual with active
  stories), opens a story with its comments, and posts new stories to the
  viewer's own space. No room switcher, no member directory, no general public
  feed, no messaging/chat spaces, no discovery, no notifications/push in the
  MVP. At a small friends scale the app reads each mutual's space on demand;
  caching/indexing is a later scale step.
- **Trust and cost.** D16 applies unchanged: content is members-only/exclusive,
  not confidential from PDSes, space hosts or the app operator. Hosting stays a
  single tiny web app (OAuth, sessions, rendering, blob proxy; one shared
  instance) plus a domain; data and photos stay on members' PDSes; no media
  bucket, feed indexer, sync stream or chat service is required for the MVP.

Revisit when: room-style multi-circle sharing is wanted (multiple spaces per
account), a public or community space is reintroduced, or a real PDS cannot act
as a space host for ordinary accounts (then we need a space-host fallback or
self-hosted PDS). Open details before building: the exact comment record shape
(new NSID vs a story-targeted reply), invite/accept storage and offline
membership sync, and the invite/unfriend UX.

## D18 - Record shapes and handshake for personal story spaces

Decision (2026-12-19): settles the record shapes and app rules for D17.

### Story comments

- New record `com.yapchat.storyComment`, key `tid`, added to the
  `com.yapchat.community` space type's `collections`. Fields: `story` (required
  strongRef to the target `com.yapchat.story` record), `createdAt` (datetime),
  `expiresAt` (datetime, copied server-side from the target story), `payload`
  (string, maxLength 5000). Comments are flat (no `reply` field), text-only (no
  blob), and carry no author field (the repo identifies the commenter). Payload
  is the D14 opaque envelope: `{ "v": 1, "text": "..." }`, text 1..300
  graphemes and at most 3000 UTF-8 bytes, control characters stripped except
  newline/tab; `enc1:` stays reserved for future encryption.
- Server rules: the target must be an active story owned by the space
  authority; the commenter must be a mutual with write membership in the
  story owner's personal space; the server fetches the target story, validates
  it and copies its `expiresAt`. Comments are written in the commenter's repo
  inside the owner's space and listed chronologically, skipping malformed
  records and collecting per-repo errors.
- Expiry/cleanup: comments are hidden once `expiresAt` passes (or the story is
  gone). Story authors' existing cleanup deletes only their own story;
  commenters may delete their own expired comments best-effort while still
  members (`storyComment` delete scope); records that cannot be removed stay
  hidden. Story views expose the story `cid` so comments can form the strongRef
  target.
- OAuth scopes: add
  `space:com.yapchat.community?authority=*&collection=com.yapchat.storyComment&action=create`
  and `action=delete`.

### Mutual invitations and membership handshake

- Invitations are app state, not atproto records: a pending/accepted/declined/
  cancelled invitation table in the app SQLite database plus a pending
  space-membership-change queue. No public invite/friend records and no Bluesky
  follow-graph mutuals. Single shared app instance for the MVP; accepted access
  lives in spaces, so losing the database loses only pending UI state.
- Invite: the inviter enters a handle/DID and the app stores a pending row. No
  space action happens at invite time - the invitee gets no membership or
  credential before accepting.
- Accept: after both sides agreed (inviter at invite, invitee at accept), the
  app applies both halves idempotently. The invitee's current session adds the
  inviter to the invitee's personal space via `putMembers` (read + write) and
  writes the inviter's `com.yapchat.member` record in the invitee's space. The
  inviter's stored OAuth session adds the invitee to the inviter's space and
  writes the invitee's member record. If the inviter's session is unavailable
  or revoked, the invitee's half applies now and the inviter's half is queued
  for automatic application on the inviter's next sign-in. Stories are shown
  only when the actual membership exists both ways. Simultaneous cross-invites
  collapse into one mutual relation.
- Decline/cancel: mark the database row; nothing changed in any space, so there
  is no cleanup.
- Unfriend: the person acting removes the other from their own space and roster
  with their session immediately; the other side's removal is queued for that
  person's next sign-in. The app stops showing non-mutual stories immediately.
- Roster: reuse the existing `com.yapchat.member` shape with `role: "friend"`;
  the owner is implicit (no owner member record; the space authority is always
  allowed to write in its own space). Add `manage=update` to the space OAuth
  scopes for `putMembers` / `removeMembers`.

### Personal space type and owner-only stories

- Reuse `com.yapchat.community` (`key: literal:self`): one personal space per
  account authority, URI `at:space/<did>/com.yapchat.community/self`, hosted by
  the account's PDS and created lazily on first sign-in/accept. Keep the
  `community` NSID for now (rename optional before launch).
- Collections: add `com.yapchat.storyComment`; `story`, `profile` and `member`
  stay active; keep `post` and `media` listed but dormant for the stories MVP
  UI. Profile remains `literal:self` per space; the app joins a person's
  profile from their own space onto their stories/comments.
- Owner-only stories is an app/service rule, not a record field: listing
  accepts `com.yapchat.story` records only from the space authority's repo;
  story creation is rejected for non-owners; non-owner story records are
  ignored. Friends have space write membership so they can comment, but the app
  offers no friend UI for posting stories into another space and only writes
  `storyComment` records on their behalf.
- App view: stop selecting a single global space; enumerate the viewer's
  `com.yapchat.community` spaces, identify each by authority, lazily create the
  viewer's own, and aggregate active owner-authored stories from each mutual's
  space into the home ring. Comments are read in the story owner's space.

Revisit/unverified: real PDS ordinary-account space hosting and `listSpaces`
visibility; exact `manage=update` scope spelling against the scope parser;
existing tests that assume single-space resolution. Implementation follows
after this decision.
