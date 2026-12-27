# Decisions: records

Record shapes, feed contracts and story posting (D14, D15, D18, D32). Status: settled for v1. Part of the [decisions index](../decisions.md); each decision names its revisit trigger. D numbers are stable and referenced across docs and code.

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
- **Size limits (amended 2026-12-19, D18):** atproto lexicon `maxLength` counts UTF-8 **bytes**, not characters; where users see a counter, a matching `maxGraphemes` is enforced in app validation. Content fields carry both: `post.text` 300 graphemes / 3000 bytes, `story.text` 200 / 2000, `media.caption` 300 / 3000, `media.alt` each 300 / 1000, `profile.displayName` 64 / 256, `profile.bio` 256 / 1000, D39 `message.text` 1000 / 4000; D42 `home` limits `theme` <= 32 chars, `headline` / `status` 64 / 256, `description` 256 / 2560, `links[].title` 40 / 320, `links[].url` 512 bytes (https only), `photosAlt[]` each 300 / 1000, with at most 6 links and 4 photo alt strings. The envelope `payload` `maxLength` must accept both the unencrypted JSON and the future marked ciphertext for the **worst-case JSON escaping** - quotes, backslashes and newline/tab can double a byte's escaped size. Marked ciphertext length is `5 + 4 x ceil((JSON bytes + 28) / 3)` (5-byte `enc1:` marker, 28-byte nonce + tag, base64). Worst-case budgets: post 6,017 B JSON -> 8,065 B ciphertext (limit 9000); story 4,017 -> 5,401 (6000); media 14,040 -> 18,765 (20000); profile 2,545 -> 3,437 (4000, unchanged); D18 `storyComment` 6,017 -> 8,065 (9000); D39 `message` 8,017 -> 10,733 (12000); D42 `home` 8,900 B JSON cap -> 11,909 B ciphertext (limit 12000). App validation strips control characters other than newline and tab, checks the encoded `payload` string length before writing, and rejects a payload that exceeds the record's `maxLength`.
- **Blob ref handling:** AT Protocol PDSes only pin blobs referenced by `type: "blob"` fields in the Lexicon record. Blob refs (`story.image`, `media.blobs`, `profile.avatar`) therefore stay in the plaintext envelope; captions and alt text live in `payload`. The blob `accept` lists include `application/octet-stream` now so an encrypted space can upload ciphertext blobs later without a schema change; until encryption exists the app accepts only the image types.
- **Required vs optional:** Envelope fields needed for routing, expiry, or blob pinning (`createdAt`, `updatedAt`, `expiresAt`, `image`/`blobs`) are required in the Lexicon; `reply` is optional; `payload` is required on every content record (`post`, `story`, `media`, `profile`) and is `{ "v": 1 }` when there is no text. Inside `payload`, `v` is always required; `post.text` and `profile.displayName` are required; all D42 `home` payload fields are optional except `v`.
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
- Active-story deletion is owner-only and idempotent: the service derives the
  owner's canonical space record URI, addresses only the caller's own personal
  space, and treats missing story/space records as success. It best-effort
  deletes the caller's own `storyComment` records targeting that URI, leaves
  mutuals' records untouched (they become unreadable because the target story no
  longer exists), and invalidates viewer and subject caches with a feed-epoch
  bump so every mutual feed drops the story immediately. Image blobs are left
  for PDS garbage collection.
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
rendezvous delivery state ([docs/friends.md](../friends.md)). The SQLite tables
become transitional web-BFF state until the migration lands.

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
    and `isStorySubmissionId` in `shared/story-submission.ts`, re-exported by `src/server/story-submission.ts`). A valid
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
  `docs/design/stories-mobile.md` §12.5, `docs/design-stories.md`, `docs/architecture.md`,
  `docs/ux.md`, `docs/testing.md`, `docs/shape.md` and the plan note. No
  screenshot baseline changes are expected (the disabled state is transient
  and not part of `/dev/stories` screens).

Because: the owner hit duplicated own stories after slow story uploads
(2026-12-24) and asked for duplicate submission to be prevented while story
deletion is tracked separately in #92.

Revisit when: story deletion (#92) lands, or if a server no longer treats
TID-shaped keys as stable record keys across retries.

## D44 - Idempotent DM & story-comment mutations and content-negotiated JSON responses (2026-12-27)

- **Context:** retries around slow PDS/space writes can repeat a message or
  comment even though the original mutation already completed. Slice 5 extends
  D32's submission-id model to both existing mutation surfaces without changing
  ordinary form redirects or their routes.
- **Submission keys:** generalize D32's 13-character TID helper in
  `shared/story-submission.ts`. It exports `newSubmissionId` / `isSubmissionId`
  alongside `newStorySubmissionId` / `isStorySubmissionId`; the shared helper is
  used as an explicit record `rkey` for `sendDirectMessage` and
  `createStoryComment`, while D32's story path stays unchanged.
- **DM send and replay:** first-writer-wins is a pre-read of the exact
  `(repo, collection, rkey)`, followed by `create(..., { rkey })`. If
  `RecordAlreadyExists` wins a race, re-read and return that winner with
  `replayed: true` and its original text, CID and `createdAt`, even if retry text
  differs. `sendDirectMessage` calls `invalidateDirectThreadPair` on both new
  writes and replays. Missing or malformed submission ids keep legacy behavior
  and do not acquire replay protection.
- **Story comments:** the same pre-read/create/race replay rule applies to
  `createStoryComment`. A replay's existing key is also checked against the
  target story: if it belongs to a different `story.uri` or `story.cid`, return
  `409` conflict rather than attaching or exposing the wrong comment. Story
  comments remain uncached, so there is no comment read-cache invalidation.
- **Deletes and cache invalidation:** `deleteDirectMessage` is idempotent:
  `RecordNotFound` and an absent own outbox (`SpaceNotFound`) are both treated
  as deleted. It always calls `invalidateDirectThreadPair`, while
  `sendDirectMessage` invalidates that pair for both new writes and replays.
- **HTTP contract:** `/messages/<peer>` and `/stories` keep their existing form
  POST URLs. A POST is content-negotiated as JSON only when both
  `Accept: application/json` and `X-Chatmo-Mutation: 1` are present. Accept only
  same-origin requests by checking `Sec-Fetch-Site` and `Origin`; JSON responses
  use `private, no-store` (members-only, never confidential-vocabulary). Return
  `201` for create, `200` for replay/delete, and fixed JSON errors at `400`,
  `401`, `403`, `404`, `409`, `410`, `413`, `503`, and `500`. Ordinary and
  no-JS form submissions retain `302` redirects. Enhanced comment POSTs enforce
  `SMALL_BODY_LIMIT`.
- **Progressive UI:** `MessagesThread` uses `messages-mutation.ts` and
  `CommentBar` uses `story-expanded-carousel.ts` for progressive enhancement
  and optimistic UI. CommentBar removes static `data-astro-reload`; enhanced
  comment submission is used only when `data-comments-loaded="true"`, with a
  native reload fallback while comments are not yet loaded. Send/delete retries
  reuse the same `submissionId` after timeout or network error; rotate the ID
  only after authoritative success. Pending and optimistic states roll back on
  a fixed error response, while native/no-JS behavior remains available.
- **Out of scope:** Slice 5 does not change `putProfile` /
  `fanOutOwnProfileCopy` or story image posting; D32 remains in force for story
  posting and image behavior.

Because: message/comment retries must converge on the first record and return
only authoritative state, while enhanced fetches need a stable JSON boundary
without weakening no-JS forms or access boundaries.

Revisit when: a mutation needs multi-record fan-out, edit semantics, or another
cache becomes necessary; D32 story posting and the explicitly excluded profile
fan-out/image behavior are unchanged.

