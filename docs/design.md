# Design

Status: settled

The visual direction for yapchat is the v1.7 system from the
[`yapchat-design`](https://github.com/ineptalchemist/yapchat-design) project
(decisions D1–D11, 2026-12-21, approved by the owner). This document replaces
the earlier warm "neighbourhood clubhouse" direction in full; the old token
values in `src/styles/tokens.css` are superseded and J2 regenerates them from
[`design/tokens.json`](../design/tokens.json).

- **Design source:** the yapchat-design repository (Penpot file + versioned
  exports `design/versions/v1` … `v1.7`). Its exports are the approved look;
  this document and `design/tokens.json` are the implementation contract.
- **Scope:** the stories main screen (rail + expanded + dock) is the designed
  surface; see [`design-stories.md`](design-stories.md) for the implementable
  spec. Sign-in and friends screens keep the current working layout until
  mockups land, but already use these tokens.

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
   client framework, no JS carousel.
5. **Exclusivity made visible.** No public-network metrics or Bluesky chrome;
   the UI feels like a small circle, not a feed. Access is members-only and
   exclusive, never private or confidential.
6. **Calm surfaces, few motifs.** Sparkles, glass pills and the concave dock
   cradle recur; no third competing shape.

## 2. Typography

All text is monospace. Two self-hosted OFL fonts (J2 adds the files and
licences; no external CDNs):

| Role | Family | Weight | Notes |
|---|---|---|---|
| Wordmark (`yapchat`) | Space Mono | 700 | Bold wordmark, top bar |
| All UI and body | DM Mono | 400 / 700 | Everything else |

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
| `sizeWordmark` | 24px (desktop) / 20px (mobile) | 1.2 | 700 | `yapchat` wordmark + sparkle |
| `sizeMeta` | 12px | 1.2 | 700 | `ACTIVE NOW`, `N from your circle`, time pills — uppercase, letter-spaced |
| `sizeAuthor` | 16px | 1.2 | 700 | Card author names |
| `sizeBody` | 14px | 1.5 | 400 | Comment input, expanded caption, alerts |
| `sizeCaption` | 13px | 1.5 | 400 | Rail-card caption excerpts |
| `sizeHint` | 11px | 1.2 | 400 | `tap/click to share` hint under the dock |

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
| muted.soft | `#797593` | — | Decorative/large-text hints only |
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
  are approximated — the Penpot exports render the pills near-opaque — and are
  tuned in J2.
- **Camera/send gradient:** rose → iris at 135° (`#D7827E → #907AA9` light,
  `#EBBCBA → #C4A7E7` dark), sampled from the exports (midpoints read
  `#A57C9C` light / `#D3AFD5` dark).
- **Card art gradients** (fixture scenes only): dusk `#8775AB → #C3A2C1 →
  #DDACC2` with hills `#2F284C`/`#4B3F64`; sea and garden stops are in the
  token file. Live story cards show member photos, never these gradients.
- **Caption scrim:** ink at ~45% alpha over the lower card; captions on it use
  the fixed light `palette.light.surface` `#FFFAF3` in **both** themes
  (`≥ 13.9:1` over the darkest hill) - never the dark `--color-surface`.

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
| fixed light surface on caption scrim | ≥ 13.9:1 | ≥ 13.9:1 | Pass AA |

**Adjusted values (original mockup → shipped token):**

- Light muted `#797593` (4.02:1) → **`#6E6A87`** (4.72:1). The original stays
  as `muted.soft` for decorative hints; the 11px dock hint reads at
  large-equivalent size only.
- Light control boundary was unsampled in the exports → **`#87829F`** chosen
  for ≥ 3:1 (dark `#7E7A99`).
- Light danger was unsampled → **`#A03C63`** on `#FBF1F3` (berry-family).
- Dark tokens are unchanged from the mockups; every dark pair above passes.
- The pastel camera gradient keeps white off it: the camera/send glyph is
  **ink `#191724`** in both themes (≥ 4.66:1), not white (2.84:1 light).

## 4. Spacing, Radius, Border, Elevation, Motion

All in `design/tokens.json`; the J2 generator emits the CSS custom properties.

- **Spacing:** 4px base scale — 4, 8, 12, 16, 20, 24, 32, 48px. Screen
  paddings come from the export geometry (mobile rail card 306px wide at
  x=20-ish; desktop gap 32px).
- **Radius:** card 26px (full rounded corners since v1.1, no notch), dock /
  comment bar 32px (fully rounded 64px-tall pills), time pill / camera button /
  dots `9999px`, non-pill controls 12px. **Concave cradle:** the dock's scoop
  around the camera button (~24px) is the single intentional concave motif.
- **Border:** 1px everywhere; hairlines use `hairline`, control boundaries use
  `boundary` (≥ 3:1). Focus rings are 2px.
- **Elevation:** one soft shadow (`0 8px 24px`) lifts dock, comment bar and
  the expanded card; the camera button adds a soft rose halo ring. Nothing
  else is elevated.
- **Motion:** rail step 320ms, expand 300ms push-up, collapse 260ms
  push-down, hover 150ms — all ease-out. `scroll-snap-type: x proximity` keeps
  native momentum scrolling.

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
  44px), including dock labels (padded to the full 64px dock height), arrows,
  close button and comment send button.
- **Focus:** `:focus-visible` gets a 2px berry ring with 2px offset on every
  interactive element; the rail cards and comment input included.
- **Reduced motion:** under `prefers-reduced-motion: reduce`, all
  transitions/animations collapse to ≤ 0.01ms and the rail keeps instant
  scroll-snap positioning — the rail remains fully usable without motion.
- **Non-text contrast:** control boundaries ≥ 3:1; camera/send glyphs use ink
  on the pastel gradient for ≥ 4.5:1; the unread dot is accompanied by text
  state (see `design-stories.md`), never colour-only.

## 7. Implementation notes for J2

- `design/tokens.json` (W3C DTCG draft format) is the source of truth; J2
  generates `src/styles/tokens.css` from it. Values are never hand-tuned in
  CSS; changes go through the token file and this document.
- Fonts are self-hosted (Space Mono + DM Mono, OFL licences) with
  `font-display: swap` and a `ui-monospace` fallback stack; the wordmark
  family is provisional pending the exact-typeface follow-up.
- The old warm tokens (`--bg #faf7f2`, `--accent #a8431f`, …) are retired
  with this document; screenshot baselines are regenerated on CI when J2
  lands.
- Marked token provenance: `ADJUSTED` (changed from the mockup for
  accessibility), `DERIVED` (not visible in the exports, chosen here),
  `APPROXIMATED` (estimated from blurry/antialiased export regions).

## 8. Follow-ups

1. **Exact wordmark typeface** — identify it from the Penpot file or the
   owner's reference; until then Space Mono Bold stands in. Owner wants the
   real face if at all possible.
2. **Mono family review** — DM Mono legibility revisit after the stories
   screen ships (D2's revisit clause).
3. **Glass alpha tuning** — verify the approximated 82% fills against real
   backgrounds in J2.
4. **Manual theme toggle** — deferred low-priority future work (owner,
   2026-12-21/22).
