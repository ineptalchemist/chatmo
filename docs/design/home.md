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
     `/avatar/<did>` image or deterministic rich placeholder chip, display name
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
  `e2e/home.spec.ts` compares the six home-page baselines (mobile
  with-content and no-home, desktop with-content; light + dark) on Linux CI;
  the four builder baselines are covered in 10.4 below.

## 10.4 Home builder (D42, #142)

`src/pages/profile/home.astro` is the signed-in builder at `/profile/home`,
rendered by `src/components/ProfileEditor.astro` ("Your profile", from the
pure `src/server/views/profile-edit-view.ts` view model and multipart parser)
above `src/components/HomeEditor.astro` (from
`src/server/views/home-edit-view.ts`). It is reached from the `Your home`
card on `/profile` (`ProfileHomeCard.astro`, [profile.md](profile.md)) and
edits the member's own `space.chatmo.profile` (D42 S5, #143: display name,
bio, avatar) and `space.chatmo.home` records.

- **Route and forms:** `GET /profile/home` renders both editors from
  `getProfile(did, did)` / `getMemberProfile(did)` (profile defaults and
  current avatar preview, plus whether the space profile holds a removable
  avatar) and `getHome(did, did)` (existing banner/photo previews + values);
  signed-out visitors redirect to `/` (302). `POST /profile/home` accepts
  `intent=profile` (the Your profile form), `intent=save` and `intent=reset`
  through native forms with `data-astro-reload` (D41) and
  `enctype="multipart/form-data"` on the editor forms; the body is read with
  `readFormDataWithLimit` and `HOME_BUILDER_BODY_LIMIT` (the 12 MiB adapter
  cap — `/profile/home` is exempt from the `/profile` 64 KiB subpath cap so
  banner/photo/avatar uploads pass; over-limit bodies answer plain-text 413).
  Success redirects to `/profile`. `intent=profile` calls `putProfile(did,
  displayName, bio?, avatar?)` with avatar intent `undefined` keep (no
  re-upload; the current record's avatar blob ref is carried through), `null`
  remove, or an upload replace. `save` calls `putHome` (`banner` keep /
  remove via the `Remove current banner` checkbox / replace via upload;
  `photos` replaces the list with kept existing `{ keep: index }` entries in
  original index order followed by new uploads in slot order, empty array
  removes all; `photosAlt` has one string per final photo, empty allowed);
  `reset` calls `deleteHome`.
- **Your profile fields and limits (D42 `space.chatmo.profile`):** display
  name (required, 1–64 characters / 256 B), bio (optional textarea, 0–256
  characters / 1000 B), avatar (current preview via `/avatar/<did>` when set,
  replace file input `accept="image/jpeg,image/png,image/webp"`, JPEG/PNG/WebP
  magic bytes matching the declared type, up to 2 MB, and a
  `Remove current avatar` checkbox shown only while the space profile holds
  an avatar; a public-only fallback avatar previews but is not removable
  because chatmo never writes the public record). Limits are shown under the
  fields; `Save profile` is the submit button. The progressive
  `profile-editor.ts` runtime auto-resizes larger JPEG/PNG/WebP picks in the
  browser (EXIF-aware square center-crop ≤1024px, WebP/JPEG or WebP/PNG to
  preserve alpha, quality/dimension steps until ≤2 MB), replaces the file via
  DataTransfer, announces progress/result in a polite status line and blocks
  submit while resizing; the 2 MB server/lexicon limit and validation stay
  authoritative and undecodable or <=2 MB files are untouched.
- **Fields and limits (matching D42 payload v1):** headline (`64` chars max),
  status (`64`), description (`256`); up to 6 link rows of title
  (`40` chars / `https://` web address `512`), empty rows ignored, partial or
  non-https rows become field errors; banner preview with replace input and
  remove checkbox (JPEG/PNG/WebP, 10 MB max); existing photos with previews,
  `Keep photo N` checkboxes checked by default and an alt input each, then 4
  new photo slots each with a file input and alt input (`300` chars max per
  alt, empty allowed), total 4 photos max. All uploads use
  `accept="image/jpeg,image/png,image/webp"`.
- **Errors and preservation:** field errors (missing/over-long display name,
  over-long bio, avatar upload/remove conflict, non-image or oversize avatar;
  home text/link limits, banner conflict, photo count/keep/alt/oversize) and
  `PayloadError` / `HomeUploadError` / avatar validation throws map to fixed
  friendly copy (`ERROR_COPY` in `src/server/user-errors.ts`; no raw internals
  or secrets); the re-rendered editor keeps the typed text, link rows, keep
  checkboxes, alt values and avatar-remove state (file inputs reset, as
  browsers do). No-JS server validation works through native POSTs.
- **Layout (mobile-first 390×844, desktop ≥1100px):** bare `Base` shell with
  the same top bar (wordmark `SparkleGroup` + `ProfileButton`) and inner
  `.page` scroll; the builder column is `size.profileColumnW` 350px on mobile
  and `size.messagesColumnW` 720px centred on desktop, with a `← your profile`
  back link to `/profile`. The Your profile section renders first (eyebrow
  `your profile`, h2 `Your profile`, lede, alert stack, one surface identity
  card with display name, bio, 64px pill preview + file input + remove check,
  Save profile + Cancel), then the home editor: header (`your home` eyebrow,
  `edit home` h1, lede), alert stack (`role="alert"` danger style), then
  surface cards (`color.surface`, `color.hairline` inset edge,
  `elevation.friends.row`, `radius.card` / `radius.cardDesktop`,
  `size.profileCardPad*`): words, links (two-column title/URL rows on
  desktop), banner, photos (two-column photo grid on desktop), followed by
  Save (berry primary, 44px) + Cancel link and a separate Reset home card
  (explains the record is removed and the profile returns to the default
  identity view; danger-tinted pill). Inputs use `color.bg`,
  `color.boundary` borders, `size.hitTarget` heights, focus `color.focus`;
  limits/hints `color.muted`; tight `size.hint`/`size.caption` type. No new
  tokens.
- **Precedence end-to-end:** the saved `space.chatmo.profile` wins for
  display name and avatar on chatmo surfaces — `/profile` hub identity,
  `/home/<did>` header, friends rows, comment authors, thread headers and the
  story card author label — with the public Bluesky profile as the fallback
  and `bio` space-only; `getMemberProfile` reads the subject's own space
  profile for the owner or a verified mutual (the friend-space copy omits
  avatars), and a profile save fans the copy out to verified friends
  best-effort and invalidates cached avatar lookups.
- **Verification:** `src/server/views/profile-edit-view.unit.test.ts` covers
  the Your profile view defaults/draft, display name/bio/avatar parsing,
  conflict/mime/size errors, message mapping and source guards;
  `src/server/views/home-edit-view.unit.test.ts` covers the state builder,
  text/links/banner/photos/alt parsing, keep-index order, oversize/error copy
  mapping and draft preservation; `src/components/home-builder.unit.test.ts`
  guards the route intents (including `intent=profile`), body limit exemption,
  `ProfileEditor`, `HomeEditor` and `ProfileHomeCard` contracts;
  `e2e/16-builder.spec.ts` covers the home builder flow;
  `e2e/19-profile-edit.spec.ts` covers signed-out redirect, the Your profile
  section, validation errors with preserved values, text-only save keeping
  the avatar, avatar replace/remove -> fallback, and the edited identity for
  a mutual on `/home/<did>`, `/profile` rows, the `/messages/<peer>` thread
  header and comment authors; `e2e/home.spec.ts` compares the four builder
  baselines (`home-{mobile,desktop}-builder-{light,dark}.png`) rendered by
  `/dev/home` (`builder-mobile`, `builder-desktop`, now including the Your
  profile section) on Linux CI; `/dev/gallery` renders the `ProfileEditor`
  specimen.
