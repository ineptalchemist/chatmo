# Chatmo story-page web blueprint

Standalone responsive blueprint for the new Chatmo story screen. It is based on the recovered Penpot final direction and is intended to be wired into the web app, not used as production data or route code.

## Run

From the repository root, serve the project with a static file server and open:

`http://localhost:PORT/design/experiments/retro-futurist/demo/`

## What this pass builds

- A real full-viewport story page rather than a phone mockup inside an art-study frame.
- One DOM structure that responds from 320px mobile through wide desktop viewports.
- The approved 20px shell inset, 280–350px story-card range, 306:480 card ratio, rounded 40×28 time pill, and 248px dock cap.
- Centred scroll snapping, desktop-capable arrow controls, keyboard navigation, swipe/trackpad scrolling, active metadata and linked indicator state.
- Matched Pearl-nebula and Sunfade dark/light modes. The selected mode persists locally when storage is available.
- Full-surface shell atmosphere using clipped linear gradients, with no decorative background circles.
- A separate `scenes.css` swappable artwork layer; all seven images are approximate HTML/CSS scenes and can be replaced without changing UI geometry.
- Wiring hooks on semantic component boundaries: `data-component`, `data-wire`, and `data-slot`.

## Wiring contract

The blueprint emits `CustomEvent` objects named `chatmo:blueprint-action`. The event detail contains `action`, `route`, and action-specific data.

Examples include:

- `stories.select`, `story.open`, and `story.comments`
- `stories.home`, `stories.previous`, and `stories.next`
- `profile.open`, `nav.messages`, and `story.compose`
- `story.fileSelected` for the camera/gallery file seam
- `palette.change`

`window.ChatmoBlueprint` also exposes `emit`, `goTo`, `setPalette`, and `getActiveStory` for local wiring experiments.

## Scope

This pass intentionally covers the story page only. The messages tab emits a placeholder navigation event and is the next planned blueprint. The story artwork remains approximate; the chrome, hierarchy, type, spacing, token modes, and responsive behavior are the reference layer.

## Archive

The previous art-study presentation is preserved in `iterations/08-final-direction-art-study/` before this pass converted the live demo into a web-page blueprint.
