# 2026-12-22 - chatmo rename plan

Status: working note. Staged rename yapchat -> chatmo; the decision itself is
D29 in `docs/decisions.md`. S0-S4 are done; S5 repo prep is done and the
publish is blocked on the owner (publisher account, TXT record), one worker per
stage, one at a time (they overlap in files). S1-S3 land before soft launch, S2
before any real records exist (D8's launch deadline); S4 at a quiet moment; S5
around launch.

## Order

#58 lands, then S0 -> S1 -> S2 -> S3 -> S4 -> S5. S2 goes before tooling and
repo renames because it carries the deadline: before real users write records.
No other yapchat worktrees open during S2-S4.

## S0 - Record decisions (docs only) - done

This commit: D29 in `docs/decisions.md` with amended-by notes at D1, D8 and the
D17 amendment; `CONVENTIONS.md` Naming moved to `space.chatmo.*`; this plan
note. No code, no product copy, no history rewrites in old entries or dated
plan notes.

Checks: `node scripts/check-doc-links.mjs`; CI green on merge.
Rollback: revert the commit.

## S1 - Display name (done)

Rename every user-visible "Yapchat" wordmark to lowercase `chatmo`: top bar,
nav, error/404/500 screens, `/` landing, stories/friends titles, dev gallery
and stories pages, OAuth `client_name`, README/SECURITY, bug-report template,
current-state docs (not old decisions), `docs/design.md` wordmark sections,
`design/tokens.json` `$description` fields. LICENSE holder line becomes
`Chatmo contributors`. The sparkle-group sweep (D28: StoriesTopBar,
StoriesEmptyState, ErrorScreen, pages/index) rides along as its own commit.
Depends on #58 landing (it adds more wordmark copy, deliberately still
yapchat).

Checks: `pnpm check`, `pnpm test`, `pnpm e2e`, check-doc-links;
`rg -i yapchat src/pages src/components` shows only identifiers;
`pnpm tokens:build` leaves no unexpected diff. The stories screenshot job
fails by design (wordmark changed): take actual baselines from the
`playwright-screenshot-results` artifact of a PR run, commit them, rerun to
green. Then CI/Security/CodeQL green on main.

Risks: users see the new name on the PDS consent screen.
Rollback: revert the commit (including baselines).

## S2 - Lexicon namespace `com.yapchat.*` -> `space.chatmo.*` (done)

Move `lexicons/com/yapchat/*.json` to `lexicons/space/chatmo/` (7 files incl.
`community.json`; space type name stays `community`), regenerate
`src/lexicons/` with `pnpm lex:build` (never hand-edit), then update every
consumer: server lexicon list, OAuth scope config (all SPACE_SCOPES), space
service and views, fake space, membership, fixtures, seed script, unit /
protocol / node / e2e tests, the `.gitleaks.toml` comment, and the current docs
(concepts, architecture, shape, stories).

Checks: `pnpm lex:build` twice = no diff; `pnpm check`; `pnpm test`
(unit/protocol/node); `pnpm e2e`; `rg 'com\.yapchat' src lexicons scripts test
fixtures e2e` = 0; gitleaks (new `at://` fixture URIs must not trip the TID
allowlist); CI/Security/CodeQL green. Verify the scope-check re-consent path
with its unit tests and one real sign-in.

Risks: records under `com.yapchat.*` become invisible to the app (this is a
protocol rename, not an edit); every existing session must re-consent; old
member records and local sqlite pending-membership rows are orphaned - wipe
`data/` and reseed. Cheap only while there are no real records; S5 publication
makes the shapes a lasting public commitment.

Rollback: revert the commit (and re-consent again).

## S3 - Tooling identifiers (done)

`YAPCHAT_*` env vars -> `CHATMO_*` (`.env.example`, flake.nix, dev/netns/seed/
local-PDS scripts, astro config, playwright config, e2e global setup);
`yapchat.localtest.me` -> `chatmo.localtest.me`; package name; sqlite file
name; `e2e/yapchat.spec.ts` -> `chatmo.spec.ts` (and its ci.yml reference);
CI workflow env; server config/db/oauth kid/log prefixes; test emails
`*@yapchat.test`; icon/favicon gradient ids; `design/tokens.json` extension
keys (then `pnpm tokens:build`); docs (development, smoke-test, testing,
architecture). No yapchat fallbacks anywhere.

Checks: full loop (`pnpm check`, `pnpm test`, `pnpm e2e`) plus a manual
`pnpm dev:seeded` sign-in; `rg -i yapchat` shows only history docs; actionlint;
CI/Security/CodeQL green with unchanged job names so required checks still
match; screenshots expected unchanged.

Risks: every developer must regenerate the mkcert leaf for the new host; a
shell or `.env` still setting `YAPCHAT_*` is silently ignored; local sqlite
resets unless moved.

Rollback: revert; old cert dir and data file remain on disk.

## S4 - Repo and local names - done

Done 2026-12-23: both GitHub repositories and the local directories are renamed
(old directory names remain as symlinks); the Hermes board and other tool
reference names are unchanged.

Precondition: no running task, all extra jj workspaces forgotten (moving the
repo breaks them). Rename GitHub yapchat and yapchat-design, `jj git remote
set-url`, fix absolute links in docs/design.md and README, optionally local
directory names, the Hermes board and other tool references.

Checks: `jj git fetch`; the old URL redirects; branch protection and code
scanning settings still listed; a push triggers all required checks.

Risks: public URL change; GitHub redirects break if a new repo later takes the
old name.

Rollback: rename back (do not reuse the old name meanwhile).

## S5 - Publish lexicons from chatmo.space (repo prep done; blocked on owner)

Repo prep landed 2026-12-23: `space.chatmo.community` declares
`"title": "chatmo"` (shown on the PDS consent screen; `pnpm lex:build` leaves
`src/lexicons/` unchanged and a node test guards the JSON declaration), and the
full publishing runbook is [development.md, Publishing
lexicons](../docs/development.md#publishing-lexicons). Nothing was published to
the live network and no DNS, credentials or OAuth scopes were touched.

Needs S2, the dedicated publisher account, and the owner-set DNS. Steps: the
owner sets the Cloudflare TXT `_lexicon.chatmo.space` = `did=<publisher DID>`;
publish the 7 schemas as `com.atproto.lexicon.schema` records (rkey = NSID);
the space `title` in the community declaration is already in place. Then the
#32 remainder: with a resolvable declaration, decide whether `collection=*` on
read/manage grants can go (authority=`*` stays, D17 amendment). Hosting/deploy
at https://chatmo.space is a separate task, not part of the rename.

Owner checklist:
- [ ] Create/choose the dedicated publisher account, store its app password
      outside this repo, and record its DID (only the DID goes in DNS).
- [ ] Cloudflare DNS for `chatmo.space`: TXT `_lexicon` =
      `did=<publisher DID>`; check `dig +short TXT _lexicon.chatmo.space`.
- [ ] Operator: install `goat` per development.md (`nixpkgs#goat` is a
      different tool), run `goat lex check-dns lexicons/space/chatmo/`, then
      `goat lex publish lexicons/space/chatmo/` (expect seven green; do not
      pass `--skip-dns-check`).
- [ ] Verify `goat lex resolve` for all seven NSIDs, `goat lex status`, and
      `"title": "chatmo"` in `space.chatmo.community`.
- [ ] After publish: check the consent screen title and named space-type
      resolution on a real PDS; then decide on dropping `collection=*` (#32;
      scope changes trigger re-consent).

Checks: `dig TXT _lexicon.chatmo.space`; `goat lex resolve` for each NSID;
`docs/smoke-test.md` against a real spaces PDS with the publication in place,
consent screen included.

Risks: publication is a public, lasting commitment to the shapes; losing the
DNS or the DID loses the namespace.

Rollback: delete the schema records (`goat lex unpublish`) and the TXT record;
caches may lag and third parties may already have resolved them.
