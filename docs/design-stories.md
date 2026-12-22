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

The J3 kit exists in `src/components/` with a deterministic preview at
`/dev/stories` (fixed `NOW`, local fixture scenes, `?screen=<key>` frames).
The `/stories` route renders the rail-first v1.7 mobile layout through these
components (J4: rail, expanded story + comments, composer, empty/expired
states); J5 still owns the desktop v2 overlay composition and preview.
`/stories` is a bare full-screen shell (`Base` `bare` opt-out): it renders no
shared `Nav` and no centered `.container`, so the stories top bar is the only
header and the screen fills `100dvh`. The Base Nav chrome stays on `/`,
`/friends` and legacy routes; sign-out is reached via the dock `friends` link
to `/friends`, whose Nav carries `Sign out`.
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
| expanded | `?story=<repo>/<rkey>` on an active story | top bar + expanded card + comment bar |
| expired | `?story=...` target expired or missing | expired-state card + link back to `/stories` |
| error / permission | a space read or comment write failed | `role="alert"` banner card, rail/expanded preserved |
| composer | camera button (`?compose=1`) | composer form replaces the dock |
| pending | form submitted | native browser loading; buttons carry `disabled`+`aria-busy` on re-render |

- `?story=` query: repo DID + record rkey of an active story; the owner is the
  space authority (D18 owner-only stories). Unknown or non-active values land
  on the expired state, not an error.
- Composer trigger: the dock camera button is a native link to
  `/stories?compose=1`; submitting cancels via a link back to `/stories`.
  `?story=` and `?compose=1` are mutually exclusive; `?compose=1` wins, with a
  link into the story it was opened from when both were present.

## 2. Mobile layout (390×844)

```text
+--------------------------------------+
| yapchat*                 (sparkle)   |  top bar: wordmark + iris sparkle
| • ACTIVE NOW        3 from your circle|  active row: berry dot + label | muted count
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

- One card per person with active stories, horizontally scrollable container:
  `display: flex; overflow-x: auto; scroll-snap-type: x proximity;` with
  `scroll-padding-inline` matching the screen margin. Cards snap
  `scroll-snap-align: center`. Peek: the next card's leading ~48px shows
  inside the 390px viewport.
- **Rail card: 306×480 on the 390px frame** (matches the
  `design/assets/story-scenes` assets — the same size live photos are cropped
  to). Live cards use `min(306px, 100vw - 2 * var(--space-5))` with the
  306:480 aspect ratio preserved, so narrow viewports do not overflow; the
  `[data-frame='mobile']` preview pin keeps exact geometry. Fully rounded 26px
  corners, full-bleed image (`object-fit: cover`), thin glass inner border.
- Card overlays:
  - Time-left pill, top-right: ink 68% pill (`--glass-pill-time`), fixed
    `surface` `#FFFAF3` text — worst case over a pure white photo 5.86:1
    (AA); urgent `<1h left` uses the 78% token (`--glass-pill-time-urgent`,
    8.37:1 worst case). Label from `expiresAt` minus now.
  - Author row, bottom: 36px avatar (initial chip on `rose`/`iris`/`foam`
    tints until profiles add avatars), name (16px bold, fixed light `surface`
    on scrim), caption excerpt (13px, truncated to one line).
  - Caption scrim: ink 68% alpha (`--glass-scrim-card`), solid through the
    bottom 36% of the card (the expanded caption's worst-case text region)
    then fading to transparent. Worst case 5.86:1 over white; ≥ 14.02:1 over
    the fixture art hills.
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
  is 0 (the first card, matching `StoryRail`'s `activeIndex` default 0). A
  numeric `1 / N` text variant is available as an accessible alternative; the
  component renders `role="img"` with `aria-label="Story X of N"`.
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

Opening a card navigates to `/stories?story=<repo>/<rkey>` (a real navigation,
not an in-page overlay, so back/forward and refresh work).

### Mobile (390×844)

```text
+--------------------------------------+
| yapchat*         • ACTIVE NOW   (close) |  inline SVG close circle, links to /stories
+--------------------------------------+
| +----------------------------------+ |
| |        expanded story card       | |
| |        350 x 624 at 20,106       | |
| |   (time pill, author, caption)   | |
| +----------------------------------+ |
|  ( add a comment…            (send) )   |  comment bar 350x64 at y=750
+--------------------------------------+
```

- Expanded card: **350×624 at x=20, y=106** on the 390px frame. Same card
  treatment, larger: time pill, 36px avatar, name, full caption (not
  truncated), full-bleed image at 26px radius. Live mobile width is
  `min(350px, 100vw - 2 * var(--space-5))` with the 350:624 aspect ratio
  preserved so narrower viewports do not overflow; the mobile `[data-frame]`
  preview pin keeps exact geometry.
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
  is `min(350px, 100vw - 2 * var(--space-5))`.
- Icons are inline SVG throughout (arrows, send, close, camera); DM Mono has
  no arrow glyphs (`←`/`↑`/`→`), so no text arrow glyph is used in components
  or preview.

### Desktop (1440×900)

```text
+----------------------------------------------------------------+
| yapchat*  • ACTIVE NOW          3 from your circle        (close) |
|                                                                |
|  (prev) +--------+ +--------+ +--------+                 (next) |
|        | 360x560 | | 360x560 | | 360x560 |  gap 32, y=144     |
|        +--------+ +--------+ +--------+                       |
|                 ● ○ ○                                          |
|        ( gallery   ( camera )   friends )   click to share     |
+----------------------------------------------------------------+
```

- **Carousel: three 360×560 cards, gap 32px, top y=144**, maya/theo/ines
  order in the fixture; same card treatment as mobile. The rail is the same
  scroll-snap component with wider snap slots; arrows are glass circles with
  inline SVG chevrons (no font glyph) outside the rail at x≈114/1325, y≈424 —
  plain links to the previous/next card's `#anchor` inside the scroll
  container, which browsers scroll natively. Hidden below the desktop
  breakpoint. A centered position indicator sits under the rail (y≈729).
- Dock identical to mobile (286×64) plus `click to share` hint.
- **Expanded desktop — v1.8 desktop v2 overlay (replaces the v1.7 760×660
  card):** card **1000×640 at x=220, y=112**, 30px corners
  (`radius.cardDesktop`; desktop v2 cards use 30px, mobile keeps 26px), soft
  card shadow, full-bleed story image. Reference geometry is the
  `expanded.html`/`styles.css` pair in
  `yapchat-design/design/exports/html/desktop-v2/`.
  - **Top-left name plate:** 44px pastel avatar chip + 20px name at
    (~26px, ~22px) over a top gradient (`height: 140px`).
  - **Top-right time pill:** `3h left` style, 32px tall, text from existing
    `timeLeftLabel`.
  - **Bottom-left description:** 2px rose vertical rule + 9px `ALT TEXT`
    eyebrow + two-line 13px description at (30px, bottom 36px), width 562px /
    text 520px, over a bottom scrim (`height: 240px`). The description is the
    story's existing `story.text` (full text; the rail shows a one-line
    excerpt) — no new payload/protocol field (owner-approved assumption,
    2026-12-22). Never truncate the expanded description with an ellipsis;
    wrap up to the payload's 200-grapheme limit.
  - **Right-side comments column:** overlay at top 82px / right 24px, width
    260px over a right-edge gradient (`width: 300px`). Header `N COMMENTS`
    (9px eyebrow), hairline, then a flat list (newest last) of comments with
    24px pastel avatar chips, 11.5px name + small timestamp, and 11.5px text
    (one-line; wraps if needed). Native vertical scroll if longer than the
    card; `No comments yet` when empty. Own stories still show friends'
    comments and disable the bar with the existing note.
  - **Comment bar:** **1000×64 at x=220, y=772**, glass pill, 48px inline SVG
    gradient send button, `add a comment…` input; native POST as mobile.
  - **Close:** 36px visual circle in a 44px padded hit box at the top bar's
    right end.
  - **Overlay scrims and text must meet WCAG AA** like mobile: the reference's
    low-alpha text/gradients (e.g. 55% eyebrow, 42% timestamp, faint scrims)
    are starting points only; use AA-adjusted tokens (`glass.scrim.*` family
    strengthened as needed; text fixed `palette.light.surface` over dark
    overlay), assert worst-case composite ratios in
    `src/styles/tokens.unit.test.ts`. Add new overlay/size/shadow tokens
    (`radius.cardDesktop`, 44px nameplate avatar, 24px comment avatar,
    overlay gradients, card/arrow/close/send shadows + dark overrides) to
    `design/tokens.json` and regenerate; no hand-tuned CSS values.
  - **Port constraints:** self-hosted fonts only (no Google Fonts link);
    `prefers-color-scheme` (no `?theme=` JS); inline SVG icons (the reference's
    `↑`/`×` text glyphs are not usable in DM Mono); real links/forms; keep
    the header/activity row and 1440×900 frame.

## 4. Native interaction rules (no JS)

1. The rail is an `overflow-x: auto` flex container with
   `scroll-snap-type: x proximity`; cards use `scroll-snap-align: center`.
   Momentum scrolling and keyboard scrolling are the browser's.
2. Desktop arrows are `<a>` links whose targets are card `id` anchors inside
   the rail; navigating an anchor scrolls the nearest scrollable ancestor —
   no JS. They are hidden below the desktop breakpoint (mobile swipes).
3. Indicator dots are decorative; the accessible position signal is the
   heading structure and the focused card anchor. Do not script dot syncing.
4. Every action is a link or a form POST: open story, close expanded view,
   gallery/friends, camera (compose trigger), comment submit, story
   delete/expired retry. No fetch, no client router.
5. `:target` may style the anchored card on desktop; do not rely on it for
   state (server-rendered state is authoritative).
6. Scroll-snap is progressive: with `prefers-reduced-motion`, snap positions
   still apply instantly; without snap support (ancient browsers) the rail
   degrades to plain horizontal scrolling. Scroll-position peeking/focus
   styling is progressive enhancement only (see section 2); no JS fallback.

## 5. Component map (J3 kit + J4 wiring + J5 desktop v2)

The J3 kit exists in `src/components/` (9 components) and
`src/server/story-cards.ts`; `src/pages/dev/stories.astro` renders the
deterministic preview. `src/pages/stories.astro` is wired to these components
(J4); J5 adds the desktop v2 overlay composition and preview state below.
`StoryCard`, `StoryRail` and `StoryDock` replace the retired `StoryRing` /
`StoryViewer` components (legacy `EmptyState`, `StoryComments`, `StoryRing`,
`StoryViewer`, `PostCard`, `MemberList` remain until J6 removes them).

| Path | Props | Responsibility |
|---|---|---|
| `src/pages/stories.astro` (J4) | viewer did; `rail: StoryListItem[]`; `ownStory: StoryListItem \| null`; `expanded?: {story, comments, canComment}`; `alert?: string`; `compose?: boolean` | resolve state (section 1), fetch rail + expanded data, choose bodies |
| `src/pages/dev/stories.astro` | `?screen=<key>`; fixed `NOW`, fixture cast/scenes | deterministic 390/1440 frames + state gallery; preview only |
| `src/components/StoriesTopBar.astro` | `activeCount: number`, `closeHref?: string`, `wordmarkHref?: string` (default `/stories`) | wordmark + sparkle, `ACTIVE NOW` row, optional inline-SVG close link (visual 32/36px in a padded 44px hit box) |
| `src/components/StoryRail.astro` | `items: StoryCardItem[]`, `now: TimeInput`, `hrefFor?: (item) => string`, `imageFor?: (item) => {src, alt?}`, `activeIndex?: number` (default 0), `idPrefix?: string` | scroll-snap track, card anchors, inline-SVG prev/next arrows; no `desktop` prop — CSS breakpoint only |
| `src/components/StoryCard.astro` | `story: StoryItem`, `variant?: 'rail' \| 'expanded'`, `own?: boolean`, `now: TimeInput`, `href?: string`, `imageSrc?`, `imageAlt?`, `id?: string` | 306×480 / 350×624 / 360×560 cards: image, time pill, author row, scrim, anchor `id`; live mobile widths fluid with `[data-frame]` preview pins; desktop v2 expanded is composed by `StoryExpandedDesktop` (J5) |
| `src/components/StoryExpandedDesktop.astro` (J5, planned) | `story: StoryItem`, `comments: StoryCommentItem[]`, `now: TimeInput`, `closeHref`, `commentAction`, `storyUri`, `storyCid`, `canComment`, `imageSrc?`, `imageAlt?` | 1000×640 desktop v2 overlay at x=220,y=112: top-left 44px avatar/name plate, top-right time pill, bottom-left ALT TEXT from `story.text`, right 260px comments column, top/bottom/right AA scrims, plus 1000×64 `CommentBar` at x=220,y=772 |
| `src/components/StoryIndicator.astro` | `count: number`, `active: number` | rose pill + muted dots row (decorative, clamped `active`, `role="img"` label) |
| `src/components/StoryDock.astro` | `active?: 'gallery' \| 'friends'` (default `gallery`) | glass pill, gallery/camera/friends, `tap/click to share` hint (`muted`) |
| `src/components/StoryComposer.astro` | `action?: string`, `cancelHref?: string` (default `/stories`), `headingId?`, `imageId?`, `captionId?` | image-picker form (JPEG/PNG/WebP), optional caption, post/cancel; controls 16px mobile/touch |
| `src/components/CommentBar.astro` | `action: string`, `storyUri?: string`, `storyCid?: string`, `disabled?: boolean`, `reason?: string`, `inputId?: string` | 350 mobile / 1000 desktop v2 (J5) ×64 glass bar, 16px mobile/touch input + inline-SVG send; disabled renders the `role="note"` reason |
| `src/components/StoriesComments.astro` | `comments: StoryCommentItem[]`, `errors?: ListError[]`, `empty?: boolean`, `ownStory?: boolean`, `headingId?: string` | comment list under the mobile expanded card (J5 adds a desktop `overlay`/column presentation: `N COMMENTS`, 24px avatars, right 260px overlay); empty/own-story variants; renders `Alert` on load errors |
| `src/components/StoriesEmptyState.astro` | `title: string`, `body: string`, `ctaLabel?: string`, `ctaHref?: string`, `variant?: 'empty' \| 'no-mutuals' \| 'expired'`, `headingId?: string` | empty / no-mutuals / expired bodies with optional CTA |
| `src/components/Alert.astro` | `message: string` | `role="alert"` banner, danger tokens |
| `src/server/story-cards.ts` (pure helper) | `groupStoryCards(feed, now, options?)`, `timeLeftLabel(expiresAt, now)`, `isStoryActive`, `storyCardAnchorId`, `STORY_URGENT_THRESHOLD_MS` | `StoryCardItem[]` (own first, mutuals newest active first), `activeMutualCount`, `TimeLeftInfo {label, urgent, expired}` pill text shared by rail and expanded variants |

Desktop/mobile split is CSS (one breakpoint at 1024px), not separate
components.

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
- **Own story:** first rail card as `your story`; expanded view shows its
  comments with the comment bar replaced by a muted note (`Comments on your
  story appear as friends leave them`) — the author does not comment on their
  own story. Own story expiry timing is identical to any story (24h).
- **Composer open:** dock swaps to the composer form card: file picker
  (accept `image/jpeg,image/png,image/webp`, 10 MiB per D14), optional caption
  (200 graphemes/2000 bytes), `Post story` primary + `Cancel` link back.
  Image-only; video capture is out (owner, 2026-12-21).
- **Comments list:** mobile renders under the expanded card below the fold
  (native page scroll). Desktop v2 renders the same comments in the
  right-side 260px overlay column (native vertical scroll when taller than
  the card), with `N COMMENTS` header + hairline. Flat list, newest last,
  `name · time` + text (payload-decoded, 300 graphemes max).
- **Focus/active states:** 2px berry focus ring on every control; pressed
  dock labels darken 150ms; expanded close and arrows match the glass hover
  treatment (the close focus ring draws around its padded 44×44px hit box).
  All visible, never colour-only.

## 7. Explicit deferrals (owner, 2026-12-21/22)

- **Unread dot** — the v1.4 dot design exists but its data does not (no
  seen/unread state utility); the card ships without it. Low-priority future
  work along with any seen/unread utility.
- **Manual theme toggle** — `prefers-color-scheme` only.
- **Video capture** — image stories only (JPEG/PNG/WebP).
- **Indicator dot scroll-sync and rail drag polish** — anything requiring JS
  waits for an explicit decision to add client JS.
- **Retiring old surfaces** (`/feed`, `/post`, `/members`, `PostCard`,
  `MemberList`, `MemberRow`, story-ring UI) is J6, not this work.
