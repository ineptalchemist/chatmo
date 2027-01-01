# Design: Stories Screen

Status: settled

> **D46 update (2026-12-29):** Production `/stories` now mounts the D46 `StoryCarousel` (`StoryCarousel.astro` + `story-carousel.ts`, `stories-live.ts`, `d46.css`) for its collapsed rail and expanded in-place card, with lazy comments, optimistic JSON comment mutations/rollback, URL sync via `history.replaceState`, and the floating `StoryDock` + `MorphComposer` reply dock. Live cards also support a fourth full-width chat state (bottom-anchored upward growth, 800px desktop cap, siblings pushed outward, controls and top bar left visible/overlapped rather than faded; see `docs/design/stories-mobile.md`). The D45 `/dev/stories` `StoryViewerDialog` / `StoryExpandedCarousel` and the D18–D45 details below remain the retained reference/preview contract; see `docs/design/stories-mobile.md` for the live D46 summary.

> **D45 update (2026-12-28):** The `/dev/stories` reference uses the unified `<dialog class="story-viewer">` (`docs/design/stories-mobile.md` §12.2, D45) rather than the separate legacy expanded components described below. In its underlay chat, the header's author/`your story` pill is replaced by a small comment icon toggle: the default mode is the chronological comments list, and toggling it switches to a DM/group chat room where the signed-in viewer's own comments (`repo === viewerDid`, or newly submitted) sit right in tinted bubbles and other speakers sit left with their avatar and name. The toggle is progressive enhancement (hidden without JS, comments fallback), keeps the composer/footer/vertical gesture intact, and persists across slides within the open viewer. `#92` deletion UI remains deferred.

The implementable spec for the stories screen: the rail, expanded story
views and bottom dock. Target: **v1.7 mobile + v1.8 desktop v2** (owner,
2026-12-22). Visual tokens are [`design/tokens.json`](../design/tokens.json)
and [`design.md`](design.md); this page fixes geometry, states, routes, and
the component kit for J3 (components/preview), J4 (comments/composer wiring
and mobile) and J5 (desktop v2 overlay + polish). Geometry comes from the
approved chatmo-design v1.5/v1.6/v1.7 mobile exports and v1.8 desktop
(`design/versions/v1.8/`, page `07 Desktop v2`; its hand-authored HTML/CSS
reference lives at `design/exports/html/desktop-v2/` in that repo — read-only
handoff, not copied raw).

The stories kit exists in `src/components/` (11 components) plus the pure
story-card helpers in `src/server/story-cards.ts`, with a deterministic
preview at `/dev/stories` (fixed `NOW`, local fixture scenes,
`?screen=<key>` frames). The `/stories` route renders the rail-first layout
through these components (J4: rail, expanded story + comments, composer,
empty/expired states); J5 adds the v1.8 desktop v2 expanded composition:
`StoryExpandedDesktop` renders one responsive DOM that switches by the slide's
`expanded` container query (`@container expanded (min-width: 720px)`) — mobile
keeps v1.7 (350px card), desktop gets the expanded overlay inside its
800–920px slide with ALT TEXT and the compact bottom-right comments panel
(both also deterministically previewed at 1440×900). J8 makes
the expanded view a browser-native scroll-snap carousel over all active
stories (`StoryExpandedCarousel`, one slide per story, D24) and centers the
first item of both the rail and expanded carousels at initial load.
D25 lightens the desktop expanded card: no drop shadow, ALT TEXT bottom-left
and desktop comments in a compact 320px bottom-right ink panel (first four
visible, the rest scroll inside the panel); mobile expanded keeps comments
below the card with the same cap.
J10/D26 lightens the rail card shadow (`elevation.desktop.card`) and the card
scrims to the 63% AA floor and tightens the rail/overlay scrim geometry.
J11/D27 retires D26's decorative neighbor peeks and makes the desktop expanded
carousel one **continuous centered scroll-snap track** of real slides
(920×584 at 1440, 800×584 at 1024, gap 28px) with scroll auto-focus (nearest
slide at full scale/opacity/chrome, neighbors recessed with faded chrome),
clamped carousel-level arrows, keyboard stepping, and click-to-expand
near-fullscreen that keeps the comment bar visible below the card (Escape,
collapse button or clicking the card/backdrop restores the track). `/dev/stories` stays deterministic
with one small local progressive-enhancement script and no external requests.
`/stories` is a bare full-screen shell: `Base` renders no shared nav or
centered `.container`, so the stories top bar is the only
header and the screen fills the locked `.app-shell` (section 8). Every page
renders its own top bar (the shared `Nav` was removed in #106); sign-out is
reached via the top-bar profile button to `/profile`, whose settings hold
`Sign out` (D35; no sign-out control is added to the stories mockup).
D40 (2026-12-26) makes `/stories` the app home/main menu: the bottom dock is
the main-menu tab bar (`stories` link | centre | `messages`
link) shared with the `/messages` inbox; `/messages/<peer>` threads,
`/profile` and expanded stories render no dock. D43 (2026-12-26) makes the
centre per tab: the D40 camera chooser on `/stories`, a foam → iris pencil
compose button with a native recipient popover on the `/messages` inbox, with
only the `<nav class="dock">` pill persisted and the popovers page-owned
siblings beside it (`docs/design/messages.md` §10.2,
`docs/design/stories-mobile.md` §12.6).
Browser-native by default — CSS scroll-snap, links and forms; no client UI
framework. J11/D27 allows one tiny vanilla script bundled from
`src/components/story-expanded-carousel.ts` (imported by
`StoryExpandedCarousel.astro`'s `<script>`) for scroll focus, arrow/hash sync,
near-fullscreen and the D18 story-chat sheet gestures as progressive
enhancement only:
native scroll-snap, fragment-anchor arrows, forms and the CSS
selected/`:target` styling all still work without JS (owner, 2026-12-22;
D18 confirmations 2026-12-24). D18 (#91, 2026-12-24) replaces the mobile
expanded scrollport/sticky bar with a near-full-height photo detent, floating
close pill, chat handle and 72% story-chat sheet, and presents
every story as a temporary chat room on mobile and in the desktop echo
(D30/D31). D41 (2026-12-26) adds Astro's `<ClientRouter />` in `Base.astro`
with `prefetch: false`, so same-origin app-page links/forms swap client-side;
the shared D40 dock is `transition:persist` (narrowed by D43 to the
`<nav class="dock">` pill, with the camera chooser and inbox recipient
popover as page-owned siblings) and the extracted shared
`AppTopBar` (wordmark + `ProfileButton`) persists across `/stories`, the
`/messages` inbox and `/profile` (expanded/thread bars stay native); scripts
re-initialize idempotently on
`astro:page-load`; `/login`, `/logout` and story/comment POST forms whose
redirects carry fragments stay full-document (`data-astro-reload`); and a
small `sessionStorage` script restores inner scroll offsets. Server contract,
streaming shells, `private, no-store` and the no-JS path are unchanged.

## 1. Route and state model

`/stories` is the signed-in home. Server-side state decides the body:

| State | Condition | Rendering |
|---|---|---|
| rail | signed in, ≥ 1 active story (own or mutuals') | top bar + rail + indicator + dock |
| rail, empty | signed in, mutuals exist, nobody active | top bar + empty state + dock |
| rail, no mutuals | signed in, no accepted mutuals | top bar + no-mutuals state + dock |
| own story first | viewer has an active story | "your story" card first in the rail |
| expanded | `?story=<repo>/<rkey>` on an active story | top bar + expanded carousel of all active stories (selected slide centered) |
| expired | `?story=...` target expired or missing | expired-state card + link back to `/stories` |
| error / permission | a space read or comment write failed | `role="alert"` banner card, rail/expanded preserved |
| composer | dock camera chooser pick/capture (desktop: either chooser row opens the file dialog) | in-page composer popup over the rail: preview, caption, `Post story`, `Cancel` (D35, D40) |
| pending | form submitted | client-side swap (D41) buffers the streamed response and keeps the old screen visible; hard loads use the browser loading/progress and re-rendered buttons carry `disabled`+`aria-busy` on failure |

- `?story=` query: repo DID + record rkey of an active story; the owner is the
  space authority (D18 owner-only stories). Unknown or non-active values land
  on the expired state, not an error. The canonical expanded URL
  (`/stories?story=<repo>/<rkey>&carousel=1#story-slide-<slug>`) carries the
  `carousel=1` marker plus the slide fragment anchor; a clean GET
  `/stories?story=<repo>/<rkey>` (or a POST redirect) lands there through one
  302, so the selected slide opens centered. Fragments are never sent to the
  server, which is why the marker exists; rail card links and post/comment
  redirects use the canonical URL directly (D24).
- Composer trigger (D35, D40): the dock's centre camera button opens a native
  HTML popover chooser pill above the dock with two vertically stacked,
  centered icon buttons (visually hidden names `take a photo` / `choose from
  gallery`) matching the dock's shared glass surface tokens, `take a photo`
  (native file input with `accept="image/*"` +
  `capture="environment"` so iOS opens the camera directly; captures come back
  as JPEG) and `choose from gallery` (plain photo-library file input with
  `accept="image/jpeg,image/png,image/webp"` so Safari transcodes HEIC picks).
  Either row opens the D46 photo-first composer sheet over the rail with the
  image preview, caption, `Post story`, `Cancel` and header close; cancelling
  returns to the rail. Touch taps always stay on the native input path; on
  desktop (`hover: hover` + fine pointer, where `capture` is ignored) mouse
  clicks open the normal file dialog from either row. The separate
  `?compose=1` composer page is retired; `/stories?compose=1` (the empty
  state's CTA) renders the same popup server-side with `data-open="true"`,
  while opening it from the dock or file inputs is JS-backed (D47; no
  `<noscript>` fallback).

### Presentation layer and streaming boundary (D37)

`src/server/views/stories-view.ts` owns the `/stories` presentation contract:
it is pure, takes an explicit `now` and returns a discriminated union
`StoriesView` over `feed` (rail `cards`), `expanded` (`slides`, `selectedIndex`),
`empty`, `no-mutuals`, `expired` and `error`. Every variant carries only its
own data plus the shell facts it needs (`activeMutualCount`, fixed user-facing
`alerts`). `selectStories` performs the story-card grouping/slide selection,
`storiesTargetFromRequest` suppresses `?story=` while the composer is open, and
`parseStoryTargetParam` accepts only a well-formed `repo/rkey` clean GET target.
`stories.astro` switches on `view.kind`; the composer/comment POST boundary is
validated once by `parseStoriesPostForm(form)` (async, Node/DOM `FormData`):
intent, D32 `submissionId` (valid TID or ignored), non-empty comment fields,
the first non-empty `image` File across the native camera/library and popup
inputs, the 10 MiB blob limit and JPEG/PNG/WebP magic bytes, returning an
`ok`/`error` union with fixed `ERROR_COPY` copy and the preserved submission id.

The streaming boundary in `stories.astro` is deliberate:

- Frontmatter awaits only the session restore and any POST mutation/redirect.
  A clean GET `/stories?story=<repo>/<rkey>` redirects once from the parameter
  shape before the feed starts; malformed values are not rewritten and land on
  the expired state. Card grouping/slides and every `?story=` check use the
  same captured `now`.
- Slow PDS reads start without blocking frontmatter: `getStoryFeed`, the
  per-slide `listStoryComments` loads (after the feed selects the expanded
  slides), the empty-state `getFriendsState` probe (only when the feed
  succeeded, no `?story=` target and no cards) and the viewer
  `getMemberProfile`. They resolve inside template promise expressions after
  the shell markup.
- The first flushed response contains the `Base` head, the no-JS `<noscript>`
  link (when no `?story=` target), `StoriesRailSkeleton` (existing token
  card size/colors), the dock, the hidden composer popup and the shared
  `AppTopBar` shell (page-owned pending active-count row + wordmark, flex
  order keeping it visually first; DOM order keeps skeleton/dock/composer
  before the first promise). When the view model resolves, the streamed
  chunk renders the profile button, top-bar count, alerts and the `view.kind`
  body (rail,
  expanded carousel, empty/no-mutuals/expired card, or error alerts);
  `:has()` hides the skeleton and only applies the
  expanded grid/mobile top-bar hiding once `.expanded-carousel` exists. Flex
  `order` keeps the visual order (top bar, alerts, rail/slides, dock) while the
  DOM keeps the shell first, so the no-JS path (plain links/forms) and the
  deterministic `/dev/stories` previews are unchanged. HTML stays
  `private, no-store`; comments/lexicons and D29/D31/D35 are untouched.
- **Persistent shell (D41; D43):** the server contract above does not change -
no
  route, middleware or view-model edits, HTML stays `private, no-store`, and
  cold loads keep this streaming shell. `Base` mounts Astro's
  `<ClientRouter />` with `prefetch: false`, so clicking a rail/card/tab link
  swaps client-side: the router waits for the whole streamed response
  (`res.text()`), so the old screen stays visible until the reply completes
  and the skeleton paints only on hard loads/reloads. Only the
  `<nav class="dock">` pill is `transition:persist` across `/stories` ↔
  `/messages` (D43; no dock on expanded `/stories?story=`), and the camera
  chooser is a page-owned sibling outside it; the shared `AppTopBar` is
  `transition:persist="topbar"` across `/stories`, the `/messages` inbox and
  `/profile` (variant metrics and profile-button `aria-current` synced on
  `astro:page-load`; expanded close-link and thread bars have no persist key);
  composer/carousel scripts re-initialize idempotently on
  `astro:page-load`; story and comment POST forms carry `data-astro-reload`
  so their `#story-slide-<slug>` / `#story-chat-<slug>` redirects keep the
  fragment as full-document navigations; inner scroll offsets restore via the
  D41 `sessionStorage` memory.

## 2. Mobile layout (390×844)

```text
+--------------------------------------+
| chatmo*                  (avatar)    |  top bar: wordmark + sparkles, profile button
| • ACTIVE NOW        7 from your circle|  active row: berry dot + label | muted count
+--------------------------------------+
| +----------------+ +---------|       |  rail: scroll-snap, cards peek
| |    story card  | | next    |       |
| |   306 x 480    | |  card   |       |
| +----------------+ +---------|       |
|  ● ○ ○                               |  indicator: active rose pill + dots
+--------------------------------------+
|   stories   ( centre )   messages    |  dock: main-menu tab bar; active label +
|              ●                        |  berry dot; centre camera/pencil (D40/D43)
+--------------------------------------+
```

### Top bar

- Wordmark `chatmo` in the bold wordmark font (20px mobile) with a
  two-sparkle group (rose main + iris small, `SparkleGroup`); links to
  `/stories`. Far top-right (D35): the profile button - the viewer's own
  32px avatar circle (`size.profileAvatar`; proxied `/avatar/<did>`,
  rich placeholder-chip fallback) framed by the three-sparkle group (large rose 16px
  top-left, iris medium 9px top-right, gold small 6px bottom-right; the
  `SparkleGroup` `empty` motif, `framed` layout) inside a 44px hit target
  linking to `/profile` (`aria-label="Your profile"`). It replaces the
  decorative iris/gold sparkle cluster; the expanded view keeps its close link
  there instead. Negative block margins (-10px mobile / -7.6px desktop) keep
  the 24px/28.8px wordmark row height and rail position unchanged. The
  profile hub's own top bar uses the same wordmark sparkle group + profile
  button (`aria-current="page"`), no active row and no separate sign-out.
- Active row: 8px berry dot + `ACTIVE NOW` (12px, uppercase, letter-spaced,
  berry) on the left; `N from your circle` (12px, muted) on the right. N =
  mutuals with an active story, never total mutuals. No unread dot in the top
  bar — unread state is deferred (section 7).

### Story rail

- One card per person with active stories, in a horizontally scrollable
  container: `display: flex; overflow-x: auto; scroll-snap-type: x proximity;`
  with symmetric start/end padding `(track width - card width) / 2`
  (`--rail-pad`) and matching `scroll-padding-inline`. Cards and items snap
  `scroll-snap-align: center`, so **the first card is horizontally centered in
  the viewport at initial load** (scrollLeft 0) on mobile and desktop, and
  every card centers as it is snapped or anchor-scrolled (J8, D24). Desktop no
  longer shows a left-aligned/group-centered three-card row.
- **Rail card: 306×480 on the 390px frame** (matches the
  `design/assets/story-scenes` assets — the same size live photos are cropped
  to). Live cards are fluid and height-aware: `.rail-body` is a size container
  and both the rail and indicator share
  `--rail-card-w: min(306px, calc(100cqw - 2 * var(--space-5)), calc((100cqh - 32px) * 306 / 480))`,
  so the card shrinks continuously with the available width/height while
  keeping the `306 / 480` aspect ratio (no `100vw` clamp, no per-viewport card
  sizes). The `[data-frame='mobile']` preview pin keeps exact geometry.
  Centered on mobile the card spans x=42..348 at 390 (next card peeks 30px at
  the right edge: x=360). Fully rounded 26px corners, full-bleed image
  (`object-fit: cover`), thin glass inner border.
- Card overlays:
  - Time-left pill, top-right (D18: compact copy shared by rail and expanded
    cards — `3h`, `1h`, `<1h`, `expired`, no ` left`): ink 68% pill
    (`--glass-pill-time`), fixed `surface` `#FFFAF3` text — worst case over a
    pure white photo 5.86:1 (AA); urgent `<1h` uses the 78% token
    (`--glass-pill-time-urgent`, 8.37:1 worst case). Label from `expiresAt`
    minus now via `timeLeftLabel`; rail cards keep the pill, while expanded
    cards omit it in favor of the close pill.
  - Author row, top-left: 36px avatar (proxied `/avatar/<did>` image when the
    member has one, otherwise the rich deterministic placeholder chip on `rose`/`iris`/`foam`/`gold` tints),
    name (16px bold, fixed light `surface` on scrim; displayName → `@handle`
    → short DID) with a secondary `@handle` line when a display name is shown.
  - Post caption, bottom: formatted as a rose-ruled note — a 2px
    `color.rose` left rule with a 9px inset (10px on expanded) and 500-weight
    12.5px/1.38 fixed light `surface` text (`13px/1.4` expanded), clamped to
    two lines on rail cards with `text-wrap: pretty` and wrapping freely on
    the mobile expanded card (the desktop expanded overlay keeps its
    bottom-left `ALT TEXT` block for the same story text).
  - Caption scrim: ink 63% alpha (`--glass-scrim-card`, the AA floor), 32% of
    the card height (~153px on the 480 mobile card / ~179px on the 560
    desktop card) with full alpha through its lower 60% (bottom ~19% of the
    card: ~93px mobile / ~108px desktop, clearing the author row top —
    56px for the avatar/name row, ~78px mobile / ~94px desktop with the
    secondary `@handle` and a caption) then fading to transparent over its
    upper 40%. Worst case 4.92:1
    over white; ≥ 13.53:1 over the fixture art hills.
  - Unread marker: single 8px dot (`unreadDot`) at the card's top-left inset
    (30,30), per v1.4. **Deferred to a later milestone** — see section 7; the
    card ships without it.
- **Your story card**: when the viewer has an active story it is the first
  card, labelled `your story` instead of the author name, and opens the
  expanded view like any other. When they have none, no placeholder card —
  the dock's camera chooser is the entry (D35, D40).
- **Indicator** under the rail (`StoryIndicator`): active position as an
  elongated rose pill, others as 8px muted dots. Decorative in v1 — with no JS
  the dots cannot track scroll; they reflect the server-rendered focus card
  (`?story=…`) only. In the plain rail state (no `?story=`), the active index
  is 0 (the first card, matching `StoryRail`'s `activeIndex` default 0), and
  on mobile the indicator row reuses the shared `--rail-card-w` for its inline
  padding, so it aligns with the card's left edge at every height (x=42 at
  390). A numeric `1 / N` text variant is available as an accessible
  alternative; the component renders `role="img"` with `aria-label="Story X
  of N"`.
- **Focus state (progressive enhancement):** the focused (snapped) card is
  full opacity; peeking cards at ~0.85 opacity and slightly smaller is
  **progressive enhancement only** — CSS scroll-state/`:snapped` selectors are
  not available cross-browser, so on the server every card renders the same.
  Do not emulate focus with JS; the core focused-card signal is the
  server-rendered `?story=` state and anchor `id`.

### Dock

- Glass pill, centered, 16px above the safe-area bottom; concave cradle scoops
  around the centred centre button. D40 (2026-12-26, owner-approved sketch
  `pk1bsa0sz5gc` v2) makes it the main-menu tab bar on `/stories` and the
  `/messages` inbox only: `<nav>` with `stories` link → `/stories` (active
  there) | centre action | `messages` link → `/messages` (active there).
  D43 (2026-12-26) makes the centre per tab: the D40 camera button on
  `/stories`, a **compose message** pencil on the `/messages` inbox (same
  cradle/size/position, foam → iris `gradient.compose`, `aria-label="New
  message"`, native recipient popover - see
  [design/messages.md §10.2](design/messages.md#102-direct-messages-d39-116)
  and [design/stories-mobile.md §12.6](design/stories-mobile.md#126-main-menu-dock-camera-chooser-and-composer-popup-d35-d40-100)).
  Geometry/typography in `rem` (browser zoom stays enabled): pill height
  `4rem`, radius `2rem`, centre button `3.5rem`, label `0.875rem`, active dot
  `0.25rem`; width fluid `min(15.5rem, calc(100vw - 2rem))` (≈248px at a
  16px root, up from 224px) on a `1fr auto 1fr` grid (tab · centre · tab), so
  the centre stays centered and each tab fills its cell with a full-height
  hit area (≥44px).
- **Active tab:** active label is primary `color.text` with a centered
  `0.25rem` berry dot under it and `aria-current="page"` on its link;
  inactive label is `color.muted`. Plain links, no JS tabs; under D41/D43 only
  the `<nav class="dock">` pill is one `transition:persist="dock"` node across
  the client-side `/stories` ↔ `/messages` switch (same `StoryDock`
  component/styles); the `.story-dock` wrapper and both dock popovers
  (camera chooser on `/stories`, recipient popover on the inbox) are
  page-owned siblings outside the persisted nav. The dock runtime syncs the
  active tab (`aria-current` + dot) and the centre mode (`popovertarget`,
  `aria-label`, `data-centre-mode` camera/pencil) from `location.pathname` on
  `astro:after-swap` and `astro:page-load`, and closes any open dock popover
  on `astro:before-swap`. The pill keeps `view-transition-name: dock`;
  the centre icon group carries `view-transition-name: dock-centre-icon` so
  camera ↔ pencil morphs inside the cradle (D37/D41/D43; reduced motion skips
  the morph).
- **Camera button:** `3.5rem` circle, rose→iris gradient, soft halo ring,
  camera icon in `ink` (≥ 4.5:1 over the gradient). On `/stories` it is a
  native HTML popover trigger (`popover` / `popovertarget`) opening a CSS
  chooser pill above the dock (platform light dismiss, Escape, focus return;
  no script), with two vertically stacked centered icon buttons sharing the
  dock's glass tokens: `take a photo` (`<label>` wrapping a hidden file input
  with `capture="environment"` and `accept="image/*"`) and `choose from
  gallery` (plain photo-library file input with `accept="image/jpeg,image/png,image/webp"`),
  each carrying a visually hidden name.
  On desktop (`(hover: hover) and (pointer: fine)`) the same chooser opens the
  normal file dialog. Image-only (JPEG/PNG/WebP), no video (owner,
  2026-12-21). D43 narrows the chooser to `/stories`; the inbox centre is
  compose message and the D41 S2 static `StoryComposer` root is retired there.
- **Compose centre (D43):** on the `/messages` inbox the same centre slot
  draws a pencil in ink on `gradient.compose` (foam → iris at 135°: light
  `#56949F → #907AA9`, dark `#9CCFD8 → #C4A7E7`; ink 5.16 → 4.66:1 light /
  10.37 → 8.43:1 dark), `aria-label="New message"`, `aria-haspopup="dialog"`.
  Its native popover card (`[data-dock-popover="compose"]`, anchored with the
  same `position-anchor: --dock-chooser; position-area: top;` pattern) lists
  verified mutuals: existing threads first by recent activity, then remaining
  mutuals by display name; each row (40px avatar/chip, name + `@handle`/short
  DID, ≥44px target) links to `/messages/<did>?compose=1`; no search/filter in
  v1; long lists scroll in a capped card (`max-height: min(22rem, 50dvh)`).
  With no mutuals the card shows `your circle is empty` / `invite a friend to
  start messaging.` and `invite friends` → `/profile`. The inbox `empty` card
  also gains a `new message` `popovertarget` CTA opening the same popover
  beside `go to your circle` → `/profile`.
- **No hint copy:** the D35 `tap to share` / `click to share` hint under the
  dock is removed (D40 design rule: no explanatory hint text — the affordance
  carries it). No `friends`/`gallery` dock labels remain.
- **`/profile` has no dock (D40):** the D35 link-mode dock (`gallery` →
  `/stories`, camera → `/stories?compose=1`) and its footer row are retired;
  the wordmark goes home to `/stories` and the top-bar avatar is the profile
  entry. `/messages/<peer>` threads and expanded stories also render no dock.

### Composer popup (D35)

- **Trigger and open state.** On mobile the camera chooser's two icon rows
  (`take a photo` / `choose from gallery`) wrap visually hidden native file
  inputs (`name="image"`, `form` pointing at the composer form). `take a
  photo` carries `accept="image/*"` + `capture="environment"` so iOS honours
  capture and opens the camera directly (camera captures return JPEG);
  `choose from gallery` keeps `accept="image/jpeg,image/png,image/webp"` so
  Safari transcodes HEIC picks. Touch taps always take the native-input path;
  only mouse/fine-pointer clicks (not coarse-pointer or touch-capable devices)
  use the desktop popup-first path. Picking or capturing a file opens
  `StoryComposer` over the rail as a `role="dialog"` `aria-modal="true"`
  popup labelled by its visually hidden `Share a story` heading, with an
  object-URL preview and the `new story` eyebrow in the header.
  On desktop (`(hover: hover) and (pointer: fine)`) the same chooser opens
  the normal file dialog from either row and the popup's own file selector
  (`#story-image`) stays visible; no script is needed for the chooser
  popover itself. Server-rendered open states (validation error, and the
  empty state's `/stories?compose=1` CTA) render the same popup with
  `data-open="true"`; the form is a native POST to `/stories` and Cancel /
  the header close link are `/stories` links, while opening the popup from
  the dock and clearing/closing it are JS-backed (D47; no `<noscript>`
  fallback). Escape, a backdrop click (`event.target === root`), the header
  close link or Cancel closes the JS popup, clears the inputs/preview and
  returns focus to the originating control (Cancel/close keep
  modifier/middle-click navigation native).
- **Geometry (D46 photo-first glass sheet).** The overlay is `position:
  absolute; inset: 0` inside the locked `.app-shell` (or preview frame) with
  `z-index: 20`, `background: var(--glass-scrim-card)` + 8px backdrop blur.
  Mobile/touch renders a bottom sheet (12px/10px padding, grip handle, 28px
  corners); desktop centers the panel with space-6/space-5 safe-area padding
  and 32px corners. The panel is `width: min(var(--size-composer-w), 100%)`
  (**350×602.8 at (20,229.2) on 390×844 with the preview**; **350×369.2 at
  (20,462.8)** file-only; **350×711.2 at (545,94.4)** on 1440×900 with the
  preview; **350×369.2 at (545,265.4)** file-only), `max-height: 100%`,
  `overflow: hidden`, accent-mixed border, layered `--shell`/`--shell-2`
  surface with radial `--brand-spark-one`/`--brand-spark-two` glows and dock
  shadow. Header: `new story` accent eyebrow, visually hidden `Share a story`
  dialog label, 44px circular `Close composer` link. The inner `.composer-scroll`
  owns scrolling (`flex: 1 1 auto; min-height: 0; overflow-y: auto;
  overscroll-behavior: contain; -webkit-overflow-scrolling: touch;
  scroll-padding-bottom: var(--space-4)`). Preview stage uses
  `clamp(210px, 42dvh, 330px)` desktop / `clamp(190px, 40dvh, 310px)` mobile
  with 316px width, rounded 20px/18px corners, gradient vignette and glass
  sparkle `preview` tag; desktop file selector is a dashed glass field with
  gradient file-selector button and hides on mobile/touch once
  `data-has-file="true"`; caption is a 48px rounded glass input with accent
  sparkle icon and 16px mobile/touch floor (`maxlength="200"`,
  `enterkeyhint="done"`); `Post story` is a gradient pill (`--action-a` →
  `--action-b`, `--ink-on-accent`, arrow icon) paired with a ghost `Cancel`
  pill (≥46/48px hit targets); the note is a glass callout with shield-check
  icon and the approved-friends/24h/not-encrypted copy. A validation error is
  `<p class="composer-error" role="alert">` inside the panel (danger-token
  callout, 5.71:1 light / 5.52:1 dark) keeping the popup open with the hidden
  D32 `submissionId` preserved.

## 3. Expanded view

Opening a card navigates to the canonical expanded URL
`/stories?story=<repo>/<rkey>&carousel=1#story-slide-<slug>` (a real
navigation, not an in-page overlay, so back/forward and refresh work). A clean
`/stories?story=<repo>/<rkey>` GET redirects there once; rail links, post
redirects and comment POST redirects already carry the canonical URL (D24).

The expanded view is a **browser-native scroll-snap carousel**
(`StoryExpandedCarousel`) over the active story list: one slide per active
story record in rail order (own stories newest first when active, then
mutuals newest active first; one per author with current fixtures). Each
slide contains the full `StoryExpandedDesktop` composition (card, ALT TEXT /
caption, its own comments loaded server-side, its own comment bar) and its
own form action/storyUri/storyCid. The track is an
`overflow-x: auto` flex list with `scroll-snap-type: x mandatory`. On mobile
every slide is 100% of the scrollport width and `scroll-snap-align: center`,
so the first slide is centered at scroll position 0 and the selected slide
opens centered through its `#story-slide-<slug>` fragment anchor. On desktop
(J11/D27) the track is a continuous centered row of 920px (clamped to
`100% - 224px`) real slides with a 28px gap and symmetric padding, so the
first slide is centered at `scrollLeft = 0`, the last centers at the right end
and neighboring slides stay visible in the side gutters; see the desktop
section below. Slides are labelled (`aria-roledescription="slide"`,
`Story N of M: <author>`) in a labelled carousel region (`Expanded stories`),
and the track itself is focusable/keyboard-scrollable (`tabindex="0"`).
The main-menu dock (and its `/stories` camera chooser) renders on the
`/stories` rail and the `/messages` inbox only (D40; the inbox centre is the
D43 compose button with the recipient popover), so expanded has no dock or
composer conflict (D35); an unknown/expired story still renders the expired state;
per-slide comment load errors render the existing Alert in that slide.

### Mobile (390×844) — D18

D18 (owner-approved 2026-12-24; handoff README §10, design decision D18,
recorded here as D31) replaces the earlier D17 scrollport/sticky-bar mobile
expanded layout with a near-full-height photo detent and a 72% chat sheet.
The top bar is hidden on mobile expanded (`display: none`, out of the tab
order); the photo expands over it with a floating ×.

```text
+--------------------------------------+
| +----------------------------------+ |
| |        374 x 828 at (8, 8)       | |  near-full photo over hidden top bar
| | [avatar name]              (x)   | |  author row top-left, close pill top-right
| |                                  | |
| |   caption (wraps)                | |  post caption bottom 154px inside photo
| |              [ 8 messages ^ ]    | |  chat handle 146x44 at y=694
| +----------------------------------+ |
|      ( write a message…       (send) )|  floating bar 350x64 at y=750
+--------------------------------------+

chat sheet open (data-detent="comments"): sheet 390x608 at y=236 (72%),
28% photo peek on top with × and the top-left pill still visible/tappable;
header STORY CHAT + 8 messages; grouped bubbles scroll inside .chat-scroll.
```

- **Photo card:** `.story-card--expanded` is `position: absolute` inset 8px
  plus safe insets (`--photo-inset: var(--space-2)`): **374×828 at (8,8)** on
  390×844, 26px radius, no drop shadow, full-bleed image (`object-fit: cover`,
  `-webkit-user-drag: none`, `draggable="false"`), 32% bottom scrim plus a
  28% top scrim behind the top-left author row. The author row (avatar +
  name/handle) sits top-left at `top: 9px; left: var(--space-3)` (21,18 at
  390×844), vertically centered on the floating close hit target. The post
  caption sits `bottom: 154px` inside the photo (bottom edge y=682) with
  16px side insets and wraps with `overflow-wrap: anywhere`. Expanded cards
  omit the rail's compact time pill; the floating close pill owns the
  top-right.
- **Floating close `.photo-close`:** 44×44 hit at (332,14) on 390×844
  (`top/right = inset + safe + 6px`), visual 32px glass circle centered in it
  (338,20), inline 13px × SVG; `href` closes the story (top bar close
  target); `z-index: 8` above the sheet so it remains usable on the photo
  peek while the chat is open.
- **Chat handle `.chat-handle`:** 44px glass pill centered above the bar
  (`bottom = comment-bar-bottom 30 + bar 64 + gap 12 = 106px + safe` → y=694
  at 390×844), speech-bubble icon + `N messages` (or `start the chat` when
  0) + up chevron, ~146×44 for `8 messages`; `href="#<prefix>story-chat-<slug>"`,
  `aria-controls` the sheet id, `aria-expanded`, `aria-label="Open story chat
  (N messages)"` / `Open story chat`; at the comments detent it is `opacity:
  0`, `pointer-events: none`, `aria-hidden="true"`, `tabindex="-1"` (restored
  at the photo detent). No-JS anchor opens the sheet via `:target`.
- **Floating comment bar:** kept floating (a docked bar is a future
  consideration only): **350×64 at (20,750)** on 390×844, `position:
  absolute; left: 50%; bottom: calc(30px + var(--safe-bottom)); z-index: 6;
  width: min(350px, calc(100% - 2 * var(--space-5))); height: 64px`,
  `transform: translateX(-50%)`. It stays over both photo and sheet; the
  message list has 106px + safe bottom padding to clear it. Copy: label
  `Write a message` (visually hidden), placeholder `write a message…`, send
  button aria `Send message`; same hidden fields (`intent=comment`,
  `storyUri`, `storyCid`), `name=text`, maxlength 300, 16px touch input,
  `enterkeyhint="send"`, `autocorrect="off"`, `autocapitalize="sentences"`,
  `autocomplete="off"`, native `<form method="post">` to the story endpoint
  (every slide has its own form/ids: selected slide keeps
  `comment-text`/`comments-heading`, others use `-<slug>`).
- **Chat sheet `.stories-comments`:** full content width at the bottom,
  `height: 72%` (`--sheet-height: 72%`, 28% photo peek): **390×608 at y=236**
  on 390×844; 375×667 → 375×480 @ y=187; 320×568 → 320×409 @ y=159;
  landscape 844×390 → 844×281 @ y=109; short 390×500 → 390×360 @ y=140.
  Top corners 26px, surface fill, hairline border, `elevation.sheet` upward
  shadow (light `0 -12px 32px rgba(87,82,121,0.16)` / dark
  `rgba(7,6,12,0.5)`), closed `translate3d(0, 100%, 0)` and
  `visibility: hidden` (not tabbable/AT-exposed), plus JS `inert` while
  closed; `data-detent="comments"` or no-JS `:target` opens (`visibility:
  visible`, transform 0, 280ms cubic-bezier(0.22, 1, 0.36, 1), visibility
  delayed 280ms on close); `data-dragging="true"` tracks the finger with an
  inline `--sheet-progress` transition disabled.
- **Sheet header `.sheet-head`** (~65px): grip 36×4 centered, row with chat
  icon + `story chat` (12px uppercase, berry icon), right `N messages` (12px
  muted), 44px collapse hit with 28px circle (chevron down) inline before the
  end; hairline bottom. It is the vertical drag surface (`touch-action:
  none`, `cursor: grab`), no typing row is rendered (product has no presence
  backend; the design reference's `typing…` is preview-only).
- **Message viewport `.chat-scroll`:** client height **542** at 390×844
  (sheet 608 minus header 65 + border); the only scrolling region
  (`flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden;
  overscroll-behavior: contain; -webkit-overflow-scrolling: touch;
  touch-action: pan-y; padding: 10px 16px calc(106px + var(--safe-bottom));
  scroll-padding-block: 10px`, thin scrollbar), `tabindex="0"`,
  `aria-label="Messages"`. At max scroll the last bubble clears the floating
  bar by 12px (bar top 750). Contents: `ul.comments-list` with `role="log"`
  and `aria-relevant="additions"`; each message is `.comment-row
  .chat-message` either `--group-start` (28px avatar, name, relative `<time>`
  and text) or `--cont` (spacer + compact bubble, no repeated avatar/name/
  time). Bubbles use `var(--color-bg)` fill, hairline border, radius
  `6px 16px 16px 16px` (continuations 16px), 14px text / 12px name / 11px
  muted time, `overflow-wrap: anywhere`; times `now`, `2m`, `1h`, `2h`, then
  a date fallback. Grouping rule (pure helper): consecutive messages by the
  same author (repo) within **10 minutes** group; a new group starts on
  author change or a gap > 10 min; deterministic order is createdAt, repo,
  rkey. Empty room: centered chat-bubble icon + `no messages yet` +
  `start the chat — say something nice.` (same for own and mutual stories);
  load errors render the Alert `Some messages could not be loaded.`.
- **Shared chat-room presentation** is the same `StoriesComments` used by
  the desktop panel (below): own stories render the same room and enabled
  composer (#90), own comments appear alongside friends' comments (D30).
- **Gestures/state (one inline progressive script in
  `StoryExpandedCarousel`):** axis lock at 8px; `|dx| >= |dy|` leaves native
  horizontal track scroll-snap at the photo detent and never raises the
  sheet; vertical drag opens the sheet from the photo (anywhere except
  controls), collapses from the sheet header or the message list at
  `scrollTop <= 0`; progress `clamp(-dy / sheetHeight, 0, 1)` (or `1 - dy/h`
  from comments); commit at 35% of the sheet height or flick velocity ≥
  0.45px/ms (recent-sample EMA), otherwise snap back (no spring library, no
  haptics). Comment bar, inputs, close link, collapse link and chat handle
  are excluded from drags (taps). While the sheet is open the track and
  photo get `touch-action: pan-y`; horizontal story paging is disabled and
  arrow keys are ignored; tapping the photo peek does not switch stories or
  collapse. Focusing the composer while the sheet is closed raises it
  without moving focus; opening from the handle focuses `.sheet-collapse`;
  collapsing via the collapse button or Escape returns focus to
  `.chat-handle`; drags do not move focus. Escape never closes the story.
  `prefers-reduced-motion: reduce` sets `transition: none !important` on
  the sheet and handle (instant snap). Never global `touchmove`
  preventDefault, never global `touch-action: none` (only `.sheet-head`),
  pinch zoom still works.
- **No-JS fallback:** closed sheet is `visibility: hidden`; `:target` on
  `.stories-comments` overrides it to `visibility: visible` (focusable sheet)
  and hides the handle; the handle anchors to `#<prefix>story-chat-<slug>`
  and `.sheet-collapse` back to `#<prefix>story-photo-<slug>`; the comment
  form remains a normal POST. No `inert` attribute is server-rendered (JS
  sets it for the closed sheet), so the no-JS path stays usable.
- **Per-slide anchors and comment landing:** unique slide ids
  `<prefix>story-slide-<slug>`, plus `<prefix>story-photo-<slug>` on the
  card and `<prefix>story-chat-<slug>` on the sheet (live prefix `''`;
  preview prefixes keep ids unique). Carousel hash resolution maps any of
  the three to the owning slide; a `#story-chat-<slug>` landing selects the
  slide, opens the sheet and scrolls `.chat-scroll` to the newest message.
  The comment POST redirects to `storyChatExpandedHref`
  (`/stories?story=<story>&carousel=1#story-chat-<slug>`): JS updates
  `data-detent="comments"` and lands scrolled to newest while restoring the
  canonical slide hash; no-JS POST still records the comment and `:target`
  opens the sheet.
- **Icons** are inline SVG throughout (arrows, send, close, camera, chat
  bubble); DM Mono has no arrow glyphs, so no text arrow glyph is used.
- Preview screens: `/dev/stories?screen=mobile-expanded` (photo detent),
  `mobile-expanded-chat` (sheet open, 8 fixture messages with two
  same-author continuation groups), `mobile-expanded-empty-chat` (second
  slide, empty room) with the `[data-frame='mobile']` 390×844 pin.

### Desktop (1440×900)

```text
+----------------------------------------------------------------+
| chatmo*   • ACTIVE NOW          7 from your circle        (close) |
|                                                                |
|  (prev)           +--------+ +--------+                (next)  |
|                   | 360x560 | | 360x560 |  gap 32, y=144        |
|                   +--------+ +--------+                        |
|                          ● ○ ○                                 |
|        ( stories ( centre ) messages )                         |
+----------------------------------------------------------------+
```

- **Carousel: 360×560 cards, gap 32px, top y=144**, seven-card fixture cast
  (maya / theo / omar / jules / noor / ines / priya) with **the first card
  horizontally centered** at initial load (x=540..900 at 1440; following
  cards flow right: card 2 x=932..1292, card 3 x=1324… peeking at the right
  edge). Symmetric padding plus centered snapping (section 2) replace the
  earlier three-card group; same card treatment as mobile. The rail is the
  same scroll-snap component; arrows are glass circles with inline SVG
  chevrons (no font glyph) at the **48px viewport edges** (x=48..92 and
  x=1348..1392, y≈424), outside the centered card — plain links to the
  previous/next card's `#anchor` inside the scroll container, which browsers
  scroll natively. Hidden below the desktop breakpoint. A centered position
  indicator sits under the rail (y≈729).
- Dock identical to mobile: main-menu tab bar (`stories` | centre | `messages`)
  with D40 rem/fluid geometry, no hint copy; the centre is the camera on
  `/stories` (desktop opens the same two-row chooser, where either row opens
  the composer popup with the normal file selector) and the D43 compose pencil
  on the `/messages` inbox (native recipient popover, see
  [design/messages.md §10.2](design/messages.md#102-direct-messages-d39-116)).
- **Expanded desktop — continuous scroll-focus track (J11/D27), building on
  the v1.8 desktop v2 overlay (J5/D25), in J8's expanded carousel:** at
  ≥1024px (and the 1440×900 `[data-frame='desktop']` preview frame) the
  carousel is one centered horizontal scroll-snap track of real slides:
  `gap: size.carouselGapDesktop` 28px, symmetric
  `padding-inline`/`scroll-padding-inline` of
  `max(space-12 48px, (track width - slide width) / 2)`, and every slide
  `flex: 0 0 var(--expanded-slide-w); width: var(--expanded-slide-w)` with
  `--expanded-slide-w: min(size.cardExpandedTrackDesktopW 920px, track width -
  size.expandedTrackGutterDesktop 224px)` (container-query units on the local
  `expanded-viewport` carousel container; the `expanded` overlay container
  threshold is 720px so the 350px mobile preview frame stays mobile). The
  centered active card is **920×584 at x=260, y=112** at 1440×900 (800×584 at
  x=112 at 1024), 30px corners (`radius.cardDesktop`; desktop v2 cards use
  30px, mobile keeps 26px), **no drop shadow** (`box-shadow: none` on the
  expanded card, D25; rail cards keep `elevation.desktop.card`), full-bleed
  story image. The first slide centers at `scrollLeft = 0` and the last
  centers at the right end, so neighbors are real adjacent slides: at 1440 the
  28px-gap next/prev slide starts 232px into the right/left viewport edge; at
  1024 the next slide starts at x=940 (84px visible). No horizontal page
  overflow. At 1440×900 the top bar and `.expanded-carousel` share one grid
  cell so the card lands at y=112, the 920×64 comment bar sits at y=716
  (`size.commentBarDesktopGap` 20px) and `size.expandedDesktopBottom` 120px
  keeps the flow exactly 900px. At 1280×720 the layout keeps its 900px flow
  height and scrolls vertically natively (the comment bar stays reachable and
  focusable). Reference geometry above builds on the `expanded.html`/
  `styles.css` pair in `chatmo-design/design/exports/html/desktop-v2/` with
  the J11 track changes.
- **Scroll auto-focus (J11/D27):** the slide nearest the track center is
  `data-active="true"` / `.expanded-slide--active` (with
  `data-selected`/`.expanded-slide--selected` kept in sync by the script;
  without JS the server-selected slide and `:target` get the active CSS).
  The centered slide renders at `transform: scale(1); opacity: 1; filter: none`
  with ALT TEXT, comments panel and comment bar visible; inactive neighbor
  slides recede with `transform: scale(size.inactiveSlideScale 0.93)`,
  `opacity: size.inactiveSlideOpacity 0.62`,
  `filter: saturate(0.78) brightness(0.95)`, rising on hover to
  `scale(size.inactiveSlideHoverScale 0.95)` /
  `opacity(size.inactiveSlideHoverOpacity 0.84)` to signal click-to-focus.
  Inactive neighbors' chrome (`.stories-comments`, `.alt-block`,
  `.comment-bar`) fades to `opacity: 0;
  pointer-events: none` so they read as clean story cards showing the image
  and author plate; active chrome fades back in. Transitions use
  `motion.focusFade` 240ms ease and `motion.focusMove` 320ms
  `motion.easeOut`; `prefers-reduced-motion: reduce` removes scale/smooth
  motion while keeping the opacity/focus distinction.
- **Carousel-level arrows (J11/D27):** desktop prev/next are `<a>` anchors on
  `.expanded-carousel` (not per-slide), placed at the 24px viewport edges
  (`space-6`; left x=24..68, right x=1372..1416 at 1440 / 956..1000 at 1024),
  vertically centered on the 584px card (y=382..426; `z-index: 6`), 44px glass
  circles matching the rail style with `elevation.desktop.arrow`. They are
  clamped at both ends: first slide has prev `hidden`/`aria-disabled="true"`
  and next pointing at slide 2; last slide has next hidden/disabled and prev
  pointing at the previous slide; a single slide hides both. The script
  updates `href`, `aria-label` and hidden state as the centered slide changes.
- **Click-to-expand near-fullscreen (J11/D27):** clicking the centered
  desktop card (outside comments panel/comment bar/links/buttons/inputs) sets
  `data-fullscreen="true"` on `.expanded-carousel`: the carousel becomes a
  fixed viewport overlay with a subtle `color-mix(color-bg 76%, transparent)`
  + `glass.blur` backdrop; non-active slides and arrows hide; the active card
  grows to `min(size.cardFullscreenDesktopW 1320px, viewport - 2 * space-6)`
  wide (1320×780 at x=60/y=16 at 1440; 976×780 at x=24/y=16 at 1024, 30px
  corners, no shadow) and the matching-width comment bar remains directly
  below it inside the viewport (1320×64 at y=816 at 1440; 976×64 at y=816 at
  1024, bottom 880). A 44px glass collapse button (`aria-label="Exit
  fullscreen"`, `title="Exit fullscreen (Esc)"`) sits top-right. Clicking the
  card/backdrop again, clicking that button, or
  pressing Escape restores the track cleanly and returns focus sensibly; body
  scrolling is not locked and focus is not trapped. `?screen=desktop-expanded`
  opens on the track, never fullscreen.
- **Progressive-enhancement script (J11/D27):** one small self-contained
  vanilla TS module in `src/components/story-expanded-carousel.ts` (bundled
  by the component's `<script>` import, DOM contract documented in the module
  header; zero dependencies, no network, no secrets) centers the hash/selected
  slide on load, listens to
  rAF-throttled `scroll` + `scrollend` to focus the nearest slide and update
  arrows/hash (only on live `/stories`, never `/dev/stories`), steps with
  ArrowLeft/ArrowRight when focus is not in an input/textarea/select,
  intercepts clicks on an inactive desktop neighbor to prevent inner form/link
  actions and smoothly centers it, and toggles near-fullscreen. Everything
  works without it: native scroll-snap, fragment-anchor arrows, forms and CSS
  selected/`:target` highlighting.
  - **Top-left name plate:** 44px avatar (`size.nameplateAvatar`; proxied
    profile image when available, otherwise the rich deterministic placeholder chip)
    + 20px name (`sizeNameplate`) with small `@handle` when known at inset
    26px/22px (`size.nameplateInsetX/Y`)
    over the top gradient (`size.scrimTopH` 112px, `glass.scrim.top`
    `rgba(25,23,36,0.63)` solid to `size.scrimTopSolid` 60% = 67.2px, just
    past the 22+44 = 66px name plate), horizontally masked (`mask-image` +
    `-webkit-mask-image`) to `#000` through `size.scrimTopMaskSolid` 45% =
    414px at the 920px card width (360px at 800px) and `transparent` from
    `size.scrimTopMaskFade` 80% = 736px (640px at 800px): the scrim stays
    behind the name plate and the top-center/right image is clear.
  - **Top-right control:** expanded cards omit the rail's time pill
    (`size.timePillDesktopH/W` remains reserved for rail cards); the desktop
    top bar / fullscreen collapse owns the close affordance.
  - **Bottom-left description:** 2px rose vertical rule + 9px `ALT TEXT`
    eyebrow (`sizeEyebrow`) + two-line 13px description (`sizeDescription`,
    line-height 1.55) at left 30px / bottom 36px (`size.altTextLeft/Bottom`),
    box width 562px / text 520px (`size.altTextBoxW` / `size.altTextW`), over the bottom
    scrim (`size.scrimBottomH` 200px, `glass.scrim.bottom`
    `rgba(25,23,36,0.63)` solid from `size.scrimBottomSolid` 30% = 60px to the
    bottom), horizontally masked (`mask-image` + `-webkit-mask-image`) to
    `#000` through `size.scrimBottomMaskSolid` 62% = 570px at the 920px card
    width (496px at 800px) and `transparent` from `size.scrimBottomMaskFade`
    86% = 791px (688px at 800px): full alpha covers the worst-case ALT TEXT
    box (ends at 30+526 = 556px at 1440, 30+406 = 436px at 1024) and fades
    out toward the bottom-right comments panel (panel left edge at 576px at
    1440 / 456px at 1024), which keeps its own 0.72 fill.
    The description is the story's existing `story.text` (full text; the rail
    shows a one-line excerpt; mobile expanded keeps the caption in the author
    row) — no new payload/protocol field (owner-approved assumption,
    2026-12-22). Never truncate the expanded description with an ellipsis;
    wrap up to the payload's 200-grapheme limit. If `story.text` is empty the
    ALT TEXT section is omitted entirely. The box reserves the comments panel:
    `max-width: calc(100% - altTextLeft - space-5 - commentsW - commentsRight)`
    leaves a 20px gutter at every desktop card width (1024px viewport → 800px
    card, 406px box / 392px text, four wrapped lines inside the solid scrim;
    1440px viewport → 920px card, 526px box / 512px text); no overlap at
    1024–1440.
  - **Bottom-right compact story-chat panel (D25 echo, D18 room):** anchored
    inside the card at right 24px / bottom 20px (`size.commentsRight` /
    `size.commentsBottom`), 320px wide (`size.commentsW`), 20px corners
    (`radius.panel`), rounded `glass.scrim.panel` fill (`rgba(25,23,36,0.72)`
    — the existing 0.72 ink level) with fixed light `#FFFAF3` text throughout
    both themes (6.76:1 worst case over a pure white photo). The full-height
    right column and `scrim--right` are retired. The panel is the shared
    story-chat room (`StoriesComments`): header `story chat` (12px uppercase
    eyebrow with chat-bubble icon) + right `N messages` (singular `1
    message`), hairline, then a flat chronological list (oldest first) of
    comments as bubbles grouped by same author within 10 minutes (first row
    24px avatar (proxied profile image when available, rich deterministic placeholder chip
    otherwise) + 11.5px name + `@handle` when known + relative `<time>`;
    continuations compact with
    spacer, same transparent bubble/hairline outline), 11.5px text
    (`overflow-wrap: anywhere`), relative times (`now`, `2m`, `4m`, `9m`,
    `1h`, date fallback), transparent bubble fill +
    `glass.scrim.overlay.hairline` outline so fixed light text stays AA
    (6.76:1; no lighter fill or decorative fill dims the contrast). The
    panel is capped at `size.commentsPanelMaxH` 220px so the header + first
    comments are visible; the rest scrolls inside `.chat-scroll`
    (`overflow-y: auto`, `overscroll-behavior: contain`,
    `-webkit-overflow-scrolling: touch`, thin scrollbar), focusable via
    `tabindex="0"` with `aria-label="Messages"`; the panel itself has
    `overflow: hidden`. `role="log"` + `aria-relevant="additions"` on the
    list; empty rooms show the chat-bubble icon, `no messages yet` and
    `start the chat — say something nice.` (same for own stories); load
    errors keep the Alert. No typing/presence row is rendered (reference
    preview only; no presence backend). Desktop geometry, fullscreen,
    arrows/track/focus and the floating bar stay unchanged; mobile
    sheet/handle/close are `display: none` on desktop.
  - **Comment bar:** **920×64 at x=260, y=716** at 1440 (card bottom 696 +
    20px `size.commentBarDesktopGap`; **800×64 at x=112, y=716** at 1024;
    width fills the slide), glass pill with `elevation.desktop.dock`,
    48px inline SVG gradient send button (`size.sendButtonDesktop`,
    `elevation.desktop.send`), `write a message…` input at 14px desktop
    (16px stays mobile/touch), label `Write a message`, send aria
    `Send message`, native POST as mobile. The whole bar shows the 2px
    berry ring on `:focus-within`.
  - **Close (top bar) and collapse (fullscreen):** 36px visual close circle
    in a 44px padded hit box at the top bar's right end; desktop top bar uses
    the 56px horizontal gutter (`size.gutterDesktop`) and
    `elevation.desktop.close`, with 44px arrow hit targets
    (`elevation.desktop.arrow`) and the main-menu dock (`elevation.desktop.dock` /
    `camera`). In near-fullscreen the slide also shows a 44px glass collapse
    button (`aria-label="Exit fullscreen"`, `title="Exit fullscreen (Esc)"`)
    at the top-right. No new sign-out control: sign-out is reached
    via the profile button → `/profile` (D35).
  - **Overlay scrims and text meet WCAG AA** like mobile: the reference's
    low-alpha text/gradients (e.g. 55% eyebrow, 42% timestamp, faint scrims)
    were replaced with fixed light `palette.light.surface` `#FFFAF3` text over
    `glass.scrim.top/bottom` tokens (`rgba(25,23,36,0.63)`, the AA floor)
    held solid through each text region (vertically via
    `size.scrimTopSolid/BottomSolid` 60%/30%, horizontally masked behind the
    name plate / ALT TEXT via `size.scrimTopMaskSolid/Fade` 45%/80% and
    `size.scrimBottomMaskSolid/Fade` 62%/86% so the right side is clear except
    the panel) and the `glass.scrim.panel`
    comments-panel fill; worst-case ratios over a pure white photo are
    **4.92:1** (name plate) / **4.92:1** (ALT TEXT; the 4-line block starts
    66.6px into the 200px scrim at 1024, past the 60px hold) / **6.76:1**
    (comments panel), asserted with the gradient-zone, horizontal-mask and
    panel/ALT/nameplate budget geometry at 1024 and 1440 in
    `src/styles/tokens.unit.test.ts` and recorded in `docs/design/foundations.md`. The
    right-edge scrim and its tokens are removed (D25).
  - **Single responsive DOM per slide:** DOM order is story card (with the
    desktop `ALT TEXT` section labelled "Alt text") → chat sheet/comments
    section → comment bar (plus the hidden-until-fullscreen collapse button
    and mobile floating close); on mobile the sheet is an absolutely
    positioned detent and the bar floats above it, and on desktop the same
    comments section becomes the compact bottom-right chat panel. Each slide
    has its own form/ids (only the selected slide keeps `#comment-text`; the
    expanded carousel has one `#comment-text` and no duplicate ids; per-slide
    `#<prefix>story-photo-<slug>`/`#<prefix>story-chat-<slug>` anchors keep
    previews unique). Desktop overlay rules live in the `expanded` (720px)
    container query in `StoryCard`/`StoriesComments`/`CommentBar`/
    `StoryExpandedDesktop`, so the 390px preview frame renders mobile D18 on
    a desktop viewport too.
  - **Port constraints:** self-hosted fonts only (no Google Fonts link);
    `prefers-color-scheme` (no `?theme=` JS); inline SVG icons (the reference's
    `↑`/`×` text glyphs are not usable in DM Mono); real links/forms; keep
    the header/activity row and 1440×900 frame.

## 4. Native interaction rules (no JS; J11 progressive enhancement only)

1. The rail is an `overflow-x: auto` flex container with
   `scroll-snap-type: x proximity`, symmetric start/end padding and
   `scroll-padding-inline`; cards/items use `scroll-snap-align: center` so
   the first card starts centered. The expanded carousel is an
   `overflow-x: auto` list with `scroll-snap-type: x mandatory` and
   `scroll-snap-align: center`: mobile slides are full-width, while desktop
   slides are 920px (clamped `100% - 224px`) on one continuous centered row with
   symmetric padding and a 28px gap (J11/D27). Momentum scrolling and keyboard
   scrolling are the browser's; the expanded track is focusable
   (`tabindex="0"`).
2. Desktop arrows are `<a>` links whose targets are card/slide `id` anchors
   inside the scroll container; navigating an anchor scrolls the nearest
   scrollable ancestor — no JS. They are hidden below the desktop breakpoint
   (mobile swipes). Expanded arrows are carousel-level and clamped: hidden
   `aria-disabled` prev on the first slide, hidden next on the last; both share
   the rail's glass style and 44px hit target. With JS the script prevents the
   default anchor jump, smoothly centers the neighbor and re-points both arrows.
3. Indicator dots are decorative; the accessible position signal is the
   heading structure and the focused card anchor. Do not script dot syncing.
   The expanded carousel's small script syncs its own active slide, clamped
   arrows and live URL hash (progressive enhancement only; the fragment anchor
   and server-rendered selected slide remain authoritative without JS).
4. Every action is a link or a form POST: open story, close expanded view,
   switch main-menu tabs (`stories` / `messages` plain links, D40), open the
   `/stories` camera chooser popover (`take a photo` / `choose from gallery`
   vertically stacked centered icon buttons, native popover), open the `/messages` recipient popover (compose centre,
   native popover; rows are links to `/messages/<did>?compose=1`, D43),
   comment submit, story delete/expired retry. D41's Base
   `<ClientRouter />` (`prefetch: false`) swaps same-origin app links/forms
   client-side - no hand-rolled fetch/router and no UI framework; story and
   comment POST forms whose redirects carry fragments (and `/login`/`/logout`)
   carry `data-astro-reload` and stay full-document navigations. Without JS
   every control is a plain link/form. Click-to-expand
   near-fullscreen is additive: comments stay usable and the same links/forms
   work in both states.
5. `:target` may style the anchored card/slide on desktop and the mobile chat
   sheet; do not rely on it for state (server-rendered selected state and the
   URL fragment are authoritative). Without JS the server-rendered selected
   slide and `:target` get the active focus treatment via CSS, and
   `#story-chat-<slug>` opens the sheet / hides the handle via `:target`; with
   JS `data-enhanced="true"` switches the active state to the centered slide
   and `data-detent="comments"` + `inert` manage the sheet.
6. Scroll-snap is progressive: with `prefers-reduced-motion`, snap positions
   still apply instantly and the script uses `auto` instead of smooth scrolling;
   without snap support (ancient browsers) both carousels degrade to plain
   horizontal scrolling. Scroll auto-focus, arrow re-pointing and fullscreen
   are progressive enhancement only; without JS every slide renders its card
   and native chrome forms/links.
7. Selected-slide centering on load uses the canonical URL marker + fragment
   anchor (section 1); a clean `?story=` GET redirects once. Without JS the
   browser's fragment scroll centers the target; with JS the script also
   centers the hash/selected slide immediately (no vertical page jump) and
   `history.replaceState`s the hash only on live `/stories`, never
   `/dev/stories`.
8. Mobile expanded D18 gestures are progressive enhancement in the same
   inline script: horizontal story paging stays native at the photo detent;
   vertical drags (photo up, sheet header down, message list down at
   `scrollTop <= 0`) move the sheet, committing at 35% height or a
   ≥0.45px/ms flick, else snap back (no spring library, no haptics). While
   the sheet is open horizontal story scrolling is disabled (track/photo
   `touch-action: pan-y`, arrow keys ignored, peek tap inert) and the closed
   sheet is `inert`/not tabbable; focus moves handle → sheet collapse on open
   and back to the handle on collapse/Escape. No global `touchmove`
   preventDefault or global `touch-action: none`; only `.sheet-head` uses
   `touch-action: none`.
9. Posting a comment redirects to the per-story chat anchor
   (`/stories?story=<story>&carousel=1#story-chat-<slug>`): JS lands with the
   sheet open scrolled to the newest message (and updates the canonical hash
   to the slide anchor); without JS the POST still records the comment and
   `:target` opens the sheet. The floating comment bar stays above the sheet.
   Under D41 the comment/story POST forms carry `data-astro-reload` so the
   redirect's fragment survives as a full-document navigation.
10. **Swap-aware initialization (D41; D43):** page scripts initialize idempotently
    on `astro:page-load` (once-guards; single document/window listeners) -
    composer root/trigger binding by delegation or current-root lookup because
    the persisted dock keeps its hidden inputs/labels while each page has a
    new `.story-composer` root (D43 makes the chooser page-owned on `/stories`,
    so the inputs/labels travel with the page and the same delegation still
    resolves the current root); the expanded carousel keeps its per-root
    `data-enhanced` guard with one document `keydown` and window `resize`
    listener; the Base viewport sync runs again after swaps; the dock runtime
    syncs the active tab and the centre mode (`popovertarget`, `aria-label`,
    `data-centre-mode`) from `location.pathname` on `astro:after-swap` (so the
    incoming view-transition snapshot carries the new icon/tab) and
    `astro:page-load`, and closes any open page-owned dock popover on
    `astro:before-swap`. The router treats `<html>` attributes
    as replaced on swap and does not re-run already-executed scripts.

## 5. Component map (J3 kit + J4 wiring + J5 desktop v2; J6 cleanup; J8 carousel)

The stories kit exists in `src/components/` (11 components) and
`src/server/story-cards.ts`; `src/pages/dev/stories.astro` renders the
deterministic preview. `src/pages/stories.astro` is wired to these components
(J4), composes the expanded carousel with `StoryExpandedCarousel` (J8/J10) and
each slide with `StoryExpandedDesktop` (J5).
`StoryCard`, `StoryRail` and `StoryDock` replace the retired `StoryRing` /
`StoryViewer` components; J6 removed the legacy `PostCard`, `MemberList`,
`MemberRow`, `StoryRing`, `StoryViewer` and `StoryComments` components.
`EmptyState` remains for `/profile` (D35; formerly `/friends`). The profile hub
page (`src/pages/profile.astro`) is specified in `docs/design/profile.md` section 10
(D37: `profile-view.ts` view model + ProfileIdentity/ProfileFriendsIntro/
ProfileCircleLists/ProfileSettings components):
read-only identity header, the friends content (POST intents), Settings with
`Sign out` (POST `/logout`) and no dock (D35 link-mode dock retired by D40);
`src/pages/friends.astro` redirects to it.

| Path | Props | Responsibility |
|---|---|---|
| `src/pages/stories.astro` (J4/J5/J8/D32/D35/D37) | viewer did; `viewPromise: Promise<StoriesView>`; `now`; shell `closeHref`; composer popup state + validation `composeError`; generated/preserved `submissionId` | resolve session, parse the POST with `parseStoriesPostForm(form)`, redirect clean `?story=` GETs from the param shape, start the feed/comments/friends/profile reads without awaiting them in frontmatter, flush the shell (Base head, top bar count skeleton, `noscript`, `StoriesRailSkeleton`, dock, hidden composer), then switch on the streamed `view.kind` (`feed` rail / `expanded` carousel / `empty` / `no-mutuals` / `expired` / `error` alerts), stream the top-bar count and viewer profile, hide the skeleton with CSS `:has()`, preserve the D32 submission id and `?compose=1` no-JS fallback; expanded state renders `StoryExpandedCarousel` and a desktop grid cell for the top bar + carousel |
| `src/server/views/stories-view.ts` (D37 pure helper) | `StoriesView` union (`feed`/`expanded`/`empty`/`no-mutuals`/`expired`/`error`), `selectStories`, `storyKey`, `storiesTargetFromRequest`, `parseStoryTargetParam`, `buildStoriesView`, `parseStoriesPostForm` | pure explicit-`now` page view model carrying only each state's data + shell facts (`activeMutualCount`, fixed alert copy); composer/comment POST `ok`/`error` validation once (intent, D32 id, comment fields, first non-empty image, 10 MiB cap, JPEG/PNG/WebP magic bytes) with fixed `ERROR_COPY`; unit tests in `stories-view.unit.test.ts` |
| `src/components/StoriesRailSkeleton.astro` (D37) | none | shell-first rail placeholder using the existing mobile 306×480 / desktop 360×560 token sizes, surface/hairline/radius tokens and `elevation-dock`/`elevation-desktop-card`, `role="status"` + visually-hidden loading copy; hidden by the page's `:has()` rule once streamed content is present |
| `src/pages/dev/stories.astro` | `?screen=<key>`; fixed `NOW`, fixture cast/scenes (maya/theo/omar/jules/noor/ines/priya, 7 mutuals; own optional) | deterministic 390/1440 frames + state gallery; `mobile-expanded`, `mobile-expanded-chat`, `mobile-expanded-empty-chat`, `desktop-expanded` and `desktop-expanded-empty` render the shared `StoryExpandedCarousel` (maya first with 8 fixture comments including two same-author continuation groups, ALT text, prefixed unique ids) and the D18 photo detent / 72% chat sheet / desktop echo, solo mobile keeps its 390px pin; D35 adds `mobile-composer` and `desktop-composer` popup frames plus state-gallery cards for popup preview, validation error and desktop file selector; D40 implementation slice updates the previews/frames for the main-menu tab bar (stories/messages active), the open camera chooser popover and the `/messages` inbox dock (plus `/dev/messages`), and refreshes baselines; both themes via `colorScheme` |
| `src/components/AppTopBar.astro` (D41 S3) | `variant?: 'stories' \| 'messages' \| 'profile'`, `viewer?: { did: string; profile?: PublicProfile \| null }`, `viewerDid?: string`, `viewerProfile?: Promise<PublicProfile \| null>`, `current?: boolean`, `wordmarkHref?: string` (default `/stories`) | shared persisted top bar: wordmark (`chatmo` + two-sparkle group), D35 `ProfileButton` (`current` → `aria-current="page"`), `transition:persist="topbar"`, per-page metric variants, `__chatmoTopbarRuntime` re-syncs variant classes + `aria-current` from `location.pathname` on initial load/`astro:page-load` (`/dev/*` server markup); used by `StoriesTopBar`, `/messages` inbox and `/profile` |
| `src/components/StoriesTopBar.astro` | `activeCount: number \| null`, `closeHref?: string`, `wordmarkHref?: string` (default `/stories`), `viewer?: { did: string; profile?: PublicProfile \| null }`, `viewerDid?`, `viewerProfile?: Promise<PublicProfile \| null>` | stories-owned `.topbar` wrapper with `AppTopBar variant="stories"` + page-owned `ACTIVE NOW` row; D37 `activeCount={null}` pending hairline bar (hidden via `:has()`); expanded (`closeHref`) keeps its own close-link bar with no persist key; desktop 56px gutter and `elevation.desktop.close` |
| `src/components/ProfileButton.astro` (D35) | `viewer: { did, profile? }`, `current?: boolean`, `class?: string` | top-bar profile link: `href="/profile"`, `aria-label="Your profile"`, optional `aria-current="page"` (synced on `astro:page-load` when the D41 shared top bar persists across pages); 32px avatar circle (`size.profileAvatar`) from proxied `/avatar/<did>` with deterministic rich placeholder-chip fallback (`profileInitial`/`avatarTint`), framed by `<SparkleGroup variant="empty" framed>` (3 decorative sparkles: 16/9/6px, `--size-profile-sparkle-*`), 44px hit target, `:active` 0.94; no script, no text label |
| `src/components/StoryRail.astro` | `items: StoryCardItem[]`, `now: TimeInput`, `hrefFor?: (item) => string`, `imageFor?: (item) => {src, alt?}`, `activeIndex?: number` (default 0), `idPrefix?: string` | centered scroll-snap track (symmetric `--rail-pad`, centered items/cards), card anchors, inline-SVG prev/next arrows at the 48px viewport edges (desktop shadow token); default card links use the canonical expanded URL; no `desktop` prop — CSS breakpoint only |
| `src/components/StoryExpandedCarousel.astro` (J8/J11/D18) | `slides: ExpandedCarouselSlide[]` (`story`, `own?`, `comments?`, `commentErrors?`, `imageSrc?`, `imageAlt?`), `now: TimeInput`, `selectedIndex?: number` (default 0), `idPrefix?: string`, `commentInputId?` (`comment-text`), `commentsHeadingId?` (`comments-heading`), `closeHref?` (`/stories`), `initialDetent?: 'photo' \| 'comments'` (default `photo`) | browser-native expanded carousel: labelled region (`Expanded stories`) + focusable `x mandatory` track; one slide per active story with `id="<prefix>story-slide-<slug>"`, per-slide photo/chat anchors, `aria-roledescription="slide"` and `Story N of M: <author>` label; mobile slides are full-width, desktop slides are continuous `min(920px, 100% - 224px)` cards with 28px gap and symmetric padding; scroll auto-focus (`data-active`/`data-selected`, active chrome vs recessed neighbors), carousel-level clamped `a.expanded-arrow--prev/next` anchors (24px viewport edges, hidden/`aria-disabled` at ends), click inactive neighbor to center, click active card to near-fullscreen (`data-fullscreen`, matching-width comment bar visible, 44px `Exit fullscreen` collapse button, Escape/backdrop/collapse restore); its `<script>` imports the sibling progressive-enhancement TS module `src/components/story-expanded-carousel.ts` (no deps/network, live `/stories` hash only; D41 initializes it idempotently on `astro:page-load` and the comment form carries `data-astro-reload`) that resolves all three anchor kinds, manages the D18 sheet detent/inert/focus/gestures and posts-landing; composes `StoryExpandedDesktop` per slide with unique input/heading/photo/chat ids; no `.expanded-peeks` |
| `src/components/story-expanded-carousel.ts` (D37 extracted module) | `initStoryExpandedCarousels(root?)`, `resolveInitialSlide`, `settleDetent`, `progressForDetent`, `axisLock`, `arrowStatesAt`, `resolveDesktopLayout`, `isLiveStoriesPath`, `clampIndex`, `clampProgress` + D18 constants | documented DOM contract (`.expanded-carousel`, `.expanded-track`/`.expanded-slide`, arrows/collapse, `.expanded-inner`/`.stories-comments` sheet) and the behavior extracted from the former inline script; D41 runs init from `astro:page-load` with a per-root `data-enhanced` guard and single document `keydown`/window `resize` listeners (no duplicate per-root hooks); pure helpers unit-tested in `story-expanded-carousel.unit.test.ts` (axis lock/snap/flick math, hash/comment-landing target resolution, clamped arrows, no-framework/no-haptics contract) |
| `src/components/StoryCard.astro` | `story: StoryItem`, `variant?: 'rail' \| 'expanded'`, `own?: boolean`, `now: TimeInput`, `href?: string`, `imageSrc?`, `imageAlt?`, `id?: string` | 306×480 / 350×624 rail-mobile, 360×560 rail-desktop cards and the desktop expanded card filling its track slide (920×584 at 1440, 800×584 at 1024 across `expanded` ≥720px container): image, author row, scrim, anchor `id` (rail cards also carry the top-right time pill; expanded cards omit it); desktop v2 cards use 30px radius, rail cards keep the lighter `elevation.desktop.card` (`0 6px 16px`, D26) while the expanded card is `box-shadow: none` (D25); the card scrim is 32% of the card height with 63% ink (`glass.scrim.card`, solid through its lower 60%, D26); the expanded variant carries the desktop v2 name plate, top/bottom scrims (112px solid 60% / 200px solid 30%, `rgba(25,23,36,0.63)`, horizontally masked behind the name plate / ALT TEXT at 45%→80% / 62%→86% with the right side clear, no right scrim, D25/D26) and `ALT TEXT` section whose max-width reserves the bottom-right comments panel (all inside the `expanded` container query; hidden on mobile), while mobile keeps the top-left 36px author row and bottom post caption; composed by `StoryExpandedDesktop` |
| `src/components/StoryExpandedDesktop.astro` (J5/D18) | `story: StoryItem`, `comments: StoryCommentItem[]`, `commentErrors?: ListError[]`, `now: TimeInput`, `commentAction: string`, `storyUri?`, `storyCid?`, `ownStory?: boolean`, `imageSrc?`, `imageAlt?`, `commentInputId?` (`comment-text`), `commentsHeadingId?` (`comments-heading`), `photoAnchorId?`, `chatAnchorId?`, `closeHref?`, `initialDetent?: 'photo' \| 'comments'` | responsive expanded composition with one DOM: `StoryCard variant="expanded"` + floating close pill + `StoriesComments` + `CommentBar`, wrapped in `.expanded-stage` (size container `expanded-mobile`; D18 `.expanded-inner` with detent vars and `data-detent`/`data-dragging`); mobile D18 = 374×828 photo at (8,8) over hidden top bar, floating × pill (expanded cards omit the time pill), top-left author row centered on the close, bottom post caption at 154px, chat handle, floating 350×64 bar, 72% chat sheet (390×608 at y=236; 28% peek) with `.chat-scroll` inner scroll; desktop `@container expanded (min-width: 720px)` = unchanged D25/D27 overlay (920×584/800×584, fullscreen 1320×780/976×780, ALT TEXT, compact 320×220 story-chat panel right-24/bottom-20, matching bar y=716) |
| `src/components/StoryIndicator.astro` | `count: number`, `active: number` | rose pill + muted dots row (decorative, clamped `active`, `role="img"` label) |
| `src/components/StoryDock.astro` | `idPrefix?: string`, `formId?: string` (default `<prefix>story-composer-form`), `composerId?: string` (default `<prefix>story-composer`), `active?: 'stories' \| 'messages'`, `chooserOpen?: boolean`, `recipients?: ComposeRecipientsView \| Promise<ComposeRecipientsView>`, `composeOpen?: boolean` | main-menu tab bar on `/stories` and the `/messages` inbox only (D40/D43; no dock on `/profile`, message threads or expanded stories): `<nav>` glass pill with `stories` link → `/stories`, centre action, `messages` link → `/messages`; active link gets `aria-current="page"`, `color.text` label and a centered `0.25rem` berry dot, inactive label `color.muted`; rem geometry (label `0.875rem`, pill `4rem` high, radius `2rem`, centre button `3.5rem`, dot `0.25rem`), width `min(15.5rem, calc(100vw - 2rem))`, grid `1fr auto 1fr`. D43: centre is the camera button on `/stories` (native `popover`/`popovertarget` trigger; CSS chooser pill with two centered `<label>` icon buttons (visually hidden names) wrapping hidden file inputs `name="image"`/`form` linked to the composer: `take a photo` with `accept="image/*"` + `capture="environment"`, `choose from gallery` with `accept="image/jpeg,image/png,image/webp"` and no capture; desktop opens the normal file dialog) and a foam → iris pencil compose button on the inbox (`New message`, native recipient popover with verified-mutual rows - threads first by recent activity then remaining mutuals by name - linking to `/messages/<did>?compose=1`; no-mutuals copy + `invite friends` → `/profile`; no search v1; capped card with inner scroll). Only `<nav class="dock">` carries `transition:persist="dock"`; the `.story-dock` wrapper and the `[data-dock-popover]` popovers are page-owned siblings outside it, so contents stay fresh per render; `view-transition-name: dock` on the pill and `dock-centre-icon` on the camera/pencil icon group (toggled by `data-centre-mode`); the dock runtime syncs tabs + centre mode (`popovertarget`, `aria-label`, mode) from `location.pathname` on initial load/`astro:after-swap`/`astro:page-load` and closes open dock popovers on `astro:before-swap` (`/dev/*` keeps server markup); no hint copy, no `friends`/`gallery` labels; desktop v2 dock/camera shadows, mobile keeps dock/glow; one hidden `.dock-file-input` rule and the global `.visually-hidden` utility (#106); D43 retires the `/messages` inbox static `StoryComposer` root and camera chooser |
| `src/components/StoryComposer.astro` | `id?: string` (`story-composer`), `formId?: string` (`story-composer-form`), `action?: string`, `cancelHref?: string` (default `/stories`), `headingId?`, `imageId?` (`story-image`), `captionId?` (`story-caption`), `submissionId?: string`, `open?: boolean`, `error?: string`, `previewSrc?: string`, `previewAlt?`, `captionValue?: string` | D35 in-page composer popup over `/stories` (`role="dialog"`, `aria-modal="true"`, `data-open="true"` grid overlay with `glass.scrim.card` scrim and 350px surface panel, 26px mobile / 30px desktop corners, inner `.composer-scroll`): 4:3 object-URL preview, desktop file selector, optional caption (200 maxlength, 16px mobile/touch floor), hidden D32 submission id, `Post story` / `Cancel`; progressive inline script opens from chooser/file changes, closes on Cancel/Escape/backdrop, clears previews, and on fine-pointer desktops opens the popup and clicks the popup's normal file selector (D40 chooser feeds the same inputs); validation errors render inside the open popup as `role="alert"`; submit lock (`data-submitting`, `aria-busy`, disabled `Post story` while pending) and bfcache reset; JPEG/PNG/WebP only; D41 initializes its script idempotently on `astro:page-load` (delegation/current-root lookup; D43 keeps the chooser page-owned on `/stories`, so its inputs/labels travel with the page) and the form carries `data-astro-reload` |
| `src/components/CommentBar.astro` | `action: string`, `storyUri?: string`, `storyCid?: string`, `inputId?: string` | 350 mobile / slide-width desktop (920×64 at 1440, 800×64 at 1024; 1320×64 fullscreen) glass bar, 16px mobile/touch input + 14px desktop, 44/48px inline-SVG send, desktop dock/send shadows, whole-bar `:focus-within` ring; copy `Write a message` label, `write a message…` placeholder, `Send message` send aria, same fields/routes |
| `src/components/StoriesComments.astro` | `comments: StoryCommentItem[]`, `errors?: ListError[]`, `empty?: boolean`, `headingId?: string`, `overlay?: boolean`, `now?: TimeInput`, `chatAnchorId?`, `photoAnchorId?` | shared story-chat room: mobile D18 bottom sheet (26px top corners, surface fill, `elevation.sheet`, translated 100%/visibility hidden when closed, `:target`/data-detent opens, `.sheet-head` drag header with grip + chat icon + uppercase `story chat` + `N messages` + 44px collapse anchor, `.chat-scroll` as the only scroll region with 106px bottom padding, focusable `tabindex="0"`/`aria-label="Messages"`); `overlay` variant is the desktop 320px bottom-right panel inside the `expanded` container query (20px corners, `glass.scrim.panel`, capped 220px, inner `.chat-scroll`, no mobile header controls); both render the `role="log" aria-relevant="additions"` list grouped by same author within 10 min into first-row bubbles (avatar image or rich deterministic placeholder) + continuation bubbles, `<time>` relative labels, transparent desktop bubbles + hairline outline for AA, empty copy `no messages yet` / `start the chat — say something nice.`, and `Alert` on load errors |
| `src/server/story-chat.ts` (D18 helper) | `STORY_CHAT_GROUP_WINDOW_MS`, `STORY_CHAT_COPY`, `sortStoryComments`, `storyChatRows(comments, now)`, `storyChatCount`, `storyChatHandleLabel`, `storyChatHandleAriaLabel`, `chatRelativeTime`, `chatDisplayName` | pure story-chat grouping/formatting: deterministic order, 10-minute same-author grouping (`groupStart`/`continuation`), message count/copy/handle labels, relative times and display-name/DID fallback shared by mobile sheet and desktop panel |
| `shared/story-submission.ts` (D32 helper, re-exported by `src/server/story-submission.ts`) | `newStorySubmissionId(nowMs?, clockId?)`, `isStorySubmissionId(value)` | TID-shaped (13 base32 chars) per-composer submission ids used as explicit own-story rkeys and validated idempotency keys; monotonic microsecond timestamp + clock id |
| `src/server/story-cards.ts` (pure helper) | `groupStoryCards(feed, now, options?)`, `storySlides(cards)`, `adjacentStorySlide(index, count, delta)`, `storyExpandedHref(repo, rkey, prefix?)`, `storyChatExpandedHref(repo, rkey, prefix?)`, `storySlideSlug`, `storySlideAnchorId(repo, rkey, prefix?)`, `storyPhotoAnchorId`, `storyChatAnchorId`, `timeLeftLabel(expiresAt, now)`, `isStoryActive`, `storyCardAnchorId`, `avatarToneFor(repo)`, `storyInitial(source)`, `STORY_URGENT_THRESHOLD_MS`, `STORY_CAROUSEL_PARAM/VALUE` | `StoryCardItem[]` (own first, mutuals newest active first), `activeMutualCount`, flattening to one slide per active story in rail order, clamped adjacent-slide helper, unique HTML-safe slide/photo/chat slugs/anchors, canonical expanded URL and D18 comment-landing chat-anchor URL, compact `TimeLeftInfo {label, urgent, expired}` (`3h`/`1h`/`<1h`/`expired`) shared everywhere; deterministic pastel avatar tone/initial helpers shared by card and chat |
| `src/components/StoriesEmptyState.astro` | `title: string`, `body: string`, `ctaLabel?: string`, `ctaHref?: string`, `variant?: 'empty' \| 'no-mutuals' \| 'expired'`, `headingId?: string` | empty / no-mutuals / expired bodies with optional CTA |
| `src/components/Alert.astro` | `message: string` | `role="alert"` banner, danger tokens |

Desktop/mobile layout is CSS (one breakpoint at 1024px; the expanded
composition uses a slide-width `expanded` container query ≥720px so preview
frames pin independently), not duplicate components or controls. The e2e
specs cover eleven behavior flows plus the centered rail and expanded
carousel clamping (selectors `.story-card--expanded` and `.stories-comments`
are scoped to `.expanded-slide--selected` / the active slide;
`.comment-row`/`.comment-name` and a single `#comment-text` on the selected
slide still work); the J11 test covers the desktop continuous track (no
`.expanded-peeks`/`.expanded-peek`, 920×584 centered card at x=260/y=112,
real neighboring slides at the edges, active vs inactive focus/computed opacity
and scale, faded neighbor chrome, carousel-level clamped arrows, neighbor
click + native scroll + keyboard focus, live URL hash sync, near-fullscreen
geometry with visible comment bar, Escape and collapse-button restore, no
overflow, no duplicate ids) and the lighter rail shadow. D18 adds the mobile
photo-detent matrix (390×844, 375×667, 360×640, 320×568, 844×390, 412×732,
390×500 short), 72% sheet geometry/chat-scroll heights, axis-lock/threshold/
flick/touch gestures with no haptics, closed-sheet inert/tab skip, focus and
Escape flow, no-JS `:target` open/collapse/POST fallback, comment-post landing
at the newest message, empty rooms, own-story chat, and the desktop echo
panel + AA (6.76:1) checks. Screenshot baselines live in
`e2e/__screenshots__/` and are regenerated only by the Linux CI screenshots
job when geometry changes (`mobile-expanded`, `mobile-expanded-chat` light/
dark, desktop and empty variants; D35's 224×64 dock changed the visible dock
in `stories-mobile-rail-light/dark`, `stories-mobile-empty-light/dark` and
`stories-desktop-carousel-light/dark`, and the D35 top-bar profile button
(#101) replaced the decorative sparkle cluster on the right of the normal top
bar in those same six frames; D40's main-menu tab bar, chooser, rem/fluid
geometry and no-hint copy change those dock frames again and add `/messages`
inbox dock frames — the implementation slice refreshes baselines from CI).

## 6. States, in detail

- **Empty (mutuals exist, nobody active):** calm card in the rail area —
  `Nothing in the circle right now`, one line inviting the first share, camera
  CTA (dock stays). Never blank.
- **No mutuals:** `Your circle is empty` + invite CTA linking `/profile` (D35).
- **Loading/pending:** cold loads are SSR-complete with the shell streaming
  first (no spinners); under D41 client-side navigations buffer the streamed
  response and keep the old screen visible until it completes (skeleton only
  on hard loads; an explicit pending affordance is S4 polish). Form
  submissions rely on the same swap (or native browser progress on
  `data-astro-reload` forms), with `disabled` + `aria-busy` on the submitting
  button in the re-rendered response if it fails.
- **Expired story:** `?story=` target with `expiresAt <= now` or missing →
  `This story has expired` card + `Back to the circle` link to `/stories`.
  Comments of expired stories are never rendered (D18).
- **Error/permission:** space read failure on one mutual's repo does not fail
  the page (D15 list contracts, per-repo errors skipped); a failed comment
  write or a total rail failure renders the danger `role="alert"` banner with
  a retry link. A friend without space-enabled PDS surfaces their accept-time
  error only in `/profile` (D18/D35), never here.
- **Own story:** first rail card as `your story`; its expanded slide uses the
  same D18 photo/chat room, handle, sheet, bubbles, empty copy and enabled
  comment bar as every other slide (floating 350×64 on mobile / slide-width
  ×64 desktop, e.g. 920×64 at 1440). The author can comment on their own
  story: the comment record lives in the author's repo in their own space and
  expires with the story, and it appears to the author and mutuals alongside
  friends' comments (D30). No own-story note/disabled copy is rendered. Own
  story expiry timing is identical to any story (24h).
- **Composer popup (D35, D40):** after a photo is captured or picked through
  the camera chooser (`take a photo` / `choose from gallery`; desktop opens
  the normal file dialog from either row)
  an in-page composer popup opens over `/stories`: image preview, optional
  caption (200 graphemes/2000 bytes), `Post story` primary + `Cancel` back to
  the rail. Server file rules unchanged (JPEG/PNG/WebP magic bytes, 10 MiB per
  D14); the camera input uses `image/*` + `capture` for direct capture while
  the gallery input keeps the explicit JPEG/PNG/WebP list for HEIC transcode;
  image-only, video capture is out (owner, 2026-12-21). The
  separate `?compose=1` composer page is retired; the empty state's
  `/stories?compose=1` CTA renders the same popup open server-side
  (`data-open="true"`), while opening it from the dock is JS-backed (D47; no
  `<noscript>` fallback). A validation error re-renders the popup open with
  the `role="alert"` error copy inside it (and the posted D32 submission id
  preserved) so the user can pick another file.
- **Submission id and submit lock (D32):** the live composer includes a hidden
  13-character TID-shaped `submissionId` generated per render; `Post story`
  locks on first submit (`data-submitting`, `aria-busy`, disabled button,
  repeated submit events prevented; bfcache `pageshow` resets). The server uses
  a valid id as the story rkey and returns the existing story on retry or a
  concurrent `RecordAlreadyExists`; a failed POST re-renders the composer
  keeping the posted valid id. Missing/invalid ids fall back to a
  server-generated TID (progressive enhancement; no-JS duplicate POSTs with
  the same hidden id stay idempotent).
- **Comments list (D18 story chat):** every slide loads its comments
  server-side; a per-slide load failure shows the existing `Alert` inside the
  shared chat room (`Some messages could not be loaded.`). The same
  `StoriesComments` chat room renders as the mobile 72% bottom sheet and the
  desktop compact bottom-right panel: `story chat` header + `N messages`
  (`1 message` singular), 10-minute same-author grouping into first-row
  bubbles (28px mobile / 24px desktop avatar chip or proxied `/avatar/<did>`
  image, name from profile displayName, `@handle`, or shortened DID with a
  secondary `@handle` when a display name is shown, relative `<time>`) and
  compact continuation bubbles, text wrapping (`overflow-wrap: anywhere`), flat
  chronological order sorted by createdAt/repo/rkey (oldest first), payload
  decoded 300 graphemes max. Mobile bubbles are surface-tinted hairline
  bubbles in the scrollable `.chat-scroll` (client 542 at 390×844, 106px
  bottom padding clearing the floating bar); desktop bubbles stay transparent
  with a hairline outline so fixed light `#FFFAF3` text keeps 6.76:1 over the
  72% ink panel on worst-case white; the panel is capped at 220px with inner
  scroll (focusable `tabindex="0"`, `aria-label="Messages"`). Empty rooms show
  the chat-bubble icon, `no messages yet` and `start the chat — say something
  nice.` on both shells; no typing/presence row is rendered. The expanded card
  itself has no drop shadow (D25).
- **Focus/active states:** 2px berry focus ring on every control; pressed
  dock tabs/camera darken 150ms (main-menu active tab: `color.text` label +
  `0.25rem` berry dot + `aria-current="page"`); expanded close and arrows match the glass hover
  treatment (the close focus ring draws around its padded 44×44px hit box).
  On desktop the active centered slide is full opacity/scale/chrome while
  unfocused neighbors recede and fade their chrome (J11/D27); the
  near-fullscreen collapse button sits top-right with a 44px hit target.
  The comment bar draws a single ring around the whole bar on `:focus-within`
  (the inner input has no second ring); the comments panel (desktop overlay
  and mobile capped list) shows the ring around the focusable scroll region.
  All visible, never colour-only.
  `prefers-reduced-motion` collapses transitions (global rule) and the
  expanded script uses instant scroll positioning.

## 7. Explicit deferrals (owner, 2026-12-21/22)

- **Unread dot** — the v1.4 dot design exists but its data does not (no
  seen/unread state utility); the card ships without it. Low-priority future
  work along with any seen/unread utility.
- **Manual theme toggle** — `prefers-color-scheme` only.
- **Video capture** — image stories only (JPEG/PNG/WebP).
- **Indicator dot scroll-sync and rail drag polish** — indicator dots stay
  decorative (no dot syncing, no rail JS). J11/D27 adds one small
  progressive-enhancement script for the expanded desktop carousel only
  (scroll-focus active slide, clamped arrow re-pointing, live `/stories` hash
  and near-fullscreen); anything else requiring JS waits for an explicit
  decision (D41 is that decision for the Base ClientRouter, persisted dock
  active sync, swap-aware script re-init and inner-scroll memory only).
- **Retiring old surfaces** — J6 removed `/feed`, `/post`, `/members`,
  `PostCard`, `MemberList`, `MemberRow` and the old story-ring UI
  (`StoryRing`, `StoryViewer`, `StoryComments`); server legacy modules and
  tests remain.

## 8. Mobile-native app shell (viewport, safe areas, overscroll)

Slice 1 (#81, design D16/D17) puts `/stories` inside the shared fixed
`.app-shell` (see `docs/design/mobile-shell.md` section 12); slice 2 (#82) adds the fluid
rail, safe-area dock and inner scrollers, slice 3 (#83) adds the expanded
story scrollport and sticky bar, and slice 5 (#85) completes the touch,
keyboard and selection polish (section 12.4).

- `src/layouts/Base.astro` serves the edge-to-edge viewport meta
  (`viewport-fit=cover, interactive-widget=resizes-visual`; zoom enabled),
  the light/dark `theme-color` metas, the inline `visualViewport` sync
  script (`--app-height`, `--app-offset-top`, skipped while scale !== 1; D41
  re-runs it on `astro:page-load` after swaps) and the D41
  `<ClientRouter />` (`prefetch: false`).
- `src/styles/global.css` locks `html`/`body` (`block-size: 100%`,
  `overflow: hidden`, `overscroll-behavior: none`,
  `background: var(--color-bg)`) and defines `--safe-*`, `--app-height`
  (`100dvh` fallback) and `.app-shell` (fixed, flex column, safe inline
  padding).
- `.stories-screen` is the fixed shell flex column for `/stories` (rail,
  empty, expired, composer and expanded). It is no longer a whole-screen
  scroller; the top bar is `flex: none` with safe-area top padding, alerts are
  `flex: none`, and the dock footer carries safe-area bottom padding.
- **Rail (slice 2):** `.rail-body` is the size container
  (`flex: 0 1 512px; container-type: size; container-name: rail`), and the
  rail/indicator share
  `--rail-card-w: min(306px, calc(100cqw - 2 * var(--space-5)), calc((100cqh - 32px) * 306 / 480))`.
  The card keeps `aspect-ratio: 306 / 480` with `height: auto`; the track
  fills the height, centers cards, contains horizontal overscroll, and card/
  rail chrome is `user-select: none`. At 390×844 the card is still 306×480 at
  x=42, y=114 with the next card peeking 30px; it scales continuously to
  247×387 at 375×667, 230×360 at 360×640 and 184×288 at 320×568. The
  indicator reuses the same variable so it stays aligned with the card's left
  edge.
- **Inner scrollers (slice 2):** `.stories-empty-wrap` and the composer
  popup's `.composer-scroll` (StoryComposer) own vertical scroll
  (`min-height: 0; overflow-y: auto; overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch`) with safe-area bottom padding; the D35
  popup overlay itself fills the locked shell and never scrolls the document.
  At `max-height: 559px` (landscape/small windows) the shell stays locked and
  `.rail-body` scrolls inside it at the 153×240 card floor; this is the only
  rail breakpoint and it is a documented overflow fallback.
- The approved 390×844 geometry, the 1440×900 desktop layout (rail body
  resets to normal flow at ≥1024px) and the existing visual structure are
  unchanged.
- **Expanded story (slice 3, #83):** at mobile/presentation widths
  (`.expanded-carousel` `expanded-viewport` container ≤1023px) the
  carousel/track/slides fill the shell row below the top bar, `.expanded-stage`
  is a size container, `.expanded-inner` scrolls vertically with safe-area
  padding/scroll-padding and `overscroll-behavior: contain`, the height-aware
  card uses the fluid `--expanded-card-w` formula (240px floor, 350px cap,
  350:624 aspect ratio) and the comment bar is a sticky
  footer (`position: sticky; bottom: 0; width: min(350px, 100%)`). The old
  mobile `scroll-margin-top: 100vh` workaround is removed and
  `overscroll-behavior-x: contain` sits on the expanded track. The desktop v2
  expanded overlay at 1024px+ (its `@container expanded (min-width: 720px)`
  rules, track/JS and 1440×900 geometry) is unchanged.
- Expanded checks: `e2e/07-stories-expanded-mobile.spec.ts` covers the mobile expanded inner
  scrollport/sticky bar at 390×844, 375×667, 360×640, 320×568, landscape
  844×390 and a shorter keyboard-open viewport, plus own-story comment bar/long
  caption, zero/many comments and no document scroll; the desktop expanded
  checks and screenshot geometry are unchanged.
- **Profile hub (formerly friends), login and errors (slice 4, #84):**
  `/profile` (formerly `/friends`) and `/` use `.page` as the flex inner scroll
  row with safe-area padding (D35 adds the identity header and Settings section
  inside the same scroller; `/friends` redirects to `/profile`), and
  `ErrorScreen` makes `.error-stage` the inner scroller (see `docs/design/mobile-shell.md`
  section 12); input keyboard hints are added. The D35 profile dock (a shell
  footer row with safe-area bottom padding) is retired by D40 — `/profile`
  renders no dock.
- **Touch, keyboard and selection polish (slice 5, #85):**
  `touch-action: manipulation` on controls (never `none` on the page) with
  unconditional pressed states and the visible `:focus-visible` ring kept;
  hover-only visuals sit behind `@media (hover: hover) and (pointer: fine)`;
  `user-select: none` only on chrome/cards while comments, captions/alt text,
  error copy and inputs stay selectable; 16px touch inputs and reduced-motion
  rules are unchanged; horizontal tracks contain x-overscroll and inner
  scrollers keep `overscroll-behavior: contain` plus `scroll-padding`;
  composer caption hints are `enterkeyhint="done"`, `autocapitalize="sentences"`,
  `autocomplete="off"`; mobile width fallbacks use `100%` instead of `100vw`.
  Breakpoints remain structural (1024/1100) plus the documented 559px
  short-height fallback — no per-viewport shape tables. Verification matrix,
  breakpoint audit and real-device caveats are in
  [plan/2026-12-24-mobile-polish-verification.md](../plan/2026-12-24-mobile-polish-verification.md).
