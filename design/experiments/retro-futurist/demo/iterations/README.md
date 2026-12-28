# Interactive demo iterations

The live demo files remain in the parent `demo/` directory. Each folder below is an immutable snapshot of a reviewed pass.

## 01 — card ratio + interaction review

`01-card-ratio-interaction-review/`

- One 390×844 app shell with seven stories
- Four palette modes in one CSS-variable system
- 350px / 549px card relationship at full mobile width
- Prev/next, clickable 24px indicator targets, keyboard arrows and native scroll-snap
- Touch supports vertical and horizontal panning
- `rail.scrollTo` avoids vertical page jumps during programmatic navigation
- Correct endpoint disabled state and accessible status/position announcements
- Current palette stays stable across carousel use and persists locally

## 02 — color composition + space scenes

`02-color-composition-space-scenes/`

- Corrects palette-wide composition so page haze, shell atmosphere, chip/action colors and story scenes switch as one system.
- Restores Pearl's rose → iris → sage action gradient and Sunfade's apricot → cherry action gradient.
- Adds a restrained shared star field plus per-scene celestial details to all seven cards.
- Keeps the iteration 01 geometry/interaction contract and adds endpoint disabled styling.

## 03 — shadow bleed + two-stop action

`03-shadow-bleed-and-two-stop-gradient/`

- Gives the story rail internal shadow bleed so the card elevation no longer clips at the lower edge without changing surrounding layout.
- Restores the intended 350px / 549px card relationship at full mobile width.
- Palette-tints card, phone, dock and control shadows with separate light/dark strengths.
- Uses exactly two centre-button gradient stops: Pearl rose → iris, Sunfade apricot → cherry.
- Keeps the astral scenes, seven-story carousel, palette persistence and responsive behavior intact.

## 04 — atmospheric orbital scenes

`04-atmospheric-orbital-scenes/`

- Rebuilds card 4 as an orbital blue-hour roofscape with a ringed planet, distant moon, comet and layered sky haze.
- Rebuilds card 7 as a cosmic market garden with a ringed moon, aurora ribbons, glowing petals, stems and a translucent vase.
- Adds only HTML/CSS atmosphere; no remote assets or framework code.
- Preserves iteration 03 shadow geometry, card ratio, carousel behavior and dock clearance.

## 05 — distinct card concepts

`05-distinct-card-concepts/`

- Replaces the card 4 house with `twin-moon tide`: alien sea, moon reflections, orbiting craft and atmospheric horizon.
- Replaces the card 7 flowers/market garden with `through the rift`: luminous deep-space gate, crossing orbital arcs and drifting shards.
- Updates each story's title, caption, data metadata and indicator label.
- Keeps the iteration 03 geometry/shadow work and seven-story carousel intact.

## 06 — superseded repo-derived brand handoff

`06-penpot-brand-handoff/`

- This interim pass matched the older checked-in Astro component contract (two wordmark sparkles and older profile offsets).
- It is intentionally immutable but superseded because the user required the live `01 Components` Penpot sheet.

## 07 — live Penpot component handoff

`07-live-penpot-components/`

- Exports and reads the live mobile `WordmarkVariants` and `ProfileButton` from Penpot's `01 Components` page.
- Uses the actual three-sparkle 19×20 wordmark SVG (11/6/6px with zero gap and exact offsets), not the dated two-sparkle implementation.
- Uses the actual 44px profile component with a 32px solid avatar, 13px DM Mono 500 initial and 16/9/7px sparkle placements at the exported coordinates.
- Keeps Space Mono 700 / DM Mono 400/500 self-hosted and retints every component fill from Pearl or Sunfade tokens.
- Preserves iteration 05 story art, card ratio, shadows, dock clearance and carousel behavior.

## 08 — final-direction art-study checkpoint

`08-final-direction-art-study/`

- Immutable copy of the recovered final visual-direction demo before the web-page blueprint conversion.
- Preserves the presentation shell, four matched modes, exact Penpot-derived brand/profile geometry and seven final approximate story scenes.
- The live demo is now the responsive Stories + Messages web blueprint; this checkpoint remains the visual-design authority for artwork and component styling.

## 09 — responsive story-page blueprint

`09-story-page-blueprint/`

- First full-viewport web blueprint converted from the approved art direction.
- Preserves the story carousel, four matched modes, semantic wiring hooks and isolated approximate artwork before the messages tab is introduced.

## 10 — first messages carousel blueprint

`10-messages-carousel-blueprint/`

- First shared Stories + Messages shell with a seven-friend vertical carousel, unread treatment and palette-derived tactile cards.
- Preserved before the profile-icon, card-corner, friend-count and messages-status refinement.

## 11 — refined friends rail

`11-messages-refined-friends-rail/`

- ProfileButton-style friend icons, squarer cards, a 13-friend rail, `friends` heading, aligned unread microtext and `for atmosphere` brand copy.
- Preserved before the friends action button is added.

## 12 — friends action button

`12-messages-friends-action/`

- Adds the first gradient plus-sparkle friends action button opposite the `friends` heading and wires the future add/manage interaction seam.
- Preserved before its glass-only cleanup and the Profile-page foundation.

## 13 — profile foundation

`13-profile-foundation/`

- Glass-only friends action button plus the first Profile page: identity, build-your-page entry points, home preview and top-right settings control.
- Preserved before the Settings page is added.

## 14 — settings page foundation

`14-settings-page-foundation/`

- First Settings mockup with palettes, motion preference, sessions, sign-out and About groups.
- Preserved before the Profile settings control gets explicit route metadata and focus-managed navigation.

## 15 — profile settings wiring

`15-settings-wired-profile/`

- Explicit Profile → Settings → Profile navigation with route metadata and focus landing over the completed Settings foundation.
- Preserved before clickable stories gain an expanded modal viewer.

## 16 — expanded story viewer

`16-expanded-story-viewer/`

- Native expanded-story dialog with cloned artwork, smooth FLIP-style motion, close/backdrop handling, carousel controls and reduced-motion support.
- Preserved before gesture-driven story browsing and the underneath-image chat tray were added.

## 17 — swipe carousel + underlay chat

`17-swipe-underlay-chat/`

- Touch/pen swipe carousel, under-image chat reveal, touchpad and Shift+wheel compatibility, inertia locking, focus-safe chat scrolling and preserved reduced motion.
- Mouse click-drag remains disabled; arrow, dot and keyboard paths remain first-class.
- Immutable handoff baseline for the final Neon visual-polish pass.

## 18 — neon final cohesion & landing blueprint

`18-neon-final/`

- Consolidates shared CSS tokens and surface/icon primitives (`styles.css`), elevates visual & tactile polish across Stories, Messages, Profile, Settings, and the expanded story viewer, and records aesthetic principles in `DESIGN_NOTES.md`.
- Cleans up viewer/navigation interaction seams (`--viewer-chat-reveal` single source of truth, `#active-comments` opening straight to chat, `setView` modal cleanup, and focusable `<main>` targets).
- Adds the standalone `landing.html` + `landing.css` sign-in and interactive story/under-story chat preview blueprint sharing the same tokens, scenes, and Penpot-anchored wordmark.

Before the next reviewed visual pass, copy the live `index.html`, `landing.html`, `styles.css`, `scenes.css`, `story-expanded.css`, `messages.css`, `profile.css`, `settings.css`, `landing.css`, `app.js`, `DESIGN_NOTES.md` and `README.md` files into a new immutable numbered folder. Never overwrite an existing checkpoint.
