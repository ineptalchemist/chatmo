import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { FriendStore, initFriendsSchema } from './friends';

const ALICE = 'did:plc:alice';
const BOB = 'did:plc:bob';
const CAROL = 'did:plc:carol';

function createStore() {
  const db = new DatabaseSync(':memory:');
  initFriendsSchema(db);
  let now = 1_000;
  const store = new FriendStore({ db, now: () => (now += 1) });
  return { store, db };
}

describe('FriendStore', () => {
  it('creates one pending invite, tolerates repeats, and collapses cross-invites into one mutual edge', () => {
    const { store, db } = createStore();
    expect(store.invite(ALICE, BOB)).toBe('pending');
    expect(store.invite(ALICE, BOB)).toBe('pending');
    expect(store.findBetween(BOB, ALICE)?.status).toBe('pending');
    expect(store.invite(BOB, ALICE)).toBe('accepted');
    expect(store.isMutual(ALICE, BOB)).toBe(true);
    expect(store.isMutual(BOB, ALICE)).toBe(true);
    expect(store.invite(ALICE, BOB)).toBe('already_mutual');
    const rows = db.prepare('SELECT COUNT(*) AS count FROM friend_invite').get() as { count: number };
    expect(rows.count).toBe(1);
  });

  it('refuses self-invites and only lets the invitee accept or decline, or the inviter cancel', () => {
    const { store } = createStore();
    expect(() => store.invite(ALICE, ALICE)).toThrow('cannot invite yourself');
    store.invite(ALICE, BOB);
    expect(store.accept(ALICE, BOB)).toBe(false);
    expect(store.accept(BOB, ALICE)).toBe(true);
    expect(store.accept(BOB, ALICE)).toBe(false);
    expect(store.decline(BOB, ALICE)).toBe(false);
    expect(store.cancel(ALICE, BOB)).toBe(false);
    expect(store.isMutual(ALICE, BOB)).toBe(true);
  });

  it('records declined and cancelled invites and allows a fresh invite later', () => {
    const { store } = createStore();
    store.invite(ALICE, BOB);
    expect(store.decline(BOB, ALICE)).toBe(true);
    expect(store.findBetween(ALICE, BOB)?.status).toBe('declined');
    expect(store.invite(BOB, ALICE)).toBe('pending');
    expect(store.cancel(BOB, ALICE)).toBe(true);
    expect(store.findBetween(ALICE, BOB)?.status).toBe('cancelled');
    expect(store.invite(BOB, ALICE)).toBe('pending');
    expect(store.accept(ALICE, BOB)).toBe(true);
    expect(store.listAcceptedMutuals(ALICE)).toEqual([BOB]);
  });

  it('lists accepted friends, incoming and outgoing pending invites sorted and deduped', () => {
    const { store } = createStore();
    store.invite(ALICE, CAROL);
    store.accept(CAROL, ALICE);
    store.invite(BOB, ALICE);
    store.invite(ALICE, BOB); // cross-invite -> accepted, no pending rows left
    store.invite(ALICE, 'did:plc:dave');
    store.invite(CAROL, ALICE);
    const alice = store.listState(ALICE);
    expect(alice.friends.map((f) => f.did)).toEqual([BOB, CAROL]);
    expect(alice.incoming).toEqual([]);
    expect(alice.outgoing.map((f) => f.did)).toEqual(['did:plc:dave']);
    const bob = store.listState(BOB);
    expect(bob.friends.map((f) => f.did)).toEqual([ALICE]);
    expect(bob.incoming).toEqual([]);
    expect(bob.outgoing).toEqual([]);
  });

  it('removes only accepted mutual edges and lets a fresh invite happen afterwards', () => {
    const { store } = createStore();
    store.invite(ALICE, BOB);
    expect(store.removeFriend(ALICE, BOB)).toBe(false);
    store.accept(BOB, ALICE);
    expect(store.removeFriend(ALICE, BOB)).toBe(true);
    expect(store.isMutual(ALICE, BOB)).toBe(false);
    expect(store.removeFriend(BOB, ALICE)).toBe(false);
    expect(store.invite(ALICE, BOB)).toBe('pending');
  });

  it('can revert an accepted transition back to pending when an accept write fails early', () => {
    const { store } = createStore();
    store.invite(ALICE, BOB);
    expect(store.accept(BOB, ALICE)).toBe(true);
    store.revertAccept(BOB, ALICE);
    expect(store.findBetween(ALICE, BOB)?.status).toBe('pending');
    expect(store.accept(BOB, ALICE)).toBe(true);
  });

  it('queues one desired membership change per owner+friend pair and replaces stale actions', () => {
    const { store, db } = createStore();
    store.queueMembershipChange(ALICE, BOB, 'add');
    store.queueMembershipChange(ALICE, BOB, 'remove');
    store.queueMembershipChange(ALICE, CAROL, 'add');
    const pending = store.listPendingChanges(ALICE);
    expect(pending.map((c) => [c.friendDid, c.action])).toEqual([
      [BOB, 'remove'],
      [CAROL, 'add'],
    ]);
    store.clearMembershipChange(ALICE, BOB);
    expect(store.listPendingChanges(ALICE).map((c) => c.friendDid)).toEqual([CAROL]);
    const count = db.prepare('SELECT COUNT(*) AS count FROM pending_membership').get() as {
      count: number;
    };
    expect(count.count).toBe(1);
  });
});
