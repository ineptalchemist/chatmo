# yapchat - working on this repository

A local community app on atproto spaces: one shared space, many members' PDSes,
a web app as the only view. No code yet; this repo is a design sketch in
progress.

## Where things are

- `README.md` - the human view: what yapchat is, the space model, status.
- `CONVENTIONS.md` - how this repository is organized and the rules for each file.
- `docs/` - the reference layer. `concepts.md` is the data model, `architecture.md`
  the system shape, `ux.md` the user experience, `stories.md` the ephemeral
  content design, `open-questions.md` what is not decided.
- `plan/` - working notes, indexed by `plan/README.md`. Experiments, spikes, and
  the status of unfinished work live here; `docs/` stays current.

## The project in one paragraph

Yapchat is a web app at `club.example.com` (say). A visitor signs in with their
AT Protocol account; their PDS (Bluesky, Blacksky, Northsky, anything) mints a
delegation token; the space authority exchanges it for a short-lived space
credential. Reads and writes then go to the shared space: posts, media, and
stories are records in each member's own repo, in that space. The app is the
only view; nothing is broadcast to the public network.

## Rules

- Design first. Do not add code until the design in `docs/` says what it does.
- Never commit secrets, space credentials, API tokens or private keys.
- Protocol facts belong in docs with a source URL and a date; both spaces and
  groups are beta and the facts can change.
- Keep "private" precise: exclusivity (access control), never confidentiality.

## The loop

Not settled yet. Once there is code, this section gets the build, test and lint
commands, and the CI workflow mirrors them.
