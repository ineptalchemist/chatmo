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
│   │   ├── db.ts        SQLite persistence (node:sqlite; data/yapchat.sqlite)
│   │   ├── stores.ts    OAuth state / session stores (memory for tests, SQLite default)
│   │   ├── session.ts   app sessions: opaque sid cookie -> DID (SHA-256 id)
│   │   ├── lexicons.ts  re-exports of the generated record schemas
│   │   ├── payload.ts   D14 payload encode/decode/validation and limits
│   │   ├── list.ts      list contracts: sort, cursor paging, profile join (D15)
│   │   ├── feed.ts      pure feed-sort and story-expiry helpers
│   │   ├── members.ts   roster from com.yapchat.member records + allowlist rules
│   │   ├── story-cleanup.ts   best-effort deletion of the author's own expired stories
│   │   ├── space-view.ts   SpaceView interface + fake-data selector
│   │   ├── space.ts     space operations: feed, post, story, replies, media, profiles, members
│   │   ├── fake-blobs.ts   deterministic fixture PNGs with real CIDv1 CIDs (dev only)
│   │   └── fake-space.ts   in-memory SpaceView backed by fixtures/ (dev only)
│   ├── lexicons/        generated schemas from lexicons/ (pnpm lex:build; do not edit)
│   ├── components/      Astro components (PostCard, StoryRing, StoryViewer, MemberList, ...)
│   ├── layouts/Base.astro  HTML shell, nav, skip link, token imports
│   ├── styles/          tokens.css, global.css
│   ├── middleware.ts    gates /dev/* to dev builds (404 in production)
│   └── pages/           Astro routes - the HTTP surface
│       ├── index.astro  home (sign-in form or links)
│       ├── feed.astro   the merged post+media timeline
│       ├── post.astro   compose
│       ├── stories.astro  24-hour media
│       ├── members.astro  the roster (roles from member records)
│       ├── media/[repo]/[cid].ts   BFF blob proxy for signed-in image views
│       ├── login.ts        POST handle -> OAuth redirect
│       ├── logout.ts       POST sign-out: drop the session row, clear the cookie
│       ├── oauth/callback.ts
│       ├── client-metadata.json.ts   OAuth client metadata
│       ├── jwks.json.ts            the client's public keys
│       └── dev/gallery.astro, dev/create-space.ts   development-only helpers
├── fixtures/            fake-mode JSON (feed, stories, members, media, profiles, space)
├── lexicons/            Lexicon JSON: com.yapchat.* and com.atproto.repo.strongRef
├── scripts/
│   ├── dev-netns.sh     dev server or Playwright runner in a private netns (port 443)
│   ├── dev.mjs          fixture + dev server (--seeded runs scripts/seed.mjs first)
│   ├── local-pds.mjs    local PDS + PLC fixture (dev-env, in-memory)
│   └── seed.mjs         deterministic seeded community space
├── e2e/                 Playwright specs and global setup
├── test/protocol/       protocol tests against @atproto/dev-env (in-process PDS;
│                        community-space + real space-service coverage)
├── docs/                the reference layer (this page included)
├── plan/                dated working notes, may go stale
└── .github/             workflows, templates, dependabot
```

## The one rule that matters

**A credential never leaves `src/server/`.** The browser may receive rendered
HTML and an opaque `sid` cookie; it may never receive an OAuth session token, a
delegation token, a space credential, or the client keyset. Pages call a
server function and render its result.

## Where a change goes

| Change | Lives in |
|---|---|
| A new record type | `lexicons/com/yapchat/*.json` + `pnpm lex:build`, a payload kind/limits in `src/server/payload.ts`, a scope in `config.ts` |
| A record shape change | `lexicons/` and `payload.ts` (D14 is settled; after v1 launch new content is a new NSID, D8) |
| A new space operation | `src/server/space.ts` (and `fake-space.ts`), exposed by a page |
| Sign-in / session behavior | `src/server/oauth.ts`, `stores.ts`, `session.ts`, `db.ts`, `pages/login.ts`, `pages/oauth/callback.ts`, `pages/logout.ts` |
| UI | `src/components/`, `src/layouts/`, `src/styles/`, `src/pages/` |
| Configuration | `src/server/config.ts`, documented in `.env.example` |
| Local tooling | `scripts/`, documented in `docs/development.md` |
| Tests | `src/**/*.unit.test.ts` (Vitest), `test/protocol/` (dev-env PDS), `e2e/` (Playwright via `pnpm e2e`) |

Record shapes are settled for v1 in [decisions.md](decisions.md) (D14: five
collections - `post`, `story`, `media`, `profile`, `member` - each a typed
plaintext envelope plus an opaque `payload` string). After v1 launch, new
content means a new NSID, not a shape change (D8).

## Flows

Sign in:

```
browser --POST /login--> app --authorize--> member's PDS (consent)
       <--302------ app <--callback(code)-- PDS
app stores the session in SQLite, sets an opaque sid cookie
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

- `src/server/moderation.ts`: takedown labels and writer removal. The allowlist
  itself lives in `src/server/members.ts` (roster + `com.yapchat.member`
  records, enforced on writes).

Anything that crosses a boundary (a new credential, a new external service, a
new dependency) is a design decision and belongs in `docs/decisions.md` first.
