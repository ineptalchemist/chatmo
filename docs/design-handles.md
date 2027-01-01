# Design Handles

A 1-page index for restyling chatmo without reading the backend, protocol, or view-model stack.

## 1. Where to edit what

| Want to change… | Edit this file |
| --- | --- |
| Palette colors (`pearl-dark`, `pearl-light`, `sunfade-dark`, `sunfade-light`), shadows; legacy `StoryRail` `--story-card-width` / `--rail-padding` (D46 live/prototype width is owned by `StoriesShell`) (grain tokens `--grain`/`--grain-fine` live here but are currently `none`) | `src/styles/theme.css` |
| D46 page shells (`StoriesShell`, `MessagesShell`, `ProfileScreen`): shell geometry, dock morph timings/widths, card-width and profile page padding handles | `src/components/StoriesShell.astro`, `src/components/MessagesShell.astro`, `src/components/ProfileScreen.astro` |
| Shared glass cards, tinted `oklab` cards, icon buttons, sparkled avatars, popover menus, pill buttons, display headings | `src/styles/primitives.css` |
| D46 shared handles (`--d46-*`), search field, dock surface, morph panel, send button, preview chrome | `src/styles/d46.css` |
| App shell atmosphere/surface (`.app-shell`, `.app-shell-surface`) & viewport lock | `src/styles/global.css` |
| SSR palette/motion cookies (`chatmo_palette`, `chatmo_motion`) & pre-paint `window.__chatmoTheme` | `src/layouts/Base.astro` |
| Layout/positioning of a specific screen | The `.astro` component in the Screen Map below |

## 2. Shared primitives (`src/styles/primitives.css`)

| Class | Role | Key variables |
| --- | --- | --- |
| `.d45-icon-surface` | `34×34` rounded-11px glass icon surface inside `44×44` buttons | `--icon-surface-bg`, `--icon-surface-border` |
| `.d45-glass-card` | Translucent grainy glass card (empty states, peer header, section cards) | `--glass-surface-bg`, `--glass-surface-border`, `--glass-surface-inset` |
| `.d45-tinted-card` | Dual-hue `oklab` grainy glass card (friend cards, tinted tiles) | `--card-a`, `--card-b` (set inline or per-class) |
| `.d45-avatar-spark` | `44×44` framed avatar (`32px` circle + `16/9/7px` 4-point sparkles) | `--brand-spark-one/two/three`, `--card-a-mix` |
| `.avatar-placeholder` | Deterministic no-avatar placeholder chip: layered pastel gradient + sparkle motif + legible ink initial; tint via `data-avatar-tint="rose\|iris\|foam\|gold"` | `--avatar-tint-<tint>-a/b` (palette stops in `theme.css`), `--ink-on-accent`, `--avatar-*` motif handles |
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
- **Avatar placeholder tints:** `--avatar-tint-rose/iris/foam/gold-a/b` per palette (theme.css); consumed by `.avatar-placeholder` (`data-avatar-tint` or legacy `data-tone`)
- **Textures & elevation:** `--grain`, `--grain-fine` (currently disabled: both set to `none` in `theme.css`), `--shadow-card`, `--shadow-control`, `--shadow-dock`
- **Fluid geometry:** `--story-card-width`, `--rail-padding` in `theme.css` are the legacy `/dev/stories` `StoryRail` formula. D46 live `/stories` and `/dev/story-carousel` get their `--story-card-width` from `StoriesShell` (`min(calc(100cqw - 40px), clamp(120px, calc(var(--stories-layout-h) * 0.6375 - 200px), 306px))`, capped at `350px` at `>=1024px`, pinned to `153px` on short viewports); `StoryCarousel` consumes it via `--sc-rail-w` with a `306px` standalone fallback. Never use `100vw`/`100dvw` inside the app shell — use `100cqw` or `100%`.
- **Legacy v1.7 boundary (`src/styles/tokens.css`):** Generated from `design/tokens.json` via `pnpm tokens:build` (never hand-edit). These tokens are a geometry/typography scale plus compatibility aliases: `theme.css` bridges legacy `--color-*` names onto the active D45 `--shell`/`--ink`/`--accent` palette, so change the D45 palette tokens (not the generated `--color-*` values) for a theme change. Secondary story/compose surfaces (`StoriesComments`, `CommentBar`, `StoriesEmptyState`, `StoriesRailSkeleton`, `StoryExpandedDesktop`, `StoryExpandedCarousel`, `ComposeRecipientList`) still consume some legacy `--color-*`, `--elevation-*`, `--glass-blur`, `--radius-card`, and `--gradient-compose` tokens — and a few unit tests assert on those names; `StoryComposer` is D46-themed with local `--composer-*` handles + D45 palette tokens (keeps only shared `--size-composer-w`/focus/danger/vh utilities, plus one bridged legacy `var(--color-bg)` fallback in its preview background). The shared D46 layer in `src/styles/d46.css` uses the D45 palette names directly.

## 4. Screen → UI files

| Route | Page & UI components |
| --- | --- |
| Shared chrome | `src/components/AppTopBar.astro`, `src/components/SparkleGroup.astro`, `src/components/ProfileButton.astro`, `src/components/SparkledAvatar.astro`, `src/components/StoryDock.astro`, `src/components/ComposeRecipientList.astro`, `src/components/MorphComposer.astro` |
| Shared D46 page shells | `src/components/StoriesShell.astro` (live `/stories` + `/dev/story-carousel`), `src/components/MessagesShell.astro` (live `/messages` + `/dev/messages-prototype`), `src/components/ProfileScreen.astro` (live `/profile` + `/dev/profile-prototype`) |
| Dev prototypes (D46) | `src/pages/dev/messages-prototype.astro`, `src/pages/dev/story-carousel.astro` (both mount their shared shell), `src/pages/dev/profile-prototype.astro`, `src/components/MessagesHub.astro`, `src/components/messages-hub.ts`, `src/components/StoryCarousel.astro`, `src/components/story-carousel.ts`, `src/components/ProfileHub.astro`, `src/components/profile-hub.ts`, `src/components/ProfileFriendsPanel.astro`, `src/components/ProfileSettingsPanel.astro`, `src/components/profile-settings.ts`, `src/styles/d46.css` |
| `/stories` | `src/pages/stories.astro`, `src/components/StoriesShell.astro`, `src/components/StoryCarousel.astro`, `src/components/story-carousel.ts`, `src/components/stories-live.ts`, `src/components/StoriesTopBar.astro`, `src/components/StoryDock.astro`, `src/components/MorphComposer.astro`, `src/components/StoryComposer.astro`, `src/components/StoriesEmptyState.astro`, `src/components/StoriesRailSkeleton.astro` (`StoryRail`, `StoryViewerDialog`, `StoryExpandedCarousel` + runtimes remain the `/dev/stories` and screenshot reference) |
| `/messages` | `src/pages/messages/index.astro`, `src/components/MessagesShell.astro`, `src/components/MessagesHub.astro`, `src/components/messages-hub.ts`, `src/components/messages-live.ts`, `src/components/MorphComposer.astro`, `src/components/MessagesSkeleton.astro` (`MessagesInbox.astro` remains the legacy `/dev/messages` reference) |
| `/messages/<did>` | `src/pages/messages/[peer].astro`, `src/components/MessagesTopBar.astro`, `src/components/MessagesThread.astro`, `src/components/MessageRow.astro`, `src/components/MessageComposer.astro` |
| `/profile` & `/profile/home` | `src/pages/profile.astro`, `src/components/ProfileScreen.astro`, `src/styles/profile.css`, `src/components/ProfileHub.astro`, `src/components/ProfileTabs.astro`, `src/components/ProfileFriendsPanel.astro`, `src/components/ProfileSettingsPanel.astro`, `src/components/HomePage.astro`, `src/components/HomeEditor.astro`, `src/pages/profile/home.astro` (legacy `ProfileIdentity`/`ProfileHomeCard`/`ProfileFriendsIntro`/`ProfileCircleLists`/`ProfileSettings` remain the `/dev/profile` reference) |
| `/home/<actor>` | `src/pages/home/[actor].astro`, `src/components/HomePage.astro` |
| `/settings` & `/settings/sessions` | `src/pages/settings.astro`, `src/components/SettingsFramework.astro`, `src/pages/settings/sessions.astro`, `src/components/SettingsSessions.astro` |
| `/` (Landing) | `src/pages/index.astro`, `src/components/LoginLanding.astro`, `src/components/login-landing.ts` |
| Error pages | `src/pages/404.astro`, `src/pages/500.astro`, `src/components/ErrorScreen.astro` |

## 5. Styling guardrails (enforced by unit tests)

- **No `100vw` / `100dvw`:** use `100cqw` (`.app-shell` is an inline-size container) or `100%`.
- **Hover gating:** wrap every `:hover` rule in `@media (hover: hover) and (pointer: fine)`.
- **Breakpoint allowlist:** use fluid `clamp()` and `@media (min-width: 1024px)` (or `max-width: 1023px`, `min-width: 1100px`, `max-height: 559px`).
- **Live preview without PDS:** `nix develop -c pnpm dev:preview` (`CHATMO_DATA=fake`, `http://127.0.0.1:4321`).
- **Live design workbench:** `http://127.0.0.1:4321/dev/primitives` (all D45 knobs, palette tokens, `.d45-*` primitives and the shared D46 handles/classes) and `http://127.0.0.1:4321/dev` (all preview routes with live 4-palette & gentle-motion toolbar).
- **Visual snapshot & overflow check:** `nix develop -c pnpm design:snap` (supports `--only=landing,messages`, `--palette=sunfade-light`, writes PNGs to `/tmp/opencode/chatmo-snaps/<palette>/`).

## 6. D46 prototype layer (messages + story carousel + profile hub)

Prototype routes: `/dev/messages-prototype` (`?screen=mobile|mobile-keyboard|desktop|...`),
`/dev/story-carousel` (`?screen=mobile|desktop|...`) and `/dev/profile-prototype`
(`?screen=mobile-populated|desktop-populated|...`, `&tab=profile|friends|settings`). All three
import `src/styles/d46.css`. Production `/profile`, `/messages` and `/stories` reuse the same
shells and layer: `ProfileScreen` (`ProfileHub` + `ProfileTabs` inside the shared `AppTopBar`);
`MessagesShell` (`MessagesHub` + floating morph dock + `MorphComposer`); `StoriesShell`
(`StoryCarousel` + floating morph dock + `MorphComposer`), while the old `/dev/messages` preview
and the D45 stories components remain reference surfaces. Use `http://127.0.0.1:4321/dev` as the
playground index (with the live palette/motion toolbar).

Quick handles: `--d46-dock-shadow`, `--d46-dock-border`, `--d46-search-focus-shadow`,
`--d46-search-border`, `--d46-action-shadow`, `--d46-list-divider`, `--d46-list-radius`;
stories shell `--story-card-width`, `--stories-dock-bottom`, `--stories-dock-bottom-keyboard`,
`--story-morph-duration/ease/open-w`, `--story-morph-tab/reply-motion`, runtime drag morph `--sc-dock-delta`, `--sc-dock-scale-min/span`; messages shell
`--messages-dock-bottom`, `--messages-dock-bottom-keyboard`, `--messages-morph-duration/ease/open-w`,
`--messages-morph-tab-motion`, plus hub `--messages-card-active-shadow`,
`--messages-card-active-border`, `--messages-bubble-shadow`; story carousel
`--sc-card-shadow-active`, `--sc-card-border-active`; profile shell `--profile-page-pad-*`,
`--profile-page-wide-pad-*`; profile `--profile-tab-color-active`, `--profile-tab-dot-color`,
`--friends-invite-height`, `--friends-invite-radius`, `--settings-swatch-btn-w`,
`--settings-link-min-h`.

The `/dev/primitives` workbench renders the shared `d46.css` handles and classes
(`.d46-dock-surface`, `.d46-search-field`, `.d46-action-button`,
`.d46-list-card`, `.d46-morph-panel`) next to the D45 tokens, with the palette
and motion toolbar available on every `/dev` page.

### Shared handles & classes (`src/styles/d46.css`)

| Handle / class | Role |
| --- | --- |
| `--d46-border-card`, `--d46-border-accent`, `--d46-border-soft`, `--d46-border-popover` | Border values shared by prototype surfaces |
| `--d46-dock-bg/border/border-open/radius/shadow/blur/grain-size` + `.d46-dock-surface` | Floating morph dock pill surface (messages composer + story reply); shares the 92% shell fill, line border, dock shadow and glass blur of the camera chooser popover |
| `--d46-panel-bg/border/radius/shadow/blur` | Dock popover cards |
| `--d46-search-height/input-height/padding/gap/radius/bg/border/focus-shadow/icon-*/input-*/clear-*` + `.d46-search-field`, `.d46-search-icon`, `.d46-search-input`, `.d46-search-clear` | Shared minimalist search field used by the top conversation search and the dock compose search; includes the 16px mobile input floor |
| `--d46-action-size/radius/border/bg/shadow/icon-*/press-scale/hover-filter` + `.d46-action-button` | Gradient action button shared by `MorphComposer` and the profile invite submit (local `--d46-action-*` overrides tune border/grain/size/hover) |
| `--d46-list-radius`, `--d46-list-radius-wide`, `--d46-list-divider` + `.d46-list-card` | Overflow-hidden list card with hairline row dividers and responsive radius, shared by profile friend lists and settings cards |
| `--d46-morph-panel-padding/offset` + `.d46-morph-panel` | Absolute overlay geometry for the morph composer/reply panels |
| `--d46-frame-ring-width/color`, `--d46-preview-*` + `.preview*`, `.frame*`, `.screen-*`, `.screens` | Shared `/dev` preview chrome and frame sizing |

### Component handles (edit at the top of each component's `<style>`)

| Component | Handles | Notes |
| --- | --- | --- |
| `src/components/StoriesShell.astro` | `--stories-layout-h` (fallback chain `--shell-height` → `--stories-frame-h` → `--app-height`), `--story-card-width` (306px mobile / 350px `>=1024px` / 153px short viewport; single D46 source, consumed by `StoryCarousel` via `--sc-rail-w` and `StoriesTopBar`), `--stories-dock-bottom`, `--stories-dock-bottom-keyboard`, `--story-morph-duration/ease/open-w`, `--story-morph-tab-motion`, `--story-morph-reply-motion`; drag-only runtime handles `--sc-rail-drag-p` (registered non-inheriting), `--sc-dock-delta`, `--sc-dock-scale-min/span` | Shared live `/stories` + `/dev/story-carousel` root: topbar slot, rail/stage slot, skeleton/overlay slots, floating dock + reply `MorphComposer`. Live gets `.app-shell`; previews pass `preview` for `.app-shell-surface` + `.stories-screen--preview` (`data-stories-shell="live\|preview"`, `data-frame`). Owns keyboard-open dock padding and short-viewport card/rail rules; flex order map `1 topbar · 2 alerts (live slot) · 4 stage/empty · 5 dock`. During `.is-rail-dragging` the dock keeps a fixed open-width layout and paints its pill via the `.morph-dock__surface` layer at `scaleX(--sc-dock-scale)` while tabs/camera/reply slide and fade without per-frame width layout; release hands the visual width back to the base dock width transition. Cross-component contract: listens for `.story-carousel[data-state='expanded']`, `.is-rail-dragging` and runtime `--sc-rail-drag-p` for dock morphing |
| `src/components/MessagesShell.astro` | `--messages-dock-bottom`, `--messages-dock-bottom-keyboard`, `--messages-dock-clear-extra/keyboard`, `--messages-morph-duration/ease/open-w`, `--messages-morph-tab-motion` | Shared live `/messages` + `/dev/messages-prototype` root: `AppTopBar`, page/inner/stage layout, streamed `MessagesSkeleton` + `MessagesHub` (`stream` for live, resolved `stage` for previews), floating dock + composer `MorphComposer` + `StoryDock`. Live gets `.app-shell`; previews pass `preview` for `.app-shell-surface` + `.messages-screen--preview` (`data-messages-shell`). Owns the keyboard trio (`[data-keyboard-open='true']`, `.frame--keyboard`, `html.keyboard-open`) and consumes `.messages-hub[data-state='expanded']` for dock morphing |
| `src/components/MessagesHub.astro` | `--messages-morph-dur` (ms, read by runtime), `--messages-morph-ease`, `--messages-dock-gap` (px, read by runtime), `--messages-card-*` (width/height/pad/cols/radius/border/shadow/focus/chevron), `--messages-micro-*`, `--messages-search-*`, `--messages-chat-*`, `--messages-bubble-*`, `--messages-collapse-*`, `--messages-delete-size`, `--messages-delete-color`, `--messages-delete-hover-color`, `--messages-alert-*`, `--messages-empty-pad` | Conversation list, in-place expanded chat, unread/search row, live delete/alert states; `live` enables the JSON send/delete path |
| `src/components/messages-hub.ts` | consumes `--messages-morph-dur` and `--messages-dock-gap` from CSS; runtime constants remain fallbacks | Search, expansion/collapse, keyboard resize, swipe/double-tap, live optimistic send/delete + `messages-hub:send-state`/`state-change`/`focus-composer` events |
| `src/components/messages-live.ts` | `--shell-height` (published px height for the compose popover), local keyboard-open state on `.messages-screen` | Live `/messages` shell glue: morph-dock submit/status/draft, popover close, visualViewport keyboard tracking |
| `src/components/StoryCarousel.astro` | `--sc-*` geometry (`--sc-expanded-w` fills available height with the workshop `408px` cap and original >900px scaling; `--sc-rail-w: var(--story-card-width, 306px)` consumes `StoriesShell`'s width) + `--sc-card-*` borders/radii/shadows, `--sc-pill-*`, `--sc-icon-*`, `--sc-close-surface-*`, `--sc-chat-*`, `--sc-room-*`, `--sc-arrow-*`, `--sc-focus-*`, `--sc-pip-*`, `--sc-placeholder-*` (sun/glow, star, three hill tones, film tint, dusk/tide/bloom skies, water, moon), `--sc-focus-fade` (760ms)/`--sc-focus-fade-return` (240ms)/`--sc-focus-fade-ease` (`cubic-bezier(0.4, 0, 0.2, 1)` gentle cross-fade)/`--sc-image-zoom`/`--sc-reveal-mask-size`/`--sc-reveal-edge-start`/`--sc-reveal-edge-end`/`--sc-reveal-visible`/`--sc-reveal-hidden` (directional focus reveal, placeholder fades under the photo across the full 760ms; RTL mirrors mask side and offsets); runtime drag/focus handles `--sc-offset-x`, `--sc-card-focus-p`, `--sc-card-chat-p`, `--sc-focus-opacity`, `--sc-focus-scale`, `--sc-focus-wipe-start/end/angle` are registered non-inheriting in `d46.css` and written per consumer element | Story cards, ring layout (circular for 3+ cards, linear non-wrapping without ghost peeks for 2), underlay chat/composer, and the fourth full-width chat sheet (bottom-anchored upward growth, 800px desktop cap, siblings pushed outward, controls/topbar left visible, single image-surface chat-mode icon; its root height follows the keyboard-pinned `--sc-viewport-h` so the sheet stays anchored to the top); unfocused/ghost cards show the scene placeholder (`data-placeholder-variant="dusk\|tide\|bloom"` cycling per card, tinted by each palette's scene/land/glow/haze tokens; `dusk` mirrors Penpot's developed card art) and avatar row with post text tucked away, focused current cards sweep the loaded photo and caption in left→right (or right→left via `data-focus-direction="rtl"`); live mode adds lazy comments, JSON mutations and URL state, with replies owned solely by the shared morph dock (D47: no inline composer); renders per-slide `data-comments-loaded`, chat alerts and author home links. During non-full-chat expanded horizontal drags, resizing real cards keep the expanded layout footprint and paint via transform scale with a stable corner clip while unscaled chrome renders in a per-slot `.story-carousel__drag-chrome` overlay (author/close plus a chat-translated `.story-carousel__drag-surface` layer for time pill, caption and chat-mode); the overlay has a transparent 1px border so chrome positions match the card padding box. Offscreen slots cull/park (`data-drag-visible` scopes `will-change`), zero-progress chats hide (`data-drag-chat`), and image/caption focus masks resolve locally. Full-chat and ghost cards stay on the width/height geometry path |
| `src/components/story-carousel.ts` | consumes CSS handles only; live mode adds `data-carousel-live` state + root `data-active-*` fields | Circular state machine, FLIP/lift/chat/full-chat gestures, continuous four-detent vertical pointer axis (rail → expanded photo → chat → full chat; slow drags peek and settle nearest, smartphone/pointer drag flicks up to 360ms move one state; wheel steps through the states with animated transitions, scrolls chat first and hands off at list edges), horizontal rail physics with analytic focus interpolation using heavier wheel-specific smoothing/speed caps/friction (`RAIL_WHEEL_*`, `EXPANDED_WHEEL_*`), lazy `/api/stories/comments` reads, optimistic JSON comment send/delete-free mutation + rollback alerts, `story-carousel:active`/`reply-state`/`state-change` (incl. `chatFull`) events, live `history.replaceState` URL sync (full chat is transient); expanded horizontal drags update logical selection + rebase the ring lightly at the midpoint without rebuilding comments or clearing every card, keep slot offsets in JS (`slotOffsets`), resolve focus properties once per card into cached consumer elements, park offscreen slots far offscreen while skipping their work, build/refresh/reuse per-slot chrome overlays lazily only while a non-full-chat card is resizing (`ensureHorizontalDragChrome`/`clearHorizontalDragChrome`), skip updating hidden original chrome, invalidate focus cache entries on layer transitions/settle, and skip comment-list DOM rebuilds when the slide's comment array identity is unchanged |
| `src/components/stories-live.ts` | `--shell-height` (current visible shell), `--stories-layout-h` (pinned pre-keyboard layout height), `--sc-host-h`, `data-keyboard-open` on `.stories-screen` | Live `/stories` shell glue: morph-dock reply submit/status/draft, active slide form fields, popover close, visualViewport keyboard tracking and geometry pinning while the keyboard is open |
| `src/layouts/keyboard-reveal.ts` | consumes `visualViewport` and Base's `--keyboard-inset`/`html[data-keyboard-open]` | Global keyboard polish: reveal focused editable fields inside their inner scroller and keep bottom-pinned thread/chat/composer/form scrollers anchored when the keyboard opens |
| `src/pages/stories.astro` | no visual geometry handles; live-only `.stories-active-count` offset and `.stories-alerts`/`.stories-empty-wrap` layout remain page-local | Live `/stories` streaming data/actions + stage content inside `StoriesShell`; shell owns card, topbar slot, dock and morph geometry (matches `/dev/story-carousel`) |
| `src/components/ProfileScreen.astro` | `--profile-page-pad-top/x/bottom`, `--profile-page-wide-pad-top/x/bottom` | Shared live `/profile` + `/dev/profile-prototype` root: `.page` scroller, shared `AppTopBar variant="profile"` with `ProfileTabs`, `ProfileHub showHeader={false}`. Live gets `.app-shell`; previews pass `preview` for `.app-shell-surface` + `.profile-screen--preview`; exposes `data-profile-screen="live\|preview"` and `profileTabsIdPrefix` |
| `src/components/ComposeRecipientList.astro` | `--recipient-panel-gap`, `--recipient-scroll-pad`, `--recipient-row-*`, `--recipient-avatar-*`, `--recipient-list-gap`, `--recipient-empty-*` | Dock compose recipient rows; search uses `.d46-search-*` |
| `src/components/StoryDock.astro` | `--dock-border/bg/shadow/blur`, `--dock-popover-*` | Dock pill + camera/compose popovers; searchable popover caps to `--shell-height`; camera chooser is a compact centered vertical pill with two 44px icon buttons and visually hidden names, sharing the dock glass tokens (`--dock-popover-*` alias `--dock-bg/border/shadow/blur`; camera input `accept="image/*"` + `capture="environment"`, gallery explicit JPEG/PNG/WebP) |
| `src/components/StoryComposer.astro` | `--composer-surface`, `--composer-border`, `--composer-radius`, `--composer-field-bg`, `--composer-field-border`, `--composer-quiet-border`, `--composer-preview-h` (compose `width: min(--size-composer-w, 100%)`) | D46 photo-first composer sheet: mobile/touch bottom-sheet (grip, 28px corners), desktop centered 32px glass card; `new story` eyebrow (visually hidden dialog label) + 44px close link, preview hero with vignette/`preview` tag, dashed file field + gradient selector button, sparkle caption input, gradient `Post story` pill + ghost `Cancel`, shield-check note; error/alert and submit-lock states preserved |
| `src/components/MorphComposer.astro` | `--morph-form-gap`, `--morph-input-*`, `--morph-placeholder-opacity`, `--morph-send-icon-*` | Shared reply/message form; send button uses `.d46-action-button` handles |
| `src/components/SparkledAvatar.astro` | `--sparkled-avatar-frame/size/border/radius/bg/img-bg/color/font-*` | Shared 44px framed avatar (ProfileButton + MessagesHub); placeholder fills come from `.avatar-placeholder` |
| `src/components/ProfileHub.astro` | `--profile-hub-*`, `--profile-brand-*`, `--profile-panel-*-mt`, `--profile-alert-*`, `--profile-home-*`, `--profile-owner-*` | Three-tab profile surface panels, alerts, HomePage tab spacing and owner edit/view links; both live `/profile` and `/dev/profile-prototype` mount it through `ProfileScreen` with `showHeader={false}` so `AppTopBar` owns the tabs |
| `src/components/ProfileTabs.astro` | `--profile-tab-*` (width/wide-width/min-h/gap/radius/icon-*/dot-*/color*/press/motion/focus) | Icon tabs (profile / friends / settings) shared by the `AppTopBar` profile-tabs state on live `/profile` and `/dev/profile-prototype` |
| `src/components/profile-hub.ts` | button click + `←/→/Home/End` tab switching, `role=tab`/`aria-selected`, per-root scoping, external `[data-profile-tabs]` lookup + `syncUrl` (`?tab=`) | Runtime, no visual handles |
| `src/components/ProfileFriendsPanel.astro` | `--friends-panel-*`, `--friends-invite-*` (pill height/pad/border/bg/shadow/blur/focus + `.d46-action-button` submit overrides), `--friends-link-*`, `--friends-lists-*`, `--friends-group-*`, `--friends-row-*`, `--friends-name/meta-*`, `--friends-text-btn-*`, `--friends-icon-btn-*`, `--friends-avatar-*`, `--friends-empty-*` | Minimal invite pill, invite-link flow, grouped friend lists, icon-only message + remove actions |
| `src/components/ProfileSettingsPanel.astro` | `--settings-panel-*`, `--settings-section-title-*`, `--settings-row-*`, `--settings-label/value-*`, `--settings-swatch-btn-*`, `--settings-swatch-*` (sizes, border, shadow, gloss, selected, press + palette colors `--settings-swatch-<palette>-1/2/3`), `--settings-link-*`, `--settings-focus/hover-*` | Appearance palette swatches + gentle-motion switch; account links + sign out |
| `src/components/profile-settings.ts` | palette + gentle-motion cookie/token read-write via `window.__chatmoTheme` with dev fallback | Runtime, no visual handles |
| `src/pages/dev/messages-prototype.astro` | `--keyboard-sim-*` (preview keyboard overlay); shell handles come from `MessagesShell` | Preview frames only; mounts `<MessagesShell preview>` with deterministic stage fixtures and preview glue |
| `src/pages/dev/story-carousel.astro` | `--stories-frame-h` (maps `--d46-preview-mobile-h` / `--d46-preview-desktop-h` to `StoriesShell`'s `--stories-layout-h`); shell handles come from `StoriesShell` | Preview frame sizing only; mounts `<StoriesShell preview>` with fixture slides/screens and local reply/popover glue |
| `src/pages/dev/profile-prototype.astro` | `--d46-preview-intro-max`; page padding handles come from `ProfileScreen` | Preview page chrome only; mounts `<ProfileScreen preview>` with deterministic fixture views and `&tab=profile\|friends\|settings` |

Shared components in this layer: `StoriesShell.astro` (live `/stories` + story-carousel prototype),
`MessagesShell.astro` (live `/messages` + messages prototype), `ProfileScreen.astro` (live
`/profile` + profile prototype), `MorphComposer.astro` (live `/messages` + live `/stories` reply
dock + both preview dock forms), `MessagesHub.astro` (live `/messages` + messages prototype) and
`SparkledAvatar.astro` (top-bar `ProfileButton` + messages card avatars). Shared CSS primitives
used by the profile panels: `.d46-action-button` (invite submit), `.d46-list-card` (friend lists
and settings cards), `.d45-glass-card`/`.d45-switch` (settings), plus the shared preview chrome and
D46 handles in `src/styles/d46.css`.

**Shell ↔ surface contracts (load-bearing hooks for agents/tests):**

- `StoriesShell` reacts to `.story-carousel[data-state='expanded']`, `.story-carousel.is-rail-dragging`, and `--sc-rail-drag-p` (published by `story-carousel.ts`) to morph the dock; `story-carousel.ts` also publishes measured `--sc-dock-delta` and `--sc-dock-scale-min/span` on `.morph-dock` for the drag-only surface scale and child offsets. Live keyboard state is `data-keyboard-open="true"` on the shell. Root exposes `data-stories-shell="live|preview"` and preview frames add `data-frame`.
- `MessagesShell` reacts to `.messages-hub[data-state='expanded']` (published by `messages-hub.ts`) to morph the dock; keyboard clearance accepts live `data-keyboard-open="true"`, preview `.frame--keyboard`, and the prototype's `html.keyboard-open`. Root exposes `data-messages-shell="live|preview"`.
- `ProfileScreen` mounts the `AppTopBar variant="profile"` + `ProfileTabs` tablist and `ProfileHub` with `showHeader={false}` on both routes; root exposes `data-profile-screen="live|preview"`.
- Live shells add `.app-shell` (fixed viewport lock + shared surface); preview shells pass `preview` to get `.app-shell-surface` + the frame-relative modifier instead of copying the shell background.

**Live `/profile` integration:** the production route mounts `ProfileScreen` (`syncUrl`) inside
the persisted `AppTopBar` (`variant="profile"`), which carries `ProfileTabs` in a hidden slot and
swaps them in for `ProfileButton` via `.app-topbar--profile`. Tabs control the hub panels through
`aria-controls`; `/dev/profile-prototype` mounts the same `ProfileScreen preview` shell with
fixture data, while `/dev/profile` remains the legacy reference.

**Live `/messages` integration:** `/messages` imports `d46.css` and mounts `MessagesShell` with
`stream={hubPromise}`, `live`, searchable `recipientSearch` recipients, and `initMessagesLive()`.
The shell renders the shared `AppTopBar`, skeleton, `MessagesHub` and floating `.morph-dock`
wrapping `StoryDock` + `MorphComposer`. Expanding a card
or picking an existing thread recipient opens chat in place; sends/deletes post to the existing
`/messages/<peer>` enhanced JSON boundary with optimistic rows and rollback alerts, while mutuals
without a thread still hand off to the native `/messages/<peer>` route. `/dev/messages-prototype`
mounts the same `MessagesShell preview` with resolved fixture stage data; the old `/dev/messages`
preview remains a legacy reference.

**Live `/stories` integration:** `/stories` imports `d46.css` and mounts `StoriesShell expanded={storyTarget !== null}`
with `StoryCarousel live`, carousel-ordered active story records, and the floating `StoryDock` +
`MorphComposer` reply dock. Expanding/wrapping a card grows it in place and replaces the URL with
the canonical `?story=<repo>/<rkey>&carousel=1#story-slide-<slug>` via `history.replaceState`;
collapsing restores `/stories`. The runtime lazily fetches `/api/stories/comments` for unopened
slides, posts replies through the enhanced `/stories` JSON boundary with optimistic pending rows,
submission-id retry reuse, draft preservation and rollback alerts, while the server-rendered
`StoryViewerDialog` / `StoryExpandedCarousel` remain the `/dev/stories` and old-thread reference.
Direct story links render the streaming shell, and the hydrated `StoryCarousel` opens the
selected slide and `#story-chat-<slug>` anchor; `/dev/story-carousel` mounts the same `StoriesShell preview` with deterministic fixture slides/screens. Per D47, live interactions require JavaScript (no inline fallback composer).
