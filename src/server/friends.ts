// D18 friend invitations, accepted mutual edges and queued space-membership
// changes in the app's SQLite database. The app database is authoritative for
// accepted mutual edges in this single-instance MVP: a member's PDS listSpaces
// does not list spaces they were added to but have not yet written in.
import type { DatabaseSync } from 'node:sqlite';
import { getDatabase } from './db.ts';

export type InviteStatus = 'pending' | 'accepted' | 'declined' | 'cancelled';

export interface FriendInviteRow {
  id: number;
  pairLow: string;
  pairHigh: string;
  inviterDid: string;
  inviteeDid: string;
  status: InviteStatus;
  createdAt: number;
  updatedAt: number;
}

export interface FriendEdge {
  did: string;
  createdAt: number;
}

export interface PendingMembershipChange {
  friendDid: string;
  action: 'add' | 'remove';
  createdAt: number;
}

export interface FriendStateRows {
  friends: FriendEdge[];
  incoming: FriendEdge[];
  outgoing: FriendEdge[];
}

export const FRIENDS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS friend_invite (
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
  CREATE TABLE IF NOT EXISTS pending_membership (
    owner_did TEXT NOT NULL,
    friend_did TEXT NOT NULL,
    action TEXT NOT NULL CHECK(action IN ('add', 'remove')),
    created_at INTEGER NOT NULL,
    PRIMARY KEY(owner_did, friend_did)
  );
`;

export function initFriendsSchema(db: DatabaseSync): void {
  db.exec(FRIENDS_SCHEMA);
}

function normalizePair(a: string, b: string): { low: string; high: string } {
  return a < b ? { low: a, high: b } : { low: b, high: a };
}

function rowToInvite(row: Record<string, unknown>): FriendInviteRow {
  return {
    id: Number(row.id),
    pairLow: String(row.pair_low),
    pairHigh: String(row.pair_high),
    inviterDid: String(row.inviter_did),
    inviteeDid: String(row.invitee_did),
    status: String(row.status) as InviteStatus,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  };
}

export class FriendStore {
  #db: DatabaseSync | undefined;
  #now: () => number;

  constructor(options: { db?: DatabaseSync; now?: () => number } = {}) {
    this.#db = options.db;
    this.#now = options.now ?? Date.now;
  }

  #database(): DatabaseSync {
    const db = this.#db ?? getDatabase();
    db.exec(FRIENDS_SCHEMA);
    return db;
  }

  #transaction<T>(fn: (db: DatabaseSync) => T): T {
    const db = this.#database();
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn(db);
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  #selectPair(db: DatabaseSync, a: string, b: string): FriendInviteRow | undefined {
    const { low, high } = normalizePair(a, b);
    const row = db
      .prepare('SELECT * FROM friend_invite WHERE pair_low = ? AND pair_high = ?')
      .get(low, high) as Record<string, unknown> | undefined;
    return row ? rowToInvite(row) : undefined;
  }

  findBetween(a: string, b: string): FriendInviteRow | undefined {
    return this.#selectPair(this.#database(), a, b);
  }

  isMutual(a: string, b: string): boolean {
    return this.findBetween(a, b)?.status === 'accepted';
  }

  // Record an invite from `inviter` to `invitee`. If the other side already
  // has a pending invite back, both sides have now agreed: accept it and
  // return 'accepted'. An already-accepted pair returns 'already_mutual'.
  invite(inviter: string, invitee: string): 'pending' | 'accepted' | 'already_mutual' {
    if (inviter === invitee) throw new Error('cannot invite yourself');
    return this.#transaction((db) => {
      const now = this.#now();
      const { low, high } = normalizePair(inviter, invitee);
      const existing = this.#selectPair(db, inviter, invitee);
      if (existing?.status === 'accepted') return 'already_mutual';
      if (existing?.status === 'pending') {
        if (existing.inviterDid === inviter && existing.inviteeDid === invitee) return 'pending';
        if (existing.inviterDid === invitee && existing.inviteeDid === inviter) {
          db.prepare(
            'UPDATE friend_invite SET status = ?, updated_at = ? WHERE pair_low = ? AND pair_high = ?',
          ).run('accepted', now, low, high);
          return 'accepted';
        }
      }
      if (existing) {
        db.prepare(
          `UPDATE friend_invite
           SET inviter_did = ?, invitee_did = ?, status = 'pending', created_at = ?, updated_at = ?
           WHERE pair_low = ? AND pair_high = ?`,
        ).run(inviter, invitee, now, now, low, high);
      } else {
        db.prepare(
          `INSERT INTO friend_invite
             (pair_low, pair_high, inviter_did, invitee_did, status, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'pending', ?, ?)`,
        ).run(low, high, inviter, invitee, now, now);
      }
      return 'pending';
    });
  }

  accept(invitee: string, inviter: string): boolean {
    return this.#transaction((db) => {
      const row = this.#selectPair(db, inviter, invitee);
      if (!row || row.status !== 'pending' || row.inviterDid !== inviter || row.inviteeDid !== invitee) {
        return false;
      }
      db.prepare(
        'UPDATE friend_invite SET status = ?, updated_at = ? WHERE id = ?',
      ).run('accepted', this.#now(), row.id);
      return true;
    });
  }

  // Used only when an accept transition fails before any membership write
  // succeeds: restore the pending state so the invitation can be retried.
  revertAccept(invitee: string, inviter: string): void {
    this.#transaction((db) => {
      const row = this.#selectPair(db, inviter, invitee);
      if (!row || row.status !== 'accepted' || row.inviterDid !== inviter || row.inviteeDid !== invitee) {
        return;
      }
      db.prepare('UPDATE friend_invite SET status = ?, updated_at = ? WHERE id = ?').run(
        'pending',
        this.#now(),
        row.id,
      );
    });
  }

  decline(invitee: string, inviter: string): boolean {
    return this.#transitionPending(inviter, invitee, inviter, invitee, 'declined');
  }

  cancel(inviter: string, invitee: string): boolean {
    return this.#transitionPending(inviter, invitee, inviter, invitee, 'cancelled');
  }

  #transitionPending(
    a: string,
    b: string,
    expectedInviter: string,
    expectedInvitee: string,
    status: 'declined' | 'cancelled',
  ): boolean {
    return this.#transaction((db) => {
      const row = this.#selectPair(db, a, b);
      if (
        !row ||
        row.status !== 'pending' ||
        row.inviterDid !== expectedInviter ||
        row.inviteeDid !== expectedInvitee
      ) {
        return false;
      }
      db.prepare('UPDATE friend_invite SET status = ?, updated_at = ? WHERE id = ?').run(
        status,
        this.#now(),
        row.id,
      );
      return true;
    });
  }

  removeFriend(a: string, b: string): boolean {
    return this.#transaction((db) => {
      const row = this.#selectPair(db, a, b);
      if (!row || row.status !== 'accepted') return false;
      db.prepare('DELETE FROM friend_invite WHERE id = ?').run(row.id);
      return true;
    });
  }

  listState(did: string): FriendStateRows {
    const db = this.#database();
    const rows = db
      .prepare(
        `SELECT * FROM friend_invite
         WHERE (inviter_did = ? OR invitee_did = ?)
         ORDER BY updated_at ASC, id ASC`,
      )
      .all(did, did) as Record<string, unknown>[];
    const friends: FriendEdge[] = [];
    const incoming: FriendEdge[] = [];
    const outgoing: FriendEdge[] = [];
    for (const raw of rows) {
      const row = rowToInvite(raw);
      const other = row.inviterDid === did ? row.inviteeDid : row.inviterDid;
      if (row.status === 'accepted') {
        friends.push({ did: other, createdAt: row.updatedAt });
      } else if (row.status === 'pending') {
        if (row.inviteeDid === did) incoming.push({ did: other, createdAt: row.createdAt });
        else outgoing.push({ did: other, createdAt: row.createdAt });
      }
    }
    friends.sort((a, b) => a.did.localeCompare(b.did));
    incoming.sort((a, b) => a.createdAt - b.createdAt || a.did.localeCompare(b.did));
    outgoing.sort((a, b) => a.createdAt - b.createdAt || a.did.localeCompare(b.did));
    return { friends, incoming, outgoing };
  }

  listAcceptedMutuals(did: string): string[] {
    return this.listState(did).friends.map((edge) => edge.did);
  }

  // Desired-state queue: if both an add and a remove are queued for the same
  // pair, the latest desired action wins (upsert on owner_did + friend_did).
  queueMembershipChange(ownerDid: string, friendDid: string, action: 'add' | 'remove'): void {
    const db = this.#database();
    const now = this.#now();
    db.prepare(
      `INSERT INTO pending_membership (owner_did, friend_did, action, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(owner_did, friend_did)
       DO UPDATE SET action = excluded.action, created_at = excluded.created_at`,
    ).run(ownerDid, friendDid, action, now);
  }

  clearMembershipChange(ownerDid: string, friendDid: string): void {
    this.#database()
      .prepare('DELETE FROM pending_membership WHERE owner_did = ? AND friend_did = ?')
      .run(ownerDid, friendDid);
  }

  listPendingChanges(ownerDid: string): PendingMembershipChange[] {
    const rows = this.#database()
      .prepare(
        `SELECT friend_did, action, created_at FROM pending_membership
         WHERE owner_did = ? ORDER BY created_at ASC, friend_did ASC`,
      )
      .all(ownerDid) as Record<string, unknown>[];
    return rows.map((row) => ({
      friendDid: String(row.friend_did),
      action: String(row.action) as 'add' | 'remove',
      createdAt: Number(row.created_at),
    }));
  }
}

let sharedStore: FriendStore | undefined;

export function friendStore(): FriendStore {
  return (sharedStore ??= new FriendStore());
}
