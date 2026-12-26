# 2026-12-26 - Spaces: what write access to another's space enforces

After the D39 live smoke (issue #117, [2026-12-26-d39-live-smoke.md](2026-12-26-d39-live-smoke.md)).
Question raised: a full-access session for B could `com.atproto.space.createRecord` in
**B's own repo** inside **A's authority space** even though B was a read-only member
(`write:false`) and later unfriended. Is that a PDS gap, and how should chatmo control
when a user may write to another's space?

## Answer

It is the specified atproto spaces model, not a PDS gap. A member's `write` access
controls whether the **space host** tracks that account as a writer (`listWriters`) and
notifies syncers — it does **not** prevent the account's own PDS from accepting a record
into the account's own repo. A space host that receives a write notification for an
unauthorized repo rejects it; the writer's PDS logs the permanent rejection and moves on.
Applications are responsible for which repos/records they include in views.

So the boundary that matters is: (1) the space host's writer set, and (2) the reader's
own choice of repos. Chatmo's DM design already does not depend on `write:false` as a
write-prevention gate; it reads only the outbox authority's repo.

## Evidence

### Spec — proposal 0016 (github.com/bluesky-social/proposals/blob/main/0016-permissioned-data/README.md, read 2026-12-26)

- §Write notifications, line 582: "The space host should reject write notifications for
  repos which are not authorized to write to the space."
- §Write notifications, line 588: "The space authority controls which writers it tracks
  and which write notifications it sends, and may exclude or rate-limit them for any
  reason…"
- §The sync boundary (writer set), line 612: the writer set "enumerates accounts that
  have **written at least one record** into the space, not the broader set of accounts
  that are merely *allowed* to write…"; line 616: "A syncer does not treat a repo
  outside the writer set as part of the space, but applications may still exclude repos
  that are included…"
- §Baseline policies, line 885: "In each baseline policy, reading and writing are
  independent permissions. Read access controls whether a space credential is minted.
  **Write access controls whether the authority tracks the writer in `listWriters` and
  notifies syncers of their writes. It does not prevent an account from writing records
  into its own space repo, and applications remain responsible for deciding which
  records to include in their views.**"
- §memberspace, line 915: `publicWrite` = "Track and notify syncers of any user's
  writes, rather than only members'."; line 936: "When `removeMembers` removes a
  member, or `putMembers` revokes a member's write access, the authority SHOULD also
  remove that account from the writer set."
- §Access control in applications, lines 1015–1026: "Application services are
  responsible for appropriately restricting access to space data that they serve… the
  syncing application is responsible for understanding and enforcing this application
  semantic in the views that it serves."
- §Legacy sessions, line 804: "A PDS may also accept legacy sessions created with the
  full account password on space methods… Applications SHOULD NOT rely on this…"

### Reference PDS (bluesky-social/atproto, checked 2026-12-26)

- `packages/pds/src/api/com/atproto/space/createRecord.ts` (same shape in putRecord,
  deleteRecord, applyWrites, clearRecords):
  - auth `ACCESS_FULL` with `authorization()` (accepts OAuth token or legacy full-access
    session; the permissions assertion is optional-chained);
  - `if (repo !== did) throw Forbidden('repo must match authenticated user')`;
  - `auth.credentials.permissions?.assertSpace(ref, {action:'create', collection})` —
    for OAuth sessions only; a legacy password session has no permission set and skips
    it (PR #6086 "pds: require OAuth on space endpoints" proposed closing that; closed
    without merge 2026-11-30);
  - commits to the caller's own repo (`actorTxn.space.applyWrites`), then
    `fireNotifyRepoUpdate` → `SpaceNotifications.notify`.
  - There is no membership/write check on the write path.
- `packages/pds/src/space-notifications.ts` (`deliver`): if the authority is local, calls
  `processNotifyRepoUpdate`; otherwise POSTs `notifyRepoUpdate` to the host. Non-retryable
  errors (403) are logged ("space notification will not be retried") and dropped; network
  errors/5xx are queued for retry.
- `packages/pds/src/api/com/atproto/space/util.ts` `processNotifyRepoUpdate`:
  `authorizeRepo({space, policy, repo, access:'write'})`; if false →
  `ForbiddenError('Repo is not authorized to write to the space')`; otherwise
  `recordWriter` + forward `repoWrite` to syncers.
- `packages/pds/src/space-policy/manager.ts` `authorizeRepo`: authority always true;
  personalspace others false; memberspace: read → `member.read` (or `publicRead`),
  write → `member ? !!member.write : policy.publicWrite === true` ("A member without
  write access stays excluded even under publicWrite"); managedspace → app
  `checkAccess`. `putMembers({write:false})` and `removeMembers` call
  `removeWriter` and return `removedWriters` (manager.ts:101–160).
- PDS tests state it as intended:
  - `packages/pds/tests/space/access.test.ts:234–246` "tracks no writer but the
    authority": "Dan may write to his own repo in the space, but the authority refuses
    its notification"; `listWriters` = [alice].
  - `packages/pds/tests/space/records.test.ts:117–153` refuses writes to another
    account's repo (403); `:155–165` "writes to another authority's space without
    checking it exists".
  - `packages/pds/tests/space/policy.test.ts:467–487` drops removed members and revoked
    writers from the writer set and notifies syncers.

### What the D39 smoke saw (matches the model)

- B (read-only, later unfriended) could create/delete records in B's **own repo** inside
  A's authority space (200); A's repo writes from B were 403. A's `writers()` stayed
  `[A]` — the host refused B's write notification, so B was never in A's writer set or
  the space sequence. Chatmo never reads repo=B in A's outbox (D39 reads repo=authority
  for each outbox), so those records were invisible to chatmo and were deleted during
  cleanup.

## What this means for chatmo

- **Direct messages (D39)**: being a read-only member (`write:false`) means A's PDS
  (space host) will not track B's repo as a writer; it does not stop B's own PDS from
  storing records locally under the URI. D39 does not rely on that: `listDirectThread`
  reads repo=A from A's outbox and repo=B from B's outbox (authority = repo in every
  read), and chatmo's OAuth grant only allows `space.chatmo.message` create/delete with
  `authority=self` — the web/native app cannot write into another user's outbox space at
  all. Peer own-repo writes under A's authority space are ignored by chatmo.
  `docs/concepts.md` / D39 wording ("read-only member") remains true as a host
  track/sync statement; no design change required.
- **Community spaces**: chatmo intentionally uses the "write to another's space in your
  own repo" feature. A mutual friend is `putMembers(..., {read:true, write:true})` in the
  owner's community space (`addMemberInOwnSpace`, `src/server/space.ts:2036`) and writes
  `space.chatmo.storyComment` (and `space.chatmo.profile`) in their own repo under the
  owner's authority (`createStoryComment`, `:1622–1652`; `listStoryComments`, `:1520–`
  reads repo=commenter only for commenters derived from the owner's roster, plus the
  owner; `getStoryFeed` reads owner repos only). OAuth scopes restrict chatmo's own
  `authority=*` writes to `profile` create/update and `storyComment` create/delete
  (`src/server/config.ts:42–48`); stories/members are `authority=self`.
  Unfriending calls `removeMembers`, which drops the writer from the owner's writer set.
  A non-friend's local records under the owner's space are never enumerated by chatmo
  (roster-derived), and extra collections from a friend are ignored by views — this is
  "applications decide which records to include".
- **What "control when a user may write to another's space" can and cannot mean here**:
  - Can control: membership/member `write` flag (and `publicWrite`/managedspace) →
    whether the host tracks/notifies; OAuth `space:` scopes → what an app may ask the
    PDS to write where; app view filtering → what is displayed/indexed; removal calls →
    host drops the writer from the writer set.
  - Cannot control at protocol level: another account's PDS accepting records into its
    own repo locally. The writer's own PDS is the only place such a commit happens, and
    it does not consult the space's policy. Only the host's writer set / syncers / app
    views can ignore it.
- **Don't rely on `listWriters` for chatmo's own reads**: cross-host
  bsky.social→bsky.social write notifications currently time out (~10 s writes, writers
  never reach `listWriters`; open issue bluesky-social/atproto#6104, 2026-12-03) and
  authority migration has a related open issue (#6223). Chatmo's roster/fixed-repo reads
  avoid this dependency.

## Outcome (landed 2026-12-26)

- No code or design change for D39 or community spaces; the behavior is expected and
  chatmo's views already scope their reads.
- Docs corrected: `docs/concepts.md` Access control carries the writer-set semantics;
  `docs/decisions/messages.md` notes read-only membership is a tracking control;
  `docs/smoke-test.md` addendum item 3 and the live-smoke plan reframe the observation as
  expected writer-set behavior; the live-smoke plan records the cleanup.
- Optional later (not needed): a unit test asserting DM reads always pass the outbox
  authority as `repo` (current code already does).
- No upstream issue filed — documented behavior. Watch #6104/#6223 only if chatmo ever
  relies on writer sets.
