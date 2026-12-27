# Decisions: direct messages

Direct messages (D39, D43). Status: settled for v1. Part of the [decisions index](../decisions.md); each decision names its revisit trigger. D numbers are stable and referenced across docs and code.

## D39 - Direct messages v1: per-author direct spaces, no E2EE (2026-12-25)

Decision (2026-12-25, owner-approved): chatmo v1 ships 1:1 direct messages
between verified mutuals as space records, with no new server or service. Each
pair of accounts gets two per-author "outbox" spaces under a new space type
`space.chatmo.direct` (authority = author; the author's own PDS is the space
host), holding `space.chatmo.message` records that only the author writes, in
their own repo. Membership is memberspace: the author read+write, the peer
read-only. A thread is the merge of the two outboxes by `(createdAt, uri)`.
Direct messages are members-only (access control, D16): never called
"private" or "encrypted".

Why: spaces are the only access boundary and membership is per space; a
personal space is readable by every mutual, so a 1:1 thread needs its own
space whose member list is just the pair. Per-author spaces (rather than one
shared per-pair space) make each side the authority of what it writes, let
each side revoke its own side on unfriend without the other's cooperation,
avoid the creator race, and match D34's "each client writes only its own
space".

### Records and addressing

- Space type `space.chatmo.direct`: `key: "any"`, `title: "chatmo direct"`,
  `collections: ["space.chatmo.message"]`; `space.chatmo.community` is
  unchanged.
- Record `space.chatmo.message`: key `tid`; `createdAt` (datetime) and
  `payload` (string, maxLength 12000) - the D14 opaque envelope. Unencrypted:
  `{ "v": 1, "text": "..." }`, 1..1000 graphemes and <= 4000 UTF-8 bytes;
  control characters stripped except newline/tab; `enc1:` stays reserved and
  rejected. No author field (the repo identifies the author), no replies, no
  blobs. D14's size table gains the message row (4,000 B text -> 8,017 B JSON
  worst case -> 10,733 B ciphertext, fits 12000).
- Pair key: `skey = "dm-" + lowercase hex of the first 16 bytes of
  sha256(min(a,b) + "\0" + max(a,b) + "\0space.chatmo.direct")`; the same skey
  under either author's authority. Space URI
  `at:space/<author>/space.chatmo.direct/<skey>`; record URI appends
  `/<author>/space.chatmo.message/<rkey>`.
- Spaces are created lazily on the first message; no index server and no
  pointer records. `createdAt` is author-chosen (a peer can backdate); accepted
  for v1.

### Rules

- Gate: verified mutuals only, on send, thread read and inbox listing.
- Send: ensure own outbox (`createSpace`, tolerate `SpaceAlreadyExists`),
  - Slice 5: `sendDirectMessage` uses `submissionId` as the explicit `rkey` for
  first-writer-wins replay and progressive JSON response behavior; deletes are
  idempotent and both send replay/new-write invalidate the direct-thread pair.
  `putMembers` the peer read-only (idempotent; repair on send), then typed
  `space.create` of the message. Partial failures retry idempotently.
- Read and inbox: `listDirectThread` merges the two outboxes;
  `listDirectThreads` lists own outboxes from `listSpaces` plus a first-page
  list each, probes each peer outbox with a first-page `space.list` (never
  `getSpace`, which is authority-only), keeps only `SpaceNotFound` as absent
  and reports transient failures; probe results are cached (short TTL,
  bounded, per viewer) because a probe costs a delegation token + credential
  exchange + list and failed exchanges are not cached.
- Delete: the author deletes their own message record; the next load drops it
  on both sides. No edits, receipts, typing, expiry or push in v1 (poll on
  load, D5).
- Read-only membership is a host tracking control, not a local write gate: a
  peer's own PDS accepts records the peer writes into their own repo under the
  author's space, but the author's space host refuses the write notification
  (the peer never joins the writer set). D39 does not rely on it: each outbox
  is read from its authority's repo only, and the chatmo OAuth grant allows
  `space.chatmo.message` writes only at `authority=self` (proposal 0016
  §Baseline policies, checked 2026-12-26; [concepts](../concepts.md) Access
  control).
- Friends: `addMemberInOwnSpace` / `removeMemberFromOwnSpace` also add/remove
  the peer in the actor's direct space (best effort, missing-space tolerant);
  this covers accept, unfriend and the D34 grace cleanup. Re-friending
  restores the owner's own-outbox membership on the friend-add path or when a
  thread is opened; send-time `putMembers` is repair.
- Revocation timing (accepted and documented 2026-12-25): membership is
  checked at credential mint, not per read, so after unfriend a removed peer's
  already-issued credential (<= 600 s, 60 s renewal margin; plus the BFF
  credential cache) can keep reading for up to ~10 minutes, while new mints
  are refused immediately. The actor's view of the counterpart's outbox ends
  at the counterpart's grace cleanup (D34: >= 2 syncs + 24 h). The UI hides the
  thread on both sides immediately (mutual check). Stated in `docs/trust.md`.
- OAuth: five `space:space.chatmo.direct` grants - own-space `read_self` +
  `manage=create`, `read_self` + `manage=update`, message create, message
  delete, and `authority=*` read. They join the shared `SPACE_SCOPES`
  (`BASE_SCOPES`), so web and native metadata both gain them. Token issuance
  expands every bare named-type grant from the published
  `space.chatmo.direct` declaration, so the two new lexicons must be published
  before the scopes are deployed; stale-scope web sessions sign in again.
- Naming: "direct messages", never "private" or "encrypted" (D16 unchanged:
  the PDS host, space host and web BFF operator can read the plaintext).

### Rejected

One shared per-pair space (single authority; the non-authority cannot revoke
or leave, and the creator race needs two-candidate lookups); records in a
personal space (readable by all mutuals); server/BFF storage (breaks the
PDS-owned model); Bluesky `chat.bsky.convo` (Bluesky-hosted, not spaces, no
third-party scope path found); E2EE (D16 - a separate product workstream).

Revisit when: group chats, attachments, receipts/typing or push are wanted;
E2EE becomes a promise (D16 trigger); a PDS refuses the space type, read-only
member or computed-URI reads; inbox probe fan-out needs a sync service; or the
beta spaces terms change.

## D43 - Compose-message from the messages tab: centre compose button, recipient popover, ?compose=1 and persisted-nav dock restructure (2026-12-26)

Decision (2026-12-26, owner-approved from the #151 sketch artifact
`w0lujahljjdv`; amends D40 and D41 S2): the `/messages` inbox centre of the
shared main-menu dock becomes **compose message** - a pencil icon in the same
cradle, size and position as the `/stories` camera button, with a foam → iris
gradient - opening a native HTML **recipient popover** above the dock. Choosing
a mutual navigates to `/messages/<did>?compose=1`, which opens the thread at
latest with the composer focused. With D41's ClientRouter, only the
`<nav class="dock">` pill is `transition:persist`; both dock popovers (camera
chooser on `/stories`, recipient popover on `/messages`) are page-owned
siblings outside the persisted node, and the persisted centre re-syncs its
mode (popovertarget, aria-label, camera ↔ pencil icon) from
`location.pathname` on each swap. D40's "same chooser on both tabs for now"
clause and its compose-message revisit trigger are met; the rest of D40 and
D41 stands. HTML popover API and CSS anchor positioning are the same platform
features D40 relies on (<https://developer.mozilla.org/en-US/docs/Web/API/Popover_API>,
<https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_anchor_positioning>, checked
2026-12-26); the Astro 7.5.3 `transition:persist` swap order is the one
verified in [plan/2026-12-26-persistent-shell.md](../../plan/2026-12-26-persistent-shell.md).

Because: compose is one action (pick a person, land in the thread); D40's
camera chooser stops making sense as the messages centre, D39 already has the
thread + composer, and a native popover above the dock adds the entry without
a new route, a new POST boundary or a client framework. Keeping the popovers
page-owned keeps recipient data (mutuals, profiles) fresh; persisting them
would freeze stale rows after an invite or unfriend.

### Centre action per tab

- `/stories` centre stays the D40 camera button (rose → iris gradient, camera
  icon, `aria-label="Share a story"`, `popovertarget` the camera chooser);
  unchanged.
- `/messages` inbox centre becomes compose message: the same `.dock-camera`
  slot and `3.5rem` button in the same cradle, a pencil icon in ink, a new
  `gradient.compose` foam → iris gradient (light `#56949F → #907AA9`, dark
  `#9CCFD8 → #C4A7E7`, 135°; ink `#191724` is 5.16 → 4.66:1 light and 10.37 →
  8.43:1 dark across the ramp, so the glyph passes AA like the camera), and
  `aria-label="New message"` with `aria-haspopup="dialog"`. It is a native
  popover trigger (`popovertarget` the inbox compose popover). The two tabs
  keep their D40 labels, dots and `aria-current`.
- Geometry tokens are unchanged; only `gradient.compose` is new.

### Recipient popover

- A native HTML `popover` card rendered above the dock using the D40 chooser's
  CSS anchor-positioning pattern (`position: fixed; position-anchor:
  --dock-chooser; position-area: top;` against the persisted `<nav
  class="dock">`; the platform supplies light dismiss, Escape and focus
  return; no script; browsers without anchor positioning centre the card and
  keep every other behaviour).
- Rows are the viewer's verified mutuals, server-rendered per inbox request:
  existing threads first by most recent activity (the same ordering as the
  inbox list - newest last message first), then the remaining mutuals without
  a thread by display name (case-insensitive, handle/short-DID fallback).
  Each row reuses the inbox row language - 40px proxied `/avatar/<did>` or
  pastel initials chip, display name plus `@handle`/short DID - and is one
  link to `/messages/<did>?compose=1` (44px minimum hit target). Long lists
  scroll inside a capped card (`max-height: min(22rem, 50dvh)`,
  `overscroll-behavior: contain`). No search or filter in v1.
- The list is read from the same friends state + profiles as the inbox: only
  verified mutuals, never non-mutuals or error rows. A pure view model
  (`ComposeRecipientsView`) in `messages-view.ts` owns the ordering and the
  `no-mutuals` state so it is unit-tested independently of the popover
  markup.

### Empty states

- **Popover with no mutuals** (`no-mutuals`): the card shows the same copy as
  the inbox no-mutuals card - `your circle is empty` /
  `invite a friend to start messaging.` - with an `invite friends` link to
  `/profile`.
- **Inbox `empty` card** (viewer has mutuals, no threads yet): heading stays
  `no messages yet`, body becomes `start a chat with someone in your circle.`;
  the card gains a primary `new message` berry pill **button** with
  `popovertarget` set to the inbox compose popover (opening the same recipient
  popover as the centre button) and keeps a quiet secondary
  `go to your circle` link to `/profile`.
- **Inbox `no-mutuals` card** is unchanged: `your circle is empty` /
  `invite a friend to start messaging.` / `invite friends` → `/profile`.
- The compose centre is never a dead button: it opens the popover in every
  inbox state (including no-mutuals and error), and the popover no-mutuals
  state is the only path it needs there.

### Thread handoff (`?compose=1`)

- `/messages/<did>?compose=1` opens the thread at latest (`.thread-scroll`
  scrolled to the newest message) with the composer input (`#message-text`)
  focused (`focus({ preventScroll: true })`, so the keyboard opens on touch;
  `autofocus` on the full-load/no-JS render). The thread view model ignores
  the query parameter; it is a page-level handoff marker only.
- The marker is one-shot: a small window-guarded script consumes it with
  `history.replaceState` (dropping only `compose`, keeping pathname and any
  hash; no history entry), so reload, back/forward and later visits to
  `/messages/<did>` do not re-focus the composer. Submit lands on the
  canonical `/messages/<did>` (the native POST redirect already drops the
  query; the ClientRouter follows it inline); no composer "close" control is
  added to a thread.
- The non-mutual/invalid peer path is unchanged: the error card renders and
  never message text; `?compose=1` is ignored and nothing is focused. The D41
  scroll memory must not override the compose landing (latest wins).

### Persisted dock restructure (amends D41 S2)

- Only the `<nav class="dock" aria-label="Main menu">` pill - two tab links +
  centre button - carries `transition:persist="dock"`. The `.story-dock`
  wrapper and the popovers are page-owned siblings outside the persisted
  node, so the recipient list (mutuals and profiles) is fresh on every inbox
  render and a persisted camera chooser cannot point at a stale composer root
  or an old page. The popover trigger ids differ per page
  (`<prefix>story-chooser` on `/stories`, the inbox compose popover id on
  `/messages`).
- The persisted centre syncs from `location.pathname` on initial load and
  every client swap: `popovertarget` (this page's popover id, found from the
  page-owned `[data-dock-popover]` sibling - `camera` on `/stories`, `compose`
  on the `/messages` inbox), `aria-label` (`Share a story` / `New message`),
  the gradient/icon mode (`data-centre-mode="camera|compose"`) and the tabs'
  `aria-current` + dot. The sync runs on `astro:after-swap` (inside the
  view-transition update, so the incoming snapshot already shows the new icon
  and tab) and again idempotently on `astro:page-load`; the existing
  window-guarded `__chatmoDockRuntime` owns it, `astro:before-swap` closes any
  open page-owned dock popover (both chooser and compose), and `/dev/*`
  previews keep their server markup.
- **Icon morph:** the centre button contains one icon group carrying
  `view-transition-name: dock-centre-icon` with camera and pencil SVGs toggled
  by `data-centre-mode` (only the active icon displays). Across the
  `/stories` ↔ `/messages` switch the group morphs camera ↔ pencil inside the
  cradle while the pill keeps `view-transition-name: dock` (moved from the
  page wrappers onto `<nav class="dock">`, so page-owned popovers are not
  inside the `dock` snapshot). Reduced-motion rules suppress the morph (the
  global transition collapse and `@view-transition { navigation: none; }`
  continue to apply).
- **Server markup stays correct without JavaScript:** each page renders its
  own centre button state, popover and popovertarget, so full loads, no-JS
  users and previews never need the sync; the runtime only corrects the
  persisted node after a client swap.
- The D41 S2 static-closed `StoryComposer` root on `/messages` (and the
  camera chooser there) is retired: the inbox centre is compose message, the
  camera chooser lives on `/stories` only, and story posting returns to
  `/stories`. The persisted nav plus a page-owned popover sibling is the dock
  DOM contract from here on.

### Out of scope and rejected

- Option B (a dedicated `/messages/new` picker page): a new route for the same
  list, and no dock while picking; unnecessary when the popover carries the
  list.
- Option C (inbox `?compose=1` swapping the thread list for mutuals): makes
  the inbox two views and still needs the same ordering; rejected for the same
  reason.
- Option D (one-sheet `To:` + text): needs a new POST boundary and duplicates
  the thread composer; deferred.
- Search/filter, attachments, groups, unread and the D39 non-goals: unchanged.
- Persisting the popovers alongside the nav: rejected because persisted
  content is not refreshed after a swap, so recipient rows and counts would go
  stale.

Revisit when: search/filter or one-sheet compose is wanted; circle sizes make
the popover list long; groups, attachments, receipts/typing or push are wanted
(D39 trigger); a composer close/cancel or drafts are added to threads; the
page-owned popover cannot stay fresh/simple with the persisted nav (D41
trigger); the HTML popover/anchor-positioning or Astro swap behaviour changes;
or native apps take over compose (D33).
