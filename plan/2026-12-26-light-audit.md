# 2026-12-26 - Light audit (web perimeter + D39/space data and logging)

Status: run complete; the PM re-read every finding in the live tree before reporting.
No high or medium findings. Fixes are in #125, #126 and this entry's docs commit.

## Method

Two read-only Albedo children on `opencode-go/glm-5.3-flash` against `main`
`61df5da1`, briefed to report only verified `path:line` findings with a failure
path and to make no writes:

- `audit-web-perimeter` - auth/session gates on every page and POST, CSRF and
  redirects, body limits, cookies/session rotation, `/dev/*` exposure, security
  headers and caching, `docs/security.md` drift.
- `audit-dm-space-data` - D39/space repo and authority invariants, mutual and
  ownership gates, probe/credential cache keying, scope list, storage, logging,
  HTML escaping, docs drift in messages/trust/concepts/smoke-test.

Both children were closed after verification; the stray deliverable folder the
first child made under `/home/user/` was removed (the repo working copy was
never modified). The production checks below were read-only GETs.

## Verified findings and disposition

| # | Severity | Finding | Disposition |
|---|---|---|---|
| 1 | LOW | `public/dev/story-scenes/{dusk,sea,garden}.png` and `README.md` are served by the static handler before middleware (`https://chatmo.space/dev/story-scenes/dusk.png` returned 200; `/dev/messages` and `/dev/stories` 404). Fixture art/docs only. | #125: move out of `public/`, serve via a dev-gated `/dev/story-scenes/<name>` endpoint (prod 404). |
| 2 | LOW | Body-cap docs stale: `docs/security.md` and `docs/architecture.md` list `/login`, `/logout`, `/profile` but not `/messages`/subpaths (`src/server/request-limits.ts:9` caps them). | Fixed in this docs commit (security.md, architecture.md, friends.md). |
| 3 | LOW | `rendezvousClientIp` (`src/server/rendezvous-xrpc.ts:36-44`) trusts a literal `CF-Connecting-IP` over the socket address; fine behind production's Cloudflare named tunnel (`docs/smoke-test.md:4`), spoofable otherwise (rotates the per-IP invite bucket; per-DID/pending caps still apply). | Documented in `docs/security.md` Production configuration and `docs/friends.md`; no code change. |
| 4 | NOTE | `e2e/02-http.spec.ts:76` pins the 64 KiB 413 only on `/login`, `/logout`, `/profile`; `/messages` has no direct pin. | #125: add `/messages` and a `/messages/<peer>` subpath to the loop. |
| 5 | LOW (latent legacy) | `openCommunitySpace` (`src/server/space.ts:395-399`) falls back to any community space when the viewer's own space is absent from the first `listSpaces` page; legacy methods have no page/component callers. | #126: fail closed, own authority only, regression test. |
| 6 | NOTE | `deleteDirectMessage` (`src/server/space.ts:2013-2022`) has no mutual gate; it only opens the caller's own outbox/repo, and docs do not promise one. | No change. |
| 7 | NOTE | Whole-error-object logging (`src/server/user-errors.ts:67-69`; messages pages log error arrays). Sweep of all 39 `console.*` calls found no message text, form values, tokens or cookies; auth uses the sanitized summary. Residual: upstream error text. | Accepted; no change. |

## Checked clean (both audits)

- Every page/POST has the session gate and signed-out redirect; login-CSRF
  binding before code exchange; `checkOrigin` default; no open-redirect inputs;
  JSON invite preflight; opaque hashed `sid` cookie flags, rotation, revoke.
- Security headers and caching incl. media CSP; native metadata and assetlinks
  fail closed; body caps hold for chunked bodies; `/dev` pages fold away in
  production.
- D39 outboxes are read only from the authority's repo; owner/roster-derived
  commenter repos for community data; mutual gates before send/read; fixed-copy
  errors; `SpaceNotFound` only for absent/denied; probe cache keyed viewer+peer
  (512/15 s, failures uncached), credential cache keyed viewer+space (256).
- Scope list is exactly 12 community + 5 direct grants (`authority=*` writes
  only for `profile` and `storyComment`; direct writes only `authority=self`);
  21 web / 29 native metadata scopes.
- No message/comment text in SQLite; Astro escapes all rendered text (no
  `set:html`); no doc drift found in messages/trust/concepts/smoke-test.
