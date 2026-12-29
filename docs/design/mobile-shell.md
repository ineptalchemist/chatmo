# Design: mobile-native app shell

Mobile-native app shell foundation, profile/login/error shell rows and mobile
polish with responsive verification (§12, §12.3, §12.4). Part of the
[design index](../design.md).

## 12. Mobile-native app shell (viewport, safe areas, overscroll)

Added by #81 as slice 1 of the mobile-native shell pass (design decisions
D16/D17 and `design/exports/html/mobile-native/README.md` §3.1, §3.6, §4);
slice 4 (#84) completes the friends, login and error screens (README §3.4–§3.6);
slice 5 (#85) finishes touch, keyboard and native-feel polish and the
responsive matrix (README §3.7, §5–§7, section 12.4).
This supersedes the earlier "no `theme-color`" handoff notes in
[section 7](foundations.md#7-implementation-notes),
[section 8](landing.md#8-sign-in--landing) and
[section 10](profile.md#10-profile-hub-and-friends-formerly-friends).

- **Head (`src/layouts/Base.astro`):** viewport meta (D41 mounts
  `<ClientRouter />` here with `prefetch: false`)
  `width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-visual`
  (zoom stays enabled: never `maximum-scale` or `user-scalable=no`);
  `resizes-visual` keeps the layout viewport (and therefore responsive
  breakpoints/dvh layout) stable while the software keyboard resizes only
  `visualViewport` on both iOS Safari and Android Chrome. Light/dark
  `theme-color` metas `#FAF4ED` / `#191724`; one inline
  progressive-enhancement script adds `html.js` (re-applied after D41 swaps)
  and syncs `--app-height`, `--app-offset-top`,
  `--keyboard-inset` (px of visible viewport covered by the keyboard) and
  `html[data-keyboard-open]` from `visualViewport` on `resize`/`scroll` and
  focus changes, skipping while `visualViewport.scale !== 1` so pinch zoom is
  untouched and pausing while the expanded legacy story viewer owns the
  viewport (it pins its own height and lifts the reply bar above the
  keyboard). Under D41 it is also re-invoked on `astro:page-load`, because a
  ClientRouter swap replaces every `<html>` attribute (wiping the inline
  styles) and does not re-run the inline script. Without JavaScript the
  `100dvh` fallback keeps every screen usable. `Base.astro` also mounts the
  D41 `<ClientRouter />` (`prefetch: false`) and `keyboard-reveal.ts`
  (`startKeyboardReveal`) which scrolls focused fields into view inside their
  inner scroller and keeps bottom-pinned scrollers (threads, chats, composer
  and form pages) anchored to their newest/end content when the keyboard
  opens. Live D46 `/stories` pins its card/dock/dvh geometry to the
  pre-keyboard shell height (`.stories-screen[data-keyboard-open]`,
  `--stories-layout-h`) and lifts only the reply dock above the keyboard;
  `/messages` keeps the expanded card fitted 8px above the lifted composer.
  `/invite/[id]` and `/native/callback` do not use `Base`.
- **Root contract (`src/styles/global.css`):** `:root` defines
  `--safe-top/right/bottom/left` from `env(safe-area-inset-*, 0px)`,
  `--app-height: 100dvh`, `--app-offset-top: 0px` and `--keyboard-inset: 0px`. `html` and `body` are
  `block-size: 100%`, `background: var(--color-bg)` and
  `overscroll-behavior: none`; `body` is `overflow: hidden`; `html` keeps
  `-webkit-text-size-adjust: 100%`, `-webkit-tap-highlight-color: transparent`
  and `scroll-behavior: smooth` for in-page anchors.
- **Shell (`.app-shell`):** fixed to the visible viewport
  (`position: fixed; inset-inline: 0; top: var(--app-offset-top, 0px)`), flex
  column, `height: 100vh; height: 100dvh; height: var(--app-height, 100dvh)`
  with matching `max-height`, `overflow: hidden`, `overscroll-behavior: none`,
  `background: var(--color-bg)` and inline safe-area padding
  `padding-inline: var(--safe-left) var(--safe-right)`. The background paints
  edge to edge; the document never scrolls. Every route root uses it:
  `/stories` (`.stories-screen`), `/profile` and `/` (`.page` inside the
  shell), and `ErrorScreen` (404/500). `/friends` only redirects to `/profile`.
- **Inner scrollers:** because the root is locked, inner regions own vertical
  scrolling with `overflow-y: auto; overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch` (login and profile `.page`, the error
  stage, and on `/stories` the `.stories-empty-wrap`, the composer popup's
  `.composer-scroll` and short-height `.rail-body`). The `.stories-screen` shell itself is no longer a
  scroller; slice 3 refines the expanded-story `.expanded-inner` scroller and
  slice 4 the friends/login/error rows; no global `touchmove` blocking applies.
- **Persistent shell and inner-scroll memory (D41):** the router tracks only
  document scroll (always 0 in the locked shell), so a small progressive
  `sessionStorage` script saves and restores inner offsets keyed by
  `pathname+search`: `.page`, `.messages-page`, `.thread-scroll`,
  `.chat-scroll` (scrollTop) and the rail/expanded tracks' horizontal
  `scrollLeft`, restoring after the streamed content resolves. The D40 dock is
  persisted across `/stories` ↔ `/messages`, but under D43 only the
  `<nav class="dock">` pill (tabs + centre button) carries
  `transition:persist="dock"`: the `.story-dock` wrapper and the dock popovers
  (camera chooser on `/stories`, recipient popover on `/messages` inbox) are
  page-owned siblings outside the persisted node so their contents stay fresh
  after a swap. The extracted shared `AppTopBar` (`wordmark` + D35
  `ProfileButton`) is persisted across `/stories`, `/messages` and `/profile`
  with `transition:persist="topbar"`; the dock's active tab and centre mode
  (`popovertarget`, `aria-label`, camera ↔ pencil icon via
  `data-centre-mode`) are synced from `location.pathname` on
  `astro:after-swap` (so the incoming view-transition snapshot shows the new
  icon) and `astro:page-load`, an open dock popover closes on
  `astro:before-swap`, and the shared top bar's per-page metrics plus
  profile-button `aria-current` are synced on `astro:page-load`
  (expanded-story close-link and thread bars stay native without a matching
  persist key; `/dev/*` previews keep server markup). The pill keeps
  `view-transition-name: dock` and the centre icon group carries
  `view-transition-name: dock-centre-icon`, so camera ↔ pencil morphs inside
  the cradle across the tab switch (suppressed under reduced motion). Navigation
  buffers the streamed body (old screen stays until the response completes);
  the D37 skeleton remains a hard-load state. S4 polish (#150) makes the
  buffered navigation legible without changing a pixel: while the next HTML
  is buffering, `swap-polish.ts` (bundled from Base's body script) sets
  `aria-busy="true"` on the outgoing `<main id="main">` and clears it again
  on the swap (`astro:after-swap`/`astro:page-load`), including when a newer
  navigation supersedes the pending one; after a swap whose activated
  control was not in the persisted dock/top bar, focus lands on the new
  `#main` (`tabindex="-1"` in Base, `focus({ preventScroll: true })`,
  `outline: none` so no ring paints), so keyboard and screen-reader users
  land on the new screen instead of nowhere; and Astro's hidden
  `.astro-route-announcer` reads the new page title after each swap, with
  distinct per-page titles (`chatmo — stories/messages/profile` and the
  thread page's streamed `chatmo — chat with <peer>`, falling back to
  `chatmo — chat` for the error state). Reduced-motion swaps keep the
  cross-document `@view-transition` guard (navigation: none under
  `prefers-reduced-motion: reduce`) and still swap cleanly.
  `/login`, `/logout` and
  story/comment POST forms with fragment redirects use `data-astro-reload`;
  message send/delete and `/profile` friend POSTs swap inline. Document lock,
  safe areas, overscroll rules, the `100dvh` fallback and the no-JS path are
  unchanged.

### 12.3 Profile hub (formerly friends), login and errors (slice 4, #84)

- **Profile / login:** `.page` is the flex inner scroll row
  (`flex: 1 1 auto; min-height: 0`) with safe-area padding: profile
  `calc(22px + var(--safe-top)) var(--space-5) var(--space-6)` plus
  `scroll-padding-bottom: var(--space-6)`; login `calc(22px + var(--safe-top))
  var(--space-5) calc(50px + var(--safe-bottom))`. Desktop padding is the
  same layout with safe-area terms (`32px/56px/48px` at zero insets).
  Keyboard hints: login `autocorrect="off"` + `enterkeyhint="go"`; profile
  invite `autocorrect="off"` + `enterkeyhint="send"` (existing
  autocomplete/autocapitalize/spellcheck kept).
- **Profile dock footer (`.friends-dock`) — superseded by D40 (2026-12-26):**
  `/profile` renders no dock; the D35 link-mode dock and its shell footer row
  (previously `flex: none; display: flex; justify-content: center; padding:
  0 var(--space-5) calc(23px + var(--safe-bottom))`, preserving dock top
  `y=736` at 390×844 and `y=792` at 1440×900) are retired. `.page` fills the
  shell with its safe-area padding and no dock clearance. The D40 main-menu
  dock (`stories` | centre | `messages`; camera on `/stories`, compose message
  on `/messages` inbox, D43) is a shell footer row on `/stories`
  and the `/messages` inbox only (see
  [stories-mobile.md §12.6](stories-mobile.md#126-main-menu-dock-camera-chooser-and-composer-popup-d35-d40-100)).
- **Errors:** `ErrorScreen` keeps `.app-shell.error-screen` and makes
  `.error-stage` the flex inner scroller (`flex: 1 1 auto; min-height: 0`)
  with `calc(var(--space-12) + var(--safe-top)) var(--space-5)
  calc(var(--space-12) + var(--safe-bottom))` padding (desktop gutter 56px)
  and `scroll-padding-top/bottom`; the card centers via `margin: auto` so
  short viewports scroll from the top, and the topbar gains safe-top padding.
  Stories rail/expanded/composer scrollers remain slices 2/3; no global
  `touchmove` blocking.
- **Safe-area and layout status:** at zero insets (desktop and normal mobile
  browser tabs) the approved 390×844 geometry and the 1440×900 desktop layouts
  are unchanged. Slice 1 covers the shared foundation; slice 2 adds top-bar
  and dock safe-area padding and the rail's container sizing; slice 3 adds the
  mobile expanded scrollport/sticky bar; slice 4 covers the profile/login/error inner scrolls, profile footer dock (retired by D40) and safe padding; slice 5 (#85) adds the
  touch, keyboard and native-feel polish and responsive verification in
  section 12.4.
- **Verification:** `src/layouts/shell.unit.test.ts` guards the viewport meta,
  both theme-color metas, the inline viewport sync script (including the D41
  `astro:page-load` re-sync), the `global.css`
  root/shell contract and `.app-shell` usage on all route roots;
  `src/components/stories-rail.unit.test.ts` guards the slice 2 rail container,
  shared `--rail-card-w` formula, aspect ratio, scrollers and short-height
  fallback. The shell unit tests also guard the #84 friends/login/error
  inner-scroll, profile dock-footer (retired by D40) and keyboard-hint rules.
  `e2e/03-shell.spec.ts`, `e2e/09-stories-rail.spec.ts` and
  `e2e/07-stories-expanded-mobile.spec.ts` assert the document is locked
  (`documentElement.scrollHeight === body.scrollHeight === innerHeight`),
  exact 390×844 card geometry and indicator alignment, continuous card
  scaling at 375×667, 360×640 and 320×568, the 153×240 landscape floor with an
  inner-scrolling rail body, unchanged 1440×900 card geometry, and locked
  composer/expired/no-mutuals states at those sizes. Expanded-story checks
  add 390×844, 375×667, 360×640, 320×568, landscape 844×390 and a short
  keyboard-open viewport, with the sticky comment bar pinned while
  `.expanded-inner` scrolls and zero/many comments and long captions covered;
  desktop expanded geometry and screenshot geometry are unchanged. Remaining
  viewport-matrix checks cover `/` (including alert/notice markers), 404
  (signed in and out), 500, `/stories`, the composer and `/profile` (the
  former `/friends` hub, D35) at 390×844, 375×667, 360×640, 320×568,
  844×390 and 1440×900, plus friends
  states/long-list overflow, dock footer geometry (the D35 profile row is
  retired by D40; `/stories` and the `/messages` inbox carry the main-menu
  dock), inner-scroll padding/overscroll and desktop 1440×900
  login/profile geometry.

### 12.4 Mobile polish and responsive verification (slice 5, #85)

- **Touch controls:** `button, a, input, select, textarea` get
  `touch-action: manipulation` (double-tap zoom dropped, pinch zoom kept).
  D18 adds exactly one scoped `touch-action: none` rule: the mobile chat
  sheet header `.sheet-head` (vertical drag-to-collapse surface); never
  html/body/the page or a scrolling list; D18 also sets `touch-action: pan-x`
  on the mobile photo (peek) / `pan-y` at comments detent, `pan-y` on the
  track while the sheet is open and on `.chat-scroll`. `-webkit-tap-highlight-color: transparent`
  is paired with unconditional `:active` pressed states:
  `button:not(:disabled):active, a:active, select:active { filter:
  brightness(0.95) }` plus component states (`.story-card:active` 0.97,
  `.close-link:active::before` 0.94, camera/send/rail/expanded/error CTAs
  0.95, `.dock-label:active` text colour). The visible `:focus-visible` ring
  stays unconditional.
- **Hover gating:** every hover-only visual rule — global `a:hover` /
  `button:hover` and the scoped hover states on dock labels, close link,
  rail/expanded arrows, story cards, composer cancel/back, friends controls,
  login/empty/error CTAs and the desktop neighbor-slide preview — sits inside
  `@media (hover: hover) and (pointer: fine)` so a tapped control does not
  stay hovered on touch.
- **Selection:** `user-select: none` only on chrome/cards (`.topbar`,
  `.landing-header`, `.error-topbar`, `.dock`, `.story-indicator`,
  `.stories-indicator`, `.story-card`, `.story-rail`, `.story-image`,
  `.story-carousel`, `.sheet-head`, `.chat-handle`); comments
  (`.stories-comments`, `.comment-text`), captions/
  alt text (`.story-card .caption`, `.story-card .alt-text`), error copy
  (`.error-card`) and form inputs stay explicitly `user-select: text`.
  `body` never disables selection.
- **Inputs and keyboard hints:** the 16px touch input floor is unchanged
  (`(max-width: 1023px), (hover: none)` and the 1099px/gallery equivalents).
  Hints: comment input `enterkeyhint="send"`, `autocorrect="off"`,
  `autocapitalize="sentences"`, `autocomplete="off"`; friends invite
  `autocorrect="off"`, `enterkeyhint="send"`; login handle
  `autocorrect="off"`, `enterkeyhint="go"`; composer caption
  `enterkeyhint="done"`, `autocapitalize="sentences"`, `autocomplete="off"`.
- **Overscroll and focus padding:** horizontal tracks `.rail-track` and
  `.expanded-track` contain x-overscroll; all inner vertical scrollers carry
  `overscroll-behavior: contain` with matching `scroll-padding-bottom`
  (stories empty/composer, short-height rail body, friends/login `.page`,
  error stage, expanded chat `.chat-scroll`). D18 replaces the D17
  `.expanded-inner` scrollport with the chat sheet `.chat-scroll`; the
  reduced-motion rule also snaps the sheet (`transition: none !important`)
  with no haptics (`navigator.vibrate` never used).
- **Fluid width fallbacks:** mobile card/composer/empty/comments widths use
  `min(350px, 100%)` (parent content width, safe-area aware) instead of
  `100vw`; the live mobile rail keeps its container-query formula (`100cqw`/
  `100cqh`, aspect ratio 306:480) and D18's mobile expanded geometry derives
  from the shell insets/height (`--photo-inset: 8px`, `--sheet-height: 72%`,
  floating bar `min(350px, 100% - 40px)`) with no per-viewport shape table.
  D40 (2026-12-26) adds the one deliberate viewport-derived width: the
  main-menu dock is `min(15.5rem, calc(100vw - 2rem))` on a `1fr auto 1fr`
  grid with rem geometry (label `0.875rem`, height `4rem`, camera `3.5rem`,
  radius `2rem`, active dot `0.25rem`); it is the only allowed `100vw` clamp
  (the no-`100vw` guard excludes the dock), and browser zoom stays enabled
  (viewport meta unchanged, never `maximum-scale`/`user-scalable=no`).
- **Breakpoint audit:** every discrete query is a structural mode switch or a
  documented overflow/readability fallback; there are no per-device width or
  size tables:
  - `min-width: 1024px` / `max-width: 1023px` and the matching
    `@container expanded-viewport` / `@container expanded (min-width: 720px)`
    queries are the desktop vs mobile structural switch for stories chrome,
    the 1440×900 desktop layout and the desktop expanded overlay.
  - `min-width: 1100px` is the existing friends/login two-column desktop mode
    (and `max-width: 1099px` the touch input floor).
  - `max-height: 559px` is the landscape/small-window overflow fallback only
    (the rail body scrolls inside the locked shell at the 153×240 floor).
  - `(hover: none)`, `(hover: hover) and (pointer: fine)`,
    `prefers-reduced-motion` and `prefers-color-scheme` are interaction/theme
    modes, not dimensions.
- **Verification:** `src/styles/mobile-polish.unit.test.ts` guards the
  touch/hover/pressed/selection/reduced-motion contract, keyboard hints,
  scroller overscroll/scroll-padding, fluid formulas, the media/container
  allowlist and the absence of `100vw` clamps (D40's dock
  `min(15.5rem, calc(100vw - 2rem))` is the single documented exception; the
  implementation slice updates that guard). `src/layouts/shell.unit.test.ts`
  and `src/components/stories-rail.unit.test.ts` keep the shell and rail
  contracts. `e2e/03-shell.spec.ts`, `e2e/04-profile.spec.ts`,
  `e2e/07-stories-expanded-mobile.spec.ts`, `e2e/09-stories-rail.spec.ts` and
  `e2e/10-keyboard.spec.ts`
  check `/`, 404 and 500 (signed in/out), keyboard viewport behavior across
  the landing form, story reply/composer, messages composer/thread and profile
  forms (390×844 shrunken to a 390×544 keyboard viewport),
  `/stories` (rail, empty/no-mutuals, expired, composer and expanded
  `?story=`) and `/profile` at 390×844, 375×667, 360×640, 320×568, 844×390
  and 1440×900 for document/body scroll lock, root/body/shell
  `overscroll-behavior: none`, fixed shell height/overflow, exact 390×844
  geometry, computed touch/selection styles, and continuous card/bar scaling
  (aspect ratio + formula) including an unlisted 412×732 viewport. D18 adds
  the mobile expanded photo/sheet matrix (390×844, 375×667, 360×640, 320×568,
  844×390 landscape, 412×732, 390×500 short), axis-lock/threshold/flick/touch
  gestures, focus/inert/:target no-JS fallback, comment-post landing, empty
  chat and desktop chat-panel AA. Verified results and remaining real-device
  caveats are in
  [plan/2026-12-24-expanded-story-redesign.md](../../plan/2026-12-24-expanded-story-redesign.md)
  and [plan/2026-12-24-mobile-polish-verification.md](../../plan/2026-12-24-mobile-polish-verification.md).
