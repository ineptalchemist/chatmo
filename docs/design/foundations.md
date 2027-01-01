# Design: foundations

Foundations for the visual direction: mood, typography, colour, spacing,
radius, elevation, motion, light/dark, accessibility, implementation notes
and follow-ups (§1–§7, §11). Part of the [design index](../design.md).

## 1. Mood and Principles

**Mood (D45):** retrofuturist computer console softened with vaporwave haze, grainy gradients, and the friendly Penpot sparkle wordmark — sleek, subtle, reactive, and tactile. Four matched palettes (`pearl-dark`, `pearl-light`, `sunfade-dark`, `sunfade-light`) persisted via `chatmo_palette` cookie (defaulting to `prefers-color-scheme`) plus `gentle motion` (`chatmo_motion` cookie, defaulting to `prefers-reduced-motion`). Canonical `19×20` 3-sparkle wordmark and `44×44` 3-sparkle profile button come from `Chatmo — UI System` (`design/penpot-exports/chatmo-ui-system/`).

*Pre-D45 note:* Fresh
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
4. **Browser-native interaction, JavaScript allowed.** CSS scroll-snap, links
   and forms are the base layer, and live pages may use vanilla JavaScript
   freely to deliver interactions and state (D41 ClientRouter, D46 hubs,
   carousel runtime); no client UI framework. Per D47, a no-JS fallback is
   not a product contract: every flow does not need to work with JavaScript
   disabled. D40 keeps the main-menu dock controls browser-native where that
   is simpler: plain tab links, and the camera chooser is a native HTML
   popover + CSS card.
5. **Exclusivity made visible.** No public-network metrics or Bluesky chrome;
   the UI feels like a small circle, not a feed. Access is members-only and
   exclusive.
6. **Calm surfaces, few motifs.** Sparkles, glass pills and the concave dock
   cradle recur; sparkles always ship as a group of 2-3 from the same
   four-point path, never a lone sparkle (D28), and there is no third
   competing shape.
7. **Affordances carry their own meaning.** No explanatory hint copy under a
   control (D40 drops the dock's `tap/click to share` hint).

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
in `design/tokens.json` (`typography.*`). D40 (2026-12-26) expresses typography
sizes and dock geometry in `rem` so they scale with the browser's root font
size; the px values below are their 16px-root equivalents and browser zoom
stays enabled (never `maximum-scale`/`user-scalable=no`).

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
| `sizeHint` | 11px | 1.2 | 400 | sign-in hint/note/footer and profile field hints — uses `muted`; the D35 dock hint is retired (D40) |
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
| muted.soft | `#797593` | `#908CAA` (same as muted) | Decorative/large-text only; not small hint text |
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
- **Compose gradient (D43):** foam → iris at 135° for the `/messages` centre
  compose button - `#56949F → #907AA9` light, `#9CCFD8 → #C4A7E7` dark
  (`gradient.compose`). Ink `#191724` on the ramp is 5.16 → 4.66:1 light and
  10.37 → 8.43:1 dark, so the pencil glyph passes AA like the camera glyph.
  The camera button keeps `gradient.camera`.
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

- **No-avatar placeholders:** the deterministic initials placeholder is a
  layered pastel gradient with a subtle 4-point sparkle motif (two clipped
  stars plus radial glints and a diagonal sheen), keyed by the member's fixed
  tint (`rose`/`iris`/`foam`/`gold`). Palette stops live in `theme.css` as
  `--avatar-tint-<tint>-a/b` per palette (light stops stay pastel and dark
  stops stay brighter), and the shared `.avatar-placeholder` primitive in
  `primitives.css` paints them with the initial in `--ink-on-accent` at AA
  contrast (lowest stop 5.33:1 light, 7.23:1 dark). It is CSS-only, static
  (no animation), and keeps the decorative `aria-hidden` span with the existing
  surface/tint class hooks; images keep the existing `/avatar` rendering path.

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
| ink on rich avatar placeholder gradient stops (all four tints) | ≥ 5.33:1 | ≥ 7.23:1 | Pass AA (decorative `aria-hidden` placeholder) |

**Adjusted values (original mockup → shipped token):**

- Light muted `#797593` (4.02:1) → **`#6E6A87`** (4.72:1 on bg, 4.96:1 on
  surface). The original stays as `muted.soft` for decorative/large text only
  and is **not** used for small hint text (the D35 dock hint used `muted` and
  is retired by D40; dark `muted.soft` follows dark `muted` (`#908CAA`)).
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
- **Sign-in / landing** ([section 8](landing.md#8-sign-in--landing)): light muted `#797593` → shipped `#6E6A87`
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
  (`radius.cardDesktop`), dock pill `2rem` (32px at a 16px root) and comment
  bar 32px (fully rounded 64px-tall pills; the D40 dock pill is `4rem` tall),
  camera button `3.5rem` (56px at a 16px root) with the active-tab dot
  `0.25rem` (4px at a 16px root), time pill / dots `9999px`, non-pill
  controls 12px. **Concave cradle:** the dock's scoop around the centre button
  (~24px; camera on `/stories`, compose on the `/messages` inbox per D43) is
  the single intentional concave motif.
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
- **Page transitions and persistent shell (D37/D40/D41, #107; D43):**
  `src/styles/global.css` opts into cross-document View Transitions
  (`@view-transition { navigation: auto; }`) and turns them off under
  `@media (prefers-reduced-motion: reduce)` with
  `@view-transition { navigation: none; }` (the global animation/transition
  collapse does not cover view-transition pseudo-elements). Only the wordmark
  (`wordmark`), the bottom dock pill (`dock`) and the dock centre icon group
  (`dock-centre-icon`, D43) share stable `view-transition-name`s; everything
  else crossfades. D40 relies on the `dock` name so the main-menu bar
  persists/morphs across the `/stories` ↔ `/messages` inbox switch on full
  loads; routes without the dock (message thread, `/profile`, expanded story)
  have no dock name. D43 moves `view-transition-name: dock` from the page
  wrappers onto the persisted `<nav class="dock">` pill and puts
  `dock-centre-icon` on the centre icon group (camera and pencil SVGs toggled
  by `data-centre-mode`), so camera ↔ pencil morphs inside the cradle across
  the tab switch; the centre-mode sync runs on `astro:after-swap` so the
  incoming view-transition snapshot already carries the new icon. The morph
  collapses under `prefers-reduced-motion: reduce` like every other
  transition. Browsers without
  cross-document View Transitions ignore the at-rule and keep instant
  navigation. MDN lists `@view-transition` as Baseline 2026 (newly available
  since December 2026) — <https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@view-transition>
  (checked 2026-12-25). D41 (2026-12-26) mounts Astro's `<ClientRouter />` in
  `Base.astro` with `prefetch: false` (`astro.config.mjs`), so app-page
  links/forms swap client-side through the native View Transition API (same
  names) with instant-swap fallback; persisted shared chrome (the
  `<nav class="dock">` pill first, then the shared top bar) keeps its DOM with
  `transition:persist` (under D43 dock popovers are page-owned siblings
  outside the persisted nav). `/login`,
  `/logout` and story/comment POST forms with fragment redirects carry
  `data-astro-reload` and stay full-document navigations (D41). HTML stays
  `private, no-store`, streaming shells stay for cold loads (client
  navigations buffer the streamed body and keep the old screen visible until
  it completes). Server islands and speculation prefetch remain rejected
  (D37/D41). No-JS compatibility is not required (D47).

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
  44px), including dock tabs (padded to the full `4rem` dock height) and the
  `3.5rem` camera button, rail and
  expanded-carousel arrows, the near-fullscreen collapse button, close button
  (visual 32px mobile / 36px desktop circle in a padded 44×44px hit box) and
  comment send button (44px mobile / 48px desktop). The active main-menu tab
  is never colour-only: `aria-current="page"` plus the `0.25rem` berry dot;
  the D40 camera chooser and the D43 recipient popover are native popovers
  (platform light dismiss, Escape and focus return). The dock centre differs
  by tab and is always labelled: `Share a story` on `/stories`, `New message`
  on the `/messages` inbox (updated after a client swap); recipient rows are
  full-width ≥44px links with a visible focus ring.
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
  never sent to the server). D27 adds a vanilla script for center
  hash/selection, rAF scroll focus + arrow/hash sync, keyboard stepping,
  neighbor click focus and near-fullscreen; D47 supersedes the old
  "works without JS" clause, so `/stories` and its client interactions require
  JavaScript. The script is initialized idempotently on `astro:page-load`
  under D41 (per-root guard, single document/window listeners); no hand-rolled
  fetch/router and no UI framework. D41's Base ClientRouter swaps app-page
  links/forms with `prefetch: false`; story/comment POSTs with fragment
  redirects stay full-document (`data-astro-reload`).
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
  `theme-color` metas were added with the mobile-native shell in
  [section 12](mobile-shell.md#12-mobile-native-app-shell-viewport-safe-areas-overscroll)).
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
- **Main-menu dock (D40; D43):** the bottom dock is a `<nav>` glass pill on
  `/stories` and the `/messages` inbox only: `stories` link (`/stories`,
  active there) | centre | `messages` link (`/messages`, active there).
  Active tab = `color.text` label + centered `0.25rem` berry dot +
  `aria-current="page"`; inactive = `color.muted`; plain links, with active
  tab state synced on `astro:page-load` when the dock is persisted by D41's
  ClientRouter (`transition:persist`; no JS tabs).
  Geometry/typography in `rem` (label `0.875rem`, pill height `4rem`, centre
  button `3.5rem`, radius `2rem`, dot `0.25rem`), width
  `min(15.5rem, calc(100vw - 2rem))` on a `1fr auto 1fr` grid. The centre is
  the D40 camera button on `/stories` (native HTML popover trigger with a
  compact centered vertical two-icon chooser pill sharing the dock glass tokens: `take a photo` input `accept="image/*"` +
  `capture="environment"` opens the camera directly on iOS / `choose from
  gallery` input keeps JPEG/PNG/WebP; both feed the D46 photo-first
  `StoryComposer` sheet, desktop uses the normal file dialog) and the D43
  compose button on the `/messages` inbox
  (foam → iris pencil, same cradle/size/position, `New message`, native
  recipient popover listing verified mutuals - existing threads by recent
  activity then remaining mutuals by name - each row linking to
  `/messages/<did>?compose=1`; no search v1). No hint copy.
  `/profile`, `/messages/<peer>` threads and expanded stories render no dock.
  Implemented (2026-12-26): `design/tokens.json` carries the rem/fluid dock
  geometry, `StoryDock` is the tab bar + chooser, and the previews, manifest
  and tests follow; D43 adds `gradient.compose`, the recipient popover,
  page-owned popovers outside the persisted `<nav class="dock">`, the
  `dock-centre-icon` morph and the empty-inbox `new message` CTA; see
  [stories-mobile.md §12.6](stories-mobile.md#126-main-menu-dock-camera-chooser-and-composer-popup-d35-d40-100),
  [messages.md §10.2](messages.md#102-direct-messages-d39-116) and
  [profile.md §10.1](profile.md#101-profile-hub-spec-and-geometry-d35-101).
- **Persistent shell (D41):** `Base.astro` mounts Astro's `<ClientRouter />`
  (`prefetch: false` in `astro.config.mjs`), so same-origin links/forms swap
  client-side while HTML stays `private, no-store` and cold loads keep the D37
  streaming shell (client navigations buffer the response and keep the old
  screen visible until it completes). The shared D40 dock is the first
  `transition:persist` node and the extracted shared `AppTopBar` (wordmark +
  `ProfileButton`) is the second (`transition:persist="topbar"` across
  `/stories`, the `/messages` inbox and `/profile`); active tab/`aria-current`,
  per-page top-bar metric modifiers and the open camera chooser are
  synced on `astro:page-load`. `/login`, `/logout` and story/comment POSTs
  whose redirect carries a fragment use `data-astro-reload` (full document);
  message send/delete and `/profile` friend POSTs swap inline. Scripts
  (composer, expanded carousel, Base viewport sync) re-initialize idempotently
  on `astro:page-load` with single document/window listeners, and a small
  `sessionStorage` inner-scroll memory script restores `.page`,
  `.messages-page`, `.thread-scroll`, `.chat-scroll` and rail/expanded
  `scrollLeft` per `pathname+search`. Full details and fallback in D41
  (`decisions/story-screens.md`). D43 narrows the persisted dock node to the
  `<nav class="dock">` pill itself; the `.story-dock` wrapper and dock popovers
  are page-owned siblings (fresh on every render), the dock runtime also syncs
  the centre mode (`popovertarget`, `aria-label`, `data-centre-mode`) from
  `location.pathname` on `astro:after-swap` and `astro:page-load` (so the
  `dock-centre-icon` morph sees the incoming icon), and the D41 S2 static
  `StoryComposer` root on `/messages` is retired.
- The old warm tokens (`--bg #faf7f2`, `--accent #a8431f`, …) are retired
  with this document; screenshot baselines are refreshed on Linux CI.
- Marked token provenance: `ADJUSTED` (changed from the mockup for
  accessibility), `DERIVED` (not visible in the exports, chosen here),
  `APPROXIMATED` (estimated from blurry/antialiased export regions).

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
