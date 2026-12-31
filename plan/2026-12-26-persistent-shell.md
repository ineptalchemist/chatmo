# 2026-12-26 - Persistent shell for app-like feel (ClientRouter vs hand-rolled fetch+swap)

Status: decided as D41 (2026-12-26, issue #137; owner-approved);
implementation slices S0-S4 stand below and are pending. Original research
from issue #136, docs-only; no code changed. Workspace:
`chatmo-ws/persistent-shell-research`.

Owner direction (2026-12-26, issue #136): components should persist between
actions so navigation feels native. Preference: no-framework JS if it stays
simple. Priority: dock / top bar / scroll / state persist. D40 was JS-free
at the time (plain tab links + `view-transition-name: dock`); this note is
the next step and needs an evidence-backed choice before code. Decision
record: `docs/decisions/story-screens.md` D41 (index row in
`docs/decisions.md`). D40's main-menu dock implementation landed in #135
(`5a9d66d5`), so the persistent-dock slices (S2+) build on the shared
`StoryDock`.

## What exists today

- **Bare per-page shell.** `src/layouts/Base.astro:85-90` renders only
  `<main id="main"><slot /></main>`; each page owns its `.app-shell`, top bar
  and (D40 target) dock. `Base.astro:57-83` has one inline script syncing
  `--app-height` / `--app-offset-top` from `window.visualViewport` and writing
  them as inline styles on `<html>`.
- **Cross-document View Transitions only.** `src/styles/global.css:37-50`
  opts into `@view-transition { navigation: auto; }` (and `none` under
  reduced motion); only `wordmark` and `dock` carry `view-transition-name`
  (`src/layouts/view-transitions.unit.test.ts:39-56`). Navigation is native
  links/forms; no router, no fetch, no prefetch
  (`docs/decisions/story-screens.md:302-348`, `docs/decisions/story-screens.md:399-418`).
- **HTML is `private, no-store`** for every app page
  (`src/server/security-headers.ts:7`), and categories of routes are
  server-rendered per request with streaming shells:
  - `/stories`: shell (head, top bar, skeleton, dock, composer) flushes before
    PDS reads; rail/carousel/empty stream in
    (`src/pages/stories.astro:136-158`, `src/pages/stories.astro:221-327`,
    `src/pages/stories.astro:340-345`). POSTs redirect:
    comment → `/stories?...&carousel=1#story-chat-<slug>`
    (`src/pages/stories.astro:80-86`), own story →
    `/stories?...&carousel=1#story-slide-<slug>`
    (`src/pages/stories.astro:96-103`); clean GET `?story=` redirects to the
    canonical carousel URL (`src/pages/stories.astro:118-127`,
    `src/server/story-cards.ts:233-252`).
  - `/messages` inbox and `/messages/<peer>` thread: same streaming shell
    (`src/pages/messages/index.astro:24-98`,
    `src/pages/messages/[peer].astro:32-164`); thread POST send/delete
    redirects back to the thread URL (`src/pages/messages/[peer].astro:41-72`).
  - `/profile`: friends intents are native POSTs back to `/profile` with a
    redirect (`src/pages/profile.astro:36-64`).
  - `/login` is a native POST that 302s to the PDS/OAuth authorize URL
    (cross-origin) (`src/pages/login.ts:42-48`, `src/components/LoginLanding.astro:83`);
    `/logout` is a POST that 302s to `/?signedout=1`
    (`src/pages/logout.ts`, `src/components/ProfileSettings.astro:17`).
- **Progressive component scripts are one-shot per page load.**
  `src/components/StoryComposer.astro:99-267` queries `.story-composer` roots
  and `[data-composer-trigger]` dock triggers once and binds click/submit/
  keydown/pageshow handlers; `src/components/StoryExpandedCarousel.astro:208-215`
  calls `initStoryExpandedCarousels()` once (guarded per root by
  `data-enhanced`, but it adds document `keydown` and window `resize`
  listeners per new root — `src/components/story-expanded-carousel.ts:535-537`,
  `:855`, `:885-886`). There are no client-side navigation hooks today.
- **App-shell inner scrollers own all scrolling** (`html`/`body` locked,
  `.app-shell` fixed): `.rail-track` horizontally, `.stories-empty-wrap`,
  `.composer-scroll`, `.messages-page`, `.thread-scroll`, `.chat-scroll`,
  `.page` vertically (`docs/design/mobile-shell.md:26-35`,
  `src/styles/global.css:65-102`).

Astro facts below were checked against the installed-version tarballs fetched
with `npm pack` into `/tmp` (this workspace has no `node_modules`):
`astro@7.5.3` (`package/dist/transitions/router.js`,
`package/components/ClientRouter.astro`, `package/dist/prefetch/*`,
`package/dist/transitions/vite-plugin-transitions.js`) and
`@astrojs/runtime@0.1.5`
(`package/dist/internal/transitions/swap-functions.js`, `events.js`).
Line numbers are from those tarballs.

## Option 1 — Astro `<ClientRouter />` + `transition:persist`

### What it actually does (Astro 7.5.3 source)

- **Links/forms.** `ClientRouter.astro:62-103` delegates same-origin anchor
  clicks (skips modified clicks, `download`, `target`, cross-origin,
  `defaultPrevented`, and any element with `data-astro-reload`;
  `data-astro-history="replace"` maps to history replace). `:105-146`
  intercepts form submits the same way (`data-astro-reload` on the form or
  submitter opts out) and sends POSTs as `fetch` with `FormData(form,
  submitter)`; GET forms become query URLs. `astro:transitions/client`
  exports `navigate`, `swapFunctions`, and the `astro:before-preparation` /
  `astro:before-swap` / `astro:after-swap` / `astro:page-load` events
  (`events.js`).
- **Fetch/swap pipeline.** `router.js:106-133` fetches HTML only for
  `text/html` / `application/xhtml+xml`, waits for the **whole response**
  with `await res.text()` (so the D37 streamed shell is buffered, not painted
  progressively during client navigation), and follows redirects. Same-origin
  redirects update the destination but keep only the original link/form
  fragment: `router.js:397-406` reads `fragment = preparationEvent.to.hash`,
  replaces `to` with `redirectedTo`, then overwrites `to.hash = fragment`.
  Fetch failure/non-HTML falls back to a real navigation
  (`location.href = to.href`, `:354-360`). A fetched page without the router
  meta forces a full load unless it was a form POST (`:414-418`).
- **Body swap.** `swap-functions.js:110-160` lifts every old element with
  `data-astro-transition-persist` whose key also exists in the new body,
  replaces the whole body, and moves the old node into the new target's
  position (new target removed). Descendants, listeners and state survive;
  **persisted content is not refreshed** and focus is restored only when the
  active element was inside a persisted node (`saveFocus`, `:257-286`).
  `swapRootAttributes` (`:57-63`) replaces every attribute on `<html>`, and
  `swapHeadElements` (`:65-108`) removes old head styles not in the new doc.
- **Scripts.** `deselectScripts` (`:42-55`) keys scripts by `src` or text
  content and marks already-run scripts `data-astro-exec`, so they are **not**
  re-run after a swap unless the script has `data-astro-rerun`. New scripts on
  the new page run after the swap via `runScripts()` (`router.js:148-179`,
  called at `:491`). Listeners on `document`/`window` added by a script that
  does run persist across swaps.
- **Scroll/focus.** Router tracks only document scroll via history state and
  sets `history.scrollRestoration = "manual"`; it never knows about chatmo's
  inner scrollers (document scroll is always 0). On a same-page form post
  (e.g. message send) `samePage` is true and the swap still happens, but
  `.messages-page`/`.thread-scroll` scrollTop resets; focus outside a
  persisted node is cleared.
- **View transitions.** Uses `document.startViewTransition` for same-document
  swaps; existing CSS `view-transition-name: dock` / `wordmark` still applies
  (Astro's `transition:name` is the attribute helper). Without the native API
  it falls back to simulated/instant swap (`:451-495`).
- **Prefetch is on by default.** `ClientRouter.astro:152` calls
  `init({ prefetchAll: true })` unless `prefetch: false` is set in
  `astro.config` (`vite-plugin-transitions.js:43-47` injects
  `__PREFETCH_DISABLED__`). Prefetch (`package/dist/prefetch/index.js:23-32`,
  `:130-180`) triggers on tap/mousedown, hover (80 ms debounce) and configured
  strategies, and checks only online/slow-connection/same-origin/duplicate —
  **not `Cache-Control: no-store`**. Every hover/tap would issue a GET that
  re-renders a personalized page and fans out PDS reads; with `no-store` the
  browser is not required to reuse it anyway. Disable with `prefetch: false`.
- **Size.** Router + swap helpers + events are ~48 KB of source,
  ~15.8 KB gzipped unminified (`gzip -c router.js swap-functions.js events.js
  | wc -c` = 15804 bytes). Minified bundle size was not measured (no install /
  build in this workspace). It is Astro's own runtime, no UI framework/dep.

### What helps chatmo

- Persists the D40 shared `StoryDock` DOM across `/stories` ↔ `/messages`
  with `transition:persist` on the same component (same scoped stylesheet),
  keeping popover/camera state and avoiding re-parse/re-layout.
- Handles history/back-forward, redirects, POST `FormData` (including the
  10 MiB story upload), and script dedupe, with hard full-load fallbacks.
- Form actions become SPA swaps too: message send/delete on a thread re-render
  the same thread URL inline; friend accept/remove on `/profile` re-render
  inline; `/logout` works as a fetch (session cookie cleared, redirect to
  `/?signedout=1` swapped) if not opted out.

### What breaks / must change

1. **D37/D40 decision text.** D37 explicitly rejects `<ClientRouter/>`
   (`docs/decisions/story-screens.md:320-324`) and D40 repeats no client
   router (`:399-402`); both have revisit triggers for a persistent/SPA shell
   (`:345-348`, `:415-418`). D41 must supersede those clauses.
2. **Prefetch off.** Add `prefetch: false` in `astro.config.mjs` (no prefetch
   script, no hover GET amplification). This keeps `view-transitions`'s
   "no prefetch" intent, but the unit test still needs rewriting.
3. **Sign-in must reload.** `POST /login` 302s to the external PDS authorize
   URL; the router's fetch cannot follow cross-origin, so it would prevent
   default and fall back to `GET /login`. Put `data-astro-reload` on the
   `/login` form (`src/components/LoginLanding.astro:83`). Same for `/logout`
   if a full reload is preferred for session transitions.
4. **POST redirects carrying a fragment lose it.** Story post and comment post
   redirect to `/stories?...&carousel=1#story-...` with no fragment on the
   form action; `router.js:397-406` overwrites the redirected hash with the
   original (empty) hash. That breaks the D18 comment-landing chat sheet and
   e2e URL assertions (`e2e/05-stories-flow.spec.ts:82`, `:303`;
   `e2e/07-stories-expanded-mobile.spec.ts:1094`). Simplest fix: put
   `data-astro-reload` on the composer and comment forms (they land on the
   expanded view with no dock anyway); alternatively intercept those forms.
   Message send/delete redirects have no hash and are safe inline.
5. **One-shot scripts.** After a client nav, `scriptsAlreadyRan` prevents the
   composer and carousel bundle scripts from re-running, so newly swapped DOM
   is unwired; re-running them naively duplicates document/window listeners.
   Move init to an idempotent `astro:page-load` handler (or
   `data-astro-rerun` + once guards): `StoryComposer` needs the root query and
   document keydown/pageshow listeners refactored or guarded;
   `story-expanded-carousel` already guards per-root setup with
   `data-enhanced` but adds document `keydown` and window `resize` listeners
   per root, so those need a single global registration or teardown.
6. **Persisted dock ↔ composer coupling.** On a persisted dock, the hidden
   file inputs and `data-composer-trigger` labels live in the old node while
   each new page has a new `.story-composer` root and new `formId` target.
   Re-running composer init must bind triggers/inputs with delegation or look
   up the current composer at event time; avoid attaching a new listener to
   the persisted trigger on every visit. The persisted dock also keeps its
   old `aria-current`/dot, so a tiny `astro:page-load` handler must sync the
   active tab from `location.pathname` (or drive active styling from a
   data/CSS mechanism). Close the camera popover on nav.
7. **Top bar persistence needs a shared component.** Wordmark styles live
   scoped in each top-bar component (`StoriesTopBar`, `MessagesTopBar`,
   `profile.astro`, `LoginLanding`, `ErrorScreen`), and `swapHeadElements`
   drops old scoped styles. Persisting a wordmark node from one component on
   a page rendered by another would lose its styling. Extract one shared
   top-bar/wordmark+`ProfileButton` component first (and handle the
   `current`/`aria-current` state on `/profile`); the dock is already a shared
   component and can be persisted first.
8. **Base viewport sync.** `swapRootAttributes` wipes the inline
   `--app-height` / `--app-offset-top` style on `<html>`, and the identical
   inline script is skipped as already-run. Call the sync function on
   `astro:page-load` (single listener) so the locked shell keeps matching the
   visual viewport after swaps.
9. **Inner scroll/focus.** No automatic inner-scroll restore; add a small
   sessionStorage scroll-memory script (see Option 3a) or persist scroller
   nodes where feasible. Announce/route focus explicitly if the built-in
   `.astro-route-announcer` (`aria-live`) is not enough.
10. **Streaming during client nav.** `await res.text()` means the old screen
    stays until all PDS reads finish; no D37 skeleton paints mid-navigation.
    Consider an `aria-busy`/pending affordance via `astro:before-preparation`.
    The 413 plain-text fallback navigates to a GET of the form URL
    (`fetchHTML` rejects non-HTML), an edge case to test.

### Test impact (Option 1)

- Rewrite `src/layouts/view-transitions.unit.test.ts:21-37` (currently
  forbids `ClientRouter`, `astro:transitions`, `transition:persist`,
  `prefetch`, and asserts Base has exactly one `<script` with no `src`).
  Keep the `@view-transition` CSS checks and the wordmark/dock name checks
  (adjust if persisted nodes no longer need the CSS name).
- `src/components/stories-dock-composer.unit.test.ts:85-89` (no fetch/no
  framework in composer) can stand, but may need new assertions for the
  `astro:page-load` init; `src/components/story-expanded-carousel.unit.test.ts:236-248`
  pins the carousel component's script body and will need updating;
  `src/layouts/shell.unit.test.ts:10-32` pins Base's inline script and needs
  the page-load sync assertion; `src/components/profile-hub.unit.test.ts`
  asserts no scripts in profile sections (still true unless a dock-active
  script is added there).
- e2e flows using `page.goto` (full loads) keep their HTTP/status/cache
  assertions (`e2e/02-http.spec.ts:147-180`, `e2e/03-shell.spec.ts:236-260`).
  Click-driven flows now traverse via the router and need re-checking:
  sign-in (`e2e/01-auth.spec.ts:104-116`), shell lock after clicks
  (`e2e/03-shell.spec.ts:88-102` currently uses `goto` only), profile actions
  and sign-out (`e2e/04-profile.spec.ts:187`, `:219`, `:253`), story/comment
  posts (`e2e/05-stories-flow.spec.ts:82`, `:303`, `:311`), dock/composer
  (`e2e/06-stories-dock.spec.ts:114-182`, including the no-JS context — still
  native), expanded comment landing (`e2e/07-stories-expanded-mobile.spec.ts:1094`),
  and message send/delete/nav (`e2e/12-messages.spec.ts:79-146`).
- Add e2e for the new contract: dock DOM node identity across
  `/stories` ↔ `/messages` (e.g. set a property on `.dock`, click the tab,
  compare the same node), back/forward active state, message send inline
  without full reload, inner-scroll restore, and sign-in still doing a full
  OAuth redirect.

### Rough size / slice plan (Option 1)

- **S0 — cheap wins (option 3a):** inner-scroll memory script + unit contract
  + e2e. (~40-60 lines + tests)
- **S1 — router core:** Base `<ClientRouter />`, `prefetch: false`,
  `data-astro-reload` on login and story/comment forms (or hash-preserving
  form handling), composer/carousel/Base init on `astro:page-load`, rewrite
  `view-transitions` unit, fix click-flow e2e. (M; ~Base+config+forms ~10
  lines, scripts ~40-80 lines changed, tests ~100-200 lines)
- **S2 — persistent dock (after D40's dock lands):** `transition:persist`
  on the shared dock wrapper on `/stories` and `/messages` inbox, active-tab
  sync script, dock↔composer binding fix, e2e identity/back-forward. (S/M)
- **S3 — shared top bar + persistence:** extract shared top bar/wordmark +
  `ProfileButton`, mark persistent across `/stories`, `/messages`, `/profile`,
  keep profile button `aria-current` in sync, scroll-memory integration. (M)
- **S4 — polish:** pending-nav aria-busy/announcer checks, optional optimistic
  send, measure bundle/streaming behavior. (S) — done (#150): the
  `swap-polish.ts` runtime bundled from Base's body script sets
  `aria-busy="true"` on the outgoing `<main id="main">` on
  `astro:before-preparation` (checked against the Astro 7.5.3 event order in
  `node_modules/astro/dist/transitions/router.js`) and clears it on
  `astro:after-swap` and `astro:page-load`, so buffered, superseded and
  fallback paths never leave a stale busy state; after a swap, focus lands on
  the new `#main` (`tabindex="-1"`, `focus({ preventScroll: true })`,
  `outline: none` on the target) only when nothing survived in persisted
  chrome, so dock/top-bar controls keep their focus; per-page titles are
  distinct for the route announcer (`chatmo — stories/messages/profile`, and
  the thread page streams a `data-astro-rerun` script that refines
  `chatmo — chat` to `chatmo — chat with <peer>` without delaying the
  streaming head); `e2e/20-nav-polish.spec.ts` covers the delayed-response
  aria-busy assertion, superseded navigation, focus landing vs persisted
  dock focus, the announcer text, a `reducedMotion: 'reduce'` swap and
  unchanged no-JS markup; units: `swap-polish.unit.test.ts`. Optimistic send
  stays a later decision (unchanged).

## Option 2 — small hand-rolled fetch+swap router

### Sketch

- **Shell markup:** introduce one shared shell region in Base/pages: a
  persistent chrome container (`data-shell-persist="dock"`, later
  `"topbar"`) around the page's screen region (`data-shell-screen`). Today
  every page owns `.app-shell`/top bar/dock inside Base's bare `<main>`, so
  this is a real template refactor, not just a script.
- **Script hooks (`shell-router.ts`, progressive and optional):**
  delegate `click` on `a[href]`; skip modified clicks, `download`, `target`,
  cross-origin, hash-only/same-URL, and `data-router-reload`. `fetch(url,
  { headers: { Accept: 'text/html' }, credentials: 'same-origin', signal })`;
  abort previous nav. If `!res.ok`, non-HTML, cross-origin redirect, or
  missing `[data-shell-screen]`, fall back to `location.assign(url)`.
  Parse with `DOMParser`; replace the screen region only; leave persisted
  chrome nodes in place. **Head styles:** copy any new `<link
  rel=stylesheet>` / `<style data-vite-dev-id>` / scoped `<style>` from the
  new document and remove stale screen-scoped styles — Astro emits
  per-page component CSS, so without this the new screen renders unstyled.
  Update `<title>`, canonical/description as needed, sync persisted chrome
  attributes (`aria-current`), pushState/replaceState, and re-run component
  init hooks via a custom event (the composer/carousel roots inside the new
  screen need the same re-init work as Option 1). `popstate` re-fetches and
  restores saved scroll; `history.scrollRestoration` is irrelevant because
  the document is locked. Announce/focus management is manual.
- **Scope v1:** same-origin **GET links only** (tabs, thread rows, back,
  profile/avatar links, close story); all forms stay native POSTs (send/
  delete/comment/post/friend actions still full reload and re-render the
  dock). Optional v2 intercepts selected POST forms with `FormData`, at which
  point it must solve the same redirect/hash/error/413 cases as ClientRouter.
- **Edge cases:** auth redirect `/stories` → `/` (same-origin 302 followed by
  fetch; use `res.url`), clean `?story=` redirect, `/friends` 302, 404/500
  (fallback full nav to keep the status/styled error), streaming (await
  `res.text()` buffers the D37 stream; no skeleton mid-nav), concurrent
  clicks, query/hash differences, external links, login/logout, cross-page
  `<head>` meta/CSS, route announcer/focus, no-JS path (unchanged native
  links).
- **Lines:** ~150-220 lines TS/JS for link-only + head/style sync + history/
  popstate/scroll, ~30-60 lines layout refactor, plus unit tests for pure
  eligibility/hash/head-sync helpers and e2e (~same cases as Option 1 plus
  explicit fallback tests). Adding form POSTs pushes it to ~300-400 lines and
  duplicates ClientRouter's tested logic.

### Tradeoffs

- **Pros:** no Astro router bundle (~15.8 KB unzipped gzip source bound for
  ClientRouter), full control over what is swapped (can keep the dock/topbar
  DOM exactly, skip body-wide replacement, add app-specific scroll memory
  naturally), no prefetch risk, no unpinned metadata/route-announcer div.
- **Cons:** owns all routing failure modes (redirects, auth expiry, head CSS
  scoping, 404/500, focus/a11y, back-forward/hash, script lifecycle); still
  needs script re-init hooks and a shared top-bar extraction; link-only does
  not persist chrome across form actions; form support makes it a worse
  reimplementation of ClientRouter. This is the least "simple" option once
  the scope is components persisting **between actions** (including form
  actions).

### Test impact (Option 2)

- New unit tests for pure URL/eligibility/head-sync helpers; e2e for link
  persistence, fallback on 404/auth/redirect, back/forward, inner scroll, and
  forms remaining native (no change to POST e2e unless forms are later
  intercepted). `src/layouts/view-transitions.unit.test.ts`'s Base script
  assertions and "no fetch" decision text change; composer/carousel unit
  tests need the same init-hook updates as Option 1.

## Option 3 — cheaper incremental wins (no full DOM persistence)

| Win | What it does | Cost / limits |
|---|---|---|
| **3a. Inner-scroll memory** | Tiny progressive script saves `.messages-page`, `.thread-scroll`, `.rail-track`, `.page` scroll offsets keyed by `pathname+search` in `sessionStorage` and restores after load/stream (MutationObserver or stage event). | ~40-60 lines + unit/e2e. Restores scroll only; dock/topbar still re-render on full load; no DOM/state persistence. Works with today's native nav and later with ClientRouter. |
| **3b. `view-transition-name` coverage** | Already `wordmark` and `dock` (D40); D37 keeps the set tiny. More names (e.g. profile button, top bar) make cross-document morphs smoother. | CSS-only, no DOM/state persistence; D37 says keep tiny; snapshot/e2e geometry unaffected. Low value beyond D40. |
| **3c. Optimistic send / targeted form swap** | Inline `MessageComposer` script: on submit preventDefault, disable send, clear input + append pending bubble, `fetch` the POST (follow redirect), parse returned thread HTML and replace only the thread list/composer/alerts region (or fall back to reload on failure). Keeps surrounding shell DOM, gives instant feedback and leaves scroll. | ~60-100 lines + error/draft/grouping replica risk + e2e updates. One-off per form; extending to delete/comment/post becomes Option 2. Does not persist dock across navigation. |
| **3d. Prefetch** | Speculation rules or `data-astro-prefetch` on links. | Not recommended while HTML is `private, no-store`: every hover/tap renders a full personalized page and fans out PDS reads; no cache reuse guarantee. D37 deferred it; ClientRouter's default prefetch must be disabled for the same reason. |

Option 3 alone leaves the owner's "components persist between actions"
priority unmet (dock/top bar still rebuild on every full page load); 3a/3c
are useful complements and independently shippable.

## Comparison

| | 1. ClientRouter + `transition:persist` | 2. Hand-rolled fetch+swap | 3. Incremental wins |
|---|---|---|---|
| Persist dock DOM | Yes (`transition:persist` on shared `StoryDock`) | Yes (shell region outside screen) | No |
| Persist top bar | After shared top-bar extraction | After shared top-bar extraction | No |
| Persist scroll/state | Needs small scroll script; inner scrollTop resets otherwise | Scroll restore is natural part of swap | Scroll script only (3a) |
| Forms/actions SPA | Yes (POST `FormData`), except opted-out login/hash posts | No in v1; v2 is large | Only 3c one-off |
| History/back-forward/a11y | Built-in (with focus limits) | Hand-rolled | Native browser |
| Head CSS / redirects / errors | Handled by Astro runtime | Hand-rolled (main risk) | Native |
| Prefetch risk | Must set `prefetch: false` | None | 3d avoided |
| Streaming mid-nav | Buffered (`res.text()`), old page stays | Buffered (`res.text()`) | Native full load |
| New runtime code | Astro router (~15.8 KB gzip source; minified unmeasured) | ~150-220 lines (links) / 300-400 (forms) | ~40-100 lines |
| D37/D40 constraint | Supersedes the no-router clause via D41 | Same supersession, custom code | Fits D37 as-is |
| Test rewrite surface | `view-transitions` unit, script units, click-flow e2e | Base/units + new router unit/e2e | Small (3a/3c only) |

## Recommendation

**Option 1 — Astro `<ClientRouter />` with `transition:persist` on the shared
dock (then top bar), `prefetch: false`, and Option 3a scroll memory as slice
S0.** Do not choose the hand-rolled router unless the owner rejects Astro's
router: ClientRouter is the framework-free, maintained path that already
handles history, redirects, FormData posts and persisted-node matching;
writing a router would reimplement the same edge cases and still need the
same script-init and shared-top-bar work, so it stops being "simple" as soon
as form actions are included. Option 3 alone is only perceived polish — it
does not persist components, which is the stated priority.

What must be true before code:

1. **Owner approves D41** superseding D37's "Reject `<ClientRouter/>`" and
   D40's no-router line, with the D37 revisit trigger (SPA shell) recorded as
   met. The rest of D37 (typed view models, streaming, no-store, no server
   islands, native VT where still used) stays. **Done (2026-12-26, issue
   #137): D41 settled.**
2. **D40's shared dock is implemented first** (`StoryDock` tab bar on
   `/stories` and `/messages` inbox) so the persisted node is one component
   with one scoped stylesheet; persistence across different top-bar
   components waits for a shared top-bar extraction. **Done (#135,
   `5a9d66d5`).**
3. **Router guardrails are in place:** `prefetch: false`; `data-astro-reload`
   on `/login` (and `/logout` if desired) and on story/comment forms whose
   redirect carries a fragment (or a verified hash-preserving fix); no
   client-side router on standalone `/invite/[id]` and `/native/callback`
   pages (they do not use Base, so already out of scope).
4. **Scripts become swap-aware and idempotent:** `astro:page-load` init for
   composer and carousel (single document/window listeners or teardown), Base
   viewport sync on page-load, dock active-tab sync, dock↔composer trigger
   binding via delegation/current-root lookup.
5. **Tests and docs move with it:** rewrite `view-transitions.unit.test.ts`
   and the script-contract units; add persistence/back-forward/scroll/sign-in
   e2e and update the click-driven flows; update D37/D40 index/revisit text
   and `docs/design/*`, `docs/shape.md`, `docs/testing.md` in the
   implementation slice (not touched here). **Docs updated by D41;
   `docs/testing.md` and tests stay for the implementation slices.**
6. **Server contract unchanged:** no route/middleware/view-model changes;
   HTML stays `private, no-store`; streaming stays for cold loads/reloads
   (D41 documents that client-side navigations buffer the streamed body and
   keep the old screen visible until the response completes).

Fallback gate: if a small spike shows persisted-dock + composer coupling or
cross-page scoped styles cannot be kept simple (or the owner rejects adding
Astro's router runtime), fall back to **Option 2 limited to GET links** plus
Option 3a/3c, explicitly accepting that POST actions still full-load the
shell.

## Status after D41 (2026-12-26)

D41 (`docs/decisions/story-screens.md`) settles Option 1: Astro
`<ClientRouter />` in `Base.astro`, `prefetch: false`, `transition:persist`
on the shared dock then the extracted shared top bar, `data-astro-reload`
guardrails (`/login`, `/logout`, story/comment POST forms with fragment
redirects), swap-aware idempotent scripts on `astro:page-load`, inner-scroll
memory (S0), and the unchanged server contract. The slices below keep their
scope and order (S0-S4); none is implemented in this docs-only change.
Resolved open questions are recorded in D41: streaming UX (old screen stays
while the streamed body buffers; S4 may add a pending affordance), fragment
redirects (`data-astro-reload`), top bar persistence (one shared top bar in
S3), and 404/500 (styled error HTML swaps like any page; status stays for
hard loads). S4 (#150) resolved the pending affordance, focus landing,
announcer titles and reduced-motion checks, and measured the router bundle
(below).

Slices landed since (implementation workspaces):

- **S0** inner-scroll memory + unit/e2e — done (#138).
- **S1** router core (Base `<ClientRouter />`, `prefetch: false`,
  `data-astro-reload` guardrails, swap-aware idempotent composer/carousel/Base
  scripts, unit + e2e rewrite) — done (#147, `8d51a897`).
- **S2** persistent dock — done (#148): `transition:persist="dock"` on the
  shared `.story-dock` element of `StoryDock.astro` (both `/stories` and the
  `/messages` inbox emit the same `data-astro-transition-persist="dock"`
  key; the page wrappers stay different); a window-guarded dock runtime
  re-syncs the active tab (`aria-current` + dot) from `location.pathname` on
  initial load and `astro:page-load` and closes an open `.dock-chooser` on
  `astro:before-swap` (defensively on page-load); the composer runtime's
  delegation/current-root lookup binds the persisted dock's triggers/inputs
  to each new page's composer root without change; the `/messages` inbox
  renders a static closed `StoryComposer` root (`action="/stories"`,
  `cancelHref="/messages"`, fresh `submissionId`) after the streamed stage so
  the chooser works on the messages tab, with posting still full-document
  (`data-astro-reload`); units (`view-transitions`, `stories-dock-composer`)
  and the new `e2e/17-persist-dock.spec.ts` cover node identity, active-tab
  sync, chooser close on nav and the messages composer flow.
- **S3** shared top bar + persistence — done (#149): `AppTopBar.astro`
  extracts the shared wordmark (`chatmo` + two-sparkle group → `/stories`,
  `aria-label="chatmo stories"`, `view-transition-name: wordmark`) and D35
  `ProfileButton` (resolved `viewer` or streamed `viewerProfile` promise,
  `current` → `aria-current="page"`) with `transition:persist="topbar"` and
  per-page metric modifiers (`variant="stories" | "messages" | "profile"`);
  `/stories` normal renders it inside the stories-owned `.topbar` wrapper
  beside the page-owned `ACTIVE NOW`/active-count row (shell parts flush
  first in DOM; flex order keeps the bar visually first and the pending
  active row flushes before the streamed profile promise), the `/messages`
  inbox and `/profile` use it directly, while the expanded-story close-link
  bar and the `/messages/<peer>` thread keep `MessagesTopBar`/their own bar
  with no matching persist key. A window-guarded `__chatmoTopbarRuntime`
  re-syncs variant classes + profile-button `aria-current` from
  `location.pathname` on initial load and `astro:page-load` (`/profile` =
  page; `/stories`, `/messages` = removed; `/dev/*` keeps server markup).
  Units (`profile-hub`, `view-transitions`, `stories-streaming`,
  `stories-dock-composer`) and the new `e2e/18-persist-topbar.spec.ts` cover
  node identity across `/stories` → `/messages` → `/profile` → `/stories`,
  aria-current on swaps/back/forward, native expanded/thread bars and
  restored persistence; dev defaults keep pixel parity and no baseline or
  manifest edits are needed. S4 polish + compose-message stay later tasks.

## Open questions / unverified

- **No running-app verification:** this workspace has no `node_modules` and
  no dev server was started; all router facts are from the Astro 7.5.3
  source tarballs. Persisted dock + composer trigger/file-input behavior and
  `aria-current` sync need a browser spike (Playwright/Chromium) before
  committing.
- **Streaming UX:** resolved in D41 - the old screen stays frozen while the
  streamed response buffers (the D37 skeleton is only seen on hard loads);
  an explicit pending `aria-busy` state is optional S4 polish.
- **Fragment redirects:** resolved in D41 - `data-astro-reload` on the
  story/comment forms (those posts already land on the expanded view without
  the dock); a verified hash-preserving handler can drop the opt-out later.
- **Scroll/focus scope:** resolved in D41 - sessionStorage offsets for
  `.messages-page`, `.thread-scroll`, `.page`, `.chat-scroll` and rail/expanded
  horizontal scrollLeft keyed by `pathname+search` (S0); DOM state/drafts are
  not persisted.
- **Top bar persistence:** resolved in D41 - slice S3 extracts one shared top
  bar/wordmark + `ProfileButton` for `/stories`, `/messages` and `/profile`
  and syncs `aria-current` on `astro:page-load`.
- **404/500 and auth expiry:** resolved in D41 - same-origin redirects work
  via fetch follow; non-2xx HTML swaps the styled error screen (HTTP status
  remains for hard loads and HTTP clients); no status-specific swap code.
- **Bundle size** of the built router with `prefetch: false` — resolved in S4
  (#150): measured from a production `pnpm build` in the S4 workspace (dev
  mode forced with `CHATMO_DEV_PLC_URL` set so the build runs without a
  production key; the build output is otherwise the production build). The
  router ships as a single file chunk,
  `dist/client/_astro/ClientRouter…​.js`: **14,884 B raw / 5,137 B gzip**
  (gzip -9), with prefetch tree-shaken off and Astro's route announcer +
  persisted-node swap machinery included. The Base body script
  (scroll-memory + swap-polish, which Astro inlines directly into the HTML
  instead of emitting as a file) is **3,355 B raw / 1,469 B gzip** as
  bundled in the build's script manifest, cross-checked against an esbuild
  minified bundle of the same entry (3,379 B raw / 1,529 B gzip). The only
  other client script file is the expanded-carousel chunk (11,882 B raw /
  4,130 B gzip). No budgets were added and bundling is unchanged.
- **D40 status:** the main-menu dock landed in #135 (`5a9d66d5`); S2 builds
  on the shared `StoryDock`.

## Decision text adopted (now in docs/decisions/story-screens.md D41)

> **D41 - Persistent shell: Astro ClientRouter and transition:persist,
> prefetch off, guardrails (2026-12-26).** Adopt Astro's `<ClientRouter />` in
> `Base.astro` with
> `prefetch: false`, keeping the D37 typed page view models, streaming shells,
> `private, no-store` HTML, and native View Transitions where they still
> apply. Persist the shared D40 main-menu dock with `transition:persist`
> across `/stories` ↔ `/messages`; persist the shared wordmark/profile button
> after extracting one shared top bar. Keep `/login`, `/logout`, and form
> posts whose redirect carries a fragment on full-document navigation
> (`data-astro-reload`) unless a hash-preserving handler is added; move
> composer/carousel scripts and the Base visual viewport sync to idempotent
> `astro:page-load` initialization; add a small sessionStorage inner-scroll
> memory script because the router tracks only document scroll.
>
> Because: the owner's 2026-12-26 priority is components persisting between
> actions for an app-like feel, and Astro's framework-free router provides
> history, redirect handling, FormData POSTs and persist matching without a
> hand-rolled router's head-style, script-hook and fallback maintenance.
>
> Supersedes: D37's "Reject Astro `<ClientRouter/>`" clause and D40's "no
> client router" line; the rest of D37 and D40 stands.
>
> Revisit when: the owner rejects the router runtime, persisted
> dock/top-bar/composer coupling cannot stay simple, HTML caching changes so
> prefetch becomes viable, or native apps (D33) take over navigation.

## Checks

- `gh issue view 136 -R liminal-assembly/chatmo --json title,body,comments`
  read the issue body.
- `npm pack astro@7.5.3` and `npm pack @astrojs/runtime@0.1.5` in `/tmp`
  inspected the installed-version router/swap/prefetch sources (workspace has
  no `node_modules`).
- `node scripts/check-doc-links.mjs` run from the workspace root after
  writing this note and the `plan/README.md` row.
