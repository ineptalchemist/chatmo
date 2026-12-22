# Design: Stories Screen

Status: settled

The implementable spec for the stories screen: the rail, expanded story
views and bottom dock. Target: **v1.7 mobile + v1.8 desktop v2** (owner,
2026-12-22). Visual tokens are [`design/tokens.json`](../design/tokens.json)
and [`design.md`](design.md); this page fixes geometry, states, routes, and
the component kit for J3 (components/preview), J4 (comments/composer wiring
and mobile) and J5 (desktop v2 overlay + polish). Geometry comes from the
approved yapchat-design v1.5/v1.6/v1.7 mobile exports and v1.8 desktop
(`design/versions/v1.8/`, page `07 Desktop v2`; its hand-authored HTML/CSS
reference lives at `design/exports/html/desktop-v2/` in that repo — read-only
handoff, not copied raw).

The stories kit exists in `src/components/` (11 components) plus the pure
story-card helpers in `src/server/story-cards.ts`, with a deterministic
preview at `/dev/stories` (fixed `NOW`, local fixture scenes,
`?screen=<key>` frames). The `/stories` route renders the rail-first layout
through these components (J4: rail, expanded story + comments, composer,
empty/expired states); J5 adds the v1.8 desktop v2 expanded composition:
`StoryExpandedDesktop` renders one responsive DOM that switches at 1024px via
a CSS container query (`@container expanded (min-width: 1024px)`) — mobile
keeps v1.7, desktop gets the 1000×640 overlay with ALT TEXT and the compact
bottom-right comments panel (both also deterministically previewed at
1440×900). J8 makes
the expanded view a browser-native scroll-snap carousel over all active
stories (`StoryExpandedCarousel`, one slide per story, D24) and centers the
first item of both the rail and expanded carousels at initial load.
D25 lightens the desktop expanded card: no drop shadow, ALT TEXT bottom-left
and desktop comments in a compact 320px bottom-right ink panel (first four
visible, the rest scroll inside the panel); mobile expanded keeps comments
below the card with the same cap.
J10/D26 lightens the rail card shadow (`elevation.desktop.card`) and the card
scrims to the 63% AA floor, tightens the rail/overlay scrim geometry, and adds
decorative previous/next story peeks at the viewport edges of the desktop
expanded carousel.
`/stories` is a bare full-screen shell (`Base` `bare` opt-out): it renders no
shared `Nav` and no centered `.container`, so the stories top bar is the only
header and the screen fills `100dvh`. The Base Nav chrome stays on `/`,
`/friends` and legacy routes; sign-out is reached via the dock `friends` link
to `/friends`, whose Nav carries `Sign out` (no sign-out control is added to
the stories mockup).
Browser-native only — CSS scroll-snap, links and forms; no client framework
and no JS carousel (owner, 2026-12-21/22).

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
| composer | camera button (`?compose=1`) | composer form replaces the dock |
| pending | form submitted | native browser loading; buttons carry `disabled`+`aria-busy` on re-render |

- `?story=` query: repo DID + record rkey of an active story; the owner is the
  space authority (D18 owner-only stories). Unknown or non-active values land
  on the expired state, not an error. The canonical expanded URL
  (`/stories?story=<repo>/<rkey>&carousel=1#story-slide-<slug>`) carries the
  `carousel=1` marker plus the slide fragment anchor; a clean GET
  `/stories?story=<repo>/<rkey>` (or a POST redirect) lands there through one
  302, so the selected slide opens centered. Fragments are never sent to the
  server, which is why the marker exists; rail card links and post/comment
  redirects use the canonical URL directly (D24).
- Composer trigger: the dock camera button is a native link to
  `/stories?compose=1`; submitting cancels via a link back to `/stories`.
  `?story=` and `?compose=1` are mutually exclusive; `?compose=1` wins, with a
  link into the story it was opened from when both were present.

## 2. Mobile layout (390×844)

```text
+--------------------------------------+
| yapchat*                 (sparkle)   |  top bar: wordmark + iris sparkle
| • ACTIVE NOW        7 from your circle|  active row: berry dot + label | muted count
+--------------------------------------+
| +----------------+ +---------|       |  rail: scroll-snap, cards peek
| |    story card  | | next    |       |
| |   306 x 480    | |  card   |       |
| +----------------+ +---------|       |
|  ● ○ ○                               |  indicator: active rose pill + dots
+--------------------------------------+
|   gallery   ( camera )   friends     |  dock: 286x64 glass pill
|          tap to share                |  hint, 11px muted
+--------------------------------------+
```

### Top bar

- Wordmark `yapchat` in the bold wordmark font (20px mobile) with a small iris
  sparkle; links to `/stories`. Far top-right: a tiny decorative iris/gold
  sparkle cluster.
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
  to). Live cards use `min(306px, 100vw - 2 * var(--space-5))` with the
  306:480 aspect ratio preserved, so narrow viewports do not overflow; the
  `[data-frame='mobile']` preview pin keeps exact geometry. Centered on mobile
  the card spans x=42..348 at 390 (next card peeks 30px at the right edge:
  x=360). Fully rounded 26px corners, full-bleed image (`object-fit: cover`),
  thin glass inner border.
- Card overlays:
  - Time-left pill, top-right: ink 68% pill (`--glass-pill-time`), fixed
    `surface` `#FFFAF3` text — worst case over a pure white photo 5.86:1
    (AA); urgent `<1h left` uses the 78% token (`--glass-pill-time-urgent`,
    8.37:1 worst case). Label from `expiresAt` minus now.
  - Author row, bottom: 36px avatar (initial chip on `rose`/`iris`/`foam`
    tints until profiles add avatars), name (16px bold, fixed light `surface`
    on scrim), caption excerpt (13px, truncated to one line).
  - Caption scrim: ink 63% alpha (`--glass-scrim-card`, the AA floor), 32% of
    the card height (~153px on the 480 mobile card / ~179px on the 560
    desktop card) with full alpha through its lower 60% (bottom ~19% of the
    card: ~93px mobile / ~108px desktop, clearing the author row top —
    56px for the avatar/name row, ~66px mobile / ~82px desktop with a
    caption) then fading to transparent over its upper 40%. Worst case 4.92:1
    over white; ≥ 13.53:1 over the fixture art hills.
  - Unread marker: single 8px dot (`unreadDot`) at the card's top-left inset
    (30,30), per v1.4. **Deferred to a later milestone** — see section 7; the
    card ships without it.
- **Your story card**: when the viewer has an active story it is the first
  card, labelled `your story` instead of the author name, and opens the
  expanded view like any other. When they have none, no placeholder card —
  the dock camera is the entry.
- **Indicator** under the rail (`StoryIndicator`): active position as an
  elongated rose pill, others as 8px muted dots. Decorative in v1 — with no JS
  the dots cannot track scroll; they reflect the server-rendered focus card
  (`?story=…`) only. In the plain rail state (no `?story=`), the active index
  is 0 (the first card, matching `StoryRail`'s `activeIndex` default 0), and
  on mobile the indicator row aligns with the centered card's left edge
  (x=42 at 390). A numeric `1 / N` text variant is available as an accessible
  alternative; the component renders `role="img"` with `aria-label="Story X
  of N"`.
- **Focus state (progressive enhancement):** the focused (snapped) card is
  full opacity; peeking cards at ~0.85 opacity and slightly smaller is
  **progressive enhancement only** — CSS scroll-state/`:snapped` selectors are
  not available cross-browser, so on the server every card renders the same.
  Do not emulate focus with JS; the core focused-card signal is the
  server-rendered `?story=` state and anchor `id`.

### Dock

- 286×64 glass pill, centered, 16px above the safe-area bottom; concave
  cradle scoops around the centered camera button.
- `gallery` (left, berry, bold 14px): links to `/stories` — the active
  gallery/home label (owner, 2026-12-22). `friends` (right, muted): links to
  `/friends`. Both fill the full 64px height (≥ 44px hit target) via padding.
- Camera button: 56px circle, rose→iris gradient, soft halo ring, camera icon
  in `ink` (≥ 4.5:1 over the gradient). It is a link to `/stories?compose=1`
  and opens the existing image-picker upload form — image-only
  (JPEG/PNG/WebP), no video (owner, 2026-12-21).
- Hint `tap to share` under the dock, 11px `muted` (`#6E6A87` light 4.72:1 on
  bg / 4.96:1 on surface; `#908CAA` dark) — `muted.soft` is decorative /
  large-text only and must not be used for this 11px hint. Desktop swaps the
  text to `click to share` (`StoryDock`).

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
caption, its own comments loaded server-side, its own comment bar or own-story
note) and its own form action/storyUri/storyCid. The track is an
`overflow-x: auto` flex list with `scroll-snap-type: x mandatory`; every slide
is 100% of the scrollport width and `scroll-snap-align: center`, so the first
slide is centered at scroll position 0 and the selected slide opens centered
through its `#story-slide-<slug>` fragment anchor. On mobile the track scrolls
natively by swipe; desktop shows clamped previous/next anchor links outside
the card (below). Slides are labelled (`aria-roledescription="slide"`,
`Story N of M: <author>`) in a labelled carousel region (`Expanded stories`),
and the track itself is focusable/keyboard-scrollable (`tabindex="0"`).
`?compose=1` still wins; an unknown/expired story still renders the expired
state; per-slide comment load errors render the existing Alert in that slide.

### Mobile (390×844)

```text
+--------------------------------------+
| yapchat*         • ACTIVE NOW   (close) |  inline SVG close circle, links to /stories
+--------------------------------------+
| <---- swipe between active stories ----> |  expanded carousel: 1 full-width slide per story
| +----------------------------------+ |
| |        expanded story card       | |
| |        350 x 624 at 20,106       | |
| |   (time pill, author, caption)   | |
| +----------------------------------+ |
|  ( add a comment…            (send) )   |  comment bar 350x64 at y=750
+--------------------------------------+
```

- Expanded card: **350×624 at x=20, y=106** on the 390px frame (slide width
  390, card centered). Same card treatment as mobile rail cards, larger: time
  pill, 36px avatar, name, full caption (not truncated), full-bleed image at
  26px radius. Live mobile width is `min(350px, 100vw - 2 * var(--space-5))`
  with the 350:624 aspect ratio preserved so narrower viewports do not
  overflow; the mobile `[data-frame]` preview pin keeps exact geometry.
  Expanded arrows are hidden on mobile (native swipe, like the rail); the
  mobile slide's `scroll-margin-top` keeps fragment navigation from scrolling
  the vertical page past the top bar.
- Comments below the card (D25 cap): the comments panel keeps its v1.7 place
  under the comment bar (no corner space) but is capped at
  `size.commentsMobileMaxH` 254px: the `Comments` header + first four comments
  are visible and further comments scroll vertically inside the panel
  (`overflow-y: auto`, `overscroll-behavior: contain`,
  `-webkit-overflow-scrolling: touch`, thin scrollbar, focusable `section`
  with `tabindex="0"`). When `comments.length > 4` a small `scroll for more`
  hint sits beside the header. The header still reflects the total in desktop
  overlay (`N COMMENTS`); mobile shows `Comments`. Own-story disabled note and
  comment bar stay above comments; no arrows on mobile (J8 unchanged).
- Close: visual 32px circle mobile / 36px desktop (`closeButtonMobile` /
  `closeButton`) in a padded 44×44px hit box (`hitTarget`; negative margins
  keep the visual geometry unchanged). It is an `<a>` to `/stories` with an
  inline SVG cross (no font glyph), returns to the rail, and gets the visible
  2px focus ring on the hit box. Escape is browser-native only for focused
  elements — the close link is always visible; no JS key handling.
- Comment bar: **350×64 at x=20, y=750** glass pill replacing the dock;
  `add a comment…` input (16px on mobile/touch to prevent iOS zoom, desktop
  14px) + 44px gradient send button with an inline SVG arrow in `ink`, native
  `<form method="post">` to the comment endpoint for this story. Live width
  is `min(350px, 100vw - 2 * var(--space-5))`. Every slide has its own form
  (own storyUri/storyCid/action); the selected slide keeps
  `comment-text`/`comments-heading`, other slides use
  `comment-text-<slug>`/`comments-heading-<slug>` with matching label `for`
  and `aria-labelledby` so DOM ids stay unique. A comment POST for any slide
  redirects to that story's canonical centered URL.
- Icons are inline SVG throughout (arrows, send, close, camera); DM Mono has
  no arrow glyphs (`←`/`↑`/`→`), so no text arrow glyph is used in components
  or preview.

### Desktop (1440×900)

```text
+----------------------------------------------------------------+
| yapchat*  • ACTIVE NOW          7 from your circle        (close) |
|                                                                |
|  (prev)           +--------+ +--------+                (next)  |
|                   | 360x560 | | 360x560 |  gap 32, y=144        |
|                   +--------+ +--------+                        |
|                          ● ○ ○                                 |
|        ( gallery   ( camera )   friends )   click to share     |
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
- Dock identical to mobile (286×64) plus `click to share` hint.
- **Expanded desktop — v1.8 desktop v2 overlay (replaced the v1.7 760×660
  card in J5), now inside the expanded carousel (J8):** each slide is 1440
  wide at 1440×900 and the first/selected slide is centered; the card is
  **1000×640 at x=220, y=112**, 30px corners (`radius.cardDesktop`; desktop v2
  cards use 30px, mobile keeps 26px), **no drop shadow** (`box-shadow: none`
  on the expanded card, D25; rail cards keep `elevation.desktop.card`),
  full-bleed story image. Desktop prev/next anchors sit in the 48px viewport
  gutters outside the card (x=48..92 and 1348..1392, y=410..454, 44px glass
  circles matching the rail style and `elevation.desktop.arrow`); they are
  per-slide, clamped (no previous link on slide 1, no next link on the last
  slide) and hidden on mobile. Between 1024 and 1440 the column centers and
  clamps to `min(1000px, 100% - 2 * 112px)`
  (`48px arrow inset + 44px hit target + 20px gap` each side) so arrows never
  overlap the card; 1280×720 keeps the 1000×640 card and 900px flow, and
  1024–1167 narrows the card (e.g. 800×640 at 1024) instead. No horizontal
  page overflow. At 1280×720 the layout keeps its 900px flow height and
  scrolls vertically natively (the comment bar stays reachable and focusable).
  At 1440×900 the top bar and `.expanded-carousel` share one grid cell so the
  card lands at y=112 and the comment bar at y=772. Reference geometry is the
  `expanded.html`/`styles.css` pair in
  `yapchat-design/design/exports/html/desktop-v2/`.
  - **Top-left name plate:** 44px pastel avatar chip (`size.nameplateAvatar`)
    + 20px name (`sizeNameplate`) at inset 26px/22px (`size.nameplateInsetX/Y`)
    over the top gradient (`size.scrimTopH` 112px, `glass.scrim.top`
    `rgba(25,23,36,0.63)` solid to `size.scrimTopSolid` 60% = 67.2px, just
    past the 22+44 = 66px name plate), horizontally masked (`mask-image` +
    `-webkit-mask-image`) to `#000` through `size.scrimTopMaskSolid` 45% =
    450px at the 1000px card width (360px at 800px) and `transparent` from
    `size.scrimTopMaskFade` 80% = 800px (640px at 800px): the scrim stays
    behind the name plate and the top-center/right image is clear (the
    top-right time pill has its own 0.68 fill).
  - **Top-right time pill:** `3h left` style, 32px tall / 92px minimum width
    (`size.timePillDesktopH/W`), text from existing `timeLeftLabel`.
  - **Bottom-left description:** 2px rose vertical rule + 9px `ALT TEXT`
    eyebrow (`sizeEyebrow`) + two-line 13px description (`sizeDescription`,
    line-height 1.55) at left 30px / bottom 36px (`size.altTextLeft/Bottom`),
    box width 562px / text 520px (`size.altTextBoxW` / `size.altTextW`), over the bottom
    scrim (`size.scrimBottomH` 200px, `glass.scrim.bottom`
    `rgba(25,23,36,0.63)` solid from `size.scrimBottomSolid` 30% = 60px to the
    bottom), horizontally masked (`mask-image` + `-webkit-mask-image`) to
    `#000` through `size.scrimBottomMaskSolid` 62% = 620px at the 1000px card
    width (496px at 800px) and `transparent` from `size.scrimBottomMaskFade`
    86% = 860px (688px at 800px): full alpha covers the worst-case ALT TEXT
    box (ends at 30+562 = 592px at 1440, 30+406 = 436px at 1024) and fades
    out toward the bottom-right comments panel (panel left edge at 656px at
    1440 / 456px at 1024), which keeps its own 0.72 fill.
    The description is the story's existing `story.text` (full text; the rail
    shows a one-line excerpt; mobile expanded keeps the caption in the author
    row) — no new payload/protocol field (owner-approved assumption,
    2026-12-22). Never truncate the expanded description with an ellipsis;
    wrap up to the payload's 200-grapheme limit. If `story.text` is empty the
    ALT TEXT section is omitted entirely. The box reserves the comments panel:
    `max-width: calc(100% - altTextLeft - space-5 - commentsW - commentsRight)`
    leaves a 20px gutter at the narrowest desktop card (1024px viewport →
    800px card, 406px box / 392px text, four wrapped lines inside the solid
    scrim) and 64px at 1440px; no overlap at 1024–1440.
  - **Bottom-right compact comments panel (D25):** anchored inside the card
    at right 24px / bottom 20px (`size.commentsRight` / `size.commentsBottom`),
    320px wide (`size.commentsW`), 20px corners (`radius.panel`), rounded
    `glass.scrim.panel` fill (`rgba(25,23,36,0.72)` — the existing 0.72 ink
    level) with fixed light `#FFFAF3` text throughout both themes (6.76:1
    worst case over a pure white photo). The full-height right column and
    `scrim--right` are retired. Header `N COMMENTS` (9px eyebrow, singular
    `1 COMMENT`; total unchanged) with a subtle server-rendered `scroll for
    more` hint when `comments.length > 4`, hairline, then a flat list
    (chronological, oldest first; top four = first four) of comments with
    24px pastel avatar chips (`size.commentAvatar`), 11.5px name + small
    relative timestamp (`2m`, `4m`, `9m` from `now`; `now` / `Nh` fallback),
    and 11.5px text (wraps if needed). The panel is capped at
    `size.commentsPanelMaxH` 220px so the header + first four comments are
    visible; additional comments scroll vertically inside the panel
    (`overflow-y: auto`, `overscroll-behavior: contain`,
    `-webkit-overflow-scrolling: touch`, thin scrollbar) and the section is
    focusable via `tabindex="0"` (`aria-labelledby` landmark).
    `No comments yet` shows when empty; own stories still show friends'
    comments and disable the bar with the existing note, sized to match the
    1000×64 bar.
  - **Comment bar:** **1000×64 at x=220, y=772** (card bottom 752 + 20px
    `size.commentBarDesktopGap`), glass pill with `elevation.desktop.dock`,
    48px inline SVG gradient send button (`size.sendButtonDesktop`,
    `elevation.desktop.send`), `add a comment…` input at 14px desktop (16px
    stays mobile/touch), native POST as mobile. The whole bar shows the 2px
    berry ring on `:focus-within`.
  - **Close:** 36px visual circle in a 44px padded hit box at the top bar's
    right end; desktop top bar uses the 56px horizontal gutter
    (`size.gutterDesktop`) and `elevation.desktop.close`, with 44px arrow hit
    targets (`elevation.desktop.arrow`) and the 286×64 dock
    (`elevation.desktop.dock` / `camera`). No new sign-out control: the bare
    shell's sign-out remains via dock → `/friends`.
  - **Neighbor peeks (J10/D26):** each slide also renders decorative previews
    of its adjacent slides at the viewport edges — first slide: next peek on
    the right only; last slide: previous peek on the left only; middle slides:
    both; a single slide: none. They sit in a `.expanded-peeks` layer
    (`position: absolute; inset: 0; overflow: hidden; pointer-events: none`,
    so they never add scrollWidth or page overflow and the z-index 3 arrows
    stay on top): `aria-hidden="true"`, empty `alt`, no forms/controls/ids,
    just the neighbor story image (`imageSrc` in `/dev/stories` or the blob
    URL) as a 30px-radius card at the same clamped width
    (`--size-card-expanded-desktop-w` clamp / `--expanded-card-w`) and 640px
    height, top y=112. Placement: centered card x=220..1220 at 1440, gap 32px
    (`size.railGapDesktop`) → next peek x=1252..2252 (188px visible at the
    right edge), prev peek ends at x=188 (188px visible at left); at 1024
    (800px card x=112..912) next starts x=944 (80px visible), prev ends
    x=80. Each peek is recessed with `transform: scale(size.peekScale 0.94)`
    (height ~602px), `opacity: size.peekOpacity 0.72`, `filter: saturate(.85)
    brightness(.92)`, `box-shadow: none`, and a transform origin on its
    gap-side edge (`left center` for next, `right center` for prev) so the
    visible edge stays at the gap. Hidden below 1024px and on mobile preview
    frames; because every slide carries its own neighbors' peeks, native
    swipe and arrow/anchor navigation need no scroll-state JS.
  - **Overlay scrims and text meet WCAG AA** like mobile: the reference's
    low-alpha text/gradients (e.g. 55% eyebrow, 42% timestamp, faint scrims)
    were replaced with fixed light `palette.light.surface` `#FFFAF3` text over
    `glass.scrim.top/bottom` tokens (`rgba(25,23,36,0.63)`, the AA floor)
    held solid through each text region (vertically via
    `size.scrimTopSolid/BottomSolid` 60%/30%, horizontally masked behind the
    name plate / ALT TEXT via `size.scrimTopMaskSolid/Fade` 45%/80% and
    `size.scrimBottomMaskSolid/Fade` 62%/86% so the right side is clear except
    the time pill and panel) and the `glass.scrim.panel`
    comments-panel fill; worst-case ratios over a pure white photo are
    **4.92:1** (name plate) / **4.92:1** (ALT TEXT; the 4-line block starts
    66.6px into the 200px scrim at 1024, past the 60px hold) / **6.76:1**
    (comments panel), asserted with the gradient-zone, horizontal-mask and
    panel/ALT/nameplate budget geometry at 1024 and 1440 in
    `src/styles/tokens.unit.test.ts` and recorded in `docs/design.md`. The
    right-edge scrim and its tokens are removed (D25).
  - **Single responsive DOM per slide:** DOM order is story card (with the
    desktop `ALT TEXT` section labelled "Alt text") → comments section → comment
    bar; on mobile CSS `order` places the bar above the comments panel, and
    on desktop the same comments section becomes the compact bottom-right
    panel. Each slide has its own form/ids (only the selected slide keeps
    `#comment-text`; the expanded carousel has one `#comment-text` and no
    duplicate ids). Desktop v2 overlay rules live in the `expanded` container
    query in `StoryCard`/`StoriesComments`/`CommentBar`, so the 390px preview
    frame renders mobile v1.7 on a desktop viewport too.
  - **Port constraints:** self-hosted fonts only (no Google Fonts link);
    `prefers-color-scheme` (no `?theme=` JS); inline SVG icons (the reference's
    `↑`/`×` text glyphs are not usable in DM Mono); real links/forms; keep
    the header/activity row and 1440×900 frame.

## 4. Native interaction rules (no JS)

1. The rail is an `overflow-x: auto` flex container with
   `scroll-snap-type: x proximity`, symmetric start/end padding and
   `scroll-padding-inline`; cards/items use `scroll-snap-align: center` so
   the first card starts centered. The expanded carousel is an
   `overflow-x: auto` list with `scroll-snap-type: x mandatory`, full-width
   slides and `scroll-snap-align: center`. Momentum scrolling and keyboard
   scrolling are the browser's; the expanded track is focusable
   (`tabindex="0"`).
2. Desktop arrows are `<a>` links whose targets are card/slide `id` anchors
   inside the scroll container; navigating an anchor scrolls the nearest
   scrollable ancestor — no JS. They are hidden below the desktop breakpoint
   (mobile swipes). Expanded arrows are per-slide and clamped: no previous
   link on the first slide, no next link on the last; both share the rail's
   glass style and 44px hit target.
3. Indicator dots are decorative; the accessible position signal is the
   heading structure and the focused card anchor. Do not script dot syncing
   (including the expanded carousel's active slide; the fragment anchor and
   server-rendered selected slide are authoritative).
4. Every action is a link or a form POST: open story, close expanded view,
   gallery/friends, camera (compose trigger), comment submit, story
   delete/expired retry. No fetch, no client router.
5. `:target` may style the anchored card/slide on desktop; do not rely on it
   for state (server-rendered selected state and the URL fragment are
   authoritative).
6. Scroll-snap is progressive: with `prefers-reduced-motion`, snap positions
   still apply instantly; without snap support (ancient browsers) both
   carousels degrade to plain horizontal scrolling. Scroll-position
   peeking/focus styling is progressive enhancement only (see section 2); no
   JS fallback.
7. Selected-slide centering on load uses the canonical URL marker + fragment
   anchor (section 1); a clean `?story=` GET redirects once. No JS jump or
   `scrollIntoView` call exists.

## 5. Component map (J3 kit + J4 wiring + J5 desktop v2; J6 cleanup; J8 carousel)

The stories kit exists in `src/components/` (11 components) and
`src/server/story-cards.ts`; `src/pages/dev/stories.astro` renders the
deterministic preview. `src/pages/stories.astro` is wired to these components
(J4), composes the expanded carousel with `StoryExpandedCarousel` (J8/J10) and
each slide with `StoryExpandedDesktop` (J5).
`StoryCard`, `StoryRail` and `StoryDock` replace the retired `StoryRing` /
`StoryViewer` components; J6 removed the legacy `PostCard`, `MemberList`,
`MemberRow`, `StoryRing`, `StoryViewer` and `StoryComments` components.
`EmptyState` remains for `/friends`.

| Path | Props | Responsibility |
|---|---|---|
| `src/pages/stories.astro` (J4/J5/J8) | viewer did; `rail: StoryListItem[]`; `ownStory: StoryListItem \| null`; `expandedSlides`; `selectedIndex`; `alert?: string`; `compose?: boolean` | resolve state (section 1), fetch rail data and every slide's comments in the expanded state, redirect clean `?story=` GETs to the canonical centered URL, choose bodies; expanded state renders `StoryExpandedCarousel` and a desktop grid cell for the top bar + carousel |
| `src/pages/dev/stories.astro` | `?screen=<key>`; fixed `NOW`, fixture cast/scenes (maya/theo/omar/jules/noor/ines/priya, 7 mutuals; own optional) | deterministic 390/1440 frames + state gallery; `mobile-expanded` and `desktop-expanded` render 7-slide `StoryExpandedCarousel`s (maya first with 5 comments — 4 visible + scroll, oldest first — and ALT text, prefixed unique ids) inside `StoryExpandedDesktop`; the container query switches v1.7/v1.8, solo mobile keeps its 390px pin; both themes via `colorScheme` |
| `src/components/StoriesTopBar.astro` | `activeCount: number`, `closeHref?: string`, `wordmarkHref?: string` (default `/stories`) | wordmark + sparkle, `ACTIVE NOW` row, optional inline-SVG close link (visual 32/36px in a padded 44px hit box); desktop 56px horizontal gutter (`size.gutterDesktop`) and `elevation.desktop.close` |
| `src/components/StoryRail.astro` | `items: StoryCardItem[]`, `now: TimeInput`, `hrefFor?: (item) => string`, `imageFor?: (item) => {src, alt?}`, `activeIndex?: number` (default 0), `idPrefix?: string` | centered scroll-snap track (symmetric `--rail-pad`, centered items/cards), card anchors, inline-SVG prev/next arrows at the 48px viewport edges (desktop shadow token); default card links use the canonical expanded URL; no `desktop` prop — CSS breakpoint only |
| `src/components/StoryExpandedCarousel.astro` (J8/J10) | `slides: ExpandedCarouselSlide[]` (`story`, `own?`, `comments?`, `commentErrors?`, `imageSrc?`, `imageAlt?`), `now: TimeInput`, `selectedIndex?: number` (default 0), `idPrefix?: string`, `commentInputId?` (`comment-text`), `commentsHeadingId?` (`comments-heading`) | browser-native expanded carousel: labelled region (`Expanded stories`) + focusable `x mandatory` track; one full-width centered slide per active story with `id="<prefix>story-slide-<slug>"`, `aria-roledescription="slide"` and `Story N of M: <author>` label; composes `StoryExpandedDesktop` per slide with unique input/heading ids (selected keeps the base ids, others get `-<slug>`) and per-slide action/uri/cid; per-slide clamped desktop prev/next fragment links outside the card (hidden on mobile); per-slide decorative `.expanded-peeks` layer (`aria-hidden`, `pointer-events: none`, clipped, `.expanded-peek--prev/--next` neighbor images, hidden below 1024px/mobile) |
| `src/components/StoryCard.astro` | `story: StoryItem`, `variant?: 'rail' \| 'expanded'`, `own?: boolean`, `now: TimeInput`, `href?: string`, `imageSrc?`, `imageAlt?`, `id?: string` | 306×480 / 350×624 / 360×560 cards: image, time pill, author row, scrim, anchor `id`; desktop v2 cards use 30px radius, rail cards keep the lighter `elevation.desktop.card` (`0 6px 16px`, D26) while the expanded card is `box-shadow: none` (D25); the card scrim is 32% of the card height with 63% ink (`glass.scrim.card`, solid through its lower 60%, D26); the expanded variant carries the desktop v2 name plate, time pill, top/bottom scrims (112px solid 60% / 200px solid 30%, `rgba(25,23,36,0.63)`, horizontally masked behind the name plate / ALT TEXT at 45%→80% / 62%→86% with the right side clear, no right scrim, D25/D26) and `ALT TEXT` section whose max-width reserves the bottom-right comments panel (all inside the `expanded` container query; hidden on mobile), while mobile keeps the 36px author row + caption; composed by `StoryExpandedDesktop` |
| `src/components/StoryExpandedDesktop.astro` (J5) | `story: StoryItem`, `comments: StoryCommentItem[]`, `commentErrors?: ListError[]`, `now: TimeInput`, `commentAction: string`, `storyUri?`, `storyCid?`, `canComment?: boolean` (default true), `ownStory?: boolean`, `imageSrc?`, `imageAlt?`, `commentInputId?` (`comment-text`), `commentsHeadingId?` (`comments-heading`) | responsive expanded composition with one DOM: `StoryCard variant="expanded"` → `StoriesComments overlay` → `CommentBar`, wrapped in `.expanded-stage` (`container-type: inline-size`, named `expanded`); mobile = v1.7 card/bar/comments flow (CSS `order` puts the bar above comments; comments panel capped at 254px with internal scroll, D25); ≥1024px container = v1.8 desktop v2 overlay: 1000×640 card at x=220/y=112 with no drop shadow, ALT TEXT bottom-left reserving the panel gutter, compact 320px comments panel at card right-24/bottom-20 capped at 220px (D25), 1000×64 `CommentBar` 20px below (y=772 at 1440×900), clamped to `min(1000px, 100% - 2 * 112px)` to reserve the carousel arrow gutters (unchanged at 1440) |
| `src/components/StoryIndicator.astro` | `count: number`, `active: number` | rose pill + muted dots row (decorative, clamped `active`, `role="img"` label) |
| `src/components/StoryDock.astro` | `active?: 'gallery' \| 'friends'` (default `gallery`) | glass pill (286×64), gallery/camera/friends, `tap/click to share` hint (`muted`); desktop v2 dock/camera shadows, mobile keeps dock/glow |
| `src/components/StoryComposer.astro` | `action?: string`, `cancelHref?: string` (default `/stories`), `headingId?`, `imageId?`, `captionId?` | image-picker form (JPEG/PNG/WebP), optional caption, post/cancel; controls 16px mobile/touch |
| `src/components/CommentBar.astro` | `action: string`, `storyUri?: string`, `storyCid?: string`, `disabled?: boolean`, `reason?: string`, `inputId?: string` | 350 mobile / 1000 desktop v2 ×64 glass bar (desktop width clamps with the card), 16px mobile/touch input + 14px desktop, 44/48px inline-SVG send, desktop dock/send shadows, whole-bar `:focus-within` ring; disabled renders the `role="note"` reason at the same bar size |
| `src/components/StoriesComments.astro` | `comments: StoryCommentItem[]`, `errors?: ListError[]`, `empty?: boolean`, `ownStory?: boolean`, `headingId?: string`, `overlay?: boolean`, `now?: TimeInput` | mobile expanded comment card below the bar (`Comments`, absolute timestamps, card chrome) capped at 254px with internal scroll (D25); `overlay` variant becomes the desktop v2 compact bottom-right panel inside the `expanded` container query (320px wide, 20px corners, `glass.scrim.panel` ink fill, right-24/bottom-20, capped at 220px; `N COMMENTS` eyebrow + hairline + 24px avatar chips, relative timestamps from `now`, 11.5px name/text, fixed light surface over the AA panel); both show header + first four comments, scroll the rest natively (`overflow-y: auto`, `overscroll-behavior: contain`, focusable `tabindex="0"`), render `scroll for more` when `comments.length > 4`, `No comments yet` empty state, and `Alert` on load errors |
| `src/components/StoriesEmptyState.astro` | `title: string`, `body: string`, `ctaLabel?: string`, `ctaHref?: string`, `variant?: 'empty' \| 'no-mutuals' \| 'expired'`, `headingId?: string` | empty / no-mutuals / expired bodies with optional CTA |
| `src/components/Alert.astro` | `message: string` | `role="alert"` banner, danger tokens |
| `src/server/story-cards.ts` (pure helper) | `groupStoryCards(feed, now, options?)`, `storySlides(cards)`, `adjacentStorySlide(index, count, delta)`, `storyExpandedHref(repo, rkey, prefix?)`, `storySlideSlug`, `storySlideAnchorId(repo, rkey, prefix?)`, `timeLeftLabel(expiresAt, now)`, `isStoryActive`, `storyCardAnchorId`, `avatarToneFor(repo)`, `storyInitial(source)`, `STORY_URGENT_THRESHOLD_MS`, `STORY_CAROUSEL_PARAM/VALUE` | `StoryCardItem[]` (own first, mutuals newest active first), `activeMutualCount`, flattening to one slide per active story in rail order, clamped adjacent-slide helper, unique HTML-safe slide slugs/anchors and canonical expanded URL, `TimeLeftInfo {label, urgent, expired}` pill text shared by rail and expanded variants; deterministic pastel avatar tone/initial helpers shared by card and comments |

Desktop/mobile layout is CSS (one breakpoint at 1024px; the expanded
composition uses an `expanded` container query so preview frames pin
independently), not duplicate components or controls. The e2e specs cover
eleven behavior flows plus the centered rail and expanded carousel clamping
(selectors `.story-card--expanded` and `.stories-comments` are scoped to
`.expanded-slide--selected` / the target slide; `.comment-row`/`.comment-name`
and a single `#comment-text` on the selected slide still work); the J10 test
covers the desktop neighbor peeks (first/middle/last slide placement,
aria-hidden/pointer-events/opacity/scale, no horizontal overflow) and the
lighter rail shadow/scrim tokens. J5 adds no
screenshot baselines (J7 owns the 10 stories screenshots, refreshed from CI
when J8 geometry changes).

## 6. States, in detail

- **Empty (mutuals exist, nobody active):** calm card in the rail area —
  `Nothing in the circle right now`, one line inviting the first share, camera
  CTA (dock stays). Never blank.
- **No mutuals:** `Your circle is empty` + invite CTA linking `/friends`.
- **Loading/pending:** initial loads are SSR-complete (no spinners); form
  submissions rely on native browser progress, with `disabled` + `aria-busy`
  on the submitting button in the re-rendered response if it fails.
- **Expired story:** `?story=` target with `expiresAt <= now` or missing →
  `This story has expired` card + `Back to the circle` link to `/stories`.
  Comments of expired stories are never rendered (D18).
- **Error/permission:** space read failure on one mutual's repo does not fail
  the page (D15 list contracts, per-repo errors skipped); a failed comment
  write or a total rail failure renders the danger `role="alert"` banner with
  a retry link. A friend without space-enabled PDS surfaces their accept-time
  error only in `/friends` (D18), never here.
- **Own story:** first rail card as `your story`; its expanded slide shows
  its comments with the comment bar replaced by a muted note (`Comments on
  your story appear as friends leave them`) at the bar's width and height
  (350×64 mobile / 1000×64 desktop) — the author does not comment on their own
  story, while every other slide keeps its own form. Own story expiry timing
  is identical to any story (24h).
- **Composer open:** dock swaps to the composer form card: file picker
  (accept `image/jpeg,image/png,image/webp`, 10 MiB per D14), optional caption
  (200 graphemes/2000 bytes), `Post story` primary + `Cancel` link back.
  Image-only; video capture is out (owner, 2026-12-21).
- **Comments list:** every slide loads its comments server-side; a per-slide
  load failure shows the existing `Alert` inside that slide. Mobile renders
  comments under the expanded card below the fold (native page scroll) as a
  surface card with `Comments` and absolute UTC timestamps, capped at 254px
  with the first four visible and the rest scrolling inside the panel (D25).
  Desktop v2 renders the same comments in the compact 320px bottom-right ink
  panel (right 24 / bottom 20 inside the card, 20px corners, `glass.scrim.panel`,
  no right-edge scrim), with an `N COMMENTS` header (total) + hairline +
  optional `scroll for more` hint, 24px pastel avatar chips, name + relative
  timestamp (`2m`, `4m`…) and text, all in fixed light `#FFFAF3` (6.76:1 over
  white). The panel is capped at 220px so the header + first four comments
  are visible; further comments scroll inside the panel natively
  (`overflow-y: auto`, focusable via `tabindex="0"`). Flat list, chronological
  oldest first (`name · time` + text on mobile; `name`/`time` on one row +
  text on desktop; payload-decoded, 300 graphemes max); `No comments yet`
  shows when empty. The expanded card itself has no drop shadow (D25).
- **Focus/active states:** 2px berry focus ring on every control; pressed
  dock labels darken 150ms; expanded close and arrows match the glass hover
  treatment (the close focus ring draws around its padded 44×44px hit box).
  The comment bar draws a single ring around the whole bar on `:focus-within`
  (the inner input has no second ring); the comments panel (desktop overlay
  and mobile capped list) shows the ring around the focusable scroll region.
  All visible, never colour-only.
  `prefers-reduced-motion` collapses transitions (global rule).

## 7. Explicit deferrals (owner, 2026-12-21/22)

- **Unread dot** — the v1.4 dot design exists but its data does not (no
  seen/unread state utility); the card ships without it. Low-priority future
  work along with any seen/unread utility.
- **Manual theme toggle** — `prefers-color-scheme` only.
- **Video capture** — image stories only (JPEG/PNG/WebP).
- **Indicator dot scroll-sync and rail drag polish** — anything requiring JS
  waits for an explicit decision to add client JS; this includes syncing the
  expanded carousel's active slide or rail arrow state to scroll position
  (J8 keeps the selected/fragment state and clamped per-slide links only).
- **Retiring old surfaces** — J6 removed `/feed`, `/post`, `/members`,
  `PostCard`, `MemberList`, `MemberRow` and the old story-ring UI
  (`StoryRing`, `StoryViewer`, `StoryComments`); server legacy modules and
  tests remain.
