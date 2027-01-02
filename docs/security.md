# Security

Status: current

What protects this repository, and how to check it locally.

## Policy

`SECURITY.md` at the root: private vulnerability reporting through GitHub, and
what is in scope (credential leaks, non-member access, injection). Never file a
security issue publicly.

## In CI

| Workflow | Job | What it catches |
|---|---|---|
| `ci.yml` | check | typecheck (`astro check`), design manifest check, routing tests, secretless `pnpm build` and `node --check` on the Cloudflare deploy scripts - the app must compile clean |
| `ci.yml` | test | unit (Vitest), protocol (in-process dev-env PDS) and node (lexicon/payload, Cloudflare deploy and Worker) suites |
| `ci.yml` | native | root frozen-lockfile install (the generated `src/lexicons/` import `@atproto/lex`) and the `native/` package: frozen-lockfile install, Vitest (`pnpm --dir native test`) and production build (`pnpm --dir native build`); no Android SDK/Gradle |
| `ci.yml` | e2e | Playwright browser flow against the seeded local PDS fixture |
| `ci.yml` | screenshots | stories visual screenshots compared with the Linux CI baselines |
| `ci.yml` | docs | relative markdown links resolve (`scripts/check-doc-links.mjs`) |
| `security.yml` | secrets | **gitleaks** over full git history: committed keys, tokens, passwords |
| `security.yml` | dependencies | **pnpm audit --prod** for the root web package and `native/` (frozen install + `pnpm --dir native audit --prod`) |
| `security.yml` | actions | **actionlint**: malformed or unsafe workflow syntax |
| `codeql.yml` | analyze | GitHub **CodeQL** (javascript-typescript, security-and-quality) |
| `deploy.yml` | deploy | after a push to `main` or a manual dispatch and all required checks are green on the target commit, checks out that exact SHA, builds it without production app secrets, deploys the Cloudflare edge assets/Worker/routes with the production environment `CLOUDFLARE_*` secret/vars on that step only, then SSH-deploys that commit to the production VPS (production secrets `DEPLOY_*`) |
| `dependabot.yml` | - | weekly grouped PRs for npm (root and `/native`) and GitHub Actions |

Code scanning comes from `codeql.yml` on push, pull requests and a weekly
schedule. `.github/scripts/ci-routes.mjs` is the shared policy for `ci.yml`,
`security.yml`, `codeql.yml` and `deploy.yml`: for push and pull request events
it compares the base and head commits, then emits the ten route booleans; schedule
and manual/workflow-dispatch events run everything conservatively. Missing refs,
shallow/unavailable git history, malformed input and an unrecognized path fail
open to full coverage. The policy is pure and tested by
`.github/scripts/ci-routes.test.mjs`.

The workflows never use workflow-level `paths` filters. Every required job still
completes with its existing check-run name; when its route is false, its expensive
steps are skipped and an explicit fast-success step reports a green no-op instead
of making the check disappear. Gitleaks is deliberately universal for pushes and
pull requests and keeps its full-history scheduled run. CodeQL similarly keeps
`analyze (javascript-typescript)` present, but skips init, autobuild and analyze
together on irrelevant paths. Scheduled and manual CodeQL/security runs are full
coverage.

`deploy.yml` uses the same router. Documentation, native-only and CI-only pushes
finish green without SSH or service restart; production-affecting pushes wait for
all ten exact-commit required checks, including `native`, to report `success`
before using the existing SSH/health-check path. A manual dispatch deploys only
from `refs/heads/main` (any other ref fails before waiting) and runs the same
wait on the dispatched commit; it has no check-wait bypass, so missing or
pending checks keep it waiting up to 15 minutes and a failed check fails the job
before SSH. When a check name has multiple runs on the target commit (re-runs),
the newest run is selected deterministically by the highest check-run id across
all API pages.

After the check wait, `deploy.yml` checks out the exact target SHA with
`persist-credentials: false` and runs `pnpm install --frozen-lockfile` (with
`PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1`) and `pnpm build` without production
application secrets. It then runs `node scripts/cf-assets.mjs` with
`CLOUDFLARE_API_TOKEN` (production environment secret) and
`CLOUDFLARE_ACCOUNT_ID`/`CLOUDFLARE_ZONE_ID` (production environment
variables) supplied only in that step's environment, before the existing SSH
step. Every new step is gated on `needs.routes.outputs.deploy == 'true'` and
the check wait, so a non-deploy push stays a green no-op. The Cloudflare token
is scoped to Account Workers Scripts Edit, Zone Workers Routes Edit and Zone
Read for the chatmo account and zone only; Cloudflare cannot scope a token to
one script, so this token has write access to Workers in that account and must
be rotated if leaked. The script prints only counts, route patterns and
sanitized Cloudflare error messages, never the token, upload JWTs, headers,
response bodies or base64 asset content. Because the Cloudflare step runs
before SSH, a token outage or Cloudflare API failure blocks the production
deploy while the origin remains unchanged; manual rollback deletes the five
`chatmo-assets` routes and Worker script (see `docs/development.md`).

Branch protection on `main` requires all ten check contexts on an
up-to-date branch: the six `ci.yml` jobs (`check`, `test`, `native`, `e2e`,
`screenshots`, `docs`), the three `security.yml` jobs (`secret scanning
(gitleaks)`, `dependency audit (pnpm)`, `workflow lint (actionlint)`) and
`analyze (javascript-typescript)`.

Repository settings that back this up: secret scanning and push protection,
Dependabot alerts and security updates, private vulnerability reporting for
`SECURITY.md`, `sha_pinning_required` for actions, delete-branch-on-merge, and
the GitHub `production` environment (deployment branch policy limited to
`main`, with `deploy.yml` environment secrets `DEPLOY_HOST`, `DEPLOY_USER`,
`DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS` and `CLOUDFLARE_API_TOKEN`, plus
environment variables `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_ZONE_ID`; the
deploy key is only trusted by the VPS `deploy` user, with passwordless sudo
limited to `systemctl` for `chatmo`). The static edge Worker source lives in
`cloudflare/chatmo-assets-worker.mjs` with the upload script in
`scripts/cf-assets.mjs`; neither contains credentials.

`ci.yml` runs `step-security/harden-runner` (egress monitoring). Every workflow
declares minimal `permissions:` (`contents: read` unless a job needs more),
sets `persist-credentials: false` on checkout, and pins each action to a commit
SHA with its tag in a comment (Dependabot updates the pins).

## Secret scanning config

`security.yml` runs gitleaks over full git history with the repo-root
`.gitleaks.toml` (picked up by gitleaks auto-detection, no flags needed). The
config extends the default ruleset (`[extend] useDefault = true` - nothing is
disabled) and adds exactly one rule-scoped allowlist: the `generic-api-key`
rule ignores secrets shaped like an AT Protocol TID (`^[a-z0-9]{12,13}$`:
12-character synthetic keys and 13-character TID-shaped keys). Those are the
record keys in `fixtures/feed.json`, `fixtures/messages.json`,
`scripts/seed.mjs` and the server unit tests, which gitleaks otherwise reads
as high-entropy API keys (key name contains "key", entropy ~3.58).

Decision: an allowlist, not `.gitleaksignore` fingerprints - ignore entries
embed commit SHAs and break on every jj rebase. Rule-scoped and TID-shaped
only: no global rule disabling, no broad paths.

Keep future edits in the same shape:

- Allowlists stay scoped to one rule and TID-shaped; a real secret is not a
  bare 12-13 char lowercase-alnum TID-shaped value (a hex `api_key` still
  trips the scan - negative control verified 2026-12-19).
- Allowlist regexes target the extracted secret: `regexTarget: match`/`line`
  only apply in git-history scans, so a line-based allowlist would leave the
  same findings in `gitleaks dir` runs.

## Native clients (D33, D36)

- Native apps are public OAuth clients (`token_endpoint_auth_method: none`,
  PKCE + DPoP). The public client metadata is served at
  `/native/client-metadata.json` and the Android App Links file at
  `/.well-known/assetlinks.json`; neither contains a client secret, token,
  key material or hard-coded signing fingerprint. `assetlinks.json` is driven
  by `CHATMO_ANDROID_SIGNING_SHA256` and returns the valid empty placeholder
  `[]` until the owner supplies the release certificate SHA-256. The https
  hand-off page `/native/callback` reads only `code`/`state`/`iss`, uses
  `private, no-store` + `no-referrer` + nonce-only CSP, and has no
  third-party scripts or logging.
- Device-held credentials live in Android Keystore / iOS Keychain-backed
  storage (`ChatmoSecretStore`: AES-256-GCM under a non-exportable Keystore
  key), not WebView IndexedDB; pending OAuth state survives process death;
  backups are disabled/excluded.
- Release builds are non-debuggable with minify/shrink, WebView debugging off,
  `loggingBehavior: "none"`, no console/Android `Log` of callback URLs, auth
  codes, tokens or keys, and no `appUrlOpen` URL logging. The release signing
  config is env-driven (`CHATMO_RELEASE_*`); no keystore or password is in the
  repo. Slice 3 still does the device logcat/crash sweep on a release build.
- WebView navigation is locked to the app bundle origin by
  `NavigationLockWebViewClient` (external http(s)/custom-scheme navigations are
  blocked; OAuth uses the system browser/Custom Tabs), with cleartext,
  mixed-content, file/content access, popups and geolocation off; App Links
  `autoVerify` verifies against `assetlinks.json`.
- Handle resolution must not default to `public.api.bsky.app`; v1 resolves
  directly with HTTPS well-known then DoH DNS TXT on device (chatmo sees
  neither).
- The existing secret rules still apply to spike artifacts: no keys, tokens,
  auth codes, raw callback URLs or session stores in the repo, tests or CI
  logs. Temporary spike metadata is removed from production (`fe5d9773`).

## Local equivalents

```sh
nix shell nixpkgs#gitleaks  --command gitleaks git --redact .
nix shell nixpkgs#zizmor    --command zizmor .github/workflows
nix shell nixpkgs#actionlint --command actionlint
nix shell nixpkgs#nodejs_24 nixpkgs#pnpm --command pnpm audit --prod
nix shell nixpkgs#nodejs_24 nixpkgs#pnpm --command sh -c 'cd native && pnpm audit --prod'
```

## Current audit state (2026-12-17)

After upgrading Astro to 7.5.2 / @astrojs/node 11.2.1 (the 5.x line had a
critical RCE advisory among others) and adding pnpm overrides for two deep
transitives (`minimatch` >= 11.0.8, `css-what` >= 8.1.0 - see
`pnpm-workspace.yaml`; the e2e run verified them): 0 critical, 1 high, 1 low.

**2026-12-22 - domutils.** Six new `domutils` advisories (vulnerable `<= 4.0.2`,
2 high + 4 moderate, denial-of-service from deeply nested DOM trees; patched
`4.1.0`) turned `dependency audit (pnpm)` red on `main` (run `51187967778`):
`astro > svgo > css-select > domutils` had resolved `3.2.2`. They are real
advisories, not false positives, but the path is build-time SVG optimization
(`svgo` via Astro), fed only repo-owned SVG - the app accepts JPEG/PNG/WebP
story uploads, never SVG - so it is not reachable from request handling.
`pnpm-workspace.yaml` now overrides `domutils@>=3.0.0 <4.1.0` to `^4.1.0`
(resolves `4.1.2`); the dev-only `@atproto/pds > nodemailer-html-to-text >
html-to-text > htmlparser2 > domutils 2.8.0` chain is outside `--prod` and
keeps the 2.x API. Verified with an `svgo` optimize smoke test, `pnpm build`,
`pnpm check`, `pnpm test`, `pnpm e2e` and a green `pnpm audit --prod`. Audit
state after the override: 0 critical, 1 high (zod, ignored), 1 low (esbuild,
ignored).

The remaining high is **zod** in the atproto SDKs' own dependency tree
(`@atproto/oauth-client-node` -> ... -> zod 3.x). Forcing zod 4 would break
those packages' validation, so it waits for an upstream release. The low is
**esbuild**, patched at 0.28.1, reached through the pnpm toolchain itself, and
only exploitable when running its dev server on Windows - not our usage.

Both advisories are ignored in `pnpm-workspace.yaml` via
`auditConfig.ignoreGhsas` (`GHSA-mrhx-c7xc-m3w5`, `GHSA-g7r4-m6w7-qqqr`), so
`pnpm audit --prod` in CI and locally exits green until they are fixable. The
ignore list is not a fix: re-check the advisories when `@atproto/*` or
`astro > vite` release updates, and review by **2027-03-17**. The gitleaks job
no longer uploads `results.sarif` - gitleaks `detect` does not write that file,
so the upload step was dead.

GitHub Dependabot also showed development-scope alerts on 2026-12-23 (45 open,
from the `@atproto/dev-env`/test toolchain: `nodemailer`, `undici`,
`fast-xml-parser`, `sharp`, `domutils`, `kysely`, `@fastify/busboy`). They are
not in the production install and none are on the shipped request path;
`pnpm audit --prod` reports only the two ignored runtime advisories above.
Track them with dev-env/tooling updates, not runtime fixes.

**2026-12-25 - native package.** `native/` had its own `pnpm audit --prod`
report of 3 (2 moderate minimatch via `@atproto/lex > ts-morph` and 1 high
zod via `@atproto/*`). `native/pnpm-workspace.yaml` now overrides
`minimatch@<11.0.8` to `^11.0.8` and ignores `GHSA-mrhx-c7xc-m3w5` (the same
zod advisory, review by 2027-03-17); the lockfile was regenerated and
`pnpm --dir native audit --prod` passes with only the ignored high. The
`security.yml` dependency job runs both the root and native audits and
Dependabot now has an npm update entry for `/native`.

**2026-12-31 - minimatch, @isaacs/nonrecursive-glob-match and ws.** New
advisories published 2026-12-31 failed `pnpm audit --prod` in both workspaces:
root had `ws 8.23.2` (`GHSA-8862-65x6-997w` and `GHSA-25qv-j4h4-x525`, high DoS)
via `@atproto/lex > @atproto/lex-client`/`lex-installer > @atproto/lex-rpc >
@atproto/ws-client > ws`, plus `minimatch 11.0.13`
(`GHSA-p9q2-3w37-w9wr`, `GHSA-69rp-mmxg-f33g`, `GHSA-x3pc-7mcg-p4r2`, moderate)
and its dependency `@isaacs/nonrecursive-glob-match 1.1.0`
(`GHSA-69rp-mmxg-f33g`, moderate) via `@atproto/lex > lex-builder`/
`lex-installer > ts-morph > @ts-morph/common > minimatch`; native had
`minimatch 11.0.22` and `@isaacs/nonrecursive-glob-match 1.1.10` on the same
`ts-morph` path (its `ws` was already `8.23.4`). The vulnerable packages are
transitive under `@atproto/lex`: `ws` in the lex client/rpc chain, and
`minimatch`/`@isaacs/nonrecursive-glob-match` in the `ts-morph` codegen
tooling. Decision: add/raise pnpm overrides for the advisory ranges because the
direct dependencies do not yet resolve patched releases, and patch/minor bumps
within the existing major lines are compatible: root
`minimatch@<11.0.25` -> `^11.0.31`, `@isaacs/nonrecursive-glob-match@<1.1.11`
-> `^1.1.14`, `ws@<8.23.4` -> `^8.23.4`; native the same minimatch and
`@isaacs/nonrecursive-glob-match` overrides. Lockfiles were regenerated with
pnpm and resolve `minimatch 11.0.31`, `@isaacs/nonrecursive-glob-match 1.1.14`
and `ws 8.23.4` in both workspaces (`^1.1.15` was published 2026-12-31 but
pnpm resolved `1.1.14`, already above the patched `1.1.11`, so the override
names `^1.1.14`). Both `pnpm audit --prod` (2 ignored: 1 low esbuild, 1 high
zod) and `pnpm --dir native audit --prod` (1 ignored: 1 high zod) exit 0.

## Sign-in binding (login CSRF)

`POST /login` sets a 10-minute random `oauth_bind` cookie
(`HttpOnly`, `SameSite=Lax`, `Secure` on https) and stores only its SHA-256
hash in the OAuth state's `appState`. `GET /oauth/callback` checks the cookie
against the state row before calling `client.callback`; missing or mismatched
binding returns the fixed `/?error=signin` path and does not exchange the
authorization code, so no OAuth grant or app session is created. The cookie is
cleared on success and failure. A victim opening an attacker's callback URL
therefore cannot be signed into the attacker's account.

## Session lifetime

Web app sessions keep the 30-day absolute lifetime and additionally expire
after 7 days without activity (`SESSION_IDLE_TTL_MS` in
`src/server/session-ttl.ts`, re-exported by `src/server/session.ts`). A successful resolve updates `last_used_at`; a request
whose row has been idle for exactly 7 days (or reached its absolute expiry) is
treated as signed out, and the row is deleted. `/settings/sessions` deletes and
omits idle rows, and active-session counts ignore them, so signing out revokes
the shared web OAuth grant when no active session remains. The `sid` cookie
itself keeps its 30-day max-age; a browser can still hold an expired cookie,
which the server rejects. No device name, user agent or IP metadata is added.

## Login rate limit

`POST /login` consumes a per-client-IP and per-normalized-handle sliding-window
budget before resolving the handle or creating OAuth state
(`src/server/login-rate-limit.ts`). Defaults are 20 attempts per IP and 10 per
handle in ten minutes; over-limit requests get a plain `429` with `Retry-After`
(the longest remaining delay across the blocked buckets) and the fixed message
“Too many sign-in attempts. Try again later.” Empty-handle requests and
scheme-prefixed non-DID handles (such as `https://attacker.example`) redirect to
`?error=handle` before `consumeLoginAttempt`, so they consume no budget. Every
processed non-throttled non-empty attempt that reaches the limiter, successful
or failed, consumes both buckets; throttled requests return before recording
and consume neither. The handle bucket is global across IPs, so ten attempts
can temporarily lock a known handle for everyone for up to ten minutes; this is
the deliberate trade-off for a narrow alpha. The limiter is single-process
in-memory state: a map of SHA-256 bucket keys on the single web process, bounded
to 10,000 keys with no raw IP or handle stored, and a restart clears all
budgets. At the 10,000-key cap, least-recently-used buckets are evicted to make
room, including live counters, so a distributed flood of new keys can reset
active counters (accepted for the alpha).
The local PDS/PLC fixture (`CHATMO_DEV_PLC_URL`, used by `pnpm dev:seeded` and
e2e) bypasses this in-memory throttle in a development build so the same seeded
accounts can sign in repeatedly; a production build rejects that variable at
config load.

The client IP is resolved by `clientIp` (`src/server/client-ip.ts`): a literal
`CF-Connecting-IP` header wins, otherwise the adapter's socket address;
invite-create buckets use the same helper (exported as `rendezvousClientIp`).
Production runs behind the Cloudflare named tunnel, which sets that header. A
deployment not behind a trusted proxy that overwrites it must strip
client-supplied `CF-Connecting-IP` before the app, otherwise the per-IP login
and invite buckets can be rotated by the caller (the per-handle login bucket
and per-DID invite caps still apply).

## Outbound requests (SSRF)

Two hardened fetches cover server outbound requests to member- or OAuth-derived
URLs in production: public lookups, service-auth issuer documents, production
OAuth and public-profile DID resolution, the production OAuth client/session
and default handle resolver, and production lex-space space-client and
credential DID resolution plus cross-repo/credential XRPC requests
(`SpaceClient.openSpace`, `SpaceClient.createSpace` and
`buildSpaceCredentialProvider` in `src/server/space.ts`). Both share the policy
in `src/server/safe-outbound-fetch.ts`:
HTTPS on port 443 only, no credentials in the URL, public IP literals and DNS
answers only (loopback/private/CGNAT/link-local/documentation/benchmarking/
multicast/reserved IPv4; IPv6 loopback, ULA, link-local, site-local,
IPv4-mapped and IPv4-translated, NAT64 and local-use NAT64, Teredo, 6to4,
ORCHID, benchmarking and documentation prefixes), validated addresses pinned
for the socket lookup so a second DNS answer cannot rebind, a hard deadline
composed with any caller signal (10 s for public lookups via
`SAFE_FETCH_TIMEOUT_MS`; 120 s for OAuth traffic via `SAFE_OAUTH_FETCH_TIMEOUT_MS`,
covering an authenticated 10 MiB XRPC blob transfer at roughly 0.7 Mbps while
remaining a hard deadline for one DNS+connect+upload+download window),
`Accept-Encoding: identity` with no
compressed-body decoding, and a bounded DNS lookup gate per fetch instance
(default 8 concurrent lookups each, so up to 16 across both, because the default
lookup runs on libuv's `getaddrinfo` thread pool; queued lookups honor abort
immediately, and a running lookup releases its slot when it settles).

- `safeFetch` (`src/server/safe-outbound-fetch.ts`) backs public
  handle/profile/avatar lookups (`src/server/public-profiles.ts`), the
  service-auth issuer resolver (`src/server/service-auth.ts`), production
  public-profile, OAuth and lex-space space-client/credential DID resolution
  (`src/server/space.ts`, `src/server/oauth.ts`, including `did:web`). It allows
  `GET`/`HEAD` only,
  accepts no request body, forwards only `accept` and
  `user-agent` from the caller (Host and accept-encoding are fixed by the
  transport), rejects redirect statuses (301/302/303/307/308; other 3xx such as
  300 or 304 return as ordinary responses), treats `HEAD`/204/205/304 as
  empty-body responses, and caps response bodies at 8 MiB by default
  (`SAFE_FETCH_MAX_BYTES`, above `MAX_AVATAR_BYTES` 2 MiB). Both declared
  `Content-Length` and streamed chunks are enforced, cancelling the stream when
  exceeded; callers keep their tighter caps (64 KiB profile records, 2 MiB
  avatars).
- `safeOAuthFetch` (`src/server/safe-oauth-fetch.ts`) is passed to the
  production `NodeOAuthClient` in `src/server/oauth.ts`, covering metadata
  discovery, PAR, token/revocation, session XRPC requests and the default
  handle resolver fetch (the SDK's `safeFetchWrap` still wraps that fetch for
  handles), and to production lex-space `SpaceClient.openSpace`,
  `SpaceClient.createSpace` and `buildSpaceCredentialProvider` calls in
  `src/server/space.ts` for space credential exchanges and cross-repo/target-PDS
  XRPC requests. `SpaceManager.open` and other lex-client calls use the OAuth
  session's fetch handler, which is `safeOAuthFetch` in production. It allows
  `GET`/`HEAD`/`POST` with string, `Uint8Array`,
  `ArrayBuffer`, `URLSearchParams`, `Blob` (read via `arrayBuffer`) or `Request`
  bodies; `URLSearchParams` gets the fetch default
  `content-type: application/x-www-form-urlencoded;charset=UTF-8` when the caller
  supplies none, while `FormData` and `ReadableStream` bodies are rejected (not
  used by this app). It forwards caller headers except
  `host`/`connection`/`content-length`/`transfer-encoding`/`accept-encoding`
  (stripping the caller's value and always setting `Host` from the URL and
  `accept-encoding: identity`), honors `Request`
  signal/headers, treats `HEAD`/204/205/304 as empty-body responses, and caps
  responses at 16 MiB (`SAFE_OAUTH_FETCH_MAX_BYTES`, covering authenticated XRPC
  blob uploads/downloads up to 10 MiB). Only 301/302/303/307/308 are redirects;
  other 3xx statuses (e.g. 300, 304) return as normal responses in every redirect
  mode. Redirects are never auto-followed by Node: `redirect: 'manual'` returns
  them as-is, `'error'` throws, and the default policy follows only `GET`/`HEAD`
  redirects up to 5 hops, re-validating and DNS-pinning every hop, resolving
  relative `Location` values, refusing non-HTTPS downgrades, rejecting redirects
  on `POST` (no body or credential replay), and stripping `authorization`,
  `dpop`, `cookie` and `proxy-authorization` when crossing origin.
- `POST /login` rejects scheme-prefixed non-DID input (absolute URLs such as
  `https://attacker.example`) with the existing `?error=handle` redirect
  before loading the OAuth client or calling `authorize()`; handles and DIDs
  remain accepted.

The public-lookup policy intentionally accepts only HTTPS on port 443 and
`safeFetch` never follows redirects, so a production server will not fetch a
PDS or issuer reachable only over HTTP, another port, or a redirect. Hardening
is tied to production builds: a development build (`astro dev`) uses the dev
OAuth DID resolver (`allowHttp: true`, pointing at the real PLC unless the
fixture is set) and the default OAuth client fetch and `allowHttp`, so local
loopback sign-in works. Public-profile and lex-space outbound requests still use
the hardened DID resolver and `safeOAuthFetch` in plain `astro dev` without the
fixture; setting `CHATMO_DEV_PLC_URL` switches public profiles and lex-space to
the dev PLC/loopback resolver (`plcDirectoryUrl: CHATMO_DEV_PLC_URL`,
`allowHttp: true`) and the default global fetch so the loopback HTTP fixture
works. `CHATMO_DEV_PLC_URL` is only allowed in development builds and also
enables the local PDS/PLC fixture (loopback HTTP PDS/PLC and the login-throttle
bypass); production builds reject that variable at config load.

## Request body limits

The standalone adapter sets `bodySizeLimit` to 12 MiB (a 10 MiB image plus
multipart overhead; the 10 MiB limit lives once in
`shared/media-limits.ts`, re-exported by `src/server/media-limits.ts`). `POST /login`, `/logout`, `/profile` and `/messages` (and its
subpaths) are capped at 64 KiB in middleware, checked from `Content-Length` and by a capped
stream read when no length is sent; over-limit requests get a plain-text `413`.
A `/stories` upload that exceeds the adapter limit also answers a plain-text
`413` instead of a 500 page (`src/server/request-limits.ts`). Story images are
validated by magic bytes (JPEG/PNG/WebP) matching the declared type, not just
the browser-supplied MIME string.

## Security headers

Middleware (`src/middleware.ts`, `src/server/security-headers.ts`) applies to
every app response:

- `Content-Security-Policy: frame-ancestors 'none'` (existing CSPs such as the
  media route's `default-src 'none'` are kept with `frame-ancestors 'none'`
  appended/normalised; no other CSP directives are set yet);
- `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`,
  `Referrer-Policy: same-origin`;
- `Cache-Control: private, no-store` on HTML responses; the media and avatar
  routes keep `Cache-Control: private, no-cache` and their ETag/304 behavior.
  Vite-hashed `/_astro/` files use `public, max-age=31536000, immutable`, while
  copied `public/` assets use `public, max-age=3600`. Redirects, errors
  and the 413 responses get the baseline headers too.

Astro's `security.checkOrigin` default remains enabled, so cross-origin form
POSTs are rejected before route handlers run.

## Production configuration

"Development" is explicit: `astro dev` (`import.meta.env.DEV`). The local
PDS/PLC fixture flag (`CHATMO_DEV_PLC_URL` set) is honored only in a development
build; a production build fails fast in `loadConfig()` when it is set (it would
otherwise allow loopback HTTP, the global fetch and the login-throttle bypass).
Anything else, including a built server started with `pnpm start` or
`node dist/server/entry.mjs`, is production: `loadConfig()` requires
`CHATMO_ORIGIN` to be an `https` origin with no port, path, query or
credentials, and requires `CHATMO_CLIENT_KEY` to be a valid ES256 private JWK
whose `kid` and `alg` fields, when present, match `chatmo-client-key-1` /
`ES256` (`src/server/config.ts`). `pnpm start`
preflights this in `scripts/start.mjs` before the server listens; starting
`node dist/server/entry.mjs` directly skips the up-front preflight and runs
the same validation on first config use. Errors name the variable and never
print the key value, and production never reads or writes `.dev-keys/` (only
development uses the generated dev key file).

Web OAuth session rows are additionally encrypted at rest with AES-256-GCM in
`src/server/session-cipher.ts`. `CHATMO_SESSION_KEY` is the only production
write key and must be `&lt;keyId&gt;:&lt;base64-or-base64url-32-byte-key&gt;`;
`keyId` is 1-32 ASCII letters, digits, `_` or `-`. `pnpm start` validates this
before listening, just like `CHATMO_ORIGIN` and `CHATMO_CLIENT_KEY`. The
comma-separated `CHATMO_SESSION_PREVIOUS_KEYS` accepts the same key pairs for
rotation. Each row uses a fresh 12-byte IV and a 16-byte authentication tag;
`oauth_session:&lt;sub&gt;` is authenticated associated data, so swapping a row
between accounts fails authentication. Plaintext legacy rows, unknown-key
rows and tampered rows are deleted and treated as signed out; users sign in
again. Never log a key, IV, ciphertext or decrypted session JSON.

This protects copied/stolen database files and backups only while the external
key remains separate. It does not protect against a compromised live web
process or host root: that party can read the environment key and decrypt rows
in memory. The SQLite directory/mode-0600 and host-disk controls still matter.

## The rules that keep it true

- No secret ever enters the repo: client keys, tokens and space credentials
  live in the environment (`.env.example` names them, `.gitignore` excludes
  `.env`, `.dev-keys/`).
- A credential never leaves `src/server/` (see `docs/shape.md`).
- Spaces give access control, not confidentiality - say "members-only", not
  "private" (see `docs/concepts.md`).
