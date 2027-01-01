# Shape

Status: draft

How the repository is laid out, what each part owns, and where a change goes.
`docs/architecture.md` describes the system; this page describes the code.

## Directory map

```
chatmo/
├── src/
│   ├── server/          server-only modules - everything that holds a secret
│   │   ├── config.ts    env-driven settings (origin, dev PLC, space scopes)
│   │   ├── oauth.ts     the confidential OAuth client (keyset, metadata)
│   │   ├── db.ts        SQLite persistence (node:sqlite; data/chatmo.sqlite)
│   │   ├── media-limits.ts   re-exports shared/media-limits.ts (10 MiB blob limit)
│   │   ├── dev-gate.ts  pure /dev/* dev-build gate decision (used by middleware)
│   │   ├── user-errors.ts   fixed user-facing error copy + server error logging
│   │   ├── stores.ts    OAuth state / session stores (memory for tests, SQLite default)
│   │   ├── session.ts   app sessions: opaque sid cookie -> DID (SHA-256 id),
│   │   │                created/last-used/expiry metadata, safe DID-scoped
│   │   │                list/action-id/revoke/destroy-all methods
│   │   ├── session-management.ts  #86 other-session + sign-out-everywhere
│   │   │                orchestration; per-DID lock, local-first remote revoke
│   │   ├── oauth-binding.ts  sign-in browser binding: short-lived
│   │   │                oauth_bind cookie, SHA-256 hash in OAuth appState,
│   │   │                verified before the callback exchanges code
│   │   ├── sign-in-messages.ts  fixed sign-in marker -> message mapping
│   │   │                (`?error=…` / `?signedout=1`); never echoes query text
│   │   ├── lexicons.ts  re-exports of the generated record schemas
│   │   ├── payload.ts   re-exports shared/payload.ts (D14 payload helpers)
│   │   ├── list.ts      list contracts: sort, cursor paging, profile join (D15)
│   │   ├── feed.ts      pure feed-sort and story-expiry helpers
│   │   ├── members.ts   roster from space.chatmo.member records + allowlist rules
│   │   ├── mutual-rules.ts  re-exports shared/mutual-rules.ts (D34 mutual-rule contract)
│   │   ├── rendezvous.ts  thin invite rendezvous store (separate SQLite DB,
│   │   │                invite state machine, claim leases, rate/cooldown, prune)
│   │   ├── rendezvous-xrpc.ts  native XRPC action dispatcher/body limits/CORS
│   │   ├── rendezvous-web.ts  app-session JSON API for the web BFF/landing
│   │   ├── rendezvous-runtime.ts  lazy rendezvous store + 10-minute prune timer
│   │   ├── service-auth.ts  verified service-auth JWTs (did:web audience, lxm,
│   │   │                #atproto key, replay, safe DID resolution)
│   │   ├── friend-local-state.ts  web-local D34 cleanup observations (grace,
│   │   │                pending-half expiry, legacy migration marker)
│   │   ├── legacy-friends.ts  read-only migration access to old SQLite
│   │   │                friend_invite/pending_membership rows
│   │   ├── story-cleanup.ts   best-effort deletion of the author's own expired stories
│   │   ├── story-cards.ts   pure story-card grouping, active mutual count,
│   │   │                    compact time-left labels, slide flattening/anchors
│   │   │                    (slide/photo/chat), canonical expanded URL,
│   │   │                    chat-anchor comment-landing URL and stable ids
│   │   ├── views/stories-view.ts  pure D37 /stories view-model union
│   │   │                    (feed/expanded/empty/no-mutuals/expired/error,
│   │   │                    feed + expanded carry D46 carousel-ordered slides
│   │   │                    with per-slide `commentsLoaded`, explicit `now`,
│   │   │                    explicit target helpers) +
│   │   │                    parseStoriesPostForm ok/error POST boundary
│   │   │                    validation (unit tests beside it; streaming
│   │   │                    regression in src/pages/stories-streaming.unit.test.ts)
│   │   ├── views/profile-view.ts  pure D37 /profile view-model union
│   │   │                    (ready/load-error, identity + friend/invite rows,
│   │   │                    counts, empty state, UTC date labels, fixed
│   │   │                    alert order) + parseProfilePostForm friends POST
│   │   │                    boundary (unit tests beside it)
│   │   ├── views/messages-view.ts  pure D37 /messages inbox and /messages/[peer]
│   │   │                    thread view-model unions (ready/empty/no-mutuals/error;
│   │   │                    thread/empty/error) with 10-min bubble grouping,
│   │   │                    relative times, mutual/non-mutual gating and the
│   │   │                    thread POST parser (unit tests beside it)
│   │   ├── views/home-view.ts  pure D42 /home/[actor] view model: identity
│   │   │                    header from getMemberProfile + fixed-order home
│   │   │                    content (headline, status, description, https
│   │   │                    links with rel, photos + alt, banner via blobUrl)
│   │   │                    and the default identity state (unit tests beside it)
│   │   ├── views/home-edit-view.ts  pure D42 /profile/home builder view model
│   │   │                    + multipart form parser (text, links, banner
│   │   │                    keep/remove/upload, existing keep/new photo list,
│   │   │                    aligned photosAlt, field errors, draft preservation,
│   │   │                    HomeUploadError/PayloadError friendly copy; unit
│   │   │                    tests beside it)
│   │   ├── views/profile-edit-view.ts  pure D42 /profile/home Your profile
│   │   │                    editor view model (merged identity defaults,
│   │   │                    avatar preview/removable state) + multipart parser
│   │   │                    (displayName, bio, avatar keep/remove/replace,
│   │   │                    field errors, draft preservation, fixed error
│   │   │                    copy; unit tests beside it)
│   │   ├── views/settings-view.ts  pure #145/#155 settings-section registry and
│   │   │                    discriminated reserved/ready view contract; stable
│   │   │                    safe ids/title/summary, exact `/settings/<id>` href
│   │   │                    validation, duplicate rejection and frozen input-order
│   │   │                    ready/reserved lists; sessions is ready and account
│   │   │                    deletion reserved (unit tests beside it;
│   │   │                    no Astro/session/PDS/clock)
│   │   ├── views/settings-sessions-view.ts  pure #86 UTC summaries/counts,
│   │   │                    fixed alerts/status and exact native form parser
│   │   ├── story-chat.ts    pure story-chat room helpers: deterministic sort,
│   │   │                    10-min same-author grouping, counts/copy/handles,
│   │   │                    relative times and display-name/DID fallback (D18)
│   │   ├── story-submission.ts  re-exports shared/story-submission.ts (D32 TID-shaped submission ids)
│   │   ├── space-view.ts   SpaceView interface + fake-data selector; image
│   │   │                    content sniffing and story/home upload validation;
│   │   │                    fake mode always serves the fixture viewer DID
│   │   ├── request-limits.ts  request body caps: 12 MiB adapter limit,
│   │   │                64 KiB form-route cap + capped stream reader, 413 helper;
│   │   │                D42 `/profile/home` is exempt from the `/profile`
│   │   │                subpath cap and bounded by `HOME_BUILDER_BODY_LIMIT`
│   │   │                (the adapter limit) so multipart builder uploads pass
│   │   ├── security-headers.ts  response headers: frame-ancestors/XFO,
│   │   │                nosniff, referrer policy, no-store HTML; preserves media CSP/cache
│   │   ├── space.ts     space operations: stories, comments, friends' spaces,
│   │   │                media, profiles, D42 home record read/write/delete,
│   │   │                members, blob reads, avatar source (personal-space
│   │   │                path separated from the non-mutual legacy fallback);
│   │   │                putProfile keeps/removes/replaces the avatar blob ref
│   │   │                and fans the profile copy out to verified friends;
│   │   │                getMemberProfile prefers the subject's own space
│   │   │                profile for owner/mutual readers (avatar included)
│   │   ├── public-profiles.ts  public handle (DID document alsoKnownAs) and
│   │   │                Bluesky profile/avatar lookup with a bounded TTL cache
│   │   │                (no OAuth scopes; D42 space profile wins, public fallback)
│   │   ├── profile-display.ts  displayName > @handle > short DID formatting and
│   │   │                shared deterministic avatar tint/initial helpers (D35)
│   │   ├── avatar-handler.ts  `/avatar/[did]` BFF proxy handler: auth, DID-only
│   │   │                scope, magic-byte/size validation, ETag/304, no-cache
│   │   ├── media-handler.ts  `/media/[repo]/[cid]` BFF blob proxy handler: CID
│   │   │                check, auth, private no-cache + ETag/304 (#107)
│   │   ├── static-assets.ts  public-asset cache policy (`public,
│   │   │                max-age=31536000, immutable` for static extensions)
│   │   │                attached to the server by scripts/start.mjs (#107)
│   │   ├── image-type.ts  re-exports shared/image-type.ts (accepted image MIME list + magic-byte sniffing)
│   │   ├── fake-blobs.ts   deterministic fixture PNGs with real CIDv1 CIDs (dev only)
│   │   └── fake-space.ts   in-memory SpaceView backed by fixtures/ incl. fixture
│   │                    handles/avatars, homes, getAvatar, D32 submission replay and
│   │                    D39 direct-message outboxes (dev only)
│   ├── lexicons/        generated schemas from lexicons/ (pnpm lex:build; do not edit)
│   ├── components/      Astro components. Stories kit (J3/J5/J8/J11):
│   │                    StoriesTopBar (stories-owned wrapper + page-owned
│   │                    ACTIVE NOW row around the shared AppTopBar; own
│   │                    close-link bar for expanded stories), AppTopBar
│   │                    (D41 S3 shared persisted wordmark + D35
│   │                    ProfileButton, variant metrics, `transition:persist="topbar"`
│   │                    across /stories, /messages inbox and /profile),
│   │                    StoryRail, StoryCard, StoryIndicator,
│   │                    StoryDock (D40/D43 main-menu tab bar: `stories` link |
│   │                    centre action (camera chooser popover on /stories,
│   │                    compose recipient popover on /messages) | `messages`
│   │                    link, rem/fluid geometry; only `<nav class="dock">`
│   │                    persists, page-owned popovers sit outside it; #106
│   │                    hoists its one hidden
│   │                    `.dock-file-input` rule and reuses the global
│   │                    `.visually-hidden` utility), StoryComposer (D35 in-page popup
│   │                    preview/caption + D32 submission id + submit lock),
│   │                    CommentBar, StoriesComments,
│   │                    StoriesEmptyState, StoryExpandedDesktop (D18 mobile
│   │                    photo detent + 72% story-chat sheet over hidden top
│   │                    bar, floating close/pill/handle/bar; unchanged v1.8
│   │                    desktop overlay echo), StoriesRailSkeleton (D37
│   │                    shell-first rail skeleton using existing card/token
│   │                    sizes, hidden by the page's :has() rule)
│   │                    and StoryExpandedCarousel (browser-native expanded
│   │                    scroll-snap carousel, one slide per active story;
│   │                    continuous desktop track with scroll-focus + clamped
│   │                    carousel-level arrows + near-fullscreen expand;
│   │                    D18 detent gestures/inert/focus/comment-landing and
│   │                    no-JS :target anchors; behavior lives in the sibling
│   │                    story-expanded-carousel.ts module with a documented
│   │                    DOM contract and pure helpers); D46 live
│   │                    `StoryCarousel` (single rail/expanded card component
│   │                    with in-place FLIP expansion, lazy comments, JSON
│   │                    comment mutations and URL sync; runtime
│   │                    `story-carousel.ts`) plus `stories-live` shell glue
│   │                    for the floating `StoryDock`/`MorphComposer` reply
│   │                    dock; the StoryExpanded* pair remains the
│   │                    `/dev/stories`/screenshot reference;
│   │                    StoriesComments is the shared story-chat room (mobile
│   │                    bottom sheet / desktop bottom-right panel, 10-min
│   │                    same-author grouping bubbles, empty copy, errors,
│   │                    AA transparent desktop bubbles, D18); card
│   │                    shadows/scrims follow D26 (J10), with D27 retiring
│   │                    the J10 neighbor peeks; story card/chat helpers in
│   │                    src/server/story-cards.ts and story-chat.ts.
│   │                    Shared: Alert, DidBadge, EmptyState (legacy primitive;
│   │                    `/profile` renders its own empty card), ProfileButton
│   │                    (D35 top-bar avatar/initials circle framed by the
│   │                    three-sparkle empty motif → `/profile`, 44px hit),
│   │                    ProfileIdentity, ProfileFriendsIntro,
│   │                    ProfileCircleLists (D42 mutual rows link the
│   │                    avatar/name to `/home/<did>`), ProfileHomeCard (D42
│   │                    `/profile` "Your home" preview + Edit home/View
│   │                    entry), ProfileSettings (the
│   │                    four D37 `/profile` sections), SettingsFramework
│   │                    (#145/#155 `SettingsView`: bare empty sentence or semantic
│   │                    links from validated ready sections; reserved entries never
│   │                    render; no controls/scripts/navigation), SettingsSessions
│   │                    (#86 safe web rows + native revoke/confirmed-everywhere
│   │                    forms; no auth/session/OAuth imports), HomePage (D42
│   │                    chatmo-theme home body: identity/default + content,
│   │                    safe links, proxied images), ProfileEditor (D42
│   │                    `/profile/home` "Your profile" form: display name,
│   │                    bio, avatar preview + replace/remove, Save profile;
│   │                    progressive `profile-editor.ts` auto-resizes >2 MB
│   │                    picks in-browser to fit the 2 MB server limit),
│   │                    HomeEditor (D42
│   │                    `/profile/home` builder form: words, links, banner,
│   │                    photos + alt, Save/Reset home), ErrorScreen (shared 404/500 card
│   │                    and top bar, .app-shell locked), SparkleGroup (grouped
│   │                    decorative sparkles, D28; the empty motif can frame
│   │                    the profile button). D39 direct-message kit:
│   │                    MessagesTopBar (native thread/dev wordmark +
│   │                    streamed profile button, no persist key; the
│   │                    /messages inbox uses the shared persisted AppTopBar),
│   │                    MessagesSkeleton (shell loading state), MessagesHub
│   │                    + messages-live (D46 live inbox: bare cards, in-place
│   │                    chat, searchable morph dock), MessagesInbox (legacy
│   │                    `/dev/messages` reference), MessagesThread (peer header, grouped message log,
│   │                    empty/error states), MessageRow (story-chat bubble +
│   │                    own-message delete form), MessageComposer (glass send
│   │                    bar). Nav was removed in #106: every
│   │                    page renders a bare Base shell with its own top bar.
│   ├── layouts/Base.astro  HTML shell: mobile-native viewport meta +
│   │                    light/dark theme-color, inline visualViewport
│   │                    sync script (re-run on astro:page-load under D41),
│   │                    D41 <ClientRouter /> (prefetch false), skip link,
│   │                    token imports; no shared nav or container (pages
│   │                    own their chrome)
│   ├── layouts/scroll-memory.ts / swap-polish.ts  D41 progressive
│   │                    enhancement entries bundled from Base's body
│   │                    script: inner-scroll offset memory (S0) and the S4
│   │                    pending aria-busy / control pending state + swap
│   │                    focus landing (#150, amended by #158)
│   ├── styles/          tokens.css (generated from design/tokens.json by
│   │                    scripts/build-tokens.mjs, D19), global.css
│   │                    (viewport/safe-area vars, html/body lock, .app-shell,
│   │                    #158 pending hairline),
│   │                    profile.css (shared `/profile` group-heading and
│   │                    rows-card primitives used by the section components)
│   ├── middleware.ts    gates /dev/* to dev builds (plain-text 404 in production);
│   │                    caps POST bodies on /login, /logout, /profile, /settings and the
│   │                    /messages family at 64 KiB (plain-text 413, including
│   │                    chunked requests; D42 `/profile/home` is exempt so the
│   │                    multipart builder is bounded by the 12 MiB adapter
│   │                    limit instead); applies
│   │                    security headers (frame-ancestors/XFO, nosniff,
│   │                    same-origin referrer, private/no-store HTML)
│   └── pages/           Astro routes - the HTTP surface
│       ├── index.astro  signed-out landing + sign-in card at `/` (bare
│       │                .app-shell with scrolling .page, own top bar,
│       │                inline SVG sparkles/arrow,
│       │                postcard `<picture>` assets in public/login/, native
│       │                POST /login, fixed error/signed-out notices);
│       │                redirects signed-in viewers to /stories
│       ├── 404.astro    styled not-found page (status 404): signed-in Back to
│       │                stories / top-right Sign out, signed-out Sign in to /
│       ├── 500.astro    static session-free styled error page (status 500) for
│       │                unhandled server errors; Back to chatmo (/)
│       ├── stories.astro  D46 live streaming page: mounts the shared
│       │                `StoriesShell` (topbar/rail/dock/morph geometry +
│       │                reply dock/composer) and supplies streaming slots:
│       │                rail skeleton, `StoryComposer`, shared persisted
│       │                `StoriesTopBar` (active count pending), then switches
│       │                on the streamed `StoriesView` union to render the
│       │                live `StoryCarousel` (rail + in-place expanded),
│       │                empty/expired/no-mutuals/error, active count and
│       │                viewer profile. Slow PDS reads (getStoryFeed,
│       │                selected-story comments only, friends state, profile)
│       │                are promise expressions after the shell; shell
│       │                geometry/handles live in `StoriesShell.astro`.
│       │                `?story=` SSR expansion preloads selected-slide
│       │                comments and leaves other slides lazy; enhanced JSON
│       │                comment POST + optimistic/rollback client state; D35
│       │                in-page composer popup (server `?compose=1` state);
│       │                empty states with invite CTA → /profile;
│       │                `stories-live.ts` binds the morph reply dock
│       │                (`#morph-reply`) and keyboard/shell-height tracking
│       │                (stories-streaming.unit.test.ts asserts the shell
│       │                flushes before a delayed feed resolves)
│       ├── profile.astro  signed-in profile hub at `/profile`: mounts the
│       │                shared `ProfileScreen` (`.app-shell` + `.page` +
│       │                persisted `AppTopBar variant="profile"` with
│       │                `ProfileTabs`, plus `ProfileHub showHeader={false}`
│       │                with `syncUrl`); session guard + POST boundary for
│       │                friends invite/accept/decline/cancel/unfriend and the
│       │                D42 home/profile reads; no dock (D40). View models:
│       │                `profile-view.ts` / `home-view.ts` / `settings-view.ts`;
│       │                ProfileHub composes `HomePage`, `ProfileFriendsPanel`
│       │                and `ProfileSettingsPanel`; `/dev/profile-prototype`
│       │                mounts the same `ProfileScreen preview` with fixtures
│       │                (legacy `/dev/profile` keeps D45 reference components)
│       ├── settings.astro  authenticated `GET /settings` (#145/#155/#86): signed-out
│       │                → `/`, Base + `.settings-page` geometry, pure
│       │                `buildSettingsView()` + `SettingsFramework`; `sessions`
│       │                is ready and links to its exact route, `account-deletion`
│       │                stays reserved/non-rendered; no incoming global nav
│       ├── settings/sessions.astro  #86 authenticated GET/POST boundary:
│       │                DID-owned active app rows, created/last-used/expiry UTC,
│       │                current mark, other-row revoke, fixed local-failure state,
│       │                required-confirmation sign-out-everywhere, fixed errors,
│       │                64 KiB cap, cookie cleanup and no secret/raw-hash output
│       ├── friends.astro  retired `/friends` route: 302 redirect to /profile
│       │                (D35, #101) with a plain fallback link
│       ├── messages/index.astro  D46 direct-message inbox at `/messages`
│       │                (signed-in only, signed-out redirects `/`): mounts
│       │                `MessagesShell` with `stream={hubPromise}` (`live`,
│       │                searchable recipients, `initMessagesLive()`); the
│       │                shell streams the shared persisted `AppTopBar`
│       │                (`transition:persist="topbar"`, variant messages),
│       │                `MessagesSkeleton`, then `MessagesHub live` with
│       │                serialized full thread views (in-place chat,
│       │                optimistic send/delete via `/messages/<peer>` JSON
│       │                boundary) and the floating D46 morph dock (searchable
│       │                compose popover + `MorphComposer`); shell geometry
│       │                lives in `MessagesShell.astro`; the D41 S2 static
│       │                StoryComposer root stays retired here
│       ├── messages/[peer].astro  D39 1:1 thread at `/messages/[peer]`
│       │                (raw peer DID path segment, chosen over a query
│       │                parameter): native POST send/delete with draft
│       │                preservation, streams native MessagesTopBar (no
│       │                persist key) + MessagesThread (separate
│       │                message log + composer) and renders an error state
│       │                without message text for non-mutual/malformed peers;
│       │                D43 consumes `/messages/<did>?compose=1` (latest
│       │                scroll + composer focus, one-shot replaceState)
│       ├── home/[actor].astro  D42 home page at `/home/<actor>` (handle or
│       │                DID): signed-in guard, handle resolution via
│       │                resolveHandle, owner-or-verified-mutual gate (else
│       │                styled 404 via rewrite, no existence leak), D37
│       │                streaming shell (top bar + skeleton then HomePage),
│       │                chatmo theme only, missing/undecodable home -> default
│       │                identity view; mutual entry links on friends rows,
│       │                comment authors, thread header and expanded story
│       │                author label
│       ├── profile/home.astro  D42 builder at `/profile/home` (GET profile +
│       │                home editors, POST intent=profile/save/reset);
│       │                signed-in guard, reads getMemberProfile/getProfile
│       │                (profile defaults + removable avatar) and
│       │                getHome(did, did) (existing banner/photos/values),
│       │                parses the multipart forms through
│       │                profile-edit-view.ts / home-edit-view.ts, calls
│       │                putProfile/putHome/deleteHome and redirects to
│       │                `/profile` on success; validation and upload failures
│       │                re-render ProfileEditor/HomeEditor with fixed copy,
│       │                typed values preserved and no raw internals; native
│       │                forms carry data-astro-reload (D41); body bounded by
│       │                HOME_BUILDER_BODY_LIMIT (12 MiB adapter cap, exempt
│       │                from the `/profile` 64 KiB subpath cap)
│       ├── invite/[id].astro  capability-link landing (nonce CSP, no-referrer,
│       │                fragment secret kept in sessionStorage, POST accept)
│       ├── api/invites/[action].ts, api/invites/accept.ts  app-session invite
│       │                actions and landing accept (claim + own half + confirm)
│       ├── xrpc/[nsid].ts  native service-auth invite XRPC endpoints
│       ├── client-metadata.json.ts, .well-known did.json + security.txt in
│       │                middleware  OAuth client metadata, did:web document,
│       │                RFC 9116 vulnerability-reporting contact
│       ├── privacy.astro, terms.astro   public privacy & trust and terms &
│       │                acceptable use pages (shared LegalPage shell)
│       ├── media/[repo]/[cid].ts   BFF blob proxy for signed-in image views
│       │                (personal-space read; known unavailable -> 404, other
│       │                errors -> logged + plain 500, media CSP/cache kept)
│       ├── avatar/[did].ts   BFF avatar proxy for signed-in views: DID-scoped
│       │                Bluesky (or space profile) avatar bytes with image
│       │                validation, ETag/304 and private, no-cache headers
│       ├── login.ts        POST handle -> OAuth redirect (sets the oauth_bind
│       │                cookie bound to the state); missing/failed handle
│       │                redirects to `/?error=handle` / `handle-not-found`
│       ├── logout.ts       POST one-browser sign-out: drop that app-session row,
│       │                clear cookies; revoke OAuth only when no app row remains
│       ├── oauth/callback.ts   checks the oauth_bind cookie against the state,
│       │                clears it; success -> /stories; missing/mismatched
│       │                binding, denial or expired/failed -> `/?error=signin`
│       │                (no exception text echoed, no code exchanged)
│       ├── client-metadata.json.ts   OAuth client metadata
│       ├── jwks.json.ts            the client's public keys
│       └── dev/gallery.astro, dev/stories.astro, dev/messages.astro,
│                        dev/home.astro, dev/create-space.ts, dev/story-scenes/[name].ts
│                        development-only helpers: gallery is a manual shared-
│                        component preview (tokens, DidBadge, Alert,
│                        EmptyState; Nav preview removed with Nav in #106);
│                        stories preview renders the deterministic
│                        390/1440 D18 previews (centered rail and expanded
│                        carousels: mobile photo detent, 72% chat sheet, empty
│                        chat; desktop story-chat panel/empty; maya has 8
│                        fixture comments with same-author continuation rows)
│                        plus D35 mobile/desktop composer popup screens and
│                        popup preview/error/desktop state-gallery cards, and
│                        is the source for the stories screenshot suite
│                        (container-query driven expanded stage; fixture scene
│                        PNGs in fixtures/dev/story-scenes/, served GET-only
│                        from the dev-gated dev/story-scenes/[name].ts route,
│                        never copied into dist/client); messages preview
│                        renders the deterministic D39 inbox and thread plus
│                        the D43 compose recipient popover, empty-inbox CTA
│                        and no-mutuals popover states at 390/1440 from the
│                        real view models/components with a fixed NOW and no
│                        avatar requests, the source for the messages
│                        screenshot suite (e2e/messages.spec.ts) and its open
│                        popover preview script;
│                        home preview renders the deterministic D42 home page
│                        (mobile/desktop with content + mobile default identity
│                        view) and builder screens (mobile/desktop
│                        ProfileEditor + HomeEditor from
│                        buildProfileEditorView/buildHomeEditorView with
│                        injected HTML paths)
│                        using buildHomeView/buildHomeEditorView, HomePage,
│                        ProfileEditor and
│                        HomeEditor with local scene art and no network, the
│                        source for e2e/home.spec.ts screenshots; profile
│                        preview also renders the D42 Your home card with a
│                        sample home or the default copy
├── shared/              pure cross-client contracts (D38), imported by web via
│                        the src/server re-exports and by native directly:
│                        payload.ts (D14 helpers + limits), mutual-rules.ts
│                        (D34 halves/visibility/cleanup/error classes),
│                        image-type.ts (MIME + magic bytes), media-limits.ts
│                        (10 MiB blob / 2 MiB avatar), story-submission.ts
│                        (D32 TID-shaped ids via Web Crypto)
├── native/              Capacitor Android app (D36, D38); own pnpm package and
│                        lockfile, never imports src/server
│   ├── src/data/        direct PDS/space data layer: session, credentials
│   │                    (space credential cache/renewal), spaces, records,
│   │                    blobs, identity, stories, comments, friends,
│   │                    friend-state, invites (service-auth XRPC), errors
│   ├── src/views/, src/screens/  pure typed view models + plain-TS screens
│   ├── src/oauth-client.ts, oauth-store.ts, runtime.ts, secret-store.ts,
│   │                    handle-resolver.ts, main.ts  D36 auth shell
│   ├── android/         committed Gradle project (minSdk 26, target 37) and
│   │                    first-party plugins (Keystore secret store, nav lock)
│   └── test/            Vitest suites (fakes for space host/fetch/clock/store)
├── public/              static assets served at the root (immutable cache
│                        attached by scripts/start.mjs; fixed names, #108)
│   ├── fonts/           self-hosted OFL fonts (Space Mono 700, DM Mono 400/500),
│   │                    licences and the weight notes
│   ├── icons/           app icon and favicon (issue #61): icon.svg and
│   │                    favicon.svg source mark, favicon-16/32.png,
│   │                    apple-touch-icon.png (180, opaque), icon-512.png
│   │                    (opaque); linked from src/layouts/Base.astro
│   └── og.png           1200×630 social link preview card (2026-12-24)
├── fixtures/            fake-mode JSON (space, profiles incl. handles/avatars,
│                        stories, feed, media, members, friends, comments,
│                        homes) and
│                        mutual-rules.json D34 conformance vectors (not fake-mode)
│   ├── dev/story-scenes/ fixture story-scene PNGs (306x480, dusk/sea/garden,
│   │                    dev-only, served by dev/story-scenes/[name].ts; kept
│   │                    out of public/ so they never ship in dist/client)
│   └── login/           dusk-postcard SVGs for `/` (mobile 350×320, desktop
│                        640×700; copied from the chatmo-design login handoff)
├── lexicons/            Lexicon JSON: space.chatmo.* (incl. storyComment),
│                        com.atproto.repo.strongRef, com.atproto.identity.resolveHandle
├── scripts/
│   ├── dev-netns.sh     dev server or Playwright runner in a private netns (port 443)
│   ├── dev.mjs          fixture + dev server (--seeded runs scripts/seed.mjs first)
│   ├── start.mjs        production preflight for `pnpm start` (validates config,
│   │                    then loads dist/server/entry.mjs; starting dist directly
│   │                    skips the up-front preflight)
│   ├── local-pds.mjs    local PDS + PLC fixture (dev-env, in-memory)
│   └── seed.mjs         deterministic personal-story-space seed (D17)
├── e2e/                 Playwright specs and global setup: helpers.ts (shared
│                        auth/story/geometry helpers), 01-auth.spec.ts …
│                        11-friends-handshake.spec.ts, 12-messages.spec.ts,
│                        13-scroll-memory.spec.ts, 14-router.spec.ts,
│                        15-home.spec.ts, 16-builder.spec.ts,
│                        17-persist-dock.spec.ts, 18-persist-topbar.spec.ts,
│                        19-profile-edit.spec.ts, 20-nav-polish.spec.ts,
│                        21-compose-message.spec.ts (per-flow
│                        browser flows incl. app-shell document-lock checks, run
│                        in filename order against the shared fixture),
│                        stories.spec.ts, messages.spec.ts, profile.spec.ts,
│                        home.spec.ts (visual regression against
│                        __screenshots__/ baselines, Linux CI only)
├── test/protocol/       protocol tests against @atproto/dev-env (in-process PDS;
│                        community-space + real space-service coverage)
├── docs/                the reference layer (this page included)
├── plan/                dated working notes, may go stale
└── .github/             workflows, templates, dependabot
```

## The one rule that matters

**A credential never leaves `src/server/`.** The browser may receive rendered
HTML and an opaque `sid` cookie; it may never receive an OAuth session token, a
delegation token, a space credential, or the client keyset. Pages call a
server function and render its result.

## Where a change goes

| Change | Lives in |
|---|---|
| A new record type | `lexicons/space/chatmo/*.json` + `pnpm lex:build`, a payload kind/limits in `shared/payload.ts` (re-exported by `src/server/payload.ts`), a scope in `config.ts` |
| A record shape change | `lexicons/` and `payload.ts` (D14 is settled; after v1 launch new content is a new NSID, D8) |
| A new space operation | `src/server/space.ts` (and `fake-space.ts`), exposed by a page |
| Sign-in / session behavior | `src/server/oauth.ts`, `oauth-binding.ts`, `stores.ts`, `session.ts`, `session-management.ts`, `db.ts`, `pages/login.ts`, `pages/oauth/callback.ts`, `pages/logout.ts`, `pages/settings/sessions.astro` |
| UI | `src/components/`, `src/layouts/`, `src/styles/`, `src/pages/` |
| A setting under `/settings` | `src/pages/settings/<id>.astro`, a pure `src/server/views/settings-<id>-view.ts`, a focused `Settings<Feature>.astro`, and the matching `[ready/reserved extension procedure](settings.md)`; promote a registry entry only after its subroute exists |
| Configuration | `src/server/config.ts`, documented in `.env.example` |
| Local tooling | `scripts/`, documented in `docs/development.md` (including `scripts/start.mjs`, the production preflight for `pnpm start`) |
| Tests | `src/**/*.unit.test.ts` (Vitest), `test/protocol/` (dev-env PDS), `e2e/` (Playwright via `pnpm e2e`) |

Record shapes are settled for v1 in [decisions/records.md](decisions/records.md) (D14, D18, D42: seven
collections - `post`, `story`, `media`, `profile`, `member`, `storyComment`, `home` -
each a typed plaintext envelope plus an opaque `payload` string, except the
typed `member` roster record). The stories MVP lists stories and comments only:
`post` and `media` stay in the lexicon and the space declaration, but no page
writes or links to them yet. After v1 launch, new content means a new NSID,
not a shape change (D8).

## Client-side navigation (D41)

`Base.astro` mounts Astro's `<ClientRouter />` with `prefetch: false`
(`astro.config.mjs`). Same-origin app-page links and forms swap client-side;
`data-astro-reload` keeps `/login`, `/logout` and story/comment POST forms
whose redirect carries a fragment as full-document navigations. Server
routes, middleware and view models are unchanged; HTML stays `private,
no-store`; cold loads keep their streaming shells, while client navigations
buffer the streamed response and keep the old screen visible until it
completes. Scripts are swap-aware: `StoryComposer` binds its `.story-composer`
root idempotently (`data-composer-ready`) on `astro:page-load` and delegates
`change`/`click`/`keydown` from one document listener per window, resolving
the current root at event time (preparing the persisted D40 dock whose
triggers/inputs live in the persisted node) and closing open chooser
popovers on navigation; `story-expanded-carousel.ts` registers one
`astro:page-load` lifecycle listener per window, keeps its per-root
`data-enhanced` guard, and gives each root an `AbortController` signal that
tears down its root/document/window listeners once the swapped-out root is
disconnected; the Base viewport sync re-runs on `astro:page-load`; and the
`sessionStorage` inner-scroll memory flushes the outgoing page on
`astro:before-swap` and restores the incoming page on `astro:page-load` for
`.page`, `.messages-page`, `.thread-scroll`, `.chat-scroll` and `.rail-track`
(expanded positions stay URL/hash-driven; a scroller carrying `data-scroll-skip`
is skipped so the D43 `?compose=1` landing at the newest message wins over a
saved offset). D43's thread page also registers a window-guarded
`__chatmoThreadRuntime` (page-owned script): on initial load, `astro:after-swap`
and `astro:page-load`, when the thread stage is valid and `?compose=1` (or
`data-compose-focus`) is present, it scrolls `.thread-scroll` to the bottom,
focuses `#message-text` with `preventScroll`, strips only `compose` via
`history.replaceState` (keeping pathname/hash, no history entry) and drops the
`data-scroll-skip` opt-out after scroll memory's page-load restore has run;
non-mutual/error stages ignore the marker. Slice S1 (router core, prefetch
off, guardrails, swap-aware scripts/tests), S2 (persist the shared D40 dock +
active-tab sync + the `/messages` inbox composer for its chooser), S3
(shared persisted `AppTopBar`: wordmark + `ProfileButton` node across
`/stories`, the `/messages` inbox and `/profile`, per-page metrics modifiers
and profile-button `aria-current` synced from `location.pathname` on
`astro:page-load`; expanded-story/thread bars stay native without a persist
key) and S4 (pending/focus/announcer polish, #150, amended by Slice 2b #158) are
implemented. Base's bundled `swap-polish.ts` sets `#main[aria-busy="true"]`
plus `data-nav-pending="true"` and `aria-disabled="true"` on the activated
control (`sourceElement`) on `astro:before-preparation`, with a capture-phase
duplicate-activation guard and multi-path abort/failure cleanup (`signal`
abort, `loader` wrap, `defaultPrevented` microtask, `after-swap`, `page-load`)
so a buffered, superseded, aborted or failed navigation never leaves the old
screen or control falsely busy (the swapped-in `#main` is a fresh node).
`src/styles/global.css` renders a zero-CLS `#main[aria-busy="true"]::before`
2px top hairline (100ms delay, static `--color-iris` under
`prefers-reduced-motion: reduce`) and
`[data-nav-pending="true"][aria-disabled="true"]` opacity/cursor feedback without
shifting layout or changing idle pixels. S4 also adds the swap
focus landing (`#main` carries `tabindex="-1"` in Base and no focus ring;
after `astro:after-swap`, focus moves there with `preventScroll` only when
nothing survived the swap — controls in the persisted dock/top bar keep
focus), distinct per-page titles for Astro's hidden route announcer
(`chatmo — stories/messages/profile`, and the thread page's streamed
`data-astro-rerun` script naming the conversation over the
`chatmo — chat` fallback), and the reduced-motion + no-JS checks in
`e2e/20-nav-polish.spec.ts`. Measured client payload (production
`pnpm build`; method and numbers in
[plan/2026-12-26-persistent-shell.md](../plan/2026-12-26-persistent-shell.md)):
the 14.9 KB raw / 5.1 KB gzip `ClientRouter` chunk plus the ~3.4 KB raw /
1.5 KB gzip inlined Base enhancement script. Full decision and slices
S0-S4:
[decisions/story-screens.md](decisions/story-screens.md#d41---persistent-shell-astro-clientrouter-and-transitionpersist-prefetch-off-guardrails-2026-12-26)
and [plan/2026-12-26-persistent-shell.md](../plan/2026-12-26-persistent-shell.md).

**D43 restructure (amends D41 S2).** Only `<nav class="dock" aria-label="Main
menu">` (two tab links + the centre button) carries `transition:persist="dock"`;
the `.story-dock` wrapper and the dock popovers are page-owned siblings outside
the persisted node, marked `[data-dock-popover]` (`camera` on `/stories`,
`compose` on the `/messages` inbox) so recipient rows/profiles and chooser
inputs are fresh on every render. The window-guarded `__chatmoDockRuntime`
syncs the tabs' `aria-current` + dot and the centre mode from
`location.pathname` - `popovertarget` (the current page's popover id),
`aria-label` (`Share a story` / `New message`) and `data-centre-mode`
(`camera` / `compose`, toggling camera vs pencil SVGs in one icon group with
`view-transition-name: dock-centre-icon`) - on initial load, `astro:after-swap`
(inside the view-transition update so the incoming snapshot carries the new
icon/tab) and `astro:page-load`, and closes any open dock popover on
`astro:before-swap`; `/dev/*` previews keep server markup. The pill owns
`view-transition-name: dock` (moved off the page wrappers). The `/messages`
inbox no longer renders the D41 S2 static `StoryComposer` root or a camera
chooser. The `/messages/[peer]` thread page consumes `/messages/<did>?compose=1`
(a marker only; the view model ignores it): a small window-guarded script
scrolls `.thread-scroll` to latest, focuses `#message-text`
(`preventScroll: true`), and strips `compose` with `history.replaceState` (no
history entry), skipping the error/non-mutual state.

## Component contracts

The render-only layer. Props are the complete component input; pages and the
pure view models own the data work. `now` is always an explicit `TimeInput`.

| Component | Props | View-model field / data source | Unit / e2e coverage |
|---|---|---|---|
| `layouts/Base.astro` | `title` | config `origin` + `Astro.url` for canonical/social meta; D41 `<ClientRouter />` (`prefetch: false`), `astro:page-load` viewport re-sync (`--app-height`, `--app-offset-top`, `--keyboard-inset`, `data-keyboard-open`) and the bundled scroll-memory + swap-polish + `keyboard-reveal.ts` entries (`astro:before-swap` flush / `astro:page-load` restore; `#main` `tabindex="-1"` swap-focus target; focused-field reveal and bottom-scroller keyboard anchoring) | `shell`, `social-meta`, `icons`, `view-transitions`, `scroll-memory`, `swap-polish` units; `e2e/03-shell`, `e2e/10-keyboard`, `e2e/13-scroll-memory`, `e2e/14-router`, `e2e/20-nav-polish` |
| `AppTopBar.astro` | `variant` (`stories`/`messages`/`profile`), `viewer`, `viewerDid`, `viewerProfile` (`Promise<PublicProfile \| null>`), `current`, `wordmarkHref`, `profileTab?`, `showProfileTabs?`, `profileTabsIdPrefix?` | D41 S3 shared top bar: wordmark (`chatmo` + two-sparkle group → `/stories`, `aria-label="chatmo stories"`, `view-transition-name: wordmark`) + D35 `ProfileButton` (resolved or streamed promise; `current` → `aria-current="page"`); `transition:persist="topbar"` shared node across `/stories`, `/messages` inbox and `/profile`; variant classes keep per-page metrics; window-guarded `__chatmoTopbarRuntime` re-syncs variant classes + profile-button `aria-current` from `location.pathname` on initial load and `astro:page-load` (`/dev/*` keeps server markup). D46: the bar also carries `ProfileTabs` in `.profile-tabs-slot` (hidden outside the profile variant), and `.app-topbar--profile` swaps them in for the profile button so the persisted node becomes the icon-tabs state on `/profile`; dev previews render the profile-tabs state only for `variant="profile"` with `profileTabsIdPrefix` per frame | `profile-hub`, `view-transitions`, `mobile-polish`, `stories-rail`; `e2e/04`, `05`, `12`, `18` |
| `StoriesTopBar.astro` | `activeCount` (`null` while D37 feed pending), `closeHref`, `wordmarkHref`, `viewer`, `viewerDid`, `viewerProfile` | stories-owned `.topbar` wrapper around `AppTopBar` + page-owned `ACTIVE NOW`/active-count row (`null` = pending hairline bar); preview/legacy expanded variants may pass `closeHref` for their own close-link bar; live D46 `/stories` keeps the normal persisted bar mounted and fully visible, overlapped by the expanded/full carousel card rather than hidden or faded | `stories-rail`, `profile-hub`, `view-transitions`, `mobile-polish`; `e2e/04`, `05`, `09`, `18` |
| `StoriesShell.astro` | `expanded?`, `preview?`, `frame?` (`mobile`/`desktop`), `idPrefix?`, `replyInputId?`; slots `skeleton`, `overlay`, `topbar`, default stage | D46 shared root for live `/stories` and `/dev/story-carousel`: owns `.stories-screen` layout, `.app-shell` (live) vs `.app-shell-surface` + `.stories-screen--preview` (preview), `--story-card-width` (306/350/153), `--stories-dock-bottom(-keyboard)`, `--story-morph-*` and morph CSS, floating `.stories-dock` + reply `MorphComposer` + `StoryDock` (`active="stories"`), keyboard-open docking and short-viewport rail rules; during drag its `.morph-dock__surface` pill layer transform-scales inside a fixed open-width layout and hands back to the base width transition on release. Slots supply streaming skeleton/overlay/topbar and the `StoryCarousel`/empty stage; exposes `data-stories-shell="live\|preview"`, `data-frame`. Cross-component contract: morphs on `.story-carousel[data-state='expanded']`, `.is-rail-dragging`, `--sc-rail-drag-p`, and runtime `--sc-dock-delta`/`--sc-dock-scale-min/span`; test: `stories-shell` unit | `stories-shell`, `story-carousel`, `stories-dock-composer`, `stories-streaming`, `d46-refactor` units; `/stories`, `/dev/story-carousel`; e2e/05, 07, 09, 10 |
| `MessagesShell.astro` | `preview?`, `viewer?`/`viewerDid?`/`viewerProfile?`, `showProfileTabs?`, `stage?` or `stream?` (`MessagesShellStage`), `composePopoverId?`, `live?`, `recipients?`, `recipientSearch?`, `idPrefix?`, `composerInputId?` | D46 shared root for live `/messages` and `/dev/messages-prototype`: owns `.messages-screen` layout, `.app-shell` (live) vs `.app-shell-surface` + `.messages-screen--preview` (preview), `--messages-dock-*`/`--messages-morph-*`, `AppTopBar variant="messages"`, `MessagesSkeleton` + `MessagesHub` (one `resolvedStage` branch for `stream` or `stage`), floating `.messages-dock` + composer `MorphComposer` + searchable `StoryDock`; keyboard trio (`data-keyboard-open`, `.frame--keyboard`, `html.keyboard-open`). Morphs on `.messages-hub[data-state='expanded']`; exposes `data-messages-shell="live\|preview"`; test: `messages-shell` unit | `messages-shell`, `messages-streaming`, `messages-hub`, `compose-recipient-search`, `d46-refactor` units; `/messages`, `/dev/messages-prototype`; e2e/12, 17, 18, 21 |
| `ProfileScreen.astro` | `view`, `homeView`, `settingsView`, `viewer`, `activeTab?`, `idPrefix?`, `syncUrl?`, `preview?` | D46 shared root for live `/profile` and `/dev/profile-prototype`: owns `.profile-screen` layout, `.app-shell` (live) vs `.app-shell-surface` + `.profile-screen--preview` (preview), `.page` scroller + `--profile-page-pad-*` handles, `AppTopBar variant="profile"` + `ProfileTabs` (`profileTabsIdPrefix`) and `ProfileHub showHeader={false}`; exposes `data-profile-screen="live\|preview"`; test: `profile-shell` unit | `profile-shell`, `profile-hub`, `profile-hub-tabs`, `home-builder`, `shell`, `view-transitions` units; `/profile`, `/dev/profile-prototype`; e2e/04, 11, 18, 19 |
| `StoryRail.astro` | `items` (`StoryCardItem[]`), `now`, `hrefFor`, `imageFor`, `activeIndex`, `idPrefix` | `story-cards.ts` (`groupStoryCards` / `buildStoryCards`) over `getStoryFeed` items | `stories-rail`, `mobile-polish`; `e2e/05`, `09` |
| `StoryCard.astro` | `story` (`StoryItem`), `variant`, `own`, `now`, `href`, `authorHref`, `imageSrc`, `imageAlt`, `id` | `StoryItem` + `story-cards.ts` time/tone/initials helpers; D42 `authorHref` links the expanded mutual author label to `/home/<did>` (rail cards stay one story anchor) | `story-cards`, `stories-rail`, `tokens`, `mobile-polish`, `home`; `e2e/05`, `09`, `14` |
| `StoryIndicator.astro` | `count`, `active` | rail card count / selected index | `e2e/09-stories-rail`; `tokens` |
| `StoryDock.astro` | `idPrefix`, `formId`, `composerId`, `active` (`stories`/`messages`), `chooserOpen` (previews), `recipients?` (`ComposeRecipientsView \| Promise<ComposeRecipientsView>`), `recipientSearch` (live `/messages` + D46 prototype), `composeOpen` (previews) | D40/D43 main-menu tab bar (`stories` \| centre: camera chooser on `/stories`, compose recipient popover on `/messages` \| `messages`) on `/stories` + the `/messages` inbox; no dock on `/profile` or threads. D43: only `<nav class="dock">` carries `transition:persist="dock"`; the `.story-dock` wrapper and the `[data-dock-popover]` popovers (`camera` chooser with the hidden file inputs; `compose` recipient list from the pure `ComposeRecipientsView` - existing threads by recent activity then remaining mutuals by name, rows linking to `/messages/<did>?compose=1`, no-mutuals copy + `invite friends`; searchable opt-in on live `/messages` + prototype) are page-owned siblings; `view-transition-name: dock` on the pill and `dock-centre-icon` on the centre icon group (camera/pencil SVGs toggled by `data-centre-mode`); window-guarded `__chatmoDockRuntime` syncs tabs + centre mode (`popovertarget`, `aria-label`, mode) from `location.pathname` on initial load/`astro:after-swap`/`astro:page-load` and closes open popovers on `astro:before-swap`; server markup per page (`/dev/*` keeps server markup) | `stories-dock-composer`, `messages-view`, `profile-hub`, `tokens`, `mobile-polish`, `view-transitions`; `e2e/06`, `12`, `15`, `17`, `04`, `21` |
| `ComposeRecipientList.astro` | `view` (`ComposeRecipientsView`), `searchable?`, `idPrefix?` | D43 recipient popover content: verified-mutual rows (existing threads by recent activity then remaining mutuals by name; 40px proxied `/avatar/<did>` or deterministic rich placeholder chip, display name + `@handle`/short DID, one link to `/messages/<did>?compose=1`, 44px target, `:focus-visible` ring) or the no-mutuals card (`your circle is empty` / `invite a friend to start messaging.` / `invite friends` → `/profile`). D46 `searchable` (live `/messages` + prototype) adds the `.d46-search-*` field, live name/handle/DID filter, empty state and clear button; rows expose `data-recipient-did` so clicking an existing conversation opens that card in place, while mutuals without a thread still navigate the native compose handoff | `stories-dock-composer`, `messages-view`, `compose-recipient-search`; `e2e/12`, `21`, `messages.spec.ts` screenshots |
| `MorphComposer.astro` | `kind` (`message`/`reply`), `inputId`, `label`, `placeholder`, `sendLabel`, `maxlength?`, `enterkeyhint?` | D46 shared morph-dock form (label + text input + `.d46-action-button` send button); emits `data-morph-message` / `data-morph-reply` hooks used by live `/messages` (+ `messages-live.ts`), live `/stories` reply dock (`stories-live.ts`; sole reply surface, D47) and the preview glue scripts; no native action/method fallback props | `d46-refactor`, `messages-hub`, `story-carousel` units |
| `Avatar.astro` | `hasAvatar`, `src`, `initial`, `tint`, `tintClass?`, `class`, `imageClass?`, `size` | Shared avatar image/initials renderer: image branch stays `img[alt=""]`; no-avatar branch renders `<span class="... avatar-placeholder" data-avatar-tint={tint} aria-hidden="true">` keeping the caller's exact classes and deterministic tint hook, painted by the shared `.avatar-placeholder` CSS primitive | `avatar-placeholder`, `profile-hub`, `messages-hub`, `d46-refactor` units; consumer e2e/screenshots |
| `SparkledAvatar.astro` | `hasAvatar`, `src`, `initial`, `tint`, `size?`, `class?`, `avatarClass?`, `imageClass?`, `sparkleClass?` | D46 shared 44px framed avatar: 32px `Avatar` + canonical framed `SparkleGroup`; used by `ProfileButton` (top bar) and `MessagesHub` (conversation cards); handles live at the top of its style block; placeholder fills come from `.avatar-placeholder`, not flat component overrides | `avatar-placeholder`, `profile-hub`, `messages-hub`, `d46-refactor` units |
| `MessagesHub.astro` + `messages-hub.ts` | `view` (`MessagesInboxView`), `composePopoverId?`, `unreadCount?`, `conversationViews?`, `live?` | D46 messages surface used by live `/messages` and `/dev/messages-prototype`: unread/search micro row (`x unread messages` when >0; search-only when zero), expandable `.d46-search-*` icon -> conversation filter, compact conversation cards, in-place expanded chat panel with static header/avatar, dock-8px expanded height following visualViewport keyboard resizes, collapse via `<`/click-or-tap-outside/double-tap/right-swipe/Escape (dock/composer and top bar excluded), collapsible chat scroll pinned to newest when at bottom; compose search rows open the matching card via `data-recipient-did` and focus the composer. `live` adds optimistic sends/deletes against `/messages/<peer>` enhanced JSON mutation boundary with per-message delete controls, rollback alerts and card preview/time updates (`messages-hub:send-state` / `state-change` / `focus-composer` events); handles at top of `.messages-hub` (`--messages-*`, runtime reads `--messages-morph-dur` + `--messages-dock-gap`) | `messages-hub`, `compose-recipient-search`, `d46-refactor` units; `/messages`, `/dev/messages-prototype` |
| `messages-live.ts` | `initMessagesLive(root?)` | D46 live `/messages` shell runtime: binds `.messages-screen`'s floating `MorphComposer` to `messages-hub:send`, locks draft submission on `messages-hub:send-state`, closes dock popovers on expansion, clears drafts on collapse, focuses the composer after dock recipient handoff, publishes `--shell-height` and tracks the local visualViewport keyboard state; ClientRouter-safe per-shell AbortController teardown | `messages-hub`, `compose-recipient-search` units; `/messages` |
| `StoryCarousel.astro` + `story-carousel.ts` | `slides` (`StoriesCarouselSlide[]` with `commentsLoaded`/`commentErrors`), `now`, `initialExpandedIndex?`, `initialChatOpen?`, `initialChatFull?`, `viewerDid?`, `idPrefix?`, `live?`, `closeHref?` | D46 live `/stories` + prototype story surface: one card per active story, pinned viewer latest + oldest→newest order (`story-carousel-order.ts`), circular rail for three+ cards with a linear non-wrapping two-card exception (no ghost peeks, end steps stop), in-place FLIP expansion with siblings sliding, dock→reply morph, 42% underlay comments/chat-room with author/comment `/home/<repo>` links plus a fourth full-width chat state (`data-chat-full`, bottom anchored to the expanded card while the card top grows upward, desktop sheet capped at 800px and centered, siblings pushed outward, root height pinned to `--sc-viewport-h` so the keyboard does not squash it toward the center, controls/pips/comment-count microtext and top bar kept visible and overlapped, single chat-mode icon on the image surface), no inline composer (shared `StoryDock` + `MorphComposer` reply dock is the sole surface; D47), double-tap/Escape/close collapse; `live` lazily fetches `/api/stories/comments` for unopened slides, posts comments through the enhanced `/stories` JSON boundary with optimistic pending bubbles, submission-id retry reuse, draft preservation and rollback alert, toggles comments/room, emits `story-carousel:active`/`reply-state`/`state-change` (with `chatFull`), handles click/drag/wheel/keyboard traversal across all four vertical detents (wheel inside chat scrolls first and only hands off at list edges; horizontal drag/trackpad uses the rail's friction/notch-spring physics with continuous focus wipe across collapsed and all expanded/chat/full-chat modes; non-full-chat expanded swaps keep resized cards on a fixed expanded footprint with transform scale + unscaled per-slot chrome overlay while full-chat and ghosts stay on width/height geometry), and syncs canonical `?story=<key>&carousel=1#story-slide-<slug>` vs `/stories` via `history.replaceState` (full chat is transient); unfocused/ghost cards keep the scene placeholder and hide post text until the current card cross-fades in its lazy-loaded photo and caption over the full 760ms with a gentle ease (`is-image-ready`, directional `data-focus-direction` mask); handles at top of `.story-carousel` (`--sc-*` geometry, borders, radii, shadows, focus reveal; `--sc-rail-w` consumes `StoriesShell`'s `--story-card-width` with a 306px standalone fallback; contract hooks for `StoriesShell`: root `data-state`, `.is-rail-dragging`, runtime `--sc-rail-drag-p`) | `story-carousel`, `story-carousel-order`, `d46-refactor` units; `/stories`, `/dev/story-carousel`; e2e/05, 07, 09, 10, 11, 18 |
| `stories-live.ts` | `initStoriesLive(root?)` | D46 live `/stories` shell runtime: delegates the floating `.morph-dock` reply form to `story-carousel:reply`, locks submit on `reply-state`, clears draft on sent/collapse, refocuses on failure, syncs active slide action/storyUri/storyCid from `story-carousel:active`, closes dock popovers on expansion, publishes `--shell-height`/`--sc-host-h` and local keyboard state on `.stories-screen`; ClientRouter-safe per-shell AbortController teardown | `story-carousel`, `d46-refactor` units; `/stories` |
| `ProfileHub.astro` + `profile-hub.ts` | `view` (`ProfileView`), `homeView` (`HomeView`), `settingsView` (`SettingsView`), `defaultTab?` (`profile`/`friends`/`settings`), `idPrefix?`, `showHeader?`, `syncUrl?` | D46 live `/profile` + dev prototype surface: `role=tabpanel` panels for profile (`HomePage` + owner edit-profile/edit-home/view-page pill links), friends (`ProfileFriendsPanel` + alerts) and settings (`ProfileSettingsPanel`); `showHeader={false}` (both live `/profile` and `/dev/profile-prototype` via `ProfileScreen`; the local header path remains only for legacy compatibility) and `syncUrl` mirrors the active tab to `?tab=` via `history.replaceState`. `registerPageRuntime('profile-hub')` click + `←/→/Home/End` keyboard switching scoped per `[data-profile-hub]`, resolving an external `[data-profile-tabs]` tablist through `aria-controls`; handles at top of `.profile-hub` (`--profile-*`), shared list/action/preview handles in `d46.css` | `profile-hub-tabs`, `d46-refactor` units; `/profile`, `/dev/profile-prototype` |
| `ProfileTabs.astro` | `activeTab?`, `idPrefix?`, `class?` | D46 icon tabs (profile / friends / settings) with `role=tablist`/`tab`, `aria-selected`, roving `tabindex`, dot indicator; used by the persisted `AppTopBar` profile-tabs state on live `/profile` and `/dev/profile-prototype`; handles at top of `.profile-tabs` (`--profile-tab-*`) | `profile-hub-tabs`, `d46-refactor`, `profile-hub`, `profile-shell` units; e2e/04, 18 |
| `ProfileFriendsPanel.astro` | `view` (`ProfileView`) | D46 minimal friend management: single invite pill (native POST `intent=invite`, `.d46-action-button` arrow submit), optional invite-link creator (`data-create-invite-link` / copy / status hooks preserved), grouped `invitations`/`pending`/`friends` lists (`.d46-list-card`, icon-only remove form), empty-circle card; keeps `data-profile-mutation` + `data-profile-row` hooks and calls `initProfileMutations()`; handles at top of `.friends-panel` (`--friends-*`) | `profile-hub-tabs`, `d46-refactor` units; `/dev/profile-prototype?tab=friends` |
| `ProfileSettingsPanel.astro` + `profile-settings.ts` | `view` (`SettingsView`) | D46 minimal app-settings panel: appearance palette swatches + gentle-motion `role=switch` and account links + `POST /logout` sign out + `leave feedback` mailto prompt (`data-feedback-prompt`); `profile-settings.ts` (`registerPageRuntime('profile-settings')`) syncs/switches palette + reduced motion through `window.__chatmoTheme` when present, cookie/dataset fallback in dev previews; handles at top of `.settings-panel` (`--settings-*`), shared list-card/switch/glass primitives | `profile-hub-tabs`, `d46-refactor` units; `/dev/profile-prototype?tab=settings` |
| `StoryComposer.astro` | `id`, `formId`, `action`, `cancelHref`, `headingId`, `imageId`, `captionId`, `submissionId`, `open`, `error`, `previewSrc`, `previewAlt`, `captionValue` | `StoriesView` composer fields + `parseStoriesPostForm` error; D46 photo-first glass composer sheet (mobile/touch bottom sheet with grip; desktop centered card; `new story` eyebrow, visually hidden dialog label, 44px close link, preview hero/vignette/tag, dashed file field, sparkle caption input, gradient `Post story` pill + ghost `Cancel`, shield note, danger-token error callout) with D41 `astro:page-load` idempotent init (delegation/current root; D43 keeps the chooser page-owned on `/stories`; touch taps always use the native input path, mouse/fine-pointer clicks take the popup-first desktop path) and `data-astro-reload` form; rendered on `/stories` only (D43 retires the D41 S2 static-closed `/messages` inbox copy and camera chooser there) | `stories-dock-composer`, `stories-rail`, `mobile-polish`; `e2e/05`, `06`, `15` |
| `CommentBar.astro` | `action`, `storyUri`, `storyCid`, `inputId`, `submissionId`, `data-*` hooks | slide story strongRef; enhanced submit via `story-expanded-carousel.ts`, native fallback when comments are not loaded | `mobile-polish`; `e2e/07`, `08`, `10` |
| `StoriesComments.astro` | `comments`, `errors`, `empty`, `headingId`, `overlay`, `now`, `chatAnchorId`, `photoAnchorId` | `StoryCommentItem[]` + `ListError[]` per slide; `story-chat.ts` grouping/copy; D42 comment avatar/name link to `/home/<repo>` | `story-chat`, `stories-view`, `mobile-polish`, `tokens`, `home`; `e2e/05`, `07`, `08`, `10`, `11`, `14` |
| `StoriesEmptyState.astro` | `title`, `body`, `ctaLabel`, `ctaHref`, `variant` (`empty`/`no-mutuals`/`expired`), `headingId` | `StoriesView` empty / no-mutuals / expired branches | `e2e/05`, `09`; `stories.spec.ts` screenshots |
| `StoriesRailSkeleton.astro` | none | shell placeholder shown until the streamed `StoriesView` resolves | `stories-streaming`; `e2e/05` |
| `StoryExpandedDesktop.astro` | `story`, `comments`, `commentErrors`, `now`, `commentAction`, `storyUri`, `storyCid`, `ownStory`, `imageSrc`, `imageAlt`, ids/anchors, `closeHref`, `initialDetent` | legacy D18/V1.8 expanded slide reference (live `/stories` now mounts `StoryCarousel`): one expanded slide (+ comments) | `story-expanded-carousel`, `mobile-polish`; `/dev/stories`; `e2e/08` |
| `StoryExpandedCarousel.astro` | `slides` (`ExpandedCarouselSlide[]`), `now`, `selectedIndex`, `idPrefix`, `commentInputId`, `commentsHeadingId`, `closeHref`, `initialDetent` | legacy expanded carousel reference (live `/stories` now mounts `StoryCarousel`): expanded slides + selected index; DOM contract in `story-expanded-carousel.ts`; D41 `astro:page-load` per-root init, single document/window listeners, enhanced comment submits when loaded plus dynamic `data-astro-reload` native fallback otherwise | `story-expanded-carousel`, `mobile-polish`; `/dev/stories`; `e2e/07` reference tests, `e2e/08` |
| `ProfileButton.astro` | `viewer`, `current`, `class` | viewer `did` + `PublicProfile` avatar/initials; `aria-current="page"` synced by the D41 shared `AppTopBar` runtime | `profile-hub`, `mobile-polish`; `e2e/04`, `05`, `18` |
| `ProfileIdentity.astro` | `identity` (`ProfileIdentityView`) | `ProfileView` identity (avatar, name, `@handle`, short DID) | `profile-hub`, `tokens`; `e2e/04`, `11` |
| `ProfileFriendsIntro.astro` | `mutualLabel` | `ProfileView` mutual count label + native invite form | `profile-hub`, `shell`, `mobile-polish`, `tokens`; `e2e/04`, `11` |
| `ProfileCircleLists.astro` | `incoming`, `outgoing`, `mutuals`, `showEmpty` | `ProfileView` invite/mutual rows and empty-circle card; each mutual adds the D39 `Message` link (`messageHref`) and the D42 `/home/<did>` link on its avatar/name | `profile-hub`, `tokens`, `messages-view`, `home`; `e2e/04`, `11`, `12`, `14` |
| `MessagesTopBar.astro` | `viewerDid`, `viewerProfile` (`Promise<PublicProfile \| null>`) | D39 native thread/dev wordmark + streamed `ProfileButton` (no persist key; the `/messages` inbox uses the shared persisted `AppTopBar`) | `messages-view`, `messages-streaming`, `profile-hub`; `e2e/12`, `messages.spec.ts` screenshots |
| `MessagesSkeleton.astro` | `variant` (`inbox`/`thread`) | D39 shell loading state (pulse bars + hidden `Loading messages…` status), hidden by `:has([data-messages-stage])` / `data-thread-stage` | `messages-streaming`; `e2e/12` |
| `MessagesInbox.astro` | `view` (`MessagesInboxView`), `composePopoverId?` | Legacy D39/D43 inbox reference (retained for `/dev/messages` and the dev gallery while live `/messages` uses `MessagesHub`): `messages-view.ts` `buildMessagesInboxView`; rows / empty / no-mutuals / error card and alerts; empty card keeps `no messages yet`, body `start a chat with someone in your circle.`, primary `new message` `popovertarget` button + quiet `go to your circle` link | `messages-view`, `messages-streaming`, `gallery`; `e2e/12`, `messages.spec.ts` screenshots |
| `MessagesThread.astro` | `view` (`MessagesThreadView`), `composeFocus?` | `messages-view.ts` `buildMessagesThreadView` viewer presentation (DID/name/avatar) plus peer header (D42 link to `/home/<peer>`), back link, log, empty/error card, composer footer; D43 `composeFocus` marks the `/messages/<did>?compose=1` handoff (`autofocus`/focus hook on `#message-text`) | `messages-view`, `messages-streaming`, `home`; `e2e/12`, `14`, `21`, `messages.spec.ts` screenshots |
| `MessageRow.astro` | `row` (`DirectMessageRowView`), `action` | D39 story-chat bubble row; own-message delete POST (`intent=delete`, `rkey`), idempotent by `rkey` with no `submissionId`; `data-*` optimistic hooks keep row state owned by `messages-mutation.ts` | `messages-view`; `e2e/12`, `messages.spec.ts` screenshots |
| `MessageComposer.astro` | `action`, `value?`, `inputId?`, `autofocus?` | D39 glass send form (`intent=send`, `name=text`, max 1000 graphemes, `Write a message` / `Send message`) plus Slice 5 `submissionId` and `data-*` hooks owned by `messages-mutation.ts`; D43 optional `autofocus` for the `/messages/<did>?compose=1` handoff (focus landing handled on the thread page; no-JS full load uses the attribute) | `messages-view`, `messages-streaming`; `e2e/12`, `21`, `messages.spec.ts` screenshots |
| `mutation-http.ts` | existing mutation POSTs | Slice 5 content-negotiated JSON boundary for `/messages/<peer>` and `/stories` (`src/server/mutation-http.ts`); `messages-mutation.ts` owns thread enhancement |
| `ProfileSettings.astro` | none | `ProfileView` settings (`Sign out` POST `/logout`) | `profile-hub`, `tokens`; `e2e/04` |
| `SettingsFramework.astro` | `view` (`SettingsView`) | #155 `settings-view.ts`: `empty` renders the bare sentence; `ready` renders only validated `SettingsReadySection` links in stable list order with title + summary; reserved metadata never renders; Account card also carries the `leave feedback` mailto prompt (`data-feedback-prompt`) | `settings-view`, `settings` units |
| `SettingsSessions.astro` | `view` (`SessionSettingsView`) | #86 presentation-only created/last-used/expiry UTC active web rows, current mark, other-row revoke forms and required-checkbox sign-out-everywhere form; no raw identifiers or server dependencies | `settings-sessions-view`, `settings/sessions`, `e2e/22` |
| `ProfileHomeCard.astro` | `view` (`HomeView`) | `views/home-view.ts` `buildHomeView` for the viewer's own home; compact banner/headline/status/description preview or default copy, `Edit home` → `/profile/home`, `View` → `/home/<did>` | `home-builder`, `profile-hub`, `home`; `e2e/04`, `16-builder`, `profile.spec.ts` screenshots |
| `HomePage.astro` | `view` (`HomeView`) | `views/home-view.ts` `buildHomeView`; chatmo-theme identity + default state, fixed-order home content, safe `rel="nofollow noopener noreferrer ugc"` links, `/media` images | `home-view`, `home`; `e2e/15-home`, `home.spec.ts` screenshots |
| `HomeEditor.astro` | `view` (`HomeEditorView`), `action?`, `idPrefix?` | `views/home-edit-view.ts` builder state/field errors; words, 6 link rows, banner replace/remove, existing photo keep + alt and 4 new photo slots (jpeg/png/webp, limits shown), Save and separate Reset home form, both native multipart POST with `data-astro-reload` | `home-edit-view`, `home-builder`, `gallery`; `e2e/16-builder`, `home.spec.ts` screenshots |
| `ProfileEditor.astro` + `profile-editor.ts` | `view` (`ProfileEditorView`), `action?`, `idPrefix?` | `views/profile-edit-view.ts` Your profile state/field errors; display name (1–64 characters), bio (256), avatar preview + replace upload (jpeg/png/webp, 2 MB, hint explains automatic resize) + Remove current avatar checkbox, Save profile; native multipart `intent=profile` POST with `data-astro-reload`. `profile-editor.ts` (`registerPageRuntime('profile-editor')`, re-sync on `astro:page-load`) progressively decodes oversized JPEG/PNG/WebP picks (EXIF orientation), center-crops square ≤1024px and iterates WebP/JPEG (or WebP/PNG for alpha) quality/dimensions until ≤2 MB, replaces `input.files` via DataTransfer, shows an aria-live status and disables/blocks submit while resizing; <=2 MB or undecodable files stay untouched for server validation | `profile-edit-view`, `home-builder`, `profile-editor`, `gallery`; `e2e/19-profile-edit`, `home.spec.ts` screenshots |
| `Alert.astro` | `message` | server action error / fixed notice copy | `e2e/01`, `04`, `05` |
| `ErrorScreen.astro` | `statusCode`, `title`, `body`, `ctaLabel`, `ctaHref`, `signedIn`, `wordmarkHref`, `headingId` | 404/500 page props + viewer sign-in flag | `shell`, `view-transitions`, `mobile-polish`; `e2e/03-shell` |
| `SparkleGroup.astro` | `variant` (`wordmark`/`empty`/`cluster`), `tone`, `class`, `framed` | decorative D28 motif; never rendered alone | `profile-hub`; `e2e/03`, `04` |
| `DidBadge.astro` | `did`, `truncate` | literal DID (dev gallery primitive) | `e2e/03`; `tokens` |
| `LegalPage.astro` | `title`, `eyebrow`, `heading`, `lede`, `updated`, `current` (`privacy`/`terms`) | shared public prose shell for `/privacy` and `/terms`: `Base`, wordmark, 4-dot palette switcher, readable measure, footer policy links (`aria-current` on the current page) and the `ContactCard` trigger | `e2e/02-http` |
| `ContactCard.astro` | `buttonClass?` | footer microtext `contact` trigger (`popovertarget="contact-card"`) + native `[popover]` dialog with `leave feedback` mailto prompt (`data-feedback-prompt`), one `creator` role (email `liminal.architect@proton.me` + Bluesky `@chromacollector.bsky.social` from `src/contact.ts`), GitHub private security report link and `liminal-digital` GitHub profile link; no JS | `e2e/02-http` |
| `EmptyState.astro` | `title`, `body`, `ctaLabel`, `ctaHref` | legacy shared primitive (dev gallery; `/profile` has its own card) | `tokens` |

## Flows

Sign in:

```
browser --POST /login--> app --authorize--> member's PDS (consent)
       <--302------ app <--callback(code)-- PDS
app stores the session in SQLite, sets an opaque sid cookie, redirects to /stories
```

The `POST /login` form carries `data-astro-reload` under D41 (the 302 to the
PDS authorize URL is cross-origin), so sign-in is always a full-document
navigation. `POST /logout` likewise reloads to `/?signedout=1`.

Stories (`/stories`): the signed-in viewer's personal space
(`at:space/<did>/space.chatmo.community/self`) is created lazily on first load
(`createCommunitySpace`), their own stories and friends' stories are listed,
and each story's comments load from the commenters' repos inside the owner's
space. D37 streams the shell before those reads resolve: `stories.astro`
computes `StoriesView` in `src/server/views/stories-view.ts` (pure, explicit
`now`, discriminated union with D46 carousel-ordered `slides`), validates the
composer/comment POST once with `parseStoriesPostForm`, flushes Base/top
bar/skeleton/dock/morph reply dock/composer first, and streams the live D46
`StoryCarousel` (or empty/expired/no-mutuals/error state), top-bar count and
profile button in when the promise reads settle. Only a directly requested
`?story=` slide preloads its comments while streaming; other slides render
`commentsLoaded=false` and lazy-fetch `/api/stories/comments` after focus.
Expanding/collapsing the carousel replaces the URL with
`?story=<repo>/<rkey>&carousel=1#story-slide-<slug>` / `/stories` via
`history.replaceState`, while the normal persisted `AppTopBar` stays mounted and
visible underneath the expanded/full carousel card. JS comment replies post through the
enhanced `/stories` JSON boundary with optimistic pending rows, submission-id
retry reuse, draft preservation and rollback alerts; replies come from the
shared morph-dock composer (the inline fallback form was retired with D47).
Story create forms still carry `data-astro-reload` for their full-document
redirects. Under D41 client-side
navigations swap `/stories` through the Base ClientRouter (buffering the
streamed body; old screen stays until it completes), persist the shared dock
across `/stories` ↔ `/messages`, persist the shared `AppTopBar` across
`/stories`, the `/messages` inbox and `/profile`, and restore inner scroll
from the sessionStorage memory. The `/dev/stories` `StoryExpandedCarousel`
reference and `/dev/story-carousel` prototype remain available.

Profile hub (`/profile`): mutual reads (feed, comments, avatars, blobs, friend
list) verify both authority roster halves through `mutual-rules.ts` and
`space.ts`. `/friends` redirects here (D35); signed-out `/profile` redirects
to `/`. The read-only identity header and top-bar profile button read
`getMemberProfile`, which merges the same public/profile sources as the rows.
D42 adds the `Your home` card after the circle grid: it reads `getHome(did,
did)` and `buildHomeView` for a compact preview (banner/headline/status/
description) or default copy, with `Edit home` → `/profile/home` and `View` →
`/home/<did>`; it never blocks the hub if the home read fails. Inviting by handle (resolved through
`com.atproto.identity.resolveHandle`) or DID creates a directed invite in the
thin rendezvous. Accepting claims the invite with a lease, writes only the
invitee's own half (`putMembers` + member record), confirms (abort/rollback on
failure), and the inviter's next signed-in reconciliation applies their own
half and acknowledges the accepted row; `/api/invites/accept` drives the same
flow from the capability landing. Declining/cancelling are rendezvous
transitions; unfriending removes the actor's own half immediately and hides
the counterpart at once, while grace cleanup (`friend_local_state`) removes
the counterpart's stale half only after repeated definitive denial across
24h/two syncs. Accepted-but-never-mutual halves roll back after the invite TTL.
Legacy `friend_invite`/`pending_membership` rows (`legacy-friends.ts`) are
read-only migration input. Friend rows, invite cards, story author rows and
comments enrich their display from the public profile lookup (handle + space
profile display name/avatar, public Bluesky profile fallback; D42) and render
avatars only through
`/avatar/{did}`.

Direct messages (`/messages` inbox and `/messages/[peer]` thread, D39): the
signed-in pages resolve the viewer session like `/stories` and `/profile`
(signed-out redirects to `/`). The inbox calls `listDirectThreads`, filters
through the friends state to verified mutuals with at least one message, sorts
newest last-message first and renders the pure `MessagesInboxView` through the
D46 `MessagesHub` (bare conversation list, expandable conversation search,
compact cards). Full `MessagesThreadView`s for those rows are serialized into
the hub so a click expands the conversation in place: the floating dock morphs
into the `MorphComposer`, sends and own-message deletes post optimistically to
`/messages/[peer]` through the enhanced JSON boundary with rollback alerts and
card preview/time updates, and the old `/messages/[peer]` card link remains the
fallback for mutuals without a thread. The thread route calls
`listDirectThread`/`getMemberProfile`, merges both author outboxes
ascending by `(createdAt, uri)`, groups same-author messages within 10 minutes
into story-chat bubbles and renders `MessagesThreadView`. Native POSTs to
`/messages/[peer]` send (`intent=send`, validated by the D39 payload limits)
or delete the viewer's own record (`intent=delete`, rkey) and redirect back;
the 64 KiB body cap applies through `SMALL_BODY_PATHS` (`/messages` prefix).
A non-mutual or malformed peer renders the error state and never message text.
`/dev/messages` is the deterministic screenshot preview (fixed NOW, real view
models/components, no network); `e2e/12-messages.spec.ts` covers the browser
flow and `e2e/messages.spec.ts` compares the mobile/desktop inbox/thread
baselines rendered on Linux CI. Under D41/D43 the inbox dock persists across
the `/stories` ↔ `/messages` switch as the `<nav class="dock">` pill only
(active tab + centre mode re-synced on `astro:after-swap`/`astro:page-load`;
page-owned popovers sit outside it, and the D41 S2 static `StoryComposer` root
is retired by D43), the inbox top bar is the shared
persisted `AppTopBar` (`transition:persist="topbar"`, profile-button
`aria-current` cleared there and set on `/profile`; threads keep native
`MessagesTopBar` with no persist key), send/delete POSTs
swap the thread inline
(no fragment redirects), and the scroll memory restores `.messages-page` /
`.messages-hub__rail` / `.thread-scroll`. D43 plus D46 add the inbox compose
centre and searchable native recipient popover (page-owned
`[data-dock-popover="compose"]` sibling outside the persisted `<nav
class="dock">`, rows from `buildComposeRecipientsView`: verified mutuals only,
existing threads by recent activity then remaining mutuals by name, each row
`/messages/<did>?compose=1`; `no-mutuals` copy plus `invite friends` link; rows
stream with the inbox view). Clicking a row for an existing conversation opens
that card in place and focuses the morph composer; a mutual with no thread yet
still follows the native compose handoff. The empty-card `new message`
`popovertarget` CTA and the one-shot `?compose=1` handoff on the thread page
(latest scroll + composer focus + `history.replaceState` strip; the view
model ignores the query; non-mutual error unchanged) remain. The centre mode
(`popovertarget`, `aria-label`, `data-centre-mode`) is synced from
`location.pathname` on `astro:after-swap`/`astro:page-load`.

Home page (`/home/<actor>`, D42): the signed-in page resolves a handle through
`com.atproto.identity.resolveHandle` (`SpaceView.resolveActor`) or accepts a
DID, checks the viewer is the owner or a verified mutual via `getFriendsState`
(non-mutual/unknown renders the styled 404 without revealing existence), then
streams `getMemberProfile` + `getHome` (owner-repo read, gated again in
`space.ts`) into the pure `home-view.ts` model and `HomePage` component in the
chatmo theme. Missing/undecodable/empty homes render the default identity
view. Entry links to `/home/<did>` appear only in mutual-only contexts:
`Mutuals` rows (`ProfileCircleLists`), comment authors (`StoriesComments`),
the `/messages/<peer>` thread header (`MessagesThread`) and the expanded
story author label (`StoryCard` `authorHref`; rail cards stay one story
anchor). `/dev/home` is the deterministic screenshot preview (fixed fixture,
local scene art, no network) and `e2e/15-home.spec.ts` covers the browser
flow; `e2e/home.spec.ts` compares the mobile/desktop baselines rendered on
Linux CI.

Home builder and profile editor (`/profile/home`, D42): the signed-in builder
reads `getMemberProfile(did)` / `getProfile(did, did)` for the Your profile
editor defaults and removable-avatar state, and `getHome(did, did)` for the
home editor, rendering `ProfileEditor` + `HomeEditor` from `profile-edit-view.ts`
and `home-edit-view.ts`. Every form posts natively
to `/profile/home` with `data-astro-reload` (D41), `readFormDataWithLimit` and
`HOME_BUILDER_BODY_LIMIT` (the 12 MiB adapter cap; `/profile/home` is exempt
from the `/profile` 64 KiB subpath cap). `intent=profile` parses display name
(required, 1–64 characters), optional bio (256) and avatar intent (undefined
keep the existing avatar blob ref, `null` remove, upload replace) into
`putProfile` and redirects to `/profile`; `intent=save` parses text, up to six
links, banner keep/remove/upload, existing photo keep indexes plus new photo
uploads, and aligned `photosAlt` into `HomeWriteInput`, then calls `putHome` and
redirects to `/profile`; `intent=reset` calls `deleteHome` and redirects to
`/profile`. Field errors, `PayloadError`, `HomeUploadError` and avatar
validation failures map to fixed friendly copy (no raw internals), and the
re-rendered editors keep the typed values. A profile save fans the copy out to
verified friends best-effort and invalidates cached avatar lookups so the
edited identity shows at once on chatmo surfaces (chatmo profile display
name/avatar win over the public Bluesky profile, bio space-only). The `/profile`
hub card previews the same home and links to the builder and view page;
`/dev/home` adds deterministic builder screens with the Your profile section,
`/dev/gallery` renders the `ProfileEditor` and `HomeEditor` specimens, and
`e2e/16-builder.spec.ts` covers the home builder; `e2e/19-profile-edit.spec.ts`
covers the signed-out redirect, validation errors with preserved values,
text-only save keeping the avatar, avatar replace/remove -> fallback and the
edited identity for a mutual across home, circle rows, thread header and
comment authors.

A space action (stories, comments, friends, direct messages):

```
browser --cookie--> app --restore session--> PDS
                        --delegation token--> PDS
                        --space credential--> space host
                        --read/write------> member repos (their PDSes)
       <--HTML----- app renders the view
```

## Growth plan

- `src/server/moderation.ts`: takedown labels and writer removal. The allowlist
  itself lives in `src/server/members.ts` (roster + `space.chatmo.member`
  records, enforced on writes).

Anything that crosses a boundary (a new credential, a new external service, a
new dependency) is a design decision and belongs in `docs/decisions.md` first.
