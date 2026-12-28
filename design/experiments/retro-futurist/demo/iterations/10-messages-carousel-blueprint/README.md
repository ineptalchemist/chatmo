# Chatmo web blueprints

Standalone responsive blueprints for the new Chatmo web app, beginning with Stories and Messages. They are based on the recovered Penpot final direction and are intended to be wired into the web app, not used as production data or route code.

## Run

From the repository root, serve the project with a static file server and open:

`http://localhost:PORT/design/experiments/retro-futurist/demo/`

Open `#messages` to land directly on the Messages blueprint.

## Stories

- A full-viewport story page rather than a phone mockup inside an art-study frame.
- One DOM structure that responds from 320px mobile through wide desktop viewports.
- The approved 20px shell inset, 280–350px story-card range, 306:480 card ratio, rounded 40×28 time pill and 248px dock cap.
- Centred scroll snapping, desktop-capable arrow controls, keyboard navigation, swipe/trackpad scrolling and linked indicator state.
- Seven approximate scenes in `scenes.css`; replace that layer without changing the UI geometry.

## Messages

- A friendly single-column list of friend cards in a smooth vertical scroll-snap rail.
- Each card keeps only the useful hierarchy: avatar, name, handle and one-line message preview.
- Unread state reuses the stories status rhythm: a quiet `unread` bar plus a soft dot beside the preview.
- Friend cards derive from the palette-panel treatment: tinted surface, light glass border, tactile lift and compact profile capsule.
- The shared dock stays in place and changes its centre action from story camera to message compose.
- ArrowUp/ArrowDown, PageUp/PageDown, Home and End navigate the friend carousel when it is focused.

## Shared design

- Matched Pearl-nebula and Sunfade dark/light modes; selection persists locally when storage is available.
- Full-surface shell atmosphere using clipped linear gradients, with no decorative background circles.
- Shared top bar and dock across Stories and Messages.
- Semantic component and data seams: `data-component`, `data-wire`, `data-slot` and `data-unread`.

## Wiring contract

The blueprint emits `CustomEvent` objects named `chatmo:blueprint-action`. Event detail contains `action`, `route`, `view` and action-specific data.

Examples include:

- Stories: `stories.select`, `story.open`, `story.comments`, `story.compose`, `story.fileSelected`
- Messages: `message.open`, `message.compose`
- Shared: `nav.change`, `profile.open`, `palette.change`

`window.ChatmoBlueprint` exposes `emit`, `goTo`, `goToFriend`, `setView`, `setPalette`, `getActiveStory` and `getActiveFriend` for local wiring experiments.

## Scope

These are blueprint interactions only. Messages do not render a real thread yet; selecting a friend emits the intended route/action seam. The artwork is approximate and deliberately swappable; the chrome, typography, spacing, modes and responsive behavior are the reference layer.

## Archive

- `iterations/08-final-direction-art-study/` preserves the recovered presentation study.
- `iterations/09-story-page-blueprint/` preserves the first full-viewport story-only web blueprint before Messages was added.
