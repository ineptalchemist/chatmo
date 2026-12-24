# 2026-12-24 - mobile polish and responsive verification (#85)

Status: working note for slice 5 of the mobile-native pass (after #81-#84),
design source `/srv/buddy/codebuddy/repositories/yapchat-design/design/exports/html/mobile-native/README.md`
§3.7, §5, §6, §7 and D16/D17. This closes the implementation slices; the
real-device iPhone/Android pass remains a manual follow-up below.

## What changed

- **Touch polish (`src/styles/global.css`):** `touch-action: manipulation` on
  `button, a, input, select, textarea` (never `touch-action: none` on the
  page); unconditional pressed states (`button:not(:disabled):active,
  a:active, select:active` brightness 0.95 plus component `:active` rules for
  story cards 0.97, close link 0.94, dock labels, camera/send/rail/expanded
  buttons); `:focus-visible` outline stays unconditional; `-webkit-tap-highlight-color:
  transparent` unchanged.
- **Hover gating:** every hover-only visual rule (global `a:hover`,
  `button:hover`, dock labels, close link, rail/expanded arrows, story cards,
  composer cancel/back, friends controls, login/empty/error CTAs and the
  desktop neighbor-slide preview) now sits inside
  `@media (hover: hover) and (pointer: fine)`.
- **Selection:** `user-select: none` only on chrome/cards (`.topbar`,
  `.error-topbar`, `.dock`, `.story-indicator`, `.stories-indicator`,
  `.story-card`, `.story-rail`); comments, comment text, comment notes,
  captions/alt text, error copy and form inputs explicitly stay
  `user-select: text`; `body` never disables selection.
- **Keyboard hints:** composer caption adds `enterkeyhint="done"`,
  `autocapitalize="sentences"`, `autocomplete="off"`; comment (`send`,
  `autocorrect=off`, `autocapitalize=sentences`, `autocomplete=off`),
  friends invite (`autocorrect=off`, `enterkeyhint=send`) and login
  (`autocorrect=off`, `enterkeyhint=go`) hints verified as landed in #83/#84.
- **Scrolling:** horizontal tracks contain x-overscroll; stories
  empty/composer, short-height rail body, friends/login `.page`, error stage,
  expanded inner and comments scrollers all have `overscroll-behavior:
  contain` with matching `scroll-padding-bottom` (stories/login gained the
  missing scroll padding). 16px touch input floor and reduced-motion rules
  unchanged.
- **Bug found in audit:** mobile card/composer/empty/comments width fallbacks
  used `calc(100vw - 2 * var(--space-5))`, which ignores the shell's inline
  safe-area padding and could overflow horizontally on notched landscape.
  Replaced with `min(<card width token>, 100%)` (parent content width,
  safe-area aware). No visual change at zero insets.
- **No `design/tokens.json` changes.** No local screenshot baseline
  regeneration; desktop/390×844 geometry is unchanged, so the Linux CI
  `screenshots` job is expected to match existing baselines.

## Responsive rule audit

One continuous formula/container query per fluid component; no per-viewport
shape tables were found or added:

| Component | Fluid mechanism |
| --- | --- |
| Stories rail (`StoryRail` + `.stories-indicator`) | One `--rail-card-w: min(306px, 100cqw - 2*space-5, (100cqh - 32px) * 306 / 480)` on the `rail` size container; card `aspect-ratio: 306/480`; indicator reuses the variable |
| Expanded story (`StoryExpandedDesktop`) | One `--expanded-card-w: min(100cqw - 2*space-5, max(240px, min(350px, (100cqh - 130px) * 350 / 624)))` on the `expanded-mobile` size container; card `aspect-ratio: 350/624`; comments/bar clamp to `min(350px, 100%)` |
| Composer / empty / comments / error / login / friends cards | `min(<design width token>, 100%)` plus flex/grid; friends/login mobile columns are the approved 390 layout, desktop is a structural two-column mode at 1100px |
| Rail/expanded tracks | Flex row with symmetric padding/scroll-padding; cards/slides fill height, scale continuously at every width/height |

Every discrete breakpoint/container query in production CSS (guarded by
`src/styles/mobile-polish.unit.test.ts`) with its justification:

| Query | Where | Justification |
| --- | --- | --- |
| `@media (min-width: 1024px)` / `(max-width: 1023px)` | stories chrome, rail arrows/shadow, card/comment/empty/error desktop rules, expanded carousel shell row | Structural desktop (≥1024) vs mobile mode switch preserving the approved 1440×900 desktop layout |
| `@container expanded-viewport (min-width: 1024px)` / `(max-width: 1023px)` | expanded carousel track and mobile scrollport block | Same structural switch driven by the carousel container so the `/dev/stories` preview frames stay deterministic on any viewport |
| `@container expanded (min-width: 720px)` | desktop expanded overlay (story card scrims/ALT text/comments panel) | Desktop v2 overlay containment mode; never matches the mobile `expanded-mobile` container |
| `@media (min-width: 1100px)` | `/friends`, `/` layout | Existing two-column desktop structural mode (1440×900 board) |
| `@media (max-height: 559px)` | stories rail body + `StoryRail` | Documented landscape/small-window overflow fallback: shell stays locked, rail body scrolls at the 153×240 card floor |
| `@media (max-width: 1023px), (hover: none)` / `(max-width: 1099px), (hover: none)` | global / composer / comment / login / friends inputs | 16px touch input readability floor (iOS focus-zoom guard), not a layout shape |
| `@media (hover: hover) and (pointer: fine)` | global and scoped hover rules | Interaction-mode gate so touch taps do not stick hover |
| `@media (prefers-reduced-motion: reduce)` / `(no-preference)` | global reduced-motion + friends/login active transforms | Accessibility motion preference |
| `@media (prefers-color-scheme: dark)` | `tokens.css` | Theme mode |

No per-device width breakpoints (no 320/360/375/390/412/414/430/768/844
px queries) and no `100vw` layout clamps outside `/dev/stories` preview frames.

## Verified matrix (Playwright, headless Chromium)

Every route/state was exercised at 390×844, 375×667, 360×640, 320×568,
844×390 (landscape) and 1440×900 (desktop) unless noted. Each check asserts
`documentElement.scrollHeight === body.scrollHeight === innerHeight`,
`scrollY === 0`, root/body/shell `overscroll-behavior: none`, shell fixed
with `overflow: hidden` and height equal to `innerHeight`, and the
`--app-height` sync value.

| Route / state | Matrix coverage | Geometry / fluid checks |
| --- | --- | --- |
| `/` sign-in (plus `?error=signin`, `?signedout=1`) | 6 sizes | 390×844 postcard 350×320 at (20,76), sign-in at (20,412); 1440×900 postcard 640×700 at (56,112); inner `.page` scrolls, safe-area padding, 16px input, hints |
| 404 signed out / signed in, `/500` | 6 sizes | centered error card, inner stage scroll, 44px sign-out hit target, focus ring/pressed state |
| `/stories` rail (populated, own + mutuals) | 6 sizes + unlisted 412×732 | 390×844 card 306×480 at (42,114), next card peek 30px, indicator aligned; continuous formula/aspect check at 412×732; landscape 153×240 floor scrolling inside rail body; desktop 360×560 card |
| `/stories` no-mutuals empty | 6 sizes | locked shell, inner `.stories-empty-wrap` scroll, dock visible |
| `/stories` expired + `?compose=1` | 6 sizes | locked shell, inner scroller overscroll/scroll-padding, composer keyboard hints |
| `/stories?story=…` expanded | 5 mobile sizes + 390×500 keyboard-short + 412×732 + 1440×900 lock | 390×844 card 350×624 at (20,106), sticky bar 350×64 at y=750; 375×667 / 360×640 / 320×568 / landscape values; formula-derived card/bar widths and 350:624 aspect at every size; 412×732 formula-derived; desktop 1440×900 geometry unchanged |
| `/friends` | 6 sizes | 390×844 dock y=736, inner `.page` scroll with safe padding, hint attrs; 1440×900 dock y=792, two columns; empty/incoming/pending/mutuals, long-list scroll |
| Touch contract | `/` + `/500` + rail + expanded | computed `touch-action: manipulation` on controls (root not `none`), pressed filter while held, visible keyboard focus outline, `user-select: none` chrome/cards vs `text` comments/captions/error copy/inputs, reduced-motion instant transitions |
| Screenshots | 390×844 and 1440×900 | no baselines regenerated locally; CI `screenshots` job remains the comparator |

Checks run:

- `nix develop -c pnpm check` — 0 errors (1 pre-existing hint in `scripts/local-pds.mjs`).
- `nix develop -c pnpm test` — unit (34 files / 280 tests), protocol (2 files / 17 tests) and node (35 tests) passed.
- `TMPDIR=/tmp nix develop -c pnpm e2e` — 28 Playwright tests passed, 10 CI-only screenshot tests skipped locally.
- `nix develop -c node scripts/check-doc-links.mjs` — relative doc/plan links ok.
- `nix develop -c pnpm tokens:build --check` — no token changes; generated `tokens.css` unchanged.

## Remaining real-device caveats (from handoff README §7)

CI measures headless Chromium at zero safe-area insets; the following still
need a manual iPhone/Android pass before calling native feel fully proven:

- **Pull-to-refresh / rubber-band:** `overscroll-behavior: none/contain` is
  Chrome 63+, Firefox 59+, Safari 16+ with partial iOS Safari behaviour
  (WebKit bug 275947 reports pull-to-refresh not disabled by CSS alone). The
  root is locked and the shell has no root scroll, so pull-to-refresh is not
  reachable on app screens in normal use; verify on a real iPhone before
  relying on it. Do not add a global `touchmove` `preventDefault` workaround.
- **Virtual keyboard:** `interactive-widget=resizes-content` works on
  Chromium Android and Firefox Android; Safari ignores it, so the
  `visualViewport` inline script keeps `--app-height`/`--app-offset-top`
  synced (skipping while `visualViewport.scale !== 1` so pinch zoom is
  untouched). Without JS on iOS Safari the visual viewport may pan when a
  field is focused; the `100dvh` fallback keeps the shell usable. The
  headless 390×500 short-viewport check approximates keyboard-open geometry,
  not real keyboard layering/scroll behavior on iOS/Android.
- **Safe-area insets:** `env(safe-area-inset-*)` is 0 in headless Chromium.
  Notched iPhone/home-screen and Chrome Android edge-to-edge insets need a
  real device check (top bar clears the status area, dock/comment bar clear
  the home indicator, landscape content clears left/right insets). Layout uses
  flow/footer padding rather than fixed-bar padding-bottom changes.
- **Overscroll inside inner regions:** Safari iOS may still show momentum
  bounce inside inner scrollers; this feels native and is acceptable, but
  confirm no white canvas shows (html/body/shell backgrounds paint the theme
  colour).
- **Browser baselines:** `dvh`/`env()` Safari 15.4+, Chrome 108+, Firefox
  101+; `container-type: size` + `cqw/cqh` Chrome 105+, Safari 16+, Firefox
  110+; `100vh`/fallback widths cover older browsers outside the support
  target.
- **Standalone/manifest:** no web app manifest or
  `apple-mobile-web-app-status-bar-style` in this pass; standalone install
  experience is a separate follow-up.
