# Checkpoint 18 — Neon final cohesion & landing blueprint

Immutable snapshot of the completed retro-futurist web blueprint pass (app shell + landing/sign-in page) after the final Neon cohesion, CSS primitive extraction, tactile polish, and interaction seam cleanups.

## 1. Aesthetic principles (`DESIGN_NOTES.md`)

- **Core balance**: Middle ground between retrofuturist atmosphere and sleek, intuitive app ergonomics.
- **Visual language**: Vintage computer console and softened astrobrutalist geometry, warmed by technicolor vaporwave haze, grainy gradients, and the friendly sparkle wordmark.
- **Feel**: Subtle, reactive, and tactile across pointer, touch, touchpad, and keyboard inputs.
- **Fixed Penpot anchors**: Wordmark sparkles, profile avatar/sparkle construction, and brand geometry from `Chatmo — UI System` (`e7772416-37f3-8062-8009-29a0a02fcd3c`) remain exact across both `index.html` and `landing.html`.

## 2. Shared CSS primitives & tokens (`styles.css`)

- **Semantic ink, scrim & focus tokens**: `--ink-on-accent`, `--ink-on-scene`, `--pill-scrim`, `--scrim-mid`, `--scrim-deep`, `--focus-ring`, and `--focus-ring-shell` replace scattered literal hex/rgba values across all stylesheets.
- **Tactile grain layers**: Tuned `--grain` (cards, controls, underlay chat bay, dock) and `--grain-fine` (full-viewport shell backdrop).
- **Unified icon & glass surface primitives**: `--icon-surface-border` / `--icon-surface-bg` power all 34×34 squircle/circle chrome controls (`.story-viewer__close`, `.story-viewer__arrow`, `.friend-actions__surface`, `.settings-button__surface`, `.settings-back-button`); `--glass-surface-border` / `--glass-surface-bg` / `--glass-surface-inset` unify `.friend-card`, `.profile-identity-card`, `.profile-builder`, `.settings-group`, `.signin-console`, and `.spec-card`.
- **Single reduced-motion layer**: Centralized `@media (prefers-reduced-motion: reduce)` and `html[data-reduced-motion="true"]` rules cover standard elements, pseudo-elements, and `.story-viewer::backdrop`.

## 3. Visual & tactile polish

- **Multi-radial grainy background**: `.app-shell` and `.landing-shell` share a layered multi-radial atmospheric backdrop blended with `--grain-fine` and an inset shell vignette.
- **Glassy borders & surface cohesion**: Softened card borders (`--glass-surface-border`) and harmonized `--grain` washes eliminate flat/over-mauve surfaces across Stories, Messages, Profile, Settings, and Landing.
- **Harmonized friend cards (`messages.css`)**: Per-friend tints (`--friend-a-mix`, `--friend-b-mix`) mix smoothly in `oklab` with active palette tokens, layered with `--grain` and tactile `90ms` press feedback.
- **Retro-console telemetry scroll indicator (`styles.css`)**: Full-width hairline track with glowing active telemetry pip (`.indicator` / `.indicator-dot`) and aligned card-width `.status-row` / `.story-context` framing.
- **Seamless underlay chat bay (`story-expanded.css`)**: Recessed top shadow, `--grain` texture, elevated card drop-shadow while lifted, and legible chat typography (`10–11px`) sit cleanly underneath the lifted story artwork.

## 4. Gesture & interaction seam cleanups (`app.js`, `index.html`, `story-expanded.css`)

- **`--viewer-chat-reveal` single source of truth**: CSS (`height` and open `translateY`) and JS (`viewerChatRevealRatio()`) read the same custom property (`42%`) instead of duplicating magic constants.
- **`#active-comments` direct entry**: Clicking the story comments link from the rail now opens the expanded story viewer directly into its underlay chat bay (`openExpandedStory(..., { openChat: true })`).
- **`setView` modal cleanup**: Switching top-level views while the expanded viewer is open invokes `closeExpandedStoryImmediate()`, releasing scroll locks, animations, and gesture state cleanly; async `closeExpandedStory` also guards against mid-close interruptions.
- **Focusable `<main>` landmarks**: `#story-page` and `#messages-page` carry `tabindex="-1"` alongside `#profile-page` and `#settings-page` for consistent programmatic focus landing.

## 5. Landing & sign-in blueprint (`landing.html`, `landing.css`)

- Standalone sign-in and product introduction page reusing `styles.css`, `scenes.css`, all four Pearl-nebula / Sunfade palettes, and the exact Penpot-anchored three-sparkle wordmark.
- Includes an Atmosphere handle sign-in console (`@you.bsky.social`, scoped-PDS trust copy, inline validation feedback), an interactive story card preview supporting swipe/wheel/keyboard browsing and vertical under-story chat reveal, a three-card spec strip, alpha disclaimer footer, zero dead CSS rules, and inherited `prefers-reduced-motion` support.
