# 2026-12-26 - Main-menu dock, camera chooser and rem/fluid units (D40)

Status: design settled (owner-approved 2026-12-26, sketch artifact
`pk1bsa0sz5gc` v2); implementation slice pending. Settled decision:
`docs/decisions/story-screens.md#d40---main-menu-stories-dock-tab-bar-camera-chooser-remfluid-units-2026-12-26`;
current-layer specs updated in `docs/design/`, `docs/design-stories.md`,
`docs/ux.md` and this note. Issue: #134 (reference only; docs-only task, no
code/tokens/manifest/preview/test changes).

## What changed

- **`/stories` is the app home/main menu; the dock is a two-tab bar** on
  `/stories` and the `/messages` inbox only: `stories` link → `/stories`
  (active there) | centre camera button | `messages` link → `/messages`
  (active there). `/messages/<peer>` threads and `/profile` have no dock; the
  wordmark goes home to `/stories` and the top-bar avatar stays the profile
  entry. The D35 link-mode dock and `.friends-dock` footer row on `/profile`
  retire.
- **Active tab:** `color.text` label + centered `0.25rem` berry dot +
  `aria-current="page"` on the link; inactive `color.muted`; plain links, no JS
  tabs; `view-transition-name: dock` persists/morphs across the
  `/stories` ↔ `/messages` switch under D37 cross-document View Transitions.
- **No hint copy:** `tap to share` / `click to share` removed; design rule:
  no explanatory hint text — the affordance carries it (foundations
  principle 7).
- **Camera chooser:** centre camera is a native HTML popover trigger
  (`popover`/`popovertarget`) with a CSS card above the dock; two rows,
  `take a photo` (`capture="environment"`) and `choose from gallery`, both
  feeding the existing `StoryComposer` popup (D35/D32 unchanged). Desktop
  uses the same chooser with the normal file dialog. Same chooser on both
  tabs for now.
- **rem/fluid units:** label `0.875rem`, pill height `4rem`, camera `3.5rem`,
  radius `2rem`, active dot `0.25rem`; dock width
  `min(15.5rem, calc(100vw - 2rem))` (≈248px at 16px root, up from 224px) on a
  `1fr auto 1fr` grid; typography sizes move to rem at 16px-root equivalents;
  zoom stays enabled. The dock is the single allowed `100vw` width clamp.
- **Supersedes:** the D20/D35 dock composition (gallery/camera/friends or
  gallery/camera labels, 224×64 pill, hint, `/profile` link-mode dock). The
  D35 composer popup, desktop file-dialog behaviour, D32 posting rules,
  profile button and `/profile` hub stand.

## Sketch reference

Owner sketch artifact `pk1bsa0sz5gc` v2 (2026-12-26): `/stories` main menu
with `stories` | camera | `messages` dock, active berry dot, and the two-row
camera chooser card above the dock. Recorded in D40; no separate handoff file
was added.

## Docs changed in this slice

- `docs/decisions/story-screens.md` (D40 new; D20/D35 amendment notes)
- `docs/decisions.md` (D40 index row; D20/D35 status; topic list)
- `docs/design/stories-mobile.md` (§12.6 rewritten for D40; §12.1 link)
- `docs/design/mobile-shell.md` (§12.3 profile dock retired; §12.4 rem/fluid
  dock and single `100vw` exception)
- `docs/design/messages.md` (§10.2 inbox dock; thread no dock)
- `docs/design/profile.md` (§10.1 no dock on `/profile`)
- `docs/design-stories.md` (scope, states, dock, composer trigger, desktop,
  interaction rules, component map, verification/baseline note)
- `docs/design/foundations.md` (principles, type scale rem rule, radius,
  transitions, accessibility, implementation-note contract)
- `docs/design.md`, `docs/README.md`, `docs/ux.md`, `docs/smoke-test.md` (index
  and current-layer agreement)

## Implementation slice must do (not in this docs task)

1. **Tokens/CSS:** express typography sizes and dock geometry in `rem`
   (`label 0.875rem`, `dockH 4rem`, `cameraButton 3.5rem`, radius `2rem`,
   active dot `0.25rem`); dock width
   `min(15.5rem, calc(100vw - 2rem))` on `1fr auto 1fr`; update
   `design/tokens.json` + regenerate `src/styles/tokens.css`; keep zoom
   enabled in `Base.astro`.
2. **Components/pages:** `StoryDock` becomes the main-menu tab bar (`<nav>`
   links + active state + `aria-current` + `view-transition-name: dock` +
   native popover chooser above the dock, two file-input rows); render it on
   `/stories` and the `/messages` inbox; remove it from `/profile` (delete
   `.friends-dock` footer row) and keep it off `/messages/<peer>` and expanded
   `/stories?story=`. Drop the hint copy and `friends`/`gallery` labels. Wire
   both chooser rows into the existing `StoryComposer` popup (D32 untouched).
3. **Tests:** update `stories-dock-composer.unit.test.ts`,
   `mobile-polish.unit.test.ts` (rem/fluid, single allowed dock `100vw` clamp,
   no hint copy, active dot/aria-current, popover), `shell.unit.test.ts`,
   `profile-hub.unit.test.ts`, `stories-view.unit.test.ts` as needed;
   `e2e/06-stories-dock.spec.ts` chooser flow + desktop file dialog; add
   `/messages` inbox dock / thread no-dock coverage in `e2e/messages.spec.ts`;
   `/profile` no-dock check in `e2e/04-profile.spec.ts`.
4. **Previews/manifest/baselines:** `/dev/stories` tab bar + open chooser
   popover frames; `/dev/messages` inbox dock frame; refresh
   `design/manifest.json` entries/spec anchors if new previews land; refresh
   dock-visible screenshot baselines from the Linux CI screenshots artifact.
5. **Docs follow-through:** update `docs/testing.md`, `docs/shape.md`
   component contracts, `docs/design/stories-mobile.md` verification numbers
   to implemented state, and note real-device camera/library checks.

## Implementation status

Implemented in this workspace (jj change on 2026-12-26): rem/fluid tokens
(`size.dockW` `min(15.5rem, calc(100vw - 2rem))`, `dockH` `4rem`,
`cameraButton` `3.5rem`, `radius.dock` `2rem`, new `dockActiveDot` `0.25rem`;
all typography sizes now rem), `StoryDock` as the two-tab main-menu bar with
the native camera-chooser popover (CSS anchor positioning places the card
above the dock — a top-layer popover's containing block is the viewport),
dock rendered on `/stories` and the `/messages` inbox only, `.friends-dock`
removed from `/profile`, hint copy and `gallery`/`friends` labels dropped,
chooser rows wired into the D35 `StoryComposer` popup, `/dev` previews
(including open-chooser frames), unit/e2e coverage refreshed. Rail-card
geometry at the unlisted mid viewports grew by ~21px of rail height (the
hint row is gone): 375×667 → 260×409, 360×640 → 243×382, 320×568 → 197×310;
the approved 390×844 and 844×390 floor stay. Baseline PNGs are committed
from the CI `playwright-screenshot-results` artifact in a follow-up round.

## Follow-ups

- **Compose-message stage:** the messages-tab centre action may later become
  `compose message` (centre action then differs by tab); last step, not in
  this slice. D40 revisit trigger.
- **No-framework JS polish slice:** later slice/decision if app-like
  navigation or interaction polish needs vanilla JS; no client
  router/framework in D40. Revisit triggers also include more tabs or
  cross-document View Transitions / native popover missing in a target
  browser. **Follow-up (2026-12-26): D41 settles the persistent shell —
  Astro `<ClientRouter />` + `transition:persist` on the shared dock, with
  `prefetch: false` and `data-astro-reload` guardrails; D40's no-client-router
  presentation clause is superseded, the rest of D40's dock design stands.**
