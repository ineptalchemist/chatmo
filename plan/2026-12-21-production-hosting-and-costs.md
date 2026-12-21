# 2026-12-21 - production hosting and costs

Status: working note. Hypothetical public-production shape for Yapchat; costs
are rough order-of-magnitude estimates in USD (Dec 2026), not quotes and
excluding human time.

## Reference architecture

If Yapchat were fully functional and open to sign-ups, the server footprint
stays one small web tier: all records and blobs remain on members' PDSes.

```
browser
  |  HTTPS
  v
edge (Cloudflare / LB / reverse proxy): TLS, WAF, DDoS, rate limits, 10 MB cap
  |
  +-- app instance(s): Astro SSR Node server
  |      +-- OAuth client (JWKS, private JWK from secret store)
  |      +-- pages, forms, /media blob proxy
  |      +-- space service (on-demand PDS reads/writes, credential cache)
  |            +-- Postgres: app_session, OAuth tokens/state, friend graph,
  |                         pending membership queue
  |            +-- secret manager / KMS: client JWK, token encryption key
  +-- background worker: queued membership changes, story cleanup,
  |      token health, later notifications/sync
  +-- backups (DB PITR) + observability (logs, errors, uptime, cost alerts)

outbound HTTPS --> members' PDSes and space hosts
```

- **Start single-node:** SQLite on a persistent volume is enough for friends
  scale, but the current code is single-process (`DatabaseSync`) with an
  in-process credential cache. Move app state to managed Postgres before
  running multiple app instances or promising HA.
- **Add a worker:** queued membership changes and expired-record cleanup should
  not depend on the next page load; token health also runs there.
- **Still no media bucket, feed indexer, sync stream or chat service** at MVP
  scale (`docs/decisions.md:453`). `jetstream-spaces` is the documented next
  step when on-demand fan-out or notifications demand it (`docs/decisions.md:47`).
- **One region**, staging + production. Latency is dominated by calls to
  members' PDSes, not our CPU.

## What we would be responsible for managing

| Area | Responsibility |
|---|---|
| App runtime | Deploy, monitor and scale the SSR server and worker; migrations; staging. |
| Identity and credentials | OAuth client metadata and JWKS; private JWK in a secret store with rotation; exact scopes; re-consent when scopes change; revoke on last sign-out; encrypted token storage at rest; never log secrets. |
| Durable app data | Postgres backups/PITR, restore drills, retention/deletion, privacy policy. Friend edges are app-owned state. |
| Media bandwidth | All images transit our `/media` proxy; we pay egress and keep per-request access checks (ETag/304 helps repeat views). No blob storage cost. |
| Edge and abuse defense | TLS, WAF/DDoS, rate limits on login/invite/comment/story endpoints, upload caps, security headers. |
| Trust, safety and legal | Reports, blocklists, removing members/hiding content in our view, terms, acceptable use, abuse contact, takedown/legal escalations. No central authority: each account owns its space, so our leverage is app-level. |
| Support and account lifecycle | Help, bug intake, deletion (revoke/delete our sessions and tokens; deleting a user's records on their PDS needs their session), export. |
| Observability and cost | Logs without secrets, error tracking, PDS-failure dashboards, uptime, backup alerts, egress/cost alerts. |
| CI/CD | Already largely present (CI, Security, CodeQL, pinned actions, Dependabot on the public repo); add automated deploy. |
| Not ours (v1) | PDS hosting, repos/blobs, handles/DIDs, space-host credential issuance, relay/AppView. |

## Scope-dependent additions and risks

- **Accounts for people without an atproto account** mean running or
  contracting a PDS: always-on service, blob storage, backups, DID/key custody,
  handle verification, email/captcha, larger abuse surface
  (`docs/open-questions.md`).
- **Unverified protocol assumption:** ordinary third-party PDSes hosting
  personal spaces and supporting memberspaces is not yet confirmed
  (`docs/decisions.md:614`). If common PDSes cannot, we need a fallback space
  host or our own PDS - a second service and recurring cost.
- **What stays true:** members-only is access control, not confidentiality
  (D16); the PDS, space host and app operator can read stored content.
- **Pending small follow-up:** the `docs` CI job and the CodeQL workflow still
  pin harden-runner `v2.24.0` (`a0aec960...`); PR #42 moved only the four
  original `ci.yml` jobs to `v2.24.1` (`2729a7c6...`).

## Cost estimates (rough, USD/month, Dec 2026)

| Component | Friends scale (~100 users) | ~1k registered, few hundred active | ~10k registered, ~2k active |
|---|---|---|---|
| Domain | $1-2 | $1-2 | $1-2 |
| App compute (1 instance -> 2 + worker) | $6-25 | $25-50 | $80-200 |
| Database | $0 (SQLite on volume) + backups; or $0-15 managed Postgres | $20-40 managed Postgres | $50-100 managed Postgres |
| Backups / object storage | $1-5 | $2-5 | $5-15 |
| Edge / CDN / WAF | $0 (Cloudflare free) | $0-20 | $20-25 |
| Media proxy egress | usually inside included bandwidth | $5-20 | $20-100 |
| Monitoring, error tracking, email | $0-10 | $10-25 | $25-60 |
| **Infra subtotal** | **~$10-30** | **~$60-150** | **~$200-500** |

Assumptions: blobs stay on members' PDSes (we store none); OAuth is free; TLS
is free; CI on the public repo is free. Egress math: a 0.5-1.5 MB image viewed
by 20 friends is 10-30 MB per story; 100 stories/day is about 30-90 GB/month,
and repeat views revalidate to empty 304s.

Add-ons if later needed: `jetstream-spaces` sync/index service and database
about $20-60/month at small scale; Web Push free via browser push services,
email $0-20/month; a hosted PDS for people without accounts starts around
$20-50/month of compute and storage before support burden.

The dominant cost is human: trust-and-safety handling, support, privacy/legal
work, backup/incident response, and tracking atproto changes - not servers.
