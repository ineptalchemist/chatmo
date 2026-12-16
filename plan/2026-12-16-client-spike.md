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
