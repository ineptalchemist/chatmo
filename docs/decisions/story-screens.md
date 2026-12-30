# Decisions: story screens

Personal story spaces and presentation architecture (D17, D20, D30, D31, D35, D37, D40). Status: settled for v1. Part of the [decisions index](../decisions.md); each decision names its revisit trigger. D numbers are stable and referenced across docs and code.

## D17 - Working product idea: personal story spaces with mutual invitations

Decision (2026-12-19): the first product is a friends-only stories app built
around each account's personal story space, reached through explicit mutual
invitations. This supersedes the single central community space as the default
shape for this product; the protocol pieces stay the same.

- **Personal space per account.** Each atproto account gets one personal
  community space (authority = the account DID; space host = the account's PDS,
  subject to real-PDS smoke-test verification), created lazily when they first
  sign in. Stories, the space's comments and the member roster live there; each
  member's records and blobs live in their own repo on their own PDS. Rooms are
  not a UI concept: nobody browses or switches spaces; the personal space is
  hidden plumbing.
- **Mutual invitations are explicit in-app connections, not Bluesky follows.**
  A user invites another by handle/DID; when both sides accept, the app adds
  each account to the other's personal space (read access to watch stories;
  write access to comment), signed with each account's own authority session
  (needs `manage=update` in the space OAuth scopes). Removing a mutual removes
  them from your space; membership is dropped when the relevant account next
  signs in. Public follow graphs, AppView mutuals and follow-to-membership
  automation are out of scope for the MVP.
- **Only the owner posts stories in their space.** A user's stories are always
  written to their own personal space. Mutuals may comment on those stories
  (comment records in the author's space) but never post stories into someone
  else's space; the app does not display non-owner stories from a space.
  Stories expire after 24 hours as before, with the existing opportunistic
  cleanup.
- **One aggregated story feed.** The home screen lists active stories from the
  viewer's mutuals in one ring / feed (one bubble per mutual with active
  stories), opens a story with its comments, and posts new stories to the
  viewer's own space. No room switcher, no member directory, no general public
  feed, no messaging/chat spaces, no discovery, no notifications/push in the
  MVP. At a small friends scale the app reads each mutual's space on demand;
  caching/indexing is a later scale step.
- **Trust and cost.** D16 applies unchanged: content is members-only/exclusive,
  not confidential from PDSes, space hosts or the app operator. Hosting stays a
  single tiny web app (OAuth, sessions, rendering, blob proxy; one shared
  instance) plus a domain; data and photos stay on members' PDSes; no media
  bucket, feed indexer, sync stream or chat service is required for the MVP.

Revisit when: room-style multi-circle sharing is wanted (multiple spaces per
account), a public or community space is reintroduced, or a real PDS cannot act
as a space host for ordinary accounts (then we need a space-host fallback or
self-hosted PDS). Open details before building: the exact comment record shape
(new NSID vs a story-targeted reply), invite/accept storage and offline
membership sync, and the invite/unfriend UX.

### Amendment (2026-12-21): scopes and authorities

Each account creates and is the authority of its own personal space, so the
OAuth scope list splits by what the signed-in member is touching: own-space
grants (creating the space, managing the roster, creating/updating/deleting
their own records) use `authority=self`; only reads of spaces where the member
is a member (friends' spaces) keep `authority=*`, deliberately - there is no
single community authority DID to name. D3's dedicated community account stays
a future option for key custody or a reintroduced shared space, not a v1
requirement. The lexicon NSIDs stay `com.yapchat.*` as a placeholder:
publishing them (DNS `_lexicon` TXT plus `com.atproto.lexicon.schema` records)
waits for a real domain, and until then every grant names an explicit
`collection` (`collection=*` where the action is collection-independent).

Amended by D29 (2026-12-22): the `com.yapchat.*` placeholder is superseded - the
namespace is `space.chatmo.*` (D29), and publishing the lexicons under it is
stage S5 of `plan/2026-12-22-chatmo-rename.md`.

Amended again (2026-12-25, #32): the seven `space.chatmo.*` lexicons are
published from `chatmo.bsky.social` (`did:plc:yykl2qldpspy4hcqzaif4jdb`) with
the Cloudflare TXT `_lexicon.chatmo.space = did=<publisher DID>`. Read and
manage grants now omit `collection=*` and let the PDS expand the published
`space.chatmo.community` declaration at token issuance; the dormant
`space.chatmo.post` and `space.chatmo.media` create grants are removed (the
list was 12 space grants: 7 own-space, 5 cross-space; D39 later added five
`space.chatmo.direct` grants, so the list was 17: 11 own-space, 6
cross-space; D42 added three `space.chatmo.home` grants, so it is now 20: 14
own-space, 6 cross-space). `scopeCoversConfig`
parses space permissions, accepts declaration-expanded tokens with resolved
`authority=self`, and requires re-consent for tokens carrying the old
`collection=*` wildcard on read/manage grants.

## D20 - Stories rail-first main screen, browser-native

Decision (2026-12-21/22): the signed-in home is the stories rail
(`/stories`): one large image-led card per person with an active story
(306×480 mobile rail, 350×624 expanded at x=20 y=106 with a 350×64 comment
bar; desktop 1440×900 carousel of 360×560 cards, gap 32, with 760×660
expanded + 760×64 comment bar), a `your story` card first when the viewer has
an active story, and a floating 286×64 glass dock (`gallery` / camera /
`friends`). Interaction is browser-native only: CSS scroll-snap rail, native
links/forms, no client framework, no JS carousel. The camera button opens the
existing image-picker upload form (JPEG/PNG/WebP only, no video); the
`gallery` dock label links to `/stories`. The full spec with states, routes
and components is `docs/design-stories.md`.

Because: the owner approved the rail-first model from the design project and
wants the app to stay minimal and framework-free - native scroll, links and
forms are enough for these interactions.

Revisit when: a state is needed that links/forms/scroll-snap genuinely cannot
express (e.g. live indicator sync), or a client framework decision changes.

Superseded on desktop by D23 (v1.8 desktop v2): the desktop expanded view is
the 1000×640 overlay rather than the 760×660 composition above; the mobile
rail-first layout stands.

Amended by D40 (2026-12-26): the floating `gallery` / camera / `friends` dock
is superseded by the main-menu tab bar (`stories` | camera chooser |
`messages`) on `/stories` and the `/messages` inbox; the rail-first main
screen stands.

## D30 - Own-story comments and the temporary chat-room direction (2026-12-24)

Decision (2026-12-24, owner-approved): each story is a temporary chat room.
This slice lands the functional own-story comment behavior and removes the
own-story disabled note; the chat-room presentation and mobile expanded
redesign follow in #91.

- **Own-story comments allowed.** `createStoryComment` allows the story owner
  (`did === owner`) and keeps the mutual restriction for everyone else
  ("only mutuals can comment on this story"). An own comment is still a
  `space.chatmo.storyComment` record in the commenter's repo in the story
  owner's space — for an own story that is the author's repo in their own
  space — and expires with the story.
- **Own comments visible to owner and mutuals.** `listStoryComments` includes
  the owner's own repo in the commenter set alongside accepted mutuals, so own
  comments appear to the author and mutuals; non-mutual reads still fail with
  "not a mutual" and the owner's expired-comment cleanup still runs
  opportunistically. The fake space service mirrors the same behavior.
- **Own-story note removed.** `CommentBar` has no disabled/reason path or
  `.comment-note` markup/styles; own story slides render the same comment bar
  form as other slides. `StoryExpandedDesktop` drops `canComment`,
  `StoriesComments` drops `ownStory` and its own-specific empty copy (shared
  "No comments yet."), and the `.comment-note` selectors are removed from
  carousel chrome fading, global selection rules and unit-test expectations.
- **No schema or route changes.** Lexicons, record shapes and routes stay
  unchanged. Own comments live in the author's repo in their own space, expire
  with the story and are added to the commenter's space membership normally.
  This supersedes the own-story disabled note described in D24/D25/D27.

Because: the owner wants every story to become a temporary conversation space
around the photo, starting with the functional own-story comment path before
the chat-room presentation lands.

Revisit when: #91 lands the chat-room presentation and mobile expanded
photo/sheet redesign, or notifications/mentions change how comments surface.

## D31 - Expanded story redesign: mobile photo view + story chat sheet (D18) (2026-12-24)

Decision (2026-12-24, owner-approved; design handoff D18 in
`/srv/buddy/codebuddy/repositories/yapchat-design/design/exports/html/mobile-native/README.md`
§10 and `docs/decisions.md` D18, read-only reference): the mobile expanded
story becomes a near-full-height photo detent over the hidden top bar with a
floating close pill, a floating comment bar, and a 72% chat
sheet (28% photo peek) opened by swiping the photo up or tapping the chat
handle. Every story is presented as a temporary chat room on mobile and in
the desktop echo. Lexicons, record shapes and routes stay unchanged (D30
carries the own-story permission and `.comment-note` removal).

- **Mobile photo detent (≤1023px carousel):** the top bar is hidden and not
  focusable; the photo card fills the shell minus 8px + safe insets
  (374×828 at (8,8) on 390×844), 26px radius, no drop shadow; the floating
  × is a 44px hit at (332,14) with a 32px glass circle; the author row sits
  top-left inside the photo centered on the × pill (expanded cards omit the
  rail time pill), and the rose-ruled post caption sits bottom 154px inside
  the photo above the handle/bar stack. Expanded cards carry no visible
  scroll/swipe chat hint; the footer comments button, vertical gesture and
  keyboard remain the affordances.
- **Compact time pill on rail cards:** `timeLeftLabel` emits `3h`, `1h`, `<1h`
  (urgent) and `expired` (no ` left`), shared by story cards; rail cards keep
  the pill top-right while expanded cards replace it with the close pill.
- **Floating comment bar kept:** 350×64 at (20,750) on 390×844,
  `min(350px, 100% - 40px)`, above both photo and sheet (z-index 6); a docked
  bar remains a future consideration only. Copy: `write a message…`,
  label `Write a message`, send aria `Send message`; same POST fields/routes.
- **Chat handle:** 146×44 class glass pill centered above the bar
  (`bottom = 30 + 64 + 12`), bubble icon + `N messages`/`start the chat` +
  up chevron; per-slide `href="#<prefix>story-chat-<slug>"` with
  `aria-controls`/`aria-expanded`; hidden/inert at the comments detent.
- **Chat sheet:** full content width, 72% of the visible shell at the bottom
  (390×608 at y=236; landscape 844×281 at y=109; short 390×500 → 360 at
  y=140), 26px top corners, surface fill/hairline, derived `elevation.sheet`
  upward shadow, translated 100% when closed with `visibility: hidden` and
  JS `inert` (no server-rendered `inert`, so the no-JS `:target` fallback is
  focusable). Header `story chat` + count + collapse; `.chat-scroll` is the
  only scrolling region, bottom padding 106px + safe to clear the bar.
  Opening from the handle focuses `.sheet-collapse`; collapsing via
  button/Escape focuses `.chat-handle`; focusing the composer raises the
  sheet without moving focus; closed sheet is skipped in tab order.
- **Gestures (progressive enhancement in the existing carousel script):**
  axis lock at 8px; horizontal native scroll-snap only at the photo detent;
  vertical drag from photo/header/message-list-at-top moves the sheet with
  clamped progress; commit at 35% or ≥0.45px/ms flick, otherwise snap back
  (no spring library); no haptics (`navigator.vibrate` never used); no
  global `touchmove` preventDefault and no global `touch-action: none` (only
  `.sheet-head` is `touch-action: none`; photo/track/chat-scroll use pan-x/
  pan-y); `prefers-reduced-motion` snaps with `transition: none !important`.
  While the sheet is open the track/card use `pan-y`, keyboard paging is
  ignored and tapping the photo peek does not switch or collapse.
- **Shared story chat room:** `StoriesComments` renders a story-chat header
  (`story chat`, icon, `N messages`, singular `1 message`), 10-minute
  same-author grouping into first-row bubbles (28px mobile / 24px desktop
  avatar, displayName → `@handle` → shortened repo DID with secondary `@handle`
  when a display name is shown — never an invented handle; proxied
  `/avatar/<did>` image when the profile carries one, #76) and compact
  continuation bubbles, relative times (`now`, `2m`, `1h`, `2h`, date
  fallback) in `<time>`, `role="log"` + `aria-relevant="additions"`, empty copy
  `no messages yet` / `start the chat — say something nice.` (same for own
  stories) and load errors `Some messages could not be loaded.`. Mobile
  bubbles use `var(--color-bg)` fill + hairline, radius 6/16/16/16. No fake
  typing/presence row is rendered in product code (no presence backend).
- **Desktop echo (geometry unchanged):** 920×584 card at (260,112), 920×64
  bar at y=716, 320px bottom-right panel at right-24/bottom-20 capped at
  220px, continuous track/arrows/scroll-focus/fullscreen untouched; mobile
  sheet/handle/close are `display: none`. The same chat room fills the panel
  at 11.5px name/text with inner `.chat-scroll`. Desktop bubbles use a
  transparent fill + `glass.scrim.overlay.hairline` outline instead of a
  lighter fill so fixed light `#FFFAF3` text keeps 6.76:1 over the 72% ink
  panel on the worst-case pure-white photo (asserted in tokens/e2e).
- **Per-slide anchors and comment landing:** slide ids remain
  `<prefix>story-slide-<slug>`; new `<prefix>story-photo-<slug>` (card) and
  `<prefix>story-chat-<slug>` (sheet) ids (live prefix `''`; preview prefixes
  keep previews unique). Carousel hash resolution maps all three to the owning
  slide; a comment POST redirects to `storyChatExpandedHref`
  (`/stories?story=<story>&carousel=1#story-chat-<slug>`) so JS lands with the
  sheet open and scrolled to the newest message (then updates the canonical
  hash to the slide anchor), while no-JS POST still records the comment and
  `:target` opens the sheet. Own stories use the same chat room and enabled
  composer (D30); comments appear alongside friends'.
- **Tokens:** adds `elevation.sheet` light `0 -12px 32px rgba(87,82,121,0.16)`
  / dark `0 -12px 32px rgba(7,6,12,0.5)` to `design/tokens.json` and the
  generated `src/styles/tokens.css`; no other required palette/typography
  tokens.
- **Preview/tests/docs:** `/dev/stories` gains `mobile-expanded-chat`,
  `mobile-expanded-empty-chat` and `desktop-expanded-empty` deterministic
  screens (8-comment fixture with same-author grouping) and updated notes;
  tests cover the geometry matrix, gestures, focus/inert/no-JS fallback,
  comment landing, empty rooms, desktop panel and AA; docs updated here,
  `docs/design/stories-mobile.md` §12.2, `docs/design/mobile-shell.md` §12.4, `docs/design-stories.md`, `docs/ux.md`,
  `docs/testing.md`, `docs/shape.md` and the D18 plan note.

Because: the owner approved the D18 redesign (2026-12-24) to make each story
a temporary chat room around a full-height photo on mobile while preserving
the approved desktop composition and all protocol/record contracts.

Revisit when: real presence/typing lands, the floating comment bar is
reconsidered as docked, or the desktop chat panel's compact geometry changes.

Amended by D45 (2026-12-28): the separate mobile/desktop expanded layouts are
replaced by the unified `<dialog class="story-viewer">` (D45 in
`docs/decisions/visual-design.md`). Its underlay chat keeps the chronological
comments presentation as the default and replaces the chat-header
author/`your story` pill with a small comment icon toggle
(`aria-pressed`, `data-chat-mode="comments|room"`) that switches to a
DM/group chat-room presentation: own comments (matched by the signed-in viewer
DID or newly submitted) align right in tinted bubbles without avatar/name,
other speakers align left with avatar/name, and room mode scrolls to the
newest message. The toggle is JS-enhanced (hidden without JS, comments remain
the fallback); comments JSON shapes, routes, the composer/footer/gesture
contract and slide navigation are unchanged.

## D35 - Stories dock opens native capture/gallery; composer popup; profile hub at /profile (2026-12-25)

Decision (2026-12-25, owner direction): the story dock posts photos the way a
phone does, and profile, friends and settings move off the main page into a
`/profile` hub reached from a profile button in the top bar.

- **Dock on `/stories`:** the left `gallery` label opens the phone's photo
  library to pick an existing photo for a story (it no longer links to
  `/stories`; the wordmark is the route home). The center camera button
  captures directly on mobile: a photo file input with `capture="environment"`
  (`accept="image/jpeg,image/png,image/webp"`), so it opens the device camera
  instead of a file browser. The right `friends` label is hidden until a
  purpose is chosen; the pill rebalances around `gallery` + camera.
- **Composer popup:** posting moves into an in-page composer popup over
  `/stories` (image preview, caption text entry, `Post story`, `Cancel`); the
  dock's capture/pick controls feed it. The separate `?compose=1` composer
  state is retired; a no-JS fallback stays. Interaction remains
  browser-native (forms, labels, a small inline script at most; no client
  framework). Media rules unchanged: JPEG/PNG/WebP only, no video, 10 MiB body
  limit, server magic-byte check, D32 submission id and submit lock.
- **Desktop:** `capture` is ignored on fine-pointer desktops, so the camera
  button opens the composer popup with the file selector and caption text
  entry; `gallery` opens the same popup/file selector. Desktop keeps the
  normal file dialog.
- **Profile button:** the right side of the top bar shows the viewer's own
  avatar circle framed by the three-sparkle group (large + iris medium + gold
  small, the `empty` motif), linking to `/profile`; it replaces the decorative
  two-sparkle cluster on the normal stories top bar (expanded view keeps its
  close link). The wordmark's two-sparkle group stays; sparkles still never
  ship alone (D28).
- **`/profile` hub (signed-in only; signed-out redirects to `/`):** identity
  header (avatar, display name, `@handle`, short DID; profile editing lives in
  the D42 builder at `/profile/home`, not on the hub), the friends list and the current add-friends functionality (invite by
  handle or DID, incoming accept/decline, pending cancel, mutuals remove - the
  existing `/friends` content and POST intents), and settings (`Sign out`,
  moved from the friends top-right; the home for later session management #86
  and account deletion #97). `/friends` retires to a redirect to `/profile`
  and the `friends` dock label is hidden. `/stories` stays solely for app
  usage. Tracked in #100 (dock/composer) and #101 (profile hub).

Because: the mobile camera button surfaced the browser's file browser instead
of the phone's camera, and friends/sign-out needed a home away from the main
page.

Revisit when: a use is chosen for the hidden right dock label, profile editing
is wanted, or native apps (D33) take over posting/profile UI.

Superseded in part by D40 (2026-12-26): the `gallery`/`friends` labels, the
224×64 rebalanced pill, the `tap`/`click to share` hint and the link-mode dock
on `/profile` are retired in favour of the main-menu tab bar with the camera
chooser popover. The composer popup (including the D32 rules), the desktop
file-dialog fallback, the profile button, the `/profile` hub and the `/friends`
redirect stand.

## D37 - Presentation architecture: typed page view models, streaming shells, native View Transitions; agent-context hygiene (2026-12-25)

Decision (2026-12-25, owner-approved after the 2026-12-25 research report):
chatmo's presentation layer gets an explicit schema, pages stream their slow
reads, navigation stays browser-native, and the docs/code layout is trimmed
for agent iteration.

- **Typed page view models:** a page computes a pure, explicit-`now` view
  model returning a discriminated union of its states (stories first, then the
  profile hub); components render the model; request/form input is validated
  once at the boundary. Existing domain schemas (`story-cards.ts`, the
  `SpaceView` port, validated DTCG tokens) stay the template.
- **Streaming shells:** slow PDS reads leave page frontmatter awaits so the
  shell (top bar, dock) paints first behind a skeleton while the rail and
  slides stream in. No client framework; keep the no-JS fallback,
  deterministic `/dev/stories` previews and HTML `private, no-store`.
- **Transitions:** opt into native cross-document View Transitions in
  `Base.astro` (`@view-transition { navigation: auto; }`, reduced-motion
  guarded). Reject Astro `<ClientRouter/>` (persistent router, script
  re-execution, `prefetchAll`) and server islands (personalized `no-store`
  pages forfeit the shell-caching win and add a client fetch plus
  `ASTRO_KEY`). Do not prerender signed-in GETs (they write state);
  speculation prefetch stays deferred.
- **Speed hygiene:** preload the DM Mono weights used above the fold next to
  SpaceMono; keep `public/` assets cacheable and the media/avatar ETag/304
  behavior asserted; HTML stays `no-store`.
- **Module and context hygiene:** split a file near ~300-400 lines or when it
  holds two responsibilities (the profile page, the ~700-line carousel inline
  script, the repeated dock hidden-input CSS, dead `Nav.astro`); split
  `e2e/chatmo.spec.ts` per flow (now `e2e/0*-*.spec.ts` + `e2e/1*-*.spec.ts`);
  add per-file header comments, a
  component-contract table in `docs/shape.md`, a route-to-test map in
  `docs/testing.md`, and turn `docs/decisions.md` into an index plus
  per-topic files.
- Tracked in #103 (stories view model + streaming), #104 (e2e split), #105
  (context hygiene), #106 (module splits), #107 (transitions/fonts/cache).

Because: pages awaited every PDS read before sending HTML (the shell was held
hostage by the feed), page state was derived through loose ternaries, a
typical UI change cost an agent ~1,500-3,000 lines of unindexed docs, and
several files had grown into multi-contract monoliths without needing a
client framework.

Revisit when: an interaction needs SPA navigation (`<ClientRouter/>`), server
islands' caching beats the personalized no-store model, PDS reads become fast
enough that the streaming skeleton is unnecessary, or Firefox ships
cross-document View Transitions.

Amended by D41 (2026-12-26): the "Reject Astro `<ClientRouter/>`" clause is
superseded - app pages mount `<ClientRouter />` with `prefetch: false` and
persist the shared dock. The typed page view models, streaming shells,
`private, no-store`, no server islands and native View Transitions stand.

## D40 - Main menu: /stories dock tab bar, camera chooser, rem/fluid units (2026-12-26)

Decision (2026-12-26, owner-approved; sketch artifact `pk1bsa0sz5gc` v2):
`/stories` is the app home and main menu, and the bottom dock becomes the
two-tab main-menu bar shared by `/stories` and the `/messages` inbox. The
centre camera opens a native chooser that asks how the photo arrives, and the
dock's typography and geometry are expressed in `rem` with a fluid width so
the menu scales with the browser's root size and zoom.

- **Dock scope and tabs.** The dock renders on `/stories` and the `/messages`
  inbox only. It is a `<nav>` glass pill with two plain links and the centre
  camera button: `stories` → `/stories` (active there) | centre camera |
  `messages` → `/messages` (active there). `/messages/<peer>` threads and
  `/profile` have no dock (the thread keeps its message composer; the profile
  hub keeps its own top bar), and `/stories?story=` expanded has no dock (D35
  rail-only rule). The wordmark keeps going home to `/stories` everywhere it
  appears, and the top-bar avatar stays the `/profile` entry (D35).
- **Active tab.** The active label is primary `color.text` with a `0.25rem`
  berry dot centered under it; inactive tabs are `color.muted`. The active
  link carries `aria-current="page"` so the dot is never the only signal.
  Links are plain anchors with no JS tabs; cross-document View Transitions
  (D37) carry the `/stories` ↔ `/messages` switch, and the dock keeps its
  stable `view-transition-name: dock` so it persists/morphs across the
  switch. Focus rings and full-height label hit areas are unchanged.
- **No hint copy.** Drop `tap to share` and `click to share` from the dock.
  Design rule: no explanatory hint text under a control — the affordance
  carries its own meaning.
- **Camera chooser.** The centre camera button is a native HTML popover
  trigger (`popover` / `popovertarget`; CSS card above the dock, with the
  platform's light dismiss, Escape and focus return). The chooser card has
  two rows: `take a photo` — a `<label>` wrapping a hidden file input with
  `capture="environment"` and `accept="image/jpeg,image/png,image/webp"` — and
  `choose from gallery` — the plain photo-library file input with the same
  `accept`. Either row feeds the existing `StoryComposer` popup unchanged
  (D32 ids/submit lock, JPEG/PNG/WebP only, 10 MiB, magic-byte check, no
  video). On desktop (`(hover: hover) and (pointer: fine)`, where `capture`
  is ignored) the same chooser opens the normal file dialog from either row.
  The same chooser serves both tabs for now; the messages-tab centre action
  may later become **compose message** (the last step — the centre action
  then differs by tab; see revisit trigger).
- **rem and fluid geometry.** Dock typography and geometry are in `rem` (root
  font size default; browser zoom stays enabled — the viewport meta keeps
  zoom and never sets `maximum-scale` or `user-scalable=no`): label
  `0.875rem`, pill height `4rem`, camera `3.5rem`, pill radius `2rem`, active
  dot `0.25rem`. Existing typography sizes move to `rem` at their 16px-root
  equivalents. The dock width is fluid `min(15.5rem, calc(100vw - 2rem))`
  (≈248px at a 16px root, up from 224px) on a `1fr auto 1fr` grid
  (tab · camera · tab); this is the one deliberate `100vw` width clamp,
  superseding the earlier no-`100vw` guard for the dock only.
- **Presentation stays browser-native.** No client router or framework in
  this slice: tabs are links, the chooser is native popover + CSS, and the
  existing D35/D32 progressive scripts are untouched. A no-framework JS
  polish pass is a later slice/decision, not part of D40.
- **Supersedes** the D20/D35 dock composition (gallery/camera/friends or
  gallery/camera labels, the 224×64 rebalanced pill, the `tap`/`click to
  share` hint, and the link-mode dock on `/profile`). The D35 composer popup,
  desktop file-dialog behaviour, profile button, `/profile` hub, `/friends`
  redirect and D32 posting rules stand.

Because: the owner settled the `/stories` main-menu sketch (2026-12-26, v2)
so the two app destinations are reachable like tabs with the camera always
one tap away, the camera action names the two photo sources instead of
silently picking one, and `rem`/fluid geometry keeps the dock usable when
text size or zoom changes.

Revisit when: a client router/framework is wanted for app-like navigation
(SPA shell), compose-message lands and the messages-tab centre action diverges
from the camera chooser, more tabs are added, or cross-document View
Transitions or the native popover API is missing in a target browser.

Superseded in part by D41 (2026-12-26): the "no client router / presentation
stays browser-native" milestone is superseded - app pages mount
`<ClientRouter />` and the dock persists across the `/stories` <-> `/messages`
switch. The dock design, camera chooser, active tab, rem/fluid units, no-hint
rule and view-transition names stand.

Amended by D43 (2026-12-26): the "same chooser on both tabs for now" clause and
the compose-message revisit trigger are met. The `/messages` inbox centre
becomes **compose message** - a pencil icon in the same cradle/size/position
with a foam → iris gradient (`aria-label="New message"`) opening a native
recipient popover above the dock; the camera chooser stays on `/stories` only
and the inbox no longer renders the D41 S2 `StoryComposer` root. Only the
`<nav class="dock">` pill persists (D41 S2 amended); page-owned popovers sit
outside it. The rest of D40 stands.

## D41 - Persistent shell: Astro ClientRouter and transition:persist, prefetch off, guardrails (2026-12-26)

Decision (2026-12-26, owner-approved; research in
[plan/2026-12-26-persistent-shell.md](../../plan/2026-12-26-persistent-shell.md)):
app pages mount Astro's `<ClientRouter />` from `Base.astro` with
`prefetch: false`, persist the shared D40 main-menu dock (then a shared top
bar) with `transition:persist`, and keep the D37 server contract unchanged.
This supersedes D37's "Reject Astro `<ClientRouter/>`" clause and D40's
no-client-router presentation clause; the rest of D37 and D40 stands.

- **Router and prefetch.** `Base.astro` renders `<ClientRouter />` (Astro 7.5.3,
  already installed - Astro's own framework-free runtime) for the app pages it
  wraps: `/`, `/stories`, `/profile`, `/messages` and `/messages/<peer>`, plus
  404/500. `/invite/[id]` and `/native/callback` do not use `Base` and stay out
  of scope. `astro.config.mjs` sets `prefetch: false`: HTML is
  `private, no-store`, so the router's default hover/tap prefetch would fan
  out full personalized renders and PDS reads with no cache reuse. Same-origin
  links and forms swap client-side; modified clicks, downloads, targets,
  cross-origin URLs and `data-astro-reload` stay native, and fetch failures or
  non-HTML responses fall back to a real navigation.
- **Persisted chrome.** The shared D40 dock (`StoryDock` on `/stories` and the
  `/messages` inbox) is one component with one scoped stylesheet, so it gets
  `transition:persist` first (slice S2) and keeps its DOM and state across the
  `/stories` <-> `/messages` switch. Persisted content is not refreshed, so an
  idempotent `astro:page-load` handler syncs the active tab (`aria-current` +
  berry dot from `location.pathname`) and closes an open camera chooser on
  navigation. Slice S3 extracts one shared top bar/wordmark + `ProfileButton`
  and persists it across `/stories`, `/messages` and `/profile` (syncing the
  profile button's `aria-current`); until then pages keep their own top bars.
  The dock still renders on `/stories` and the `/messages` inbox only - no dock
  on `/profile`, message threads or expanded stories (D40).
- **Server contract unchanged.** No route, middleware or view-model changes.
  HTML stays `private, no-store`; streaming shells stay for cold loads and
  reloads. Client-side navigations fetch HTML and wait for the whole response
  (`res.text()`), so the streamed body is buffered and the old screen stays
  visible until the response completes - the D37 skeleton paints only on hard
  loads (recorded as a UX note; an explicit pending `aria-busy` affordance is
  slice S4 polish, not required for the first slices). Same-origin redirects
  are followed by the fetch; non-2xx HTML (404/500) swaps the styled error
  screen on client navigation.
- **Slice 5 CommentBar guardrail.** `CommentBar` removes static
  `data-astro-reload` in favor of progressive JSON submission through
  `story-expanded-carousel.ts` when `data-comments-loaded="true"`; when comments
  are not yet loaded, enhanced submit falls back to native reload.
- **Guardrails (`data-astro-reload`).** Full-document navigation stays where a
  router swap would break the contract:
  - `/login` form (`LoginLanding`) - the POST 302s to the member's PDS/OAuth
    authorize URL (cross-origin), which the router's fetch cannot follow.
  - `/logout` forms - a full reload keeps the session transition and the
    `/?signedout=1` notice predictable (profile settings and 404 sign-out).
  - Story `CommentBar` submits stay native unless comments are loaded; with
    `data-comments-loaded="true"`, enhanced `story-expanded-carousel.ts` POSTs may
    use the content-negotiated JSON mutation boundary. CommentBar removes static
    `data-astro-reload`, with native reload fallback if comments are not loaded.
  - story composer and comment POST forms - they redirect to
    `/stories?...&carousel=1#story-slide-<slug>` / `#story-chat-<slug>`, and
    ClientRouter's redirect handling keeps only the original form/link hash
    (empty) over the redirected URL's hash. Those posts land on the expanded
    view, which has no dock anyway (D18 landing and existing e2e URL
    assertions stay intact).

  Message send/delete and `/profile` friend/invite POSTs redirect without
  fragments and stay inline swaps. If a later slice adds a verified
  hash-preserving handler for the fragment redirects, the story/comment
  `data-astro-reload` can be dropped.
- **Swap-aware, idempotent scripts.** Astro marks scripts already executed and
  does not re-run them after a swap unless `data-astro-rerun`, and previously
  attached `document`/`window` listeners survive. Component scripts move to
  idempotent initialization on `astro:page-load` (and initial load) with
  once-guards and single global listeners:
  - `StoryComposer` resolves its `.story-composer` root and trigger binding by
    delegation or current-root lookup at event time, because a persisted dock's
    hidden inputs and `data-composer-trigger` labels live in the persisted node
    while each swapped page has a new root and `formId` target; an open chooser
    closes on navigation.
  - `story-expanded-carousel.ts` keeps its per-root `data-enhanced` guard, adds
    per-root init from `astro:page-load`, and registers document `keydown` and
    window `resize` listeners once (or tears the old root down) instead of once
    per visited root.
  - `Base`'s `visualViewport` sync is called again on `astro:page-load`: the
    swap replaces every `<html>` attribute, wiping the inline `--app-height` /
    `--app-offset-top` style, and the already-run inline script is skipped.
  - the dock active-tab sync runs on `astro:page-load`; scripts stay vanilla
    progressive enhancement (no UI framework, no extra fetch/network beyond
    the router). Without JavaScript the router script is absent and the plain
    links/forms, `:target` sheet and `?compose=1` fallback keep working.
- **Inner-scroll memory (S0).** The router tracks only document scroll (always
  0 in the locked shell) and sets `history.scrollRestoration = "manual"`; it
  never sees chatmo's inner scrollers. A small progressive `sessionStorage`
  script saves and restores the scroll offsets of `.messages-page`,
  `.thread-scroll`, `.page`, `.chat-scroll`, and the rail/expanded track's
  horizontal `scrollLeft`, keyed by `pathname+search` (restoring after the
  streamed content resolves, e.g. when the skeleton hides or the stage is
  present). Restore is best-effort and session-scoped (no persistence, no
  PII). Focus is only restored by the router when the active element was
  inside a persisted node, so the shared dock keeps focus across tab swaps and
  Astro's route announcer (`aria-live`) plus the S4 focus checks cover the
  rest.
- **Native View Transitions stay where they apply.** The
  `@view-transition { navigation: auto; }` CSS and reduced-motion off switch
  remain for full loads and cross-document navigations, with the tiny
  `wordmark`/`dock` `view-transition-name` set (D37/D40). Same-document swaps
  use the native View Transition API through Astro with those names; browsers
  without it fall back to Astro's instant swap. The implementation slice
  verifies swaps honour `prefers-reduced-motion` and keeps the
  `@view-transition` CSS checks.
- **Slices (from the research).** S0 inner-scroll memory + unit/e2e; S1
  router core (`Base`, `prefetch: false`, guardrails, swap-aware scripts,
  unit/e2e rewrite); S2 persistent dock + active sync + composer binding; S3
  shared top bar + persistence; S4 polish (pending affordance,
  announcer/focus checks, bundle measurement). Tests move in those slices:
  rewrite `view-transitions.unit.test.ts`, the script-contract units and
  click-driven e2e flows; add dock node-identity, back/forward active state,
  inline message send, inner-scroll restore and full-load sign-in e2e.
- **Fallback.** If persisted-dock/composer coupling or cross-page scoped
  styles cannot stay simple, fall back to the research's Option 2: a small
  hand-rolled same-origin GET-link fetch+swap router plus S0 scroll memory,
  accepting that form actions full-load the shell (optionally plus Option 3c
  optimistic send). If Astro's router runtime is rejected outright, keep D40's
  JS-free presentation and S0.

Because: the owner approved the persistent shell on 2026-12-26 - components
should persist between actions for a native app feel. Astro's router is the
framework-free maintained path that already handles history, redirects,
FormData POSTs, script dedupe and persisted-node matching, so a hand-rolled
router would reimplement the same edge cases and still need the same
swap-aware script and shared-top-bar work.

Supersedes: D37's "Reject Astro `<ClientRouter/>`" clause (its revisit trigger
"an interaction needs SPA navigation" is met) and D40's no-client-router
presentation clause; the rest of D37 (typed page view models, streaming
shells, `private, no-store`, no server islands, no speculation prefetch,
native View Transitions where still used) and the rest of D40 (main-menu dock
tabs/geometry/chooser/active tab/no hint copy) stand.

Revisit when: Astro's router changes or a simpler persistent-shell primitive
ships, cross-browser View Transition support shifts, a mid-navigation pending
state is needed while buffered streams wait, prefetch policy changes (HTML
caching makes prefetch viable), persisted dock/top-bar/composer coupling
cannot stay simple, or native apps (D33) take over navigation.

Amended by D43 (2026-12-26): the persisted dock chrome is the
`<nav class="dock">` pill only (two tab links + centre button), not the
`.story-dock` wrapper. The camera chooser (`/stories`) and the D43 recipient
popover (`/messages` inbox) are page-owned siblings outside the persisted
node, so their contents stay fresh; the persisted centre re-syncs
`popovertarget`, `aria-label` and its camera/pencil mode from
`location.pathname` on `astro:after-swap` (inside the view-transition update)
and `astro:page-load`, and the `dock-centre-icon` name morphs the icon inside
the cradle. The D41 S2 static-closed `StoryComposer` root on `/messages` is
retired. The rest of D41 stands.

Amended by Slice 2b (#158): satisfies the mid-navigation pending-state revisit
trigger. `swap-polish.ts` sets `#main[aria-busy="true"]` plus
`data-nav-pending="true"` and `aria-disabled="true"` on the activated control
(`sourceElement`), with a capture-phase duplicate-activation guard and multi-path
abort/failure cleanup (`signal` abort, `loader` wrap, `defaultPrevented`
microtask, `after-swap`, `page-load`). `src/styles/global.css` renders a
zero-CLS `#main[aria-busy="true"]::before` 2px top hairline (100ms delay, static
`--color-iris` under `prefers-reduced-motion: reduce`) and
`[data-nav-pending="true"][aria-disabled="true"]` opacity/cursor feedback without
shifting layout or changing idle pixels.

## D47 - Live web requires JavaScript; no-JS fallbacks are not a product contract (2026-12-30)

Decision (2026-12-30, owner): live pages may use JavaScript freely. The app
does not promise that interactive flows work with JavaScript disabled. The
earlier "every flow still works without JS" rule (design principle 4 and
amended clauses in D20/D37/D45) was never an owner requirement and is retired.

Because: no-JS compatibility was driving duplicate markup, CSS-only `:target`
paths, an inline fallback story composer, extra server branches and separate
no-JS test contexts in addition to the live JS-backed UI. That duplication
created drift between the D46 prototypes and live pages and made the port
harder to keep accurate.

- **What stays:** server rendering and streaming shells still matter for first
  paint and cold loads; server endpoints may keep native form/redirect support
  where it is the natural handler for the live JS forms or costs nothing to
  preserve.
- **What is no longer required:** `<noscript>` controls, inline fallback
  composers, CSS-only `:target` interaction paths, no-JS markup constraints,
  and tests whose only purpose is to enforce JavaScript-disabled behavior.
  Remove them when touching the surface instead of carrying them forward.
- **Prototype-to-live porting:** the prototype and live page should use the
  same JS-backed component structure; live differences should be data/auth/
  viewport plumbing, not a second no-JS UI.

Revisit when: accessibility, embed/SEO or target-browser requirements make a
JavaScript-disabled path a real product promise.
