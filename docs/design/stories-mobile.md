# Design: stories mobile

Mobile stories surfaces: stories rail, expanded story photo/chat sheet, story
posting submit lock and the main-menu dock/camera chooser/composer popup
(§12.1, §12.2, §12.5, §12.6). Part of the [design index](../design.md); the
full stories screen spec is [`design-stories.md`](../design-stories.md).

> **D46 update (2026-12-29):** Live `/stories` now mounts the D46
> `StoryCarousel` (`src/components/StoryCarousel.astro` +
> `story-carousel.ts`, shell glue `stories-live.ts`, shared primitives in
> `src/styles/d46.css`) for both the collapsed rail and the in-place expanded
> card. It shows one card per active story ordered by `orderCarouselStories`
> (viewer's latest pinned first, rest oldest→newest), grows in place with
> siblings sliding aside, and uses a 42% underlay comments/chat-room sheet
> plus a fourth full-width chat state: after chat is open, a further upward
> swipe, vertical wheel step, click on the photo or ArrowUp
> expands the sheet to 68% reveal. The sheet bottom stays anchored to the
> expanded card's bottom while the card/photo top grows upward; on desktop the
> sheet caps at `800px` wide and centers, and the neighbouring cards are pushed
> outward from the expanded ring rather than hidden. Carousel controls (pips and
> the unified comment-count microtext) stay visible in all four states, the
> single chat-mode icon stays on the image surface, and the persisted top bar is
> never faded or hidden - the expanded/full card simply overlaps it.
> Comments on other slides load lazily from `/api/stories/comments`; replies
> post through the enhanced `/stories` JSON boundary with optimistic pending
> bubbles, submission-id retry reuse and rollback alerts. Expansion/collapse
> replaces the URL via `history.replaceState` (`?story=<repo>/<rkey>&carousel=1#story-slide-<slug>`
> or `/stories`); full chat is a transient UI state, not part of the URL, and
> comment-landing hashes still open ordinary chat. The live reply input is the floating persisted
> `StoryDock` + `MorphComposer` morph dock (`#morph-reply`); there is no
> server-rendered inline fallback composer (D47: the live web requires
> JavaScript). With three or more stories the carousel is circular; when the
> count is sparse for the viewport it clones runtime-only `aria-hidden` ghost
> cards (no duplicate ids or controls) to fill the peek offsets on both sides of
> the collapsed rail and expanded sibling row, so arrow, wheel, keyboard and
> swipe steps translate the ring continuously instead of teleporting the wrapped
> card across the screen. Ghost copies are assigned per slide and reused across
> steps (no DOM/image churn while scrolling). A two-story rail is linear instead
> of circular: previous/next stop at the ends (end arrows disabled, no wrap, no
> ghost peeks), because a two-card ring has no distinct left/right neighbor and
> wrapping backwards would animate the other real slot away from center before
> snapping. Every card carries a token-driven atmospheric scene
> placeholder (`data-placeholder-variant` cycles per card through `dusk`, `tide`
> and `bloom`) with the author avatar row on top. `dusk` matches the developed
> Penpot `Story art / Approximate Dusk` card (sun + glow, three stars, three
> layered hills, film tint); `tide` is the twin-moon water scene and `bloom` is
> the moon-and-stems bloom scene. Each variant is driven by the active palette's
> `--scene-*`/`--land-*`/`--glow`/`--scene-haze-*` tokens, so pearl-dark,
> pearl-light, sunfade-dark and sunfade-light each get three distinct tints. The
> scene is the default
> presentation of unfocused cards (peeks and ghost copies) and of a focused
> card whose image is still loading or failed; the post caption is hidden until
> the focused card has a ready photo. The loaded photo (lazy/async, tracked by
> `is-image-loading`/`is-image-ready`/`is-image-error`) then sweeps in over the
> scene through a soft directional mask across the full `760ms` with a gentle
> cross-fade ease (`cubic-bezier(0.4, 0, 0.2, 1)`); the scene stays underneath
> for the whole reveal, so the placeholder dissolves gradually under the photo
> instead of vanishing in the first fraction. Edge at 54%→64% of a `300%` mask,
> animated per direction so the mirrored direction starts from its own hidden
> mask offset, with the caption sweeping in alongside it. Next
> navigation reveals left→right (`data-focus-direction="ltr"`); the opposite
> direction mirrors right→left (`rtl`). Unfocusing returns a card to the scene
> quickly (`240ms`),
> so scrolling never flashes empty cards or swaps peek photos mid-scroll;
> SSR renders the focused card's photo and caption before hydration, and the
> client runtime keeps them in sync afterward. Collapsed-rail horizontal drags translate the ring 1:1 with the pointer
> across cards, re-center on the nearest midpoint, and FLIP-snap the residual
> offset back to zero; horizontal wheel/trackpad deltas drive the same
> continuous offset with wheel-specific heavier velocity smoothing, lower
> speed caps and a touch more friction, then settle after a short idle. Rapid
> steps settle the canonical ring offsets before the next step so spacing
> never drifts, and
> expanded drags clear any pull transform before FLIP-stepping. Horizontal
> expanded swaps keep chat open across the midpoint, scope per-frame
> geometry/focus updates to visible resizing cards, cull offscreen slots
> without rebuilding the ring, and skip comment-list DOM rebuilds when the
> selected slide's comment array has not changed. Registering `--sc-offset-x`,
> `--sc-card-focus-p`, `--sc-card-chat-p` and `--sc-focus-*` as non-inheriting
> in `d46.css` keeps those updates from reflowing whole card/chat subtrees.
> While a non-full-chat card is resizing mid-swap, its real shell keeps the
> expanded layout footprint and transform-scales; author/close, the caption,
> time pill and chat-mode icon render unscaled in a sibling `drag-chrome`
> overlay (with a chat-translated surface layer) that is removed and cleaned on
> settle/cancel. Full-chat and ghost cards stay on the width/height path.
> Vertical wheel browses the collapsed rail into expansion too; pointer drags
> can interrupt in-flight steps. Responsive metrics match the
> `/dev/story-carousel` workshop frames: the live shell caps the rail card at
> `306px` below `1024px` and allows the `350px` desktop card at `1024px+`, the
> story topbar uses the same `20px` mobile / `56px` desktop gutters and
> `20px`/`24px` wordmark metrics, the streamed active count aligns with the
> card-centered active row, and the dock uses the same collapsed/expanded
> width, morph timing (`380ms`) and reply fade as the prototype. The
> collapsed rail card is sized from the remaining rail height (`63.75dvh -
> 200px`, capped at the workshop `306px` mobile / `350px` desktop cards), and
> the expanded card fills the available space above the footer/dock (capped at
> `408px` until the original >900px height scaling takes over), so expanding
> always grows the center card instead of only lifting the carousel at
> intermediate viewport heights. Canonical `390×844` and `1440×900` sizes stay
> unchanged. Short viewports (`max-height: 559px`) cap the rail card at the
> workshop `153×240` minimum and scroll the rail body without clipping the card
> top. When the software keyboard opens, the live shell pins its pre-keyboard
> layout height (`--stories-layout-h`, suppressed short-viewport rules) so the
> expanded card/dock width and the fourth full-chat sheet height
> (`--sc-viewport-h`) stay fixed while only the reply dock lifts above the
> keyboard; closing the keyboard restores the resting layout. The
> D45 `/dev/stories` `StoryViewerDialog` /
> `StoryExpandedCarousel` and the detailed D18–D45 sections below remain the
> legacy reference contract.

### 12.1 Stories rail (slice 2, #82)

Implemented from handoff README §3.2 and §3.7 (D16/D17). The mobile rail is
fluid and height-aware instead of a set of per-viewport card sizes; the
approved 390×844 geometry and desktop 1440×900 stay unchanged.

- **Shell layout:** `.stories-screen` remains the fixed `.app-shell` flex
  column. The top bar wrapper is `flex: none` with top padding
  `calc(var(--space-6) + var(--safe-top))`; alerts stay `flex: none`. Under
  D41 S3 the normal top bar uses the shared persisted `AppTopBar`
  (`transition:persist="topbar"`, wordmark + streamed D35 profile button)
  inside that wrapper, with the `ACTIVE NOW` / active-count row kept
  page-owned beside it (flex order keeps the row above the active row; flex
  order on the shell keeps the top bar visually first even though the shell
  flushes skeleton/dock/composer first). The expanded story bar keeps its own
  close link and no persist key; `AppTopBar` variants preserve the stories
  wordmark gap/letter-spacing/row height and desktop `1024px` breakpoint.
- **Rail container:** `.rail-body` is the size container
  (`container-type: size; container-name: rail; flex: 0 1 512px; height:
  512px; min-height: 0; display: flex; flex-direction: column; margin-top:
  var(--space-8)`), matching the 390×844 block of 480 card + 24 margin + 8 dot.
  It shrinks when the viewport or an alert is shorter so the dock stays inside
  the locked shell.
- **Shared card formula:** `StoryRail`'s `.story-rail` and `.stories-indicator`
  both define
  `--rail-card-w: min(306px, calc(100cqw - 2 * var(--space-5)), calc((100cqh - 32px) * 306 / 480))`
  (no `100vw` clamps). `StoryCard`'s rail variant uses
  `width: var(--rail-card-w, 306px); height: auto; aspect-ratio: 306 / 480`.
  `100cqw` is the shell content width (safe-area inline padding already
  removed) and `100cqh - 32px` is the rail viewport height, so cards scale
  continuously with both axes. `.rail-track` and `.rail-item` fill the height
  and center the card; `overscroll-behavior-x: contain`; rail chrome and cards
  are `user-select: none`.
- **Indicator:** uses the same `--rail-card-w` for its inline padding, so the
  dots stay aligned with the card's left edge at every height.
- **Dock footer:** `.stories-dock` is `flex: none; margin-top: auto; padding:
  var(--space-8) 0 calc(var(--space-4) + var(--safe-bottom))`.
- **Inner scrollers:** `.stories-empty-wrap` and the composer popup's
  `.composer-scroll` are
  `flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior:
  contain; -webkit-overflow-scrolling: touch` with safe-area bottom padding
  (`scroll-padding-bottom: var(--space-4)` in the popup). The empty wrap
  top-aligns its card; the composer popup overlays the dock rather than
  replacing the page (D35,
  [section 12.6](stories-mobile.md#126-main-menu-dock-camera-chooser-and-composer-popup-d35-d40-100)).
- **Short viewports (`max-height: 559px`):** the shell stays locked and
  `.rail-body` becomes `flex: 1 1 0; overflow-y: auto; overscroll-behavior:
  contain`; `.story-rail` keeps a 240px viewport and the card clamps to
  `153×240` (`min(306px, 100cqw - 40px, 240px * 306 / 480)`). This is a
  landscape/small-window fallback, not a separate portrait design.
- **Desktop (≥1024px):** the rail body resets to normal flow container
  (`flex: none; height: auto; container-type: normal`), indicator centers, and
  the existing 360×560 desktop card specs stay in force; the approved
  1440×900 layout is unchanged.

| Viewport | Rail card | Locked shell / notes |
| --- | --- | --- |
| 390×844 | 306×480 at x=42, y=114 | next card peeks 30px; indicator aligned to x=42; dock bottom has safe-area padding |
| 375×667 | 260×409, centered | rail body shrinks; indicator tracks card left edge (D40: the hint-free dock frees ~21px, so mid-viewport cards grow slightly) |
| 360×640 | 243×382, centered | same continuous formula |
| 320×568 | 197×310, centered | same continuous formula |
| 844×390 | 153×240 minimum | rail body scrolls inside the locked 390 shell; dock visible |

### 12.2 Expanded story (D18, #91; supersedes slice 3 #83)

> **D45 update (2026-12-28):** Both mobile and desktop use the unified `<dialog class="story-viewer">` with FLIP open/close, a horizontal carousel swipe/touchpad/Shift+wheel with neighboring story previews and velocity-aware detent settling, and vertical lift-to-reveal underlay chat (`--viewer-chat-reveal: 42%`). When the reply input raises the software keyboard, the viewer keeps the page height and card geometry pinned while only the reply bar lifts above the keyboard. Story cards put the profile icon/name top-left, rail cards keep the time pill top-right while expanded cards replace it with the close pill, and reserve the bottom for the post caption. The post caption is formatted as a rose-ruled note (2px `color.rose` rule, 9–10px inset) on rail and expanded cards. The expanded viewer has no visible swipe/scroll chat hint pill; the footer comments button, vertical swipe/scroll gesture and keyboard arrow remain. The chat header replaces the former author/`your story` pill with a small comment icon button (`44×44` hit, `30px` glass surface, `aria-pressed`; hidden until JS enhances) that toggles `data-chat-mode="comments|room"`: the default keeps the chronological comments list, while room mode lays speakers out like a DM/group chat (the signed-in viewer's own comments — matched by DID on server-loaded and lazy-fetched comments, or always `own` for newly submitted ones — anchor right in tinted bubbles without avatar/name, everyone else stays left with avatar/name) and scrolls to the newest message; switching back returns to the first reply. The footer comments button, composer, gestures, no-JS chronological fallback and slide navigation are unchanged, and the chosen mode persists across slides. `#92` story deletion UI is deferred to a later pass.

Implemented from handoff README §10 (D18, 2026-12-24), replacing D17's mobile
`.expanded-inner` vertical scrollport and sticky comment bar while keeping the
desktop expanded geometry unchanged. At mobile/presentation widths
(`@container expanded-viewport (max-width: 1023px)`) the top bar is hidden
(`display: none`, not focusable) and the expanded stage becomes the D18
photo/chat-sheet root: `.expanded-stage` is a size container
(`container-type: size`, renamed `expanded-mobile` so the desktop `expanded`
≥720px overlay rules only match at 1024px+). `.expanded-inner` (`display:
block; overflow: hidden; isolation: isolate`) carries `data-detent="photo|comments"`,
`--photo-inset: var(--space-2)` (8px), `--sheet-height: 72%`,
`--comment-bar-h: 64px`, `--comment-bar-bottom: calc(30px + var(--safe-bottom))`,
`--chat-handle-h: 44px` and `--sheet-progress: 0|1`.

- **Photo detent:** `.story-card--expanded` is absolutely inset 8px + safe
  insets (374×828 at (8,8) on 390×844), 26px radius, no shadow, photo
  `object-fit: cover`, `touch-action: pan-x`. The floating `.photo-close`
  44×44 hit sits top/right = inset + safe + 6px (332,14 at 390×844; visual
  32px glass circle) with `href` to close the story. Expanded cards omit the
  rail time pill, so the close pill is the top-right control. The author row
  (avatar + name/handle) sits top-left at `top: 9px; left: var(--space-3)`
  (21,18 at 390×844), vertically centered on the close hit target. The post
  caption is formatted as a rose-ruled note and sits bottom 154px inside the
  photo, wrapping above the handle + floating bar stack. Expanded cards carry
  no visible swipe/scroll chat hint pill.
- **Chat handle:** 44px glass pill centered above the bar
  (`bottom = bar bottom 30 + bar 64 + gap 12` → y=694 at 390×844), speech
  bubble icon + `N messages` (`start the chat` when empty) + up chevron,
  `href="#<prefix>story-chat-<slug>"`, `aria-controls`, `aria-expanded`;
  hidden/inert (`opacity: 0`, `pointer-events: none`, `aria-hidden`,
  `tabindex=-1`) at the comments detent.
- **Floating comment bar:** `position: absolute; left: 50%; bottom:
  var(--comment-bar-bottom); z-index: 6; width: min(350px, calc(100% - 2 *
  var(--space-5))); height: 64px` (350×64 at (20,750) on 390×844), staying
  over both photo and sheet; placeholder `write a message…`, label
  `Write a message`, send aria `Send message`, form fields unchanged
  (`intent=comment`, `name=text`, `storyUri`, `storyCid`, maxlength 300, 16px
  touch input, `enterkeyhint="send"`, `autocorrect="off"`,
  `autocapitalize="sentences"`).
- **Chat sheet:** `.stories-comments` becomes a full-width bottom sheet at
  `height: 72%` (390×608 at y=236 on 390×844; 375×480 @ y=187; 320×409 @
  y=159; landscape 844×281 @ y=109), 26px top corners, surface fill, hairline
  border, `elevation.sheet` upward shadow, translated 100% when closed and
  `visibility: hidden` (closed sheet not tabbable/AT-exposed); JS also sets
  `inert` while closed. `data-detent="comments"` or the no-JS
  `:target` rule opens it (`visibility: visible`, transform 0), and
  `data-dragging="true"` tracks a finger. `.sheet-head` (~65px: 36×4 grip,
  icon + uppercase `story chat` heading, right `N messages`, 44px collapse
  hit with 28px circle, hairline bottom) is the drag surface
  (`touch-action: none`); `.chat-scroll` is the only scrolling region
  (`overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y;
  padding: 10px 16px calc(106px + var(--safe-bottom))`, client height 542 on
  390×844) and is focusable (`tabindex="0"`, `aria-label="Messages"`),
  containing the `role="log" aria-relevant="additions"` message list
  (`overflow-wrap: anywhere`). The sheet is labelled by its `h2` heading;
  times use `<time>`. Empty rooms show the chat-bubble icon, `no messages yet`
  and `start the chat — say something nice.` (same for own stories); load
  errors keep the Alert with `Some messages could not be loaded.`.
  - **Slice 5 comment transient states:** no geometry, token or baseline changes.
    Enhanced CommentBar submissions may be optimistic and show fixed error alert
    behavior on timeout/offline/rejection; native reload remains the fallback until
    comments are loaded and for no-JS.
- **States/gestures (one inline progressive script in
  `StoryExpandedCarousel`, initialized idempotently on `astro:page-load` under
  D41 with a per-root guard and single document/window listeners):** pointer/touch axis lock at 8px; horizontal
  story scrolling stays native at the photo detent and never raises the
  sheet; vertical drag up from the photo, down from the sheet header, or
  down from the message list at `scrollTop <= 0` moves the sheet with
  clamped progress; commit at 35% of the sheet height or a ≥0.45px/ms flick,
  otherwise snap back (no spring, no haptics); Swipe-down/collapse/Escape
  return to the photo detent. While open the track/photo get
  `touch-action: pan-y`, horizontal story paging is disabled (arrow keys
  ignored too), and tapping the peek does not switch/collapse. Focusing the
  composer while closed raises the sheet without moving focus; opening from
  the handle focuses `.sheet-collapse`; collapsing via button/Escape focuses
  `.chat-handle`; drags do not move focus. `prefers-reduced-motion: reduce`
  sets `transition: none !important` (snap, still no haptics). No global
  `touchmove` preventDefault and no global `touch-action: none` (only the
  sheet header drag surface is `touch-action: none`); pinch zoom stays.
- **Per-slide anchors and comment landing:** each slide gets unique
  `<prefix>story-slide-<slug>` (slide), `<prefix>story-photo-<slug>` (card)
  and `<prefix>story-chat-<slug>` (sheet) ids (live prefix `''`; preview
  prefixes keep ids unique). The carousel hash resolution maps any of the
  three to the owning slide; a `#story-chat-<slug>` landing opens the sheet
  and scrolls `.chat-scroll` to the newest message. Comment POST redirects
  to `storyChatExpandedHref` (`/stories?story=<story>&carousel=1#story-chat-<slug>`),
  so JS lands with `data-detent="comments"` and the newest message visible
  (the canonical hash is then updated to the slide anchor), while no-JS POST
  still records the comment and `:target` opens the sheet. Under D41 both the
  comment and story POST forms carry `data-astro-reload` so the redirect's
  fragment survives as a full-document navigation (ClientRouter would drop
  the redirected hash; those posts land on expanded stories with no dock). Own stories use
  the same photo, handle, sheet, bubbles, empty copy and enabled composer
  (#90); comments on own stories appear alongside friends' comments (D30).
- **Desktop echo:** desktop expanded geometry is unchanged — 920×584 card at
  (260,112), 920×64 bar at y=716, 320px bottom-right panel at right-24/bottom-20
  capped at 220px, fullscreen/arrows/scroll-focus untouched; the floating
  photo-close/handle and mobile sheet/gestures never render visibly on
  desktop (`display: none`). The same shared `StoriesComments` chat room
  fills the desktop panel: `story chat` + count header, 24px avatars
  (proxied `/avatar/<did>` image when available, rich deterministic placeholder chip
  otherwise), 11.5px name + `@handle` when known + text, relative times,
  10-minute same-author grouping into continuation bubbles, empty copy and inner scroll (`overflow-y: auto`
  on `.chat-scroll`, panel `overflow: hidden`). Desktop bubbles keep a
  transparent fill with a `glass.scrim.overlay.hairline` outline so fixed
  light `#FFFAF3` text stays 6.76:1 over the 72% ink panel on the worst-case
  pure-white photo (no lighter fill dilutes it; recorded in D31/plan).
- **Fluid rules:** no per-viewport matrices — the photo fills the shell minus
  8px + safe insets; the sheet is 72% of the visible shell; the bar is
  `min(350px, 100% - 40px)` centered; the handle/bar stack is fixed
  64/44/12px + safe and the author offset is the derived 154px constant.
  Short/keyboard viewports shrink the shell and sheet together (e.g. 390×500:
  sheet 390×360 at y=140, bar y=406..470). The [data-frame='mobile'] preview
  pin keeps the exact 390×844 frame.

### 12.5 Story posting submit lock and idempotent submissions (D32, 2026-12-24)

- **Composer form:** the live composer popup over `/stories` (D35; formerly
  the `/stories?compose=1` page) renders a hidden
  13-character TID-shaped `submissionId` generated per request
  (`shared/story-submission.ts`, re-exported by `src/server/story-submission.ts`); `/dev/stories` previews omit it. The
  server uses a valid posted `submissionId` as the story record's explicit
  rkey and returns the existing `{uri, cid}` on a replay or a concurrent
  `RecordAlreadyExists`; missing/invalid ids keep the server-generated TID
  fallback. A failed story POST re-renders the composer with the posted valid
  id preserved. No record fields, lexicons, routes or visual layout change.
- **Submit lock:** the first composer `submit` marks the form
  `data-submitting="true"` and `aria-busy="true"`, disables `Post story`
  (`opacity: 0.6`, `cursor: progress`), and cancels further submit events
  while pending; `pageshow` from bfcache clears the state. The composer form
  also carries `data-astro-reload` under D41 (fragment redirect). Label/copy stay
  `Post story`; no layout/screenshot change. Without JS the idempotent
  submission id still de-duplicates repeated POSTs.
- **Verification:** unit helper/fake-space idempotency, protocol sequential +
  concurrent replay, and e2e lock/preserved-id/duplicate-POST checks; see
  [plan/2026-12-24-story-submission-idempotency.md](../../plan/2026-12-24-story-submission-idempotency.md).
  Story deletion remains follow-up #92.

### 12.6 Main-menu dock, camera chooser and composer popup (D35, D40, #100)

Implemented from owner direction D35 (2026-12-25) and reworked by D40
(owner-approved 2026-12-26, design settled; the implementation slice follows
this spec). D43 (2026-12-26) amends D40/D41 here: the `/messages` inbox centre
becomes compose message with a recipient popover, only the `<nav class="dock">`
pill persists, and the dock popovers are page-owned siblings. The D35 composer
popup, D32 lock and desktop file-dialog behaviour below are unchanged; the dock
composition, labels, hint and centre actions are the D40/D43 target. Measured
D35 popup geometry is kept on the `/dev/stories` previews at 390×844 and
1440×900.

- **Dock (`StoryDock`) — main-menu tab bar (D40, D43):** rendered on `/stories`
  and the `/messages` inbox only. A `<nav>` glass pill with `stories` link
  (`/stories`, active there) | centre action | `messages` link
  (`/messages`, active there). `/messages/<peer>` threads, `/profile` and the
  expanded `/stories?story=` view render no dock (D40 retires the D35
  link-mode dock and `.friends-dock` footer row on `/profile`). Geometry in
  `rem`: pill height `4rem`, pill radius `2rem`, centre button `3.5rem`, label
  `0.875rem`, active dot `0.25rem`; width fluid
  `min(15.5rem, calc(100vw - 2rem))` (≈248px at a 16px root, up from 224px)
  on a `1fr auto 1fr` grid (tab · centre · tab), centered with the `16px`
  `.stories-dock` bottom padding + safe-area inset. Active tab: `color.text`
  label + centered `0.25rem` berry dot under it + `aria-current="page"`;
  inactive label `color.muted`; plain links, no JS tabs. Under D41/D43 only
  the `<nav class="dock">` pill is one `transition:persist="dock"` node (same
  component/styles on `/stories` and the `/messages` inbox), so it survives
  the client-side `/stories` ↔ `/messages` switch; the page owns the `.story-dock`
  wrapper and the popovers, which sit outside the persisted nav. The
  window-guarded `astro` runtime syncs the active tab (`aria-current` + dot)
  and the centre mode from `location.pathname` on `astro:after-swap` and
  `astro:page-load` and closes any open dock popover on `astro:before-swap`
  (`/dev/*` previews keep server markup). The pill keeps
  `view-transition-name: dock` (moved from the page wrappers onto the nav) and
  its centre icon group carries `view-transition-name: dock-centre-icon`, so
  camera ↔ pencil morphs inside the cradle across the tab switch (reduced
  motion skips the morph). Under D41 S3 the shared `AppTopBar` (`wordmark` +
  D35 `ProfileButton`) is likewise a persisted node across `/stories`, the
  `/messages` inbox and `/profile` (variant metric classes + profile-button
  `aria-current` synced from `location.pathname` on `astro:page-load`;
  `/dev/*` previews keep server markup; expanded-story and thread bars remain
  native without a persist key). No `friends` label and no hint copy (`tap to
  share` / `click to share` removed; D40 rule: the affordance carries its own
  meaning). Zoom stays enabled (no `maximum-scale` / `user-scalable=no`).
- **Centre action per tab (D43):** `/stories` keeps the D40 camera button as
  the centre; the `/messages` inbox centre is **compose message** - the same
  `.dock-camera` slot, `3.5rem` size and concave cradle, a pencil icon in ink,
  the new `gradient.compose` foam → iris gradient (light `#56949F → #907AA9`,
  dark `#9CCFD8 → #C4A7E7`, 135°; ink `#191724` is 5.16 → 4.66:1 light and
  10.37 → 8.43:1 dark across the ramp), `aria-label="New message"` and
  `aria-haspopup="dialog"`. It is a native popover trigger
  (`popovertarget` the inbox recipient popover). The persisted centre button
  carries both SVGs in one icon group with `data-centre-mode="camera|compose"`
  toggling which displays; the page renders the correct mode on the server so
  no-JS/full loads and previews are right before the runtime syncs a
  client-side swap. The button's `popovertarget`, `aria-label` and mode are
  re-synced per page from the current page's `[data-dock-popover]` sibling
  (`camera` on `/stories`, `compose` on the inbox).
- **Recipient popover (D43):** the inbox centre opens a native HTML `popover`
  card above the dock, using the same CSS anchor-positioning pattern as the
  D40 camera chooser (`position: fixed; position-anchor: --dock-chooser;
  position-area: top;` against the persisted `<nav class="dock">`; platform
  light dismiss, Escape and focus return; no script; without anchor
  positioning the browser centres the card). It is a page-owned
  `[data-dock-popover="compose"]` sibling, never inside the persisted nav; the
  live inbox streams its rows with the inbox view. Rows are the viewer's
  verified mutuals only: existing threads first by most recent activity (the
  inbox order), then remaining mutuals without a thread by display name
  (case-insensitive, handle/short-DID fallback). Row language matches the
  inbox rows - 40px proxied `/avatar/<did>` or rich deterministic placeholder chip, display
  name plus `@handle`/short DID - each row one link to
  `/messages/<did>?compose=1` (≥44px hit target, visible focus ring). Long
  lists scroll inside a capped card (`max-height: min(22rem, 50dvh)`,
  `overscroll-behavior: contain`); no search or filter in v1. With no mutuals
  the card shows `your circle is empty` / `invite a friend to start
  messaging.` and an `invite friends` link to `/profile`.
- **Camera chooser (D40):** the `/stories` centre camera button is a native
  HTML popover trigger (`popover` / `popovertarget`) with a compact centered
  vertical pill above the dock holding two 44px icon buttons stacked top to
  bottom (camera for `take a photo`, gallery icon for `choose from gallery`,
  both with visually hidden accessible names); the platform provides light
  dismiss, Escape and focus return (no script). The pill and the dock share
  the same `--dock-bg`/`--dock-border`/`--dock-shadow`/`--dock-blur` glass
  treatment. It is a page-owned sibling of the persisted nav on
  `/stories`. Two `<label>` rows wrap visually hidden native file inputs
  (`name="image"`, `form="<prefix>story-composer-form"`): `take a photo`
  carries `accept="image/*"` + `capture="environment"` so iOS honours capture
  and opens the camera directly instead of showing its own photo-or-library
  menu (camera captures return JPEG; `choose from gallery` keeps
  `accept="image/jpeg,image/png,image/webp"` so Safari transcodes HEIC picks),
  and `choose from gallery` has no capture. On desktop
  (`(hover: hover) and (pointer: fine)`) the same two-row chooser opens the
  normal file dialog (`capture` is ignored). Touch taps always take the
  native input path; only mouse/fine-pointer clicks (and not coarse-pointer
  or touch-capable devices) take the popup-first desktop path. Either row
  feeds the existing `StoryComposer` popup below. D43 narrows it to `/stories`:
  the inbox no longer renders the chooser or the D41 S2 static
  `StoryComposer` root (story posting returns to `/stories`).
- **Composer popup (`StoryComposer`):** D46 photo-first glass sheet in-page
  `role="dialog"` `aria-modal="true"` overlay (`position: absolute; inset: 0;
  z-index: 20`) over the locked `.app-shell`, scrim `--glass-scrim-card` with
  an 8px backdrop blur. On mobile/touch it is a bottom sheet (`align-items:
  end`, 12px/10px outer padding, grip handle visible) with a gentle
  `composer-panel-in` 220ms rise (reduced-motion collapses it); desktop
  centers it with the space-6/space-5 safe-area padding. Panel
  `width: min(var(--size-composer-w), 100%)` (350px), `max-height: 100%`,
  overflow hidden, radius 28px mobile / 32px desktop, accent-mixed hairline
  border and layered `--shell`/`--shell-2` surface with radial
  `--brand-spark-one/two` pastel glows and dock shadow. Measured: mobile
  **350×602.8 at (20,229.2)** with preview / **350×369.2 at (20,462.8)**
  file-only on 390×844; desktop **350×711.2 at (545,94.4)** with preview /
  **350×369.2 at (545,265.4)** file-only on 1440×900. Header: `new story`
  accent eyebrow (`new story`), a visually hidden `Share a story` heading for
  the dialog's accessible name, and a 44px circular `Close composer` link
  (`data-composer-close`, same close/clear/focus-return as Cancel; navigates
  to `cancelHref` without JS). Content: preview stage
  `clamp(210px, 42dvh, 330px)` desktop / `clamp(190px, 40dvh, 310px)`
  mobile, 20px/18px radius, gradient vignette and glass sparkle `preview`
  tag; desktop file selector styled as a dashed glass field with gradient
  file-selector button (hidden on mobile/touch once `data-has-file="true"`);
  caption field 48px rounded glass input with accent sparkle icon, 16px
  mobile/touch floor, `maxlength="200"`, `enterkeyhint="done"`; primary
  `Post story` gradient pill (`--action-a` → `--action-b`, `--ink-on-accent`,
  arrow icon) paired with a ghost `Cancel` pill (both ≥46/48px); glass note
  callout with shield-check icon and the approved-friends/24h/not-encrypted
  copy. Hidden D32
  `submissionId` stays on the form; submit locks via `data-submitting`,
  `aria-busy`, disabled button (0.6 opacity, progress cursor) and clears on
  bfcache `pageshow`; validation errors keep the popup open with the error
  copy as a `role="alert"` child (danger-token glass callout), preserving the
  posted id.
- **Progressive script (inline, vanilla, no framework/fetch/external URL):**
  change on chooser/popup file inputs previews the first file (revoking old
  object URLs), clears sibling inputs and opens the popup; mouse/fine-pointer
  clicks on desktops open the chooser popover and the normal file dialog from
  either row (touch taps always stay on the native input path); Cancel,
  the header close link, Escape or backdrop close, clear inputs/preview and
  restore focus; Cancel/close keep modifier/middle-click navigation native.
  Under D41 its
  initialization runs idempotently on `astro:page-load`: it resolves the
  current `.story-composer` root/form at event time (delegation or
  current-root lookup); D43 keeps the chooser page-owned on `/stories` (so its
  hidden inputs and `data-composer-trigger` labels travel with the page) and
  the same delegation still resolves the current composer root. The composer
  form carries `data-astro-reload`
  so the success redirect's `#story-slide-<slug>` fragment survives. Opening
  is JS-backed (D47; no `<noscript>` fallback): the dock chooser and
  file-change handlers open the popup, while the empty-state CTA
  (`/stories?compose=1`) and a failed POST render the same popup open
  server-side with `data-open="true"`; the separate `?compose=1` composer page
  body is retired. Posting success still redirects to the new story's expanded
  URL; comment and expanded flows are untouched.
- **AA / theming on the popup panel:** D46 uses the D45 palette tokens
  directly: `--shell`/`--shell-2` surface with `--ink` text, `--muted` hints/
  note; primary `Post story` and the file selector button use
  `--ink-on-accent` on the `--action-a` → `--action-b` gradient; validation
  errors use `--danger` on `--danger-bg` (5.71:1 light / 5.52:1 dark). All four
  palettes (pearl-dark/light, sunfade-dark/light) keep the D45 contrast floor
  for text and control boundaries. The scrim is decorative; the opaque glass
  panel carries all text.
- **Tokens (D40, implemented; D43):** D40 replaces the fixed dock values with rem/fluid geometry in `design/tokens.json` and the generated `src/styles/tokens.css`: label `0.875rem` (`typography.sizeBody`), `size.dockH`
  `4rem`, `size.cameraButton` `3.5rem`, `radius.dock` `2rem`, active tab
  dot `size.dockActiveDot` `0.25rem`, dock width `size.dockW`
  `min(15.5rem, calc(100vw - 2rem))` on a
  `1fr auto 1fr` grid; typography sizes are rem at their 16px-root
  equivalents. D35 had set `size.dockW` 286px → 224px and added
  `size.composerW` 350px; `size.composerW`, `radius.card` /
  `radius.cardDesktop`, `elevation.dock`, `glass.scrim.card` and the composer
  popup tokens stay. D43 adds one colour token, `gradient.compose` (foam →
  iris, 135°: light `foam → iris` `#56949F → #907AA9`, dark `#9CCFD8 →
  #C4A7E7`), used by the `/messages` centre button alongside the unchanged
  `gradient.camera`; no geometry token changes.
- **Verification (implemented):** the D40 dock contract is asserted by
  `src/components/stories-dock-composer.unit.test.ts` (two-tab nav,
  `aria-current` + active dot, native popover chooser, rem/fluid geometry,
  no labels/hint/link mode), `mobile-polish.unit.test.ts` (rem/fluid units,
  the single allowed dock `100vw` clamp via `size.dockW`, popover/anchor
  chooser, 16px touch inputs now `1rem`), `shell.unit.test.ts` and
  `profile-hub.unit.test.ts` (the profile no-dock contract). D41 S3 top-bar
  persistence is guarded by `profile-hub`/`view-transitions` units and
  `e2e/18-persist-topbar.spec.ts` (marked `AppTopBar` node identity across
  `/stories` → `/messages` → `/profile` → `/stories`, `aria-current` on
  swaps/back/forward, and native expanded-story/thread bars). D35's composer
  popup checks stand (file-pick preview popup over the locked shell, D32
  lock/preserved id, validation error staying in the open popup, desktop
  popup file selector + Escape, no-JS fallback POST). The implementation
  adds `/messages` inbox dock / thread no-dock coverage
  (`e2e/12-messages.spec.ts`), the `/profile` no-dock checks
  (`e2e/04-profile.spec.ts`) and refreshes the dock-visible screenshot
  baselines from the Linux CI screenshots artifact; real-device
  camera/library sheets (iOS Safari, Android Chrome; iOS capture may deliver
  HEIC) remain a manual follow-up recorded in the task report — Playwright
  cannot open native pickers. D43 adds (implementation slice): units for the
  dual centre/recipient ordering/no-mutuals view model, persisted-nav-only
  contract, `dock-centre-icon` name and centre sync; e2e for the compose
  popover → `/messages/<did>?compose=1` focus/scroll/marker-strip, empty-card
  CTA, no-mutuals popover copy, node identity of `<nav class="dock">` vs
  replaced page-owned popovers, back/forward mode sync, reduced motion and
  no-JS; `/dev/messages` + `/dev/gallery` preview screens and refreshed
  Linux CI baselines (`plan/2026-12-26-compose-message.md`).
