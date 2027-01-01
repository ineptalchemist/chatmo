# Design: direct messages

Direct messages at `/messages` (§10.2, D39). Part of the [design index](../design.md).

### 10.2 Direct messages (D39, #116)

> **D46 update (2026-12-29):** Live `/messages` now mounts the shared `MessagesHub` (bare conversation cards, expandable conversation search, compact D46 cards) under the persisted `AppTopBar`, with full thread views serialized for in-place expanded chat. The floating `.morph-dock` wraps the persistent `StoryDock` (searchable compose recipients) + `MorphComposer`; expanding a card or choosing an existing thread opens chat in place, sends/deletes post optimistically to the existing `/messages/<peer>` enhanced JSON boundary with rollback alerts and card preview/time updates. The native `/messages/<peer>` thread route and its one-shot `?compose=1` handoff remain intact; mutuals without a thread still fall back there. Design handles live in `src/styles/d46.css`, `MessagesHub.astro`, `messages-hub.ts`, `messages-live.ts`, and `src/pages/messages/index.astro`; see `docs/design-handles.md` section 6. `/dev/messages` remains the deterministic legacy reference, and the D39–D45 details below describe the thread route plus that retained reference layout.

> **D45 update (2026-12-28):** The `/messages` inbox renders the `friends` heading with a `44×44` glass `+` action button (`FriendActionButton`) opening a 3-item action menu (`add friend`, `invitations`, `manage friends`), an honest conversation count status row (unread dots omitted until real unread tracking is added in a later feature pass), `13–16px` `oklab`-tinted friend cards, and the shared dock with compose centre. `/messages/<did>` threads harmonize with the new tokens and glass surfaces.

Direct messages (`/messages` inbox and `/messages/<peer>` thread) reuse the
profile hub's card/surface system and the D18 story-chat bubble rhythm; they add
no new colour or geometry tokens, no client framework and no page-specific
script. D40
(2026-12-26) adds the shared main-menu dock to the inbox only. D41 adds the
Base ClientRouter: the inbox dock is a persisted `transition:persist` node,
thread send/delete POSTs redirect without fragments so they swap inline, and
the `sessionStorage` inner-scroll memory restores `.messages-page` and
`.thread-scroll` per `pathname+search`. D43 (2026-12-26) gives the inbox
centre a compose-message button (foam → iris pencil, same cradle/size/position
as the camera) opening a native recipient popover; `/messages/<did>?compose=1`
opens the thread at latest with the composer focused; only `<nav class="dock">`
persists, with the popover page-owned beside it, and the camera chooser and
static `StoryComposer` root leave the inbox (they stay on `/stories`). The
only new token is `gradient.compose`.

- **Routes and layout:** signed-in `GET /messages` is the inbox (signed-out
  redirects to `/`); `GET /messages/<peer>` is the 1:1 thread, where `<peer>` is
  the mutual's raw DID path segment (same shape as `/avatar/<did>`; the chosen
  route form instead of a query parameter). Both are bare `.app-shell` pages
  with a top bar (wordmark + streamed D35 profile button):
  the inbox uses the shared persisted D41 `AppTopBar` (`variant="messages"`,
  `transition:persist="topbar"`) while the thread keeps the native
  `MessagesTopBar` without a persist key, and both have an inner-scrolling
  `.messages-page`/`.thread-scroll`, matching the
  locked shell and safe-area padding of `/profile` and `/stories`. The inbox
  max-width is 720px centered; desktop (≥1100px) keeps the same column with
  `size.gutterDesktop` gutters. POST forms target `/messages/<peer>` and the
  `/messages` path family is capped at 64 KiB through `SMALL_BODY_PATHS`
  (prefix subpaths included).
- **Inbox dock (D40, D43):** the `/messages` inbox carries the shared main-menu
  dock as a `flex: none` shell footer row below `.messages-page`:
  `stories` link → `/stories` | centre compose button | `messages` link →
  `/messages` with `aria-current="page"`, primary `color.text` label and a
  centered `0.25rem` berry dot; the inactive `stories` label is
  `color.muted`. Under D43 the centre is **compose message** (the D40 camera
  chooser stays on `/stories` only): the same `.dock-camera` slot and `3.5rem`
  button in the same cradle, a pencil icon in ink, the `gradient.compose`
  foam → iris gradient (light `#56949F → #907AA9`, dark `#9CCFD8 → #C4A7E7`,
  135°; ink `#191724` 5.16 → 4.66:1 light / 10.37 → 8.43:1 dark, AA), and
  `aria-label="New message"` with `aria-haspopup="dialog"` as a native
  popover trigger (`popovertarget` the inbox recipient popover). The D41 S2
  static-closed `StoryComposer` root and the camera chooser are retired from
  the inbox (story posting returns to `/stories`).
  Dock geometry is in `rem` with the fluid width
  `min(15.5rem, calc(100vw - 2rem))` and `1fr auto 1fr` grid (see
  [stories-mobile.md §12.6](stories-mobile.md#126-main-menu-dock-camera-chooser-and-composer-popup-d35-d40-100));
  the wordmark still goes home to `/stories` and the top-bar avatar stays
  the `/profile` entry. Under D41/D43 only the `<nav class="dock">` pill is
  `transition:persist` (same `StoryDock` component on both pages), so the pill
  survives the client-side `/stories` ↔ `/messages` switch; the recipient
  popover is a page-owned sibling outside the persisted node and the
  window-guarded dock runtime re-syncs the active tab plus the centre mode
  (`popovertarget`, `aria-label`, camera ↔ pencil icon, `data-centre-mode`)
  from `location.pathname` on `astro:after-swap` and `astro:page-load` (inbox =
  `messages` active, compose centre), closing an open dock popover on
  `astro:before-swap`. The pill keeps `view-transition-name: dock`; the centre
  icon group carries `view-transition-name: dock-centre-icon` so camera ↔
  pencil morphs inside the cradle (suppressed under reduced motion). Under
  D41 S3 the inbox top bar is the shared persisted `AppTopBar`
  (`transition:persist="topbar"`, wordmark + streamed profile button,
  messages variant metrics); the same DOM node survives `/stories` ↔
  `/messages` ↔ `/profile` and the runtime re-syncs its metric class and
  `aria-current` from `location.pathname` on `astro:page-load` (threads keep
  their native `MessagesTopBar` bar with no persist key, so no stale shared bar
  survives there). The dock is only on the inbox: `/messages/<peer>` threads
  render no dock and keep their own `MessageComposer` footer bar.
  `.messages-page` inner scroll keeps safe-area bottom padding above the dock
  footer row (no document scroll, D12 shell rules) and its scroll position is
  restored per URL by the D41 scroll memory.
- **Compose entry and recipient popover (D43):** the inbox centre button opens
  a native HTML `popover` card above the dock (same CSS anchor-positioning
  pattern as the D40 camera chooser: `position: fixed; position-anchor:
  --dock-chooser; position-area: top;` against the persisted `<nav
  class="dock">`; the platform supplies light dismiss, Escape and focus
  return; no script; without anchor positioning the browser centres the card
  and every other behaviour still works). Rows are the viewer's verified
  mutuals, server-rendered per inbox request from a pure
  `ComposeRecipientsView`: existing threads first by most recent activity (the
  inbox list order, newest last message first), then remaining mutuals
  without a thread by display name (case-insensitive, handle/short-DID
  fallback). Row language matches the inbox rows - 40px proxied
  `/avatar/<did>` or rich deterministic placeholder chip, display name and `@handle`/short
  DID - each row one link to `/messages/<did>?compose=1` with a ≥44px hit
  target and `:focus-visible` ring. Long lists scroll inside the card
  (`max-height: min(22rem, 50dvh)`, `overscroll-behavior: contain`). No search
  or filter in v1. The popover markup is page-owned (a `[data-dock-popover]`
  sibling outside the persisted nav; on the live inbox its rows stream with
  the inbox view). Only verified mutuals appear - never non-mutuals or error
  rows.
- **Empty states (D43):** the `empty` inbox card (mutuals exist, no threads
  yet) keeps `no messages yet`, changes its body to `start a chat with someone
  in your circle.`, and gains a primary `new message` berry pill **button**
  whose `popovertarget` opens the same recipient popover, beside a quiet
  secondary `go to your circle` link to `/profile`. The `no-mutuals` card is
  unchanged (`your circle is empty` / `invite a friend to start messaging.` /
  `invite friends` → `/profile`), and the popover itself has a `no-mutuals`
  state with the same copy and `invite friends` link to `/profile`. The `error`
  card is unchanged and the compose button still opens the popover (showing
  the `no-mutuals` state only when the viewer has none).
- **Thread compose handoff (D43):** `/messages/<did>?compose=1` opens the
  thread at latest (`.thread-scroll` at the newest message, overriding scroll
  memory) with the composer input (`#message-text`) focused
  (`focus({ preventScroll: true })`, so the touch keyboard opens;
  `autofocus` on the full-load/no-JS render). The `compose=1` marker is
  consumed once with `history.replaceState` (drop only `compose`, keep
  pathname/hash, no history entry) so reload/back do not re-focus; posting
  still redirects to the canonical `/messages/<did>` (the query is gone). A
  non-mutual/invalid peer keeps the error card, never renders message text and
  ignores the marker; the thread view model ignores the query.
- **Inbox:** heading eyebrow berry dot `messages` + right `N conversations`
  (`1 conversation` singular), Space Mono `direct messages` title, lede
  `1:1 conversations with your mutuals. members-only.` Thread rows are a
  `color.surface` card list (`radius.card`, `elevation.friends.row`, hairline
  inset edge, 4px vertical padding, 72px minimum rows) with 40px proxied
  `/avatar/<did>` or fixed-rich deterministic placeholder chip, display-name/`@handle`/short
  DID fallback, single-line `color.muted` last-message preview and a right
  `<time>` relative label. Threads are verified mutuals with at least one
  message, sorted newest last-message first. Empty, no-mutuals and error cards
  use `color.surface`/`color.hairline`/`radius.card` with a berry pill CTA
  (`go to your circle` → `/profile`; `invite friends` → `/profile`; `try
  again` → `/messages`). A pulse skeleton (`MessagesSkeleton`, `aria-hidden`,
  `role="status"` loading text) paints in the shell and is hidden by the
  page's `:has([data-messages-stage])` rule once the streamed view resolves.
- **Thread:** back link `← messages`, peer card (`MessagesThread` header: 44px
  avatar/chip, berry eyebrow `direct messages`, peer name `<h1>` in Space Mono
  plus `@handle`/short-DID meta), then the message log. Bubbles reuse the
  story-chat presentation (28px avatar/chip, `color.bg` fill + `color.hairline`
  border, 6px 16px 16px 16px first-bubble radius, 16px continuation bubbles,
  10-minute same-author grouping, relative `<time>` + absolute `title`,
  `role="log"`/`aria-relevant="additions"`); author name/handle resolve from
  the mutual profiles, never from message records. `MessageRow` renders a
  quiet `delete` form (native POST, hidden `intent=delete` + `rkey`) only for
  the viewer's own messages, with a 44px hit target and `Delete message` aria
  label. The composer (`MessageComposer`) is a glass bar anchored in the shell
  footer (not over the log), 64px tall, `Write a message` label, `write a
  message…` placeholder, `maxlength="1000"`, `autocapitalize="sentences"`,
  `enterkeyhint="send"`, gradient 44px send circle with `Send message` aria
  label and hidden `intent=send`; it preserves the draft value when a POST
  fails. Under D41 send/delete POSTs swap the thread inline (their redirects
  carry no fragment), `MessageRow`'s delete form stays a normal native POST,
  and `.thread-scroll` offsets are restored by the sessionStorage scroll
  memory. Empty thread shows the chat-bubble icon with `no messages yet` /
  `start the chat — say something nice.` above the composer. A failed/non-mutual
  thread read renders an error card and never renders message text.
  - **Slice 5 transient mutation states:** sends and deletes show pending/optimistic
    treatment without changing geometry or baseline; `messages-mutation.ts` reuses
    the retry `submissionId`, and rolls optimistic send/delete state back with the
    existing fixed error alert copy on timeout, offline or rejected response.
- **Entry point:** each `Mutuals` row on `/profile` gains a `Message` link
  (`aria-label="Message <name>"`) to `/messages/<did>` beside the quiet
  `remove` action. Under D43 the inbox centre compose button, its recipient
  popover rows and the empty inbox card's `new message` CTA are the in-tab
  compose entries.
- **Deterministic preview:** `/dev/messages` renders the inbox and thread at
  390×844 and 1440×900 from the real view models/components with a fixed NOW
  and local fixture profiles (placeholder chips, no `/avatar` requests), and is
  the source for the `e2e/messages.spec.ts` screenshot baselines (Linux CI
  only). D43 adds the open recipient popover (`mobile-compose`,
  `desktop-compose`), the empty inbox card with its `new message` CTA
  (`mobile-inbox-empty`) and the no-mutuals popover (`mobile-compose-no-mutuals`)
  screens; the four existing inbox baselines change (compose centre icon and
  gradient) and the thread baselines stay unchanged.
- **Accessibility and wording:** one `<h1>` per page, labelled forms/buttons,
  `role="alert"` fixed error copy, visible focus rings, ≥44px hit targets,
  light/dark AA text pairs from the existing palette; use "direct messages"
  and "members-only", never "private" or "encrypted". Load/send/delete errors
  surface as fixed copy: `Couldn't load your messages.`, `Couldn't send your
  message. Try again.`, `Couldn't delete that message. Try again.`, and
  `that person is no longer in your circle.` for a non-mutual. Under D41
  client-side navigation keeps the old screen visible while the streamed
  thread/inbox response buffers (skeleton on hard loads), the persisted dock
  keeps focus across tab swaps, the persisted `AppTopBar` syncs its profile
  button `aria-current`/metrics on nav, and the router's route announcer
  covers the rest. Under D43 the compose centre carries `aria-label="New
  message"` and `aria-haspopup="dialog"` in both states (synced after a swap),
  the recipient popover and camera chooser are native popovers (platform light
  dismiss, Escape and focus return; Escape returns focus to the centre
  button), every recipient row is a full-width ≥44px link with visible focus,
  the compose handoff focuses the labelled composer input (and does not move
  focus on a non-mutual error or without `?compose=1`), and the icon morph is
  skipped under `prefers-reduced-motion: reduce`.
