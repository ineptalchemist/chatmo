# Story submission idempotency and composer submit lock (2026-12-24)

Issue: implementation for the duplicate own-story diagnosis; deletion follow-up is #92.

## Problem

- Owner posted two stories and saw each twice in the expanded carousel; a comment on one copy was absent on the twin, proving separate story records/rkeys.
- Single composer POST creates one story record in both fake and real service. Production logs showed a PDS `uploadBlob` 504 during the posting window; the composer had no submit guard, so a slow upload could be submitted twice.
- Commenting only creates a `space.chatmo.storyComment`; it never creates stories. The rail shows one own card because it groups by repo; the carousel shows every active story record.

## Design

Decision D32 (`docs/decisions.md`), design notes `docs/design.md` §12.5 and `docs/design-stories.md` §5:
- Hidden 13-char TID-shaped `submissionId` per live composer render; valid id becomes explicit story rkey (lexicon `tid` unchanged).
- `createOwnStory` pre-checks existing own story at that rkey and catches `RecordAlreadyExists` on concurrent replay, returning existing `{uri, cid}`; malformed/missing id keeps server-generated TID fallback.
- Failed POST re-renders composer retaining the posted valid id.
- Client submit lock: first submit sets `data-submitting`/`aria-busy`, disables button, prevents repeated submit; bfcache `pageshow` reset.
- Fake-space mirrors replay.

## Verification

- [x] `pnpm check` — 0 errors, 0 warnings, 1 pre-existing hint (`scripts/local-pds.mjs`).
- [x] `pnpm test` — unit 320 passed (40 files, adds `story-submission.unit.test.ts` 3 tests), protocol 19 passed (3 files, adds D32 replay/concurrent test), node 35 passed.
- [x] `node scripts/check-doc-links.mjs` — 33 markdown files, 56 relative links ok.
- [x] `pnpm tokens:build --check` — tokens unchanged.
- [x] `pnpm e2e` locally — 38 passed, 12 screenshot-skipped in the netns against the seeded PDS fixture (including the new composer lock + concurrent duplicate test and preserved-id assertion in the invalid-upload test).
- CI checks + Deploy + live production/VPS check run on the push to main; screenshots are not expected to change (the transient disabled state is not rendered in `/dev/stories`), refresh from the CI artifact only if CI reports a diff.

## Follow-ups

- Story deletion mechanism: #92 (owner backlog, P2-later).
- Real-device swipe/keyboard QA for D18 remains manual from #91.
