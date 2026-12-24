# 2026-12-24 - expanded story redesign #91 (D18)

Status: working note for issue #91, the D18 expanded story photo view, story
chat sheet and chat-room presentation. Design source (read-only):
`/srv/buddy/codebuddy/repositories/yapchat-design/design/exports/html/mobile-native/README.md`
§10 (`expanded.html`, `mobile.css`, `mobile.js`, screenshots), owner-approved
2026-12-24; recorded in `docs/decisions.md` D31. Supersedes D17's mobile
expanded scrollport/sticky bar; keeps D9 rail paging, D25/D27 desktop geometry
and D28 sparkles; #90 own-story comments and #76 handle/avatar rows stay
compatible.

## What changed

- **`src/server/story-cards.ts`:** `timeLeftLabel` shares compact copy
  (`3h`, `1h`, `<1h`, `expired`) across rail/expanded; adds
  `storyPhotoAnchorId`, `storyChatAnchorId` and `storyChatExpandedHref`
  (`/stories?story=<story>&carousel=1#story-chat-<slug>`).
- **`src/server/story-chat.ts` (new):** deterministic comment order,
  10-minute same-author grouping (`groupStart`/`continuation`), counts
  (`0/1/N messages`), handle label/aria, relative `<time>` labels and the
  shared #76 profile display (displayName → `@handle` → short DID, secondary
  `@handle` when a display name is shown), copy constants.
- **`src/components/StoriesComments.astro` (shared chat room):** mobile 72%
  bottom sheet (`height: 72%`, 26px top corners, `elevation.sheet`) with drag
  header `.sheet-head` (`story chat` + count + 44px collapse), `.chat-scroll`
  as the only scrolling region (`tabindex="0"`, `aria-label="Messages"`,
  106px bottom padding clearing the floating bar), bubble rows with 10-minute
  same-author grouping, relative times, empty copy and load-error Alert.
  Desktop `overlay` variant is the unchanged 320×220 bottom-right panel, same
  header/list/grouping/bubbles. Real avatar via the #76 `/avatar/<did>`
  proxy when `author.avatar` is present, else pastel initial chip; profile
  displayName → `@handle` → shortened DID plus secondary `@handle` when known
  (no invented handle). No typing/presence row is rendered.
- **`StoryExpandedDesktop.astro`:** mobile D18 photo detent (absolute inset
  8px + safe insets, 26px radius, 32% scrim, `draggable="false"` photo),
  floating `.photo-close` 44×44 at (332,14), top-left compact `.time-pill`,
  author row bottom 154px, `.chat-handle`, floating 350×64 bar at (20,750)
  and 72% chat sheet; desktop overlay geometry/panel/bar untouched. Adds
  detent/gesture vars (`--photo-inset`, `--sheet-height`, `--comment-bar-h`,
  `--comment-bar-bottom`, `--chat-handle-h`, `--sheet-progress`) and
  `data-detent`/`data-dragging`.
- **`StoryExpandedCarousel.astro`:** per-slide photo/chat anchor ids,
  `closeHref`/`initialDetent` props, one inline progressive script for hash
  resolution of all three anchors, `:target`-compatible detent/inert/focus,
  axis-lock/threshold/flick/touch drag gestures, no-haptics, reduced-motion
  snap, disabling horizontal paging while open (CSS `touch-action: pan-y` on
  track/photo + JS tap/key guards), and comment-landing scroll-to-newest.
  Hash sync still only on live `/stories`.
- **`CommentBar.astro`:** copy `Write a message` / `write a message…` /
  `Send message`, same fields/routes/limits; no own-story disabled path.
- **`StoryCard.astro`:** image `draggable="false"` + no image drag/select.
- **`stories.astro`:** comment POST redirects to `storyChatExpandedHref`;
  mobile expanded hides the top bar (`display: none` under
  1023px); passes `closeHref`.
- **`src/pages/dev/stories.astro`:** 8-comment fixture with same-author
  grouping, new screens `mobile-expanded-chat`, `mobile-expanded-empty-chat`,
  `desktop-expanded-empty`, updated screen notes.
- **`design/tokens.json` + generated `src/styles/tokens.css`:** adds
  `elevation.sheet` (`0 -12px 32px rgba(87, 82, 121, 0.16)` light,
  `0 -12px 32px rgba(7, 6, 12, 0.5)` dark), rebuilt via
  `node scripts/build-tokens.mjs`; no other token changes.
- **Tests:** `story-cards.unit.test.ts`, new `story-chat.unit.test.ts`,
  `tokens.unit.test.ts` (shared chat room source + AA guard),
  `mobile-polish.unit.test.ts` (single `.sheet-head` `touch-action: none`,
  selection, scroller list, D18 detent/drag source guard),
  `e2e/chatmo.spec.ts` (new D18 flows below), `e2e/stories.spec.ts` (adds the
  two mobile chat-sheet screenshots).
- **Docs:** `docs/design.md` §12.2/§12.4, `docs/design-stories.md` mobile D18
  section + desktop panel/comment bar/interaction/component/state layers,
  `docs/decisions.md` D31, `docs/ux.md`, `docs/testing.md`, `docs/shape.md`.

- **Merged with #76 (2026-12-24):** rebased onto `35284458`; chat bubbles now
  use `avatarUrl(repo)` (`/avatar/<did>` proxy) and row `handle` from
  `profileSecondaryHandle`, sharing `profileName`/`shortDidTail`; the avatar
  contract test asserts `avatarUrl` + `comment-handle`. Docs conflicts
  (`design-stories.md`, `testing.md`) merged both #76 profile rows and #91 chat
  room rows.

## Measured geometry and AA (390×844 unless noted)

- Photo card 374×828 at (8,8); close hit 44×44 at (332,14); time pill 36×24
  at (21,21) (never overlaps ×); author bottom ≤681 (154px above photo
  bottom); chat handle 146×44 centered at y=694; floating comment bar 350×64
  at (20,750).
- Chat sheet 390×608 at y=236 (72%; 28% photo peek); `.chat-scroll` client
  height 542 (sheet − 65px header/borders), 106px bottom padding; at max
  scroll the last bubble bottom is 738, 12px above the bar top 750.
- Matrix checks in e2e: 390×844, 375×667, 360×640, 320×568, 844×390
  landscape, 412×732 and 390×500 short; bar width `min(350, W−40)`, sheet
  height `0.72H`, handle centered at `H−150`, no document/horizontal
  overflow, shell height = viewport.
- Desktop echo unchanged: card 920×584 at (260,112), bar 920×64 at y=716,
  panel 320×220 at right-24/bottom-20 (empty panel ≤220 tall).
- **AA:** desktop panel fill `rgba(25,23,36,0.72)` over worst-case pure white
  composites to `rgb(89,88,97)`; text `#FFFAF3` gives **6.76:1** (≥ 4.5:1),
  asserted at runtime in e2e and in unit tokens test. Chosen treatment:
  desktop bubbles keep `background: transparent` + `border:
  var(--glass-scrim-overlay-hairline)` outline rather than a lighter fill
  (a lighter fill would dilute contrast/break the panel's fixed light-text
  contract). Mobile bubbles use `var(--color-bg)` fill + hairline per D18.
- Reference check (design `mobile.css` geometry at 390×844): photo 374×828 at
  (8,8), close (332,14), pill (21,21), handle y=694, bar (20,750), sheet
  y=236; matches. Reference footer copy `typing…` row is **not** rendered
  (no presence backend; preview-only per PM confirmation).

## Verification (real local results)

- `nix develop -c pnpm check`: **0 errors** (1 pre-existing hint in an
  unrelated test file).
- `nix develop -c pnpm test:unit`: **36 files / 292 tests passed**.
- `nix develop -c pnpm test:protocol`: **2 files / 17 tests passed**.
- `nix develop -c pnpm test:node`: **35 tests passed**.
- `nix develop -c pnpm e2e e2e/chatmo.spec.ts --retries=0`: **37 passed**
  (2.3m), including:
  - D18 photo detent layout/geometry, hidden top bar, compact pill, floating
    close, handle/bar/handle stack, no overflow, `draggable=false`, selection,
    touch-action;
  - closed sheet `visibility:hidden` + `inert`, tab skip from handle to
    comment input, composer focus raises without moving focus, Escape and
    collapse return focus to handle, aria-controls/expanded/hidden updates;
  - synthetic pointer/touch gestures: 8px axis lock, horizontal drag does not
    open, downward on photo ignored, slow <35% snap back, quick flick commits,
    >35% drag collapses, touch pull-down from list at scrollTop 0 collapses,
    no `navigator.vibrate`, reduced-motion transition `none !important`,
    no horizontal paging while open;
  - 8-message grouping (6 group-start, 2 continuation; names/times),
    `.chat-scroll` inner scroll, mobile empty room, own-story caption/comment
    wrap + sheet landing;
  - full matrix viewport geometry/sheet sizes/open state and short 390×500;
  - comment POST raw redirect `#story-chat-<slug>` + JS landing open at the
    newest message for both raw POST and UI form; no-JS context opens/closes
    via `:target` and records a comment on POST;
  - desktop 1440×900 chat panel geometry/grouping/empty room + 6.76:1 AA;
  - existing flows: desktop carousel/near-fullscreen, rail centering, story
    upload, friend/invite/queued handshake/unfriend, mutual comment,
    shell/document locks at all routes.
- `e2e/stories.spec.ts` skipped locally (CI-only baselines); not run locally.
- **Screenshot baselines:** not regenerated locally (per `docs/testing.md`).
  The Linux CI `screenshots` job will produce diffs/artifacts for:
  `stories-mobile-rail-{light,dark}` (compact `3h` pill),
  `stories-mobile-expanded-{light,dark}` (D18 detent),
  `stories-mobile-expanded-chat-{light,dark}` (new baselines),
  `stories-desktop-carousel-{light,dark}` (compact pill) and
  `stories-desktop-expanded-{light,dark}` (chat panel + compact pill).
  `stories-mobile-empty-{light,dark}` is expected unchanged. Download the
  `playwright-screenshot-results` artifact and commit the reviewed PNGs.

## Deviations / gaps

- No real-device iPhone/Android run in this environment: pull-to-refresh,
  real touch swipe feel/scroll chaining, keyboard layering and
  `visualViewport` panning remain manual QA (geometry/gesture logic is
  covered by synthetic pointer/touch events and reduced-motion tests).
- Screenshot baselines await Linux CI artifact (above).
- No fake typing/presence row is implemented (explicit PM confirmation; the
  design's preview state is not a product state).
- Docked comment bar alternate is not built (future-only in the design).
- Desktop chat panel keeps the approved 320×220 footprint; its content is now
  bubbles/grouping instead of rows. No changes to lexicons, record shapes,
  routes, or the #90 own-story permission.

## Files touched

`design/tokens.json`, generated `src/styles/tokens.css`,
`src/server/story-cards.ts`, `src/server/story-cards.unit.test.ts`,
`src/server/story-chat.ts`, `src/server/story-chat.unit.test.ts`,
`src/components/StoriesComments.astro`, `src/components/CommentBar.astro`,
`src/components/StoryCard.astro`, `src/components/StoryExpandedDesktop.astro`,
`src/components/StoryExpandedCarousel.astro`, `src/pages/stories.astro`,
`src/pages/dev/stories.astro`, `src/styles/tokens.unit.test.ts`,
`src/styles/mobile-polish.unit.test.ts`, `e2e/chatmo.spec.ts`,
`e2e/stories.spec.ts`, `docs/design.md`, `docs/design-stories.md`,
`docs/decisions.md`, `docs/ux.md`, `docs/testing.md`, `docs/shape.md`,
`plan/2026-12-24-expanded-story-redesign.md`, `plan/README.md`.
