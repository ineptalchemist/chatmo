# Design: direct messages

Direct messages at `/messages` (§10.2, D39). Part of the [design index](../design.md).

### 10.2 Direct messages (D39, #116)

Direct messages (`/messages` inbox and `/messages/<peer>` thread) reuse the
profile hub's card/surface system and the D18 story-chat bubble rhythm; they add
no new colour or geometry tokens, no client framework and no page-specific
script. D40
(2026-12-26) adds the shared main-menu dock to the inbox only. D41 adds the
Base ClientRouter: the inbox dock is a persisted `transition:persist` node,
thread send/delete POSTs redirect without fragments so they swap inline, and
the `sessionStorage` inner-scroll memory restores `.messages-page` and
`.thread-scroll` per `pathname+search`.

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
- **Inbox dock (D40):** the `/messages` inbox carries the shared main-menu
  dock as a `flex: none` shell footer row below `.messages-page`:
  `stories` link → `/stories` | centre camera | `messages` link → `/messages`
  with `aria-current="page"`, primary `color.text` label and a centered
  `0.25rem` berry dot; the inactive `stories` label is `color.muted`. The
  camera opens the same two-row chooser popover (`take a photo` /
  `choose from gallery` → `StoryComposer`) as `/stories`; D41 S2 renders that
  `StoryComposer` root static-closed on the inbox after the streamed stage
  (`action="/stories"`, `cancelHref="/messages"`), so the chooser works on the
  messages tab while posting stays a full-document POST to `/stories`; the
  messages-tab centre action may later become **compose message** (D40
  revisit trigger).
  Dock geometry is in `rem` with the fluid width
  `min(15.5rem, calc(100vw - 2rem))` and `1fr auto 1fr` grid (see
  [stories-mobile.md §12.6](stories-mobile.md#126-main-menu-dock-camera-chooser-and-composer-popup-d35-d40-100));
  the wordmark still goes home to `/stories` and the top-bar avatar stays
  the `/profile` entry. Under D41 the dock is the same `StoryDock` component
  with `transition:persist`, so its DOM survives the client-side
  `/stories` ↔ `/messages` switch and its active tab/chooser state is synced
  on `astro:page-load` (inbox = `messages` active). Under D41 S3 the inbox top
  bar is the shared persisted `AppTopBar` (`transition:persist="topbar"`,
  wordmark + streamed profile button, messages variant metrics); the same DOM
  node survives `/stories` ↔ `/messages` ↔ `/profile` and the runtime re-syncs
  its metric class and `aria-current` from `location.pathname` on
  `astro:page-load` (threads keep their native `MessagesTopBar` bar with no
  persist key, so no stale shared bar survives there). The dock is only on the
  inbox: `/messages/<peer>` threads render no dock and keep their own
  `MessageComposer` footer bar. `.messages-page` inner scroll keeps safe-area
  bottom padding above the dock footer row (no document scroll, D12 shell
  rules) and its scroll position is restored per URL by the D41 scroll memory.
- **Inbox:** heading eyebrow berry dot `messages` + right `N conversations`
  (`1 conversation` singular), Space Mono `direct messages` title, lede
  `1:1 conversations with your mutuals. members-only.` Thread rows are a
  `color.surface` card list (`radius.card`, `elevation.friends.row`, hairline
  inset edge, 4px vertical padding, 72px minimum rows) with 40px proxied
  `/avatar/<did>` or fixed-pastel initials chip, display-name/`@handle`/short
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
- **Entry point:** each `Mutuals` row on `/profile` gains a `Message` link
  (`aria-label="Message <name>"`) to `/messages/<did>` beside the quiet
  `remove` action.
- **Deterministic preview:** `/dev/messages` renders the inbox and thread at
  390×844 and 1440×900 from the real view models/components with a fixed NOW
  and local fixture profiles (initials chips, no `/avatar` requests), and is
  the source for the `e2e/messages.spec.ts` screenshot baselines (Linux CI
  only).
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
  covers the rest.
