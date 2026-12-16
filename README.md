# yapchat

A local community for the Atmosphere: a web app where anyone with an AT Protocol
account (Bluesky, Blacksky, Northsky, ...) can join one shared, non-broadcast
space and chat, share media, and post 24-hour stories.

Yapchat is built on [atproto Spaces](https://atproto.com/guides/spaces) - the
access-controlled sibling of the public AT Protocol network - rather than on a
public repo. Space data is not rebroadcast by relays, so what is posted here
stays here: only members of the space can fetch it.

**Status: sketch.** No code yet. The design lives in `docs/`.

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

- `docs/` - the reference layer: concepts, architecture, UX, stories, open questions.
- `plan/` - working notes and sketches, indexed by `plan/README.md`.
- `lexicons/` - the Lexicon schemas the app defines (empty until the design settles).

## Development

No toolchain yet. The intended stack is a TypeScript web app using the
`@atproto/lex` and `@atproto/lex-space` SDKs, with a spaces-enabled PDS as the
space authority for development.

See `AGENTS.md` for how to work on this repository.
