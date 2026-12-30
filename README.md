# chatmo

A members-only story app for the Atmosphere: a web app where anyone with an AT
Protocol account (Bluesky, Blacksky, Northsky, ...) signs in, adds their
mutuals, and shares 24-hour stories and comments with just those people. Each
account owns its own personal space - there is no shared community feed.
The Android app (`native/`, D33/D36/D38 in `docs/decisions.md`) is a direct
public OAuth client; iOS is planned (#102).

chatmo is built on [atproto Spaces](https://atproto.com/guides/spaces) - the
access-controlled sibling of the public AT Protocol network - rather than on a
public repo. Every account's stories live in its own space, membership is the
mutual-friend relation, and space data is not rebroadcast by relays: only the
owner and their accepted mutuals can fetch it.

**Policies (alpha):** [privacy & trust](https://chatmo.space/privacy) and
[terms & acceptable use](https://chatmo.space/terms); engineering detail lives in
[`docs/trust.md`](docs/trust.md).

**Status: Foundation complete; web app live.** The Astro app in `src/`
renders the stories, friends, sign-in and sign-out flows; CI runs the
typecheck, the unit/protocol/e2e tests and the stories screenshot checks;
`docs/shape.md` maps the code and `docs/decisions.md` records the settled
choices. The native Android app (D33/D36/D38, `native/`) is built and live-verified
(`docs/native.md`); iOS is planned (#102).

## Why spaces

- Exclusivity by construction: a record belongs to exactly one space, and the
  space authority decides who may read it. There is no firehose for space data.
- Portable identity: members keep their own accounts on their own PDSes; each
  member is the authority of their own story space over their own repo, not a
  walled-off server.
- Interoperable: any app admitted to a space can read the same data.

Spaces provide **access control, not confidentiality**: data is not end-to-end
encrypted, and the space host and each member's PDS can read what they store.
chatmo is members-only, not a sealed envelope.

## Layout

- `src/` - the Astro app: `pages/` is the HTTP surface, `server/` holds every
  module that touches a credential (see `docs/shape.md`).
- `scripts/` - local tooling: the dev environment, the PDS fixture, the seed script (Playwright specs live in `e2e/`).
- `docs/` - the reference layer: concepts, architecture, shape, UX, stories, open questions.
- `plan/` - working notes and sketches, indexed by `plan/README.md`.
- `lexicons/` - Lexicon JSON for the `space.chatmo.*` records and space type (generated TS in `src/lexicons/`).

## Development

The stack is TypeScript on Astro, using the `@atproto/lex` and
`@atproto/lex-space` SDKs, with a spaces-enabled PDS as the space authority
for development. After `pnpm install`, `pnpm check` type-checks the app, `pnpm test`
runs the unit, protocol and node suites, and `pnpm e2e` runs the Playwright
browser flow.

The dev setup (local PDS fixture, certificates, why the server listens on 443)
is in `docs/development.md`; how the code is organized is in `docs/shape.md`.

See `AGENTS.md` for how to work on this repository.
