# Design

Status: settled

The visual direction for chatmo is the **v1.7 mobile system plus v1.8
desktop v2** from the
[`chatmo-design`](https://github.com/ineptalchemist/chatmo-design) project
(design decisions D1–D13; v1.7 approved 2026-12-21, desktop v2 approved as
the desktop target 2026-12-22). This document replaces the earlier warm
"neighbourhood clubhouse" direction in full; the old warm token values are
retired and `src/styles/tokens.css` is generated from
[`design/tokens.json`](../design/tokens.json) by `scripts/build-tokens.mjs`.

- **Design source:** the chatmo-design repository (Penpot file + versioned
  exports `design/versions/v1` … `v1.8`, page `07 Desktop v2`, and the
  hand-authored HTML/CSS reference under
  `design/exports/html/desktop-v2/`). Its exports are the approved look; this
  document and `design/tokens.json` are the implementation contract. The
  hand-authored reference is a read-only geometry/token source — port it to
  our self-hosted fonts, inline SVG, `prefers-color-scheme` and native
  forms/links; never copy its Google Fonts link, theme JS, text glyph arrows
  or unadjusted low-alpha overlay text.
- **Scope:** the stories main screen (rail + mobile expanded + desktop v2
  overlay + dock) is the designed surface; see
  [`design-stories.md`](design-stories.md) for the implementable spec.
  Sign-in / landing (`/`) implements its approved handoff — see section 8.
  The profile hub (`/profile`, D35: read-only identity, friends and settings)
  moves the `09 Friends` handoff to `/profile` — see section 10.

## 1. Mood and Principles

**Mood:** cute, playful, retro-modern — a "lovely little story viewer". Fresh
pastel Rosé Pine-family palette, all-mono typography, tiny sparkles, glass
pills, soft gradients, one restrained concave motif. Frictionless to view and
to share.

**Principles:**

1. **Stories first.** The app opens on a rail of friends' story cards. Every
   other screen is secondary.
2. **Light and dark designed as one pair.** The palette exists in two matched
   themes; nothing is styled for one and translated to the other.
3. **All mono, provisional.** One monospace family carries every text role.
   Two OFL stand-ins are chosen (section 2); the direction is revisited after
   living with it.
4. **Browser-native interaction.** CSS scroll-snap, links and forms only — no
   client framework; the one exception is the expanded carousel's small
   progressive-enhancement script (D27), and every flow still works without JS.
5. **Exclusivity made visible.** No public-network metrics or Bluesky chrome;
   the UI feels like a small circle, not a feed. Access is members-only and
   exclusive.
6. **Calm surfaces, few motifs.** Sparkles, glass pills and the concave dock
   cradle recur; sparkles always ship as a group of 2-3 from the same
   four-point path, never a lone sparkle (D28), and there is no third
   competing shape.

## 2. Typography

All text is monospace. Two self-hosted OFL fonts (files and licences in
`public/fonts/`; no external CDNs):

| Role | Family | Shipped face | Notes |
|---|---|---|---|
| Wordmark (`chatmo`) | Space Mono | Bold 700 | Bold wordmark, top bar (only Space Mono face shipped) |
| All UI and body | DM Mono | Regular 400 / Medium 500 | Everything else; bold requests map to Medium 500 |

The token contract keeps `weightRegular: 400` and `weightBold: 700`.
**DM Mono upstream ships 300 (Light), 400 (Regular) and 500 (Medium) only**;
this repo ships 400 and 500. `src/styles/global.css` declares a `@font-face`
for 400, 500 and a 700 alias that points at `DMMono-Medium.woff2`, so bold
(600–700) requests resolve to Medium 500 without synthetic emboldening —
`500` and `700` render identically. Light 300 is not included.

`src/layouts/Base.astro` preloads the three faces used above the fold:
`SpaceMono-Bold.woff2` (wordmark) plus `DMMono-Regular.woff2` and
`DMMono-Medium.woff2` (body, meta and bold labels) with
`rel="preload" as="font" type="font/woff2" crossorigin`. All four `@font-face`
rules keep `font-display: swap` and stay self-hosted under `public/fonts/`.

**Both families are provisional stand-ins** (design decision D2). The
wordmark is to be replaced by the exact typeface once identified — the design
brief names only "Space Mono (bold wordmark)"; identifying it is a recorded
follow-up, not a settled choice. DM Mono is the body stand-in pending a
legibility review after some use.

### Type scale

Sizes come from the v1.7 desktop exports (24px wordmark) and are approximated
for the 390px mobile frame. Root font size is the browser default; tokens live
in `design/tokens.json` (`typography.*`).

| Token | Size | Line-height | Weight | Used for |
|---|---:|---:|---:|---|
| `sizeWordmark` | 24px (desktop) / 20px (mobile) | 1.2 | 700 (Space Mono Bold) | `chatmo` wordmark + two-sparkle group |
| `sizeMeta` | 12px | 1.2 | 700 → DM Mono Medium 500 | `ACTIVE NOW`, `N from your circle`, time pills — uppercase, letter-spaced |
| `sizeAuthor` | 16px | 1.2 | 700 → DM Mono Medium 500 | Card author names (mobile and desktop rail) |
| `sizeNameplate` | 20px | 1.2 | 700 → DM Mono Medium 500 | Desktop v2 expanded name plate (top-left of the expanded card; 920×584 in the desktop track at 1440) |
| `sizeBody` | 14px | 1.5 | 400 | Comment input and expanded caption (desktop), alerts |
| `sizeInput` | 16px | 1.5 | 400 | Form controls on mobile/touch (prevents iOS focus zoom); desktop stays at `sizeBody` 14px |
| `sizeCaption` | 13px | 1.5 | 400 | Rail-card caption excerpts and mobile expanded caption |
| `sizeDescription` | 13px | 1.55 (`lineHeightDescription`) | 400 | Desktop v2 expanded `ALT TEXT` description |
| `sizeEyebrow` | 9px, 0.8px tracking (`letterSpacingEyebrow`) | 1.2 | 700 → DM Mono Medium 500 | Desktop v2 overlay eyebrows (`ALT TEXT`, `N COMMENTS`) and comment timestamps — uppercase eyebrows, AA contrast enforced despite the small size |
| `sizeComment` | 11.5px | 1.35 (`lineHeightComment`) | 700 name / 400 text | Desktop v2 compact comments panel name and text |
| `sizeHint` | 11px | 1.2 | 400 | `tap/click to share` hint under the dock — uses `muted`; sign-in hint/note/footer |
| `sizeDisplay` | 28px | 1.12 (`lineHeightDisplay`) | 700 (Space Mono Bold) | Sign-in / landing title (`come on in`) on mobile |
| `sizeDisplayDesktop` | 36px | 1.12 (`lineHeightDisplay`) | 700 (Space Mono Bold) | Sign-in / landing title on desktop (≥1100px) |
| `sizePostcardHeadline` | 46px | 1.12 (`lineHeightDisplay`) | 700 (Space Mono Bold) | Desktop landing postcard hero headline |
| `sizeFriendsTitleDesktop` | 46px | 1.12 (`lineHeightDisplay`) | 700 (Space Mono Bold) | Profile hub (`your circle`) title on desktop (≥1100px); mobile reuses `sizeDisplay` 28px |

## 3. Colour

Pastel Rosé Pine family, as a matched light/dark pair
(`palette.light.*` / `palette.dark.*` in `design/tokens.json`). Values are the
D2/D5–D8 decisions cross-checked against colour samples of the v1.5–v1.7 PNG
exports (sampled programmatically, 2026-12-21).

### Palette

| Role | Light | Dark | Use |
|---|---|---|---|
| bg | `#FAF4ED` | `#191724` | Page background |
| surface | `#FFFAF3` | `#1F1D2E` | Cards, pills, glass base |
| text | `#575279` | `#E0DEF4` | Primary text, wordmark |
| ink | `#191724` | `#191724` | Glyphs/icons on pastel fills |
| muted | `#6E6A87` (adj.) | `#908CAA` | Secondary text (AA-adjusted) |
| muted.soft | `#797593` | `#908CAA` (same as muted) | Decorative/large-text only; not the 11px hint |
| berry (accent) | `#933E6E` | `#E390B4` | Links, active row, focus |
| rose | `#D7827E` | `#EBBCBA` | Sparkles, dots, gradient start |
| rose.strong | `#B4637A` | `#EB6F92` | Unread dot; large-text rose |
| iris | `#907AA9` | `#C4A7E7` | Sparkles, gradient end |
| foam | `#56949F` | `#9CCFD8` | Tertiary accent |
| gold | `#EA9D34` | `#F6C177` | Sparkles, badges (decorative) |
| boundary | `#87829F` (adj.) | `#7E7A99` (adj.) | Control borders, ≥ 3:1 |
| hairline | `#E9E2D8` (derived) | `#2A2740` (derived) | Decorative 1px separators |
| danger | `#A03C63` (derived) | `#EB6F92` | Error text |
| danger.bg | `#FBF1F3` (derived) | `#2B1D28` (derived) | Alert background |

The four pastel accents (rose, iris, foam, gold) are decorative in light mode —
they fail 4.5:1 as normal text (`#D7827E` is 2.60:1, `#EA9D34` 2.05:1) and are
never used for body copy, links or labels. In dark mode they all pass AA as
text. Berry is the light-mode accent that carries link and control duty. Deep
variants (`irisDeep #6F5C8A`, `foamDeep #286983`, `goldDeep #8A5B14`) exist in
the token file for the rare case a pastel hue must appear as text in light
mode.

### Glass and gradients

- **Glass pills** (dock, comment bar, arrows, close button): surface colour at
  ~82% alpha over a `backdrop-filter: blur(12px)` of the page, 1px inner
  border at ~35%/18% alpha (`glass.light.*` / `glass.dark.*`). The alpha values
  are approximated — the Penpot exports render the pills near-opaque — and
  verified against the composited fill in `src/styles/tokens.unit.test.ts`
  (light: text 6.94:1, berry 6.35:1, muted 4.92:1; dark: 12.66 / 7.09 / 5.18).
- **Camera/send gradient:** rose → iris at 135° (`#D7827E → #907AA9` light,
  `#EBBCBA → #C4A7E7` dark), sampled from the exports (midpoints read
  `#A57C9C` light / `#D3AFD5` dark).
- **Card art gradients** (fixture scenes only): dusk `#8775AB → #C3A2C1 →
  #DDACC2` with hills `#2F284C`/`#4B3F64`; sea and garden stops are in the
  token file. Live story cards show member photos, never these gradients.
- **Caption scrim:** ink at 63% alpha (`glass.scrim.card`, the AA floor) over
  the lower part of the card; the scrim is 32% of the card height (~153px on
  the 480 mobile card, ~179px on the 560 desktop card) and holds full alpha
  through its lower 60% (bottom ~19% of the card: ~93px mobile / ~108px
  desktop, clearing the author row top — 56px for the avatar/name row, ~66px
  mobile / ~82px desktop with a caption), then fades out over its upper 40%.
  Captions on it use the fixed light `palette.light.surface` `#FFFAF3` in
  **both** themes (never the dark `--color-surface`). Worst case over a pure
  white photo is **4.92:1** (AA); over the fixture art hills ≥ 13.53:1.
- **Time-left pill:** ink at 68% alpha (`glass.pill.time`), urgent `<1h left`
  at 78% (`glass.pill.timeUrgent`), with fixed `#FFFAF3` text. Worst case over
  a pure white photo: 5.86:1 normal, 8.37:1 urgent (both AA).
- **Desktop v2 overlay scrims and comments panel** (expanded card only, ≥1024px):
  two gradients plus the compact comments-panel fill, built from tokens with a
  held full-alpha zone so every text region is covered even over a pure white
  photo — fixed light `palette.light.surface` `#FFFAF3` text throughout, no
  low-alpha timestamps/eyebrows:
  - top (`glass.scrim.top` `rgba(25,23,36,0.63)`, 112px tall, solid to
    `size.scrimTopSolid` 60% = 67.2px; name plate ends at 22+44 = 66px; the
    vertical gradient is horizontally masked to `#000` through
    `size.scrimTopMaskSolid` 45% = 414px at the 920px card width (360px at
    800px) and `transparent` from `size.scrimTopMaskFade` 80% = 736px (640px at
    800px), localizing it behind the top-left name plate and leaving the
    top-center/right image clear; the time pill keeps its own 0.68 fill) —
    **4.92:1** worst case;
  - bottom (`glass.scrim.bottom` `rgba(25,23,36,0.63)`, 200px tall, solid from
    `size.scrimBottomSolid` 30% = 60px; the max 200-grapheme / 4-line ALT TEXT
    block — even at the 1024px card width's 392px text width — starts 66.6px
    into the scrim; horizontally masked to `#000` through
    `size.scrimBottomMaskSolid` 62% = 570px at the 920px card width (496px at
    800px) and `transparent` from `size.scrimBottomMaskFade` 86% = 791px (688px
    at 800px), covering the worst-case ALT TEXT box (ends at 30+526 = 556px at
    1440 and 30+406 = 436px at 1024), and fading out toward the bottom-right
    comments-panel side, whose left edge sits at 576px at 1440 / 456px at 1024
    and which keeps its own 0.72 fill) — **4.92:1** worst case;
  - comments panel (`glass.scrim.panel` `rgba(25,23,36,0.72)`, the 320px
    bottom-right compact panel, 20px corners, D25) — **6.76:1** worst case.
  The reference's 50%-to-zero top gradient, 86% bottom linear fade, 0→74%
  right gradient and full-height right comments column (with 55%/42% low-alpha
  eyebrow/timestamp text) fail AA over bright photos and were replaced by
  these strengthened tokens plus the compact bottom-right panel (D25); the
  hairline under the comments eyebrow and the panel border use the decorative
  `glass.scrim.overlayHairline`.

### Contrast (WCAG 2.1 AA)

Computed with the WCAG relative-luminance formula (scripted check,
2026-12-21). Target: ≥ 4.5:1 normal text, ≥ 3:1 large text (≥ 18.66px bold /
24px normal) and non-text UI boundaries.

| Pair | Light | Dark | Status |
|---|---:|---:|---|
| text on bg | 6.66:1 | 13.39:1 | Pass AA |
| text on surface | 7.00:1 | 12.50:1 | Pass AA |
| muted (adj.) on bg | 4.72:1 | 5.48:1 | Pass AA |
| muted (adj.) on surface | 4.96:1 | 5.12:1 | Pass AA |
| berry on bg | 6.09:1 | 7.50:1 | Pass AA |
| berry on surface | 6.41:1 | 7.00:1 | Pass AA |
| accent-ink (`surface`) on berry | 6.41:1 (light, on `#933E6E`) | 7.00:1 (dark, on `#E390B4`) | Pass AA |
| rose.strong on bg | 3.84:1 | 6.07:1 | Large text/UI only (light) |
| ink on camera gradient | 6.21→4.66:1 (start→end) | 10.45→8.43:1 | Pass AA |
| boundary on bg | 3.36:1 | 4.31:1 | Pass AA non-text |
| boundary on surface | 3.53:1 | 4.03:1 | Pass AA non-text |
| danger on danger.bg | 5.71:1 | 5.52:1 | Pass AA |
| text on glass composite | 6.94:1 | 12.66:1 | Pass AA |
| berry on glass composite | 6.35:1 | 7.09:1 | Pass AA |
| muted on glass composite | 4.92:1 | 5.18:1 | Pass AA |
| fixed light surface on caption scrim (worst case, white photo) | 4.92:1 | 4.92:1 | Pass AA |
| fixed light surface on time pill (worst case, white photo) | 5.86:1 | 5.86:1 | Pass AA |
| fixed light surface on urgent time pill (worst case, white photo) | 8.37:1 | 8.37:1 | Pass AA |
| fixed light surface on desktop v2 top scrim / name plate (worst case, white photo) | 4.92:1 | 4.92:1 | Pass AA |
| fixed light surface on desktop v2 bottom scrim / ALT TEXT (worst case, white photo) | 4.92:1 | 4.92:1 | Pass AA |
| fixed light surface on desktop v2 compact comments panel fill (worst case, white photo) | 6.76:1 | 6.76:1 | Pass AA |
| fixed light surface on postcard badge (`glass.scrim.card`, worst case, white art) | 4.92:1 | 4.92:1 | Pass AA (10.06:1 over the actual badge sky) |
| fixed light surface on dusk postcard copy / mobile caption art | 9.14:1 | 9.14:1 | Pass AA (desktop copy block worst case; 10.33:1 mobile caption) |
| ink on fixed avatar pastels (gold / foam / rose) | 10.77 / 10.37 / 10.45 | 10.77 / 10.37 / 10.45 | Pass AA (decorative `aria-hidden` row) |

**Adjusted values (original mockup → shipped token):**

- Light muted `#797593` (4.02:1) → **`#6E6A87`** (4.72:1 on bg, 4.96:1 on
  surface). The original stays as `muted.soft` for decorative/large text only
  and is **not** used for the 11px dock hint (`StoryDock` uses `muted`); dark
  `muted.soft` follows dark `muted` (`#908CAA`).
- Light control boundary was unsampled in the exports → **`#87829F`** chosen
  for ≥ 3:1 (dark `#7E7A99`).
- Light danger was unsampled → **`#A03C63`** on `#FBF1F3` (berry-family).
- Dark tokens are unchanged from the mockups; every dark pair above passes.
- The pastel camera gradient keeps white off it: the camera/send glyph is
  **ink `#191724`** in both themes (≥ 4.66:1), not white (2.84:1 light).
- The caption scrim and time pills were strengthened from the approximated
  45%/55% alphas after review found the earlier worst case was 2.79:1 over a
  white photo; 68% (urgent 78%) meets AA in the worst case and the solid text
  region is asserted in `src/styles/tokens.unit.test.ts`. J10/D26 lowered the
  caption scrim to the 63% AA floor (4.92:1 worst case) and tightened its
  geometry to 32% of the card; the time pills keep 68% / 78%.
- **Desktop v2 overlays** (top/bottom gradients, `ALT TEXT` body,
  comments panel names/timestamps/text) follow the same worst-case AA rule:
  the hand-authored reference's low-alpha text (e.g. 55% eyebrow, 42%
  timestamp) and faint gradients were replaced by fixed light `surface`
  `#FFFAF3` text over the scrim tokens above (`glass.scrim.top`/`bottom`, held
  solid across each text region) and the compact bottom-right
  `glass.scrim.panel` comments panel (D25); J10/D26 lowered the top/bottom
  scrims to the 63% AA floor and tightened them to 112px/200px with
  60%/30% vertical holds, and the J10 follow-up masks them horizontally
  (`size.scrimTopMaskSolid/Fade` 45%/80%, `size.scrimBottomMaskSolid/Fade`
  62%/86%) so full alpha stays behind the name plate / ALT TEXT and the right
  side is clear except the time pill and panel. J11/D27 keeps the same scrim
  tokens and holds inside the narrower 920×584 desktop track card (fine for
  the 200-grapheme four-line ALT block at 1024's 800×584 card); the gradient
  geometry guard, horizontal-mask geometry guard, panel/ALT/nameplate budget at
  1024 and 1440, and composite ratios are asserted in
  `src/styles/tokens.unit.test.ts` (4.92:1 / 4.92:1 / 6.76:1 over white). The
  expanded card itself has `box-shadow: none` (D25) in both the track and
  near-fullscreen states; rail cards keep the lighter
  `elevation.desktop.card` (`0 6px 16px`, D26).
- **Sign-in / landing** (section 8): light muted `#797593` → shipped `#6E6A87`
  (4.72:1 on bg); light 9px eyebrow rose `#D7827E` (2.74:1 on surface) →
  `berry` `#933E6E` (6.41:1); light submit label `#FFFAF3` on the rose→iris
  gradient (2.74→3.65:1) → ink `#191724` in both themes (6.21→4.66:1 light);
  input border low-alpha edge → `boundary` (3.53:1 on surface light / 4.03:1
  dark); form controls 13px/14px/15px → `sizeInput` 16px mobile/touch and
  `sizeBody` 14px desktop; hint/lede/note/footer sized on the type scale at
  full opacity; postcard badge fill 45% → `glass.scrim.card` 63% (4.92:1
  worst case over white). Full values and ratios are recorded with the
  sign-in contract below.

## 4. Spacing, Radius, Border, Elevation, Motion

All in `design/tokens.json`; `scripts/build-tokens.mjs` emits the CSS custom
properties into `src/styles/tokens.css`.

- **Spacing:** 4px base scale — 4, 8, 12, 16, 20, 24, 32, 48px. Screen
  paddings come from the export geometry (mobile rail card 306px wide at
  x=20-ish; desktop gap 32px).
- **Radius:** card 26px on mobile (full rounded corners since v1.1, no notch);
  desktop v2 cards (carousel and expanded overlay) use 30px
  (`radius.cardDesktop`), dock / comment bar 32px (fully rounded 64px-tall
  pills), time pill / camera button / dots `9999px`, non-pill controls 12px.
  **Concave cradle:** the dock's scoop around the camera button (~24px) is the
  single intentional concave motif.
- **Border:** 1px everywhere; hairlines use `hairline`, control boundaries use
  `boundary` (≥ 3:1). Focus rings are 2px.
- **Elevation:** mobile keeps the soft `0 8px 24px` dock/comment-bar shadow
  and the camera button's rose halo ring (`elevation.dock` / `glow`). Desktop
  v2 (≥1024px) uses the reference's shadow set, each with a dark override in
  the `prefers-color-scheme` block (all emitted from `elevation.desktop` /
  `elevation.dark.desktop` as `--elevation-desktop-*`):
  - `card`: `0 6px 16px rgba(87,82,121,0.10)` / dark `rgba(7,6,12,0.28)` — a
    small soft lift on desktop carousel (rail) cards (D26; toned down from the
    reference's `0 24px 52px` 0.16/0.5); the expanded overlay card has no drop
    shadow (`box-shadow: none`, D25);
  - `dock`: `0 12px 32px rgba(87,82,121,0.16)` / dark `rgba(7,6,12,0.5)` —
    desktop dock and comment bar;
  - `arrow`: `0 6px 18px rgba(87,82,121,0.14)` / dark `rgba(7,6,12,0.4)`;
  - `close`: `0 4px 14px rgba(87,82,121,0.14)` / dark `rgba(7,6,12,0.4)`;
  - `camera`: `0 8px 26px rgba(144,122,169,0.38)` / dark `rgba(196,167,231,0.38)`;
  - `send`: `0 5px 16px rgba(144,122,169,0.3)` / dark `rgba(196,167,231,0.3)`.
- **Sign-in / landing (`elevation.login.*`, always on at `/`):** the handoff's
  pair `hero` `0 18px 40px rgba(87,82,121,0.16)` / dark
  `rgba(7,6,12,0.5)`, `card` `0 16px 40px rgba(87,82,121,0.13)` / dark
  `rgba(7,6,12,0.45)`, `button` `0 8px 22px rgba(144,122,169,0.32)` / dark
  `rgba(196,167,231,0.32)`.
- **Friends (`elevation.friends.row`, `/profile`):** `row`
  `0 12px 30px rgba(87,82,121,0.11)` / dark `rgba(7,6,12,0.4)` for the list
  cards (handoff `--shadow-small`, which differs from the sign-in card
  shadow); the invite card reuses `elevation.login.card` and the gradient
  send/accept buttons reuse `elevation.login.button`.
- **Motion:** rail step 320ms, expand 300ms push-up, collapse 260ms
  push-down, hover 150ms — all ease-out; J11/D27 adds `motion.focusFade`
  240ms for the active/inactive chrome opacity fade and `motion.focusMove`
  320ms for the desktop expanded track's scroll-focus scale/opacity/filter
  transition. `scroll-snap-type: x proximity` keeps native momentum scrolling
  on the rail; the expanded story carousel uses `scroll-snap-type: x mandatory`
  with one full-width slide per story on mobile and one continuous centered
  track of real slides on desktop (D24/D27). Both carousels center their first
  item at initial load (symmetric padding); the expanded desktop script's
  scroll focus and near-fullscreen transitions are progressive enhancement and
  collapse under `prefers-reduced-motion: reduce`.
- **Cross-document page transitions (D37, #107):** navigation stays
  browser-native with zero client JS. `src/styles/global.css` opts into
  cross-document View Transitions (`@view-transition { navigation: auto; }`)
  and turns them off under `@media (prefers-reduced-motion: reduce)` with
  `@view-transition { navigation: none; }` (the global animation/transition
  collapse does not cover view-transition pseudo-elements). Only the wordmark
  (`wordmark`) and the bottom dock (`dock`) share stable
  `view-transition-name`s; everything else crossfades. Browsers without
  cross-document View Transitions ignore the at-rule and keep instant
  navigation. MDN lists `@view-transition` as Baseline 2026 (newly available
  since December 2026) — <https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@view-transition>
  (checked 2026-12-25). No Astro `<ClientRouter/>`, server islands or
  speculation prefetch are used (D37).

## 5. Light / Dark

Both themes activate from `prefers-color-scheme` only — **no manual toggle**
(deferred as low-priority future work). Every role above is defined per theme;
the only theme-independent colours are the pastel-fill inks (`#191724` works
on pastel fills in both themes). Story-card art (member photos, or the fixture
scene gradients in dev mode) is theme-independent by design.

## 6. Accessibility

- **Contrast:** the table in section 3 is the bar; AA everywhere (light
  primary text 6.66:1, dark 13.39:1 (AAA)).
- **Hit areas:** every interactive target is at least 44×44px (`size.hitTarget`
  44px), including dock labels (padded to the full 64px dock height), rail and
  expanded-carousel arrows, the near-fullscreen collapse button, close button
  (visual 32px mobile / 36px desktop circle in a padded 44×44px hit box) and
  comment send button (44px mobile / 48px desktop).
- **Focus:** `:focus-visible` gets a 2px berry ring with 2px offset on every
  interactive element; the rail cards, close link and comment input included.
  The slide-width comment bar draws one ring around the whole bar on
  `:focus-within` (reference treatment) instead of a doubled ring on the
  input. The expanded carousel track is focusable (`tabindex=0`) so arrow keys
  scroll horizontally and snap, and the comments panel (desktop bottom-right
  overlay panel and capped mobile list, D25) is a labelled, focusable
  (`tabindex=0`) native scroll region so comments beyond the first four can be
  scrolled with the keyboard. On desktop ArrowLeft/ArrowRight step the
  expanded carousel when focus is not in a field; Escape restores
  near-fullscreen.
- **Reading order (expanded view):** one responsive DOM per slide — card
  (+ desktop `ALT TEXT` section labelled "Alt text") → comments section
  (labelled `N COMMENTS` / `Comments`) → comment bar; the mobile layout
  visually re-orders the comment bar above the comments panel with CSS `order`
  only, so there is a single `#comment-text` control on the selected slide
  (other slides use `comment-text-<slug>`) and no duplicate forms or ids. The
  carousel is a labelled region (`aria-label="Expanded stories"`,
  `aria-roledescription="carousel"`) with grouped/labelled slides
  (`aria-roledescription="slide"`, `Story N of M: <author>`); desktop
  prev/next links carry descriptive `Previous/Next story: <author>` labels
  and are hidden/`aria-disabled` at the first/last slide (clamped, no
  wrap-around). `data-active`/`data-selected` mark the centered desktop slide;
  inactive neighbors are dimmed/scaled with their chrome faded out, and their
  pointer-events removed, while the active slide stays fully readable.
- **Reduced motion:** under `prefers-reduced-motion: reduce`, all
  transitions/animations collapse to ≤ 0.01ms, the rail and expanded carousel
  keep instant scroll-snap positioning and the J11 script uses instant (`auto`)
  scrolling instead of smooth — both remain fully usable without motion.
  Inactive neighbor cards are dimmed/recessed only as visual focus styling and
  stay real focusable slides (click or arrow to center); near-fullscreen keeps
  the same controls and content, returns focus to the track after the collapse
  button hides, and never traps focus.
- **Non-text contrast:** control boundaries (`color.boundary`) ≥ 3:1;
  decorative hairlines and glass inner borders are exempt as non-control
  decoration. Camera/send glyphs use ink on the pastel gradient for ≥ 4.5:1.
  The unread dot is deferred (no seen/unread state yet); when it ships it must
  have a text/aria twin, never colour-only.

## 7. Implementation notes

- `design/tokens.json` (W3C DTCG draft format) is the source of truth;
  `scripts/build-tokens.mjs` generates `src/styles/tokens.css` from it. Values
  are never hand-tuned in CSS; changes go through the token file and this
  document. The generator rejects missing groups, object-valued tokens,
  unresolved `{}` aliases, unknown `$type` values and light roles without a
  dark counterpart, with a clear error. The generic leaf walker emits the new
  desktop v2 size/typography/radius tokens, the `glass.scrim.*` overlay
  colours and the `elevation.desktop.*` light/dark shadow set without
  generator special-casing.
- The desktop v2 expanded overlay is switched by the slide's CSS container
  query (`@container expanded (min-width: 720px)`) on `StoryExpandedDesktop`,
  so the same DOM renders mobile v1.7 in a 390px preview frame (350px card)
  and desktop v2 in the 1440px preview frame or live viewport (800–920px
  slide); `StoriesTopBar` and the expanded carousel (`StoryExpandedCarousel`,
  `StoryExpandedDesktop` per slide) share one grid cell on desktop so the card
  lands at y=112 at 1440×900. J11/D27 makes the desktop track continuous:
  `--expanded-slide-w: min(920px, track width - 224px)` with 28px gap and
  symmetric track padding/scroll-padding, so at 1440 the active card is
  920×584 at x=260/y=112 with real 28px-gap neighbors visible at both edges
  (800×584 at x=112 and ~84px neighbor visibility at 1024); card, comment bar
  and comments panel fill the slide (`--expanded-card-w: 100%`), the bar sits
  at y=716 (920×64) and `size.expandedDesktopBottom` 120px keeps the 1440×900
  flow at 900px. D25 moved desktop comments into a 320px rounded ink panel
  anchored 24px right / 20px bottom inside the expanded card (capped at 220px,
  first four visible, rest scroll inside; the bottom-left ALT TEXT block
  reserves its width), removed the right-edge scrim and set `box-shadow: none`
  on the expanded card; mobile comments below the card cap at 254px with
  internal scroll. D26 lowered the rail card shadow and the three card scrims
  to the 63% AA floor, tightened the rail and overlay scrim geometry and
  localized the expanded top/bottom scrims horizontally
  (`size.scrimTopMaskSolid/Fade`, `size.scrimBottomMaskSolid/Fade`) behind the
  name plate and ALT TEXT. D27 retires D26's decorative peeks, adds the
  continuous track's scroll focus (active slide full scale/opacity/chrome;
  neighbors scale 0.93 / opacity 0.62 with faded chrome, hover 0.95 / 0.84),
  carousel-level clamped 24px-edge arrows, keyboard stepping, and
  click-to-expand near-fullscreen (fixed glass-blurred overlay; card
  `min(1320px, viewport - 48px)` × `calc(100dvh - 120px)` at y=16 with the
  matching comment bar visible below, 44px collapse button beside the time
  pill, Escape/collapse/backdrop restore).
- Both carousels are browser-native scroll-snap: the rail centers its first
  card with symmetric start/end padding `(track width - card width) / 2`, and
  the expanded track centers its first slide at scrollLeft 0 (full-width mobile
  slides; symmetric padding on the desktop continuous track). A selected
  expanded slide is centered through the canonical URL
  `?story=<repo>/<rkey>&carousel=1#story-slide-<slug>` (a clean `?story=` GET
  redirects once; the marker prevents a redirect loop because fragments are
  never sent to the server). J11/D27 adds one tiny inline vanilla script as
  progressive enhancement only (center hash/selection, rAF scroll focus +
  arrow/hash sync on live `/stories`, keyboard stepping, neighbor click focus,
  near-fullscreen); without JS the anchors, snap, forms and CSS selected/
  `:target` styling still work. No fetch, no framework, no client router.
- Fonts are self-hosted (Space Mono + DM Mono, OFL licences) with
  `font-display: swap` and a `ui-monospace` fallback stack; `Base.astro`
  preloads Space Mono Bold and DM Mono Regular/Medium. The wordmark
  family is provisional pending the exact-typeface follow-up. `public/fonts/README.md`
  records the shipped weights and the DM Mono 700→Medium mapping.
- **Sparkle groups (D28):** decorative sparkles always appear as a small group
  of 2-3 from the top-bar four-point path, never a lone sparkle.
  `src/components/SparkleGroup.astro` is the shared primitive: the `wordmark`
  variant is a two-sparkle group (rose main + iris small, em-sized to the
  wordmark) used by `StoriesTopBar`, `ErrorScreen.astro` and the sign-in
  wordmark; the `cluster` variant is a two-sparkle group (tone main + gold
  small, sized with `--sparkle-cluster-*` properties) used by the sign-in
  top bar, card corner and eyebrow; and the `empty` variant is the
  three-sparkle group (tone large + iris medium + gold small) used by
  `StoriesEmptyState` and, framing the avatar circle, the top-bar profile
  button (D35). The profile screen predates the component with the same two-sparkle
  wordmark group; D35 moves it to `/profile`, replaces its top-right cluster
  with the profile button and reuses the shared empty group for the empty card.
- **App icon and favicon (issue #61, draft):** one mark at every size — a
  cluster of three top-bar sparkles in ink `#191724` on a rounded tile
  filled with the light camera-button gradient
  `gradient.camera.lightFrom → lightTo` (`#D7827E → #907AA9`, 135°): a
  large sparkle (r 16.5/64) lower-left, a medium one (r 9/64) upper-right
  and a small one (r 7/64) lower-right, all from the top-bar 4-point
  sparkle path. The cluster replaces the draft's lone sparkle so the mark
  is not read as another single-sparkle logo (owner, 2026-12-22); all three
  stay separate at 16px, so the same art serves every size. The fixed light
  pastel follows the camera-glyph rule (ink on the gradient is ≥ 4.66:1) so
  the same tile reads on the light `#FAF4ED` and dark `#191724` page/tab
  backgrounds without a dark variant. `public/icons/icon.svg` (source) and
  `favicon.svg` carry the rounded tile served for the 16/32 PNGs;
  `apple-touch-icon.png` (180) and `icon-512.png` are full-bleed opaque
  squares with the cluster inside the 80% safe zone. `src/layouts/Base.astro`
  links the SVG + 16/32 PNG + 180 apple-touch-icon in `<head>` for both bare
  and non-bare pages; no manifest yet (owner, 2026-12-22; the light/dark
  `theme-color` metas were added with the mobile-native shell in section 12).
  `src/layouts/icons.unit.test.ts` checks the links, PNG sizes and palette
  values.
- **Link previews (2026-12-24):** `public/og.png` is a 1200×630 warm-cream
  card with the app icon, `chatmo` wordmark, `Easy chat, directly on the
  Atmosphere` headline, one-line description and the dusk postcard artwork.
  `Base.astro` derives absolute canonical/OG/Twitter URLs from
  `loadConfig().origin` (`/og.png`) and emits `description`, canonical,
  `og:title/site_name/description/url/image/type/width/height/alt` and
  `twitter:card=summary_large_image` tags for every page;
  `src/layouts/social-meta.unit.test.ts` guards the tags and PNG dimensions.
  Copy: `chatmo — easy chat on the Atmosphere` /
  `24-hour stories and comments for your circle. Members-only, no feed, no
  strangers — just your people.`
- The old warm tokens (`--bg #faf7f2`, `--accent #a8431f`, …) are retired
  with this document; screenshot baselines are refreshed on Linux CI.
- Marked token provenance: `ADJUSTED` (changed from the mockup for
  accessibility), `DERIVED` (not visible in the exports, chosen here),
  `APPROXIMATED` (estimated from blurry/antialiased export regions).

## 8. Sign-in / landing

`src/pages/index.astro` is the signed-out landing and sign-in screen, built from
the approved `08 Login` handoff in `chatmo-design` commit
[`1fc4ec9`](https://github.com/ineptalchemist/chatmo-design/commit/1fc4ec9cb9e059ede55136c047c06069ccab2bd0)
(`design/exports/html/login/`, read-only). It is a bare `Base` shell (its own
top bar, no shared `Nav` in Base) — mobile-first for the 390×844 frame with desktop composed
from the same CSS at ≥1100px, light/dark by `prefers-color-scheme`, self-hosted
fonts, native form POST only (no script, no external request).

- **Route and form:** `GET /` redirects signed-in viewers to `/stories`.
  Signed-out visitors get the sign-in card with `POST /login` and the single
  required text field `name="handle"` (`id="handle"`, placeholder
  `maya.bsky.social`; `autocomplete="username"`, `autocapitalize="none"`,
  `autocorrect="off"`, `spellcheck="false"`, `enterkeyhint="go"`,
  `aria-describedby="handle-hint handle-note"`). The submit continues to the
  member's PDS OAuth consent flow. The page locks to the app shell (section
  12) and scrolls inside `.page` with
  `padding: calc(22px + var(--safe-top)) var(--space-5) calc(50px + var(--safe-bottom))`,
  `overscroll-behavior: contain` and no document scroll.
- **Copy (handoff README, kept verbatim; CSS uppercases eyebrows/labels):**
  `chatmo` wordmark + two-sparkle group (rose main + iris small); `24h stories` glass pill on the postcard;
  mobile caption `today from your circle` with M / T / I avatars; desktop
  postcard headline `Easy chat, directly on the Atmosphere` (with `<br>` after
  `directly`) and description `24-hour stories in your own personal space,
  shared only with the people you want to see them.`; sign-in eyebrow
  `members-only stories`; title `come on in`; lede `sign in with your
  Atmosphere handle to see today's stories from your circle.`; field label
  `Atmosphere handle`; hint `any PDS works`; submit `continue` + inline arrow
  SVG; note `no password — approve access on your server.`; footer `no feed ·
  no strangers · just your circle`. Every decorative sparkle is a
  `SparkleGroup` two-sparkle group (D28): the top-bar cluster (iris main +
  gold small) replaces the handoff's lone sparkle + dot, the card corner
  cluster (iris main + gold small) replaces the lone corner sparkle, and the
  eyebrow cluster (berry main + gold small) replaces the lone eyebrow sparkle.
  The submit arrow is an inline SVG (matching `StoriesTopBar`/`StoryDock`),
  never a text glyph. The light/dark `theme-color` metas and shared link
  preview/description metadata come from the Base shell (section 6 and
  section 12), and `<title>` is `chatmo — sign in`.
- **Mobile geometry (390×844, mobile-first):** page padding `calc(22px +
  var(--safe-top)) var(--space-5) calc(50px + var(--safe-bottom))` (22px/20px/50px
  at zero insets), max-width `1440px`; top bar height `23px`; `.login` column `max-width 350px`
  with 20px gutters (`.page`), `margin-top 31px`, `gap 16px`; postcard
  `350×320` (`aspect-ratio: 350 / 320`) at `y=76`, radius 26
  (`radius.card`); sign-in card `350×336` at `y=412`
  (`22 + 23 + 31 + 320 + 16 = 412`), padding `26px 24px`, radius 26, surface
  + `elevation.login.card`; postcard badge `124×28` at 16/16; avatars 28px,
  overlapping 7px; input 52px tall, radius 26; submit 56px tall, pill; note
  and footer 11px. With the AA-safe type sizes below the measured card height
  is ~342px (vs 336 in the handoff; content-driven, not fixed: the 13px lede
  stays two lines at the full 300px content width and the 11px hint/note add
  a few pixels, so the 390×844 frame scrolls ~7px inside `.page` while the
  document stays locked with no page-level bounce).
  The postcard is a `<picture>` with `source media="(min-width: 1100px)"`
  `/login/dusk-postcard-desktop.svg` and default `/login/dusk-postcard-mobile.svg`
  (`alt=""`, art wrapper `aria-hidden="true"`; decorative).
- **Desktop (≥1100px):** page padding `calc(var(--space-8) + var(--safe-top))
  var(--size-gutter-desktop) calc(var(--space-12) + var(--safe-bottom))`
  (32px/56px/48px at zero insets); top bar 26px; wordmark
  24px; `.login` is a 2-column grid `minmax(0, 640fr) minmax(340px, 448fr)` with
  `column-gap: clamp(48px, 8.333vw, 120px)`, `max-width 1208px`,
  `margin-top 54px`. At 1440×900 this puts the `640×700` postcard at
  `(56, 112)` (radius 30, `radius.cardDesktop`) and the `448×424` sign-in card
  at `(816, 250)` (padding `38px 36px`, radius 30; column centered with
  `padding-top 44px`, `gap 30px`). The hero headline (46px Space Mono Bold,
  `max-width 560px`) and description (14px, `max-width 540px`, line-height
  1.55) appear bottom-left inside the postcard (`36px` insets, `bottom 40px`);
  the mobile avatar row is hidden. The desktop hero copy is hidden below
  1100px. Input 60px tall (radius 30), submit 64px tall (radius 32 / pill),
  note 11px.
- **Theme and tokens (no new colours):** all colours reuse semantic tokens:
  background `color.bg`; cards `color.surface`; primary text `color.text`;
  secondary text/placeholder/hint/lede/note/footer `color.muted`; input fill
  `color.bg` with a 1px `color.boundary` border; submit background
  `gradient.camera` (rose→iris) with `color.ink` label/arrow in both themes;
  focus ring/border `color.focus`; eyebrow and sparkles use `color.berry` /
  `color.rose` / `color.iris` / `color.gold` (eyebrow cluster berry + gold;
  top-bar and card clusters iris + gold); danger alert `color.danger` on
  `color.danger-bg`; postcard overlay copy fixed light `palette.light.surface`
  `#FFFAF3`; postcard badge fill `glass.scrim.card` (63%) with
  `glass.scrim.overlayHairline` border; avatar fills fixed dark pastels
  `palette.dark.gold/foam/rose` with `palette.light.ink`. New tokens only
  where the kit had no equivalent: `typography.sizeDisplay` (28px mobile
  title), `typography.sizeDisplayDesktop` (36px desktop title),
  `typography.sizePostcardHeadline` (46px desktop hero),
  `typography.lineHeightDisplay` (1.12), and the `elevation.login.*` shadow
  set (`hero` `0 18px 40px rgba(87,82,121,0.16)`, `card`
  `0 16px 40px rgba(87,82,121,0.13)`, `button`
  `0 8px 22px rgba(144,122,169,0.32)`; dark overrides
  `rgba(7,6,12,0.5)`, `rgba(7,6,12,0.45)`, `rgba(196,167,231,0.32)`).
  The 24px desktop wordmark reuses `typography.sizeWordmark`; the handoff's
  21px mobile wordmark reuses `typography.sizeWordmarkMobile` (20px, 1px
  smaller); the 9/10px eyebrow/label/badge reuse `typography.sizeEyebrow`
  (9px, 0.8px tracking); the hint/note/footer reuse `typography.sizeHint`
  (11px); the postcard description and desktop lede reuse `sizeBody` 14px;
  the mobile lede uses `sizeCaption` 13px.
- **AA deviations from the handoff (resolved):**
  - Light muted `#797593` (4.02:1 on bg / 4.23:1 on surface) is 9–12px text in
    the reference → shipped `muted` `#6E6A87` (4.72:1 on bg, 4.96:1 on
    surface); `muted.soft` is never used for small text.
  - Light eyebrow used `rose` `#D7827E` (2.60:1 on bg, 2.74:1 on surface) for
    9px uppercase text → `berry` `#933E6E` in light (6.09:1 on bg, 6.41:1 on
    surface) and `berry` `#E390B4` in dark (7.50:1 on bg, 7.00:1 on surface)
    instead of dark rose (10.45/9.76); sparkles stay decorative
    berry/rose/iris/gold.
  - Light submit label `#FFFAF3` on the rose→iris gradient was 2.74:1 at the
    start and 3.65:1 at the end → ink `#191724` in both themes (6.21→4.66:1
    light, 10.45→8.43:1 dark), matching the camera/send buttons; hover
    `brightness(1.03)` stays ≥4.75:1 at the light gradient end.
  - Input border `--edge-strong` (low-alpha 18–24%) failed non-text 3:1 →
    `color.boundary` (3.53:1 on surface / 3.36:1 on bg light; 4.03:1 / 4.31:1
    dark).
  - Form controls (input 13px/15px and submit 14px/15px in the reference) → the
    type scale: `sizeInput` 16px below the 1100px layout breakpoint and on
    touch (`hover: none`), `sizeBody` 14px on desktop pointer ≥1100px
    (prevents iOS zoom).
  - Hint 9px at 0.85 opacity and caption/description 0.86/0.84 opacity → full
    opacity `muted` / fixed light surface; the hint uses `sizeHint` 11px. The
    reference's 10px note/footer use `sizeHint` 11px (mobile +1px). The mobile
    lede uses 13px `sizeCaption` at the full 300px card content width instead
    of 12px at `max-width: 282px`, keeping it to two lines (measured card
    341.5px vs 336; the 390×844 frame scrolls ~7px).
  - Postcard badge fill 45% ink over its fixed dusk sky read 7.45:1 over the
    actual badge sky but only 3.89:1 over the art's lightest sky stop
    (`#F6C9A8`) → `glass.scrim.card` 63%: 4.92:1 worst case over white,
    6.35:1 over the lightest art stop, 10.06:1 over the actual badge sky.
    Postcard overlay copy at fixed `#FFFAF3` is 9.14:1 at the worst-case top
    of the desktop copy block (over the dusk hill + SVG scrim) and 10.33:1
    behind the mobile caption.
  - Avatar initials use fixed light ink `#191724` on dark pastel fills
    `#F6C177`/`#9CCFD8`/`#EBBCBA` (10.77/10.37/10.45:1; decorative
    `aria-hidden` row).
  - Handoff preview-only Google Fonts link and `?theme=` script are not copied:
    self-hosted Space Mono Bold + DM Mono from `public/fonts/`, theme only via
    `prefers-color-scheme`, no script tags, no external requests.
  - Decorative border/hairline values are reused tokens (`color.hairline` for
    the cards, `glass.border` for the art, `glass.scrim.overlayHairline` for
    the badge/submit stroke); not control boundaries.
- **States not in the mockup** (minimal, from the same card + alert/danger
  tokens; messages are fixed server-owned strings and never reflect query
  text):
  - Missing/empty handle: `POST /login` redirects `303` to
    `/?error=handle` → `role="alert"` "enter your handle to continue."
  - Unknown/failed handle resolution (`client.authorize` throws): redirects
    `303` to `/?error=handle-not-found` → `role="alert"` "couldn't find that
    handle — check the spelling."
  - OAuth denied/expired/callback failure (`/oauth/callback` catch): redirects
    `302` to `/?error=signin` → `role="alert"` "we couldn't finish signing you
    in. try again." (no exception text or credentials echoed).
  - Sign-out: `POST /logout` redirects `302` to `/?signedout=1` →
    `role="status"` quiet note "you've been signed out." (`color.muted` on
    `color.bg`, 4.72:1 light / 5.48:1 dark, hairline border).
  - Alert: `color.danger` on `color.danger-bg` (5.71:1 light / 5.52:1 dark),
    1px danger border, 12px control radius, `sizeBody` 14px; unknown `error`
    values render nothing. The marker mapping lives in
    `src/server/sign-in-messages.ts` (unit-tested).
- **Interaction / focus / motion:** `:focus-visible` uses the global 2px berry
  ring (`color.focus`, 6.09:1 on bg) with 2px offset; the input also sets its
  1px border to `color.focus` on focus (6.41:1 on surface light / 7.00:1 dark).
  Submit hover is `brightness(1.03)` and active `translateY(1px)` with a 150ms
  ease-out filter/transform transition, inside `prefers-reduced-motion:
  no-preference` (global reduced-motion collapses all transitions). The
  native form keeps browser validation (`required`); no client framework.
- **Verification:** `src/styles/tokens.unit.test.ts` guards every sign-in
  text/control pair above (ink on `gradient.camera` both stops both themes,
  berry/muted/text/danger/boundary pairs, fixed light surface over
  `glass.scrim.card`/the dusk art composite, ink on the avatar pastels, and
  the new display/elevation token values); `src/layouts/shell.unit.test.ts`
  guards the app-shell wrapper, safe-area padding and stored keyboard hints;
  `e2e/01-auth.spec.ts`, `e2e/03-shell.spec.ts` and `e2e/04-profile.spec.ts`
  assert the `come on in` heading, `Atmosphere handle`
  label, `continue` submit, the full sign-in → `/stories` flow, fixed
  error/signed-out marker alerts (`/?error=signin`, `/?error=handle`,
  `/?error=handle-not-found`, `/?signedout=1`, unknown query not reflected),
  and the shell lock/inner-scroll geometry at 390×844, 375×667, 360×640,
  320×568, 844×390 and 1440×900.

## 9. Not-found / error

`src/components/ErrorScreen.astro` is the shared calm error card and chrome used
by `src/pages/404.astro` and `src/pages/500.astro`. It reuses the stories tokens
and primitives only — no new design tokens — with the wordmark + two-sparkle
group (rose main + iris small) in the top bar (desktop `size.gutterDesktop` /
`sizeWordmark`, mobile `space-5` / `sizeWordmarkMobile`), a decorative pastel
sparkle cluster, a
surface card (mobile `radius.card` + `elevation.dock`, desktop
`radius.cardDesktop` + `elevation.desktop.card`, centered at 390×844 and
1440×900), a berry `sizeMeta` status code, the `sizeWordmarkMobile` /
`sizeWordmark` heading, `sizeBody` muted copy and a berry pill CTA
(`hitTarget` 44px). Both themes come from `prefers-color-scheme`; there is no
client script and no external request.

- **404 (`src/pages/404.astro`)** always responds with HTTP status 404
  (`Astro.response.status = 404`) and renders the friendly members-only copy
  "Lost in the circle" (never "private" or "confidential"). `resolveViewer`
  decides the way back in a fail-closed `try`/`catch` (an unexpected session
  lookup failure counts as signed out): signed-in viewers get `Back to stories`
  linking `/stories` plus top-right `Sign out` (POST `/logout`) in a glass pill;
  signed-out visitors get `Sign in` linking `/`. No DID, session or credential
  value is rendered.
- **500 (`src/pages/500.astro`)** is included because Astro 7.5 SSR serves
  `500.astro` for unhandled server errors in both dev and production (the dev
  and default error handlers match the 500 error route and preserve the
  status; a direct `/500` request also returns 500). It is static and
  session-free so rendering the error cannot itself fail: "A little hiccup"
  with `Back to chatmo` linking `/` (signed-in visitors redirect from `/` to
  `/stories`, signed-out visitors land on sign-in). The 500 content is the same
  signed-in or signed-out.
- **Shell lock and safe areas (section 12):** `ErrorScreen` is the app shell
  (`.app-shell.error-screen`) with a flex `.error-stage` inner vertical
  scroller (`flex: 1 1 auto; min-height: 0; overflow-y: auto;
  overscroll-behavior: contain; -webkit-overflow-scrolling: touch;
  scroll-padding-top/bottom`) padded
  `calc(var(--space-12) + var(--safe-top)) var(--space-5)
  calc(var(--space-12) + var(--safe-bottom))` (desktop gutter `56px`). The
  topbar overlays the stage with `calc(var(--space-6) + var(--safe-top))`
  top padding (desktop `space-8`), and the card centers via `margin: auto` so
  short viewports scroll from the top instead of clipping. The mobile card
  keeps `width: min(var(--size-card-expanded-mobile-w), 100%)`, desktop
  `min(32rem, 100%)`; the signed-in `Sign out` pill keeps
  `min-height: var(--size-hit-target)` (44px).
- **Production `/dev/*`** stays a plain-text `Not found` 404 from
  `src/middleware.ts`: the gate is a build-time dev-only check
  (`import.meta.env.DEV` is false in production), no UI links to it, and
  keeping it template-free keeps middleware independent of the design layer and
  session lookup. It leaks no data either way. Dev-only story-scene PNGs live
  in `fixtures/dev/story-scenes/` and are served by the dev-gated
  `/dev/story-scenes/[name]` route, never from `public/`, so the node adapter's
  static handler cannot serve them before the gate in production.
- **e2e:** `e2e/03-shell.spec.ts` requests an unknown path signed out and signed
  in, asserting HTTP 404, the visible `Lost in the circle` heading, the
  signed-out CTA targeting `/`, and the signed-in CTA targeting `/stories` with
  a POST `/logout` sign-out form; the placeholder copy is checked against
  "private"/"confidential". It also covers the 500 route, the locked shell at
  the mobile/desktop viewport matrix, the error stage's inner scroll and safe
  padding, the centered card and the sign-out pill's 44px hit target.

## 10. Profile hub and friends (formerly Friends)

`src/pages/profile.astro` is the signed-in profile hub at `/profile`, built
from the approved `09 Friends` handoff in `chatmo-design` commit
[`fa76bbc`](https://github.com/ineptalchemist/chatmo-design/commit/fa76bbc)
(`design/exports/html/friends/`, read-only) and extended by D35 (#101,
2026-12-25). D37 (#106) splits the page into a thin orchestrator plus
`ProfileIdentity`, `ProfileFriendsIntro`, `ProfileCircleLists` and
`ProfileSettings` components, with the read-only identity/friends state
computed by the pure `src/server/views/profile-view.ts` view model (ready /
load-error union, friends POST parser) and shared group-heading/rows-card
primitives in `src/styles/profile.css`. It is a bare `Base` shell (its own
top bar with the wordmark `SparkleGroup` and the D35 profile button; Base
renders no shared nav) wrapped in `.app-shell`
with the shared `StoryDock` in link mode (`libraryHref="/stories"`,
`cameraHref="/stories?compose=1"`; no `friends` label, D35) in a shell footer
row below the inner-scrolling `.page` — mobile-first for the 390×844 frame
with desktop composed from the same CSS at ≥1100px, light/dark by
`prefers-color-scheme`, self-hosted fonts, native form POSTs only (no script,
no external request).

D35 (2026-12-25) makes this the profile hub: a read-only identity header
(avatar, display name, `@handle`, short DID) sits above the friends content,
`Sign out` moves into a Settings section, the top-right decorative sparkle
cluster is replaced by the profile button, the body limit and every friends
form post to `/profile`, and `/friends` retires to a redirect to `/profile`.

### 10.1 Profile hub spec and geometry (D35, #101)

- **Route and auth:** signed-in `GET /profile` renders the hub; signed-out
  visitors redirect to `/` (302). `/friends` returns 302 → `/profile` (signed
  out, the browser then lands on `/`). All friends POSTs target `/profile`
  (body cap 64 KiB via `SMALL_BODY_PATHS`) and redirect back to `/profile` on
  success; the invite landing's `#continue` link points to `/profile` with the
  copy `Go to profile`. The dock keeps no `friends` label and no active page
  state.
- **Identity header (`identity`):** surface card (`color.surface`, decorative
  `color.hairline` inset edge, `elevation.friends.row`, `radius.card` 26px
  mobile / `radius.cardDesktop` 30px desktop), flex row with 14px gap (16px
  desktop) and 16px padding (20px desktop) at the top of the left column,
  above the friends intro. Avatar is 64px (`size.profileIdentityAvatar`) in a
  pill clip (`overflow: hidden`): proxied `/avatar/<did>` image (`object-fit:
  cover`) when
  the viewer has an avatar, otherwise the deterministic rose/iris/foam/gold
  initials chip (ink `#191724` initials, 24px bold) from the shared
  `profile-display` helpers. Text stack: display name in Space Mono Bold
  `sizeNameplate` 20px mobile / `sizeWordmark` 24px desktop (`color.text`,
  wraps anywhere), `@handle` line `sizeCaption` 13px mobile / `sizeBody` 14px
  desktop (`color.muted`), short DID `did:plc:xxxx…last4` `sizeHint` 11px
  (`color.muted`, full DID in `title`). Read-only: no inputs, buttons, links or
  editor in the identity section; the visible name is displayName → `@handle`
  → short DID, handle comes from the DID document and display name/avatar from
  the Bluesky profile merged over the space profile (section 3 / architecture
  "Profiles, handles and avatars"). Avatar images are decorative (`alt=""`,
  name is adjacent text). On ≥1100px the card stays in the 384px left column
  (384px wide) at the top; the intro follows after 32px (24px mobile).
- **Friends content:** the contract in the bullets below (copy, groups, POST
  intents, states, errors, long-list scroll, avatars/handles, desktop grid)
  is unchanged from the approved handoff; the old `.friends-layout`,
  `.friends-dock`, `.friends-alerts` classes are kept. The friends title is
  now `<h2>` (`your circle`) under the identity `<h1>`; the grid itself stays
  at y=112 desktop / y=77 mobile and the right-hand `.circle-lists` column at
  x=504 (760px wide) desktop.
- **Settings section:** after the friends grid, full content width
  (`max-width 350px` centered mobile; `1208px` aligned left desktop, 28px top
  margin mobile / 40px desktop): muted uppercase group heading `Settings`, a
  `.rows-card.settings-card` row (surface, hairline, `radius.card` /
  `radius.cardDesktop`, 4px vertical padding) with a 64px minimum row height
  mobile / 72px desktop (`padding 10px 16px` / `12px 20px`), text stack
  `Session` (`sizeBody` 14px mobile / `sizeAuthor` 16px desktop, `color.text`)
  + `End this session on this device.` (`sizeHint` 11px, `color.muted`), and
  the moved glass `Sign out` pill on the right (native `POST /logout`, 44px
  hit target, `glass.fill`/`glass.border`, `elevation.dock` / desktop
  `elevation.desktop.close`, `color.text` caption bold). The section is the
  reserved home for later session management (#86) and account deletion
  (#97); those rows are not built.
- **Profile button (`ProfileButton`, top bar right):** a 44×44px
  (`size.hitTarget`) anchor linking to `/profile`, accessible name
  `Your profile` (`aria-label`; `aria-current="page"` on `/profile`), no
  visible label. Centered inside is the viewer's 32px avatar circle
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
  `aria-current="page"`. The expanded story top bar keeps its close link, and
  the wordmark's two-sparkle group is unchanged (sparkles never ship alone,
  D28). Geometry (measured in Chromium at 390×844 and 1440×900): the button's
  44px hit box sits at x=326..370 y=14..58 on `/stories` mobile and
  x=1340..1384 y=24.4..68.4 desktop (32px avatar at +6,+6), centered on the
  wordmark row via negative block margins (−10px mobile / −7.6px desktop) so
  the 24px/28.8px row height, active row and rail positions do not move; the
  sparkles render at 16×16 (+0,+0), 9×9 (+35,+1) and 6×6 (+36,+36). On the
  profile page the 23px/26px top bar centers the same 44px button at the right
  (y=11.5..55.5 mobile, 23..67 desktop; row layout `space-between`), and the
  identity card is 384×104.8 at (56,112) desktop; Settings sits at y=664.2
  desktop / y=606.9 mobile with the 44px Sign out pill at x=1147.6..1244
  desktop, and the friends grid stays at y=77 mobile / 112 desktop
  (`circle-lists` x=504, w=760 desktop).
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
  `elevation.dock`/`elevation.desktop.close`.
- **Verification:** `src/components/profile-hub.unit.test.ts` guards the
  ProfileButton/StoriesTopBar/profile/friends-redirect/invite/body-path
  contract (including the D37 profile component split and Nav removal);
  `src/server/views/profile-view.unit.test.ts` covers the identity/friend-row
  mapping, counts/empty state, alert order and the friends POST parser;
  `src/components/stories-rail.unit.test.ts`, `shell.unit.test.ts`,
  `mobile-polish.unit.test.ts`, `tokens.unit.test.ts`,
  `profile-display.unit.test.ts` and `server/fake-social.unit.test.ts` cover
  the framed sparkle tokens, profile-page shell/dock, shared chips, and
  `getMemberProfile`. `e2e/04-profile.spec.ts` and
  `e2e/11-friends-handshake.spec.ts` cover avatar vs initials profile
  buttons and their 44px hit target, the 3-sparkle frame and 2-sparkle
  wordmark, the expanded close link, landing on `/profile`, read-only identity
  (name/@handle/short DID, no editor), Settings sign-out, `/friends` 302 →
  `/profile`, signed-out `/profile` → `/`, the invite landing link, the
  profile lock/viewport matrix, friends flows and long-list scroll. The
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
  - shared `StoryDock` in link mode on `/profile` (D35 hides the `friends`
    label): `gallery` link → `/stories`, camera cradle link →
    `/stories?compose=1`; `/stories` itself uses the file-control dock (below,
    section 12.6); hint `tap to share` on mobile and `click to share` on
    desktop from the dock component.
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
  `elevation.login.card`); input 52px tall (radius 26, `color.bg` fill,
  `color.boundary` border); submit circle 44×44; groups at `y=326/432/524`
  (18px top margin, 11px head + 9px gap), cards at `y=346/452/544`
  (rows-card radius 26 + `elevation.friends.row`; incoming row min-height 68,
  pending 54, mutual 52, mutuals card 4px vertical padding); avatars 40px
  incoming/mutual and 32px pending (fixed dark pastels + ink); actions
  accept 68×36, quiet text buttons height 40 with an invisible 4px vertical
  hit extension to 44px. The AA type sizes below add ~1px to the lede/note
  line boxes, so measured positions are within a few px of the handoff
  coordinates (the 390×844 frame is content-driven, like section 8).
  Dock: `.friends-dock` is a `flex: none` shell footer row (`display: flex;
  justify-content: center; padding: 0 var(--space-5) calc(23px +
  var(--safe-bottom))`) below `.page`, so it is in flow (not fixed), clears
  the home indicator and lifts with the keyboard. With zero insets the footer
  row is ~108.2px tall, preserving the approved dock top `y=736` at 390×844;
  long lists scroll inside `.page` above it.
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
  month date, lower-case) become visible; `brand-note` footnote shown. Dock
  centered at `x=608` (D35 224px wide), `y=792` (unchanged by the footer row
  at 900px; in flow below `.page`).
- **Data mapping (handles + profiles, issue #76):** `FriendInfo` and
  `FriendInviteInfo` carry `did`, optional `handle`, `displayName` and
  `avatar` blob metadata. The server resolves `handle` from the DID document
  (`alsoKnownAs`) and `displayName`/`avatar` from the member's public
  `app.bsky.actor.profile/self` record (avatar bytes via the PDS blob
  endpoint), merging per field with the member's `space.chatmo.profile` copy:
  Bluesky display name/avatar win when present, the space profile is the
  fallback and supplies `bio`; unresolved/non-Bluesky accounts degrade to
  `@handle`, then the shortened DID. The visible name is `displayName`, then
  `@handle`, then the shortened DID; the meta line is `@handle` when known
  (full DID in `title`), otherwise the truncated DID (`did:plc:xxxx…last4`,
  same truncation as `DidBadge`, with `title` = full DID).
  Incoming/outgoing rows add ` · invited <date>` / ` · sent <date>` from
  `createdAt` (short month + day in UTC, lower-case, desktop only). When an
  `avatar` is present the row renders `<img src="/avatar/<did>">` (the
  privacy-preserving proxy; invites use the same public lookup when
  available); otherwise the row shows the initial chip on a deterministic
  rose/iris/foam/gold fixed pastel fill with ink initials.
- **Theme, tokens and type scale (no new colour tokens):** background
  `color.bg`; cards `color.surface` with decorative `color.hairline` edge;
  primary text `color.text`; secondary text/placeholder/hint/lede/note/meta/
  quiet actions `color.muted`; eyebrow/group accent/count/active nav/empty CTA
  `color.berry`; gradient buttons and the dock camera `gradient.camera` with
  `color.ink` label/arrow in both themes; input control boundary
  `color.boundary` (focus `color.focus`); danger alert `color.danger` on
  `color.danger-bg`; row separators decorative `color.hairline`; glass sign-out
  pill `glass.fill`/`glass.border` + `elevation.dock` (desktop
  `elevation.desktop.close`), text `color.text`; avatar fills fixed dark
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
    (section 12).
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
    the Settings section (section 10.1); the 404 page keeps its own top-right
    sign-out pill.
  - **Profile/handle fallback:** displayName → `@handle` → short-DID name,
    `@handle` or truncated-DID meta, desktop dates and avatar-image/initial-chip
    fallback as described above (no profile editor; public Bluesky profile data
    only).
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
  10.37, rose 10.45, iris 8.43) and the profile hub structure (no script, no
  external request, tokens/forms/settings sign-out/dock); `src/layouts/shell.unit.test.ts`
  guards the app-shell wrapper, inner-scroll/safe-area rules, footer dock and
  keyboard hints; `e2e/04-profile.spec.ts` and `e2e/11-friends-handshake.spec.ts`
  cover the copy/roles, the full invite →
  accept → mutuals → remove flow, empty/incoming/pending/mutuals states and
  long-list internal scroll, the footer dock geometry (y=736 mobile, y=792
  desktop), the locked document across the mobile/desktop viewport matrix and
  the desktop 1440×900 layout.

### 10.2 Direct messages (D39, #116)

Direct messages (`/messages` inbox and `/messages/<peer>` thread) reuse the
profile hub's card/surface system and the D18 story-chat bubble rhythm; they add
no new colour or geometry tokens, no client framework and no script.

- **Routes and layout:** signed-in `GET /messages` is the inbox (signed-out
  redirects to `/`); `GET /messages/<peer>` is the 1:1 thread, where `<peer>` is
  the mutual's raw DID path segment (same shape as `/avatar/<did>`; the chosen
  route form instead of a query parameter). Both are bare `.app-shell` pages
  with the `MessagesTopBar` (wordmark + streamed D35 profile button) in the top
  bar and an inner-scrolling `.messages-page`/`.thread-scroll`, matching the
  locked shell and safe-area padding of `/profile` and `/stories`. The inbox
  max-width is 720px centered; desktop (≥1100px) keeps the same column with
  `size.gutterDesktop` gutters. POST forms target `/messages/<peer>` and the
  `/messages` path family is capped at 64 KiB through `SMALL_BODY_PATHS`
  (prefix subpaths included).
- **Inbox:** heading eyebrow berry dot `messages` + right `N conversations`
  (`1 conversation` singular), Space Mono `direct messages` title, lede
  `1:1 conversations with your mutuals. members-only.` Thread rows are a
  `color.surface` card list (`radius.card`, `elevation.friends.row`, hairline
  inset edge, 4px vertical padding, 72px minimum rows) with 40px proxied
  `/avatar/<did>` or fixed-pastel initials chip, display-name/`@handle`/short
  DID fallback, single-line `color.muted` last-message preview and a right
  `<time>` relative label. Threads are verified mutuals with at least one
  message, sorted newest last-message first. Empty, no-mutuals and error cards
  use `color.surface`/`color.hairline`/`radius.card` with a berry pill CTA
  (`go to your circle` → `/profile`; `invite friends` → `/profile`; `try
  again` → `/messages`). A pulse skeleton (`MessagesSkeleton`, `aria-hidden`,
  `role="status"` loading text) paints in the shell and is hidden by the
  page's `:has([data-messages-stage])` rule once the streamed view resolves.
- **Thread:** back link `← messages`, peer card (`MessagesThread` header: 44px
  avatar/chip, berry eyebrow `direct messages`, peer name `<h1>` in Space Mono
  plus `@handle`/short-DID meta), then the message log. Bubbles reuse the
  story-chat presentation (28px avatar/chip, `color.bg` fill + `color.hairline`
  border, 6px 16px 16px 16px first-bubble radius, 16px continuation bubbles,
  10-minute same-author grouping, relative `<time>` + absolute `title`,
  `role="log"`/`aria-relevant="additions"`); author name/handle resolve from
  the mutual profiles, never from message records. `MessageRow` renders a
  quiet `delete` form (native POST, hidden `intent=delete` + `rkey`) only for
  the viewer's own messages, with a 44px hit target and `Delete message` aria
  label. The composer (`MessageComposer`) is a glass bar anchored in the shell
  footer (not over the log), 64px tall, `Write a message` label, `write a
  message…` placeholder, `maxlength="1000"`, `autocapitalize="sentences"`,
  `enterkeyhint="send"`, gradient 44px send circle with `Send message` aria
  label and hidden `intent=send`; it preserves the draft value when a POST
  fails. Empty thread shows the chat-bubble icon with `no messages yet` /
  `start the chat — say something nice.` above the composer. A failed/non-mutual
  thread read renders an error card and never renders message text.
- **Entry point:** each `Mutuals` row on `/profile` gains a `Message` link
  (`aria-label="Message <name>"`) to `/messages/<did>` beside the quiet
  `remove` action.
- **Deterministic preview:** `/dev/messages` renders the inbox and thread at
  390×844 and 1440×900 from the real view models/components with a fixed NOW
  and local fixture profiles (initials chips, no `/avatar` requests), and is
  the source for the `e2e/messages.spec.ts` screenshot baselines (Linux CI
  only).
- **Accessibility and wording:** one `<h1>` per page, labelled forms/buttons,
  `role="alert"` fixed error copy, visible focus rings, ≥44px hit targets,
  light/dark AA text pairs from the existing palette; use "direct messages"
  and "members-only", never "private" or "encrypted". Load/send/delete errors
  surface as fixed copy: `Couldn't load your messages.`, `Couldn't send your
  message. Try again.`, `Couldn't delete that message. Try again.`, and
  `that person is no longer in your circle.` for a non-mutual.

## 11. Follow-ups

1. **Exact wordmark typeface** — identify it from the Penpot file or the
   owner's reference; until then Space Mono Bold stands in. Owner wants the
   real face if at all possible.
2. **Mono family review** — DM Mono legibility revisit after the stories
   screen ships (D2's revisit clause).
3. **Glass alpha tuning** — verify the approximated 82% fills against real
   backgrounds/pixels in browser QA (token math is covered by tests).
4. **Manual theme toggle** — deferred low-priority future work (owner,
   2026-12-21/22).

## 12. Mobile-native app shell (viewport, safe areas, overscroll)

Added by #81 as slice 1 of the mobile-native shell pass (design decisions
D16/D17 and `design/exports/html/mobile-native/README.md` §3.1, §3.6, §4);
slice 4 (#84) completes the friends, login and error screens (README §3.4–§3.6);
slice 5 (#85) finishes touch, keyboard and native-feel polish and the
responsive matrix (README §3.7, §5–§7, section 12.4).
This supersedes the earlier "no `theme-color`" handoff notes in sections 7, 8
and 10.

- **Head (`src/layouts/Base.astro`):** viewport meta
  `width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content`
  (zoom stays enabled: never `maximum-scale` or `user-scalable=no`); light/dark
  `theme-color` metas `#FAF4ED` / `#191724`; one inline
  progressive-enhancement script syncs `--app-height` and `--app-offset-top`
  from `visualViewport` on `resize`/`scroll`, skipping while
  `visualViewport.scale !== 1` so pinch zoom is untouched. Without JavaScript
  the `100dvh` fallback keeps every screen usable.
- **Root contract (`src/styles/global.css`):** `:root` defines
  `--safe-top/right/bottom/left` from `env(safe-area-inset-*, 0px)`,
  `--app-height: 100dvh` and `--app-offset-top: 0px`. `html` and `body` are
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

### 12.1 Stories rail (slice 2, #82)

Implemented from handoff README §3.2 and §3.7 (D16/D17). The mobile rail is
fluid and height-aware instead of a set of per-viewport card sizes; the
approved 390×844 geometry and desktop 1440×900 stay unchanged.

- **Shell layout:** `.stories-screen` remains the fixed `.app-shell` flex
  column. The top bar is `flex: none` with top padding
  `calc(var(--space-6) + var(--safe-top))`; alerts stay `flex: none`.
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
  replacing the page (D35, section 12.6).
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
| 375×667 | 247×387, centered | rail body shrinks; indicator tracks card left edge |
| 360×640 | 230×360, centered | same continuous formula |
| 320×568 | 184×288, centered | same continuous formula |
| 844×390 | 153×240 minimum | rail body scrolls inside the locked 390 shell; dock visible |

### 12.2 Expanded story (D18, #91; supersedes slice 3 #83)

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
  32px glass circle) with `href` to close the story. The compact time pill
  (`3h`, `1h`, `<1h`, `expired`) moves to top-left inside the photo
  (21,21 at 390×844, 36×24 for `3h`) opposite the close. The author row sits
  bottom 154px inside the photo with its caption wrapping; it clears the
  handle + floating bar stack.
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
- **States/gestures (one inline progressive script in
  `StoryExpandedCarousel`):** pointer/touch axis lock at 8px; horizontal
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
  still records the comment and `:target` opens the sheet. Own stories use
  the same photo, handle, sheet, bubbles, empty copy and enabled composer
  (#90); comments on own stories appear alongside friends' comments (D30).
- **Desktop echo:** desktop expanded geometry is unchanged — 920×584 card at
  (260,112), 920×64 bar at y=716, 320px bottom-right panel at right-24/bottom-20
  capped at 220px, fullscreen/arrows/scroll-focus untouched; the floating
  photo-close/handle and mobile sheet/gestures never render visibly on
  desktop (`display: none`). The same shared `StoriesComments` chat room
  fills the desktop panel: `story chat` + count header, 24px avatars
  (proxied `/avatar/<did>` image when available, pastel initial chip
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
- **Profile dock footer (`.friends-dock`):** out of `position: fixed` and
  sits in the shell footer row (`flex: none; display: flex;
  justify-content: center; padding: 0 var(--space-5) calc(23px +
  var(--safe-bottom))`), preserving dock top `y=736` at 390×844 and `y=792`
  at 1440×900 while lifting with the keyboard and clearing the home
  indicator.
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
  mobile expanded scrollport/sticky bar; slice 4 covers the profile/login/error inner scrolls, footer dock and safe padding; slice 5 (#85) adds the
  touch, keyboard and native-feel polish and responsive verification in
  section 12.4.
- **Verification:** `src/layouts/shell.unit.test.ts` guards the viewport meta,
  both theme-color metas, the inline viewport sync script, the `global.css`
  root/shell contract and `.app-shell` usage on all route roots;
  `src/components/stories-rail.unit.test.ts` guards the slice 2 rail container,
  shared `--rail-card-w` formula, aspect ratio, scrollers and short-height
  fallback. The shell unit tests also guard the #84 friends/login/error
  inner-scroll, dock-footer and keyboard-hint rules.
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
  states/long-list overflow, dock footer geometry (y=736 / y=792), inner-scroll
  padding/overscroll and desktop 1440×900 login/profile geometry.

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
  `.error-topbar`, `.dock`, `.story-indicator`, `.stories-indicator`,
  `.story-card`, `.story-rail`, `.story-image`, `.sheet-head`,
  `.chat-handle`); comments (`.stories-comments`, `.comment-text`), captions/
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
  allowlist and the absence of `100vw` clamps. `src/layouts/shell.unit.test.ts`
  and `src/components/stories-rail.unit.test.ts` keep the shell and rail
  contracts. `e2e/03-shell.spec.ts`, `e2e/04-profile.spec.ts`,
  `e2e/07-stories-expanded-mobile.spec.ts` and `e2e/09-stories-rail.spec.ts`
  check `/`, 404 and 500 (signed in/out),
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
  [plan/2026-12-24-expanded-story-redesign.md](../plan/2026-12-24-expanded-story-redesign.md)
  and [plan/2026-12-24-mobile-polish-verification.md](../plan/2026-12-24-mobile-polish-verification.md).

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
  while pending; `pageshow` from bfcache clears the state. Label/copy stay
  `Post story`; no layout/screenshot change. Without JS the idempotent
  submission id still de-duplicates repeated POSTs.
- **Verification:** unit helper/fake-space idempotency, protocol sequential +
  concurrent replay, and e2e lock/preserved-id/duplicate-POST checks; see
  [plan/2026-12-24-story-submission-idempotency.md](../plan/2026-12-24-story-submission-idempotency.md).
  Story deletion remains follow-up #92.

### 12.6 Stories dock native capture/gallery and composer popup (D35, #100)

Implemented from owner direction D35 (2026-12-25); design lives in the
existing kit (no separate handoff). Text/geometry below measured on the
`/dev/stories` previews at 390×844 and 1440×900 (same DOM/CSS as `/stories`).

- **Dock (`StoryDock`):** glass pill **224×64** on mobile and desktop
  (`size.dockW` 224px, `size.dockH` 64px; rebalanced from 286×64), centered
  (x=83..307 at 390; x=608..832 at 1440) with the 16px `.stories-dock`
  bottom padding + `.story-dock` 8px gap and 11px hint under it. Grid
  `1fr calc(var(--size-camera-button) + var(--space-4)) 1fr`; 56px camera
  centered (x=167, y=746.8 in the preview) inside the concave `color.bg`
  cradle; gallery label fills the left cell (75×62 visual, full 62px hit
  height). The `friends` label is not rendered; no active state, no
  `/stories` link on `/stories`. Both controls are `<label>` elements
  wrapping visually hidden native file inputs (`name="image"`,
  `accept="image/jpeg,image/png,image/webp"`, `form="<prefix>story-composer-form"`):
  gallery = photo library; camera adds `capture="environment"` so mobile
  opens the device camera. Desktop `(hover: hover) and (pointer: fine)` keeps
  the normal file dialog: the trigger opens the popup and clicks the popup's
  `#story-image` selector. `/profile` (D35) uses command/link mode
  (`libraryHref="/stories"`, `cameraHref="/stories?compose=1"`) and keeps
  the same 224×64 pill; its desktop dock x=608 (y=792) replaces 577.
- **Composer popup (`StoryComposer`):** in-page `role="dialog"`
  `aria-modal="true"` overlay (`position: absolute; inset: 0; z-index: 20`)
  over the locked `.app-shell`, scrim `glass.scrim.card` 63% ink; outer
  padding `calc(space-6 24px + safe-top) calc(space-5 20px + safe-right)
  calc(space-6 24px + safe-bottom) calc(space-5 20px + safe-left)`. Panel
  `width: min(var(--size-composer-w), 100%)` with new
  `size.composerW` **350px**, `max-height: 100%`, overflow hidden,
  `radius.card` 26px mobile / `radius.cardDesktop` 30px desktop,
  `color.surface`, `color.hairline` border, `elevation.dock` (desktop keeps
  the same dock shadow). Measured with preview: **350×507.1 at (20,168.5)**
  at 390×844, inner `.composer-scroll` client 458px; desktop (file selector,
  no preview): **350×354.5 at (545,272.8)** at 1440×900, inner scroll 305px.
  Content: 47.2px heading (`Share a story`, 16px bold `color.text`), 4:3
  preview image 316×237 (hairline, `radius.panel`, object-URL, mobile/touch
  hides the file field when `data-has-file="true"`; desktop keeps the normal
  selector visible), caption input 316×44 (16px mobile/touch, 14px desktop,
  `maxlength="200"`, `enterkeyhint="done"`), `Post story` 138×44 mobile /
  126×44 desktop berry pill (`color.accentInk` on berry), `Cancel` 50.4×44
  berry link, note 316×58.5 `color.muted` 13px. Hidden D32 `submissionId`
  stays on the form; submit locks via `data-submitting`, `aria-busy`,
  disabled button (0.6 opacity, progress cursor) and clears on bfcache
  `pageshow`; validation errors keep the popup open with the error copy as a
  `role="alert"` child (global danger tokens), preserving the posted id.
- **Progressive script (inline, vanilla, no framework/fetch/external URL):**
  change on dock/popup file inputs previews the first file (revoking old
  object URLs), clears sibling inputs and opens the popup; fine-pointer
  trigger clicks open the popup and invoke the popup file selector;
  Cancel/Escape/backdrop close, clear inputs/preview and restore focus;
  Cancel keeps modifier/middle-click navigation native. No-JS fallback: the
  `<noscript>` `Share a story` link (and the empty-state CTA) opens the same
  server-rendered popup at `/stories?compose=1`, whose native form POSTs
  normally; the separate `?compose=1` composer page body is retired.
  Posting success still redirects to the new story's expanded URL; comment
  and expanded flows are untouched.
- **AA measurements on the popup panel (`color.surface` #FFFAF3 light /
  #1F1D2E dark):** primary heading/labels/input text `color.text` 7.00:1
  light / 12.50:1 dark; note `color.muted` 4.96:1 / 5.12:1; Cancel berry
  6.41:1 / 7.00:1; `Post story` accent ink on berry 6.41:1 / 7.00:1 (inverse
  of the same pair); input boundary border `color.boundary` 3.53:1 / 4.03:1
  (documented token ratios); validation error `color.danger` on
  `color.dangerBg` 5.71:1 / 5.52:1 (global `[role="alert"]`). The scrim is
  decorative; the opaque surface panel carries all text. File selector
  button text berry on surface 6.41:1 / 7.00:1. All ≥ 4.5:1 normal text and
  ≥ 3:1 control boundaries.
- **Tokens:** `size.dockW` 286px → 224px; `size.composerW` added 350px
  (reused from the old composer card width and now the popup panel);
  existing `size.dockH` 64, `size.cameraButton` 56, `radius.card` /
  `radius.cardDesktop`, `elevation.dock` and `glass.scrim.card` unchanged.
- **Verification:** `src/components/stories-dock-composer.unit.test.ts`
  guards the dock/input/popup/state contract; `stories-rail.unit.test.ts`,
  `mobile-polish.unit.test.ts`, `tokens.unit.test.ts` and
  `shell.unit.test.ts` are updated for the popup scroller/token/profile dock;
  `e2e/05-stories-flow.spec.ts` and `e2e/06-stories-dock.spec.ts` cover touch
  and desktop dock activation (camera
  `capture` + `accept`, gallery native library input, no `/stories` gallery
  link or friends label, 224×64 pill), file-pick preview popup over the
  locked shell, D32 lock/preserved id, validation error staying in the open
  popup, desktop popup file selector + Escape, no-JS fallback POST, and the
  viewport matrix. `/dev/stories` adds `mobile-composer`,
  `desktop-composer` and state-gallery popup preview/error/desktop cards.
  Screenshot baselines change for the dock geometry in
  `stories-mobile-rail-{light,dark}`, `stories-mobile-empty-{light,dark}`
  and `stories-desktop-carousel-{light,dark}` (refresh from the CI
  screenshots artifact after merge). Real-device camera/library sheets
  (iOS Safari, Android Chrome; iOS capture may deliver HEIC) are a manual
  follow-up recorded in the task report — Playwright cannot open native
  pickers.
