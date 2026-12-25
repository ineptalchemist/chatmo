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

Amended by D29 (2026-12-22): the domain is now chosen - `chatmo.space`, bought
2026-12-22 (D29). The app origin is not deployed there yet.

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

D17 amendment (2026-12-21): with personal story spaces each account is the
authority of its own space; this dedicated account stays a future option for a
reintroduced shared space or key custody, not a v1 requirement.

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

Amended by D29 (2026-12-22, pre-launch): the namespace moves from
`com.yapchat.*` to `space.chatmo.*` (D29), before any real records exist.

## D9 - Client: a confidential client (BFF)

The browser never holds OAuth sessions or space credentials; a server-side
client does the credential dance (60 s delegation token, 10 min space
credential, renewal) and renders pages. The client framework is Astro (D12).

D33 (2026-12-25) keeps this for the web app as a hybrid bridge, but native
apps are public OAuth clients with device-held sessions and direct PDS/space
calls.

## D10 - Trust model: community trust, expandable

v1 assumes "your friends host the server, you trust your friends, and everything
shared is meant for the invited circle." The architecture should not block
stronger models later (self-hosting, encryption, collective key control) - the
expansion options are tracked in open-questions. D33 (2026-12-25) reduces the
server's authority for native users by moving their OAuth credentials to the
device; trust in the PDS and space host for content remains.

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
          "payload": { "type": "string", "maxLength": 9000 }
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
          "payload": { "type": "string", "maxLength": 6000 }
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
          "payload": { "type": "string", "maxLength": 20000 }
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
- **Size limits (amended 2026-12-19, D18):** atproto lexicon `maxLength` counts UTF-8 **bytes**, not characters; where users see a counter, a matching `maxGraphemes` is enforced in app validation. Content fields carry both: `post.text` 300 graphemes / 3000 bytes, `story.text` 200 / 2000, `media.caption` 300 / 3000, `media.alt` each 300 / 1000, `profile.displayName` 64 / 256, `profile.bio` 256 / 1000. The envelope `payload` `maxLength` must accept both the unencrypted JSON and the future marked ciphertext for the **worst-case JSON escaping** - quotes, backslashes and newline/tab can double a byte's escaped size. Marked ciphertext length is `5 + 4 x ceil((JSON bytes + 28) / 3)` (5-byte `enc1:` marker, 28-byte nonce + tag, base64). Worst-case budgets: post 6,017 B JSON -> 8,065 B ciphertext (limit 9000); story 4,017 -> 5,401 (6000); media 14,040 -> 18,765 (20000); profile 2,545 -> 3,437 (4000, unchanged); D18 `storyComment` 6,017 -> 8,065 (9000). App validation strips control characters other than newline and tab, checks the encoded `payload` string length before writing, and rejects a payload that exceeds the record's `maxLength`.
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
stay behind the BFF proxy. D33 (2026-12-25) has native clients fetch blobs
directly from the space host with their own space credential; the
no-confidentiality claim is unchanged. Do not add content to the plaintext
envelope or build server-side content features (full-text search, server
thumbnails, body moderation) for v1. Adding an opt-in encrypted space later is a service/UI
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

### Amendment (2026-12-21): scopes and authorities

Each account creates and is the authority of its own personal space, so the
OAuth scope list splits by what the signed-in member is touching: own-space
grants (creating the space, managing the roster, creating/updating/deleting
their own records) use `authority=self`; only reads of spaces where the member
is a member (friends' spaces) keep `authority=*`, deliberately - there is no
single community authority DID to name. D3's dedicated community account stays
a future option for key custody or a reintroduced shared space, not a v1
requirement. The lexicon NSIDs stay `com.yapchat.*` as a placeholder:
publishing them (DNS `_lexicon` TXT plus `com.atproto.lexicon.schema` records)
waits for a real domain, and until then every grant names an explicit
`collection` (`collection=*` where the action is collection-independent).

Amended by D29 (2026-12-22): the `com.yapchat.*` placeholder is superseded - the
namespace is `space.chatmo.*` (D29), and publishing the lexicons under it is
stage S5 of `plan/2026-12-22-chatmo-rename.md`.

Amended again (2026-12-25, #32): the seven `space.chatmo.*` lexicons are
published from `chatmo.bsky.social` (`did:plc:yykl2qldpspy4hcqzaif4jdb`) with
the Cloudflare TXT `_lexicon.chatmo.space = did=<publisher DID>`. Read and
manage grants now omit `collection=*` and let the PDS expand the published
`space.chatmo.community` declaration at token issuance; the dormant
`space.chatmo.post` and `space.chatmo.media` create grants are removed (the
current list is 12 space grants: 7 own-space, 5 cross-space). `scopeCoversConfig`
parses space permissions, accepts declaration-expanded tokens with resolved
`authority=self`, and requires re-consent for tokens carrying the old
`collection=*` wildcard on read/manage grants.

## D18 - Record shapes and handshake for personal story spaces

Decision (2026-12-19; amended 2026-12-19 after independent review): settles the
record shapes and app rules for D17, and amends the D14 payload length budgets
for worst-case JSON escaping.

### Story comments

- New record `com.yapchat.storyComment`, key `tid`, added to the
  `com.yapchat.community` space type's `collections`. Fields: `story` (required
  strongRef to the target `com.yapchat.story` record), `createdAt` (datetime),
  `expiresAt` (datetime, copied server-side from the target story), `payload`
  (string, maxLength 9000). Comments are flat (no `reply` field), text-only (no
  blob), and carry no author field (the repo identifies the commenter). Payload
  is the D14 opaque envelope: `{ "v": 1, "text": "..." }`, text 1..300
  graphemes and at most 3000 UTF-8 bytes, control characters stripped except
  newline/tab; `enc1:` stays reserved for future encryption.
- Server rules: the target must be an active story owned by the space
  authority; the commenter must be a mutual with write membership in the story
  owner's personal space; the server fetches the target story, validates it and
  copies its `expiresAt`. Comments are written in the commenter's repo inside
  the owner's space and listed chronologically, skipping malformed records and
  collecting per-repo errors. The story view exposes the story's `cid`; because
  `space.listAll` records expose `cid` but no full URI, the target URI is built
  as `at:space/<owner>/com.yapchat.community/self/<owner>/com.yapchat.story/<rkey>`
  (confirm the exact form in protocol tests) and the fetched record's `cid`
  must match.
- Expiry/cleanup: comments are hidden once `expiresAt` passes (or the story is
  gone), and the app view hides comments from authors who are no longer
  mutuals. Story authors' existing cleanup deletes only their own story;
  commenters may delete their own expired comments best-effort while still
  members (`storyComment` delete scope); records that cannot be removed stay
  hidden.
- OAuth scopes: add
  `space:com.yapchat.community?authority=*&collection=com.yapchat.storyComment&action=create`
  and `action=delete`.
- Implementation impact: adding the collection touches
  `lexicons/com/yapchat/community.json`, `pnpm lex:build`,
  `src/server/lexicons.ts`, exact collection lists in lexicon tests, the payload
  kind helpers, fake-space and fixtures. No PDS lexicon publication is needed
  because the scopes name explicit collections. Existing single-space tests
  need updating for multi-space resolution.

### Mutual invitations and membership handshake

- Invitations are app state, not atproto records: a pending/accepted/declined/
  cancelled invitation table in the app SQLite database plus a pending
  space-membership-change queue. No public invite/friend records and no Bluesky
  follow-graph mutuals. For this single shared app instance the database is
  **authoritative for accepted mutual edges**, not just pending UI state,
  because a member's PDS `listSpaces` does not list spaces they were added to
  but have not yet written in. Treat the database as important state (back it
  up); if recovery is ever needed, current mutuals can be rebuilt from each
  viewer's own personal-space roster plus membership probes of candidate
  personal spaces.
- Invite: the inviter enters a handle/DID and the app stores a pending row. No
  space action happens at invite time - the invitee gets no membership or
  credential before accepting.
- Accept: after both sides agreed (inviter at invite, invitee at accept), the
  app applies both halves idempotently. The invitee's current session adds the
  inviter to the invitee's personal space via `putMembers` (read + write) and
  writes the inviter's `com.yapchat.member` record in the invitee's space. The
  inviter's stored OAuth session (restored server-side) adds the invitee to the
  inviter's space and writes the invitee's member record. If the inviter's
  session is unavailable, revoked, or lacks the new scopes (old grants must
  re-consent), the invitee's half applies now and the inviter's half is queued
  for automatic application on the inviter's next sign-in; treat insufficient
  scope like an unavailable session and force re-consent. Stories are shown
  only when the actual membership exists both ways.
- Races and idempotence: store one row per normalized unordered pair
  (`min(did), max(did)`) with a unique constraint; check status transitions in a
  SQLite transaction before any space write, so simultaneous cross-invites
  collapse to one mutual relation and a cancel/decline cannot race an accept
  into applying a stale invite.
- Decline/cancel: mark the database row; nothing changed in any space, so there
  is no cleanup.
- Unfriend: the person acting removes the other from their own space and roster
  with their session immediately, and also attempts the other side immediately
  using the other person's stored OAuth session. Only if that session is
  unavailable/revoked is the other side's removal queued for their next sign-in.
  The app stops showing non-mutual stories and comments immediately.
- Roster: reuse the existing `com.yapchat.member` shape with `role: "friend"`.
  The owner is implicit: the space authority is always allowed to write in its
  own space even when the roster is non-empty, with no owner member record.
  Friend write trust comes from the accepted mutual membership/roster intent,
  not the space writer set (a newly added friend has no writer-set row until
  their first write, so the current writer-set check would reject their first
  comment). Update the allowlist helpers and unit/protocol tests accordingly.
- OAuth scopes: add the explicit `read_self` manage grant
  `space:com.yapchat.community?authority=*&collection=*&action=read_self&manage=update`
  (without explicit `action=read_self` the parser defaults `action` to
  read/create/update/delete, re-broadening the grant), plus
  `space:com.yapchat.community?authority=*&collection=com.yapchat.member&action=create`,
  `action=update` and `action=delete` for writing/removing friend roster
  records. `manage=update` is valid and is exactly what `putMembers` /
  `removeMembers` assert. Existing sessions lacking the new scopes must
  re-consent; protocol tests currently use bearer tokens and bypass scope
  checks, so scope coverage needs a real-token or parser test.
- Unverified/environment: ordinary real-PDS space hosting and memberspace
  support are not yet confirmed. A friend whose PDS does not support spaces or
  memberspaces must get a clear error at accept/invite time instead of a
  half-applied handshake. (2026-12-23: personal-space hosting, story create
  and read, media fetch and the two-sided membership handshake (invite/accept,
  unfriend) verified on bsky.social for two accounts -
  `plan/2026-12-23-first-live-run.md`.)

### Personal space type and owner-only stories

- Reuse `com.yapchat.community` (`key: literal:self`): one personal space per
  account authority, URI `at:space/<did>/com.yapchat.community/self`, hosted by
  the account's PDS and created lazily on first sign-in/accept. Keep the
  `community` NSID for now (rename optional before launch).
- Collections: add `com.yapchat.storyComment`; `story`, `profile` and `member`
  stay active; keep `post` and `media` listed but dormant for the stories MVP
  UI.
- Profiles: keep `com.yapchat.profile` (`literal:self`) per space, and do not
  read a commenter's profile from their personal space (the viewer may not be a
  mutual of that commenter and cannot open it). When applying a mutual
  connection or posting a comment into a space, the member's session ensures
  their current `profile/self` record exists in their repo inside that space;
  views join profiles from the space itself and fall back to the DID when a
  profile record is missing.
- Owner-only stories is an app/service rule, not a record field: listing
  accepts `com.yapchat.story` records only from the space authority's repo;
  story creation is rejected for non-owners; non-owner story records are
  ignored. Friends have space write membership so they can comment, but the app
  offers no friend UI for posting stories into another space and only writes
  `storyComment` records on their behalf.
- App view: do not rely on `listSpaces` to find mutuals' spaces - it only
  returns spaces the caller is the authority of or already holds a repo in, so
  a freshly added friend's space is absent until they write there. Enumerate
  the accepted mutuals from app state, construct each space URI from their DID,
  and use `listSpaces` only to find/confirm the viewer's own personal space by
  authority (paginate if needed). Aggregate active owner-authored stories from
  each mutual's space into the home ring; read comments in the story owner's
  space. Keep a process-level credential cache keyed by viewer DID + space URI
  so loading N mutuals does not perform N credential exchanges per request.

Revisit/unverified: real PDS ordinary-account space hosting and memberspace
support; exact space-record URI form and `cid` matching for story comments;
existing tests that assume single-space resolution; new OAuth scopes require
re-consent of existing sessions. Implementation follows after this decision.
(2026-12-23: personal-space hosting, memberspace changes and story comments
verified on bsky.social for two accounts - see
`plan/2026-12-23-first-live-run.md`; expiry cleanup and declined/cancelled
invites still unverified.)

D33/D34 (2026-12-25): native clients cannot rely on a server-owned database,
so each member's half of a friendship moves to their `space.chatmo.member`
roster record plus memberspace entry; pending invites become ephemeral
rendezvous delivery state ([docs/friends.md](friends.md)). The SQLite tables
become transitional web-BFF state until the migration lands.

## D19 - Visual direction: the v1.7 pastel design supersedes the old look

Decision (2026-12-21/22): the approved `yapchat-design` v1.7 direction is the
product's visual design - a pastel Rosé Pine-family palette designed as a
matched light/dark pair, all-mono typography (provisional Space Mono Bold
wordmark + DM Mono UI/body stand-ins), subtle retro cues (sparkles, glass
pills, soft gradients), and the concave dock cradle as the single concave
motif. The earlier warm "neighbourhood clubhouse" direction in `docs/design.md`
and the old CSS tokens are superseded; they are a reference for product
behaviour only. The token contract is `design/tokens.json` (W3C DTCG draft
format), from which `scripts/build-tokens.mjs` generates the CSS custom
properties; light-mode muted
and control boundaries were adjusted from the mockup values to pass WCAG AA
(original vs adjusted recorded in `docs/design.md`).

Because: the owner reviewed the yapchat-design v1-v1.7 exports and approved
v1.7 as the direction to implement; the old direction was explicitly rejected,
and a machine-readable token source keeps Penpot, docs and CSS from drifting.

Revisit when: the exact wordmark typeface is identified (Space Mono is a
stand-in; the owner wants the real face), or the mono-family legibility review
(D2's revisit clause) triggers a change.

## D20 - Stories rail-first main screen, browser-native

Decision (2026-12-21/22): the signed-in home is the stories rail
(`/stories`): one large image-led card per person with an active story
(306×480 mobile rail, 350×624 expanded at x=20 y=106 with a 350×64 comment
bar; desktop 1440×900 carousel of 360×560 cards, gap 32, with 760×660
expanded + 760×64 comment bar), a `your story` card first when the viewer has
an active story, and a floating 286×64 glass dock (`gallery` / camera /
`friends`). Interaction is browser-native only: CSS scroll-snap rail, native
links/forms, no client framework, no JS carousel. The camera button opens the
existing image-picker upload form (JPEG/PNG/WebP only, no video); the
`gallery` dock label links to `/stories`. The full spec with states, routes
and components is `docs/design-stories.md`.

Because: the owner approved the rail-first model from the design project and
wants the app to stay minimal and framework-free - native scroll, links and
forms are enough for these interactions.

Revisit when: a state is needed that links/forms/scroll-snap genuinely cannot
express (e.g. live indicator sync), or a client framework decision changes.

Superseded on desktop by D23 (v1.8 desktop v2): the desktop expanded view is
the 1000×640 overlay rather than the 760×660 composition above; the mobile
rail-first layout stands.

## D21 - Theme follows the system; minimal app for the stories MVP

Decision (2026-12-21/22): theming follows `prefers-color-scheme` only - light
and dark are a designed pair, and there is no manual theme toggle for now.
Deferred as low-priority future work: the manual toggle and any seen/unread
state utility (the v1.4 unread-dot design exists but waits for data). The app
stays minimal for the stories MVP: no unread indicators, no video capture
(image stories only). J6 retired the unused shared-space surfaces: `/feed`,
`/post` and `/members` are removed and the old `PostCard`, `MemberList`,
`MemberRow`, `StoryRing`, `StoryViewer` and `StoryComments` UI is gone, with
server legacy modules and tests kept.

Because: the owner wants the smallest thing that demonstrates the friends
stories loop, and every deferred feature has a clean seam to add later without
rework.

Revisit when: unread state or a theme toggle is actually wanted.

## D22 - Typography: self-hosted mono fonts now

Decision (2026-12-21/22): all text is monospace. Fonts are self-hosted with
their OFL licences in `public/fonts/`: Space Mono Bold 700 for the wordmark
and DM Mono for all UI/body text - both explicit provisional stand-ins, and the
wordmark is to be replaced by the exact typeface once it is identified; the
owner wants the real face if possible. No external font CDNs.

Weights: the token contract keeps `weightRegular: 400` and `weightBold: 700`.
Space Mono ships 700 in this repo (wordmark only). DM Mono upstream ships
300/400/500 only; this repo ships 400 (Regular) and 500 (Medium), and
`src/styles/global.css` declares a 700 `@font-face` alias pointing at
`DMMono-Medium.woff2`, so bold (600-700) requests resolve to Medium 500 with
no synthetic emboldening - `500` and `700` render identically. Light 300 is
not included.

Because: the approved v1.7 direction is all-mono (design D2), self-hosting
keeps the app dependency-free and deterministic for screenshot tests, and the
exact wordmark face cannot be determined from the exports alone. Mapping bold
to Medium avoids faux-bold without shipping a face nothing else uses.

Revisit when: the exact wordmark typeface is identified, or the mono body
legibility review after living with DM Mono.


## D23 - Desktop v2 (v1.8) is the desktop target (2026-12-22)

Decision (2026-12-22, owner-approved): adopt yapchat-design **v1.8 desktop
v2** (page `07 Desktop v2`, `design/versions/v1.8/`, design decisions D12-D13
of that repo) and its hand-authored HTML/CSS reference
(`design/exports/html/desktop-v2/`) as the desktop implementation target. The
desktop carousel stays the v1.7 layout (three 360×560 cards, gap 32, y=144);
the expanded view becomes the v2 overlay: 1000×640 card at x=220, y=112 with
30px corners, top-left 44px avatar + 20px name plate, top-right time pill,
bottom-left rose rule + `ALT TEXT` eyebrow + two-line 13px description over a
bottom scrim, a right-side 260px comments column (`N COMMENTS` + hairline,
24px avatar chips, names/times/text over a right gradient; superseded by D25:
compact bottom-right 320px panel, first four comments visible + scroll), and a 1000×64
comment bar at x=220, y=772; 36px close in a 44px hit box. Mobile stays
v1.7 (350×624 expanded, 350×64 bar). The `ALT TEXT` description uses the
story's existing `text` payload (full text; rail shows the one-line excerpt) —
no new payload field or protocol change; unread dot remains deferred (D21).

Implementation constraints: read-only port of the reference — self-hosted
fonts (no Google Fonts CDN), inline SVG icons (no text arrows/× glyphs),
`prefers-color-scheme` only (no theme-query JS), native links/forms, AA
contrast for all overlay text/scrims (the reference's low-alpha overlays need
strengthening), and new geometry/size/shadow/overlay values as tokens in
`design/tokens.json` + generator tests. `docs/design.md`,
`docs/design-stories.md` and `docs/shape.md` are updated; J5 implements the
desktop v2 overlay and preview/baseline update; J4 wires `/stories` mobile
first.

Because: the owner reviewed the hand-authored v1.8 desktop v2 iteration and
approved it as the desktop target (2026-12-22); the reference is semantic,
much smaller than Penpot codegen and directly portable to our SSR kit, while
the v1.7 desktop mockups stay intact in the design repo as history.

Revisit when: the owner changes the desktop direction, or the desktop v2
overlay needs a design state not covered here (e.g. a separate alt-text field
or desktop comment interactions requiring JS).

Superseded in part by D25 (2026-12-22): the right-side 260px comments column,
the right-edge ink scrim and the expanded-card drop shadow are replaced by a
compact bottom-right 320px ink panel (first four comments visible, the rest
scroll inside the panel) on a shadow-less expanded card; the rest of desktop
v2 stands.

## D24 - Expanded story carousel and centered carousel starts (2026-12-22)

Decision (2026-12-22, owner-approved): the expanded story view is a full
browser-native scroll-snap carousel over the active story list, and both the
rail and expanded carousels start centered on their first item. One slide per
active story record (same display order as the rail: own stories newest first
when active, then mutuals newest active first; current fixtures are one story
per author) renders the existing expanded composition (`StoryExpandedDesktop`:
card, ALT TEXT, comments, comment bar) in `StoryExpandedCarousel`; each slide
loads its own comments server-side, keeps its own form action/storyUri/storyCid
and own-story disabled note, and has no duplicate DOM ids (the selected slide
keeps `comment-text` / `comments-heading`, other slides use
`comment-text-<slug>` / `comments-heading-<slug>`; `aria-labelledby` and label
`for` follow). No client JS, framework or new dependencies.

Geometry and anchoring: each slide is 100% of the carousel's scrollport width
with `scroll-snap-align: center` on an `x mandatory` track, so the first slide
is centered at scroll position 0. A selected story slide opens centered through
the canonical URL `/stories?story=<repo>/<rkey>&carousel=1#story-slide-<slug>`
(the fragment anchor scrolls the track; the `carousel=1` marker lets a clean
direct `/stories?story=<repo>/<rkey>` GET redirect once to it without looping,
because fragments never reach the server). Rail card links, post redirects and
comment POST redirects use that canonical URL; `?compose=1` still wins and
unknown/expired targets still render the expired state. Desktop prev/next are
per-slide anchor links in the 48px viewport gutters outside the card (glass
rail-arrow style, 44px hit target, descriptive `Previous/Next story: <author>`
labels), clamped with no wrap-around: the first slide has no previous link and
the last has no next link. Mobile hides arrows and uses native horizontal
swipe. The desktop expanded card clamp reserves those arrow gutters
(`min(1000px, 100% - 2 * 112px)`), leaving 1440×900 at 1000×640 x=220 y=112
and narrowing instead of overlapping arrows at 1024–1167px.

Centered rail starts: the rail track uses symmetric start/end padding
`(track width - card width) / 2` and centered item snapping
(`scroll-snap-align: center` with matching `scroll-padding-inline`), so the
first card is centered at initial load on mobile 390×844 and desktop 1440×900
(desktop no longer shows a 3-card group; the first card centers at x=540 and
following cards flow right from x=932). Rail arrows stay at the 48px viewport
edges, outside the centered card; the mobile indicator aligns with the
centered card's left edge. `/dev/stories` previews use the same rules
(`mobile-rail`, `own-story`, `desktop-carousel`, and the 7-slide expanded
carousels in `mobile-expanded` / `desktop-expanded` starting centered on
maya).

Accessibility: the carousel is a labelled region (`aria-label="Expanded
stories"`, `aria-roledescription="carousel"`) with grouped/labelled slides
(`aria-roledescription="slide"`, `Story N of M: <author>`), a focusable
keyboard-scrollable track (`tabindex="0"` native scroll), 44px glass arrows,
no horizontal page overflow at 390/1440, and no new animation (reduced-motion
rules unchanged). Mobile-native slice 3 (#83) removed the earlier mobile
`scroll-margin-top` workaround: the expanded story scrolls inside its own
scrollport (`.expanded-inner`) while the comment bar stays sticky, so
fragment anchors only move the horizontal track and the document stays locked
(see `docs/design-stories.md` section 3 and `docs/design.md` section 12).

Because: the owner approved the expanded carousel and centered-start rules
(2026-12-22) while keeping the app browser-native; fragment anchors plus one
canonical marker provide selected-slide centering and clamped adjacent links
without any client script.

Revisit when: active-slide tracking, indicator sync or rail arrow
prev/next state is wanted (all need client JS), or the desktop arrow/card
gutter geometry changes.

## D25 - Lighter expanded card: compact bottom-right comments panel and no drop shadow (2026-12-22)

Decision (2026-12-22, owner feedback on issue #54): on the v1.8 desktop v2
expanded overlay the full-height 260px right-hand comments column and the
right-edge ink scrim are retired, and the expanded card no longer casts
`elevation.desktop.card`:

- **Compact bottom-right comments panel.** Desktop comments move into a
  rounded ink panel inside the expanded card, anchored 24px from the card's
  right edge and 20px from its bottom (`size.commentsRight` /
  `size.commentsBottom`), 320px wide (`size.commentsW`), 20px corners
  (`radius.panel`), filled with `glass.scrim.panel` (`rgba(25,23,36,0.72)`,
  the existing 0.72-ink level) and using fixed light `palette.light.surface`
  text in both themes so worst-case contrast over a pure white photo is
  **6.76:1** (AA). `StoryCard` drops the `scrim--right` element and the
  right-scrim tokens/geometry (`glass.scrim.right`, `size.scrimRightW`,
  `size.scrimRightSolid`) are removed. The bottom-left `ALT TEXT` block
  reserves the panel width: `max-width: calc(100% - altTextLeft - space-5 -
  commentsW - commentsRight)` keeps at least a 20px gutter at the narrowest
  desktop card (1024px viewport → 800×640 card, 406px ALT box / 392px text,
  four wrapped lines) and 64px at 1440px (562px box).
- **First four visible, rest scroll inside the panel.** The panel is capped
  at `size.commentsPanelMaxH` 220px so the `N COMMENTS` header (total
  unchanged), hairline and first four comments (chronological, oldest first,
  top four = first four) are visible; additional comments scroll vertically
  inside the panel (`overflow-y: auto`, `overscroll-behavior: contain`,
  `-webkit-overflow-scrolling: touch`, thin scrollbar, focusable `section`
  with `tabindex="0"`). When `comments.length > 4` a subtle server-rendered
  `scroll for more` hint sits in the header. No client JS.
- **Mobile expanded keeps comments below the card** (no corner space) with the
  same cap: `max-height: size.commentsMobileMaxH` 254px shows the header and
  first four comments and scrolls the rest inside the focusable panel; the
  comment bar stays above comments and the own-story disabled note is
  unchanged. No arrows or layout regressions from J8.
- **Expanded card shadow removed.** `box-shadow: none` on
  `.story-card--expanded` in the desktop media query, the
  `[data-frame='desktop']` preview pin and the `expanded` container query.
  Rail cards keep `elevation.desktop.card`; dock/comment-bar, arrow, close
  and camera/send shadows are unchanged.
- **Demo/preview data.** `/dev/stories` maya comments grow 3 → 5 (adding noor
  and omar, chronological oldest-first) and fake-mode `fixtures/comments.json`
  adds Fin and Gia comments to Bob's own story (3 → 5) so the cap and panel
  scroll are demonstrable; `fake-social.unit.test.ts` and `/dev/stories`
  notes/state copy update. The J7 screenshot state names/count (10) are
  unchanged; CI refreshes changed baselines.

Because: the owner found the expanded card's big drop shadow over the page
heavy and obstructive, and the full-height right column plus right-edge dark
scrim blocked the image. The corner panel keeps comments readable over a
compact AA fill and shows the first four without a full-height wall of text.

Revisit when: the owner wants another desktop comment placement, or comments
need client-side controls (reply/like/pagination) that a native scroll panel
cannot express.

## D26 - Lighter card shadow/scrims and neighbor peeks (2026-12-22)

Decision (2026-12-22, owner feedback on issue #55):

- **Smaller rail card shadow.** `elevation.desktop.card` is toned down from
  the v2 reference's `0 24px 52px` (light 0.16 / dark 0.5) to a small soft
  lift: light `0 6px 16px rgba(87, 82, 121, 0.10)`, dark
  `0 6px 16px rgba(7, 6, 12, 0.28)`. The expanded overlay card stays
  `box-shadow: none` (D25); dock, comment-bar, arrow, close, camera and send
  shadows and the `glass.scrim.panel` comments-panel fill (0.72) are
  unchanged.
- **Scrims lowered to the AA floor.** `glass.scrim.card`, `glass.scrim.top`
  and `glass.scrim.bottom` drop to ink alpha 0.63 (`rgba(25,23,36,0.63)`),
  the lowest common value that keeps fixed light `#FFFAF3` text at AA over a
  pure white photo: **4.92:1** (0.62 would give 4.78:1; 0.615 fails at
  4.70:1). `glass.scrim.panel` stays 0.72 (6.76:1). Fixture art hills stay
  well above AA (≥ 13.53:1).
- **Tighter scrim geometry.** The shared rail/mobile card scrim is 32% of the
  card height (~153px on the 480 mobile card, ~179px on the 560 desktop
  card) with full alpha through its lower 60% (bottom ~19% of the card: ~93px
  mobile / ~108px desktop, clearing the author row top — 56px for the
  avatar/name row, ~66px mobile / ~82px desktop with a caption), then fading
  over its upper 40%. On the desktop expanded card the top scrim is
  112px tall with `size.scrimTopSolid` 60% = 67.2px (covers the name plate
  22 + 44 = 66px) and the bottom scrim is 200px tall with
  `size.scrimBottomSolid` 30% = 60px (the worst-case 200-grapheme / 4-line
  ALT TEXT block starts 66.6px into the scrim at the 1024px card width, so
  it stays fully inside the full-alpha zone). Both expanded scrims are also
  **localized horizontally** with a CSS mask (`mask-image` plus mirrored
  `-webkit-mask-image`) so they no longer span the 1000px card as broad dark
  bands: the top scrim is `#000` through `size.scrimTopMaskSolid` 45% (450px
  at the 1000px card, 360px at 800px) and fades to transparent at
  `size.scrimTopMaskFade` 80% (800px / 640px), staying behind the top-left
  name plate and leaving the top-center/right image clear (the time pill has
  its own 0.68 fill); the bottom scrim is `#000` through
  `size.scrimBottomMaskSolid` 62% (620px / 496px) and transparent at
  `size.scrimBottomMaskFade` 86% (860px / 688px), covering the worst-case ALT
  TEXT box (30+562 = 592px at 1440, 30+406 = 436px at 1024) and fading out
  toward the bottom-right comments panel (panel left edge at 656px at 1440 /
  456px at 1024), which keeps its own 0.72 `glass.scrim.panel` fill.
  `tokens.unit.test.ts` keeps the
  exact-value, composite-ratio, vertical gradient-zone and horizontal-mask
  geometry guards meaningful (top solid covers the name plate + a name width;
  bottom solid covers the ALT box at 1440 and 1024; fade after solid and
  before 100%; panel self-filled or past the fade).
- **Neighbor peeks on the desktop expanded carousel.** At ≥1024px the
  expanded expanded view previews the adjacent stories at the viewport edges:
  first slide shows a next peek on the right, last slide a previous peek on
  the left, middle slides both, a single slide none; hidden below 1024px and
  on mobile preview frames. Each slide renders its own neighbors' peeks
  (`StoryExpandedCarousel`: `.expanded-peeks` layer alongside
  `StoryExpandedDesktop`, images from `imageSrc ?? blobUrl(...)`), so native
  swipe and anchor/arrow navigation need no scroll-state JS and snap, arrows,
  comments and IDs are untouched. Peeks are decorative (`aria-hidden="true"`,
  empty `alt`, `pointer-events: none`, no forms/controls/IDs), sit in an
  absolutely positioned `inset: 0; overflow: hidden` layer so they never add
  scroll width or page overflow, and stay below the z-index 3 arrows. They
  use the same clamped card width/height as the centered card, a 32px gap
  (`size.railGapDesktop`), the same y=112 top, 30px radius, a thin glass
  border and no shadow; placement at 1440 is x=1252 next / right edge 188
  prev (188px visible each side), at 1024 x=944 / right edge 80 (80px
  visible). Recessed treatment: `size.peekScale` 0.94 (height ~602px),
  `size.peekOpacity` 0.72, `filter: saturate(.85) brightness(.92)`, with the
  transform origin on the gap-side edge (`left center` next / `right center`
  prev) so the visible edge stays at the gap. Centered card geometry
  (1000×640 at x=220/y=112 at 1440, 800×640 at 1024, 350×624 at x=20 on
  mobile) is unchanged.

Because: the owner reviewed the redesigned `/stories` and asked for the
remaining card shadows and top/bottom scrim bands to be lighter and smaller
while keeping fixed-light text AA, and for partial, slightly recessed
previews of the previous/next story cards at the edges so the desktop
carousel reads with depth. A PM visual review of the J10 screenshots found
the lowered 112px/200px scrims still read as full-width dark bands, so the
follow-up masks them horizontally behind their text corners: avoiding a
full-width dark band over the clean image while preserving the 63% AA floor
behind the name plate and ALT TEXT. Rendering peeks per slide is
browser-native and avoids touching snap mechanics or adding client JS.

Revisit when: the owner wants different peek visibility/scale or another
carousel treatment, or a real photo/contrast review shows the 0.63 AA floor
needs raising. CI refreshes the changed stories screenshot baselines from its
artifact: at least the four desktop states (`stories-desktop-carousel-light/dark`,
`stories-desktop-expanded-light/dark`), and likely the mobile rail/expanded
states too because the shared card scrim is lighter and shorter.

## D27 - Continuous desktop expanded carousel with scroll-focus and near-fullscreen expand (2026-12-22)

The owner reviewed J10's `/stories` refinement and found the decorative clipped
neighbor tabs (`.expanded-peeks` / `.expanded-peek`) read as dead multicolored
edge fragments instead of a real carousel. This decision replaces them with a
single continuous centered desktop track plus three refinements: scroll
auto-focus, click-to-expand near fullscreen with the comment pill bar kept
visible, and subtle Rosé Pine Dawn/Base focus and transparency effects. D27
supersedes D26's fake peeks and relaxes D20/D24's zero-JS rule solely for this
tiny progressive-enhancement carousel script: native scroll-snap, fragment
anchor arrows, forms and the no-JS `:target` highlight still work without JS.

- **Continuous desktop track (D26 peeks retired).** At desktop widths
  (`>=1024px` live and the 1440px `[data-frame='desktop']` preview frame) the
  `.expanded-track` is one centered flex scroll-snap track:
  `gap: size.carouselGapDesktop` 28px and symmetric
  `padding-inline`/`scroll-padding-inline` of
  `max(space-12 48px, (track width - slide width) / 2)`. Each desktop
  `.expanded-slide` is `flex: 0 0 var(--expanded-slide-w);
  width: var(--expanded-slide-w); scroll-snap-align: center` with
  `--expanded-slide-w: min(size.cardExpandedTrackDesktopW 920px, track width
  - size.expandedTrackGutterDesktop 224px)`. The first slide is therefore
  centered at `scrollLeft = 0` and the last centers at the right end, with
  real adjacent slides naturally visible in the gutters: at 1440 the active
  card is 920×584 at x=260/y=112 and the 28px-gap neighbors show ~232px on
  each side when present; at 1024 the card is 800×584 at x=112 with ~84px of
  neighboring slides. Slide width uses container-query units on a local
  `.expanded-carousel` container (`container-name: expanded-viewport`), so
  the mobile preview frame keeps the mobile layout on a desktop viewport. The
  `expanded` overlay container query threshold moves from 1024px to 720px
  because the desktop card is now inside an 800–920px slide (the mobile card
  is still 350px). The desktop card, comment bar and comments panel all fill
  the slide (`--expanded-card-w: 100%`); the 320px bottom-right comments panel
  and bottom-left ALT TEXT geometry and masks are unchanged relative to the
  card. At 1440×900 the 584px card plus 20px gap and 64px comment bar land the
  bar at y=716 with `size.expandedDesktopBottom` 120px (total 900px flow).
  Mobile (<1024px and the 390px `[data-frame='mobile']` frame) is untouched:
  full-width slides, 350×624 card at x=20, comment bar and comments below, no
  horizontal overflow.
- **Carousel-level clamped arrows.** Desktop prev/next are now two
  carousel-level anchors (`a.expanded-arrow--prev` / `a.expanded-arrow--next`
  inside `.expanded-carousel`, not per-slide), placed at the 24px viewport
  edges (`space-6`; no `space-7` token exists), vertically centered on the
  584px card at y=112 with `z-index: 6`, glass source and
  `elevation.desktop.arrow`. At the first slide prev is hidden/disabled and
  next points at slide 2; at the last slide next is hidden/disabled and prev
  points at the previous slide. Disabled arrows are rendered with `hidden`,
  `aria-disabled="true"` and no `href`; the script updates `href`,
  `aria-label` and hidden state as the centered slide changes. Without JS the
  server-rendered anchors and native anchor scrolling still work.
- **Scroll auto-focus.** The slide nearest the track center is marked
  `data-active="true"` / `.expanded-slide--active` (with `data-selected` /
  `.expanded-slide--selected` kept in sync). Active slides render at
  `transform: scale(1); opacity: 1; filter: none` with ALT TEXT, comments
  panel and comment bar fully visible; inactive neighbors recede with
  `size.inactiveSlideScale` 0.93, `size.inactiveSlideOpacity` 0.62 and
  `filter: saturate(0.78) brightness(0.95)`, rising to
  `size.inactiveSlideHoverScale` 0.95 / `size.inactiveSlideHoverOpacity` 0.84
  on hover to signal click-to-focus. Inactive neighbor chrome
  (`.stories-comments`, `.alt-block`, `.comment-bar`, `.comment-note`) fades
  to `opacity: 0; pointer-events: none` so neighbors read as clean story cards
  (image + author plate + time pill); the centered slide's chrome fades back
  in. Transitions use `motion.focusFade` 240ms ease and `motion.focusMove`
  320ms `motion.easeOut`; `prefers-reduced-motion: reduce` keeps opacity
  clarity but removes scaled/smooth motion. The server-rendered selected slide
  is active by CSS without JS, and `:target` gets active treatment for no-JS
  hash navigation (`data-enhanced` switches to script-driven state).
- **Tiny progressive-enhancement script.** A self-contained vanilla script in
  `StoryExpandedCarousel.astro` (no framework, no network, no secrets):
  centers the `#story-slide-...` hash or server-selected slide on load;
  listens to rAF-throttled `scroll` and `scrollend` on `.expanded-track` to
  focus the nearest slide, update the clamped arrows and (only on live
  `/stories`) `history.replaceState` the URL hash; steps with ArrowLeft/
  ArrowRight when focus is not inside an input/textarea/select; intercepts
  clicks on an inactive desktop neighbor to prevent inner links/forms and
  smoothly centers it; and toggles near-fullscreen. `/dev/stories` never has
  its hash rewritten.
- **Click-to-expand near fullscreen.** Clicking the active desktop
  `.story-card--expanded` (outside interactive descendants, comments panel,
  comment bar or links/buttons/inputs) sets `data-fullscreen="true"` on
  `.expanded-carousel`. The carousel becomes a fixed viewport overlay with a
  subtle `color-mix(color-bg 76%, transparent)` + `glass.blur` backdrop; other
  slides and arrows hide; the active card grows to
  `min(size.cardFullscreenDesktopW 1320px, viewport - 2 * space-6)` wide
  (1320px at 1440, 976px at 1024) and `calc(100dvh - 120px)` tall (780px at
  900; 30px corners; still no drop shadow) at y=16, and the matching-width
  comment pill bar remains directly below the card inside the viewport (1320×
  64 at y=816 at 1440; 976×64 at y=816 at 1024, bottom 880). A 44px glass
  collapse button (`aria-label="Exit fullscreen"`,
  `title="Exit fullscreen (Esc)"`) sits top-right beside the time pill.
  Clicking the card/backdrop again, clicking that button, or pressing Escape
  restores the continuous track cleanly, keeps body scrolling untrapped, and
  returns focus sensibly (track if focus was on the hidden collapse button).
  `/dev/stories?screen=desktop-expanded` opens on the track, never fullscreen.
  The ALT TEXT, comments panel, name plate and time pill keep their D25/D26 AA
  treatment inside the enlarged card.
- **Tokens.** Add `motion.focusFade` 240ms, `motion.focusMove` 320ms,
  `size.cardExpandedTrackDesktopW` 920px, `size.cardExpandedTrackDesktopH`
  584px, `size.expandedTrackGutterDesktop` 224px, `size.carouselGapDesktop`
  28px, `size.cardFullscreenDesktopW` 1320px, `size.inactiveSlideScale` 0.93,
  `size.inactiveSlideOpacity` 0.62, `size.inactiveSlideHoverScale` 0.95,
  `size.inactiveSlideHoverOpacity` 0.84. Retire `size.peekScale`,
  `size.peekOpacity`, `size.cardExpandedDesktopW/H/X`,
  `size.expandedGutterDesktop`, `size.commentBarDesktopW/Y`. Update
  `size.expandedDesktopBottom` 64px → 120px (112 + 584 + 20 + 64 + 120 = 900)
  and keep `size.cardExpandedDesktopY` 112px. All AA contrast assertions and
  scrim/mask geometry guards stay intact in `src/styles/tokens.unit.test.ts`
  with the new card width/height; `pnpm tokens:build` regenerates
  `src/styles/tokens.css`.
- **Preview and tests.** `/dev/stories?screen=desktop-expanded` opens the
  continuous track (not fullscreen) at 1440×900 with maya centered (index 0)
  and theo's real next slide visible. `e2e/yapchat.spec.ts` replaces the J10
  peek test with the J11 track test: no peek elements, 920×584 centered card
  at x=260/y=112, real neighbors, active/inactive focus styles, arrow
  clamping, neighbor click/scroll/keyboard focus, near-fullscreen geometry
  with visible comment bar, Escape and collapse-button restore, and mobile
  390×844 unchanged. Screenshot baselines are refreshed only by the Linux CI
  screenshots job.

Because: the owner asked for a real continuous carousel in place of decorative
peeks, with scroll focus and a near-fullscreen card that keeps commenting
available. A single native scroll-snap track with real neighboring slides is
simpler than fake layers, keeps every story reachable by swipe/anchor, and a
small progressive-enhancement script gives the focus/fullscreen interaction
while preserving no-JS navigation and forms.

Revisit when: the owner wants different desktop slide width/gap, a different
fullscreen exit treatment, or a review of the subtle inactive-neighbor
opacity/contrast; screenshot baselines refresh from CI after merge.

## D28 - Friends page redesign and secondary-screen rules (2026-12-22)

Decision (2026-12-22, owner direction for the `09 Friends` redesign and later
secondary screens):

- **Sparkle groups, never a lone sparkle.** Decorative sparkles always appear
  as a small group of 2-3 sparkles from the top-bar four-point path (same
  idea as the top-right cluster and the multi-sparkle app icon from #61); a
  single standalone sparkle is not used. On `/friends` the wordmark's single
  `✦` becomes a two-sparkle group and the top-right cluster is a two-sparkle
  group. A later sweep aligns the older stories/login/404 sparkles to the
  same rule.
- **Secondary pages are mobile-first with desktop composed from the same
  kit/CSS.** `/friends` implements the 390×844 frame first and composes the
  ≥1100px two-column desktop layout from the same stylesheet and tokens
  (no separate desktop markup): 384px intro + 760px lists column,
  max-width 1208px, x=56 / x=504, 760px cards, dock centered at x=577 y=792
  fixed 44px above the bottom. It follows the stories motifs (wordmark, glass
  dock, pastel accents, calm surfaces) and uses light/dark by
  `prefers-color-scheme`, self-hosted fonts and native forms only.
- **Sign out lives in the top-right corner** of signed-in secondary pages: a
  quiet glass pill `Sign out` (POST `/logout`, same recipe as the 404 screen)
  sits beside the decorative sparkle cluster on `/friends`. `/stories` and
  `/` remain bare full-screen shells without it.
- **AA contract and data deviations.** `docs/design.md` is the AA contract
  over the handoff's Penpot values (muted, ink on the gradient, control
  boundary, 16px mobile input, muted quiet actions); `FriendsState` has no
  handle string, so rows show `displayName` (fallback shortened DID) with the
  truncated DID as meta, desktop `invited`/`sent` dates and avatar-blob or
  initial-chip fallback. No handles or fixture data are invented.
- Vocabulary stays members-only / personal space / exclusive (never
  private/confidential); no rename to `chatmo` in this change.

Because: the owner approved the friends handoff with these rules, and the
wordmark/icon should read as a sparkle family rather than a lone sparkle
logo.

Revisit when: the owner changes the desktop composition rule, wants a
different sign-out placement, or the planned sparkle sweep lands on the older
screens.

## D29 - Product rename: chatmo and `space.chatmo.*` (2026-12-22)

Decision (2026-12-22, owner confirmed every point): the product's final name is
**chatmo**, a lowercase wordmark, and the domain `chatmo.space` was purchased
2026-12-22.

- **Lexicon namespace `space.chatmo.*`, not `com.chatmo.*`.** NSID authority is
  the reversed domain: `space.chatmo.post` resolves at `_lexicon.chatmo.space`
  (https://atproto.com/specs/lexicon, checked 2026-12-22); `com.chatmo.*` would
  need chatmo.com, which was not bought. The space type name stays `community`
  (`space.chatmo.community`).
- **No records to keep.** The `com.yapchat.*` records are still unshipped
  sketches (D14 amendment), so the namespace switch is a wipe-and-reseed: no
  migration, no dual read; local data is wiped and reseeded.
- **Tooling renames too:** `CHATMO_*` env vars, `chatmo.localtest.me`, package
  name, sqlite file, e2e spec file and similar identifiers, with no yapchat
  fallbacks.
- **Names later, all of them:** both repositories (public yapchat and
  yapchat-design) and local directory names are renamed at a later, quiet
  moment. Nothing but this decision is renamed in this change.
- **Wordmark for now:** plain lowercase `chatmo` in the current Space Mono Bold
  stand-in; a brand redesign comes later. The LICENSE holder line becomes
  `Chatmo contributors`.
- **Publication:** lexicons are published by a dedicated publisher account; the
  owner sets the Cloudflare `_lexicon.chatmo.space` TXT record for it. The full
  staged order (S1 display name, S2 namespace before any real records, S3
  tooling, S4 repo names, S5 publication) is `plan/2026-12-22-chatmo-rename.md`;
  S1 also carries the sparkle-group sweep from D28.

Because: the name is settled, and the namespace must resolve under the domain
the owner actually holds - a `com.chatmo.*` namespace would be unverifiable
authority at chatmo.space. Recording it now keeps S2 (the pre-launch deadline
before real records) mechanical.

Revisit when: the brand redesign changes the wordmark, chatmo.com is acquired
and a `com.chatmo.*` alias becomes relevant, or lexicon evolution forces a
different namespace approach.

## D30 - Own-story comments and the temporary chat-room direction (2026-12-24)

Decision (2026-12-24, owner-approved): each story is a temporary chat room.
This slice lands the functional own-story comment behavior and removes the
own-story disabled note; the chat-room presentation and mobile expanded
redesign follow in #91.

- **Own-story comments allowed.** `createStoryComment` allows the story owner
  (`did === owner`) and keeps the mutual restriction for everyone else
  ("only mutuals can comment on this story"). An own comment is still a
  `space.chatmo.storyComment` record in the commenter's repo in the story
  owner's space — for an own story that is the author's repo in their own
  space — and expires with the story.
- **Own comments visible to owner and mutuals.** `listStoryComments` includes
  the owner's own repo in the commenter set alongside accepted mutuals, so own
  comments appear to the author and mutuals; non-mutual reads still fail with
  "not a mutual" and the owner's expired-comment cleanup still runs
  opportunistically. The fake space service mirrors the same behavior.
- **Own-story note removed.** `CommentBar` has no disabled/reason path or
  `.comment-note` markup/styles; own story slides render the same comment bar
  form as other slides. `StoryExpandedDesktop` drops `canComment`,
  `StoriesComments` drops `ownStory` and its own-specific empty copy (shared
  "No comments yet."), and the `.comment-note` selectors are removed from
  carousel chrome fading, global selection rules and unit-test expectations.
- **No schema or route changes.** Lexicons, record shapes and routes stay
  unchanged. Own comments live in the author's repo in their own space, expire
  with the story and are added to the commenter's space membership normally.
  This supersedes the own-story disabled note described in D24/D25/D27.

Because: the owner wants every story to become a temporary conversation space
around the photo, starting with the functional own-story comment path before
the chat-room presentation lands.

Revisit when: #91 lands the chat-room presentation and mobile expanded
photo/sheet redesign, or notifications/mentions change how comments surface.

## D31 - Expanded story redesign: mobile photo view + story chat sheet (D18) (2026-12-24)

Decision (2026-12-24, owner-approved; design handoff D18 in
`/srv/buddy/codebuddy/repositories/yapchat-design/design/exports/html/mobile-native/README.md`
§10 and `docs/decisions.md` D18, read-only reference): the mobile expanded
story becomes a near-full-height photo detent over the hidden top bar with a
floating close and compact time pill, a floating comment bar, and a 72% chat
sheet (28% photo peek) opened by swiping the photo up or tapping the chat
handle. Every story is presented as a temporary chat room on mobile and in
the desktop echo. Lexicons, record shapes and routes stay unchanged (D30
carries the own-story permission and `.comment-note` removal).

- **Mobile photo detent (≤1023px carousel):** the top bar is hidden and not
  focusable; the photo card fills the shell minus 8px + safe insets
  (374×828 at (8,8) on 390×844), 26px radius, no drop shadow; the floating
  × is a 44px hit at (332,14) with a 32px glass circle; the author row sits
  bottom 154px inside the photo. The time pill is top-left inside the photo
  (21,21) opposite × so they never overlap.
- **Compact time pill everywhere:** `timeLeftLabel` emits `3h`, `1h`, `<1h`
  (urgent) and `expired` (no ` left`), shared by rail and mobile/desktop
  expanded cards.
- **Floating comment bar kept:** 350×64 at (20,750) on 390×844,
  `min(350px, 100% - 40px)`, above both photo and sheet (z-index 6); a docked
  bar remains a future consideration only. Copy: `write a message…`,
  label `Write a message`, send aria `Send message`; same POST fields/routes.
- **Chat handle:** 146×44 class glass pill centered above the bar
  (`bottom = 30 + 64 + 12`), bubble icon + `N messages`/`start the chat` +
  up chevron; per-slide `href="#<prefix>story-chat-<slug>"` with
  `aria-controls`/`aria-expanded`; hidden/inert at the comments detent.
- **Chat sheet:** full content width, 72% of the visible shell at the bottom
  (390×608 at y=236; landscape 844×281 at y=109; short 390×500 → 360 at
  y=140), 26px top corners, surface fill/hairline, derived `elevation.sheet`
  upward shadow, translated 100% when closed with `visibility: hidden` and
  JS `inert` (no server-rendered `inert`, so the no-JS `:target` fallback is
  focusable). Header `story chat` + count + collapse; `.chat-scroll` is the
  only scrolling region, bottom padding 106px + safe to clear the bar.
  Opening from the handle focuses `.sheet-collapse`; collapsing via
  button/Escape focuses `.chat-handle`; focusing the composer raises the
  sheet without moving focus; closed sheet is skipped in tab order.
- **Gestures (progressive enhancement in the existing carousel script):**
  axis lock at 8px; horizontal native scroll-snap only at the photo detent;
  vertical drag from photo/header/message-list-at-top moves the sheet with
  clamped progress; commit at 35% or ≥0.45px/ms flick, otherwise snap back
  (no spring library); no haptics (`navigator.vibrate` never used); no
  global `touchmove` preventDefault and no global `touch-action: none` (only
  `.sheet-head` is `touch-action: none`; photo/track/chat-scroll use pan-x/
  pan-y); `prefers-reduced-motion` snaps with `transition: none !important`.
  While the sheet is open the track/card use `pan-y`, keyboard paging is
  ignored and tapping the photo peek does not switch or collapse.
- **Shared story chat room:** `StoriesComments` renders a story-chat header
  (`story chat`, icon, `N messages`, singular `1 message`), 10-minute
  same-author grouping into first-row bubbles (28px mobile / 24px desktop
  avatar, displayName → `@handle` → shortened repo DID with secondary `@handle`
  when a display name is shown — never an invented handle; proxied
  `/avatar/<did>` image when the profile carries one, #76) and compact
  continuation bubbles, relative times (`now`, `2m`, `1h`, `2h`, date
  fallback) in `<time>`, `role="log"` + `aria-relevant="additions"`, empty copy
  `no messages yet` / `start the chat — say something nice.` (same for own
  stories) and load errors `Some messages could not be loaded.`. Mobile
  bubbles use `var(--color-bg)` fill + hairline, radius 6/16/16/16. No fake
  typing/presence row is rendered in product code (no presence backend).
- **Desktop echo (geometry unchanged):** 920×584 card at (260,112), 920×64
  bar at y=716, 320px bottom-right panel at right-24/bottom-20 capped at
  220px, continuous track/arrows/scroll-focus/fullscreen untouched; mobile
  sheet/handle/close are `display: none`. The same chat room fills the panel
  at 11.5px name/text with inner `.chat-scroll`. Desktop bubbles use a
  transparent fill + `glass.scrim.overlay.hairline` outline instead of a
  lighter fill so fixed light `#FFFAF3` text keeps 6.76:1 over the 72% ink
  panel on the worst-case pure-white photo (asserted in tokens/e2e).
- **Per-slide anchors and comment landing:** slide ids remain
  `<prefix>story-slide-<slug>`; new `<prefix>story-photo-<slug>` (card) and
  `<prefix>story-chat-<slug>` (sheet) ids (live prefix `''`; preview prefixes
  keep previews unique). Carousel hash resolution maps all three to the owning
  slide; a comment POST redirects to `storyChatExpandedHref`
  (`/stories?story=<story>&carousel=1#story-chat-<slug>`) so JS lands with the
  sheet open and scrolled to the newest message (then updates the canonical
  hash to the slide anchor), while no-JS POST still records the comment and
  `:target` opens the sheet. Own stories use the same chat room and enabled
  composer (D30); comments appear alongside friends'.
- **Tokens:** adds `elevation.sheet` light `0 -12px 32px rgba(87,82,121,0.16)`
  / dark `0 -12px 32px rgba(7,6,12,0.5)` to `design/tokens.json` and the
  generated `src/styles/tokens.css`; no other required palette/typography
  tokens.
- **Preview/tests/docs:** `/dev/stories` gains `mobile-expanded-chat`,
  `mobile-expanded-empty-chat` and `desktop-expanded-empty` deterministic
  screens (8-comment fixture with same-author grouping) and updated notes;
  tests cover the geometry matrix, gestures, focus/inert/no-JS fallback,
  comment landing, empty rooms, desktop panel and AA; docs updated here,
  `docs/design.md` §12.2/§12.4, `docs/design-stories.md`, `docs/ux.md`,
  `docs/testing.md`, `docs/shape.md` and the D18 plan note.

Because: the owner approved the D18 redesign (2026-12-24) to make each story
a temporary chat room around a full-height photo on mobile while preserving
the approved desktop composition and all protocol/record contracts.

Revisit when: real presence/typing lands, the floating comment bar is
reconsidered as docked, or the desktop chat panel's compact geometry changes.

## D32 - Idempotent story posting: submission ids and composer submit lock (2026-12-24)

- **Context:** on 2026-12-24 the owner saw each of two new own stories in the
  feed twice; a comment on one copy did not appear on its twin. Production logs
  showed a PDS `uploadBlob` 504 around the posting window, and both the fake
  and real service probes confirmed a single composer POST creates one story
  record (comments are separate records keyed by story URI/CID). The copies
  were therefore separate story records, each post having been successfully
  submitted twice while the slow upload left `Post story` active.
- **Decision:**
  - Each live composer render carries a fresh hidden `submissionId`, a
    13-character TID-shaped id generated server-side (`newStorySubmissionId`
    and `isStorySubmissionId` in `src/server/story-submission.ts`). A valid
    posted id is passed to `createOwnStory` as an optional fifth argument and
    used as the story record's explicit rkey, so the lexicon `tid` key shape
    and record fields are unchanged.
  - `createOwnStory` with a valid submission id first checks for an existing
    own story at that rkey and returns its `{uri, cid}` without re-uploading.
    A concurrent duplicate that races past the check catches
    `RecordAlreadyExists` and resolves the same existing record; other errors
    propagate as before. A missing or malformed `submissionId` falls back to
    the existing server-generated TID path (legacy/client-less posts still
    work, just without replay protection).
  - A failed POST re-renders the composer retaining the posted valid
    `submissionId`, so a retry after a timeout/error cannot create a second
    record if the first request actually completed. `fake-space.ts` mirrors
    the same replay behaviour.
  - Progressive client lock in `StoryComposer.astro`: the first `submit` sets
    `data-submitting` + `aria-busy="true"`, disables `Post story` (muted
    `opacity: 0.6`, `cursor: progress`), and ignores repeated submit events;
    `pageshow` from bfcache resets the state. Without JS the server-side
    submission id still makes a repeated POST idempotent.
  - No story deletion mechanism is added here; cleaning up existing duplicate
    active stories remains the separate follow-up in issue #92.
- **Tests/docs:** `src/server/story-submission.unit.test.ts` (id format,
  uniqueness, fake-space replay), protocol replay/concurrent idempotency,
  e2e composer lock + submission-id preservation after a validation error +
  concurrent duplicate POST creating one story; docs updated here,
  `docs/design.md` §12.5, `docs/design-stories.md`, `docs/architecture.md`,
  `docs/ux.md`, `docs/testing.md`, `docs/shape.md` and the plan note. No
  screenshot baseline changes are expected (the disabled state is transient
  and not part of `/dev/stories` screens).

Because: the owner hit duplicated own stories after slow story uploads
(2026-12-24) and asked for duplicate submission to be prevented while story
deletion is tracked separately in #92.

Revisit when: story deletion (#92) lands, or if a server no longer treats
TID-shaped keys as stable record keys across retries.


## D33 - Native clients are direct public OAuth clients; thin server; web stays BFF (2026-12-25)

Decision (2026-12-25, owner-approved direction after the architecture-gate
spike): native chatmo apps are **public atproto OAuth clients** that hold their
DPoP key and OAuth session on the device and call members' PDSes and space
hosts directly. The web app stays on the confidential-client BFF (D9) as a
temporary hybrid. The chatmo server is no longer in the credential or content
path for native clients and keeps only thin helper roles.

- **Spike evidence (2026-12-24/25, bsky.social):** a public loopback client
  (no client secret, `token_endpoint_auth_method=none`, PKCE + DPoP) received
  all 18 scopes requested at the time (`atproto`, three image blob scopes, 14
  space grants; #32 later published the space declaration and narrowed the
  list to 12 space grants, so the current base list is 16 plus the native
  rendezvous `rpc` permission). PAR, refresh rotation, space delegation-token exchange, the
  ~10-minute space-credential renewal, blob upload, story create/read, media
  fetch, mutual comments, MIME-scope rejection and sign-out revocation all
  passed. A Capacitor 9.2.1 Android shell using
  `@atproto/oauth-client-browser`, `@atproto/lex` and `@atproto/lex-space`
  (metadata served from chatmo.space, redirect `space.chatmo:/callback`)
  passed the seven self-test steps on an API 37 emulator and a physical
  Galaxy S23 Ultra (Android 16): Custom Tabs returned to the app, session
  restore survived force-stop, and a new space credential was minted at the
  10-minute renewal point without re-auth. Evidence and limits:
  [plan/2026-12-25-architecture-gate.md](../plan/2026-12-25-architecture-gate.md).
- **Native clients:** device-held OAuth session and DPoP key, direct HTTPS to
  the member's PDS and each space host (delegation token -> space credential).
  No chatmo server secret, session, token or space credential is involved in
  native sign-in or data access. Production storage is Android Keystore /
  iOS Keychain-backed (not WebView IndexedDB), pending OAuth state survives
  process death, backups exclude it, and release builds never log callback
  URLs or auth codes. Public native metadata lives at a stable path separate
  from the web client's `/client-metadata.json`
  (`https://chatmo.space/native/client-metadata.json`), with the redirect set
  fixed from first publication (`space.chatmo:/callback` for the custom scheme
  and `https://chatmo.space/native/callback` for Android App Links / iOS
  Universal Links before store release).
- **Web app:** keeps the confidential-client BFF (D9): server-side OAuth
  session store, SQLite app state, server-rendered pages and the `/media` and
  `/avatar` proxies. This is a supported hybrid, not a second-class path.
  Migrating web to a browser-held public client is deferred and needs its own
  decision (arbitrary-PDS CORS, XSS on the app origin, SSR reading space
  content, refresh/offline behavior).
- **Thin server roles (no native tokens, no native content):**
  1. public client metadata hosting and the App Links/Universal Links files
     (#96);
  2. invite rendezvous / offline mailbox for the two-sided friend handshake
     (#89/#77) - store-and-forward only, not the authoritative friend graph,
     retaining minimal metadata;
  3. later a content-blind push relay (wake the app, never story text/media);
  4. the existing web BFF (and any optional web-only proxy endpoints);
  5. the public lexicon authority domain (`_lexicon.chatmo.space` TXT plus
     `com.atproto.lexicon.schema` records, #32).
  It stores no native OAuth sessions, native space credentials, stories,
  comments, images or authoritative native friend edges.
- **Friend and invite state (#89, D34):** the SQLite `friend_invite` and
  `pending_membership` tables are transitional web-BFF state. Each member's
  authoritative half of a friendship is their `space.chatmo.member` roster
  record plus memberspace entry; pending invites are ephemeral rendezvous
  delivery state. See D34 and [docs/friends.md](friends.md).
- **Client/reader mutual rule contract:** the space host only gates access
  per space; the spike showed one-sided membership lets B read and comment in
  A's space while A cannot read B's. Every client and reader enforces the app
  rules itself: show a member's stories/comments only when both sides'
  rosters/memberships establish the mutual edge (or the viewer is the owner),
  enforce owner-only stories, validate comment strongRefs/CIDs and
  `expiresAt`, and rely on MIME-scoped blob uploads. A shared contract with
  shared conformance fixtures keeps the web BFF and native apps identical
  (#95).
- **Trust boundaries (D16 unchanged):** native tokens and keys are
  device-held, so a chatmo server compromise cannot act as a native user and
  the server does not see native content fetches. The device, OS and app
  bundle enter the trust path; whoever controls the device can use its grants
  until revoked. A compromised server can still serve tampered metadata or
  app updates, relay mail or push notifications; native sign-in keeps PKCE,
  DPoP and state/issuer checks. PDS/space host still read plaintext content;
  native does not change the members-only, not-confidential claim. Handle
  resolution must not default to `public.api.bsky.app` (leaks handles/IPs);
  use a stateless chatmo resolver or direct/DoH resolution.
- **Hardening gates before real apps (#93):** durable Keystore-backed pending
  auth and session storage (the spike's cold-start pending auth failed with
  `Unknown authorization session` because WebView IndexedDB did not survive
  force-stop), backups off for secrets, callback/token log redaction, a
  non-debuggable release smoke test, an own handle resolver, a cross-PDS
  probe (#94: Blacksky's rsky DPoP vs HTTP Message Signatures, Northsky and a
  self-hosted PDS; CORS), and a native stack choice (Capacitor plus native
  plugins vs an alternative). Android first; iOS needs macOS/cloud signing.
- **Migration order:** (0) this decision and docs/issues; (1) #32 publish
  lexicons, narrow scopes, stable native metadata and resolver; (2) #89
  PDS-backed friend/invite state and web BFF migration off SQLite authority;
  (3) native hardening, cross-PDS probe and stack choice, then the Android
  app; (4) optional later web public-client migration. Account deletion is a
  store gate (#97); story deletion stays #92.

Because: the gate proved a device-held public client can use the space scopes
and call PDS/space hosts directly, while the space host only enforces
per-space access. Moving native credentials and eventual friend state out of
the chatmo server removes its largest source of authority without rewriting
the live web app.

Revisit when: a PDS refuses public-client space scopes or DPoP/HTTP Message
Signatures diverge across PDSes, CORS blocks a target PDS, the web app moves
to a public client, invite rendezvous retains more metadata than needed, or
the native hardening/stack review finds Capacitor insufficient.

Sources: AT Protocol OAuth, https://atproto.com/specs/oauth (checked
2026-12-25); AT Protocol Spaces, https://atproto.com/specs/space and
https://atproto.com/guides/spaces (checked 2026-12-25); architecture-gate
spike evidence, 2026-12-24/25.


## D34 - PDS-backed friend state, invite rendezvous and mutual-rule contract (2026-12-25)

Decision (2026-12-25, owner-approved after independent design review): a
friendship is two signed per-member halves in the members' own personal
spaces; pending invitations are ephemeral rendezvous delivery state; the
mutual rule is a shared client/reader contract. Full specification:
[docs/friends.md](friends.md); design history and review:
[plan/2026-12-25-friend-state-design.md](../plan/2026-12-25-friend-state-design.md).

- **Authoritative halves:** each member's half is a `space.chatmo.member`
  record in their own repo inside their personal space plus the memberspace
  entry (`putMembers` read+write). A mutual edge exists only when both halves
  verify: the viewer's own membership list + authority roster entry, and the
  counterpart's space readable with the viewer's credential + authority roster
  entry. Rosters are read only from the space authority's repo, never from
  other members' repos. Use the friend DID as the member record rkey (key
  `any`) for idempotent writes; tolerate/repair legacy TID-keyed records.
  There is no server `pending_membership` queue and no cross-user writes.
- **Pending invites are not space records:** space records are readable by
  all mutuals and not by a non-member invitee, public repo records broadcast
  the graph, and a private inbox space type is unnecessary for re-sendable
  state. They live in a thin chatmo rendezvous service (D33 role) with
  minimal metadata (inviter/invitee DIDs or open link, status, timestamps,
  capability-secret hash; no content/tokens), 7-day TTL, immediate delete on
  cancel/ack, scheduled pruning, concrete rate limits, and separate storage
  for scoped backups/account deletion (#97). Link-only open invites are
  offered alongside the DID-addressed mailbox. No `unfriendNotice` in v1.
- **Native rendezvous auth (probe-gated):** native clients obtain an atproto
  service-auth JWT via `com.atproto.server.getServiceAuth` with combined
  audience `did:web:chatmo.space#chatmo` and the rendezvous endpoint `lxm`.
  The native OAuth grant adds a granular `rpc` permission with the combined
  aud (URL-encoded `%23` in the scope). chatmo verifies the JWT itself
  (required exact `lxm`, bounded `iat`/`exp`, `jti` replay, `#atproto` key,
  cached DID resolution, token-type checks); it stores no native session or
  token. Publish `did:web:chatmo.space` at `/.well-known/did.json`. Web BFF
  routes use the existing app session. A live probe on bsky.social must pass
  before implementation; PDSes that refuse the scope/permission fall back to
  link-only invites (also covered by #94).
- **Race-safe accept:** the invitee takes a short server claim lease
  (`pending -> accepting`) before writing its own space half, then confirms
  (`accepted`) or aborts and rolls back (idempotent remove); cancel/decline
  are refused while claimed; lease expiry and crash recovery reconcile from
  invite state and roll back unconfirmed halves. Accepted-but-never-mutual
  halves roll back after the invite TTL.
- **Mutual-rule contract (#95):** shared by web BFF and native clients with
  shared conformance fixtures. Hide on any failed/unverifiable half
  immediately; never show one-sided content. Content rules: authority-authored
  owner-only stories; comment creation requires the writer to verify both
  halves with the story owner; comment display validates the owner's authority
  roster + signed record (a third-party viewer cannot generally read the
  commenter's space) and the target strongRef/CID/active/`expiresAt`;
  commenter-only deletion; profiles/avatars/blobs as specified in
  `docs/friends.md`. Destructive own-half cleanup only for a previously
  verified mutual whose counterpart denies access across repeated syncs with
  a grace period (at least 24 h), never during pending/accept.
- **Unfriend and trust disclosure:** the actor removes their own half
  immediately; the counterpart hides at once on verification failure and
  removes its own half after the grace rule. Until then full revocation is
  not immediate; roster records are visible to all space members and deleted
  records may persist in PDS/space sync history. `docs/trust.md` states these
  and the rendezvous retention/backup exposure.
- **Web BFF migration:** read mutuals from verified rosters, never SQLite
  (landed for web reads 2026-12-25); accepted SQLite rows may have
  zero/one/both halves, so probe and apply the signed-in user's own half while
  sessions are live, drain `pending_membership`, then drop
  `friend_invite`/`pending_membership`. Directed invites replace the old
  one-row-per-pair cross-invite model.
- **Implementation status (2026-12-25):** #95 landed the shared contract,
  fixtures and roster-based web reads; #98 landed the rendezvous, service-auth
  verifier, XRPC/web API and landing; #99 landed the web BFF flow/UI
  (`space.ts`, `friend-local-state.ts`, `legacy-friends.ts`, friends page and
  `/api/invites/accept`), with `friend_invite`/`pending_membership` read-only
  migration input to drop after the production drain check. Local web
  cleanup observations live in the ephemeral `friend_local_state` table (never
  authoritative). Native integration remains with #93/#96.

Because: D33 native clients cannot rely on a server-owned friend graph, the
architecture-gate spike showed space hosts enforce only per-space access, and
the independent review found the original draft's immediate cleanup,
accept/cancel race and service-auth audience details unsafe or wrong. The
revised design keeps accepted friendships durable in members' own PDS records
while limiting the thin server to minimal ephemeral delivery.

Revisit when: the live service-auth/rpc probe fails on bsky.social or a
cross-PDS target (#94), grace-based unfriend cleanup proves too slow or
error-prone, users need operator-blind invite metadata, or a PDS cannot host
the required spaces/memberspaces.

Sources: AT Protocol Permissions, https://atproto.com/specs/permission (checked
2026-12-25); AT Protocol XRPC service auth, https://atproto.com/specs/xrpc
(checked 2026-12-25); service-auth audience proposal/PR, checked 2026-12-25;
D33 and architecture-gate spike evidence.

## D35 - Stories dock opens native capture/gallery; composer popup; profile hub at /profile (2026-12-25)

Decision (2026-12-25, owner direction): the story dock posts photos the way a
phone does, and profile, friends and settings move off the main page into a
`/profile` hub reached from a profile button in the top bar.

- **Dock on `/stories`:** the left `gallery` label opens the phone's photo
  library to pick an existing photo for a story (it no longer links to
  `/stories`; the wordmark is the route home). The center camera button
  captures directly on mobile: a photo file input with `capture="environment"`
  (`accept="image/jpeg,image/png,image/webp"`), so it opens the device camera
  instead of a file browser. The right `friends` label is hidden until a
  purpose is chosen; the pill rebalances around `gallery` + camera.
- **Composer popup:** posting moves into an in-page composer popup over
  `/stories` (image preview, caption text entry, `Post story`, `Cancel`); the
  dock's capture/pick controls feed it. The separate `?compose=1` composer
  state is retired; a no-JS fallback stays. Interaction remains
  browser-native (forms, labels, a small inline script at most; no client
  framework). Media rules unchanged: JPEG/PNG/WebP only, no video, 10 MiB body
  limit, server magic-byte check, D32 submission id and submit lock.
- **Desktop:** `capture` is ignored on fine-pointer desktops, so the camera
  button opens the composer popup with the file selector and caption text
  entry; `gallery` opens the same popup/file selector. Desktop keeps the
  normal file dialog.
- **Profile button:** the right side of the top bar shows the viewer's own
  avatar circle framed by the three-sparkle group (large + iris medium + gold
  small, the `empty` motif), linking to `/profile`; it replaces the decorative
  two-sparkle cluster on the normal stories top bar (expanded view keeps its
  close link). The wordmark's two-sparkle group stays; sparkles still never
  ship alone (D28).
- **`/profile` hub (signed-in only; signed-out redirects to `/`):** read-only
  identity (avatar, display name, `@handle`, short DID - no profile editor
  yet), the friends list and the current add-friends functionality (invite by
  handle or DID, incoming accept/decline, pending cancel, mutuals remove - the
  existing `/friends` content and POST intents), and settings (`Sign out`,
  moved from the friends top-right; the home for later session management #86
  and account deletion #97). `/friends` retires to a redirect to `/profile`
  and the `friends` dock label is hidden. `/stories` stays solely for app
  usage. Tracked in #100 (dock/composer) and #101 (profile hub).

Because: the mobile camera button surfaced the browser's file browser instead
of the phone's camera, and friends/sign-out needed a home away from the main
page.

Revisit when: a use is chosen for the hidden right dock label, profile editing
is wanted, or native apps (D33) take over posting/profile UI.

## D36 - Native app: Capacitor Android-first, in-repo, Keystore-wrapped secrets, on-device handle resolution (2026-12-25)

Decision (2026-12-25, owner-approved): the first native app is an Android
client built as a Capacitor shell with first-party native plugins, kept in
this repository under `native/`. Full design and hardening checklist:
[docs/native.md](native.md); working note and evidence:
[plan/2026-12-25-native-hardening.md](../plan/2026-12-25-native-hardening.md).

- **Stack and layout:** Capacitor shell + small first-party native plugins on
  the Capacitor 9 / Vite / TypeScript spike stack (`@atproto/oauth-client`,
  `@atproto/lex`, `@atproto/lex-space`). The app is its own package under
  `native/` with its own build/deps and no imports from `src/server/`; it
  consumes the shared pure contracts (lexicons, payload codec,
  `fixtures/mutual-rules.json`, design tokens). iOS is deferred to post-v1 and
  tracked in #102 (needs an Apple Developer account and macOS/cloud signing).
- **Identity:** display name `chatmo`; Android applicationId `space.chatmo`
  (permanent; derived from the owned domain); custom callback scheme
  `space.chatmo:/callback`; OAuth `client_name` chatmo; stable public-client
  metadata at `https://chatmo.space/native/client-metadata.json` and App Links
  (#96). The release signing key stays with the owner and never enters the repo
  or CI artifacts.
- **OAuth client and secret storage:** build on the core
  `@atproto/oauth-client` with custom native-backed session/state stores and a
  runtime plugin (not `BrowserOAuthClient`'s IndexedDB database). Every secret
  - pending authorization state/PKCE verifier, session JSON/tokens, and the
  DPoP private key - is encrypted at rest under a non-exportable Android
  Keystore AES-256-GCM key and decrypted only into app memory when the SDK
  needs it; never in WebView storage, backups, logs or crash output. Pending
  auth and session restore must survive process death/force-stop. The DPoP key
  is a JS-generated P-256 key wrapped by the same store for v1; a
  hardware-bound non-exportable Keystore DPoP signer (a custom
  `RuntimeImplementation.createKey` / `Key.createJwt` subclass signing via the
  native bridge) is the documented hardening upgrade if/when that is worth the
  extra custom-SDK work.
- **Handle resolution:** on-device direct resolution - HTTPS
  `https://<handle>/.well-known/atproto-did`, then DNS TXT
  `_atproto.<handle>` through a small native helper (system resolver, or a
  chosen DoH endpoint); never default to `public.api.bsky.app`, and no chatmo
  handle-logging resolver in v1.
- **Release hardening:** backups off or explicit backup/data-extraction rules
  excluding secrets; no cleartext traffic; release build non-debuggable;
  callback URL/auth-code/token log redaction; WebView locked to the local app
  bundle origin (no arbitrary navigation, no mixed content, WebView debugging
  off in release); minimal exported components. Release smoke on an API 37
  emulator and the physical S23 covers pending-auth force-stop survival,
  refresh/rotation, upload/story/media, credential renewal, invite
  service-auth, sign-out/revocation, backup exclusion and a logcat scan; the
  evidence is recorded without secrets.
- **v1 scope:** Android only, verified on bsky.social only. The cross-PDS
  public-client probe (#94) is deferred by the owner until after v1 launch
  (the web BFF remains the fallback for other PDS hosts); revisit before
  promoting cross-PDS native support or widening the store release.
- **Account deletion and metadata:** device-wipe and server-state deletion are
  #97; App Links/assetlinks and native metadata are #96.

Because: the architecture-gate spike proved Capacitor + the official TS SDKs
on the emulator and an S23 while exposing the real gaps (IndexedDB secrets,
pending-auth loss on force-stop, debug leaks, third-party handle lookups).
Keystore-wrapped secret storage closes the at-rest/backup/IndexedDB gaps with
the least custom-SDK risk and leaves a clean upgrade path to a hardware-bound
DPoP signer; on-device handle resolution avoids creating a central handle log;
an in-repo `native/` package keeps shared lexicons, contracts and fixtures
atomic for a single maintainer, and can be extracted later.

Revisit when: WebView performance/security or store policy forces a stack
change; a hardware-bound DPoP signer is wanted or a WebView compromise becomes
a material concern; the iOS signing path is available (#102); cross-PDS
support is scheduled (#94) or a non-bsky PDS fails with the public client.

Sources: [plan/2026-12-25-architecture-gate.md](../plan/2026-12-25-architecture-gate.md),
`@atproto/oauth-client` 0.12.0 / `@atproto/jwk` 0.9.0 interfaces inspected
2026-12-25; AT Protocol OAuth https://atproto.com/specs/oauth and handle
resolution https://atproto.com/specs/handle (checked 2026-12-25).

## D37 - Presentation architecture: typed page view models, streaming shells, native View Transitions; agent-context hygiene (2026-12-25)

Decision (2026-12-25, owner-approved after the 2026-12-25 research report):
chatmo's presentation layer gets an explicit schema, pages stream their slow
reads, navigation stays browser-native, and the docs/code layout is trimmed
for agent iteration.

- **Typed page view models:** a page computes a pure, explicit-`now` view
  model returning a discriminated union of its states (stories first, then the
  profile hub); components render the model; request/form input is validated
  once at the boundary. Existing domain schemas (`story-cards.ts`, the
  `SpaceView` port, validated DTCG tokens) stay the template.
- **Streaming shells:** slow PDS reads leave page frontmatter awaits so the
  shell (top bar, dock) paints first behind a skeleton while the rail and
  slides stream in. No client framework; keep the no-JS fallback,
  deterministic `/dev/stories` previews and HTML `private, no-store`.
- **Transitions:** opt into native cross-document View Transitions in
  `Base.astro` (`@view-transition { navigation: auto; }`, reduced-motion
  guarded). Reject Astro `<ClientRouter/>` (persistent router, script
  re-execution, `prefetchAll`) and server islands (personalized `no-store`
  pages forfeit the shell-caching win and add a client fetch plus
  `ASTRO_KEY`). Do not prerender signed-in GETs (they write state);
  speculation prefetch stays deferred.
- **Speed hygiene:** preload the DM Mono weights used above the fold next to
  SpaceMono; keep `public/` assets cacheable and the media/avatar ETag/304
  behavior asserted; HTML stays `no-store`.
- **Module and context hygiene:** split a file near ~300-400 lines or when it
  holds two responsibilities (the profile page, the ~700-line carousel inline
  script, the repeated dock hidden-input CSS, dead `Nav.astro`); split
  `e2e/chatmo.spec.ts` per flow (now `e2e/0*-*.spec.ts` + `e2e/1*-*.spec.ts`);
  add per-file header comments, a
  component-contract table in `docs/shape.md`, a route-to-test map in
  `docs/testing.md`, and turn `docs/decisions.md` into an index plus
  per-topic files.
- Tracked in #103 (stories view model + streaming), #104 (e2e split), #105
  (context hygiene), #106 (module splits), #107 (transitions/fonts/cache).

Because: pages awaited every PDS read before sending HTML (the shell was held
hostage by the feed), page state was derived through loose ternaries, a
typical UI change cost an agent ~1,500-3,000 lines of unindexed docs, and
several files had grown into multi-contract monoliths without needing a
client framework.

Revisit when: an interaction needs SPA navigation (`<ClientRouter/>`), server
islands' caching beats the personalized no-store model, PDS reads become fast
enough that the streaming skeleton is unnecessary, or Firefox ships
cross-document View Transitions.
