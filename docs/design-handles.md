# Design Handles

A 1-page index for restyling chatmo without reading the backend, protocol, or view-model stack.

## 1. Where to edit what

| Want to change… | Edit this file |
| --- | --- |
| Palette colors (`pearl-dark`, `pearl-light`, `sunfade-dark`, `sunfade-light`), grain textures, shadows, fluid `--story-card-width` | `src/styles/theme.css` |
| Shared glass cards, tinted `oklab` cards, icon buttons, sparkled avatars, popover menus, pill buttons, display headings | `src/styles/primitives.css` |
| App shell atmospheric radial background & viewport lock (`.app-shell`) | `src/styles/global.css` |
| SSR palette/motion cookies (`chatmo_palette`, `chatmo_motion`) & pre-paint `window.__chatmoTheme` | `src/layouts/Base.astro` |
| Layout/positioning of a specific screen | The `.astro` component in the Screen Map below |

## 2. Shared primitives (`src/styles/primitives.css`)

| Class | Role | Key variables |
| --- | --- | --- |
| `.d45-icon-surface` | `34×34` rounded-11px glass icon surface inside `44×44` buttons | `--icon-surface-bg`, `--icon-surface-border` |
| `.d45-glass-card` | Translucent grainy glass card (empty states, peer header, section cards) | `--glass-surface-bg`, `--glass-surface-border`, `--glass-surface-inset` |
| `.d45-tinted-card` | Dual-hue `oklab` grainy glass card (friend cards, tinted tiles) | `--card-a`, `--card-b` (set inline or per-class) |
| `.d45-avatar-spark` | `44×44` framed avatar (`32px` circle + `16/9/7px` 4-point sparkles) | `--brand-spark-one/two/three`, `--card-a-mix` |
| `.d45-menu` / `.d45-menu__item` | Native `[popover]` grainy glass action menu | `--shell`, `--grain`, `--glass-surface-border` |
| `.d45-pill-btn` (`--primary`, `--ghost`) | Pill CTA / glass / quiet buttons (`44px` hit target) | `--action-a`, `--action-b`, `--ink-on-accent` |
| `.d45-display-title` | Space Mono screen heading (`clamp(24px, 5vw, 32px)`) | `--font-wordmark`, `--ink` |
| `.d45-status-dot` | `4px` glowing status dot | `currentColor` (`--accent`) |
| `.d45-eyebrow` | Uppercase `9px` `0.11em` section eyebrow label | `--accent` |
| `.d45-group-card` | Dual-corner grainy glass section card (profile identity/builder, settings groups) | `--shell`, `--accent`, `--brand-spark-two`, `--grain` |
| `.d45-switch` | Pill toggle switch (`role="switch"`, `aria-checked="true"`) | `--accent`, `--ink` |
| `.d45-swatch` (`--pearl-dark`, `--pearl-light`, `--sunfade-dark`, `--sunfade-light`) | Two-tone vertical palette swatches (`/settings` & `/` landing) | `--swatch-<palette>-a/b` (in `theme.css`) |

## 3. Core tokens & Design Knobs (`src/styles/theme.css`)

- **Design Knobs (1-line global feel):** `--radius-card-sm` (`15px`), `--radius-card-md` (`18px`), `--radius-card-lg` (`20px`), `--radius-icon-btn` (`11px`), `--blur-glass` (`14px`), `--blur-glass-strong` (`18px`), `--grain-tile` (`56px`)
- **Surfaces:** `--shell`, `--shell-2`, `--shell-atmosphere-a`, `--shell-atmosphere-b`, `--glass-surface-bg`, `--glass-surface-border`, `--icon-surface-bg`
- **Text & accents:** `--ink`, `--muted`, `--accent`, `--ink-on-accent`, `--chip`, `--line`, `--focus-ring-shell`
- **Brand sparkles & gradients:** `--brand-spark-one`, `--brand-spark-two`, `--brand-spark-three`, `--action-a`, `--action-b`
- **Textures & elevation:** `--grain`, `--grain-fine`, `--shadow-card`, `--shadow-control`, `--shadow-dock`
- **Fluid geometry:** `--story-card-width`, `--rail-padding` (computed via `100cqw` inside `.app-shell` — never `100vw`)
- **Legacy v1.7 boundary (`src/styles/tokens.css`):** Generated from `design/tokens.json` via `pnpm tokens:build` (never hand-edit). Secondary story/compose surfaces (`StoryComposer`, `StoriesComments`, `CommentBar`, `StoriesEmptyState`, `StoriesRailSkeleton`, `StoryExpandedDesktop`, `StoryExpandedCarousel`, `ComposeRecipientList`) still consume some legacy `--color-*`, `--elevation-*`, `--glass-blur`, `--radius-card`, and `--gradient-compose` tokens — and a few unit tests assert on those names.

## 4. Screen → UI files

| Route | Page & UI components |
| --- | --- |
| Shared chrome | `src/components/AppTopBar.astro`, `src/components/SparkleGroup.astro`, `src/components/ProfileButton.astro`, `src/components/StoryDock.astro`, `src/components/ComposeRecipientList.astro` |
| `/stories` | `src/pages/stories.astro`, `src/components/StoriesTopBar.astro`, `src/components/StoryRail.astro`, `src/components/StoryCard.astro`, `src/components/StoryIndicator.astro`, `src/components/StoryViewerDialog.astro`, `src/components/StoryComposer.astro`, `src/components/StoriesComments.astro`, `src/components/CommentBar.astro`, `src/components/StoriesEmptyState.astro`, `src/components/StoriesRailSkeleton.astro`, `src/components/StoryExpandedDesktop.astro`, `src/components/StoryExpandedCarousel.astro`, `src/components/story-rail.ts`, `src/components/story-viewer.ts` |
| `/messages` | `src/pages/messages/index.astro`, `src/components/MessagesInbox.astro`, `src/components/MessagesSkeleton.astro` |
| `/messages/<did>` | `src/pages/messages/[peer].astro`, `src/components/MessagesTopBar.astro`, `src/components/MessagesThread.astro`, `src/components/MessageRow.astro`, `src/components/MessageComposer.astro` |
| `/profile` & `/profile/home` | `src/pages/profile.astro`, `src/styles/profile.css`, `src/components/ProfileIdentity.astro`, `src/components/ProfileHomeCard.astro`, `src/components/ProfileFriendsIntro.astro`, `src/components/ProfileCircleLists.astro`, `src/components/ProfileSettings.astro`, `src/components/ProfileEditor.astro`, `src/pages/profile/home.astro`, `src/components/HomeEditor.astro` |
| `/home/<actor>` | `src/pages/home/[actor].astro`, `src/components/HomePage.astro` |
| `/settings` & `/settings/sessions` | `src/pages/settings.astro`, `src/components/SettingsFramework.astro`, `src/pages/settings/sessions.astro`, `src/components/SettingsSessions.astro` |
| `/` (Landing) | `src/pages/index.astro`, `src/components/LoginLanding.astro`, `src/components/login-landing.ts` |
| Error pages | `src/pages/404.astro`, `src/pages/500.astro`, `src/components/ErrorScreen.astro` |

## 5. Styling guardrails (enforced by unit tests)

- **No `100vw` / `100dvw`:** use `100cqw` (`.app-shell` is an inline-size container) or `100%`.
- **Hover gating:** wrap every `:hover` rule in `@media (hover: hover) and (pointer: fine)`.
- **Breakpoint allowlist:** use fluid `clamp()` and `@media (min-width: 1024px)` (or `max-width: 1023px`, `min-width: 1100px`, `max-height: 559px`).
- **Live preview without PDS:** `nix develop -c pnpm dev:preview` (`CHATMO_DATA=fake`, `http://127.0.0.1:4321`).
- **Live design workbench:** `http://127.0.0.1:4321/dev/primitives` (all knobs, palette tokens & `.d45-*` primitives) and `http://127.0.0.1:4321/dev` (all preview routes with live 4-palette & gentle-motion toolbar).
- **Visual snapshot & overflow check:** `nix develop -c pnpm design:snap` (supports `--only=landing,messages`, `--palette=sunfade-light`, writes PNGs to `/tmp/opencode/chatmo-snaps/<palette>/`).
