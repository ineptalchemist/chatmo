# Copy-paste handoff — Neon final visual pass

You are the **Neon agent** taking a final visual-polish pass on the Chatmo responsive web blueprint. Work in the existing checkout:

`/tmp/opencode/chatmo-art-direction`

## Working-state note

The complete `design/experiments/retro-futurist/demo/` tree is saved in the project directory but remains untracked/uncommitted. The live files, checkpoint 17, Penpot lookup, handoff and browser checks are all present; do not depend on a commit or branch history to find them.

## Mission

Bring the best out of the existing Stories expanded-view experience, then carry any justified micro-polish into the shared shell without rewriting the blueprint or changing its product structure.

The current work is strong and fully interactive. Your job is not a redesign: make the final composition feel more cohesive, luminous, simple and elegant—especially the expanded story, gesture choreography and chat-under-image state—while preserving the measured geometry and wiring contract.

## Start here

1. Read `design/experiments/retro-futurist/demo/README.md`.
2. Read `design/experiments/retro-futurist/demo/PENPOT.md` before inspecting or modifying visuals.
3. Read `design/experiments/retro-futurist/demo/verification/README.md`.
4. Treat `design/experiments/retro-futurist/demo/index.html`, `styles.css`, `scenes.css`, `story-expanded.css`, `messages.css`, `profile.css`, `settings.css` and `app.js` as the live source.
5. Inspect `iterations/17-swipe-underlay-chat/` as the immutable pre-Neon baseline. Do not modify it.

Preview:

`http://127.0.0.1:4173/design/experiments/retro-futurist/demo/#stories`

Run the server if needed:

```sh
cd /tmp/opencode/chatmo-art-direction
nix develop -c python3 -m http.server 4173 --bind 127.0.0.1 --directory "$PWD"
```

## Design authority — do not confuse these

The active authority for this retro-futurist blueprint is the recovered Penpot file:

- `Chatmo — UI System`
- file UUID `e7772416-37f3-8062-8009-29a0a02fcd3c`
- Pearl-nebula dark/light + Sunfade dark/light
- `Chatmo Core` and 11 linked final-direction components
- checkpoint `story-time-pill / rounded / 2026-12-27`, revision `493`, zero validation errors

Use Penpot MCP or `penpotMgmt.getFile(...)` if the plugin is connected. Retrieve `penpot.location.href`; do not guess a web URL.

The repository's older `v1.7/v1.8` `Yapchat App Design` Penpot/source repo is documented in `PENPOT.md`. It is product-context/reference material, not permission to overwrite this recovered direction.

## What already works

- Responsive Stories, Messages, Profile and Settings in a shared shell.
- Four matched Pearl-nebula/Sunfade dark/light palettes with whole-surface atmosphere.
- Exact shared chrome geometry: 20px shell inset, 280–350px story cards, 306:480 ratio, rounded 40×28 time pill and 248px dock cap.
- Native story dialog with FLIP-style open/close, cloned swappable scene artwork, focus restoration, Escape/backdrop close and reduced-motion behavior.
- Touch/pen left-right swipes with axis lock, velocity thresholds, endpoint resistance and clamp.
- Touch/pen up/down gestures reveal and dismiss a chat tray physically underneath the image rather than overlaying it.
- Laptop touchpad horizontal wheel navigation and vertical chat reveal/dismiss.
- Shift+wheel support for a conventional mouse; mouse click-drag intentionally stays disabled.
- Wheel inertia lockout, delta-mode normalization, pinch-zoom opt-out and native chat-list scrolling.
- Arrows, dots, keyboard, comments button and wiring events all remain first-class alternatives.
- Blueprint events use `chatmo:blueprint-action`; semantic boundaries use `data-component`, `data-wire`, `data-slot` and `data-unread`.

## Polish targets

Prioritize these in order:

1. **Expanded-view hierarchy:** make the lifted image and underlay chat feel like one calm physical object; refine seam, shadow, depth and corner continuity without increasing visual noise.
2. **Motion feel:** inspect transition timing, settle, threshold and rebound at 390×844 and 1440×900; improve only if it becomes visibly smoother. Preserve reduced-motion instant states.
3. **Chat legibility:** refine typography, density, list rhythm, composer and touch targets while keeping chat subordinate to the story.
4. **Input coherence:** verify pointer, touchpad, keyboard and button paths feel equivalent; do not re-enable mouse drag.
5. **Palette cohesion:** inspect dark/light Pearl and Sunfade underlay chat, especially borders, contrast and shadows.
6. **Shared-shell polish:** make only small necessary harmonization edits to Stories, Messages, Profile or Settings if the improved viewer reveals a mismatch.

Avoid ornamental redesign, extra labels, decorative background circles, generic gradients, oversized cards, reduced hit targets, or production-data scaffolding.

## Hard invariants

- Do not move production data/routing into this standalone blueprint.
- Do not change `scenes.css` into production imagery; artwork remains approximate and swappable.
- Preserve component-oriented HTML and semantic wiring seams.
- Preserve the 320–1440 responsive contract and zero horizontal overflow.
- Preserve focus trapping/restoration, Escape behavior, chat accessibility and reduced motion.
- Keep click-drag disabled for mouse.
- Do not overwrite any existing `iterations/` checkpoint.

## Verification

Run from `/tmp/opencode/chatmo-art-direction`:

```sh
nix develop -c node design/experiments/retro-futurist/demo/verification/story-expanded.mjs
nix develop -c node design/experiments/retro-futurist/demo/verification/story-gestures.mjs
nix develop -c pnpm check
nix develop -c pnpm test
```

Review at least:

- 320×844
- 390×844
- 720×900
- 1440×900
- Pearl-nebula dark/light
- Sunfade dark/light
- reduced motion
- touch/pen swipe
- touchpad horizontal/vertical wheel
- Shift+wheel mouse
- mouse drag remaining inert
- chat-list wheel/keyboard scrolling
- first/last story clamping and no inertia multi-skip

The baseline currently passes these checks, `pnpm check` with 0 errors, and all 852 tests.

## Deliverable

Make a tight final polish pass in the live `demo/` files. Add or update only the checks needed for your changes. If the pass is visually approved, create a new immutable iteration `18-neon-final/` with a concise `NOTES.md`; do not overwrite `17-swipe-underlay-chat/`.

Return:

1. What you changed and why.
2. What you intentionally did not change.
3. Screenshots or measured findings for the key light/dark mobile/desktop states.
4. Verification results.
5. Any remaining trade-off that still needs human visual judgment.
