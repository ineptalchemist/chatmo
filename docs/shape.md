# Shape

Status: draft

How the repository is laid out, what each part owns, and where a change goes.
`docs/architecture.md` describes the system; this page describes the code.

## Directory map

```
yapchat/
├── src/
│   ├── server/          server-only modules - everything that holds a secret
│   │   ├── config.ts    env-driven settings (origin, dev PLC, space scopes)
│   │   ├── oauth.ts     the confidential OAuth client (keyset, metadata)
│   │   ├── stores.ts    OAuth session / authorization-state storage
│   │   ├── lexicons.ts  the space type and record schemas (com.yapchat.*)
│   │   └── space.ts     space operations: open, feed, post, story, members
│   └── pages/           Astro routes - the HTTP surface
│       ├── index.astro  home (sign-in form or links)
│       ├── feed.astro   the local timeline
│       ├── post.astro   compose
│       ├── stories.astro  24-hour media
│       ├── members.astro  the roster
│       ├── login.ts        POST handle -> OAuth redirect
│       ├── oauth/callback.ts
│       ├── client-metadata.json.ts   OAuth client metadata
│       ├── jwks.json.ts            the client's public keys
│       └── dev/create-space.ts     development-only helpers
├── scripts/
│   ├── dev-netns.sh     run the dev environment in a private netns (port 443)
│   ├── dev.mjs          fixture + dev server + optional e2e
│   ├── local-pds.mjs    local PDS + PLC fixture (dev-env, in-memory)
│   └── e2e-signin.mjs   the Playwright flow
├── lexicons/            published Lexicon JSON (com.yapchat.*)
├── docs/                the reference layer (this page included)
├── plan/                dated working notes, may go stale
└── .github/             workflows, templates, dependabot
```

## The one rule that matters

**A credential never leaves `src/server/`.** The browser may receive rendered
HTML and a `did` cookie; it may never receive an OAuth session token, a
delegation token, a space credential, or the client keyset. Pages call a
server function and render its result.

## Where a change goes

| Change | Lives in |
|---|---|
| A new record type | `src/server/lexicons.ts` (+ a scope in `config.ts`) |
| A new space operation | `src/server/space.ts`, exposed by a page |
| Sign-in / session behavior | `src/server/oauth.ts`, `stores.ts`, `pages/login.ts`, `pages/oauth/callback.ts` |
| UI | `src/pages/` (later `src/components/`) |
| Configuration | `src/server/config.ts`, documented in `.env.example` |
| Local tooling | `scripts/`, documented in `docs/development.md` |

Record shapes are settled for v1 in [decisions.md](decisions.md) (D14: five
collections - `post`, `story`, `media`, `profile`, `member` - each a typed
plaintext envelope plus an opaque `payload` string). After v1 launch, new
content means a new NSID, not a shape change (D8).

## Flows

Sign in:

```
browser --POST /login--> app --authorize--> member's PDS (consent)
       <--302------ app <--callback(code)-- PDS
app stores the session server-side, sets a did cookie
```

A space action (`/feed`, `/post`, `/stories`):

```
browser --cookie--> app --restore session--> PDS
                        --delegation token--> PDS
                        --space credential--> space host
                        --read/write------> member repos (their PDSes)
       <--HTML----- app renders the combined view
```

## Growth plan

- `src/server/sessions.ts`: persistent session storage (the in-memory store is
  a placeholder).
- `src/server/moderation.ts`: takedown labels, writer removal, the allowlist.
- `src/components/`: UI once there is styling.
- Tests: unit tests next to the modules; the e2e flow in `scripts/`.

Anything that crosses a boundary (a new credential, a new external service, a
new dependency) is a design decision and belongs in `docs/decisions.md` first.
