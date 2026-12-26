# 2026-12-26 - Compose-message from the messages tab (centre compose, recipient popover, ?compose=1, persisted-nav restructure)

Status: decided as D43 (2026-12-26, issue #151; owner-approved from sketch
artifact `w0lujahljjdv`, owner direction 2026-12-26 08:00Z). Docs-only note;
no code, tokens, manifest or baseline changed. Workspace:
`chatmo-ws/d43-compose-message` (fresh from main `b01d56ad`). Working notes
lived in `chatmo-ws/DESIGN-compose-message-options-2026-12-26.md`.

Owner direction: Option A (recipient popover above the dock), compose centre
foam → iris, most-recent-threads-first recipient order, no-mutuals copy + invite
CTA, inbox empty-card `new message` CTA. Context: D39 direct messages
(`docs/decisions/messages.md`), D40 main-menu dock and its compose-message
revisit trigger, D41 persistent shell S0–S4 all on main, D42 untouched.

## Problem and constraints

- D40 made `/stories` the app home with the two-tab dock (`stories | camera |
  messages`) and registered a revisit trigger for compose-message. D41 S2
  persisted the whole `.story-dock` element (`.story-dock` with
  `transition:persist="dock"`), which keeps the popover DOM frozen across
  swaps - fine for a static camera chooser, stale for recipient rows.
- D39 DMs are mutuals-only, 1:1, text-only, with no unread/receipts/typing/push.
  The inbox can be empty (mutuals exist, no threads) or no-mutuals; `/profile`
  rows already carry a `Message` link into a thread.
- Threads open at latest today; the composer is a glass input in the thread
  footer, and a non-mutual/invalid peer renders an error card without message
  text.
- D41 HTML stays `private, no-store`; no prefetch; no new route or POST boundary
  is wanted; the native popover/anchor-positioning platform features D40 uses
  carry the UI.

## Decided flow (Option A)

1. `/messages` inbox centre is a **compose pencil** in the same `.dock-camera`
   cradle/size/position as the `/stories` camera button, foam → iris
   (`gradient.compose`), `aria-label="New message"`, `aria-haspopup="dialog"`,
   native `popovertarget` trigger.
2. Tapping it opens a native HTML **recipient popover** above the dock (same
   `position-anchor: --dock-chooser; position-area: top;` pattern as the D40
   camera chooser, platform light dismiss / Escape / focus return, no script).
   Rows are verified mutuals only: existing threads first by most recent
   activity (the inbox ordering), then remaining mutuals by display name
   (case-insensitive, handle/short-DID fallback). Row = 40px avatar/chip +
   display name + `@handle`/short DID, one link to `/messages/<did>?compose=1`,
   ≥44px hit target. Long lists scroll in the card
   (`max-height: min(22rem, 50dvh)`). No search/filter in v1.
3. **No mutuals:** popover shows `your circle is empty` /
   `invite a friend to start messaging.` + `invite friends` → `/profile`
   (same copy as the inbox no-mutuals card).
4. **Inbox `empty` card:** keeps `no messages yet`, body becomes `start a chat
   with someone in your circle.`, primary `new message` berry pill button with
   `popovertarget` the same compose popover, quiet secondary `go to your
   circle` → `/profile`. **`no-mutuals` card unchanged** (`your circle is
   empty` / `invite a friend to start messaging.` / `invite friends`).
5. **Thread handoff:** `/messages/<did>?compose=1` opens the thread at latest
   (`.thread-scroll` at newest, overriding scroll memory) with `#message-text`
   focused (`focus({ preventScroll: true })`; `autofocus` for full-load/no-JS).
   The marker is consumed once with `history.replaceState` (drop only
   `compose`, keep pathname/hash, no history entry). Submit redirects to the
   canonical `/messages/<did>` (native POST already drops the query; the router
   follows inline). Non-mutual/invalid peers keep the error card, never render
   message text, ignore `?compose=1`; the thread view model ignores the query.
6. **Dock restructure (amends D41 S2):** only `<nav class="dock">` (two tab
   links + centre button) carries `transition:persist="dock"`. The
   `.story-dock` wrapper and both popovers (camera chooser on `/stories`,
   recipient popover on the inbox) are page-owned siblings outside the
   persisted node, marked `[data-dock-popover]`. The window-guarded
   `__chatmoDockRuntime` syncs tabs + centre mode (`popovertarget`,
   `aria-label`, `data-centre-mode` camera/compose) from `location.pathname` on
   initial load, `astro:after-swap` and `astro:page-load`, and closes open dock
   popovers on `astro:before-swap`. `view-transition-name: dock` moves onto
   the pill; the centre icon group (both SVGs, one shown by
   `data-centre-mode`) gets `view-transition-name: dock-centre-icon` so camera
   ↔ pencil morphs inside the cradle. Server markup is per page (no-JS/full
   loads need no sync). The D41 S2 static-closed `StoryComposer` root and
   camera chooser on `/messages` are retired; story posting returns to
   `/stories`.

## Why only the nav persists

Astro's `transition:persist` keeps the old node verbatim; persisted content is
not refreshed from the new page. A persisted recipient popover would keep the
mutuals/profiles snapshot from the first inbox render (stale after an unfriend
or a new mutual, wrong hrefs after a swap) and a persisted camera chooser
would carry inputs/labels from the old page while the form root is new. A
persisted `<nav>` holds only the two links and the centre button; its page-
specific facts (which popover to target, the label, the icon/gradient mode)
are derived from `location.pathname` and the current page's
`[data-dock-popover="camera|compose"]` sibling. Syncing on `astro:after-swap`
(runs inside Astro's view-transition update) is deliberate: the incoming
snapshot must already show the pencil/tab for `dock-centre-icon` and the pill
to change state, with `astro:page-load` as an idempotent fallback. Opening a
popover is still native (`popovertarget` → page-owned popover id), so no-JS
and full loads work from server markup; the runtime only corrects the
persisted node after a client swap.

## Implementation slice checklist (follow-up, not this docs task)

1. **Tokens:** add `gradient.compose` (light foam → iris `#56949F → #907AA9`,
   dark `#9CCFD8 → #C4A7E7`, 135°; ink `#191724` 5.16 → 4.66:1 light / 10.37
   → 8.43:1 dark) to `design/tokens.json`, run `pnpm tokens:build`, keep the
   AA/non-text contrast unit guards green; no geometry tokens change.
2. **Dock restructure + centre sync + icon morph:**
   - move `transition:persist="dock"` from `.story-dock` to
     `<nav class="dock">`; move `view-transition-name: dock` from the page
     wrappers (`.stories-dock`, `.messages-dock`, dev previews) onto the nav;
   - render the popovers outside the nav as page-owned siblings
     (`[data-dock-popover="camera"]` on `/stories`,
     `[data-dock-popover="compose"]` on the inbox) and keep the hidden
     file inputs/labels with the camera chooser on `/stories`;
   - centre button holds both camera and pencil SVGs in one
     `.dock-centre-icon` group with `view-transition-name: dock-centre-icon`,
     toggled by `data-centre-mode`; gradient from `gradient.camera` /
     `gradient.compose`; server markup matches the page's tab;
   - extend `__chatmoDockRuntime` to sync tabs + centre mode on initial load,
     `astro:after-swap`, `astro:page-load`; close all dock popovers on
     `astro:before-swap`; keep `/dev/*` untouched;
   - remove the D41 S2 static `StoryComposer` root and camera chooser from
     `src/pages/messages/index.astro`;
   - update units (`view-transitions`, `stories-dock-composer`, `profile-hub`,
     `mobile-polish`) and `e2e/17-persist-dock.spec.ts` (nav node identity,
     page-owned popover replacement, centre mode/aria-label/popovertarget on
     swaps/back/forward, chooser closed on nav, retired inbox composer case).
3. **Pure compose view model:** add `ComposeRecipientsView` +
   `buildComposeRecipientsView` in `src/server/views/messages-view.ts`
   (inputs: mutuals, threads, profiles; output `recipients` rows or
   `no-mutuals`; order existing threads by last activity desc, then remaining
   mutuals by display name; hrefs `/messages/<did>?compose=1`; reuse
   `profileName`/`handleLabel`/`avatarTint`/`profileInitial`); unit tests for
   ordering, no-mutuals, mutual filtering and escaping. `/messages` resolves
   profiles for mutuals without a thread (bounded fan-out; missing profiles
   fall back to handle/short DID).
4. **Recipient popover:** render it in `StoryDock` for `active="messages"`
   from `recipients` (accept a `ComposeRecipientsView | Promise<...>` so the
   inbox streams rows with the inbox view while the nav flushes first);
   anchor positioning, capped scroll card, row language, no-mutuals card +
   `invite friends` link, `:focus-visible` rings, 44px targets.
5. **Thread handoff:** add `?compose=1` support on
   `src/pages/messages/[peer].astro`: pass `composeFocus` to
   `MessagesThread`/`MessageComposer` (`autofocus` on the full-load/no-JS
   render) and a small window-guarded thread script on initial load /
   `astro:after-swap` / `astro:page-load`: only when `compose=1` in
   `location.search` and the stage is not the error state, scroll
   `.thread-scroll` to bottom, focus `#message-text` with `preventScroll`,
   then `history.replaceState` stripping only `compose`. Submit stays a native
   POST redirect to `/messages/<did>`. Scroll memory must not restore an old
   offset over the compose landing (compose wins; latest at bottom).
6. **Empty states / CTA:** `MessagesInbox` empty card gets the new body copy
   and `<button type="button" class="messages-card__cta" popovertarget=...>
   new message</button>` (berry pill) plus the quiet `go to your circle` link;
   thread the compose popover id into the component/page; no-mutuals card and
   popover copy unchanged/added; error card unchanged.
7. **Previews, manifest and baselines:** `/dev/messages` adds
   `mobile-compose`, `desktop-compose`, `mobile-inbox-empty`,
   `mobile-compose-no-mutuals` screens with fixture mutuals that have no
   thread yet (e.g. a third mutual) and the open-popover state (needs a small
   preview script like `/dev/stories` chooser frames, or a server `open`
   attribute + `showPopover`); `/dev/gallery` adds StoryDock centre-mode
   specimens (camera, compose, open compose popover, no-mutuals). Update
   `design/manifest.json` (58 → 66 entries) with `spec:
   docs/design/messages.md#102-direct-messages-d39-116` and
   `e2e/messages.spec.ts` tests; generate baselines from the Linux CI
   `playwright-screenshot-results` artifact, never locally.
8. **Tests and docs/testing:** units (compose order/no-mutuals, dual centre,
   persisted nav only, `dock-centre-icon`, view-transition name set, no-JS
   server markup, `?compose=1` URL helper); e2e/12 updates (compose popover →
   thread focus, empty CTA, no-mutuals popover, non-mutual compose ignored),
   new `e2e/21-compose-message.spec.ts` (dock node identity on
   `<nav class="dock">` vs replaced popovers, centre mode sync on swaps and
   back/forward, popover freshness after state change, `?compose=1`
   focus/latest/marker-strip/no-history, reduced-motion swap clean, no-JS
   popover), e2e/17 updates; update `docs/testing.md` (route-to-test map,
   screenshots row with the 16 messages baselines, e2e flow-spec row for 21)
   and any doc contract that shifts during implementation.

## Risks and follow-ups

- **Persisted nav vs popover freshness:** the persisted centre's
  `popovertarget` must resolve in the new DOM before paint; sync on
  `astro:after-swap` (inside the view-transition update) and close popovers on
  `astro:before-swap`. A page-owned popover that is still streaming its rows
  must exist with its target id from the first flush; the centre is inert
  until rows land (sub-second) and never points at a missing id after swap.
  Covered by e2e/21 and unit contracts.
- **Focus/fragment anchors:** S4's swap-focus landing moves focus to `#main`
  only when nothing survived in persisted chrome; the compose handoff must
  focus `#message-text` after that (on `astro:after-swap`/`astro:page-load`)
  and only when `compose=1` is on a valid thread. `history.replaceState` must
  preserve pathname/hash and drop only `compose`; the native POST redirect
  drops the query entirely. bfcache restore: the marker is already stripped,
  so no re-focus loop.
- **Reduced motion:** `dock-centre-icon` morph must collapse under
  `prefers-reduced-motion: reduce` (global transition collapse +
  `@view-transition { navigation: none; }` guard); swaps must still cleanly
  update the icon mode, aria-label and popovertarget. Add a reduced-motion
  swap case to e2e/21.
- **Profile read fan-out:** resolving profiles for every mutual without a
  thread can add PDS reads on a large circle; bounded by circle size, use
  existing profile caches/fallbacks, degrade to handle/short DID on failure,
  and do not block the inbox view if a profile read fails.
- **Long circles:** the popover caps height and scrolls; search/filter is the
  revisit trigger when lists get long.
- **Accessibility of dynamic attributes:** syncing `aria-label` /
  `popovertarget` must happen with the mode change so screen readers never
  announce "Share a story" on the messages tab; popover Escape focus return
  lands on the centre button; empty-card CTA is a real `<button>` with
  `popovertarget` (works no-JS, keyboard reachable).
- **Tokens:** `gradient.compose` needs the light/dark AA check in tokens unit
  tests; ink contrast is recorded in `docs/design/foundations.md` §3.
- **D42 untouched:** no profile/home files change.

## Expected baselines / manifest

Manifest: **58 → 66 entries** (8 new messages baselines; no deletions).

New baselines (from `/dev/messages`, rendered on Linux CI):

- `e2e/__screenshots__/messages-mobile-compose-light.png`
- `e2e/__screenshots__/messages-mobile-compose-dark.png`
- `e2e/__screenshots__/messages-desktop-compose-light.png`
- `e2e/__screenshots__/messages-desktop-compose-dark.png`
- `e2e/__screenshots__/messages-mobile-inbox-empty-light.png`
- `e2e/__screenshots__/messages-mobile-inbox-empty-dark.png`
- `e2e/__screenshots__/messages-mobile-compose-no-mutuals-light.png`
- `e2e/__screenshots__/messages-mobile-compose-no-mutuals-dark.png`

Changed baselines (`/dev/messages` inbox screens: centre becomes the foam →
iris pencil; the WAI-ARIA/popover attributes do not change pixels):

- `e2e/__screenshots__/messages-mobile-inbox-light.png`
- `e2e/__screenshots__/messages-mobile-inbox-dark.png`
- `e2e/__screenshots__/messages-desktop-inbox-light.png`
- `e2e/__screenshots__/messages-desktop-inbox-dark.png`

Unchanged baselines (no dock on threads; `/stories` dock pixels identical,
structure-only change): `messages-{mobile,desktop}-thread-{light,dark}.png` and
all `stories-*`, `profile-*`, `home-*`, `landing-*`, `errors-*` baselines.
`/dev/gallery` gains centre-mode specimens but has no manifest entry/baseline.
`e2e/17-persist-dock.spec.ts` changes behaviour checks only (no baselines).

## Checks

- `nix develop -c bash -lc 'cd /home/user/Projects/chatmo-ws/d43-compose-message && node scripts/check-doc-links.mjs && pnpm design:check'` run after writing this note: doc links ok and `checked 58 manifest entries, 58 baselines: ok`.
- Kept manifest-referenced heading anchors stable
  (`docs/design/messages.md#102-direct-messages-d39-116`,
  `docs/design-stories.md#dock`, `#composer-popup-d35`, `#story-rail`,
  `#6-states-in-detail`, `#desktop-1440900`, `#mobile-390844--d18`).

## Implementation status (2026-12-26, issue #152)

Implemented in `chatmo-ws/compose-message`; all eight checklist items are in
place:

1. `gradient.compose` token group + generated CSS vars + `tokens.unit.test.ts`
   AA guard (light 5.16/4.66, dark 10.37/8.43 against ink `#191724`).
2. Nav-only dock persistence: only `<nav class="dock">` carries
   `transition:persist="dock"`; `view-transition-name: dock` on the nav and
   `dock-centre-icon` on the camera/pencil icon group; page-owned
   `[data-dock-popover="camera"|"compose"]` siblings; dual-SVG centre icon
   with `data-centre-mode` and `gradient.camera`/`gradient.compose`;
   `__chatmoDockRuntime` syncs tabs + centre mode on initial load /
   `astro:after-swap` / `astro:page-load` and closes popovers on
   `astro:before-swap`; `/dev/*` keeps server markup; the `/messages` static
   StoryComposer and camera chooser are removed.
3. `ComposeRecipientsView` + `buildComposeRecipientsView` + `messageComposeHref`
   in `messages-view.ts` with unit tests (existing threads by last activity,
   then remaining mutuals by display name; mutuals only; no-mutuals; hrefs
   `?compose=1`).
4. Recipient popover in `StoryDock` (`active="messages"`, streamed
   `ComposeRecipientsView | Promise<...>`) rendering `ComposeRecipientList.astro`
   with anchor positioning, capped scroll, inbox row language, 44px targets,
   focus rings and the no-mutuals card.
5. `?compose=1` handoff on `/messages/[peer].astro`: `composeFocus` autofocus
   for full-load/no-JS; window-guarded `__chatmoThreadRuntime` on initial load /
   `astro:after-swap` / `astro:page-load` scrolls `.thread-scroll` to the
   bottom, focuses `#message-text` (`preventScroll`), strips only `compose`
   via `history.replaceState`; `data-scroll-skip` makes the compose landing win
   over scroll memory; non-mutual/error stages ignore the marker.
6. Inbox empty card: `start a chat with someone in your circle.` + primary
   `new message` berry-pill button with `popovertarget` + quiet
   `go to your circle` link.
7. Previews: `/dev/messages` screens `mobile-compose`, `desktop-compose`,
   `mobile-inbox-empty`, `mobile-compose-no-mutuals` (light/dark via existing
   mechanism) with open-popover preview script; `/dev/gallery` compose centre /
   compose popover open / no-mutuals specimens; manifest 58 → 66 entries
   (8 new messages baselines, spec `docs/design/messages.md#102-direct-messages-d39-116`,
   tests in `e2e/messages.spec.ts`); manifest unit counts bumped to 66.
8. Tests/docs: units updated (`stories-dock-composer`, `gallery`,
   `view-transitions`, `messages-view`, `tokens`, `design-manifest`),
   `e2e/12-messages.spec.ts` extended, `e2e/17-persist-dock.spec.ts` rewritten
   for nav-only persistence, new `e2e/21-compose-message.spec.ts`; docs
   (`testing.md`, `shape.md`) updated.

Verification recorded in the task handoff: typecheck, unit + protocol + node
suites, doc links, `design:check` (66 entries once the 8 new PNGs are committed)
and the targeted + full e2e runs.
