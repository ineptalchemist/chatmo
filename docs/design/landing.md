# Design: sign-in / landing

Sign-in / landing at `/` (§8). Part of the [design index](../design.md).

## 8. Sign-in / landing

> **D45 update (2026-12-28):** Landing uses the `18-neon-final/landing.html` layout: header with canonical 3-sparkle wordmark, `24h stories` + `alpha` pill, and the 4-dot palette switcher; Atmosphere handle sign-in console (`any PDS works`, scoped-access trust copy, preserving `data-astro-reload` and error/signed-out notices); interactive 3-story preview card with vertical under-story chat reveal; 3-card spec strip (`members-only`, never `private`); and alpha footer.

`src/pages/index.astro` is the signed-out landing and sign-in screen, built from
the approved `08 Login` handoff in `chatmo-design` commit
[`1fc4ec9`](https://github.com/liminal-assembly/chatmo-design/commit/1fc4ec9cb9e059ede55136c047c06069ccab2bd0)
(`design/exports/html/login/`, read-only). It is a bare `Base` shell (its own
top bar, no shared `Nav` in Base) — mobile-first for the 390×844 frame with desktop composed
from the same CSS at ≥1100px, light/dark by `prefers-color-scheme`, self-hosted
fonts, native form POST only (no page-specific script, no external request;
Base mounts the D41 ClientRouter and the `/login` form carries
`data-astro-reload` so the cross-origin OAuth redirect stays a full-document
navigation).

- **Route and form:** `GET /` redirects signed-in viewers to `/stories`.
  Signed-out visitors get the sign-in card with `POST /login` (form carries
  `data-astro-reload` under D41: the 302 to the PDS/OAuth authorize URL is
  cross-origin and stays a full-document redirect) and the single
  required text field `name="handle"` (`id="handle"`, placeholder
  `maya.bsky.social`; `autocomplete="username"`, `autocapitalize="none"`,
  `autocorrect="off"`, `spellcheck="false"`, `enterkeyhint="go"`,
  `aria-describedby="handle-hint handle-note"`). The submit continues to the
  member's PDS OAuth consent flow. The page locks to the app shell
  ([section 12](mobile-shell.md#12-mobile-native-app-shell-viewport-safe-areas-overscroll))
  and scrolls inside `.page` with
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
  preview/description metadata come from the Base shell
  ([section 6](foundations.md#6-accessibility) and
  [section 12](mobile-shell.md#12-mobile-native-app-shell-viewport-safe-areas-overscroll)),
  and `<title>` is `chatmo — sign in`.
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
    `prefers-color-scheme`, no external requests or third-party scripts (the
    only scripts are the shared Base shell — the viewport sync and D41
    ClientRouter — plus `/login`'s `data-astro-reload` full-document opt-out).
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
