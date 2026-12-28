# Design

Status: settled

The visual direction for chatmo is **D45: `Chatmo — UI System`** (Penpot
`e7772416-37f3-8062-8009-29a0a02fcd3c`, offline snapshot in
[`design/penpot-exports/chatmo-ui-system/`](../design/penpot-exports/chatmo-ui-system/README.md))
and the `18-neon-final` responsive blueprint, superseding the earlier
`v1.7/v1.8` `chatmo-design` aesthetic (D1–D13). This spec replaces the earlier warm
"neighbourhood clubhouse" direction in full; the old warm token values are
retired and `src/styles/tokens.css` is generated from
[`design/tokens.json`](../design/tokens.json) by `scripts/build-tokens.mjs`.

- **Design source:** the chatmo-design repository (Penpot file + versioned
  exports `design/versions/v1` … `v1.8`, page `07 Desktop v2`, and the
  hand-authored HTML/CSS reference under
  `design/exports/html/desktop-v2/`). Its exports are the approved look; this
  spec and `design/tokens.json` are the implementation contract. The
  hand-authored reference is a read-only geometry/token source — port it to
  our self-hosted fonts, inline SVG, `prefers-color-scheme` and native
  forms/links; never copy its Google Fonts link, theme JS, text glyph arrows
  or unadjusted low-alpha overlay text.
- **Scope:** the stories main screen (rail + mobile expanded + desktop v2
  overlay + main-menu dock) is the designed surface; see
  [`design-stories.md`](design-stories.md) for the implementable spec.
  D40 makes the bottom dock the main-menu tab bar (`stories` | centre |
  `messages`) shared by `/stories` and the `/messages` inbox only; D43 makes
  the centre a camera chooser on `/stories` and a compose-message pencil
  (recipient popover) on the inbox, and persists only the `<nav class="dock">`
  pill with page-owned popovers.
  Sign-in / landing (`/`) implements its approved handoff — see
  [section 8](design/landing.md#8-sign-in--landing).
  The profile hub (`/profile`, D35: read-only identity, friends and settings)
  moves the `09 Friends` handoff to `/profile` — see
  [section 10](design/profile.md#10-profile-hub-and-friends-formerly-friends).
  The home page (`/home/<actor>`, D42: chatmo-theme home content or default
  identity view) and its `/profile/home` builder (home content plus the
  "Your profile" editor: display name, bio, avatar) plus `/profile` hub card —
  see [section 10.3](design/home.md#103-home-page-d42) and
  [section 10.4](design/home.md#104-home-builder-d42-142).

This is the index. The spec lives in the per-surface files under `design/`;
every section number is stable and referenced from docs and code. Read the
row, then open only the surface file a change needs.

[`design/manifest.json`](../design/manifest.json) indexes every committed
screenshot baseline state (surface, route, viewport, theme, spec anchor and
e2e test); `pnpm design:check` validates it and the `/dev/design` contact
sheet previews every entry (see
[development.md](development.md#live-design-previews)).

| File | Sections | What's in it |
|---|---|---|
| [design/foundations.md](design/foundations.md) | §1–§7, §11 | Mood and principles, typography, colour and contrast, spacing/radius/border/elevation/motion, light/dark, accessibility, implementation notes, follow-ups |
| [design/landing.md](design/landing.md) | §8 | Sign-in / landing at `/` |
| [design/errors.md](design/errors.md) | §9 | Not-found / error screens (404, 500) |
| [design/profile.md](design/profile.md) | §10, §10.1 | Profile hub and friends at `/profile` (identity, friends, Your home card, settings, profile button) |
| [design/messages.md](design/messages.md) | §10.2 | Direct messages at `/messages` (D39), including the D40/D43 inbox dock, compose centre and recipient popover |
| [design/home.md](design/home.md) | §10.3, §10.4 | Home page at `/home/<actor>` (D42): chatmo theme, identity/default states, entry links; `/profile/home` builder (home editor + "Your profile" editing) and `/profile` home card |
| [design/stories-mobile.md](design/stories-mobile.md) | §12.1, §12.2, §12.5, §12.6 | Mobile stories: rail, expanded photo/chat sheet, posting submit lock, main-menu dock, camera chooser, compose centre/recipient popover and composer popup |
| [design/mobile-shell.md](design/mobile-shell.md) | §12, §12.3, §12.4 | Mobile-native app shell (viewport, safe areas, overscroll), profile/login/error shell rows, touch/keyboard polish and responsive verification |

## Design-change checklist

One design change = tokens diff + spec section + preview/fixture/baseline
refresh + `type/design` issue fields:

1. **Tokens diff:** change values only in `design/tokens.json` (never hand-edit
   `src/styles/tokens.css`), regenerate with `pnpm tokens:build`, and run the
   generator check (`node scripts/build-tokens.mjs --check`, also covered by
   `pnpm design:check`) and the token unit tests. Record new or adjusted values
   and their provenance in [foundations.md](design/foundations.md) (sections 3
   and 7).
2. **Spec section:** update the matching surface file under `design/` (and
   `docs/design-stories.md` for the stories screen); keep section numbers,
   headings and links valid.
3. **Preview/fixture/baseline refresh:** update the `/dev/*` previews,
   fixtures, `design/manifest.json` and unit/e2e assertions from the spec;
   refresh screenshot baselines from the Linux CI artifact (never locally);
   run `pnpm design:check` and review `/dev/design` so the manifest, preview
   `screen` keys, spec anchors, tests and tokens agree.
4. **`type/design` issue fields:** open or update the issue using
   `.github/ISSUE_TEMPLATE/design.yml`, filling in the surfaces, the
   states × viewports × themes covered, and the tokens changed.
