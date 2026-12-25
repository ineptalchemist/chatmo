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
| `ci.yml` | check | typecheck (`astro check`) - the app must compile clean |
| `ci.yml` | test | unit (Vitest), protocol (in-process dev-env PDS) and node (lexicon/payload) suites |
| `ci.yml` | e2e | Playwright browser flow against the seeded local PDS fixture |
| `ci.yml` | screenshots | stories visual screenshots compared with the Linux CI baselines |
| `ci.yml` | docs | relative markdown links resolve (`scripts/check-doc-links.mjs`) |
| `security.yml` | secrets | **gitleaks** over full git history: committed keys, tokens, passwords |
| `security.yml` | dependencies | **pnpm audit --prod**: known vulnerabilities in shipped dependencies |
| `security.yml` | actions | **actionlint**: malformed or unsafe workflow syntax |
| `codeql.yml` | analyze | GitHub **CodeQL** (javascript-typescript, security-and-quality) |
| `deploy.yml` | deploy | after a push to `main` and all required checks are green, SSH-deploys that commit to the production VPS (repository secrets `DEPLOY_*`; no runner checkout) |
| `dependabot.yml` | - | weekly grouped PRs for npm and GitHub Actions |

Code scanning comes from `codeql.yml` on push, pull requests and a weekly
schedule. Branch protection on `main` requires all nine check contexts on an
up-to-date branch: the five `ci.yml` jobs (`check`, `test`, `e2e`,
`screenshots`, `docs`), the three `security.yml` jobs (`secret scanning
(gitleaks)`, `dependency audit (pnpm)`, `workflow lint (actionlint)`) and
`analyze (javascript-typescript)`.

Repository settings that back this up: secret scanning and push protection,
Dependabot alerts and security updates, private vulnerability reporting for
`SECURITY.md`, `sha_pinning_required` for actions, delete-branch-on-merge, and
the GitHub `production` environment (deployment branch policy limited to
`main`, with `deploy.yml` environment secrets `DEPLOY_HOST`, `DEPLOY_USER`,
`DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS`; the deploy key is only trusted by the
VPS `deploy` user, with passwordless sudo limited to `systemctl` for
`chatmo`).

`ci.yml` runs `step-security/harden-runner` (egress monitoring). Every workflow
declares minimal `permissions:` (`contents: read` unless a job needs more),
sets `persist-credentials: false` on checkout, and pins each action to a commit
SHA with its tag in a comment (Dependabot updates the pins).

## Secret scanning config

`security.yml` runs gitleaks over full git history with the repo-root
`.gitleaks.toml` (picked up by gitleaks auto-detection, no flags needed). The
config extends the default ruleset (`[extend] useDefault = true` - nothing is
disabled) and adds exactly one rule-scoped allowlist: the `generic-api-key`
rule ignores secrets shaped like an AT Protocol TID (`^[a-z0-9]{12}$`). Those
are the synthetic record keys in `fixtures/feed.json` and the server unit
tests, which gitleaks otherwise reads as high-entropy API keys (key name
contains "key", entropy ~3.58).

Decision: an allowlist, not `.gitleaksignore` fingerprints - ignore entries
embed commit SHAs and break on every jj rebase. Rule-scoped and TID-shaped
only: no global rule disabling, no broad paths.

Keep future edits in the same shape:

- Allowlists stay scoped to one rule and TID-shaped; a real secret is not a
  bare 12-char lowercase-alnum value (a hex `api_key` still trips the scan -
  negative control verified 2026-12-19).
- Allowlist regexes target the extracted secret: `regexTarget: match`/`line`
  only apply in git-history scans, so a line-based allowlist would leave the
  same findings in `gitleaks dir` runs.

## Native clients (D33, planned)

- Native apps are public OAuth clients (`token_endpoint_auth_method: none`,
  PKCE + DPoP): public client metadata and App Links files are public and
  must never contain a client secret, token or key.
- Device-held credentials live in Android Keystore / iOS Keychain-backed
  storage, not WebView IndexedDB; pending OAuth state must survive process
  death; backups exclude secrets.
- Release builds are non-debuggable and never log callback URLs, auth codes,
  tokens or keys; the debug bridge's raw `appUrlOpen` logging is a spike/Debug
  finding, not acceptable in release (#93).
- Handle resolution must not default to `public.api.bsky.app`; use a
  stateless chatmo resolver or direct/DoH resolution.
- The existing secret rules still apply to spike artifacts: no keys, tokens,
  auth codes, raw callback URLs or session stores in the repo, tests or CI
  logs. Temporary spike metadata is removed from production (`fe5d9773`).

## Local equivalents

```sh
nix shell nixpkgs#gitleaks  --command gitleaks git --redact .
nix shell nixpkgs#zizmor    --command zizmor .github/workflows
nix shell nixpkgs#actionlint --command actionlint
nix shell nixpkgs#nodejs_24 nixpkgs#pnpm --command pnpm audit --prod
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

## Sign-in binding (login CSRF)

`POST /login` sets a 10-minute random `oauth_bind` cookie
(`HttpOnly`, `SameSite=Lax`, `Secure` on https) and stores only its SHA-256
hash in the OAuth state's `appState`. `GET /oauth/callback` checks the cookie
against the state row before calling `client.callback`; missing or mismatched
binding returns the fixed `/?error=signin` path and does not exchange the
authorization code, so no OAuth grant or app session is created. The cookie is
cleared on success and failure. A victim opening an attacker's callback URL
therefore cannot be signed into the attacker's account.

## Request body limits

The standalone adapter sets `bodySizeLimit` to 12 MiB (a 10 MiB image plus
multipart overhead; the 10 MiB limit lives once in
`src/server/media-limits.ts`). `POST /login`, `/logout` and `/profile` are
capped at 64 KiB in middleware, checked from `Content-Length` and by a capped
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
- `Cache-Control: private, no-store` on HTML responses; the media route keeps
  `Cache-Control: private, no-cache` and its stricter CSP. Redirects, errors
  and the 413 responses get the baseline headers too.

Astro's `security.checkOrigin` default remains enabled, so cross-origin form
POSTs are rejected before route handlers run.

## Production configuration

"Development" is explicit: `astro dev` (`import.meta.env.DEV`) or the local
PDS/PLC fixture (`CHATMO_DEV_PLC_URL` set). Anything else, including a built
server started with `pnpm start` or `node dist/server/entry.mjs`, is
production: `loadConfig()` requires `CHATMO_ORIGIN` to be an `https` origin
with no port, path, query or credentials, and requires `CHATMO_CLIENT_KEY` to
be a valid ES256 private JWK whose `kid` and `alg` fields, when present, match
`chatmo-client-key-1` / `ES256` (`src/server/config.ts`). `pnpm start`
preflights this in `scripts/start.mjs` before the server listens; starting
`node dist/server/entry.mjs` directly skips the up-front preflight and runs
the same validation on first config use. Errors name the variable and never
print the key value, and production never reads or writes `.dev-keys/` (only
development uses the generated dev key file).

## The rules that keep it true

- No secret ever enters the repo: client keys, tokens and space credentials
  live in the environment (`.env.example` names them, `.gitignore` excludes
  `.env`, `.dev-keys/`).
- A credential never leaves `src/server/` (see `docs/shape.md`).
- Spaces give access control, not confidentiality - say "members-only", not
  "private" (see `docs/concepts.md`).
