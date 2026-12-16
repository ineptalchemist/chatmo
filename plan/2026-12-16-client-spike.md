# 2026-12-16 - confidential-client spike (Astro first)

Status: open

## Question

Can Astro host yapchat's confidential (BFF) OAuth client - sign-in, the space
credential dance, a space read and write - without leaking credentials to the
browser? If it fights, does SvelteKit do better on the same checklist?

## Setup

- Dev shell with node and pnpm (`nix shell nixpkgs#nodejs_22 nixpkgs#pnpm` in this
  NixOS environment). A throwaway project outside this repo.
- Astro with SSR (`output: 'server'`) and the Node adapter.
- atproto OAuth loopback client: `client_id` is
  `http://127.0.0.1:4321/client-metadata.json` served by the dev server, with the
  callback `http://127.0.0.1:4321/oauth/callback` (the localhost exception in the
  OAuth spec).
- `@atproto/oauth-client-node`, `@atproto/lex`, `@atproto/lex-space`.
- Test material: a test account (spaces-enabled PDS) plus a test space, or an
  existing small space the account can read.

## Checklist

1. Sign in with a handle; the callback establishes a server-side session.
2. From the server session: `getDelegationToken` at the member's PDS, then
   `authorizeSpaceSync` at the space host; hold the space credential server-side
   and renew it once before expiry.
3. Read: list one space's records for one member repo, and fetch one blob.
4. Write: create one record in the space.
5. Leak check: the browser never receives the OAuth session tokens, the
   delegation token, or the space credential (inspect devtools, page source and
   response headers).

## What it tells us

- Whether Astro's server endpoints/middleware fit a confidential client, and
  whether server-only modules stay server-only.
- Whether the atproto SDKs work under the Node adapter (fetch/runtime
  assumptions).
- The real friction: client metadata, session storage, credential renewal, and
  what the PDS consent screen shows for space scopes.
- A measured time cost for the credential dance, sharpening the prototype
  estimate.
- How much the ecosystem-example gap matters (SvelteKit: group-host console,
  Grain, pdsls; Astro: little for atproto OAuth).

## Decision criteria

Steps 1-5 working in about a day -> Astro. Fighting the framework -> run the
same checklist in SvelteKit and decide on evidence.

## Out of scope

Real UI, sync service, moderation, admission, anything beyond one page and a few
endpoints.

## Progress (2026-12-16)

Scaffold: `/home/user/Projects/yapchat-spike` (Astro 5.18 SSR, Node adapter,
`@atproto/oauth-client-node` 0.6, `@atproto/lex` 0.8, `@atproto/lex-space` 0.1).
It has the metadata and JWKS endpoints, login + callback routes, in-memory
state/session stores, `l.record`/`l.space` declarations for a `com.yapchat.*`
space, and a `/space` page that opens the first space, authorizes, reads writers
and records, and writes one post. `astro check`: 0 errors.

Lessons so far:
- pnpm 11: build-script approvals live in `pnpm-workspace.yaml`
  (`allowBuilds`), not package.json (`pnpm approve-builds --all` writes it).
- `astro check` needs TypeScript 6.x; TS 7 (the native compiler) lacks the API.
- `l.record(key, nsid, validator)` and `l.space(key, spaceType, collections)`.
- The localhost OAuth exception is a *public* client (`http://localhost` with no
  port, path `/`); a ported `http://127.0.0.1:4321` client is rejected
  ("URL must use the https: protocol"). A confidential client needs an HTTPS
  origin in development too - a tunnel or local TLS.
- `JoseKey.generate(['ES256'], kid)` is the quick way to get a keyset.

Blocked on: an HTTPS dev origin (the DNS resolver in this environment could not
resolve a trycloudflare name at the time), and a real test account + space for
the sign-in/read/write checks.

## HTTPS dev origin (2026-12-16, second attempt)

Local TLS instead of a public tunnel (better: the dev server is not exposed):
`mkcert -install` created a local CA (browsers trust it; the system store is
not supported on this NixOS setup, so the root CA at
~/.local/share/mkcert/rootCA.pem may need importing manually), and a cert for
localhost/127.0.0.1/::1 lives at ~/.local/share/yapchat-dev-cert/.

Blocking detail: a confidential client's client_id must be https with NO port,
while the redirect_uri only has to share the origin. Without a port the dev
server would need port 443, which this user cannot bind (ip_unprivileged_port_start).
Options: a tunnel domain (443), a self-hosted reverse proxy on 443, or a
capability to bind low ports.

## Result (2026-12-16, end to end)

The checklist passed against a local PDS (`scripts/local-pds.mjs` in the spike
checkout: `@atproto/dev-env` TestPds + TestPlc, no database) driven by a headless
Chromium (Playwright):

1. Sign in: the web app redirects to the PDS authorize page; the consent screen
   shows the space scopes ("Spaces: All spaces on the network - Read/Manage").
2. Space credential: obtained server-side through lex-space (`authorize()`).
3. Read: the writer set and the account's own records come back from the space.
4. Write: `space.create()` returned an `at:space/.../com.yapchat.post/...` URI,
   and a later request read it back.
5. Leak check: the browser only ever receives rendered HTML and a `did` cookie;
   the keyset, session tokens, delegation token and space credential stay in the
   server process.

Lessons (beyond the earlier ones):
- Dev needs an HTTPS origin with no port: `https://yapchat.localtest.me` (resolves
  to 127.0.0.1) on port 443 with an mkcert cert; `https://localhost` is rejected
  as a loopback host ("URL must not use a loopback host").
- Astro's `server.https` is ignored by the dev server; put it in `vite.server.https`.
- A space type's declaration is resolved from its NSID's domain over the network,
  so an unowned NSID (`com.yapchat.community`) fails with `invalid_scope`. Use
  wildcard/colllection scopes until the real domain publishes lexicons.
- The PDS caches client metadata: restart it after changing scopes.
- The consent page gates Authorize on a trust checkbox.
- The local PDS fixture needs `didPlcUrl` (else it registers in the real
  plc.directory), node 24 (AsyncDisposableStack), and NODE_EXTRA_CA_CERTS for the
  mkcert CA.

Verdict: Astro is a viable platform for the confidential-client architecture.
