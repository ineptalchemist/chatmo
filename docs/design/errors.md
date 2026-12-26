# Design: not-found / error

Not-found and error screens at 404 / 500 (§9). Part of the [design index](../design.md).

## 9. Not-found / error

`src/components/ErrorScreen.astro` is the shared calm error card and chrome used
by `src/pages/404.astro` and `src/pages/500.astro`. It reuses the stories tokens
and primitives only — no new design tokens — with the wordmark + two-sparkle
group (rose main + iris small) in the top bar (desktop `size.gutterDesktop` /
`sizeWordmark`, mobile `space-5` / `sizeWordmarkMobile`), a decorative pastel
sparkle cluster, a
surface card (mobile `radius.card` + `elevation.dock`, desktop
`radius.cardDesktop` + `elevation.desktop.card`, centered at 390×844 and
1440×900), a berry `sizeMeta` status code, the `sizeWordmarkMobile` /
`sizeWordmark` heading, `sizeBody` muted copy and a berry pill CTA
(`hitTarget` 44px). Both themes come from `prefers-color-scheme`; there is no
page-specific client script and no external request. Base mounts the D41
`<ClientRouter />` (`prefetch: false`), so the error screen's links swap
client-side; its `POST /logout` sign-out form carries `data-astro-reload` and
stays a full-document navigation. A client-side navigation that receives a
404/500 HTML response swaps the styled error screen like any page (the HTTP
status is preserved for hard loads and HTTP clients); error pages keep working
without JS.

- **404 (`src/pages/404.astro`)** always responds with HTTP status 404
  (`Astro.response.status = 404`) and renders the friendly members-only copy
  "Lost in the circle" (never "private" or "confidential"). `resolveViewer`
  decides the way back in a fail-closed `try`/`catch` (an unexpected session
  lookup failure counts as signed out): signed-in viewers get `Back to stories`
  linking `/stories` plus top-right `Sign out` (POST `/logout`) in a glass pill;
  signed-out visitors get `Sign in` linking `/`. No DID, session or credential
  value is rendered.
- **500 (`src/pages/500.astro`)** is included because Astro 7.5 SSR serves
  `500.astro` for unhandled server errors in both dev and production (the dev
  and default error handlers match the 500 error route and preserve the
  status; a direct `/500` request also returns 500). It is static and
  session-free so rendering the error cannot itself fail: "A little hiccup"
  with `Back to chatmo` linking `/` (signed-in visitors redirect from `/` to
  `/stories`, signed-out visitors land on sign-in). The 500 content is the same
  signed-in or signed-out.
- **Shell lock and safe areas ([section 12](mobile-shell.md#12-mobile-native-app-shell-viewport-safe-areas-overscroll)):** `ErrorScreen` is the app shell
  (`.app-shell.error-screen`) with a flex `.error-stage` inner vertical
  scroller (`flex: 1 1 auto; min-height: 0; overflow-y: auto;
  overscroll-behavior: contain; -webkit-overflow-scrolling: touch;
  scroll-padding-top/bottom`) padded
  `calc(var(--space-12) + var(--safe-top)) var(--space-5)
  calc(var(--space-12) + var(--safe-bottom))` (desktop gutter `56px`). The
  topbar overlays the stage with `calc(var(--space-6) + var(--safe-top))`
  top padding (desktop `space-8`), and the card centers via `margin: auto` so
  short viewports scroll from the top instead of clipping. The mobile card
  keeps `width: min(var(--size-card-expanded-mobile-w), 100%)`, desktop
  `min(32rem, 100%)`; the signed-in `Sign out` pill keeps
  `min-height: var(--size-hit-target)` (44px).
- **Production `/dev/*`** stays a plain-text `Not found` 404 from
  `src/middleware.ts`: the gate is a build-time dev-only check
  (`import.meta.env.DEV` is false in production), no UI links to it, and
  keeping it template-free keeps middleware independent of the design layer and
  session lookup. It leaks no data either way. Dev-only story-scene PNGs live
  in `fixtures/dev/story-scenes/` and are served by the dev-gated
  `/dev/story-scenes/[name]` route, never from `public/`, so the node adapter's
  static handler cannot serve them before the gate in production.
- **e2e:** `e2e/03-shell.spec.ts` requests an unknown path signed out and signed
  in, asserting HTTP 404, the visible `Lost in the circle` heading, the
  signed-out CTA targeting `/`, and the signed-in CTA targeting `/stories` with
  a POST `/logout` sign-out form; the placeholder copy is checked against
  "private"/"confidential". It also covers the 500 route, the locked shell at
  the mobile/desktop viewport matrix, the error stage's inner scroll and safe
  padding, the centered card and the sign-out pill's 44px hit target.
