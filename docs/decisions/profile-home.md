# Decisions: profile and home

Profile/home builder (D42). Status: settled for v1. Part of the [decisions index](../decisions.md); each decision names its revisit trigger. D numbers are stable and referenced across docs and code.

## D42 - Profile/home builder: `space.chatmo.home` record, chatmo theme, profile editing (2026-12-26)

Decision (2026-12-26, owner-approved from `chatmo-ws/DESIGN-profile-home-builder-2026-12-26.md` rev 3; slices #139-#143, roadmap #144-#146, plan `plan/2026-12-26-profile-home-builder.md`): every member gets an editable **home page** - content, links, banner and photos - shown to mutuals when they open the member's profile, as a new `space.chatmo.home` record in the member's own personal space. The same builder edits the member's chatmo identity (`space.chatmo.profile`: display name, bio, avatar), and a set chatmo profile takes precedence over the public Bluesky profile on chatmo surfaces. v1 renders homes in the chatmo theme only. Theme presets, a settings page and a dedicated profile page/mechanism are roadmap notes, not v1. The #145 bare `/settings` framework has now landed: authenticated and directly addressable, but unlinked and intentionally without surfaced settings UI.

### Records and visibility

- **`space.chatmo.home`** (`lexicons/space/chatmo/home.json`): record, key `literal:self`, one per account, in the member's own personal space `at:space/<did>/space.chatmo.community/self` (`repo = owner`, rkey `self`). Never copied into friends' spaces.
- **Read from the owner's repo only** in the owner's personal space, the same read path as stories/comments (`spaceFromLexClient(lexClient, owner)`); records in another repo are ignored (roster rule).
- **Access:** owner or verified mutual (`verifyMutual`) only; non-mutual or unknown -> 404 without revealing existence. No public/unauthenticated route. Missing or undecodable home -> the default identity view (avatar, display name, `@handle`, bio, chatmo theme).
- **Envelope (D14):** required `updatedAt` (datetime) and `payload` (string, `maxLength: 12000`); optional plaintext blobs `banner` (one image) and `photos` (array, maxLength 4), `accept` `image/jpeg`, `image/png`, `image/webp`, `application/octet-stream`, `maxSize: 10485760` (same as `story.image`; `octet-stream` for the future encryption path, D16).
- **`space.chatmo.profile`** (existing, D18) stays the identity record (`displayName`, `bio`, `avatar`), editable via `putProfile`. A profile save refreshes the member's own profile copy into verified friends' spaces best-effort (the copies friends read; `ensureProfileInSpace`), rather than waiting for the 24 h sync. The copy is text-only and never writes the member's own personal space, so a self-comment or profile save cannot overwrite the owner's profile with an avatar-less copy.
- **Blob permanence:** a space record write pins its referenced blobs. In `@atproto/pds` 0.7.2 (pinned in `pnpm-lock.yaml`), `SpaceTransactor.applyWrites` inserts `space_record_blob` rows and calls `verifyBlobAndMakePermanent`, which moves the temporary upload to permanent storage and clears `blob.tempKey` (checked 2027-01-02; https://github.com/bluesky-social/atproto/blob/main/packages/pds/src/actor-store/space/transactor.ts). Profile avatars and home banner/photos are therefore never left temporary; only uploads never referenced by a successful record write stay temporary. Covered by the protocol test `D42 profile avatar and home banner/photos are pinned permanent space blobs`.

### Payload v1

`{ "v": 1, ... }`, all fields optional except `v`:

| Field | Limit |
|---|---|
| `theme` | <= 32 chars, default `chatmo`; v1 always renders the chatmo theme |
| `headline` | 64 graphemes / 256 B |
| `status` | 64 graphemes / 256 B |
| `description` | 256 graphemes / 2560 B (the "about" text) |
| `links[]` | <= 6; `title` 1-40 graphemes / 320 B; `url` 1-512 B, must parse and be `https:` |
| `photosAlt[]` | <= 4 strings aligned to `photos`; each 0-300 graphemes / 1000 B |

- Control characters stripped except newline/tab; unknown payload fields rejected on decode; links rendered `rel="nofollow noopener noreferrer ugc"`; all text escaped; images served through the `/media/<repo>/<cid>` proxy.
- Encoded JSON is capped at 8900 B so future ciphertext (D14 formula `5 + 4*ceil((JSON+28)/3)`) stays <= 11,909 B <= 12000.
- Field order fixed in the view: headline -> status -> description -> links -> photos. A typed `blocks[]` list is deferred (payload v1 can add it without a lexicon change).

### Vocabulary from atproto's profile

Field names and limits follow `app.bsky.actor.profile` where they overlap (lexicon read 2026-12-26 from `@atproto/api` 0.34.2; https://atproto.com/lexicons/app-bsky-actor-profile): `description` (256 g / 2560 B) and `banner`, and links shaped like `app.bsky.actor.link` (`url` https, `title` 40 g / 320 B; icons not in v1). The public `app.bsky.actor.profile` record itself is not reused because it is public, repo-level, has no space access control or home content, and writing it would need a public repo write scope; chatmo only reads it for public identity (`src/server/public-profiles.ts`). `space.chatmo.profile` keeps its field names (`displayName`, `bio`, `avatar`).

### Themes

v1 home pages render in the chatmo theme: the same `design/tokens.json` colour roles (`--color-*`) and the system light/dark scheme (D21). No theme picker and no per-home colours; `theme` remains an optional payload field defaulting to `chatmo` so later theme settings need no payload migration.

### Routes, builder and precedence

- View `GET /home/<actor>` (`actor` = handle or DID; owner or verified mutual -> 200, else 404). Edit `GET/POST /profile/home` from the `/profile` hub (native POST + redirect, `readFormDataWithLimit`, no client framework, D37/D40).
- Entry links to `/home/<actor>` for mutuals: friends list rows, comment authors in the story chat sheet, the `/messages/<peer>` thread header, the story card author label.
- Builder edits `space.chatmo.home` (headline, status, description, links, banner, photos with alt; reset deletes the record) and `space.chatmo.profile` (display name, bio, avatar; retires D35's "no profile editor yet" revisit trigger).
- **Precedence (amends #76):** when a member has set a `space.chatmo.profile`, its `displayName`/avatar win on chatmo surfaces, falling back to the public Bluesky profile when absent; `bio` always comes from the space profile. Because a member editing their chatmo profile expects the edit to show in chatmo.

### Scopes, publication and naming

- `space.chatmo.community` adds `space.chatmo.home` to its `collections`; the `home` lexicon and updated `community` schema were published from the publisher account on 2026-12-26 after the web deploy. All eighteen `space.chatmo.*` schemas resolve, and the published `community` declaration lists `space.chatmo.home`. `SPACE_SCOPES` gained the self create/update/delete grants for `collection=space.chatmo.home`; reads use the existing `authority=*&action=read`. The scope-list change requires existing sessions to re-consent (D39 precedent).
- Identifiers use `home`: `space.chatmo.home`, `/home/<actor>`, `/profile/home`. `station` stays reserved as the brand/codename for a later customization layer or sister app, not in NSIDs or URLs (NSIDs are permanent once published, D8).

### Roadmap notes (not v1)

- chatmo theme settings (#144): member-selectable home themes from chatmo-authored presets (palette ideas: `rose`, `iris`, `foam`, `gold`, `berry`, `night`).
- chatmo settings page (#145/#155/#86): **framework and extension contract landed**
  as authenticated, unlinked `/settings`. #86 promotes `sessions` to the tested
  `/settings/sessions` route: active web BFF rows only, current-row marker,
  DID-scoped non-current revoke, and confirmed sign-out-everywhere. The latter
  deletes all local app-session rows under the DID lock, awaits OAuth grant
  revocation, clears the browser, and remains locally signed out if remote revoke
  fails. Rows keep the 30-day absolute lifetime and, amended 2026-12-30, a 7-day
  idle timeout; IP/user-agent/device metadata and native device sessions remain
  out of scope. Account deletion
  stays reserved and non-rendered; `/settings` has no incoming global link.
- chatmo profile page/mechanism (#146): a dedicated member profile surface or mechanism separate from the `/profile` hub and the home page.

Because: members have no self-expression beyond the space profile's display name and bio and no way to open another member's profile page; a separate home record leaves the existing identity record and its copies intact while the new page carries the customization.

Revisit when: a theme picker or custom palettes are wanted; profile editing should also write the public Bluesky profile; blocks/layout editing outgrows the fixed field order; native parity is scheduled; or a framework for other spaces apps is wanted.
