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
- Lexicons: reverse-DNS NSIDs under `com.yapchat.*` once the domain is settled.
- Branches (jj bookmarks): short, descriptive (`docs-stories-design`).

## Status markers

Documents start with `Status: sketch | draft | settled | superseded`. `plan/`
entries are dated (`YYYY-MM-DD-short-name.md`).

## Privacy vocabulary

Use "exclusive" or "members-only" for access control, and reserve "private" or
"confidential" for what encryption would provide. Yapchat offers exclusivity,
not confidentiality.
