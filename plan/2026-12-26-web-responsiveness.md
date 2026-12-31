# 2026-12-26 - Web responsiveness plan (measure, remove waits, then choose architecture)

Status: **closed — Slices 0–5 shipped on `main` (Slice 0 #154; Slice 1 #156;
Slice 2a #157; Slice 2b #158; Slice 3 #159; Slice 4 #160; Slice 5 #161).
Slice 6 was settled on 2026-12-27 on Option 1: keep Astro SSR/BFF with
framework-free progressive JSON mutations.** The measurement gate is `main`
`c7ddde48` / report commit `b176909263e6` (see the post-Slice-5 numbers below).
Evidence issue: [#154](https://github.com/liminal-assembly/chatmo/issues/154).

## Intent

Make chatmo feel immediately responsive without weakening settled contracts:

- pressing a control gives visible acknowledgement quickly;
- dock/page changes reach useful content without a dead pause;
- the server reads and writes only the data each action needs;
- Astro SSR, `private, no-store` personalized HTML, PDS-backed authority and
  no-JS fallbacks remain unless measured evidence triggers a new decision.

The leading hypothesis is: **repeated request read graphs, serial PDS/space
fan-out and GET-triggered maintenance dominate signed-in waits; React is not yet
implicated and would not remove those network trips.** Slice 0 must be able to
falsify this hypothesis.

## Evidence and provenance

### Source-verified on `d0719f9`

- Astro 7.5.3 `ClientRouter` buffers the complete HTML response with `res.text()`
  before swapping (D41; `plan/2026-12-26-persistent-shell.md`). Streaming helps
  hard loads, but client navigation waits for the complete document.
- Personalized app HTML remains `private, no-store`; prefetch is disabled.
- `getStoryFeed` reads mutual spaces in a serial loop
  (`src/server/space.ts:1653-1697`). Friend candidates and friend profiles are
  also serial (`src/server/space.ts:2791-2810`, `2861-2864`), as is candidate
  mutual verification in the DM inbox (`src/server/space.ts:2207-2216`).
- `resolveViewer` restores OAuth once (`src/server/space-view.ts:525-558`), then
  service methods may restore again (`src/server/space.ts:1319-1332`). Several
  page promises repeat reconciliation/verification underneath each other.
- Pending navigation changes `aria-busy`, explicitly with no visual change
  (`src/layouts/swap-polish.ts:1-15`, `69-92`). Native mutation paths are POST,
  redirect, reread and rerender; no optimistic reconciliation exists.

### Existing mitigations that workers must not “discover” or regress

- DM outbox reads use bounded concurrency 4 (`src/server/space.ts:244-248`,
  `2230-2250`).
- Public profile lookups use bounded concurrency and inflight dedupe
  (`src/server/public-profiles.ts:330-331`, `460-509`).
- Space credential minting is process-cached and deduplicates pending mints
  (`src/server/space.ts:255-259`, `1334-1373`).
- The inbox memoizes profile lookups across rows and recipients
  (`src/pages/messages/index.astro:76-127`).

### Post-Slice 2a telemetry and bottleneck breakdown

After Slices 1 (`647cc155`) and 2a (`235b9712`), request-local dedupe and
bounded concurrency are in place, leaving two main latency contributors:

- **Server/PDS wait (~250–836 ms local):** synchronous GET side effects
  (`reconcileOwnFriendChanges`, `repairOwnDirectMembership`,
  `deleteExpiredStories`, `syncOwnProfileCopy`), zero cross-request
  viewer-partitioned read cache, and full `POST -> 302 -> reread` round-trips
  (`~882 ms` local DM send).
- **ClientRouter buffering and swap floor:** `ClientRouter` buffers the full
  HTML response with `res.text()`, hiding D37 streaming shells on soft
  navigation, and `stories.astro` eagerly loads comments across all slides.
  Warm `browser-router` swaps show a `~110–170 ms` floor measured in
  `astro dev`, so `serverBuild: "standalone"` (`scripts/start.mjs`) needs
  measurement before judging the swap floor.

### Reported probe data, not a before/after benchmark

- The 2026-12-26 read-only fake-mode probe reported 15-21 ms document fetches and
  about 45-160 ms ClientRouter lifecycle. First-route story assets/CSS/JS added
  work. This was a dev-mode observation, not a production benchmark.
- The D39 production smoke at commit `708a3c3f` reported `/messages` at 91-143 ms
  TTFB and 606-891 ms load/content-ready for one mutual. The smoke notes that the
  browser was cold while BFF/probe caches may have been warm
  (`plan/2026-12-26-d39-live-smoke.md:32-35`, `74-77`). This repo plan is at
  `d0719f9`; do not use the numbers as a clean before/after comparison.

## Decision constraints

### Hard constraints

- Reports never include DIDs, cookies, OAuth state, handles, record payloads,
  tokens or storage-state contents. Browser reports use route shapes, fixture
  labels and aggregate counters only.
- Do not add timing assertions to default CI/e2e until variance is understood.
  Never weaken correctness tests to satisfy a timing gate.
- Do not weaken mutual authorization, generate local screenshot baselines,
  change scopes or bypass PDS behavior for a faster benchmark.
- Keep native form/redirect behavior without JavaScript. Client enhancement is
  progressive and reconciles to canonical server state.
- Any cross-request cache is viewer-partitioned, bounded, disposable and never
  authority. It cannot answer another member's request.
- Preserve D34 security semantics: authoritative evidence remains the two PDS
  halves; unverifiable state must fail closed for the read.
- GET-side-effect changes require an explicit recovery/freshness decision; a
  performance slice may not silently delay repair, cleanup or invite recovery.

### Soft preferences

- Preserve Astro/vanilla JS if the evidence supports it.
- Prefer request dedupe and bounded fan-out to new services or frameworks.
- Keep feedback “smooth, satisfying, unobtrusive”; no explanatory hint copy.
- Use receding-horizon slices rather than one large rewrite.

## Slice 0 required read map

#154 must name, for every core route, the hot read graph before recommending a fix.

| Route | Read graph to attribute | Existing mitigation | Leading duplicate/serial hypothesis | Counters required |
|---|---|---|---|---|
| `/stories` | feed, own half, mutual rosters/stories/authors/comments, viewer profile | profile/public/profile caches, credential reuse | serial mutual loop, repeated own-half/reconciliation/profile work | session restores, own-half reads, mutual verifies, story/author/comment PDS calls |
| `/messages` | friends, direct threads/outboxes, peer probes, row/recipient profiles | bounded outbox concurrency, peer-probe cache, recipient profile memo | duplicate concurrent friend verification, repeated restore/reconcile | verifies, probes, probe hits/misses, own-half reads, profile lookups |
| DM thread | mutual gate, own/peer outboxes, viewer/peer profile | direct probe cache, credential reuse | POST redirect → full reread; repeated verify/profile/restore | writes, probe hits/misses, list calls, response/fragment bytes |
| `/profile` | friends, viewer profile, home card | public profile cache | sequential friend/profile/home/read preparation | own-half reads, mutual verifies, profile/home calls |
| `/profile/home` | profile, home record/media, builder render | space/media reads reused where available | independent reads that may run serially | profile/home/blob calls and cache state |

## Required metrics and scenarios

Reports include commit, browser/version, origin class (fake/local/production),
route shape, fixture shape, warm-up/run order, process restart state and raw
samples. Report p50/p95 plus sample count; no single percentile substitutes for
raw data and variance.

### Cold/warm axes

State each axis explicitly:

- browser HTTP cache and route modules/CSS;
- BFF process caches (mutual, direct probe, public profile, credentials);
- OAuth token state and space credential mint state;
- local PDS process/state;
- fixture record/cardinality state.

A new Playwright context controls browser state only; it does not make the BFF or
PDS cold.

### Browser metrics

For hard loads and client navigations:

- click/action time;
- acknowledgement event time (baseline currently means no visible change unless
  the page already supplies one);
- request TTFB/transfer/bytes;
- `astro:before-preparation`, `after-preparation`, `before-swap`, `after-swap`,
  `page-load` times;
- DOMContentLoaded, load, first paint, FCP;
- route-specific content-ready marker for success, empty and error states;
- asset/image completion separately from content-ready;
- for mutations, optimistic/pending time, canonical response and rollback time.

### Server metrics

Use a development-only structured trace transport. Gate the entire helper and
hooks on `import.meta.env.DEV && process.env.CHATMO_PERF_TRACE`; Astro must
eliminate this path from production builds. Initialize an `AsyncLocalStorage`
request context in `src/server/perf-trace.ts` from `src/middleware.ts`, then flush
one NDJSON record after the response body finishes streaming to
`CHATMO_PERF_TRACE_FILE` (or stderr with a `[perf-trace]` prefix). `middleware.ts`
adds only the gate + wrapper; production requests stay a no-op. Do not add a
trace endpoint.

Playwright sets an opaque random `x-chatmo-perf-req` header on local/fake runs;
the server echoes only that random id into the NDJSON line for correlation. Do
not use a DID, cookie, handle, token or route value as the id. Live mode is
browser-only unless the owner separately approves telemetry.

`Server-Timing` alone is insufficient because hard-load response streaming may
flush headers before slow work completes. The plan deliberately supersedes
issue #154's earlier `Server-Timing` wording.

Spans/counters:

- session resolve/OAuth restore;
- friend reconciliation and own-half repair;
- own-half/other-half reads;
- mutual verification hits/misses;
- stories/feed/comments;
- inbox/thread/direct probes and cache hits/misses;
- profile/home lookups;
- credential hits/mints;
- outbound PDS/space requests by stable operation label;
- page/view-model rendering.

No trace endpoint or stored trace may expose identity or payload values.

### Scenario matrix and server mode

Record `serverBuild: "dev" | "standalone" | "live"` in every report.

- **Fake:** run `astro dev` with `CHATMO_DATA=fake` outside netns at a free
  `http://127.0.0.1:<port>`; unset `CHATMO_DEV_CERT_DIR`, `CHATMO_DEV_CA` and
  `CHATMO_DEV_PLC_URL`, matching `scripts/dev-preview.mjs`. Benchmark the existing
  populated fake fixture (6 mutuals and 1 DM thread). Do not add a fake 0-mutual
  toggle in Slice 0.
- **Local:** run inside `scripts/dev-netns.sh` (or a sibling `--perf` branch) on
  `chatmo.localtest.me:443` with the seeded PDS. Benchmark Dave (0 mutuals) and
  Alice (2 mutuals, a Bob thread and home). Do not add a 1-mutual fixture for
  Slice 0 unless #154 is reopened with that explicit scope. Label whether the
  local run uses Astro dev or a standalone build; never conflate Vite dev
  transform time with production SSR.
- **Live:** read-only GETs and client navigations only. Hard-refuse mutations.
  Reuse `CHATMO_LIVE_STATE_A` / `statePathFor('A')`; emit `SKIP` when absent.
  Live mode has browser timing but no server NDJSON trace without separate owner
  approval.

Run one isolated DM send in fake/local mode only: Alice → Bob,
`POST /messages/<peer>` → redirect → reread. Restart/reseed between mutation
trials or report one isolated sample after all read samples; never accumulate
records across repeated trials.

State all cold/warm axes explicitly:

- browser cache + route modules/CSS;
- BFF process caches;
- OAuth token/space credential state;
- local PDS process/state;
- fixture record/cardinality state.

A new Playwright context only controls browser state. For the pilot report use:
- cold browser + cold BFF/PDS: fresh app + PDS + browser, first visit;
- cold browser + warm BFF/PDS: new browser context, same running app/PDS;
- warm browser + warm BFF/PDS: repeated soft-nav actions in one context, with one
  warm-up excluded. Increase sample count only after the variance is known.

Core routes: `/stories` rail and expanded story, `/messages` inbox and one
thread, `/profile`, `/profile/home`, and `/home/<actor>` where fixture data
supports them.

## Execution slices

### Slice 0 — repeatable baseline harness (#154; no optimization)

**Goal:** make the delay attributable.

Allowed paths are deliberately narrow:
- `package.json`;
- `scripts/perf-web.mjs` (or `scripts/performance/**`) plus one `--perf` branch in
  `scripts/dev-netns.sh` if needed;
- `src/server/perf-trace.ts` and `src/server/perf*.unit.test.ts` (pure tests must
  live under `src/**/*.unit.test.ts` so Vitest runs them), plus minimal gated hooks
  in `src/middleware.ts`, `src/server/space-view.ts`, `src/server/space.ts`, and
  `src/server/public-profiles.ts`;
- `docs/testing.md` and `docs/development.md`;
- `test-results/perf/` artifacts only (gitignored; never commit reports).

Do not touch `src/pages/**`, `src/components/**`, `src/layouts/**`,
`src/server/fake-space.ts`, `e2e/__screenshots__/**`, `.github/workflows/**`, or
application/design behavior. Reuse existing DOM markers: `[data-stories-stage]`,
`[data-messages-stage]`, `[data-thread-stage]`, `.friends-layout` and
`.home-editor-stage`.

1. Add a documented manual command such as `pnpm perf:web --mode fake|local|live`.
2. Emit JSON and a compact terminal/Markdown report with p50/p95 and raw samples.
3. Record browser, BFF and PDS cache/process state plus `serverBuild` and a
   fixture label.
4. Add stable span/counter names and the opaque request-id transport described
   above. Trace one request only after its streamed body completes.
5. Normalize every URL before storage/printing: `did:*` → `:did`, CIDs → `:cid`,
   `/home/<actor>` → `/home/:actor`, strip query values except allowlisted shape
   keys such as `compose=1`/`carousel=1`, and omit hostnames, storageState paths,
   cookies, handles and tokens. Unit-test the sanitizer.
6. Add pure unit tests for aggregation, percentile calculation, redaction,
   scenario parsing, URL normalization and report formatting under
   `src/**/*.unit.test.ts`.
7. Measure the one bounded DM-send path only after read samples, with fresh/
   isolated local/fake state; live mutations are refused.
8. Pilot enough samples to estimate variance; no default CI timing budget.

Checks:
- `nix develop -c pnpm check`;
- `nix develop -c pnpm test` (including new unit tests, protocol and node);
- `nix develop -c pnpm perf:web --mode fake --samples 3`;
- `nix develop -c pnpm perf:web --mode local --samples 3`;
- `nix develop -c pnpm perf:web --mode live --samples 3` reports a clean `SKIP`
  when saved state is absent;
- `node scripts/check-doc-links.mjs` and `nix develop -c pnpm design:check`;
- targeted `TMPDIR=/tmp nix develop -c pnpm e2e e2e/02-http.spec.ts
  e2e/12-messages.spec.ts e2e/14-router.spec.ts`, followed by one full
  `TMPDIR=/tmp nix develop -c pnpm e2e` because tracing touches shared server
  runtime paths.

**Acceptance:** a worker can identify the top delay category and dominant
operation count for the target routes without reading secrets. Fake mode must not
be used to infer PDS latency. Soft navigations report FCP as `null` and record
Astro lifecycle/content-ready events instead; currently only `aria-busy` provides
an acknowledgement event, not a visual state.

### Slice 1 — request-local deduplication

**Goal:** remove duplicate work inside one request, with no cross-request
freshness change.

- scope a request context by viewer DID;
- share OAuth/session, `readOwnHalf`, friend-state/reconciliation and mutual
  verification promises for that render;
- dedupe concurrent inbox/friends/profile verification;
- share profile lookups between rows and components;
- keep canonical mutation results from being incorrectly masked by pre-write
  request state.

`Slice 1 is low blast radius, not “zero risk.”` Reuse exact method/results only
inside one request; invalidate or bypass the request-local value after a write
that can change it. No authorization evidence crosses request boundaries.

**Acceptance:** targeted outbound-call/span counts fall while behavior, fallback
and authorization tests remain identical.

### Slice 2a — bounded parallelism

**Goal:** stop mutual/profile count from creating a serial ladder without adding
stale reusable state.

- reuse a bounded helper (initial cap 4, then tune with evidence);
- parallelize independent per-mutual reads and page-level independent profile,
  friends, home and feed reads;
- use all-settled/error isolation so one peer still degrades only one row;
- verify PDS error/rate behavior.

A one-mutual benchmark is expected to be no worse; improvement may only appear
as mutual count grows.

**Acceptance:** p50/p95 improve in the several-mutual scenario, outbound-call
count stays bounded and proportional, and per-peer error/fallback semantics hold.

### Slice 2b — visible navigation pending

**Goal:** acknowledge input immediately even while PDS work remains.

- show a small unobtrusive pending state from `astro:before-preparation`;
- disable the activated control without shifting layout;
- preserve focus, `aria-busy`, announced route state and reduced motion;
- do not couple this to optimistic protocol work.

**Acceptance:** action-to-visual acknowledgement is near one paint in the test
browser; failures and aborted/superseding navigations cannot leave a stuck state.

### Slice 3 — reconciliation and GET-side-effect policy (#159)

**Goal:** decide which maintenance is urgent, and make routine reads predictable
before adding reusable caches or prefetch. Policy is documented in
`docs/friends.md#get-side-effect-policy-web-bff-159`.

| Action | Trigger | Policy & bounds | Invalidation / concurrency | Test oracle |
|---|---|---|---|---|
| `reconcileOwnFriendChanges` (local checks + `repairOwnHalf`) | `/stories`, `/messages`, `/profile`, `getFriendsState` | Local SQLite checks run synchronously on `/stories`, `/messages`, `/profile` (0 PDS calls when empty). `repairOwnHalf` is gated by a per-viewer `clock()`-based 5-minute cooldown on `/stories` and `/messages`, and runs unconditionally on `getFriendsState`. | Cooldown invalidated on local friend writes. | D34 fixture, accept/ack race, and live contract |
| `maybeCleanupOwnHalf` (D34 grace probes) | `/stories`, `getFriendsState` | Fail-closed `verifyMutual` on every read; `readOtherHalfDetailed` during the 24h D34 grace window gated by a per-pair `clock()`-based 60s probe cooldown. | Keyed by `(viewerDid, peerDid)`; errors never advance cleanup. | D34 grace/cleanup tests |
| `repairOwnDirectMembership` | `/messages/[did]` thread GET | Bounded `(did, peerDid)` verified-membership cache; on miss, check `manager.getMembers()` and write `putMembers` only if `peerDid` is missing. | Invalidated on `unfriend`, `removeFriendFromDirectSpace`, `sendDirectMessage`. | membership/revocation tests |
| `deleteExpiredStories` | story feed / profile GET | Awaited only when `cleanup.length > 0`. | Deletes bound-parallelized (`SPACE_READ_CONCURRENCY`). | expiry/property tests |
| `syncOwnProfileCopy` & `fanOutOwnProfileCopy` | profile / friend actions | `syncOwnProfileCopy` removed from `getFriendsState` critical path (driven from `putProfile` + `applyOwnHalf` / `acceptInvite`, or non-blocking best-effort). | `fanOutOwnProfileCopy` bounded with `mapBounded(..., SPACE_READ_CONCURRENCY)`. | profile precedence/copy tests |
| `stories.astro` expanded-carousel comments | `/stories` GET & slide navigation | Selected-slide-only SSR + authenticated `GET /api/stories/comments` on slide navigation. | Enforces mutual-rule & roster checks per request. | story comment & mutual-gate tests |

**Prefetch nuance:** `astro.config.mjs` stays `prefetch: false` until Slice 4.
`ClientRouter` uses `fetch()`, and `Cache-Control: no-store` blocks standard HTTP
cache reuse for prefetched HTML. Speculative prefetch therefore requires either
a short-lived in-memory client document cache or Speculation Rules, and remains
unsafe until both Slice 3 (GET side-effect policy) and Slice 4
(viewer-partitioned invalidation) are done.

**Acceptance:** routine GET effects are explicit, security gating is never
delayed, and idempotent recovery survives crash/retry with documented deadlines.

### Slice 4 — short-lived read caches after invalidation policy

**Goal:** improve repeat navigation without stale security/freshness ambiguity.

Invalidation and freshness policy is documented in
`docs/friends.md#short-lived-read-cache--invalidation-policy-web-bff-160`:

- **Local friend accept / unfriend / invite ack** (`acceptInvite`, `unfriend`,
  `applyOwnHalf`, `repairOwnHalf`, legacy/outgoing acks): synchronous
  invalidation + `viewerEpoch` bump for both sides; no SWR.
- **Invite create / cancel / decline** (`inviteFriend`, `cancelInvite`,
  `declineInvite`): synchronous `friendsStateCache` +
  `invalidateFriendReadCaches`; no SWR.
- **Profile save** (`putProfile`): synchronous `avatarCacheEpoch`,
  `ownProfileCache`, subject `peerProfileCache`, `feedEpoch` /
  `storyFeedCache` invalidation; no SWR for own/space profile
  (`public-profiles.ts` retains SWR for public Bluesky fallback only).
- **Home save / delete** (`putHome`, `deleteHome`): synchronous `ownHomeCache` +
  subject `peerHomeCache` invalidation; no SWR.
- **Story create / expired story delete**: synchronous `storyFeedCache` +
  `feedEpoch` invalidation (`listStoryComments` stays uncached); no SWR.
- **DM send / delete**: synchronous `directProbeCache`, `directThreadCache`
  (both directions), `directThreadsCache` (both directions), and
  `ownDirectSpaceUrisCache` invalidation; no SWR.
- **Counterpart external change**: bounded `clock()` TTLs (5s–30s);
  `verifyMutual` always runs fail-closed before serving gated reads
  (`directThreadCache`, `peerHomeCache`); no SWR on mutual gate, DMs, or feed.
- **Grace cleanup** (`maybeCleanupOwnHalf`): synchronous removal invalidation +
  `viewerEpoch` bump; no SWR.
- **Session revocation / auth lifecycle** (`logout`, `signOutEverywhere`,
  `oauth/callback`, `resolveViewer` error/miss): `clearViewerCaches(did)`
  clears `invalidateVerifiedOAuthSession(did)`, `spaceCredentialCache`, and
  viewer caches (`restoreVerifiedOAuthSession` stays request-local only).
- **Process restart & `clock()` TTL expiry**: in-memory only, disposable,
  deterministic `clock()` expiry.
- **`astro.config.mjs` prefetch**: stays `prefetch: false` in Slice 4.

**Acceptance:** repeat-navigation improvement is demonstrated with mutation,
counterpart-change and stale-cache fault cases. A correctness failure retracts
the cache while retaining Slices 1-2.

### Slice 5 — canonical mutation response and optimistic UI

**Shipped:** #161 on `main` at `c7ddde48` (2026-12-27). D44 generalized
`submissionId` explicit rkeys for message/comment mutations, kept no-JS redirects,
and reconciled enhanced JSON mutations to canonical server state.

**Goal:** acknowledge actions immediately and avoid full POST→redirect→reread when
the canonical result can be updated directly.

**Implementation:** D44 uses `submissionId` as the explicit PDS rkey for DM sends,
story comments and DM delete replay. The server remains authoritative: enhanced
same-origin POSTs receive canonical JSON, while no-JS forms keep `302` redirects.
Vanilla-TypeScript mutation helpers optimistically append/send/delete and reconcile
or roll back once against the canonical result.

The implementation is intentionally separate from profile saves and other
profile-copy fan-out; those remain protocol/pipeline work rather than UI-state
assumptions.

**Acceptance:** replay/conflict/idempotent-delete and fixed JSON status coverage
live in unit/protocol suites; optimistic send/delete/comment behavior plus
rollback, timeout, offline, no-JS and comment-loaded fallback live in E2E.

### Slice 6 — architecture decision after telemetry

**Settled decision (2026-12-27): Option 1 — stay on Astro SSR/BFF with
framework-free progressive JSON mutations.** This is not a new framework or
service migration. Keep the existing request-model fixes, bounded reads,
viewer-partitioned short-lived caches, no-JS redirects and progressive
vanilla-TypeScript mutation reconciliation.

### Post-Slice-5 measurement gate

Verified at `main` `c7ddde48` / report commit `b176909263e6`, Chromium
159.0.8154.107, `serverBuild: "dev"`, with warm browser + warm BFF unless noted.
The fake fixture is 6 mutuals/1 thread; local is seeded Alice (2 mutuals/1
thread) and Dave (0 mutuals). Local PDS state is in-memory PDS evidence; fake
mode is not PDS evidence.

| Mode | Route | p50 | Document p50 |
|---|---|---:|---:|
| Fake (n=5) | `/stories` | 201.25 ms | 19.1 ms |
| Fake (n=5) | `/messages` | 197.60 ms | 14.2 ms |
| Fake (n=5) | `/messages/:did` | 178.40 ms | 14.6 ms |
| Fake (n=5) | `/profile` | 174.09 ms | 12.6 ms |
| Local Alice (n=3) | `/stories` | 204.87 ms | 36.9 ms |
| Local Alice (n=3) | `/messages` | 369.12 ms | 189 ms |
| Local Alice (n=3) | `/messages/:did` | 324.01 ms | 86.4 ms |
| Local Alice (n=3) | `/profile` | 237.60 ms | 41.6 ms |

The isolated local mutation was 110.68 ms for
`POST -> redirect -> reread` on Alice → Bob; fake was 110.04 ms. The fake and
local reports remain single-process/dev observations, not production benchmarks.

**Rationale:** the post-Slices-1–5 state removes the dominant request-model
and mutation-round-trip costs enough to keep the least-commitment architecture.
The remaining warm-navigation costs are mostly route/document and browser
lifecycle work, while cold local state is still PDS/space dominated. No evidence
justifies a framework migration or a sync/index service. Option 2 remains
available as an implementation means only if a later measured partial-update
need appears.

Verified architectural conclusions from the post-2a and Hydrogen review:

- **Reject Astro Server Islands (`server:defer`):** incompatible with View
  Transitions (`withastro/astro#12406`), fires extra round-trips re-entering
  `resolveViewer`, and adds prop-serialization overhead.
- **Defer Preact/Solid islands and D33 browser-held public OAuth:** chatmo's
  interactive surfaces (`StoryExpandedCarousel` vanilla TS, `StoryDock`, forms)
  are already lightweight without hydration overhead, and D33 only removes 1
  BFF hop while leaving N mutual PDS fan-outs plus CORS/XSS/DPoP complexity.
- **Standalone build measurement gate:** measure `serverBuild: "standalone"`
  (`scripts/start.mjs`) after Slices 3–5 before judging `ClientRouter`'s swap
  floor or considering native MPA `@view-transition` + `<link rel="expect">` +
  `Speculation-Rules`.

Options, in least-commitment order:

1. **Stay Astro/BFF with request-model fixes:** the default path.
2. **Framework-free partial response/fragment updates:** small authoritative
   POST responses, preserving ClientRouter navigation.
3. **Client-side read cache only:** an exclusivity/retention decision if
   persisted; separate from server cache and from any framework.
4. **Native MPA `@view-transition` + `<link rel="expect">` + `Speculation-Rules`:**
   evaluate only if standalone `ClientRouter` swap-floor telemetry after
   Slices 3–5 justifies replacing `ClientRouter`.
5. **Selective Preact/Solid/React islands (deferred):** only if surfaces
   later show long-lived local state/optimistic reconciliation bottlenecks
   that vanilla TS cannot absorb.
6. **Turbo/htmx-style partial HTML:** choose it only as an implementation means
   for the measured partial-update need; do not add it merely as a library.
7. **Browser-held public OAuth/direct PDS client (deferred):** a D33-scale
   trust/session/CORS/DPoP migration that only removes 1 BFF hop while leaving
   N mutual PDS fan-outs.
8. **Sync/index service:** high-leverage/high-blast-radius; D39 names inbox
   fan-out as a revisit trigger, but it challenges authority/retention decisions.
9. **Full SPA/framework migration:** last resort if route-state needs persist
   after all existing-architecture options are measured and exhausted.

## Discriminating branch rules

- Fake swap high + document fetch low → route assets/scripts/swap lifecycle,
  not PDS code.
- Repeated session/own-half/mutual spans → Slice 1 request-local dedupe.
- Many serial external calls → Slice 2 bounded concurrency.
- Few individually slow calls → parallelism yields little; caching/topology or
  direct-client investigation is more relevant.
- TTFB low but content-ready high → slow body/read graph amplified by
  ClientRouter buffering.
- Write fast but POST→redirect→reread slow → authoritative fragment/JSON
  response and/or optimistic protocol.
- Browser state management remains the limit after network/response work is
  fixed → then evaluate an island/framework.
- A cache wins latency but freshness/security tests fail → remove that cache;
  retain request-local dedupe and bounded parallelism.

## Worker ownership and reports

Use one worker/issue/workspace per slice. Workers edit only the allowed files
named in the slice and propose follow-ups rather than opening issues. Never push
or move bookmarks; edit, `jj describe`, and report workspace/change id. #154
owns no `.astro`, component, layout, D42/profile UI, workflow, fake-space,
manifest or screenshot files.

Each report includes:

- exact command/scenario and cache/process state;
- before/after p50/p95, raw sample path and call counts;
- authorization/freshness/side-effect change, if any;
- focused checks plus full required project checks;
- unresolved uncertainty and the next discriminating experiment.

Integration follows `chatmo-ws/COORDINATION.md`: fetch/rebase, one integrator,
exact-head CI + Deploy + Security + CodeQL, then teardown.

## Suggested issue sequence

1. **#154** — Slice 0 read map + baseline harness *(shipped)*.
2. **#156 (`647cc155`)** — Slice 1 request-local dedupe *(shipped)*.
3. **#157 (`235b9712`)** — Slice 2a bounded parallelism *(shipped)*.
4. **#158** — Slice 2b visible pending *(shipped)*.
5. **#159** — D34 reconciliation/GET-side-effect policy *(shipped)*.
6. **#160** — Short-lived read cache and invalidation policy *(shipped)*.
7. **#161** — Canonical mutation response + idempotent optimistic UI *(shipped)*.
8. **Slice 6** — Settle architecture after post-Slice-5 telemetry *(closed: Option 1)*.

## Out of scope

- unread/receipts/push, group chat, attachments and E2EE;
- native performance parity except where a shared protocol fix directly applies;
- framework selection as a goal in itself;
- replacing PDS-backed state with a chatmo message/friend database;
- visual redesign/tokens/baselines unless a UI slice changes visible states;
- public production telemetry or third-party analytics.
