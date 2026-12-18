# yapchat

A local community for the Atmosphere: a web app where anyone with an AT Protocol
account (Bluesky, Blacksky, Northsky, ...) can join one shared, non-broadcast
space and chat, share media, and post 24-hour stories.

Yapchat is built on [atproto Spaces](https://atproto.com/guides/spaces) - the
access-controlled sibling of the public AT Protocol network - rather than on a
public repo. Space data is not rebroadcast by relays, so what is posted here
stays here: only members of the space can fetch it.

**Status: Foundation in progress.** The Astro app in `src/` renders the feed,
stories, members and compose pages; `docs/shape.md` maps the code and
`docs/decisions.md` records the settled choices.

## Why spaces

- Exclusivity by construction: a record belongs to exactly one space, and the
  space authority decides who may read it. There is no firehose for space data.
- Portable identity: members keep their own accounts on their own PDSes; the
  community is a space over many people's repos, not a walled-off server.
- Interoperable: any app admitted to the space can read the same data.

Spaces provide **access control, not confidentiality**: data is not end-to-end
encrypted, and the space host and each member's PDS can read what they store.
Yapchat is a private clubhouse, not a sealed envelope.

## Layout

- `src/` - the Astro app: `pages/` is the HTTP surface, `server/` holds every
  module that touches a credential (see `docs/shape.md`).
- `scripts/` - local tooling: the dev environment, the PDS fixture, the seed script (Playwright specs live in `e2e/`).
- `docs/` - the reference layer: concepts, architecture, shape, UX, stories, open questions.
- `plan/` - working notes and sketches, indexed by `plan/README.md`.
- `lexicons/` - Lexicon JSON for the `com.yapchat.*` records and space type (generated TS in `src/lexicons/`).

## Development

The stack is TypeScript on Astro, using the `@atproto/lex` and
`@atproto/lex-space` SDKs, with a spaces-enabled PDS as the space authority
for development. After `pnpm install`, `pnpm check` type-checks the app, `pnpm test`
runs the unit, protocol and node suites, and `pnpm e2e` runs the Playwright
browser flow.

The dev setup (local PDS fixture, certificates, why the server listens on 443)
is in `docs/development.md`; how the code is organized is in `docs/shape.md`.

See `AGENTS.md` for how to work on this repository.
