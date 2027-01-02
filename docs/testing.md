# Testing

Status: current

Every change is checked at the layer that would catch its failure. What to run
before calling a change done - and what never to do (weaken, skip, or delete a
test; hand-generate screenshot baselines) - is in
[CONVENTIONS.md](../CONVENTIONS.md). The dev environment itself is in
[development.md](development.md).

## The layers

Commands run from the repo root. Inside the dev shell they run as written;
outside it, prefix `nix develop -c` (the shell provides Node 24 and pnpm).

| Layer | Files | Command | What it checks |
|---|---|---|---|
> Slice 5 adds replay/conflict/idempotent-delete and fixed JSON status coverage in unit/protocol suites, plus optimistic send/delete and comment behavior plus rollback, timeout, offline and comment-loaded fallback in E2E.

| Unit | `src/**/*.unit.test.ts` (Vitest) | `pnpm test:unit` | Pure logic: payload encode/decode and limits, feed merge/sort, story expiry, story-card grouping/slide+photo+chat anchors/chat-landing URL and compact time labels, story-chat grouping/count/copy helpers, scope config, helpers, AA token/contrast guards (including the D26 scrim/shadow values and D18 desktop chat-bubble AA), the D25/D26 expanded-overlay geometry budget, the D40 main-menu dock/composer popup contract (`stories-dock-composer.unit.test.ts`: two-tab nav with `aria-current` + the `0.25rem` active dot, native camera-chooser popover (`popovertarget`, two `capture`/`accept` file-input rows), no gallery/friends labels or hint copy or link mode, rem/fluid pill geometry on the `1fr auto 1fr` grid, dialog preview/caption/Post/Cancel, D32 id + submit lock, popover-close wiring, progressive-script-only/no-framework, tiny inline script), the D35/D40 profile hub/ProfileButton/retired-`/friends` contract (`profile-hub.unit.test.ts`: top-bar avatar/initials button with the three-sparkle `empty` frame in a 44px hit target, expanded close link kept, no dock on `/profile`, `/profile` read-only identity + friends intents + Settings `Sign out` POST `/logout`, `/friends` 302, invite landing `/profile`, body-cap list, D37 profile component split and Nav removal), the D37 `/profile` view-model union + friends POST parser (`src/server/views/profile-view.unit.test.ts`: identity/friend-row mapping, counts/empty state, alert order, invite/accept/decline/cancel/unfriend parsing), the D42 `/profile/home` builder view model + multipart parser (`src/server/views/home-edit-view.unit.test.ts`: state from home/default, text/link/banner/photos/alt parsing, keep-index order, remove-all, field errors, draft preservation, HomeUploadError/PayloadError friendly copy and no wall-clock reads), the D42 `/profile/home` Your profile view model + parser (`src/server/views/profile-edit-view.unit.test.ts`: merged identity defaults, avatar preview/removable state, display name/bio/avatar keep/remove/replace parsing, field error copy, draft preservation, avatar upload mime/size validation and friendly error mapping) and builder/hub-card contract (`src/components/home-builder.unit.test.ts`: route intents incl. `intent=profile`, `HOME_BUILDER_BODY_LIMIT` exemption, ProfileEditor fields/limits/`data-astro-reload`/progressive resize wiring, HomeEditor fields/limits/`data-astro-reload`, ProfileHomeCard preview and Edit home/View links), the progressive profile-editor avatar resize helpers and script contract (`src/components/profile-editor.unit.test.ts`: oversized JPEG/PNG/WebP detection, EXIF-aware center-crop plan, alpha-preserving WebP/JPEG/PNG output types and filenames, bounded quality/dimension schedule, status copy, mirrored 2 MiB lexicon limit, `registerPageRuntime('profile-editor')`/DataTransfer/canvas/submit-guard wiring), the D39 `/messages` inbox/thread view-model unions + thread POST parser (`src/server/views/messages-view.unit.test.ts`: newest-first inbox rows, mutual filtering, thread grouping, non-mutual error with no rendered messages, send/delete form validation), the D39 streaming shell regression (`src/pages/messages-streaming.unit.test.ts`: shell + skeleton flush before delayed inbox/thread reads), the extracted carousel module (`src/components/story-expanded-carousel.unit.test.ts`: D18 axis-lock/snap/flick math, initial slide/hash/comment-landing resolution, clamped arrow state, documented DOM contract and component import), mobile shell/safe-area contracts, the D37 `/stories` view-model union + POST form parser (`src/server/views/stories-view.unit.test.ts`: every `kind`, explicit `now`, alert order, `?story=`/compose/story-target helpers, comment/story ok/error parsing with D32 ids, 10 MiB cap and image magic bytes) and the streaming shell regression (`src/pages/stories-streaming.unit.test.ts`: AstroContainer streaming flushes Base head/top bar/skeleton/dock before a delayed feed promise resolves, then streams the rail/count/profile), and the touch/hover/selection/reduced-motion plus fluid-formula/breakpoint CSS guards in `src/styles/mobile-polish.unit.test.ts` (D18 photo/sheet/sheet-head touch contract); public handle/profile parsing + merge/fallback + bounded TTL/negative cache + timeout handling (`public-profiles.unit.test.ts`), outbound fetch hardening policy, mocked HTTPS transport and OAuth fetch caps/redirects (`safe-outbound-fetch.unit.test.ts`, `safe-outbound-fetch.transport.unit.test.ts`, `safe-oauth-fetch.unit.test.ts`), OAuth client fetch/DID-resolver wiring (`oauth.unit.test.ts`), login rate limiter buckets/prune/eviction (`login-rate-limit.unit.test.ts`), SQLite startup idle-row pruning and app-session/OAuth stores (`db.unit.test.ts`, `session.unit.test.ts`), session revoke/sign-out-everywhere (`session-management.unit.test.ts`), profile display formatting and shared avatar tint/initial helpers (`profile-display.unit.test.ts`), the deterministic no-avatar placeholder contract, palette tint contrast (all four palettes × four tints ≥ 4.5:1) and shared CSS/consumer guards (`avatar-placeholder.unit.test.ts`), fake-space `getMemberProfile` identity/fallback, D42 home fixture/putHome/deleteHome (`fake-home.unit.test.ts`) and D39 direct outboxes/send/thread/inbox/delete (`fake-social.unit.test.ts`), and the `/avatar/[did]` proxy handler's auth/DID-only scope/magic-byte/size/ETag/304 contract (`avatar-handler.unit.test.ts`), and D32 story submission ids (`story-submission.unit.test.ts`: TID-shaped ids, uniqueness, fake-space replay); D34 mutual-rule contract vectors (`mutual-rules.unit.test.ts` + `fixtures/mutual-rules.json`); D34/#98 rendezvous store state machine, leases, cooldown/limits/TTL/prune (`rendezvous.unit.test.ts`), service-auth JWT verification/DID-doc/replay/negative cases (`service-auth.unit.test.ts`), XRPC and web-session handlers (`rendezvous-xrpc.unit.test.ts`, `rendezvous-web.unit.test.ts`); #99 web-local cleanup observations and legacy read access (`friend-local-state.unit.test.ts`), D41 router-core contracts (`view-transitions.unit.test.ts`: Base `<ClientRouter />` head mount, `prefetch: false` config, `@view-transition` CSS kept, `data-astro-reload` guardrails vs inline message/friend POSTs, Base viewport re-sync on `astro:page-load`, D41 S2 dock persist, D41 S3 shared `AppTopBar` persist/runtime sync; `shell.unit.test.ts`: swap-aware scroll-memory flush/restore assertions; `stories-dock-composer.unit.test.ts`: composer idempotent per-root init/delegation/once globals, inbox `AppTopBar`; `story-expanded-carousel.unit.test.ts`: per-root init, single lifecycle listener, AbortController listener teardown; `profile-hub.unit.test.ts`: AppTopBar wordmark/ProfileButton/persist/variant contracts), and the design manifest checker/reader (`design-manifest.unit.test.ts`: the real 58-entry manifest passes, each failure class fails on temp fixtures, and `/dev/design` baseline serving is allowlisted by the manifest) |
| Protocol | `test/protocol/*.test.ts` | `pnpm test:protocol` | Real space service and PDS behaviour against the in-process `@atproto/dev-env` TestNetwork: records, scopes, membership, blob uploads, list contracts; public DID-document handle + `app.bsky.actor.profile` record + `sync.getBlob` avatar lookup (`public-profiles.test.ts`); D32 own-story replay/concurrent duplicate submission id returns one record; D34 one-sided/missing-half feed+comment hiding, DID member rkey and non-authority member records ignored; #99 D34 rendezvous invitations/accept/decline/cancel, accepted-outgoing inviter sync, open capability secret accept, accepted-never-mutual TTL rollback, unfriend 24h/two-sync grace cleanup (Friends page or story feed), directional cross-invites, legacy accepted/pending-membership/pending-invite migration, own-half repair/dedupe on sync, and accept crash/rollback guard regressions; D39 direct-message outboxes (`space.chatmo.direct`, computed `dm-<hex>` skey): read-only peer listing with writes refused, per-author send/thread/inbox/delete, computed-URI reads with absent or denied outboxes mapped to `SpaceNotFound`, mutual gating, unfriend membership removal/re-friend restore; D42 `space.chatmo.home` owner/mutual read gate, owner-repo-only reads, putHome blob keep/replace/remove and delete idempotence, validation-before-upload, profile copy fan-out best-effort, space-profile-over-public avatar precedence, putProfile avatar keep/remove/replace refs (text-only save keeps the avatar; mutual member identity reads the subject's own space profile) and `resolveActor` handle/DID resolution for `/home/<actor>` |
| Node | `src/server/lexicons.test.ts`, `src/server/payload.test.ts`, `scripts/cf-assets.test.mjs`, `cloudflare/chatmo-assets-worker.test.mjs` | `pnpm test:node` | Lexicon schemas validate and payload limits match `docs/decisions.md`; Cloudflare deploy manifest keys/hashes/sizes/content types, empty/missing `dist/client`, route plan create/update/conflict/no-op/unrelated-untouched, offline dry-run, request/secret-redaction flow and the edge Worker's GET/HEAD headers, 405 and origin fallback |
| Native | `native/test/**/*.test.ts` (Vitest) | `pnpm --dir native test` | Data-layer and contract suites with injected fakes (space host, fetch, clock, secret store): session-scoped space credential cache/renewal, spaces/records/blobs, on-device identity, stories/comments/cleanup, D34 friend halves/verification/grace, invite rendezvous service-auth client, the shared-contract guard (no `src/server/` imports), pure view models per screen (including the D38 slice F profile hub identity/friends/add-friend/invites/settings sign-out), the profile screen/AppController wiring suites over the minimal in-memory fake DOM (`screens-profile.test.ts`) and the D36 hardening contracts; live two-account emulator/S23 runs are manual and recorded in `docs/native.md` |
| End-to-end | `e2e/0*-*.spec.ts`, `e2e/1*-*.spec.ts`, `e2e/2*-*.spec.ts` (Playwright; shared `e2e/helpers.ts`) | `pnpm e2e` | Browser flows against the seeded local PDS fixture inside the private netns (per-flow specs, map below): sign-in, post, story, comment, invite/accept/remove, the accepted-outgoing handshake (inviter syncs own half on next visit) and unfriend grace/hide, centered rail first card, expanded carousel selected slide and clamped next/prev, the desktop expanded story-chat panel (unchanged shadow-less card placement at bottom-right, inner `.chat-scroll`, `story chat` header/count, 10-minute grouping bubbles, desktop AA 6.76:1, empty room) and carousel scroll-focus/fullscreen behaviour, the D18 mobile expanded photo detent + 72% chat sheet at 390×844 with floating close, compact time pill, chat handle, floating bar, axis-lock/threshold/flick/touch gestures, closed-sheet inert/tab skip, focus/Escape flow, no-haptics and reduced-motion snap, comment-post landing at the newest message, empty/own-story chat, a responsive matrix (390×844, 375×667, 360×640, 320×568, 844×390 landscape, 412×732 and 390×500 keyboard-short) and no document scroll, the locked app shell/inner scrolls on `/`, `/stories` (rail, empty/no-mutuals, expired, composer, expanded), `/profile` (formerly `/friends`), 404 and 500 across the same sizes (document/body scrollHeight, root/body/shell overscroll none, shell height, approved 390×844 geometry, continuous formula/aspect scaling), the computed touch/selection/reduced-motion contract, D35 top-bar profile button (Alice avatar and Dave initials-chip fallback, 44px hit target, 3-sparkle frame vs 2-sparkle wordmark, expanded close link, lands on `/profile`), `/profile` read-only identity (name/@handle/short DID, avatar/initials, no editor), Settings `Sign out`, `/friends` 302 → `/profile`, signed-out `/profile` → `/`, invite landing `#continue` → `/profile`, invite landing `/profile`, friends states/long-list overflow and desktop geometry (no dock on `/profile` since D40); `@handle` + proxied `/avatar/<did>` rendering on friend/invite rows, story authors and comments with initials fallback; plus HTTP checks for redirects/auth origin, headers, body caps, media and avatar proxy auth/validation/ETag/304; D32 composer submit lock (busy/disabled, repeated submit prevented), submission id preserved after validation error, and concurrent duplicate POSTs with one submission id creating one story; D40 stories main-menu dock: `stories`/`messages` tabs with `aria-current`, the 248×64 rem/fluid pill, native camera chooser popover (`take a photo` with `capture="environment"` + `choose from gallery`, both JPEG/PNG/WebP file inputs feeding the composer form), no friends/gallery labels or hint copy, popup preview/caption/Post/Cancel after a capture/pick, validation error staying in the open popup with the preserved submission id, desktop fine-pointer chooser rows opening the popup with the normal file selector + Escape close, the `/stories?compose=1` popup form state, and locked-shell/no-document-scroll in the popup states; the D40 `/messages` inbox dock (messages tab active) and no dock on `/messages/<peer>` threads; D39 direct messages at `/messages` and `/messages/[peer]` (seeded Alice-Bob thread, send/reply, delete own message, non-mutual denial incl. direct POST, empty/no-mutuals states, profile `Message` link, unfriend hiding both sides) and the deterministic `/dev/messages` preview frames; the D41 router core on the real app pages (ClientRouter swaps without full reload via window marker, back/forward, Base viewport re-sync, composer/carousel re-init after swap, `data-astro-reload` full-document login/logout forms) and inner-scroll memory across reload/navigation (D41 S0); the D41 S2 persistent dock (marked `.story-dock` node identity across `/stories` ↔ `/messages`, active-tab `aria-current` sync on swaps/back/forward, an open chooser closed by navigation, and the persisted chooser feeding the `/messages` inbox composer with posting staying full-document); D43 compose-message (only `<nav class="dock">` persists, centre mode/popovertarget sync, page-owned recipient popover rows to `/messages/<did>?compose=1`, empty-card `new message`, thread compose landing at latest with composer focus/marker strip/scroll-memory override, non-mutual marker ignored, reduced-motion clean; `e2e/21-compose-message.spec.ts`); the D41 S3 persistent top bar (marked `.app-topbar` node identity across `/stories` → `/messages` → `/profile` → `/stories`, profile-button `aria-current` + metric class sync on swaps/back/forward, native expanded-story and `/messages/<peer>` thread bars with no stale persisted top bar, and returning restoring the bar); the D41 S4 nav polish (`#main` `aria-busy` pending state during buffered client navigations cleared on swap, focus landing on the new content after non-persisted swaps while persisted dock/top-bar controls keep focus, the route announcer reading distinct per-page titles, reduced-motion swaps; `e2e/20-nav-polish.spec.ts`); D42 home page `/home/<actor>` (mutual handle + DID views, no-home default identity view, non-mutual/unknown 404, signed-out redirect, entry links from friends rows/comments/thread header) and the `/profile/home` builder + `/profile` Your home card (`e2e/16-builder.spec.ts`: signed-out redirect, hub card links, text-only save, banner/photo uploads, keep/remove with alt, unsafe-link/non-image/oversize validation errors with typed values preserved, reset to the default identity view) and profile editing in the builder (`e2e/19-profile-edit.spec.ts`: signed-out redirect, Your profile fields/limits/preview, validation errors for empty display name/over-long bio/non-image/oversize avatar preserving typed values, text-only save, avatar upload/replace and remove -> initials fallback, text-only save keeping the uploaded avatar, and the edited identity for a mutual on `/home/<did>`, circle rows, thread header and comment authors); web session management at `/settings/sessions` (two-context list, revoke another session, sign out everywhere; `e2e/22-session-settings.spec.ts`) |
| Screenshots | `e2e/stories.spec.ts`, `e2e/messages.spec.ts`, `e2e/profile.spec.ts`, `e2e/home.spec.ts`, `e2e/landing.spec.ts`, `e2e/errors.spec.ts` | CI only | 20 stories states from `/dev/stories` (mobile rail, mobile composer popup, mobile camera chooser, mobile expanded photo detent and chat sheet, and empty at 390×844; desktop carousel, desktop composer popup, desktop camera chooser and expanded story-chat panel at 1440×900; light + dark), 16 direct-message states from `/dev/messages` (mobile inbox, compose recipient popover, inbox empty and compose no-mutuals popover, thread at 390×844; desktop inbox, compose recipient popover, thread at 1440×900; light + dark), 8 profile-hub states from `/dev/profile` (mobile/desktop populated and empty circle at 390×844 and 1440×900; light + dark; the D42 Your home card changes all four profile pairs), 10 home-page states from `/dev/home` (mobile with content and no-home at 390×844, desktop with content at 1440×900,  plus mobile/desktop builder at 390×844 and 1440×900; light + dark; D42 S5 adds the Your profile section to the two builder baselines), 4 landing states from `/dev/landing` (mobile and desktop at 390×844 and 1440×900; light + dark) and 8 error-screen states from `/dev/errors` (404/500 at 390×844 and 1440×900; light + dark), against the committed baselines in `e2e/__screenshots__/`; the D35 profile button (#101) changes the normal top bar in `stories-mobile-rail-{light,dark}`, `stories-mobile-empty-{light,dark}` and `stories-desktop-carousel-{light,dark}`; basenames are `stories-{mobile-rail,mobile-composer,mobile-chooser,mobile-expanded,mobile-expanded-chat,mobile-empty,desktop-carousel,desktop-composer,desktop-chooser,desktop-expanded}-{light,dark}.png`, `messages-mobile-{inbox,compose,inbox-empty,compose-no-mutuals,thread}-{light,dark}.png`, `messages-desktop-{inbox,compose,thread}-{light,dark}.png`, `profile-{mobile,desktop}-{populated,empty}-{light,dark}.png`, `home-{mobile-home,mobile-no-home,desktop-home,mobile-builder,desktop-builder}-{light,dark}.png`, `landing-{mobile,desktop}-{light,dark}.png` and `errors-{mobile,desktop}-{404,500}-{light,dark}.png` |
| Live | `scripts/live-check.mjs` | `pnpm live:check` (on demand, never CI) | A chosen live origin or local production build: public metadata/JWKS/headers/redirects/404/413 checks, then read-only signed-in pages with saved `storageState` files and, with `--mutating`, the two-account story/media/mutual/comment/unfriend flow; see [development.md](development.md#test-harness-fixture-tier-and-live-tier) |

## Web responsiveness measurement

`pnpm perf:web --mode fake|local|live --samples 3` is an on-demand, read-only
performance harness; it is deliberately not part of default CI and has no
timing assertion. Fake mode uses the existing six-mutual/one-thread fixture and
is not PDS evidence. Local mode owns a freshly seeded in-memory PDS and runs the
three browser/BFF/PDS state axes inside `scripts/dev-netns.sh`; the CLI sample
count is repeated within each state, and p50/p95 aggregate only that state.
Live mode uses
saved account A state, performs GETs/navigation only, and cleanly reports
`SKIP` if `CHATMO_LIVE_STATE_A` is absent. Each local run sends one isolated
Alice-to-Bob message after the read matrix; the fixed fake viewer is Bob, so its
equivalent mutation is Bob-to-Alice. This is an explicit fixture limitation, not
a change to fake-space. POST, redirect
and reread are attributed without accumulating messages.

The ignored `test-results/perf/` run contains sanitized JSON, a compact Markdown
report and local-mode NDJSON server traces. Reports carry route shapes, fixture
labels, browser version, process/cache state, raw samples and nearest-rank
p50/p95. They omit identities, handles, cookies, OAuth state, payloads, tokens,
storage-state paths and hostnames. Browser samples keep click/acknowledgement,
Astro lifecycle, document, FCP (hard navigation only), content-ready and asset
measurements separate. The dev-only trace uses request correlation and flushes
after streamed response completion; no trace endpoint exists and production
builds do not execute it.

Use this command sequence for a manual run:

```sh
nix develop -c pnpm perf:web --mode fake --samples 3
nix develop -c pnpm perf:web --mode local --samples 3
nix develop -c pnpm perf:web --mode live --samples 3
```

`pnpm test` runs unit + protocol + node together. Screenshot baselines are
generated on Linux CI and committed from a CI artifact; local runs skip them
(`pnpm e2e` still runs the per-flow specs), and baselines are
never generated or updated locally. When a screenshot changes, the
`screenshots` job fails with the actual images: download the
`playwright-screenshot-results` artifact, review the diff, and commit the
intended `e2e/__screenshots__/*.png` files; the next run compares against
them. The existing `stories-*` and
`messages-*` baselines (the 16 messages
baselines are `messages-mobile-{inbox,compose,inbox-empty,compose-no-mutuals,thread}-{light,dark}.png`
and `messages-desktop-{inbox,compose,thread}-{light,dark}.png`) are committed and compared
by every CI `screenshots` run. The new profile, home, landing, error-screen and
composer-popup baselines are generated by the same job from `/dev/profile`,
`/dev/home`, `/dev/landing`, `/dev/errors` and `/dev/stories`; commit them from the `playwright-screenshot-results` artifact after the first integrated run. CI
does the mkcert certificate and user-namespace setup for `pnpm e2e` that
[development.md](development.md) describes for the local machine.

Every baseline is listed in [design/manifest.json](../design/manifest.json)
with its surface, `route`/`screen` key, viewport, theme, spec anchor and e2e
test; `pnpm design:check` (the CI `check` job) keeps the manifest, preview
screens, docs anchors, tests and tokens in sync, and `/dev/design` renders the
contact sheet (see [development.md](development.md#live-design-previews)).

The mobile-native responsive matrix is covered in the fixture tier:
`src/styles/mobile-polish.unit.test.ts` guards the touch/hover/selection/
pressed/reduced-motion CSS contract, keyboard hints, fluid formulas and the
media/container allowlist, while `e2e/03-shell.spec.ts`,
`e2e/04-profile.spec.ts`, `e2e/07-stories-expanded-mobile.spec.ts` and
`e2e/09-stories-rail.spec.ts` check every route at
390×844, 375×667, 360×640, 320×568, 844×390 landscape and 1440×900 desktop,
plus the D18 mobile expanded geometry/gesture/landing matrix (including
390×500 short and 412×732).
Real-device iPhone/Android checks (pull-to-refresh, keyboard layering, real
touch swipes, `visualViewport` panning, and the D35 native camera/photo-library
sheets — Playwright cannot open them; iOS capture may deliver HEIC, unverified)
remain a manual follow-up; see
[plan/2026-12-24-mobile-polish-verification.md](../plan/2026-12-24-mobile-polish-verification.md)
and
[plan/2026-12-24-expanded-story-redesign.md](../plan/2026-12-24-expanded-story-redesign.md).

## Route to test map

Where a route's behavior is pinned. Unit files live under `src/server/` or
`src/components/` unless shown with a directory; browser flows are the
per-flow specs described below.

| Route | Page / handler | Unit / protocol coverage | E2E / screenshots |
|---|---|---|---|
| `/_astro/*`, `/fonts/*`, `/icons/*`, `/login/*`, `/og.png` (Cloudflare edge) | `cloudflare/chatmo-assets-worker.mjs`, `scripts/cf-assets.mjs` | `chatmo-assets-worker.test.mjs`, `cf-assets.test.mjs` | CI `check` (`pnpm build`, `node --check`) and `test` (`pnpm test:node`); deploy preflight `node scripts/cf-assets.mjs --dry-run` |
| `/` | `src/pages/index.astro` (`LoginLanding`) | `login`, `oauth-binding`, `sign-in-messages`, `shell`, `social-meta`, `icons`, `view-transitions`, `mobile-polish` | `e2e/01-auth`, `e2e/03-shell`, `e2e/04-profile`; `e2e/landing.spec.ts` screenshots via `/dev/landing` |
| `POST /login` | `src/pages/login.ts` | `login`, `login-rate-limit`, `oauth-binding`, `request-limits` | `e2e/01-auth`, `e2e/02-http` |
| `POST /logout` | `src/pages/logout.ts` | `session` | `e2e/01-auth`, `e2e/02-http` |
| `GET /oauth/callback` | `src/pages/oauth/callback.ts` | `oauth-binding`, `auth-errors`, `oauth`, `safe-oauth-fetch`, `safe-outbound-fetch` | `e2e/01-auth` |
| `GET /stories` (POST composer/comment) | `src/pages/stories.astro` | `views/stories-view`, `pages/stories-streaming`, `stories-shell`, `stories-dock-composer`, `story-carousel`, `story-expanded-carousel`, `story-cards`, `story-chat` | `e2e/05`, `06`, `07`, `09`, `10`, `11`; `stories.spec.ts` screenshots via `/dev/stories` |
| `GET/POST /profile` | `src/pages/profile.astro` | `views/profile-view`, `views/home-view` (hub card), `profile-hub`, `profile-hub-tabs`, `profile-shell`, `home-builder` | `e2e/04-profile`, `e2e/11-friends-handshake`; `e2e/profile.spec.ts` screenshots via `/dev/profile` |
| `GET/POST /profile/home` | `src/pages/profile/home.astro` | `views/profile-edit-view` (Your profile editor + `intent=profile`), `views/home-edit-view`, `home-builder`, `profile-editor` (progressive avatar resize runtime), `request-limits` (`HOME_BUILDER_BODY_LIMIT` exemption) | `e2e/16-builder`, `e2e/19-profile-edit`; `e2e/home.spec.ts` builder screenshots via `/dev/home?screen=builder-*` |
| `GET /settings` | `src/pages/settings.astro` | `settings`, `views/settings-view` | `e2e/02-http` (413 body cap) |
| `GET/POST /settings/sessions` | `src/pages/settings/sessions.astro` | `settings/sessions`, `views/settings-sessions-view`, `session`, `session-management`, `request-limits` | `e2e/22-session-settings`, `e2e/02-http` (413 body cap) |
| `GET /messages` | `src/pages/messages/index.astro` | `views/messages-view` (incl. `buildComposeRecipientsView`), `pages/messages-streaming`, `messages-shell`, `messages-hub`, `compose-recipient-search`, `stories-dock-composer`, `view-transitions`, `request-limits`, `fake-social` (D39 direct outboxes/inbox) | `e2e/12-messages`, `e2e/17-persist-dock`, `e2e/21-compose-message`; `e2e/messages.spec.ts` screenshots via `/dev/messages` |
| `GET/POST /messages/[peer]` | `src/pages/messages/[peer].astro` | `views/messages-view`, `pages/messages-streaming`, `scroll-memory`, `stories-dock-composer`, `request-limits` | `e2e/12-messages`, `e2e/21-compose-message`; `e2e/messages.spec.ts` screenshots via `/dev/messages` |
| `GET /home/[actor]` | `src/pages/home/[actor].astro` | `views/home-view`, `home`, `fake-home` (`resolveActor`), `fake-social` | `e2e/15-home`; `e2e/home.spec.ts` screenshots via `/dev/home` |
| `GET /friends` | `src/pages/friends.astro` | `profile-hub` (302 to `/profile`) | `e2e/04-profile` |
| `GET /invite/[id]` | `src/pages/invite/[id].astro` | `rendezvous-web` | `e2e/04-profile` |
| `/api/invites/[action]` | `src/pages/api/invites/[action].ts` | `rendezvous-web` | `e2e/04-profile`, `e2e/11-friends-handshake` |
| `POST /api/invites/accept` | `src/pages/api/invites/accept.ts` | `rendezvous-web`, `test/protocol/*` | `e2e/04-profile`, `e2e/11-friends-handshake` |
| `/xrpc/[nsid]` | `src/pages/xrpc/[nsid].ts` | `rendezvous-xrpc`, `service-auth`, `test/protocol/*` | protocol tier only (no browser flow) |
| `GET /api/stories/comments` | `src/pages/api/stories/comments.ts` | `pages/stories-streaming` (comments JSON contract) | unit only (no dedicated browser flow) |
| `GET /client-metadata.json` | `src/pages/client-metadata.json.ts` | `config` | `scripts/live-check.mjs` |
| `GET /jwks.json` | `src/pages/jwks.json.ts` | `config` | `scripts/live-check.mjs` |
| `GET /native/client-metadata.json` | `src/middleware.ts` + `src/server/native-metadata.ts` | `native-metadata` | `scripts/live-check.mjs` |
| `GET /native/callback` | `src/pages/native/callback.astro` | `native-callback`, `native-metadata` | `scripts/live-check.mjs` |
| `GET /avatar/[did]` | `src/pages/avatar/[did].ts` | `avatar-handler`, `blob`, `public-profiles`, `safe-outbound-fetch` | `e2e/02-http`, `e2e/04-profile`, `e2e/05-stories-flow` |
| `GET /media/[repo]/[cid]` | `src/pages/media/[repo]/[cid].ts` | `media-handler`, `blob` | `e2e/01-auth`, `e2e/02-http`, `e2e/11-friends-handshake` |
| `/.well-known/did.json`, `/.well-known/assetlinks.json`, `/.well-known/security.txt` | `src/middleware.ts` + `src/server/well-known.ts`, `assetlinks.ts` | `well-known`, `assetlinks` | `scripts/live-check.mjs` |
| `/privacy`, `/terms` | `src/pages/privacy.astro`, `src/pages/terms.astro` + `src/components/LegalPage.astro`, `ContactCard.astro` | — | `e2e/02-http` (signed-out load, baseline headers, footer nav, landing and settings links, contact card trigger/popover + creator email/Bluesky contacts, feedback prompts on `/settings` and `/profile?tab=settings`) | public prose pages linked from `/` and `/settings` |
| 404 / 500 | `src/pages/404.astro`, `src/pages/500.astro` | `shell`, `view-transitions`, `mobile-polish` | `e2e/03-shell`; `e2e/errors.spec.ts` screenshots via `/dev/errors` |
| `/dev` | `src/pages/dev/index.astro` | `dev-gate` | dev only (preview index) |
| `/dev/design` | `src/pages/dev/design.astro` | `design-manifest`, `dev-gate` | dev only (contact sheet over `design/manifest.json`) |
| `/dev/design-baseline/[name]` | `src/pages/dev/design-baseline/[name].ts` | `design-manifest`, `dev-gate` | dev only (manifest-allowlisted baseline PNGs read from `e2e/__screenshots__`) |
| `/dev/gallery` | `src/pages/dev/gallery.astro` | `gallery`, `dev-gate`, `profile-hub` | `e2e/03-shell` |
| `/dev/stories` | `src/pages/dev/stories.astro` | `dev-gate`, `stories-rail` | legacy D45 reference; `e2e/stories.spec.ts` screenshots, `e2e/07`, `e2e/08` |
| `/dev/story-carousel` | `src/pages/dev/story-carousel.astro` | `dev-gate`, `stories-shell`, `story-carousel` | D46 story prototype: no direct e2e or committed screenshots (`pnpm design:snap` preview target); shared `StoriesShell`/`StoryCarousel` runtime covered by `e2e/09`, `e2e/10` via live `/stories` |
| `/dev/messages` | `src/pages/dev/messages.astro` | `dev-gate`, `views/messages-view` | legacy D45 reference; `e2e/messages.spec.ts` screenshots |
| `/dev/messages-prototype` | `src/pages/dev/messages-prototype.astro` | `dev-gate`, `messages-shell`, `messages-hub`, `compose-recipient-search` | D46 messages prototype: no direct e2e or committed screenshots (`pnpm design:snap` preview target); shared `MessagesShell`/`MessagesHub` runtime covered by `e2e/12`, `e2e/17`, `e2e/21` via live `/messages` (`e2e/12`'s `/dev/messages` checks use the legacy route) |
| `/dev/profile` | `src/pages/dev/profile.astro` | `dev-gate`, `views/profile-view`, `views/home-view` (D42 hub card) | legacy D45 reference; `e2e/profile.spec.ts` screenshots |
| `/dev/profile-prototype` | `src/pages/dev/profile-prototype.astro` | `dev-gate`, `profile-shell`, `profile-hub`, `profile-hub-tabs`, `views/profile-view`, `views/home-view`, `views/settings-view` | D46 profile prototype: no direct e2e or committed screenshots (`pnpm design:snap` preview target); shared `ProfileScreen`/`ProfileHub` runtime covered by `e2e/04` and `e2e/11` via live `/profile` |
| `/dev/home` | `src/pages/dev/home.astro` | `dev-gate`, `views/home-view`, `views/home-edit-view`, `views/profile-edit-view`, `home`, `home-builder`, `gallery` | `e2e/home.spec.ts` screenshots |
| `/dev/landing` | `src/pages/dev/landing.astro` | `dev-gate` | `e2e/landing.spec.ts` screenshots |
| `/dev/errors` | `src/pages/dev/errors.astro` | `dev-gate` | `e2e/errors.spec.ts` screenshots |
| `/dev/create-space` | `src/pages/dev/create-space.ts` | `dev-gate` | dev only |

## Where CI runs them

`.github/workflows/ci.yml` runs on every push to main and every pull request:

| Job | Runs |
|---|---|
| `check` | `pnpm check` (the Astro typecheck), `pnpm design:check` (design manifest, baselines, preview screens, spec anchors, tests and tokens) |
| `test` | `pnpm test:unit`, `pnpm test:protocol`, `pnpm test:node` |
| `native` | `pnpm --dir native install --frozen-lockfile`, `pnpm --dir native test`, `pnpm --dir native build` |
| `e2e` | `pnpm e2e` over the per-flow specs `e2e/01-auth.spec.ts` … `e2e/22-session-settings.spec.ts` (not the screenshot specs) |
| `screenshots` | `pnpm e2e e2e/stories.spec.ts e2e/messages.spec.ts e2e/profile.spec.ts e2e/home.spec.ts e2e/landing.spec.ts e2e/errors.spec.ts` |

Security scanning (CodeQL) belongs to the Security policy in
[security.md](security.md), not this workflow.

## E2E flow specs

`e2e/stories.spec.ts`, `e2e/messages.spec.ts`, `e2e/profile.spec.ts`,
`e2e/home.spec.ts`, `e2e/landing.spec.ts` and `e2e/errors.spec.ts` hold the
screenshot baselines;
the browser flows are split per flow and share `e2e/helpers.ts`
(sign-in/out, fixture members, story composer, geometry and raw-HTTPS helpers).
The specs run in filename order with
`workers: 1` against one seeded fixture whose app state persists across files,
so the numeric prefixes are part of the flow order (see the header in
`e2e/helpers.ts`). Because `/stories` streams its shell first (D37), specs that
count or measure streamed rail/expanded DOM wait for the streamed element
(e.g. `expect(slides.first()).toBeVisible()` in
`e2e/10-stories-carousel.spec.ts`) before counting; shell-locked assertions
still check the first response.

| Spec | Routes / flows |
|---|---|
| `e2e/01-auth.spec.ts` | `/`, signed-out `/stories`/`/profile`/`/friends` redirects, session cookies, fixed sign-in markers, `/oauth/callback` browser binding, `/logout` replay |
| `e2e/02-http.spec.ts` | `/login`, `/logout`, `/profile` body cap; security headers/caching on `/`, 404 and signed-in pages; `/media/<did>/<cid>` and `/avatar/<did>` auth/validation/ETag/304 |
| `e2e/03-shell.spec.ts` | locked app shell and viewport tracking on `/`, `/stories`, `/profile`, 404 and `/500`; touch/selection/reduced-motion contract; styled 404; sparkle groups incl. `/dev/stories` |
| `e2e/04-profile.spec.ts` | `/profile` hub identity and friends states/geometry; D35 profile button and `/friends` 302; `/invite/<code>` landing; friend-action validation copy |
| `e2e/05-stories-flow.spec.ts` | `/stories` mutuals feed, Dave's no-mutuals empty state, image-content upload validation, D32 submit lock/idempotent retry, own-story posting, mutual comments |
| `e2e/06-stories-dock.spec.ts` | `/stories` D40 main-menu dock on mobile touch and desktop: tab bar, camera chooser popover, composer popup preview/caption/cancel and `?compose=1` form state |
| `e2e/07-stories-expanded-mobile.spec.ts` | `/stories?story=…` D18 mobile photo detent and chat sheet, gestures, inert/focus, responsive matrix, comment-post landing; `/dev/stories` mobile previews |
| `e2e/08-stories-expanded-desktop.spec.ts` | `/dev/stories?screen=desktop-expanded*` desktop chat-panel geometry, grouping, AA contrast and empty room |
| `e2e/09-stories-rail.spec.ts` | `/stories` rail centering/continuous scaling and locked empty/expired/composer states |
| `e2e/10-stories-carousel.spec.ts` | `/stories?story=…` carousel selected slide and clamped next/prev; desktop scroll-focus track and near-fullscreen expand |
| `e2e/11-friends-handshake.spec.ts` | `/profile` invite-by-handle, accepted-outgoing handshake, mutual stories/comments, unfriend and grace-period hide |
| `e2e/12-messages.spec.ts` | `/messages` inbox and `/messages/[peer]` thread: seeded Alice-Bob thread, send/reply, delete own message, non-mutual denial (direct POST refused), empty/no-mutuals states, D43 compose centre/recipient popover (popover → thread focus/marker strip, empty-card `new message` CTA, no-mutuals popover, non-mutual `?compose=1` ignored), profile `Message` link, unfriend hiding the thread on both sides, and the `/dev/messages` deterministic preview frames (incl. the D43 compose/empty/no-mutuals screens) |
| `e2e/13-scroll-memory.spec.ts` | D41 S0 inner-scroll memory: thread/`.page`/rail offsets saved in `sessionStorage` by `pathname+search` and restored across reload, revisit and back/forward (fresh tabs start at top) |
| `e2e/14-router.spec.ts` | D41 S1 router core: client swaps between app pages without a full reload (window marker survives `stories` ↔ `messages`), back/forward, Base `--app-height` re-sync after swap, composer/carousel re-init on `astro:page-load` (dock trigger feeds the new popup; expanded carousel enhanced), `data-astro-reload` full-document login/logout and story/comment/guardrail attributes with inline message forms |
| `e2e/15-home.spec.ts` | `/home/[actor]` (D42): signed-out redirect, mutual handle + DID views with banner/photos/links, no-home default identity view, non-mutual/unknown 404, owner view, and entry links from friends rows, comment authors and the thread header |
| `e2e/16-builder.spec.ts` | `/profile/home` + `/profile` Your home card (D42): signed-out redirect, card preview and Edit home/View links, text-only save, banner + photo uploads, keep/remove a photo with alt, validation errors (unsafe link URL, non-image and oversize uploads) preserving typed values, and Reset home back to the default identity view |
| `e2e/17-persist-dock.spec.ts` | D41 S2/D43 persistent nav dock: only the `<nav class="dock">` pill keeps its DOM identity across `/stories` ↔ `/messages` swaps (marked node + window marker survive; back/forward keeps it), active-tab `aria-current` and centre mode (`popovertarget`, `aria-label`, `data-centre-mode` camera/compose) re-synced from the URL, page-owned `[data-dock-popover]` siblings replaced (camera chooser closed by navigation, compose popover fresh), and the `/messages` inbox carrying no static StoryComposer/camera chooser (posting stays on `/stories` via the restored chooser → popup flow) |
| `e2e/18-persist-topbar.spec.ts` | D41 S3 persistent shared top bar: the `.app-topbar` node identity across `/stories` → `/messages` → `/profile` → `/stories` (marked node + window marker; per-page metric classes and aria-current synced from the URL, page-owned active row only on `/stories`), aria-current correct on each page and after back/forward, swaps to the expanded story close-link bar and a `/messages/<peer>` thread showing their native top bars (no shared/stale profile button or persist key), and returning restoring the persisted bar |
| `e2e/19-profile-edit.spec.ts` | `/profile/home` Your profile editor (D42 S5): signed-out redirect, profile builder section/preview/limits, validation errors (empty display name, over-long bio, non-image and undecodable oversize avatar) preserving typed values, normal under-2 MB upload staying byte-for-byte untouched, a valid >2 MiB PNG auto-resized in the browser to <=2 MB then saved and proxied, text-only save keeping the avatar, avatar replace/remove -> initials fallback, and the edited identity shown to a mutual on `/home/<did>`, `/profile` circle rows, the `/messages/<peer>` thread header and comment authors |
| `e2e/20-nav-polish.spec.ts` | D41 S4 polish: `#main[aria-busy="true"]` while a delayed (`page.route`) client navigation buffers and cleared after the swap (including a superseded navigation), keyboard focus landing on the new `#main` (`tabindex="-1"`, preventScroll, no visible ring) after a non-persisted swap vs focus staying on the persisted dock tab, `.astro-route-announcer` reading the new distinct per-page titles (`chatmo — messages` inbox vs `chatmo — chat with <peer>` thread), a `reducedMotion: 'reduce'` context swapping cleanly |
| `e2e/21-compose-message.spec.ts` | D43 compose-message: `<nav class="dock">` identity vs replaced page-owned compose popover across swaps/back-forward, centre mode sync (camera ↔ compose), popover freshness after a mutual state change (no-mutuals copy), `?compose=1` from the empty-card CTA / recipient row opens the thread at latest over scroll memory with `#message-text` focused and only `compose` stripped without a history entry, empty-thread landing, non-mutual/malformed peers ignoring the marker, reduced-motion swap clean |
| `e2e/22-session-settings.spec.ts` | `/settings/sessions`: two-context active-session list, revoke another session, and sign-out-everywhere removal of rows and shared web OAuth grant |

## Property tests

Property suites use the `fast-check` dev-dependency and run inside the unit
suite: files named `src/server/*.properties.unit.test.ts` match the unit glob
(`src/**/*.unit.test.ts`), so `pnpm test:unit` picks them up. The first
examples are `payload.properties.unit.test.ts` and
`list.properties.unit.test.ts`. Run one focused:

```sh
nix develop -c pnpm exec vitest run src/server/payload.properties.unit.test.ts
```

When a property fails, fast-check prints the failing seed and the shrunk
counterexample. Reproduce with that seed, then pin the counterexample as a tiny
deterministic regression test.

Keep suites fast (~1s each): bounded runs, small finite pools, one law per
test, and no wall-clock, locale, timezone or network assumptions. Where
practical, pin documented contract values with a reference oracle that computes
them independently. Never weaken or skip a test to make it pass.

If a property finds a production bug, shrink it and report/block for a decision
instead of fixing production in the same change.

## Capability invite links

`TMPDIR=/tmp pnpm e2e e2e/04-profile.spec.ts` covers profile link creation, clipboard display, signed-out link acceptance, mutual reconciliation, and rejection after reuse. Profile unit suites cover open-link view mapping and 429/create response handling.
