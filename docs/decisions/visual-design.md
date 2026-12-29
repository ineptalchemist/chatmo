# Decisions: visual design

Visual direction, typography and screen design (D19, D21–D28). Status: settled for v1. Part of the [decisions index](../decisions.md); each decision names its revisit trigger. D numbers are stable and referenced across docs and code.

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
(original vs adjusted recorded in `docs/design/foundations.md`).

Because: the owner reviewed the yapchat-design v1-v1.7 exports and approved
v1.7 as the direction to implement; the old direction was explicitly rejected,
and a machine-readable token source keeps Penpot, docs and CSS from drifting.

Revisit when: the exact wordmark typeface is identified (Space Mono is a
stand-in; the owner wants the real face), or the mono-family legibility review
(D2's revisit clause) triggers a change.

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
(see `docs/design-stories.md` section 3 and `docs/design/mobile-shell.md` section 12).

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
- **AA contract and data deviations.** `docs/design/foundations.md` is the AA contract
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

## D45 - Retro-futurist Chatmo UI System direction (2026-12-28)

Decision (2026-12-28, owner direction for the whole-app UI/design pass):

- **Visual authority:** Adopt `Chatmo — UI System` (Penpot file
  `e7772416-37f3-8062-8009-29a0a02fcd3c`, offline snapshot at
  [`design/penpot-exports/chatmo-ui-system/`](../../design/penpot-exports/chatmo-ui-system/README.md),
  rev 498) and the `18-neon-final` responsive HTML/CSS demo
  (`design/experiments/retro-futurist/demo/iterations/18-neon-final/` on
  `chatmo-art-direction`) as the active visual direction for chatmo web,
  superseding the `v1.7/v1.8` `chatmo-design` aesthetic while preserving all
  settled AT Protocol, D34, D39, and D40–D44 functional contracts.
- **Canonical Penpot SVGs:** The three-sparkle wordmark (`19×20` viewBox) and
  three-sparkle profile button (`44×44` hit box, `32px` avatar) from
  `Chatmo — UI System` are canonical and retinted via
  `--brand-spark-one/two/three` across palettes.
- **Four-palette theme + gentle motion (`#144`):** Support `pearl-dark`,
  `pearl-light`, `sunfade-dark`, and `sunfade-light`, plus a `gentle motion`
  preference (`data-reduced-motion`). Persist in cookies (`chatmo_palette`,
  `chatmo_motion`); when unset, default to `pearl-light` / `pearl-dark` from
  `prefers-color-scheme` and motion from `prefers-reduced-motion`. The landing
  page (`/`) keeps the 4-dot theme switcher in its header.
- **Profile vs. Friends/Invites (`#77`, D34, D35):** `/profile` is purely for
  identity and the home-page builder (`name, bio & avatar`, `home page`
  preview). Friend requests, the circle list, and invite links move behind the
  `+` glass action button on `/messages`.
- **Unified expanded story viewer:** Replace separate mobile and desktop
  expanded story layouts with one unified `<dialog class="story-viewer">`
  across mobile and desktop, supporting horizontal swipe/touchpad/Shift+wheel
  navigation and vertical lift-to-reveal underlay chat (`42%`). The chat
  header uses a small comment icon toggle (`aria-pressed`,
  `data-chat-mode="comments|room"`) instead of an author/`your story` pill:
  comments mode stays the default chronological list, and room mode presents a
  DM/group chat with the signed-in viewer's own comments tinted on the right and
  other speakers on the left; it is hidden without JS (comments fallback) and
  scrolls to the newest message on entry.
- **Deferred to a later pass:** `#92` story deletion UI (backend already on
  `main`) and deeper redesigns of `/messages/<did>`, `/profile/home`, and
  `/home/<actor>` (harmonize with the new shell, tokens, and glass primitives in
  this pass).
- **Vocabulary:** Keep `members-only` / `friends-only` in production copy
  (never `private`/`confidential`).

Because: the owner designed the retro-futurist `Chatmo — UI System` direction
to unify mobile and desktop around one responsive shell, four matched palettes,
and tactile console surfaces without maintaining divergent desktop/mobile
viewer layouts.

Revisit when: a design reconciliation arises during slice implementation, `#92`
delete UI or `/messages/<did>` / `/profile/home` / `/home/<actor>` deep passes
begin, or native parity (`#153`) resumes.

