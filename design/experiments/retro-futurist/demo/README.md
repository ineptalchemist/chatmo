# Chatmo web blueprints

Standalone responsive blueprints for the new Chatmo web app: Stories, Messages, Profile, Settings, and the Landing / sign-in page (`landing.html`). They are based on the recovered Penpot final direction and `DESIGN_NOTES.md`, and are intended to be wired into the web app rather than used as production data or route code.

## Run

From the repository root, serve the project with a static file server and open:

- App shell blueprint: `http://localhost:PORT/design/experiments/retro-futurist/demo/` (`index.html`)
  - Open `#messages`, `#profile` or `#settings` to land directly on those blueprints.
- Landing & sign-in blueprint: `http://localhost:PORT/design/experiments/retro-futurist/demo/landing.html`

## Stories

- A full-viewport story page rather than a phone mockup inside an art-study frame.
- One DOM structure that responds from 320px mobile through wide desktop viewports.
- The approved 20px shell inset, 280–350px story-card range, 306:480 card ratio, rounded 40×28 time pill and 248px dock cap.
- Centred scroll snapping, desktop-capable arrow controls, keyboard navigation, swipe/trackpad scrolling and linked indicator state.
- Clicking a story opens a native dialog with a FLIP-style expansion, cloned artwork, previous/next and dot navigation, Escape/backdrop close, focus restoration and reduced-motion support.
- The expanded image follows horizontal touch/pen swipe movement with edge resistance, then settles into the next story like a carousel. Laptop touchpads use horizontal wheel deltas; a mouse can use Shift+wheel or the arrow controls. Mouse click-drag remains deliberately disabled.
- Swiping up or scrolling down lifts the image to reveal the story chat physically underneath it; the reverse vertical gesture or a control closes chat without overlaying the artwork. Escape closes chat first, then the expanded viewer.
- Seven approximate scenes in `scenes.css`; the rail and expanded viewer clone that same swappable layer without changing UI geometry.

## Messages

- A 13-friend single-column list in a smooth vertical scroll-snap rail, with enough depth to test momentum and snapping.
- Each card keeps only the useful hierarchy: avatar, name, handle and one-line message preview.
- Friend avatars use the shared 44px profile-control construction: 32px circle plus the 16/9/7px sparkle family.
- The aligned microtext row immediately above the carousel pairs `unread` with the live message count and a soft dot beside unread previews.
- Cards use more square 13–16px corners and derive their tinted tactile surfaces from the palette-panel treatment.
- A 44px hit-area add/manage button sits opposite `friends`; its clean frosted-glass squircle and plus glyph expose the future friends menu without adding decorative noise.
- The shared dock stays in place and changes its centre action from story camera to message compose.
- ArrowUp/ArrowDown, PageUp/PageDown, Home and End navigate the friend carousel when it is focused.

## Profile foundation

- A dedicated profile page reached from the shared top-bar profile button.
- The dock steps out on Profile so the builder has a calmer, focused shell.
- A top-right glass settings control links to `#settings` / `/settings`, moves focus to the Settings page and round-trips back to Profile.
- The first builder layer separates identity (`name, bio & avatar`) from home-page building (`headline, links & photos`).
- A compact identity preview and home preview make the destination legible before the full forms are designed.

## Settings

- A calm, compact settings hub reached from Profile with a matching glass back control.
- Four matched palette modes are selectable directly inside the Appearance group and update the whole blueprint immediately.
- A `gentle motion` switch provides the first local preference seam and honors the system reduced-motion preference on initial load.
- Account access stays deliberately small: active sessions and one-device sign out; destructive behavior remains a wiring seam rather than fake production state.
- The About row keeps version and product context subordinate to useful controls.

## Shared design

- Matched Pearl-nebula and Sunfade dark/light modes; selection persists locally when storage is available.
- Full-surface shell atmosphere using subtle multi-radial gradients layered with `--grain-fine`, plus shared CSS tokens and primitives in `styles.css` (`--grain`, `--glass-surface-*`, `--icon-surface-*`, `--ink-on-*`, `--focus-ring*`, `--scrim-*`, and unified tactile press states).
- Shared top bar across Stories, Messages, Profile and Settings; the dock remains shared by Stories and Messages only.
- Semantic component and data seams: `data-component`, `data-wire`, `data-slot` and `data-unread`.
- Standalone sign-in & landing blueprint (`landing.html` + `landing.css`) reusing `styles.css`, `scenes.css`, the Penpot-anchored sparkle wordmark, all four palettes, and an interactive under-story chat preview.

## Wiring contract

The blueprint emits `CustomEvent` objects named `chatmo:blueprint-action`. Event detail contains `action`, `route`, `view` and action-specific data.

Examples include:

- Stories: `stories.select`, `story.open`, `story.expand`, `story.expand.previous`, `story.expand.next`, `story.expand.swipe`, `story.expand.wheel`, `story.expand.select`, `story.chat.open`, `story.chat.close`, `story.comment.submit`, `story.collapse`, `story.comments`, `story.compose`, `story.fileSelected`
- Messages: `message.open`, `message.compose`, `friends.actions`
- Profile: `profile.edit.identity`, `profile.edit.home`, `profile.home.view`, `settings.open`
- Settings: `settings.back`, `settings.motion`, `settings.sessions`, `settings.signout`, `settings.about`
- Shared: `nav.change`, `profile.open`, `palette.change`

`window.ChatmoBlueprint` exposes `emit`, `goTo`, `goToFriend`, `openStory`, `closeStory`, `selectExpandedStory`, `openStoryChat`, `closeStoryChat`, `getExpandedStory`, `setView`, `setPalette`, `getActiveStory` and `getActiveFriend` for local wiring experiments.

## Scope

These are blueprint interactions only. Messages do not render a real conversation thread, expanded-story chat uses local sample rows and emits reply events, Profile exposes builder entry points rather than finished forms, and Settings rows do not perform account/session mutations. The artwork is approximate and deliberately swappable; the chrome, typography, spacing, modes and responsive behavior are the reference layer.

## Archive

- `iterations/08-final-direction-art-study/` preserves the recovered presentation study.
- `iterations/09-story-page-blueprint/` preserves the first full-viewport story-only web blueprint before Messages was added.
- `iterations/10-messages-carousel-blueprint/` preserves the first seven-friend Messages carousel before the profile-icon and density refinement.
- `iterations/11-messages-refined-friends-rail/` preserves the 13-friend rail before the header action button was added.
- `iterations/12-messages-friends-action/` preserves the first sparkled friends action button before the glass-only cleanup and Profile foundation.
- `iterations/13-profile-foundation/` preserves the Profile foundation before Settings was added.
- `iterations/14-settings-page-foundation/` preserves the first Settings mockup before explicit Profile-to-Settings route and focus wiring.
- `iterations/15-settings-wired-profile/` preserves the completed Settings round trip immediately before expanded stories were added.
- `iterations/16-expanded-story-viewer/` preserves the completed modal viewer before swipe carousel and underneath-image chat gestures.
- `iterations/17-swipe-underlay-chat/` preserves the touchpad/touch-compatible viewer and underlay chat immediately before the final Neon polish pass.
- `iterations/18-neon-final/` preserves the completed Neon cohesion, shared CSS primitives, visual/tactile polish, interaction seam cleanups, and `landing.html` sign-in blueprint.

## Design notes & handoff

- `DESIGN_NOTES.md` records the aesthetic principles, retrofuturist-meets-sleek balance, and fixed Penpot anchors.
- `styles.css` hosts the shared palette tokens, grain layers, glassy surface/icon primitives, and reduced-motion rules consumed by both `index.html` and `landing.html`.
- `HANDOFF_NEON.md` is the copy-paste brief for the final visual-polish agent.
- `PENPOT.md` identifies both Penpot authorities and the canonical active file UUID.
- `verification/` contains portable browser checks for the expanded viewer and gesture compatibility.
