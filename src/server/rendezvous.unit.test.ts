import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import {
  RendezvousError,
  RendezvousStore,
  hashInviteSecret,
  initializeRendezvousSchema,
  type RendezvousPolicy,
} from './rendezvous';

const ALICE = 'did:plc:alice';
const BOB = 'did:plc:bob';
const CAROL = 'did:plc:carol';
const DAVE = 'did:plc:dave';
const START = 1_800_000_000_000;

function setup(policy: Partial<RendezvousPolicy> = {}) {
  const db = new DatabaseSync(':memory:');
  initializeRendezvousSchema(db);
  let now = START;
  const store = new RendezvousStore({ db, now: () => now, policy });
  return { db, store, advance: (ms: number) => (now += ms), now: () => now };
}

function expectCode(fn: () => unknown, code: string) {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(RendezvousError);
    expect((error as RendezvousError).code).toBe(code);
    return error as RendezvousError;
  }
  throw new Error(`expected RendezvousError ${code}`);
}

function rowCount(db: DatabaseSync, table: string): number {
  return (db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;
}

describe('RendezvousStore', () => {
  it('runs the targeted invite flow: create, claim, confirm, list, ack', () => {
    const { store, db } = setup();
    const created = store.createInvite({ inviterDid: ALICE, inviteeDid: BOB });
    expect(created.reused).toBe(false);
    expect(created.secret).toBeNull();
    expect(created.invite).toMatchObject({
      inviterDid: ALICE,
      inviteeDid: BOB,
      status: 'pending',
      requiresSecret: false,
    });
    expect(store.listInvites({ did: ALICE, direction: 'outgoing' }).invites.map((i) => i.id)).toEqual([
      created.invite.id,
    ]);
    expect(store.listInvites({ did: BOB, direction: 'incoming' }).invites.map((i) => i.id)).toEqual([
      created.invite.id,
    ]);
    expect(store.listInvites({ did: CAROL }).invites).toEqual([]);

    expectCode(() => store.claimInvite({ id: created.invite.id, did: CAROL }), 'NotFound');
    expectCode(() => store.claimInvite({ id: created.invite.id, did: ALICE }), 'Conflict');
    const claimed = store.claimInvite({ id: created.invite.id, did: BOB });
    expect(claimed.status).toBe('accepting');
    expect(claimed.claimExpiresAt).toBeDefined();
    expect(store.claimInvite({ id: created.invite.id, did: BOB }).status).toBe('accepting');

    expectCode(() => store.confirmInvite({ id: created.invite.id, did: CAROL }), 'NotFound');
    const accepted = store.confirmInvite({ id: created.invite.id, did: BOB });
    expect(accepted).toMatchObject({
      status: 'accepted',
      inviteeDid: BOB,
      respondedAt: expect.any(String),
    });
    expect(store.confirmInvite({ id: created.invite.id, did: BOB }).status).toBe('accepted');
    expect(store.claimInvite({ id: created.invite.id, did: BOB }).status).toBe('accepted');

    expect(store.listInvites({ did: ALICE, direction: 'outgoing' }).invites[0]?.status).toBe('accepted');
    expect(store.listInvites({ did: BOB, direction: 'incoming' }).invites[0]?.status).toBe('accepted');
    expect(store.ackInvite({ id: created.invite.id, did: ALICE })).toEqual({
      id: created.invite.id,
      acknowledged: true,
    });
    expect(store.listInvites({ did: ALICE }).invites).toEqual([]);
    expect(store.listInvites({ did: BOB }).invites).toEqual([]);
    expect(rowCount(db, 'rendezvous_invite')).toBe(0);
  });

  it('protects open-link invites with a hashed capability secret and binds the responder on confirm', () => {
    const { store, db } = setup();
    const created = store.createInvite({ inviterDid: ALICE });
    expect(created.invite.inviteeDid).toBeNull();
    expect(created.invite.requiresSecret).toBe(true);
    expect(created.secret).toEqual(expect.any(String));
    expect(created.secret!.length).toBeGreaterThanOrEqual(43);
    const row = db
      .prepare('SELECT capability_hash FROM rendezvous_invite WHERE id = ?')
      .get(created.invite.id) as { capability_hash: string };
    expect(row.capability_hash).toBe(hashInviteSecret(created.secret!));
    expect(row.capability_hash).not.toContain(created.secret!);
    expect(row.capability_hash).toMatch(/^[0-9a-f]{64}$/);

    // Open pending invites are not listed to anyone but the inviter.
    expect(store.listInvites({ did: BOB, direction: 'incoming' }).invites).toEqual([]);
    expect(store.listInvites({ did: ALICE, direction: 'outgoing' }).invites).toHaveLength(1);

    expectCode(() => store.claimInvite({ id: created.invite.id, did: BOB }), 'NotFound');
    expectCode(
      () => store.claimInvite({ id: created.invite.id, did: BOB, secret: 'wrong-secret'.repeat(4) }),
      'NotFound',
    );
    expectCode(
      () => store.claimInvite({ id: created.invite.id, did: BOB, secret: created.secret! + 'x' }),
      'NotFound',
    );
    const claimed = store.claimInvite({ id: created.invite.id, did: BOB, secret: created.secret! });
    expect(claimed.status).toBe('accepting');
    expect(claimed.inviteeDid).toBeNull();
    expect(store.listInvites({ did: BOB, direction: 'incoming' }).invites.map((i) => i.id)).toEqual([
      created.invite.id,
    ]);
    expectCode(
      () => store.claimInvite({ id: created.invite.id, did: CAROL, secret: created.secret! }),
      'Conflict',
    );
    expectCode(() => store.confirmInvite({ id: created.invite.id, did: CAROL }), 'NotFound');

    // Abort returns it to pending; a different responder can then claim it.
    const aborted = store.abortInvite({ id: created.invite.id, did: BOB });
    expect(aborted.status).toBe('pending');
    expect(store.listInvites({ did: BOB, direction: 'incoming' }).invites).toEqual([]);
    const claimedByCarol = store.claimInvite({
      id: created.invite.id,
      did: CAROL,
      secret: created.secret!,
    });
    expect(claimedByCarol.status).toBe('accepting');
    const accepted = store.confirmInvite({ id: created.invite.id, did: CAROL });
    expect(accepted).toMatchObject({ status: 'accepted', inviteeDid: CAROL });
    expect(store.listInvites({ did: CAROL, direction: 'incoming' }).invites[0]?.status).toBe('accepted');
    expect(store.listInvites({ did: ALICE, direction: 'outgoing' }).invites[0]).toMatchObject({
      status: 'accepted',
      inviteeDid: CAROL,
    });
  });

  it('expires stale claim leases back to pending and requires a fresh claim before confirm', () => {
    const { store, advance } = setup();
    const created = store.createInvite({ inviterDid: ALICE, inviteeDid: BOB });
    store.claimInvite({ id: created.invite.id, did: BOB });
    advance(2 * 60 * 1000);
    expect(store.listInvites({ did: BOB, direction: 'incoming' }).invites[0]?.status).toBe('pending');
    expectCode(() => store.confirmInvite({ id: created.invite.id, did: BOB }), 'Conflict');
    const reclaimed = store.claimInvite({ id: created.invite.id, did: BOB });
    expect(reclaimed.status).toBe('accepting');
    expect(store.confirmInvite({ id: created.invite.id, did: BOB }).status).toBe('accepted');
  });

  it('declines invites, records pair cooldown and supports idempotent decline', () => {
    const { store, advance } = setup();
    const created = store.createInvite({ inviterDid: ALICE, inviteeDid: BOB });
    expectCode(() => store.declineInvite({ id: created.invite.id, did: CAROL }), 'NotFound');
    expectCode(() => store.declineInvite({ id: created.invite.id, did: ALICE }), 'Conflict');
    const declined = store.declineInvite({ id: created.invite.id, did: BOB });
    expect(declined).toMatchObject({ status: 'declined', inviteeDid: BOB });
    expect(store.declineInvite({ id: created.invite.id, did: BOB }).status).toBe('declined');
    expectCode(() => store.confirmInvite({ id: created.invite.id, did: BOB }), 'Conflict');
    expectCode(() => store.createInvite({ inviterDid: ALICE, inviteeDid: BOB }), 'RateLimited');
    expectCode(() => store.createInvite({ inviterDid: BOB, inviteeDid: ALICE }), 'RateLimited');
    advance(24 * 60 * 60 * 1000);
    expect(store.createInvite({ inviterDid: ALICE, inviteeDid: BOB }).invite.status).toBe('pending');

    const open = store.createInvite({ inviterDid: ALICE });
    expectCode(() => store.declineInvite({ id: open.invite.id, did: DAVE }), 'NotFound');
    const openDeclined = store.declineInvite({
      id: open.invite.id,
      did: DAVE,
      secret: open.secret!,
    });
    expect(openDeclined).toMatchObject({ status: 'declined', inviteeDid: DAVE });
  });

  it('cancels only pending invites, deletes them immediately and applies cooldown', () => {
    const { store } = setup();
    const created = store.createInvite({ inviterDid: ALICE, inviteeDid: BOB });
    expectCode(() => store.cancelInvite({ id: created.invite.id, did: BOB }), 'NotFound');
    expect(store.cancelInvite({ id: created.invite.id, did: ALICE })).toEqual({
      id: created.invite.id,
      status: 'cancelled',
    });
    expect(store.listInvites({ did: ALICE }).invites).toEqual([]);
    expectCode(() => store.cancelInvite({ id: created.invite.id, did: ALICE }), 'NotFound');
    expectCode(() => store.createInvite({ inviterDid: ALICE, inviteeDid: BOB }), 'RateLimited');

    const open = store.createInvite({ inviterDid: ALICE });
    expectCode(() => store.cancelInvite({ id: open.invite.id, did: BOB }), 'NotFound');
    expect(store.cancelInvite({ id: open.invite.id, did: ALICE }).status).toBe('cancelled');

    const accepting = store.createInvite({ inviterDid: ALICE, inviteeDid: CAROL });
    store.claimInvite({ id: accepting.invite.id, did: CAROL });
    expectCode(() => store.cancelInvite({ id: accepting.invite.id, did: ALICE }), 'Conflict');
    store.confirmInvite({ id: accepting.invite.id, did: CAROL });
    expectCode(() => store.cancelInvite({ id: accepting.invite.id, did: ALICE }), 'Conflict');
  });

  it('aborts accept claims safely and returns them to pending', () => {
    const { store } = setup();
    const created = store.createInvite({ inviterDid: ALICE, inviteeDid: BOB });
    expect(store.abortInvite({ id: created.invite.id, did: BOB }).status).toBe('pending');
    expectCode(() => store.abortInvite({ id: created.invite.id, did: CAROL }), 'NotFound');
    expectCode(() => store.abortInvite({ id: 'missing-id-123456', did: BOB }), 'NotFound');
    store.claimInvite({ id: created.invite.id, did: BOB });
    expectCode(() => store.abortInvite({ id: created.invite.id, did: CAROL }), 'NotFound');
    const view = store.abortInvite({ id: created.invite.id, did: BOB });
    expect(view.status).toBe('pending');
    expect(view.claimExpiresAt).toBeUndefined();
    store.claimInvite({ id: created.invite.id, did: BOB });
    store.confirmInvite({ id: created.invite.id, did: BOB });
    expectCode(() => store.abortInvite({ id: created.invite.id, did: BOB }), 'Conflict');

    const open = store.createInvite({ inviterDid: ALICE });
    store.claimInvite({ id: open.invite.id, did: BOB, secret: open.secret! });
    store.abortInvite({ id: open.invite.id, did: BOB });
    expect(store.abortInvite({ id: open.invite.id, did: BOB, secret: open.secret! }).status).toBe(
      'pending',
    );
  });

  it('dedupes pending targeted invites and enforces per-DID, outgoing, open-link, per-IP and row caps', () => {
    const { store, db } = setup({
      createsPerDay: 4,
      createsPerIpPerDay: 2,
      pendingOutgoingMax: 2,
      openPendingMax: 1,
      rowCap: 5,
    });
    const first = store.createInvite({ inviterDid: ALICE, inviteeDid: BOB, clientIp: '203.0.113.1' });
    const again = store.createInvite({ inviterDid: ALICE, inviteeDid: BOB, clientIp: '203.0.113.1' });
    expect(again.reused).toBe(true);
    expect(again.invite.id).toBe(first.invite.id);
    // Pending outgoing cap (2).
    store.createInvite({ inviterDid: ALICE, inviteeDid: CAROL, clientIp: '203.0.113.1' });
    expectCode(
      () => store.createInvite({ inviterDid: ALICE, inviteeDid: DAVE, clientIp: '203.0.113.1' }),
      'RateLimited',
    );
    // Open-link cap (1) for another inviter.
    const bobOpen = store.createInvite({ inviterDid: BOB, clientIp: '203.0.113.2' });
    expectCode(
      () => store.createInvite({ inviterDid: BOB, clientIp: '203.0.113.2' }),
      'RateLimited',
    );
    // Per-IP cap (2) even for a fresh inviter.
    expectCode(
      () => store.createInvite({ inviterDid: DAVE, inviteeDid: CAROL, clientIp: '203.0.113.1' }),
      'RateLimited',
    );
    // A fresh IP/inviter is allowed until the row cap (5 total).
    store.createInvite({ inviterDid: CAROL, clientIp: '203.0.113.3' });
    store.createInvite({ inviterDid: CAROL, inviteeDid: DAVE, clientIp: '203.0.113.4' });
    expect(rowCount(db, 'rendezvous_invite')).toBe(5);
    expectCode(
      () => store.createInvite({ inviterDid: DAVE, inviteeDid: CAROL, clientIp: '203.0.113.5' }),
      'RateLimited',
    );
    // Declining open invite (terminal row remains) then acking frees a row.
    store.declineInvite({ id: bobOpen.invite.id, did: DAVE, secret: bobOpen.secret! });
    expect(rowCount(db, 'rendezvous_invite')).toBe(5);
    store.ackInvite({ id: bobOpen.invite.id, did: BOB });
    expect(rowCount(db, 'rendezvous_invite')).toBe(4);
    expect(
      store.createInvite({ inviterDid: DAVE, inviteeDid: CAROL, clientIp: '203.0.113.5' }).invite.status,
    ).toBe('pending');
  });

  it('enforces per-DID create caps and row caps across time', () => {
    const { store, advance, db } = setup({
      createsPerDay: 2,
      pendingOutgoingMax: 10,
      openPendingMax: 10,
      createsPerIpPerDay: 10,
      rowCap: 3,
    });
    store.createInvite({ inviterDid: ALICE, inviteeDid: BOB });
    store.createInvite({ inviterDid: ALICE, inviteeDid: CAROL });
    expectCode(() => store.createInvite({ inviterDid: ALICE, inviteeDid: DAVE }), 'RateLimited');
    store.createInvite({ inviterDid: BOB, inviteeDid: CAROL });
    expectCode(() => store.createInvite({ inviterDid: CAROL, inviteeDid: DAVE }), 'RateLimited');
    advance(24 * 60 * 60 * 1000 + 1);
    expect(store.listInvites({ did: ALICE, direction: 'outgoing' }).invites).toHaveLength(2);
    advance(7 * 24 * 60 * 60 * 1000);
    store.prune();
    expect(rowCount(db, 'rendezvous_invite')).toBe(0);
    expect(store.createInvite({ inviterDid: DAVE, inviteeDid: BOB }).invite.status).toBe('pending');
  });

  it('expires pending invites, keeps terminal history for retention, and prunes rate/cooldown rows', () => {
    const { store, advance, db } = setup({
      ttlMs: 1000,
      terminalRetentionMs: 5000,
      cooldownMs: 2000,
      rateWindowMs: 2000,
    });
    const created = store.createInvite({ inviterDid: ALICE, inviteeDid: BOB });
    advance(1001);
    expect(store.listInvites({ did: ALICE }).invites).toEqual([]);
    expectCode(() => store.claimInvite({ id: created.invite.id, did: BOB }), 'NotFound');
    expect(rowCount(db, 'rendezvous_invite')).toBe(0);

    const accepted = store.createInvite({ inviterDid: ALICE, inviteeDid: CAROL });
    store.claimInvite({ id: accepted.invite.id, did: CAROL });
    store.confirmInvite({ id: accepted.invite.id, did: CAROL });
    expect(store.listInvites({ did: ALICE }).invites).toHaveLength(1);
    advance(5001);
    expect(store.listInvites({ did: ALICE }).invites).toEqual([]);
    expectCode(() => store.ackInvite({ id: accepted.invite.id, did: ALICE }), 'NotFound');

    const declined = store.createInvite({ inviterDid: BOB, inviteeDid: DAVE });
    store.declineInvite({ id: declined.invite.id, did: DAVE });
    advance(2001);
    expect(rowCount(db, 'rendezvous_cooldown')).toBe(1);
    store.prune();
    expect(rowCount(db, 'rendezvous_cooldown')).toBe(0);
    expect(rowCount(db, 'rendezvous_rate')).toBe(0);
  });

  it('paginates lists with direction filters and validates cursors/limits', () => {
    const { store, advance } = setup({ pendingOutgoingMax: 10, createsPerDay: 10 });
    const ids: string[] = [];
    for (const invitee of [BOB, CAROL, DAVE]) {
      ids.push(store.createInvite({ inviterDid: ALICE, inviteeDid: invitee }).invite.id);
      advance(10);
    }
    const page1 = store.listInvites({ did: ALICE, direction: 'outgoing', limit: 2 });
    expect(page1.invites).toHaveLength(2);
    expect(page1.nextCursor).toEqual(expect.any(String));
    const page2 = store.listInvites({
      did: ALICE,
      direction: 'outgoing',
      limit: 2,
      cursor: page1.nextCursor,
    });
    expect(page2.invites).toHaveLength(1);
    expect(page2.nextCursor).toBeUndefined();
    expect([...page1.invites, ...page2.invites].map((i) => i.id).sort()).toEqual([...ids].sort());
    expect(store.listInvites({ did: BOB, direction: 'incoming' }).invites.map((i) => i.id)).toEqual([
      ids[0],
    ]);
    expect(store.listInvites({ did: BOB }).invites.map((i) => i.id)).toEqual([ids[0]]);
    expectCode(() => store.listInvites({ did: ALICE, limit: 0 }), 'InvalidRequest');
    expectCode(() => store.listInvites({ did: ALICE, limit: 101 }), 'InvalidRequest');
    expectCode(() => store.listInvites({ did: ALICE, cursor: 'bad!' }), 'InvalidRequest');
    expectCode(() => store.createInvite({ inviterDid: 'not-a-did' }), 'InvalidRequest');
    expectCode(() => store.createInvite({ inviterDid: ALICE, inviteeDid: ALICE }), 'InvalidRequest');
  });

  it('acknowledges only terminal invites and only by the inviter', () => {
    const { store } = setup();
    const created = store.createInvite({ inviterDid: ALICE, inviteeDid: BOB });
    expectCode(() => store.ackInvite({ id: created.invite.id, did: ALICE }), 'Conflict');
    store.claimInvite({ id: created.invite.id, did: BOB });
    expectCode(() => store.ackInvite({ id: created.invite.id, did: ALICE }), 'Conflict');
    store.confirmInvite({ id: created.invite.id, did: BOB });
    expectCode(() => store.ackInvite({ id: created.invite.id, did: BOB }), 'NotFound');
    expect(store.ackInvite({ id: created.invite.id, did: ALICE }).acknowledged).toBe(true);
    expectCode(() => store.ackInvite({ id: created.invite.id, did: ALICE }), 'NotFound');
    const declined = store.createInvite({ inviterDid: ALICE, inviteeDid: CAROL });
    store.declineInvite({ id: declined.invite.id, did: CAROL });
    expect(store.ackInvite({ id: declined.invite.id, did: ALICE }).acknowledged).toBe(true);
  });
});
