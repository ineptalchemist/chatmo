# Design: Stories Screen

Status: settled

The implementable spec for the v1.7 stories main screen: the rail (with the
expanded story view) plus the bottom dock. Visual tokens are
[`design/tokens.json`](../design/tokens.json) and
[`design.md`](design.md); this page fixes geometry, states, routes, and the
planned components for J3 (screens/markup) and J4 (comments/composer
wiring). Geometry comes from the approved yapchat-design v1.5/v1.6/v1.7
exports (390×844 mobile, 1440×900 desktop; PNGs in
`design/versions/v1.5–v1.7` of that repo).

Nothing here is implemented yet: the current `/stories` page still renders the
old warm layout until J3/J4 land. Browser-native only — CSS scroll-snap, links
and forms; no client framework and no JS carousel (owner, 2026-12-21/22).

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
- **Rail card: 306×480** (matches the `design/assets/story-scenes` assets —
  the same size live photos are cropped to). Fully rounded 26px corners,
  full-bleed image (`object-fit: cover`), thin glass inner border.
- Card overlays:
  - Time-left pill, top-right: ink ~55% pill, `surface` text (7.68:1),
    `3h left` style from `expiresAt` minus now.
  - Author row, bottom: 36px avatar (initial chip on `rose`/`iris`/`foam`
    tints until profiles add avatars), name (16px bold, `surface` white on
    scrim), caption excerpt (13px, truncated to one line).
  - Caption scrim: ink ~45% alpha rising from the card bottom.
  - Unread marker: single 8px dot (`unreadDot`) at the card's top-left inset
    (30,30), per v1.4. **Deferred to a later milestone** — see section 7; the
    card ships without it.
- **Your story card**: when the viewer has an active story it is the first
  card, labelled `your story` instead of the author name, and opens the
  expanded view like any other. When they have none, no placeholder card —
  the dock camera is the entry.
- **Indicator** under the rail: active position as an elongated rose pill,
  others as 8px muted dots. Decorative in v1 — with no JS the dots cannot
  track scroll; they reflect the server-rendered focus card
  (`?story=…`) only. A numeric `1 / N` text variant is available as an
  accessible alternative.
- **Focus state**: the focused (snapped) card is full opacity; peeking cards
  render at ~0.85 opacity and slightly smaller — decoration only, driven by
  scroll position, so on the server every card renders the same and focus
  styling is scroll-position CSS only. Do not emulate focus with JS.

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
- Hint `tap to share` under the dock, 11px `muted.soft`.

## 3. Expanded view

Opening a card navigates to `/stories?story=<repo>/<rkey>` (a real navigation,
not an in-page overlay, so back/forward and refresh work).

### Mobile (390×844)

```text
+--------------------------------------+
| yapchat*         • ACTIVE NOW    (×)  |  × = 32px translucent circle, links to /stories
+--------------------------------------+
| +----------------------------------+ |
| |        expanded story card       | |
| |        350 x 624 at 20,106       | |
| |   (time pill, author, caption)   | |
| +----------------------------------+ |
|  ( add a comment…            (↑) )   |  comment bar 350x64 at y=750
+--------------------------------------+
```

- Expanded card: **350×624 at x=20, y=106**. Same card treatment, larger:
  time pill, 36px avatar, name, full caption (not truncated), full-bleed
  image at 26px radius.
- Close: 32px translucent circle `×` top-right, an `<a>` to `/stories`
  (returns to the rail). Escape is browser-native only for focused elements —
  the close link is always visible; no JS key handling.
- Comment bar: **350×64 at x=20, y=750** glass pill replacing the dock:
  `add a comment…` input (14px) + 44px gradient `↑` send button (glyph in
  `ink`), native `<form method="post">` to the comment endpoint for this
  story.

### Desktop (1440×900)

```text
+----------------------------------------------------------------+
| yapchat*  • ACTIVE NOW          3 from your circle        (×)  |
|                                                                |
|  (←)   +--------+ +--------+ +--------+                 (→)   |
|        | 360x560 | | 360x560 | | 360x560 |  gap 32, y=144     |
|        +--------+ +--------+ +--------+                       |
|                 ● ○ ○                                          |
|        ( gallery   ( camera )   friends )   click to share     |
+----------------------------------------------------------------+
```

- **Carousel: three 360×560 cards, gap 32px, top y=144**, maya/theo/ines
  order in the fixture; same card treatment as mobile. The rail is the same
  scroll-snap component with wider snap slots; arrows are glass circles
  (`←`/`→`) outside the rail at x≈114/1325, y≈424 — plain links to the
  previous/next card's `#anchor` inside the scroll container, which browsers
  scroll natively. A centered position indicator sits under the rail
  (y≈729).
- Dock identical to mobile (286×64) plus `click to share` hint.
- **Expanded desktop: 760×660 card at x=340, y=112**, comment bar
  **760×64 at x=340, y=792** with a 48px `↑` send button; 36px `×` close at
  the top bar's right end.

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
   degrades to plain horizontal scrolling.

## 5. Component map (planned, J3/J4)

No code exists yet; paths and props are the contract J3/J4 implement.
`StoryCard`, `StoryRail` and `StoryDock` replace the retired `StoryRing` /
`StoryViewer` components (J6 removes the old ones).

| Path | Props | Responsibility |
|---|---|---|
| `src/pages/stories.astro` | viewer did; `rail: StoryListItem[]`; `ownStory: StoryListItem \| null`; `expanded?: {story, comments, canComment}`; `alert?: string`; `compose?: boolean` | resolve state (section 1), fetch rail + expanded data, choose bodies |
| `src/components/StoriesTopBar.astro` | `activeCount: number`, `closeHref?: string` | wordmark + sparkle, `ACTIVE NOW` row, optional `×` close (expanded) |
| `src/components/StoryRail.astro` | `items: StoryListItem[]` (own story first), `desktop?: boolean` | scroll-snap container, anchors, desktop arrows |
| `src/components/StoryCard.astro` | `item: StoryListItem`, `variant: 'rail' \| 'expanded'`, `own?: boolean` | 306×480 / 350×624 / 360×560 / 760×660 card: image, time pill, author row, scrim, anchor `id` |
| `src/components/StoryIndicator.astro` | `count: number`, `active: number` | rose pill + dots row (decorative) |
| `src/components/StoryDock.astro` | `active: 'gallery' \| 'friends'` | glass pill, gallery/camera/friends |
| `src/components/StoryComposer.astro` | `action: string` | existing image-picker form restyled: file input (JPEG/PNG/WebP), optional caption, post story |
| `src/components/CommentBar.astro` | `action: string`, `disabled?: boolean`, `reason?: string` | 350/760×64 glass bar, input + gradient `↑` button |
| `src/components/StoryComments.astro` | `comments: StoryComment[]`, `empty: boolean`, `ownStory?: boolean` | comment list under the expanded card; empty + own-story-restricted variants |
| `src/components/EmptyState.astro` | `title: string`, `body: string`, `cta?: {href, label}` | empty / no-mutuals / expired bodies |
| `src/components/Alert.astro` | `message: string` | `role="alert"` banner, danger tokens |
| `src/server/story-cards.ts` (pure helper) | `groupStoryCards(feed)` / `timeLeftLabel(expiresAt)` | one card per person (own card first, then mutuals, active newest first), active mutual count, and `{label: '3h left', urgent: boolean}` pill text shared by rail and expanded variants |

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
- **Comments list:** under the expanded card on desktop the list renders in
  the remaining vertical space (max ~150px scrollable); on mobile the
  expanded card + bar fill the viewport and the list renders below the fold
  (native page scroll). Flat list, newest last, `name · time` + text
  (payload-decoded, 300 graphemes max).
- **Focus/active states:** 2px berry focus ring on every control; pressed
  dock labels darken 150ms; expanded close and arrows match the glass hover
  treatment. All visible, never colour-only.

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
