import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { FriendLocalStateStore } from './friend-local-state';
import { LegacyFriendsStore } from './legacy-friends';

const ALICE = 'did:plc:alice0000000000000000000000';
const BOB = 'did:plc:bob000000000000000000000000';
const CAROL = 'did:plc:carol0000000000000000000000';

function localStore() {
  const db = new DatabaseSync(':memory:');
  return { db, store: new FriendLocalStateStore({ db }) };
}

describe('FriendLocalStateStore', () => {
  it('tracks verified, denial syncs, pending expiry, legacy marker and cleanup', () => {
    const { db, store } = localStore();
    store.markLegacyMigrated(ALICE, BOB, 100);
    expect(store.get(ALICE, BOB)).toMatchObject({
      legacyMigratedAt: 100,
      previouslyVerifiedAt: null,
      pendingHalfExpiresAt: null,
    });

    store.markAcceptedPending(ALICE, BOB, 500);
    expect(store.get(ALICE, BOB)?.pendingHalfExpiresAt).toBe(500);

    store.recordVerified(ALICE, BOB, 200);
    expect(store.get(ALICE, BOB)).toMatchObject({
      previouslyVerifiedAt: 200,
      firstDeniedAt: null,
      denialSyncs: 0,
      pendingHalfExpiresAt: null,
      legacyMigratedAt: 100,
    });

    // A pending marker cannot overwrite a verified edge.
    store.markAcceptedPending(ALICE, BOB, 900);
    expect(store.get(ALICE, BOB)?.pendingHalfExpiresAt).toBeNull();

    const first = store.recordDefinitiveDenial(ALICE, BOB, 1000);
    expect(first).toMatchObject({ firstDeniedAt: 1000, denialSyncs: 1 });
    const second = store.recordDefinitiveDenial(ALICE, BOB, 2000);
    expect(second).toMatchObject({ firstDeniedAt: 1000, denialSyncs: 2 });

    // Cleanup preserves the legacy marker row (never re-adds an old friend).
    store.clearAfterOwnHalfRemoved(ALICE, BOB);
    expect(store.get(ALICE, BOB)).toMatchObject({
      previouslyVerifiedAt: null,
      firstDeniedAt: null,
      denialSyncs: 0,
      pendingHalfExpiresAt: null,
      legacyMigratedAt: 100,
    });

    // Without a legacy marker the row is deleted.
    store.recordVerified(BOB, ALICE, 3000);
    store.clearAfterOwnHalfRemoved(BOB, ALICE);
    expect(store.get(BOB, ALICE)).toBeNull();
    db.close();
  });
});

function legacyStore() {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE friend_invite (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pair_low TEXT NOT NULL,
      pair_high TEXT NOT NULL,
      inviter_did TEXT NOT NULL,
      invitee_did TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      UNIQUE(pair_low, pair_high)
    );
    CREATE TABLE pending_membership (
      owner_did TEXT NOT NULL,
      friend_did TEXT NOT NULL,
      action TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY(owner_did, friend_did)
    );
  `);
  return { db, store: new LegacyFriendsStore({ db }) };
}

describe('LegacyFriendsStore', () => {
  it('reads and deletes legacy invite and membership rows when tables exist', () => {
    const { db, store } = legacyStore();
    db.prepare(
      `INSERT INTO friend_invite (pair_low, pair_high, inviter_did, invitee_did, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'accepted', 10, 20),
              (?, ?, ?, ?, 'pending', 30, 30),
              (?, ?, ?, ?, 'declined', 40, 40)`,
    ).run(
      ALICE, BOB, ALICE, BOB,
      ALICE, CAROL, CAROL, ALICE,
      BOB, CAROL, BOB, CAROL,
    );
    db.prepare(
      `INSERT INTO pending_membership (owner_did, friend_did, action, created_at)
       VALUES (?, ?, 'add', 50), (?, ?, 'remove', 60)`,
    ).run(ALICE, BOB, BOB, ALICE);

    expect(store.listAcceptedFor(ALICE)).toMatchObject([
      { inviterDid: ALICE, inviteeDid: BOB, updatedAt: 20 },
    ]);
    expect(store.listPendingInvitesFor(ALICE)).toMatchObject([
      { inviterDid: CAROL, inviteeDid: ALICE, createdAt: 30 },
    ]);
    expect(store.listTerminalInviteIdsFor(CAROL)).toHaveLength(1);
    expect(store.hasAcceptedFor(ALICE, BOB)).toBe(true);
    expect(store.listPendingMembership(ALICE)).toMatchObject([
      { ownerDid: ALICE, friendDid: BOB, action: 'add' },
    ]);

    const pendingId = store.listPendingInvitesFor(ALICE)[0]!.id;
    store.deleteInvite(pendingId);
    expect(store.listPendingInvitesFor(ALICE)).toEqual([]);
    store.deleteAcceptedBetween(ALICE, BOB);
    expect(store.hasAcceptedFor(ALICE, BOB)).toBe(false);
    store.deletePendingMembership(ALICE, BOB);
    expect(store.listPendingMembership(ALICE)).toEqual([]);
    db.close();
  });

  it('returns empty results when a fresh database has no legacy tables', () => {
    const db = new DatabaseSync(':memory:');
    const store = new LegacyFriendsStore({ db });
    expect(store.hasTable('friend_invite')).toBe(false);
    expect(store.listAcceptedFor(ALICE)).toEqual([]);
    expect(store.listPendingInvitesFor(ALICE)).toEqual([]);
    expect(store.listTerminalInviteIdsFor(ALICE)).toEqual([]);
    expect(store.listPendingMembership(ALICE)).toEqual([]);
    expect(() => store.deleteInvite(1)).not.toThrow();
    expect(() => store.deleteAcceptedBetween(ALICE, BOB)).not.toThrow();
    expect(() => store.deletePendingMembership(ALICE, BOB)).not.toThrow();
    db.close();
  });
});
