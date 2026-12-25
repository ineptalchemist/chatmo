# chatmo - working on this repository

A local community app on atproto spaces: each account owns its own personal
story space, shared with mutual followers' mutuals through members' own PDSes,
with the web app as the only view today (native direct-client apps are settled
in D33, not built yet). The Astro app lives in `src/` (`docs/shape.md` maps
it), and `docs/decisions.md` records the settled choices.

## Where things are

- `README.md` - the human view: what chatmo is, the space model, status.
- `CONVENTIONS.md` - how this repository is organized and the rules for each file.
- `docs/` - the reference layer. `concepts.md` is the data model, `architecture.md`
  the system shape, `ux.md` the user experience, `stories.md` the ephemeral
  content design, `open-questions.md` what is not decided.
- `plan/` - working notes, indexed by `plan/README.md`. Experiments, spikes, and
  the status of unfinished work live here; `docs/` stays current.

## The project in one paragraph

chatmo is a story app - today a web app (confidential-client BFF, D9), with
native apps planned as direct public OAuth clients (D33). A visitor signs in
with their AT Protocol account (Bluesky, Blacksky, Northsky, anything). Their
PDS mints a delegation token and the client exchanges it for a short-lived
space credential. Stories, comments and friendships are records in each
member's own repo, in their personal space, visible only to accepted mutuals.
Nothing is broadcast to the public network.

## Rules

- Design first. Do not add code until the design in `docs/` says what it does.
- Never commit secrets, space credentials, API tokens or private keys.
- Protocol facts belong in docs with a source URL and a date; both spaces and
  groups are beta and the facts can change.
- Keep "private" precise: exclusivity (access control), never confidentiality.

## The loop

Run everything from `nix develop` (Node 24 + pnpm; setup details in
`docs/development.md`). The three commands that define the loop:

- `nix develop -c pnpm dev:seeded` - seed the local PDS fixture (alice, bob,
  carol, dave), serve the app at `https://chatmo.localtest.me`, and give you a
  populated space to look at. `pnpm dev` serves without seeding;
  `CHATMO_DATA=fake pnpm dev` renders from `fixtures/*.json` with no PDS.
- `nix develop -c pnpm test` - unit (`test:unit`), in-process protocol
  (`test:protocol`) and node (`test:node`) suites.
- `nix develop -c pnpm e2e` - the Playwright browser flow against the local PDS
  fixture, in a private network namespace.

`nix develop -c pnpm check` is the Astro typecheck (the bar is 0 errors), and
`nix develop -c pnpm lex:build` regenerates `src/lexicons/` after editing
`lexicons/**` - never hand-edit generated files. CI
(`.github/workflows/ci.yml`) runs `pnpm check`, the unit and protocol tests,
and the e2e and screenshot jobs. The first local run needs the one-time
`mkcert` certificate from `docs/development.md`; screenshot baselines are
generated on Linux CI, never locally. Testing rules are in `CONVENTIONS.md`.
