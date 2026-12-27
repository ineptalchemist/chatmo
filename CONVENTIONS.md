# Conventions

## One thing per file

Each document covers one layer and stays current:
`docs/concepts.md` the protocol model, `docs/architecture.md` the system,
`docs/ux.md` the experience, `docs/stories.md` ephemeral content,
`docs/open-questions.md` what is undecided. A new topic gets a new file and a
line in `docs/README.md`, not a section buried in another.

## Writing

- Markdown, short paragraphs, tables for comparisons.
- Facts about atproto carry a source link and a date. Both Spaces and
  Atmosphere Groups are beta; undated facts are assumed stale.
- Decisions are recorded as "Decision: ... because ...", not as prose that
  hides the choice.
- Drawings are ASCII diagrams inside fenced code blocks.

## Naming

- Files and directories: lowercase, hyphenated (`open-questions.md`).
- Lexicons: reverse-DNS NSIDs under `space.chatmo.*` (D29); `space.chatmo.post`
  resolves at `_lexicon.chatmo.space`.
- Branches (jj bookmarks): short, descriptive (`docs-stories-design`).

## Status markers

Documents start with `Status: sketch | draft | settled | superseded`. `plan/`
entries are dated (`YYYY-MM-DD-short-name.md`).

## Testing

Every change adds or updates tests at the level that would catch its failure:

- **Unit** (`src/**/*.unit.test.ts`, Vitest, `pnpm test:unit`) - pure logic:
  lexicon validation, payload encode/decode and limits, feed merge/sort,
  story expiry, scope config, formatting helpers.
- **Protocol** (`test/protocol/*.test.ts`, `pnpm test:protocol`) - real space
  service and PDS behaviour against the in-process `@atproto/dev-env`
  TestNetwork: records, scopes, membership, blob uploads, list contracts.
- **Node** (`src/server/lexicons.test.ts`, `src/server/payload.test.ts`,
  `pnpm test:node`) - lexicon schemas validate and payload limits match the
  decisions in `docs/decisions.md` (D14, D18).
- **End-to-end** (`e2e/*.spec.ts`, `pnpm e2e`) - browser flows against the
  local PDS fixture: sign-in, post, story, comment, invite/accept/remove. A
  new page or user flow needs an e2e case.
- **Screenshots** (`e2e/stories.spec.ts`, `e2e/messages.spec.ts`,
  `e2e/profile.spec.ts`, `e2e/landing.spec.ts`, `e2e/errors.spec.ts`) - the
  stories, direct-message, profile-hub, landing and error-screen states in
  `e2e/__screenshots__/` (stories: mobile rail, composer popup, expanded and
  empty, desktop carousel, composer popup and expanded; messages: mobile/desktop
  inbox and thread; profile: mobile/desktop populated and empty circle;
  landing: mobile and desktop; errors: 404/500 at mobile and desktop; light +
  dark), with baselines generated on Linux CI and committed from a CI artifact;
  local runs skip them. Never generate baselines locally.

Rules:

- Before calling a change done, run `nix develop -c pnpm check` and
  `nix develop -c pnpm test` (and `nix develop -c pnpm e2e` when a browser flow
  changed); report the commands run and their real results.
- Never weaken, skip, or delete a test to make it pass.
- New suites and test files must run in CI (`.github/workflows/ci.yml`); a test
  that only exists locally rots. The functional e2e step discovers every tracked
  `e2e/[0-9][0-9]-*.spec.ts` automatically, while the six named screenshot specs
  remain in the screenshot job. New numbered specs must not require a workflow edit.
- The ten required branch-protection check names must always run to a terminal
  state; never route them away with workflow-level `paths` filters. Unknown paths
  or unavailable change history fail open to full coverage. Irrelevant categories
  finish with an explicit green no-op, never a missing check.
- Regenerate `src/lexicons/` with `pnpm lex:build`; never hand-edit generated
  files.

## Privacy vocabulary

Use "exclusive" or "members-only" for access control, and reserve "private" or
"confidential" for what encryption would provide. chatmo offers exclusivity,
not confidentiality.
