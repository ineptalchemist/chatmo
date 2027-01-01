# UX

Status: sketch (updated for D17/D18: personal story spaces, mutuals, comments)

## Sign in

`/` is the members-only landing page for signed-out visitors and redirects
signed-in viewers to `/stories`. It shows the dusk postcard (`24h stories`,
`today from your circle` with M / T / I avatars on mobile; `Easy chat,
directly on the Atmosphere` + the personal-space description on desktop) and
the `come on in` sign-in card (`MEMBERS-ONLY STORIES`, `sign in with your
Atmosphere handle to see today's stories from your circle.`, field
`Atmosphere handle` with hint `any PDS works`, `continue`, and the note `no
password — approve access on your server.`). Native form `POST /login`,
`name="handle"`.

1. Visit the site (public landing page at `/`).
2. Enter your Atmosphere handle and continue.
3. Redirect to the member's own PDS; the consent screen lists the space scopes.
4. Approve, return to the app with an atproto OAuth session - and land on
   `/stories`, where the first load creates your personal space.

The account's host does not matter - bsky.social, Blacksky, Northsky behave the
same, because the handle resolves to that member's server.

**Navigation (D41, D43):** signed-in app pages (`/stories`, `/messages`, `/profile`)
swap client-side through Astro's `<ClientRouter />` (`prefetch: false`), so
the main-menu dock pill (`<nav class="dock">`) and the shared top bar persist
between screens and components keep their state (the dock's camera/recipient
popovers are page-owned siblings, so their contents stay fresh). The old
screen stays visible while the
streamed response buffers; the D37 skeleton only appears on hard loads.
Sign-in and sign-out stay full-document navigations (`data-astro-reload`),
and inner scroll positions (`/profile`, inbox, thread, chat sheet, rail) are
restored per URL from `sessionStorage`. Story and comment posts that land on
the expanded view with a fragment also stay full-document; message send/delete
and `/profile` friend actions swap inline. The dock centre is the camera on
`/stories` and compose message on the `/messages` inbox (D43).

If sign-in cannot start or finish, the page returns to `/` with a fixed,
friendly alert (`role="alert"`): missing handle ("enter your handle to
continue."), a handle that could not be resolved ("couldn't find that handle —
check the spelling."), or a denied/expired/failed OAuth callback ("we couldn't
finish signing you in. try again."). Exception text and credentials are never
shown; unknown query values render nothing. Signing out redirects to
`/?signedout=1` and shows a quiet `role="status"` note, "you've been signed
out." The visual contract, geometry, tokens and contrast ratios are in
`docs/design/landing.md` section 8.

## Inside

- Stories at `/stories`, the signed-in home and app main menu: a rail of your
  friends' current
  stories (one large image card per person, your own story first as "your
  story", with the first card centered and following cards to the right), an
  expanded story carousel at `/stories?story=<repo>/<rkey>` (one full-width
  scroll-snap slide per active story, opening centered on the selected story;
  native swipe on mobile, clamped prev/next arrows on desktop), and a bottom
  dock that is the main-menu tab bar shared with the `/messages` inbox (D40):
  `stories` (link → `/stories`, active here; primary label + `0.25rem` berry
  dot under it, `aria-current="page"`) | centre action (camera on `/stories`,
  compose pencil on `/messages`, D43) | `messages` (link → `/messages`, active
  in the inbox). On `/stories` the camera opens a native
  popover chooser card above the dock — `take a photo` (`capture="environment"`)
  and `choose from gallery`, both feeding the story composer popup; desktop
  uses the same chooser with the normal file dialog. There is no `gallery`
  label and no `tap to share` / `click to share` hint copy (D40: the
  affordance carries it); the wordmark returns to `/stories`. The composer is
  an in-page popup over `/stories`
  (image preview, caption, `Post story`; JPEG/PNG/WebP only, no video). Each
  expanded slide has its own story-chat room and comment bar (your own story
  uses the same room/bar and your comments appear alongside friends'). D18
  (2026-12-24) presents every story as a temporary chat room: on mobile the
  expanded view is a near-full-height photo detent over the hidden top bar
  with a floating close, compact time pill (shared `3h`/`1h`/`<1h`/`expired`
  copy), chat handle and floating comment bar; swiping the photo up (or
  tapping the handle / focusing the composer) opens a 72% chat sheet with the
  message list scrolling inside, grouped bubbles (same author within 10 min),
  relative times, empty-room copy and a collapse/photo peek (28%) with no
  horizontal story paging while open. A comment POST lands with the sheet open
  at the newest message; without JS the `#story-chat-<slug>` anchor opens it
  via `:target`. On desktop the expanded geometry is unchanged and the
  compact bottom-right panel echoes the same story-chat room (first comments
  visible, the rest scroll inside the panel). The screen follows the D18
  mobile design and kept v1.8 desktop v2 composition (`docs/design/stories-mobile.md`,
  `docs/design-stories.md`, D31); the old story-ring/compose layout has been
  removed. Posting a story is retry-safe (D32): `Post story` disables while a
  submission is pending and each composer carries a hidden submission id, so
  retried or duplicate POSTs resolve to the same story record instead of
  adding another card/slide; validation errors keep the popup open with the
  error copy and keep the id for a safe retry (`Cancel` or Escape closes the
  popup; without JS the `Share a story` link/empty CTA opens the same popup
  form at `/stories?compose=1`).
- Profile at `/profile` (D35): the signed-in hub reached from the profile
  button at the right of the top bar (the viewer's own avatar circle framed by
  the three-sparkle group). It renders no dock (D40); the wordmark goes home
  to `/stories`. Shows a read-only identity header (avatar, display
  name, `@handle`, short DID), then the circle screen content moved from
  `/friends`: the `your circle` heading (now an `<h2>` under the identity
  `<h1>`), real mutual count, ledger copy and
  invite card (`handle or DID` field, `Send invite`), then `Invitations for
  you`, `Pending invites` and `Mutuals` cards — each group hidden when empty — with `accept`/`decline`,
  `cancel` and `remove` actions. Each row shows the member's display name
  (falling back to `@handle`, then a shortened DID) and an `@handle` meta line
  when known (full DID in the tooltip otherwise); avatars come from the
  member's space profile avatar when set, falling back to the Bluesky profile, through the chatmo
  `/avatar/{did}` proxy, with the deterministic rich placeholder chip when no image is available.
  Each `Mutuals` row also carries a `Message` link into that person's direct
  thread. Below the circle, a `Your home` card previews your own home page —
  banner, headline, status and a clamped description, or `no home page yet —
  add a headline, links and photos your circle will see.` — with `Edit home`
  to `/profile/home` and `View` to `/home/<did>`. The builder also carries a
  `Your profile` section editing your display name, bio and avatar
  (`space.chatmo.profile`); a set chatmo profile takes precedence over the
  public Bluesky profile for display name/avatar on chatmo surfaces, with the
  public profile as fallback and bio space-only. Invite by handle or DID, accept/decline incoming invites, cancel outgoing
  ones, and unfriend (which immediately hides that person's stories and
  comments; the counterpart hides at once too and cleans its stale half after
  the grace period). Outgoing rows show awaiting, `accepting…` or `declined`
  (with dismiss); expired/missing invites and invite rate/cooldown limits use
  fixed copy ("that invitation is no longer available", "that's too many
  invite changes for now — try again later."). When there are no mutuals and
  no invites, a calm `no mutuals yet` card links back to the handle field. Signed-out visits redirect to
  `/`. The `/profile` Settings section holds `Sign out` (POST `/logout`); `/friends` redirects to
  `/profile`. The visual contract, geometry, tokens and contrast ratios are in
  `docs/design/profile.md` section 10.
- Settings at `/settings` (D42 #145/#155/#86): the dedicated authenticated
  framework is still directly addressable and has no incoming global link. It
  now renders one semantic `Sessions` entry; account deletion remains reserved
  and hidden. `/settings/sessions` lists the signed-in DID's active **web BFF**
  sessions newest first with `Current session` or `Signed in`; each row shows only
  UTC created, last-used and absolute-expiry labels, never device names, IPs,
  user-agent details or labels. A non-current row has `Sign out this session`; the current row cannot be revoked individually.
  `Sign out everywhere` uses a required native confirmation checkbox, removes
  all web app-session rows, attempts the shared web OAuth grant revoke, clears
  this browser and redirects to `/?signedout=1`. A local deletion failure keeps
  the current cookie, stays on the page and shows fixed error copy. A PDS failure
  does not restore local rows or keep this browser signed in, and the page shows
  only fixed error copy. Web rows expire after 7 idle days or 30 days absolute;
  device metadata and labels are not added. The `/profile` `Sign out` row remains
  one-browser sign-out. Reserved metadata and global entry links stay hidden;
  contributors follow [settings.md](settings.md).
- Direct messages at `/messages` (D39): the signed-in inbox lists 1:1 threads
  with verified mutuals that have at least one message, newest last-message
  first, with each mutual's avatar/name/handle, last-message preview and
  relative time; signed-out visits redirect to `/`. The inbox carries the
  D40/D43 main-menu dock (`stories` | compose centre | `messages`, with
  `messages` active here): the centre is a foam → iris pencil **compose**
  button (`New message`) that opens a native recipient popover above the dock
  - existing threads first by recent activity, then remaining mutuals by
  display name, each row a link to `/messages/<did>?compose=1` (no search or
  filter in v1). Picking a mutual opens the thread at the latest message with
  the composer focused (a one-shot `?compose=1` marker is dropped from the URL
  without a history entry). With no mutuals the popover shows `your circle is
  empty` / `invite a friend to start messaging.` and an `invite friends` link
  to `/profile`; an empty inbox card gains a `new message` CTA that opens the
  same popover beside its `go to your circle` link. A thread has no dock and
  keeps its composer bar. A thread lives at
  `/messages/<peer-did>` and shows the two outboxes merged oldest-first as a
  story-chat-style bubble log (10-minute same-author grouping, relative
  times), a peer header with a `messages` back link, and a glass composer bar
  (`write a message…`, send). Sending and deleting (only your own messages)
  are native form POSTs that work without JavaScript; a failed send keeps the
  draft and shows a fixed alert. Empty inbox (`no messages yet`,
  `start a chat with someone in your circle.`), no-mutuals (`your circle is
  empty`, invite link), empty thread
  (`no messages yet`) and load/non-mutual errors all have deliberate states;
  a non-mutual's messages are never rendered (a non-mutual `/messages/<did>?compose=1`
  keeps the same error state and does not focus anything). The inbox streams its shell
  (top bar + pulse skeleton) before the thread reads resolve. Direct messages
  are members-only, never described as private or encrypted. Entry is the
  `Message` link on each `Mutuals` row on `/profile` plus the inbox compose
  centre, its recipient rows and the empty-card `new message` CTA. The visual
  contract is in `docs/design/messages.md` section 10.2.
- Home page at `/home/<actor>` (D42): a signed-in member's customizable home,
  opened by a mutual (or the owner) from the member's name/avatar on the
  friends list (`Mutuals` rows), comment authors in the story chat sheet, the
  `/messages/<peer>` thread header and the expanded story card author label.
  The page renders in the chatmo theme only: identity header (avatar, display
  name, `@handle`, short DID, bio), then the member's home content in fixed
  order — banner, headline, status, description, up to six https links
  (`rel="nofollow noopener noreferrer ugc"`) and up to four photos with alt
  text served through `/media/<repo>/<cid>`. A member with no home record (or
  an undecodable one) gets the default identity view (identity + bio and the
  quiet `no home page yet — just their identity.` note). Signed-out visits
  redirect to `/`; an unknown actor, a non-mutual or an unknown DID answers
  404 without revealing existence. The visual contract is in
  `docs/design/home.md` section 10.3.
- Home builder at `/profile/home` (D42): your circle-visible home editor,
  reached from the `Your home` card on `/profile` (signed-out visits redirect
  to `/`). A `Your profile` section first edits your chatmo identity — display
  name (required, 1–64 characters), bio (optional, 256) and avatar (current
  preview via `/avatar/<did>`, JPEG/PNG/WebP replace up to 2 MB, or a remove
  checkbox while the space profile holds an avatar). Bigger JPEG/PNG/WebP
  avatar picks are auto-resized in the browser (EXIF-aware square center-crop,
  at most 1024px, WebP then JPEG — or WebP then PNG to preserve alpha — until
  under 2 MB), replacing the file input with a polite `aria-live` status
  while submit is blocked; picks already under 2 MB stay untouched, and
  undecodable picks fall through to the server's fixed errors. `Save profile`
  stores `space.chatmo.profile` (the edited name/avatar then win over the
  public Bluesky profile on chatmo surfaces) and returns to `/profile`;
  invalid, non-image or oversize uploads and a conflicting replace+remove show
  fixed friendly errors and keep your typed values. One native multipart form then
  edits the headline (64 chars max), status
  (64), description (256), up to six links (title 40 chars + `https://` web
  address 512, empty rows ignored), the banner (preview, JPEG/PNG/WebP up to
  10 MB, replace or remove) and up to four photos (existing photos with keep
  checkboxes and alt text, plus new photo slots with alt text, 300 chars max).
  `Save` stores the home and returns to `/profile`; a separate `Reset home`
  form removes it (the copy explains your profile returns to the default
  identity view). Invalid text, partial/unsafe links, a banner replace+remove
  conflict, too many photos, stale keep selections, non-image or oversize
  uploads show fixed friendly errors and keep your typed values in the form;
  raw server errors are never shown. Builder screenshots and `/dev/gallery`
  specimens cover the editors; the visual contract is in `docs/design/home.md`
  section 10.4.
- Story cards (rail and expanded mobile/desktop author rows), comments, direct
  messages, the profile/messages/home surfaces and the top-bar profile button
  show the member's display name with a secondary `@handle` when known (the
  handle itself when no display name, short DID otherwise) and their avatar
  when one is available, proxied through `/avatar/{did}`. With no avatar image,
  every surface renders the same deterministic rich placeholder: a layered
  pastel gradient across two palette stops plus a subtle sparkle/pattern motif
  keyed by the member's deterministic tint (`rose`/`iris`/`foam`/`gold` from
  `avatarTint()` for profile surfaces; the shared `avatarToneFor()` rose/iris/foam
  tones for comments and direct messages), with the initial in legible ink and
  `aria-hidden="true"` decorative semantics. It is CSS-only (no external
  images, fonts, network calls or dependencies), adapts to all four light/dark
  palettes through `--avatar-tint-*` tokens, passes AA contrast for the initial,
  and stays static (no animation, so reduced motion needs no override). A set
  `space.chatmo.profile` (edited in the builder's `Your profile` section) wins
  for display name/avatar on chatmo surfaces, with the member's public Bluesky
  profile or existing space profile as fallback.
- The legacy shared-space surfaces (feed, posting, media, the members roster)
  are removed: `/feed`, `/post` and `/members` no longer exist, and the
  stories MVP lists only stories and comments.

## What members do NOT get

- Their chatmo stories and comments do not appear in the Bluesky app or
  anywhere on the public network. Relays do not carry space data.
- No Bluesky notifications for chatmo activity; chatmo builds its own.
- No network-wide discovery of their content.

If the app ever republishes something publicly (say a "share to Bluesky"
button), that is an explicit, visible choice - not a side effect.

## Admin experience

Superseded by D17/D18: there is no community admin. Every account is the
authority of its own personal story space, and membership is the mutual-friend
relation managed through invitations - no allowlist or join requests.

## Not found and errors

- **Not found (unknown path):** a styled 404 card using the stories design
  system — "Lost in the circle", friendly members-only copy (never
  "private"/"confidential"), wordmark + sparkle motif, light/dark by
  `prefers-color-scheme`. Signed-out visitors get `Sign in` linking `/`;
  signed-in visitors get `Back to stories` linking `/stories` and a top-right
  `Sign out` POST `/logout`. No session data is shown beyond that control, and
  the response status is 404.
- **Server error (unhandled failure):** a static, session-free 500 card
  ("A little hiccup") with `Back to chatmo` linking `/`; `/` sends signed-in
  visitors to `/stories` and signed-out visitors to sign-in. See
  `docs/design/errors.md` section 9 for the Astro 7 SSR behavior and the production
  `/dev/*` plain-text 404 decision.

## Empty states

No personal space yet, no active stories, an expired story, no mutuals - each
gets a deliberate screen rather than blank space.
