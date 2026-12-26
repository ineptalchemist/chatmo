import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FRIEND_STATE_MAX_ENTRIES,
  FRIEND_STATE_STORAGE_KEY,
  FriendLocalStateStore,
  MemoryFriendStateStorage,
  evaluateGraceCleanup,
  validateFriendLocalState,
  type FriendLocalState,
} from '../src/data/friend-state';

const ALICE = 'did:plc:alice';
const BOB = 'did:plc:bob';
const CAROL = 'did:plc:carol';
const HOUR = 60 * 60 * 1000;

describe('friend local state store (D34/D38)', () => {
  it('records verified edges and resets denial/pending state', async () => {
    const store = new FriendLocalStateStore();
    await store.markAcceptedPending(ALICE, BOB, 2000);
    expect(await store.get(ALICE, BOB)).toEqual({
      viewerDid: ALICE,
      otherDid: BOB,
      previouslyVerifiedAt: null,
      firstDeniedAt: null,
      denialSyncs: 0,
      pendingHalfExpiresAt: 2000,
    });

    const verified = await store.recordVerified(ALICE, BOB, 3000);
    expect(verified).toEqual({
      viewerDid: ALICE,
      otherDid: BOB,
      previouslyVerifiedAt: 3000,
      firstDeniedAt: null,
      denialSyncs: 0,
      pendingHalfExpiresAt: null,
    });
    expect(await store.get(ALICE, BOB)).toEqual(verified);

    const first = await store.recordDefinitiveDenial(ALICE, BOB, 4000);
    expect(first).toMatchObject({
      previouslyVerifiedAt: 3000,
      firstDeniedAt: 4000,
      denialSyncs: 1,
    });
    const second = await store.recordDefinitiveDenial(ALICE, BOB, 5000);
    expect(second).toMatchObject({
      previouslyVerifiedAt: 3000,
      firstDeniedAt: 4000,
      denialSyncs: 2,
      pendingHalfExpiresAt: null,
    });

    const reverified = await store.recordVerified(ALICE, BOB, 6000);
    expect(reverified).toMatchObject({
      previouslyVerifiedAt: 6000,
      firstDeniedAt: null,
      denialSyncs: 0,
      pendingHalfExpiresAt: null,
    });
  });

  it('does not set a pending marker over a previously verified edge', async () => {
    const store = new FriendLocalStateStore();
    await store.recordVerified(ALICE, BOB, 1000);
    await store.markAcceptedPending(ALICE, BOB, 2000);
    expect((await store.get(ALICE, BOB))?.pendingHalfExpiresAt).toBeNull();
  });

  it('clears observations per pair and clears all on sign-out', async () => {
    const store = new FriendLocalStateStore();
    await store.recordVerified(ALICE, BOB, 1000);
    await store.recordVerified(ALICE, CAROL, 1000);
    await store.clearAfterOwnHalfRemoved(ALICE, BOB);
    expect(await store.get(ALICE, BOB)).toBeNull();
    expect(await store.get(ALICE, CAROL)).not.toBeNull();
    expect((await store.listForViewer(ALICE)).map((s) => s.otherDid)).toEqual([CAROL]);

    await store.clearAll();
    expect(await store.listForViewer(ALICE)).toEqual([]);
  });

  it('validates storage shape on read and drops malformed documents/entries', async () => {
    const storage = new MemoryFriendStateStorage();
    const store = new FriendLocalStateStore({ storage });
    expect(validateFriendLocalState(null)).toBeNull();
    expect(validateFriendLocalState({ viewerDid: ALICE, otherDid: BOB })).toBeNull();
    expect(
      validateFriendLocalState({
        viewerDid: ALICE,
        otherDid: BOB,
        previouslyVerifiedAt: 1,
        firstDeniedAt: 2,
        denialSyncs: 3,
        pendingHalfExpiresAt: null,
      }),
    ).not.toBeNull();

    storage.write(FRIEND_STATE_STORAGE_KEY, '{not-json');
    expect(await store.get(ALICE, BOB)).toBeNull();

    storage.write(FRIEND_STATE_STORAGE_KEY, JSON.stringify({ v: 2, entries: [] }));
    expect(await store.get(ALICE, BOB)).toBeNull();

    const valid: FriendLocalState = {
      viewerDid: ALICE,
      otherDid: BOB,
      previouslyVerifiedAt: 10,
      firstDeniedAt: null,
      denialSyncs: 0,
      pendingHalfExpiresAt: null,
    };
    storage.write(
      FRIEND_STATE_STORAGE_KEY,
      JSON.stringify({
        v: 1,
        entries: [
          valid,
          { viewerDid: ALICE, otherDid: CAROL, denialSyncs: -1 },
          { viewerDid: 7, otherDid: BOB },
          { ...valid, previouslyVerifiedAt: 'yesterday' },
          { ...valid, otherDid: ALICE, previouslyVerifiedAt: 11 },
        ],
      }),
    );
    expect(await store.get(ALICE, BOB)).toEqual(valid);
    expect(await store.get(ALICE, CAROL)).toBeNull();
    expect(await store.get(ALICE, ALICE)).toMatchObject({ previouslyVerifiedAt: 11 });
  });

  it('bounds stored entries and keeps the newest observations', async () => {
    const storage = new MemoryFriendStateStorage();
    expect(DEFAULT_FRIEND_STATE_MAX_ENTRIES).toBeGreaterThan(1);
    const store = new FriendLocalStateStore({ storage, maxEntries: 3 });
    for (let i = 0; i < 5; i += 1) {
      await store.recordVerified(ALICE, `did:plc:friend${i}`, 1000 + i);
    }
    const listed = await store.listForViewer(ALICE);
    expect(listed.map((state) => state.otherDid)).toEqual([
      'did:plc:friend2',
      'did:plc:friend3',
      'did:plc:friend4',
    ]);
    expect(await store.get(ALICE, 'did:plc:friend0')).toBeNull();
    const raw = JSON.parse(storage.read(FRIEND_STATE_STORAGE_KEY) ?? '{}') as {
      entries?: unknown[];
    };
    expect(raw.entries).toHaveLength(3);

    const reopened = new FriendLocalStateStore({ storage, maxEntries: 10 });
    expect((await reopened.listForViewer(ALICE)).map((s) => s.otherDid)).toEqual([
      'did:plc:friend2',
      'did:plc:friend3',
      'did:plc:friend4',
    ]);
  });

  it('stores no secret fields', async () => {
    const storage = new MemoryFriendStateStorage();
    const store = new FriendLocalStateStore({ storage });
    await store.recordVerified(ALICE, BOB, 1000);
    await store.markAcceptedPending(ALICE, CAROL, 2000);
    const raw = JSON.parse(storage.read(FRIEND_STATE_STORAGE_KEY) ?? '{}') as {
      entries: Array<Record<string, unknown>>;
    };
    for (const entry of raw.entries) {
      expect(Object.keys(entry).sort()).toEqual([
        'denialSyncs',
        'firstDeniedAt',
        'otherDid',
        'pendingHalfExpiresAt',
        'previouslyVerifiedAt',
        'viewerDid',
      ]);
    }
  });

  it('serializes concurrent mutations without losing updates', async () => {
    const storage = new MemoryFriendStateStorage();
    const store = new FriendLocalStateStore({ storage, maxEntries: 20 });
    await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        store.recordVerified(ALICE, `did:plc:c${i}`, 1000 + i),
      ),
    );
    expect(await store.listForViewer(ALICE)).toHaveLength(8);
  });

  it('gates grace cleanup on previously verified + definitive + 2 syncs + 24 h', () => {
    const base: FriendLocalState = {
      viewerDid: ALICE,
      otherDid: BOB,
      previouslyVerifiedAt: 1000,
      firstDeniedAt: 2000,
      denialSyncs: 2,
      pendingHalfExpiresAt: null,
    };
    expect(
      evaluateGraceCleanup(base, { denialKind: 'definitive', nowMs: 2000 + 24 * HOUR }),
    ).toEqual({ remove: true, reason: 'remove' });
    expect(
      evaluateGraceCleanup(base, { denialKind: 'definitive', nowMs: 2000 + 24 * HOUR - 1 }),
    ).toEqual({ remove: false, reason: 'within-grace' });
    expect(
      evaluateGraceCleanup(
        { ...base, denialSyncs: 1 },
        { denialKind: 'definitive', nowMs: 2000 + 30 * HOUR },
      ),
    ).toEqual({ remove: false, reason: 'awaiting-second-sync' });
    expect(
      evaluateGraceCleanup(
        { ...base, previouslyVerifiedAt: null },
        { denialKind: 'definitive', nowMs: 2000 + 30 * HOUR },
      ),
    ).toEqual({ remove: false, reason: 'not-previously-verified' });
    for (const denialKind of ['transient', 'scope-or-auth', 'unknown'] as const) {
      expect(
        evaluateGraceCleanup(base, { denialKind, nowMs: 2000 + 30 * HOUR }),
      ).toEqual({ remove: false, reason: 'not-definitive-denial' });
    }
    expect(
      evaluateGraceCleanup(null, { denialKind: 'definitive', nowMs: 2000 + 30 * HOUR }),
    ).toEqual({ remove: false, reason: 'no-observation' });
  });

  it('never cleans up during a pending/accept window', () => {
    const pending: FriendLocalState = {
      viewerDid: ALICE,
      otherDid: BOB,
      previouslyVerifiedAt: 1000,
      firstDeniedAt: 2000,
      denialSyncs: 2,
      pendingHalfExpiresAt: 2000 + 48 * HOUR,
    };
    expect(
      evaluateGraceCleanup(pending, {
        denialKind: 'definitive',
        nowMs: 2000 + 30 * HOUR,
      }),
    ).toEqual({ remove: false, reason: 'pending-or-accept' });
    expect(
      evaluateGraceCleanup(
        { ...pending, pendingHalfExpiresAt: null },
        { denialKind: 'definitive', nowMs: 2000 + 30 * HOUR, activePendingOrAccept: true },
      ),
    ).toEqual({ remove: false, reason: 'pending-or-accept' });
    // Once the pending marker has expired, grace evidence decides again.
    expect(
      evaluateGraceCleanup(pending, {
        denialKind: 'definitive',
        nowMs: 2000 + 48 * HOUR + 1,
      }),
    ).toEqual({ remove: true, reason: 'remove' });
  });
});
