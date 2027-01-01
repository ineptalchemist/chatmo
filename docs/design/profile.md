# Design: profile hub and friends

Profile hub and friends at `/profile` (§10, §10.1). Part of the [design index](../design.md).

## 10. Profile hub and friends (formerly Friends)

> **D45 update (2026-12-28):** `/profile` is purely for identity (`ProfileIdentityCard`) and the home-page builder (`name, bio & avatar`, `home page` + compact home preview), with a top-right glass settings button linking to `/settings` (dock steps out on `/profile` and `/settings`). Friend requests, circle lists, and invite links move behind the `+` glass action button on `/messages`. `/settings` hosts the 4-palette Appearance switcher (`chatmo_palette` cookie), `gentle motion` switch (`chatmo_motion` cookie), active sessions, sign out, and about.

`src/pages/profile.astro` is the signed-in profile hub at `/profile`, built
from the approved `09 Friends` handoff in `chatmo-design` commit
[`fa76bbc`](https://github.com/liminal-assembly/chatmo-design/commit/fa76bbc)
(`design/exports/html/friends/`, read-only) and extended by D35 (#101,
2026-12-25). D37 (#106) splits the page into a thin orchestrator plus
`ProfileIdentity`, `ProfileFriendsIntro`, `ProfileCircleLists` and
`ProfileSettings` components, with the read-only identity/friends state
computed by the pure `src/server/views/profile-view.ts` view model (ready /
load-error union, friends POST parser) and shared group-heading/rows-card
primitives in `src/styles/profile.css`. D42 (#142) adds `ProfileHomeCard`
between the friends grid and Settings: a full-width `Your home` section that
previews the viewer's own `space.chatmo.home` via `getHome(did, did)` +
`buildHomeView` (banner, headline, status, clamped description — or the quiet
default copy `no home page yet — add a headline, links and photos your circle
will see.` / `your home page is live — add a headline so your circle sees it
here.`) with `Edit home` → `/profile/home` and `View` → `/home/<did>`; it uses
`color.surface`, hairline inset edge, `radius.card`/`radius.cardDesktop`,
`elevation.friends.row`, `size.profileCardPad*`, a 3:1 max-120px banner,
`sizeNameplate` headline, berry pill status, `sizeCaption` description,
44px pill actions (primary `gradient.camera` + `color.ink`, secondary
`color.bg`/`color.boundary`/`color.text`). A failed home read degrades to the
default copy. D42 S5 (#143) adds the "Your profile" section
(`ProfileEditor.astro`, from the pure `profile-edit-view.ts`) to the
`/profile/home` builder: it edits the member's own `space.chatmo.profile`
display name (required, 1–64 characters), bio (optional, 256) and avatar
(preview + replace upload JPEG/PNG/WebP up to 2 MB, with the progressive
`profile-editor.ts` browser runtime auto-resizing larger photos under 2 MB, or
remove), saving with a native multipart `intent=profile` POST; the saved
chatmo profile then takes precedence over the public Bluesky profile for
display name/avatar on the surfaces above (`bio` is space-only). It is a bare
`Base` shell (its own
top bar with the wordmark `SparkleGroup` and the D35 profile button; Base
renders no shared nav) wrapped in `.app-shell` with the inner-scrolling
`.page` filling the shell — mobile-first for the 390×844 frame with desktop
composed from the same CSS at ≥1100px, light/dark by `prefers-color-scheme`,
self-hosted fonts, native form POSTs with only the small bundled
`profile-editor.ts` progressive resize script (no external request; Base
mounts the D41 ClientRouter, `/profile` POSTs redirect
without fragments so they swap inline, and the D41 scroll memory restores
`.page`). D41 S3 (implemented) uses the shared persisted `AppTopBar`
(`variant="profile"`, `transition:persist="topbar"`), so the same top-bar DOM
node (wordmark + `ProfileButton`) survives `/stories` ↔ the `/messages` inbox
↔ `/profile`; its metrics modifier and the profile button's
`aria-current="page"` (only on `/profile`) are synced from `location.pathname`
on `astro:page-load` (dev previews keep server markup).
D40 (2026-12-26) removes the D35 link-mode dock and its shell footer row from
`/profile`: `/profile` renders no dock (the main-menu dock lives on `/stories`
and the `/messages` inbox only), the wordmark still goes home to `/stories`
and the top-bar avatar remains the profile entry.

The profile Settings `Sign out` row remains the one-browser `POST /logout`
control. It deliberately does **not** open or replace session management:
`/settings` is unlinked and now exposes the ready sessions setting internally,
so members with the direct settings URL can inspect/revoke other web sessions
or confirm sign out everywhere. This separation keeps the existing profile
sign-out behavior and its full-document navigation stable.

D35 (2026-12-25) makes this the profile hub: a read-only identity header
(avatar, display name, `@handle`, short DID) sits above the friends content,
`Sign out` moves into a Settings section, the top-right decorative sparkle
cluster is replaced by the profile button, the body limit and every friends
form post to `/profile`, and `/friends` retires to a redirect to `/profile`.
Under D41 the Settings `Sign out` form (`POST /logout`) carries
`data-astro-reload` so sign-out stays a full-document navigation. The bare
`/settings` framework landed separately in D42 #145/#155 and is unlinked;
#86 promotes only `sessions` to the tested `/settings/sessions` route. Account
deletion stays reserved and non-rendered. `/profile` Sign out still ends only the
current browser unless it is the last app session; session management is not a
profile navigation entry.

### 10.1 Profile hub spec and geometry (D35, #101)

- **Route and auth:** signed-in `GET /profile` renders the hub; signed-out
  visitors redirect to `/` (302). `/friends` returns 302 → `/profile` (signed
  out, the browser then lands on `/`). All friends POSTs target `/profile`
  (body cap 64 KiB via `SMALL_BODY_PATHS`) and redirect back to `/profile` on
  success (inline swaps under D41; no fragment); the invite landing's
  `#continue` link points to `/profile` with the
  copy `Go to profile`. No dock is rendered on `/profile` (D40); the wordmark
  goes home to `/stories` and the top-bar profile button is the entry.
- **Identity header (`identity`):** surface card (`color.surface`, decorative
  `color.hairline` inset edge, `elevation.friends.row`, `radius.card` 26px
  mobile / `radius.cardDesktop` 30px desktop), flex row with 14px gap (16px
  desktop) and 16px padding (20px desktop) at the top of the left column,
  above the friends intro. Avatar is 64px (`size.profileIdentityAvatar`) in a
  pill clip (`overflow: hidden`): proxied `/avatar/<did>` image (`object-fit:
  cover`) when
  the viewer has an avatar, otherwise the deterministic rose/iris/foam/gold
  rich placeholder chip (shared `.avatar-placeholder` layered pastel gradient +
  sparkle motif, ink `#191724` initials, 24px bold) from the shared
  `profile-display` helpers. Text stack: display name in Space Mono Bold
  `sizeNameplate` 20px mobile / `sizeWordmark` 24px desktop (`color.text`,
  wraps anywhere), `@handle` line `sizeCaption` 13px mobile / `sizeBody` 14px
  desktop (`color.muted`), short DID `did:plc:xxxx…last4` `sizeHint` 11px
  (`color.muted`, full DID in `title`). Read-only: no inputs, buttons, links or
  editor in the identity section; the visible name is displayName → `@handle`
  → short DID, handle comes from the DID document and display name/avatar from
  the Bluesky profile merged over the space profile
  ([section 3](foundations.md#3-colour) / architecture
  "Profiles, handles and avatars"). Avatar images are decorative (`alt=""`,
  name is adjacent text). On ≥1100px the card stays in the 384px left column
  (384px wide) at the top; the intro follows after 32px (24px mobile).
- **Friends content:** the contract in the bullets below (copy, groups, POST
  intents, states, errors, long-list scroll, avatars/handles, desktop grid)
  is unchanged from the approved handoff; the old `.friends-layout` and
  `.friends-alerts` classes are kept (`.friends-dock` is retired by D40, see
  mobile geometry below). The friends title is
  now `<h2>` (`your circle`) under the identity `<h1>`; the grid itself stays
  at y=112 desktop / y=77 mobile and the right-hand `.circle-lists` column at
  x=504 (760px wide) desktop.
- **Your home card (`ProfileHomeCard`, D42 #142):** full content width
  (`max-width 350px` centred mobile; `1208px` left-aligned desktop) after the
  friends grid and before Settings (`28px` top margin mobile / `40px` desktop),
  group heading `Your home` (`group__head`/`group__title` primitives) over a
  `.profile-home-card` surface card (not `.rows-card`, so the friends rows
  selectors stay unambiguous). It shows the viewer's own home preview from
  `getHome(did, did)` + `buildHomeView`: optional 3:1 banner (`/media/<repo>/<cid>`
  through `blobUrl`, capped 120px, decorative `alt=""`), headline, status pill
  and a 2-line description, or the default copy when no home exists; actions
  are `Edit home` (44px `gradient.camera` pill with `color.ink`, link to
  `/profile/home`) and `View` (quiet bordered pill to `/home/<did>`). No
  form/script; the card is also rendered on `/dev/profile` (sample home on
  populated screens, default copy on empty screens), so the four existing
  `/dev/profile` baselines change and the four new `/dev/home` builder
  baselines are added; refresh all of them from the Linux CI artifact.
- **Settings section:** after the friends grid, full content width
  (`max-width 350px` centered mobile; `1208px` aligned left desktop, 28px top
  margin mobile / 40px desktop): muted uppercase group heading `Settings`, a
  `.rows-card.settings-card` row (surface, hairline, `radius.card` /
  `radius.cardDesktop`, 4px vertical padding) with a 64px minimum row height
  mobile / 72px desktop (`padding 10px 16px` / `12px 20px`), text stack
  `Session` (`sizeBody` 14px mobile / `sizeAuthor` 16px desktop, `color.text`)
  + `End this session on this device.` (`sizeHint` 11px, `color.muted`), and
  the moved glass `Sign out` pill on the right (native `POST /logout`, 44px
  hit target, `glass.fill`/`glass.border`, light lift
  `0 3px 10px -4px var(--action-shadow)`, `color.text` caption bold). The section stays on
  `/profile`; it is not an entry to the separate `/settings` framework. The
  framework now contains only a ready `sessions` row at its own direct URL;
  account deletion remains reserved. The profile row still performs ordinary
  one-browser sign-out, not sign-out-everywhere.
- **Profile button (`ProfileButton`, top bar right):** a 44×44px
  (`size.hitTarget`) anchor linking to `/profile`, accessible name
  `Your profile` (`aria-label`; `aria-current="page"` on `/profile`), no
  visible label. Under D41 the shared top bar keeps the button's
  `aria-current` synced on `astro:page-load`. Centered inside is the viewer's 32px avatar circle
  (`size.profileAvatar`, 1px `glass.border`, pill clip): proxied
  `/avatar/<did>` image when available, otherwise the deterministic initials
  chip (`sizeCaption` bold ink on the fixed dark pastel). The three-sparkle
  `SparkleGroup` `empty` motif frames it (`framed` layout, `tone="rose"`,
  `aria-hidden`): large rose sparkle 16px (`size.profileSparkleLarge`) at
  top-left `(0,0)`, iris medium 9px (`size.profileSparkleMedium`) at top-right
  `(35,1)`, gold small 6px (`size.profileSparkleSmall`) at bottom-right
  `(36..42, 36..42)`; pointer-events none, decorative. Pressed state
  brightens/dims via `filter: brightness(0.94)`; the global 2px berry
  `:focus-visible` ring draws around the 44px hit box; fine-pointer hover
  strengthens the avatar ring to `color.boundary`. On `/stories` the normal
  top bar (not expanded) renders the button at the right end in place of the
  old two-sparkle cluster; the profile hub's own top bar renders it with
  `aria-current="page"`. Under D41 S3 both come from the shared persisted
  `AppTopBar` node: the profile button keeps its DOM across `/stories`, the
  `/messages` inbox and `/profile`, and an `astro:page-load` runtime sets
  `aria-current="page"` only on `/profile` and removes it on `/stories` and
  `/messages` (dev previews keep server markup). The expanded story top bar keeps its close link, and
  the wordmark's two-sparkle group is unchanged (sparkles never ship alone,
  D28). Geometry (measured in Chromium at 390×844 and 1440×900): the button's
  44px hit box sits at x=326..370 y=14..58 on `/stories` mobile and
  x=1340..1384 y=24.4..68.4 desktop (32px avatar at +6,+6), centered on the
  wordmark row via negative block margins (−10px mobile / −7.6px desktop) so
  the 24px/28.8px row height, active row and rail positions do not move; the
  sparkles render at 16×16 (+0,+0), 9×9 (+35,+1) and 6×6 (+36,+36). On the
  profile page the 23px/26px top bar centers the same 44px button at the right
  (y=11.5..55.5 mobile, 23..67 desktop; row layout `space-between`), and the
  identity card is 384×104.8 at (56,112) desktop; the D42 `Your home` card
  follows the friends grid (full-width, 28px top margin mobile / 40px desktop)
  and Settings follows the card (40px top margin desktop / 28px mobile) with the
  44px Sign out pill at x=1147.6..1244 desktop; because of the card the desktop
  hub now overflows 900px with two mutuals and scrolls inside `.page` (Settings
  sits below the fold, at y≈809 desktop). The friends grid itself stays at
  y=77 mobile / 112 desktop (`circle-lists` x=504, w=760 desktop).
- **Focus, hit targets, AA:** profile button 44×44; sign-out pill 44px tall;
  all existing friends controls keep their 44px hit areas and
  `:focus-visible` rings. Text on the identity/settings cards uses existing AA
  pairs: primary `color.text` on `color.surface` 7.00:1 light / 12.50:1 dark;
  `@handle`, DID, `Session` meta and group headings `color.muted` on surface
  4.96:1 / 5.12:1 (on bg 4.72:1 / 5.48:1); settings heading same muted pair;
  sign-out text `color.text` on the glass fill 6.94:1 / 12.66:1 (documented
  glass ratios); initials ink `#191724` on the four fixed pastels 8.43–10.77:1;
  inputs keep `color.boundary` 3.53:1 / 4.03:1 and focus `color.focus`; danger
  alerts 5.71:1 / 5.52:1. Sparkles are decorative; the avatar ring/border is
  decorative. All ≥ 4.5:1 normal text and ≥ 3:1 controls.
- **Tokens added:** `size.profileAvatar` 32px, `size.profileIdentityAvatar`
  64px, `size.profileSparkleLarge` 16px, `size.profileSparkleMedium` 9px,
  `size.profileSparkleSmall` 6px (generated into `src/styles/tokens.css`).
  No new colour, radius or elevation tokens; identity/settings reuse
  `radius.card`/`radius.cardDesktop`, `elevation.friends.row`,
  `elevation.desktop.card` (invite card) and the light sign-out lift.
- **Verification:** `src/components/profile-hub.unit.test.ts` guards the
  ProfileButton/AppTopBar/StoriesTopBar/profile/friends-redirect/invite/body-path
  contract (including the D37 profile component split and Nav removal);
  `src/server/views/profile-view.unit.test.ts` covers the identity/friend-row
  mapping, counts/empty state, alert order and the friends POST parser;
  `src/components/stories-rail.unit.test.ts`, `shell.unit.test.ts`,
  `mobile-polish.unit.test.ts`, `view-transitions.unit.test.ts`,
  `tokens.unit.test.ts`,
  `profile-display.unit.test.ts` and `server/fake-social.unit.test.ts` cover
  the framed sparkle tokens, top-bar persistence/sync, profile-page shell (no dock on `/profile`, D40),
  shared chips, and `getMemberProfile`. `e2e/04-profile.spec.ts`,
  `e2e/11-friends-handshake.spec.ts` and `e2e/18-persist-topbar.spec.ts` cover avatar vs initials profile
  buttons and their 44px hit target, the 3-sparkle frame and 2-sparkle
  wordmark, the expanded close link, landing on `/profile`, read-only identity
  (name/@handle/short DID, no editor), Settings sign-out, `/friends` 302 →
  `/profile`, signed-out `/profile` → `/`, the invite landing link, the
  profile lock/viewport matrix, friends flows, long-list scroll and the
  persisted shared top bar (`aria-current="page"` only on `/profile`). The
  profile button changes the top-bar right side in the stories screenshot
  frames that show the normal top bar (`stories-mobile-rail-{light,dark}`,
  `stories-mobile-empty-{light,dark}`, `stories-desktop-carousel-{light,dark}`);
  the expanded frames keep the close link / hidden mobile top bar.

- **Route and forms:** signed-in `GET /profile` (signed-out visitors redirect
  to `/`); `/friends` redirects here (D35). Every action posts to `/profile`
  with hidden `intent` and `did` fields, matching the existing server flows
  (redirect back to `/profile` on success):
  - **Invite:** `intent=invite` + required text input `name="handle"`
    (`id="invite-handle"`, placeholder `friend.bsky.social`,
    `autocomplete="off"`, `autocapitalize="none"`, `autocorrect="off"`,
    `spellcheck="false"`, `enterkeyhint="send"`,
    `aria-describedby="invite-hint invite-note"`); sr-only label
    `Handle or DID`; icon-only gradient submit with `aria-label="Send invite"`.
  - **Accept / decline incoming invite:** `intent=accept` / `intent=decline` +
    hidden `did`.
  - **Cancel outgoing invite:** `intent=cancel` + hidden `did`.
  - **Remove mutual:** `intent=unfriend` + hidden `did`.
  - **Sign out:** `POST /logout` (profile settings, D35; was the top-right pill).
- **Copy and groupings (handoff README, kept verbatim; CSS uppercases
  eyebrows/labels):**
  - eyebrow row: berry dot + `friends`; right-aligned `N mutuals` (singular
    `1 mutual`; real count, `0 mutuals` when empty)
  - title: `your circle`; lede: `invite friends by handle or DID. when you both
    accept, you're mutuals.`
  - invite card: label `Invite a friend`, hint `handle or DID`, placeholder
    `friend.bsky.social`, gradient arrow button (`aria-label="Send invite"`),
    note `no one sees your stories until you're mutuals.`
  - `Invitations for you` (berry accent heading/count, one row per incoming
    invite), gradient `accept` + quiet `decline`, desktop meta adds
    ` · invited <date>`
  - `Pending invites` (one row per outgoing invite), quiet `cancel`; desktop
    meta adds ` · sent <date>`
  - `Mutuals` (one card, one row per mutual), quiet `remove`
  - desktop footnote: `no feed · no strangers · just your circle`
  - no dock on `/profile` (D40): the D35 link-mode dock (`gallery` →
    `/stories`, camera → `/stories?compose=1`) and the `tap`/`click to share`
    hint are retired. The main-menu dock (`stories` | camera chooser |
    `messages`) renders on `/stories` and the `/messages` inbox only
    ([stories-mobile.md §12.6](stories-mobile.md#126-main-menu-dock-camera-chooser-and-composer-popup-d35-d40-100)).
  - Vocabulary: members-only / personal space / exclusive; never private or
    confidential. The wordmark is `chatmo` (D29).
- **Mobile geometry (390×844, mobile-first):** `.page` is the inner scroll row
  (`flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior:
  contain; -webkit-overflow-scrolling: touch; scroll-padding-bottom:
  var(--space-6)`) with padding `calc(22px + var(--safe-top)) var(--space-5)
  var(--space-6)` (22px/20px/24px at zero insets; no 112px dock clearance),
  max-width `1440px`, margin auto; top bar height `23px`; `.friends-layout` column
  `max-width 350px` with 20px gutters, `margin-top 32px`; eyebrow row height
  12px; title `sizeDisplay` 28px (`lineHeightDisplay`); lede `sizeCaption`
  13px; invite card at `y=188` `350×120` (radius 26, padding `16px 16px 12px`,
  `elevation.desktop.card`); input 52px tall (radius 26, `color.bg` fill,
  `color.boundary` border); submit circle 44×44; groups at `y=326/432/524`
  (18px top margin, 11px head + 9px gap), cards at `y=346/452/544`
  (rows-card radius 26 + `elevation.friends.row`; incoming row min-height 68,
  pending 54, mutual 52, mutuals card 4px vertical padding); avatars 40px
  incoming/mutual and 32px pending (fixed dark pastels + ink); actions
  accept 68×36, quiet text buttons height 40 with an invisible 4px vertical
  hit extension to 44px. The AA type sizes below add ~1px to the lede/note
  line boxes, so measured positions are within a few px of the handoff
  coordinates (the 390×844 frame is content-driven, like
  [section 8](landing.md#8-sign-in--landing)).
  Dock: none (D40). The D35 `.friends-dock` shell footer row below `.page`
  (`flex: none`, centered, safe-area bottom padding, preserving dock top
  `y=736` at 390×844) is removed, so `.page` fills the shell and its inner
  scroll keeps `scroll-padding-bottom: var(--space-6)` with no dock
  clearance; long lists scroll inside `.page`.
- **Desktop (≥1100px):** page padding `calc(var(--space-8) + var(--safe-top))
  var(--size-gutter-desktop) calc(var(--space-12) + var(--safe-bottom))`
  (32px/56px/48px at zero insets; the old 132px fixed-dock clearance is gone);
  top bar 26px;
  wordmark 24px; `.friends-layout` is a two-column grid
  `minmax(0, 384fr) minmax(0, 760fr)` with
  `column-gap: clamp(40px, 5.56vw, 64px)`, `max-width 1208px`,
  `margin-top 54px`; at 1440×900 the intro column is at `x=56` and the lists
  column at `x=504`, cards 760px wide (invite row min-height 84, pending 68,
  mutual 72; mutuals card 4px padding = 224px for three rows); title
  `sizeFriendsTitleDesktop` 46px; lede `sizeBody` 14px; input 60px tall;
  submit circle 48×48; accept 88×41/42, quiet buttons 44px tall; avatars 44px
  incoming/mutual and 36px pending; desktop dates (`invited`/`sent` + short
  month date, lower-case) become visible; `brand-note` footnote shown. No
  dock on `/profile` (D40); the desktop page layout is otherwise unchanged.
- **Data mapping (handles + profiles, issue #76):** `FriendInfo` and
  `FriendInviteInfo` carry `did`, optional `handle`, `displayName` and
  `avatar` blob metadata. The server resolves `handle` from the DID document
  (`alsoKnownAs`) and `displayName`/`avatar` from the member's public
  `app.bsky.actor.profile/self` record (avatar bytes via the PDS blob
  endpoint), merging per field with the member's `space.chatmo.profile` copy:
  the set space profile display name/avatar win (D42), the Bluesky profile is
  the fallback and the space profile supplies `bio`; unresolved/non-Bluesky
  accounts degrade to `@handle`, then the shortened DID. The visible name is `displayName`, then
  `@handle`, then the shortened DID; the meta line is `@handle` when known
  (full DID in `title`), otherwise the truncated DID (`did:plc:xxxx…last4`,
  same truncation as `DidBadge`, with `title` = full DID).
  Incoming/outgoing rows add ` · invited <date>` / ` · sent <date>` from
  `createdAt` (short month + day in UTC, lower-case, desktop only). When an
  `avatar` is present the row renders `<img src="/avatar/<did>">` (the
  privacy-preserving proxy; invites use the same public lookup when
  available); otherwise the row shows the rich placeholder chip on a deterministic
  rose/iris/foam/gold fixed pastel fill with ink initials.
- **Theme, tokens and type scale (no new colour tokens):** background
  `color.bg`; cards `color.surface` with decorative `color.hairline` edge;
  primary text `color.text`; secondary text/placeholder/hint/lede/note/meta/
  quiet actions `color.muted`; eyebrow/group accent/count/active nav/empty CTA
  `color.berry`; gradient buttons (and the `/stories` / `/messages` dock
  camera) use `gradient.camera` with
  `color.ink` label/arrow in both themes; input control boundary
  `color.boundary` (focus `color.focus`); danger alert `color.danger` on
  `color.danger-bg`; row separators decorative `color.hairline`; glass sign-out
  pill `glass.fill`/`glass.border` + light lift
  `0 3px 10px -4px var(--action-shadow)`, text `color.text`; avatar fills fixed dark
  pastels `palette.dark.gold/foam/rose/iris` with `palette.light.ink`;
  sparkles decorative `color.rose` / `color.iris` / `color.gold`.
  Type mapping: eyebrows/labels/group headings `sizeEyebrow` 9px (0.8px
  tracking, uppercase) on mobile and `sizeHint` 11px on desktop;
  hint/note/meta/date/footnote/friends count/quiet
  action labels `sizeHint` 11px; lede `sizeCaption` 13px mobile / `sizeBody`
  14px desktop; title `sizeDisplay` 28px mobile / `sizeFriendsTitleDesktop`
  46px desktop; person names `sizeBody` 14px mobile and 16px `sizeAuthor`
  desktop for invites/mutuals (`sizeBody` 14px pending); input `sizeInput`
  16px mobile/touch and `sizeBody` 14px desktop; accept label 11px mobile /
  12px `sizeMeta` desktop. New tokens only where the kit had no equivalent:
  `typography.sizeFriendsTitleDesktop` (46px), `elevation.friends.row`
  (+ dark), `size.friendAvatarSmall` (32px) and `size.friendAvatar` (40px;
  desktop reuses `size.avatar` 36px and `size.nameplateAvatar` 44px).
- **AA deviations from the handoff (resolved):**
  - Light muted `#797593` (4.02:1) was 9–12px meta/lede/note → shipped
    `muted` `#6E6A87` (4.96:1 on surface / 4.72:1 on bg; dark 5.12 / 5.48).
    `muted.soft` is never used for small text.
  - Gradient send/accept buttons used light ink-alike `#FFFAF3` on rose→iris
    (2.74→3.65:1) → `ink` `#191724` in both themes (6.21→4.66:1 light,
    10.45→8.43:1 dark), matching the camera/send and sign-in submit buttons.
  - Control/input borders used low-alpha `--edge-strong` → `color.boundary`
    (3.53:1 on surface / 3.36:1 on bg light; 4.03 / 4.31 dark). Card edges
    and list row separators use decorative `color.hairline` (`--edge` /
    `--hairline` in the reference).
  - Input text 13px/15px → `sizeInput` 16px mobile/touch (no iOS zoom) and
    `sizeBody` 14px desktop.
  - Quiet text actions (`decline`, `cancel`, `remove`) use `muted` on surface
    (4.96:1 light / 5.12:1 dark) with `text` hover (7.00:1 / 12.50:1); the
    accept gradient label is ink (above). Eyebrows use berry on bg/surface
    (6.09 / 6.41 light; 7.50 / 7.00 dark), never light rose.
  - Handoff Google Fonts link and `?theme=` script are not copied; theme
    follows `prefers-color-scheme` only and fonts are self-hosted. The
    light/dark `theme-color` metas were added later by the mobile-native shell
    ([section 12](mobile-shell.md#12-mobile-native-app-shell-viewport-safe-areas-overscroll)).
  - Reference text glyph `→` and `✦` are inline SVGs from the stories kit
    sparkle path and the login arrow path.
- **Deviations from the reference (owner direction, 2026-12-22 / D28):**
  - **Sparkle groups, never a lone sparkle:** the single `✦` beside the
    wordmark is a small two-sparkle group (rose main + iris small) and the
    top-right cluster is a two-sparkle group (iris main + gold small), both
    using the top-bar four-point path; a later sweep aligns stories/login/404.
  - **Sign out moves to Settings (D35, #101):** the approved handoff put a
    quiet glass pill `Sign out` (POST `/logout`, same recipe as the 404
    screen) in the top-right beside the sparkle cluster. D35 replaces the
    top-right cluster/pill with the profile button and moves `Sign out` into
    the Settings section ([section 10.1](#101-profile-hub-spec-and-geometry-d35-101)); the 404 page keeps its own top-right
    sign-out pill.
  - **Profile/handle fallback:** displayName → `@handle` → short-DID name,
    `@handle` or truncated-DID meta, desktop dates and avatar-image/rich-placeholder-chip
    fallback as described above (profile editing landed with the D42 builder
    at `/profile/home`; the set `space.chatmo.profile` wins with the public
    Bluesky profile as fallback and `bio` space-only).
- **States not in the mockup** (README "Known scope"):
  - Empty (no mutuals and no invites): the `Invitations for you`, `Pending
    invites` and `Mutuals` groups are hidden entirely and a single calm card
    in the lists column shows the three-sparkle group, heading
    `no mutuals yet`, body `invite a friend by handle or DID. once they
    accept, their stories appear on your home feed.`, and a berry pill link
    `invite a friend` targeting `#invite-handle` (native anchor to the handle
    field). Card uses `color.surface`, `color.hairline`, `radius.card` /
    `radius.cardDesktop`, `elevation.friends.row`; body `muted` (4.96 / 5.12),
    CTA `surface` on berry (6.41 / 7.00), sparkles decorative.
  - Action/load errors: `role="alert"` in the new style (`color.danger` on
    `color.danger-bg`, 1px danger border, `radius.control`, `sizeBody` 14px,
    5.71:1 light / 5.52:1 dark), fixed above the layout (centered 350px on
    mobile; on ≥1100px aligned with the 1208px layout column at x=56,
    max-width 1208); the existing server/action error path is kept.
  - Incoming/outgoing groups with zero rows are hidden; counts always reflect
    live state (`N mutuals` singular/plural, group counts).
  - Signed-out visits still redirect to `/`.
- **Interaction / focus / motion:** global 2px berry `:focus-visible` ring
  (2px offset); the input also switches its 1px border to `color.focus`;
  gradient buttons hover `brightness(1.03)` and active `translateY(1px)`;
  quiet text buttons hover to `color.text`; transitions are 150ms ease-out
  inside `prefers-reduced-motion: no-preference` (global reduced-motion
  collapses all transitions). Native forms keep browser validation
  (`required`) and the action buttons extend their vertical hit area to 44px.
- **Verification:** `src/styles/tokens.unit.test.ts` guards the new token
  values, muted/berry/boundary/danger/glass ratios, ink on the camera gradient
  both stops both themes, ink on all four avatar pastels (gold 10.77, foam
  10.37, rose 10.45, iris 8.43) and the profile hub structure (no page script,
  no external request, tokens/forms/settings sign-out/no dock (D40)); under D41
  the shell check moves to the Base ClientRouter and the profile checks cover
  the shared persisted top bar/profile button state; `src/layouts/shell.unit.test.ts`
  guards the app-shell wrapper, inner-scroll/safe-area rules and keyboard
  hints (the D35 profile footer-dock row is retired by D40; the
  implementation slice drops the dock assertions); `e2e/04-profile.spec.ts` and
  `e2e/11-friends-handshake.spec.ts` cover the copy/roles, the full invite →
  accept → mutuals → remove flow, empty/incoming/pending/mutuals states and
  long-list internal scroll, the absence of a dock on `/profile` (D40), the
  locked document across the mobile/desktop viewport matrix and the desktop
  1440×900 layout. The D42 `Your home` card (`ProfileHomeCard`) is guarded by
  `home-builder` and `profile-hub` units and `e2e/16-builder.spec.ts`; it
  changes all four `/dev/profile` screenshot baselines (and `/dev/profile`
  renders it with a sample home on populated screens and the default copy on
  empty screens), refreshed from the Linux CI artifact.
