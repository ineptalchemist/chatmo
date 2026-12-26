# Design: home page

Home page at `/home/<actor>` (§10.3). Part of the [design index](../design.md).

## 10.3 Home page (D42)

`src/pages/home/[actor].astro` is the signed-in, mutual-or-owner view page
settled by D42 (`docs/decisions/profile-home.md`). It renders the pure
`src/server/views/home-view.ts` view model through the `HomePage` component in
the **chatmo theme only**: no theme picker, no per-home colours, the same
`design/tokens.json` colour roles and the system light/dark scheme (D21). A
member without a `space.chatmo.home` record (or with an undecodable/empty one)
gets the default identity view instead.

- **Route and auth:** `GET /home/<actor>` where `actor` is a handle or DID.
  Handles resolve through `com.atproto.identity.resolveHandle` (the invite
  path; `SpaceView.resolveActor`). Signed-out visitors redirect to `/` (302).
  An invalid/unresolvable actor, a non-mutual or an unknown DID renders the
  styled 404 (`Astro.rewrite('/404')`, status 404) without revealing whether
  the member exists or has a home. The owner or a verified mutual gets 200;
  a mutual with no home record gets 200 with the default identity view. No
  dock is rendered (D40); the wordmark goes home to `/stories` and the top-bar
  profile button opens `/profile`.
- **Layout (mobile-first 390×844, desktop ≥1100px):** bare `Base` shell
  (its own top bar: wordmark `SparkleGroup` + `ProfileButton`, same row tokens
  as `/profile`), wrapping `.app-shell` with the inner-scrolling `.page`. The
  home column is `size.profileColumnW` 350px centred on mobile and
  `size.messagesColumnW` 720px centred on desktop. One surface card
  (`color.surface`, `color.hairline` inset edge, `radius.card` 26px /
  `radius.cardDesktop` 30px, `elevation.friends.row`) holds:
  1. optional full-bleed **banner** (`aspect-ratio: 3/1`, capped at 180px,
     `object-fit: cover`, decorative `alt=""`),
  2. **identity header** — 64px (`size.profileIdentityAvatar`) proxied
     `/avatar/<did>` image or deterministic pastel initials chip, display name
     (`typography.sizeNameplate` 20px mobile / `sizeWordmark` 24px desktop,
     Space Mono Bold, wraps anywhere), `@handle` (`sizeCaption`/`sizeBody`,
     `color.muted`), short DID `did:plc:xxxx…last4` (`sizeHint`, `color.muted`,
     full DID in `title`), and the member's **bio** (`sizeCaption`,
     `color.text`, pre-wrap) always from `space.chatmo.profile` via
     `getMemberProfile` (chatmo space profile wins over the public Bluesky
     profile for name/avatar, D42),
  3. **home content** in the fixed D42 order — `headline` (`sizeNameplate` /
     `sizeWordmark` desktop, Space Mono Bold), `status` (berry text in a
     `color.bg` pill with a hairline border), `description` (`sizeBody`,
     `color.text`, pre-wrap, wraps anywhere), `links[]` (stacked 44px-tall
     rows: `color.bg` fill, hairline border, `radius.control`, berry bold
     title, decorative `↗`), and `photos[]` (2-column grid at `space.2` gap:
     square `object-fit: cover` tiles on mobile, 16:9 tiles on desktop, both
     with `radius.control`; a single photo spans the mobile column; `alt`
     comes from `photosAlt[i]`, empty when absent),
  4. **default identity view:** with no home record the card keeps the
     identity header and bio and shows the quiet muted note
     `no home page yet — just their identity.` instead of the content block.
- **Rendering and safety:** server-rendered with the D37 streaming shell — the
  top bar and a small pulse skeleton flush first, then the `HomeView` streams
  in (the skeleton is hidden by `:has([data-home-stage])`). All text is
  escaped by Astro (`HomePage` never uses `set:html`); payload links are
  validated `https:` by the D14 payload layer and re-guarded in the view model,
  rendered with `rel="nofollow noopener noreferrer ugc"` and `target="_blank"`;
  banner/photo images go through the `/media/<repo>/<cid>` proxy via `blobUrl`
  (never direct blob URLs). `data-home-theme="chatmo"` and
  `data-home-kind="home" | "default"` sit on the home root for tests. No
  client script, no theme picker.
- **Entry links:** plain anchors to `/home/<did>` appear only in mutual-only
  contexts: each `Mutuals` row on `/profile` (avatar + name/handle wrapped in
  one link, `Open <name>'s home`), comment authors in the story chat sheet
  (avatar and name/handle links), the `/messages/<peer>` thread header
  (`peer-card` is the link), and the expanded story card author label
  (`authorHref`; rail cards stay one story link and own stories are not
  linked). All carry accessible names `Open <name>'s home`.
- **Tokens and contrast:** no new tokens. Text on surface uses existing AA
  pairs: `color.text` on surface 7.00:1 light / 12.50:1 dark; `color.muted`
  on surface 4.96:1 / 5.12:1; berry link/status text on `color.bg`
  6.09:1 / 7.50:1; initials ink `#191724` on the fixed pastels 8.43–10.77:1;
  focus rings `color.focus`; link/status hairlines are decorative, controls
  keep 44px hit targets. Banner is decorative art; photo alt text comes from
  the payload.
- **Verification:** `src/server/views/home-view.unit.test.ts` covers the
  identity/header mapping, fixed content order, `/media` URLs, alt text,
  link filtering and the default identity state; `src/components/home.unit.test.ts`
  guards the page gating, component markup, entry links, dev preview and
  gallery contract; `src/server/fake-home.unit.test.ts` covers
  `resolveActor` on the fixture cast and `test/protocol/space-service.test.ts`
  covers the real `resolveHandle` path; `e2e/15-home.spec.ts` covers signed-out redirect, handle +
  DID access, default identity view, 404 gating and the entry links;
  `e2e/home.spec.ts` compares the six `/dev/home` baselines (mobile
  with-content and no-home, desktop with-content; light + dark) on Linux CI.
