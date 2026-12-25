// Read-only legacy SQLite friend state used only for the D34 migration window
// (#99). The authoritative friendship state is the two PDS space halves; old
// `friend_invite` / `pending_membership` rows are read here when present,
// drained on signed-in visits, and the tables can be dropped afterwards.
import type { DatabaseSync } from 'node:sqlite';
import { getDatabase } from './db';

export interface LegacyAcceptedRow {
  id: number;
  inviterDid: string;
  inviteeDid: string;
  createdAt: number;
  updatedAt: number;
}

export interface LegacyPendingInviteRow {
  id: number;
  inviterDid: string;
  inviteeDid: string;
  createdAt: number;
}

export interface LegacyPendingMembershipRow {
  ownerDid: string;
  friendDid: string;
  action: 'add' | 'remove';
  createdAt: number;
}

interface AcceptedRaw {
  id: number;
  inviter_did: string;
  invitee_did: string;
  created_at: number;
  updated_at: number;
}

interface PendingRaw {
  id: number;
  inviter_did: string;
  invitee_did: string;
  created_at: number;
}

interface MembershipRaw {
  owner_did: string;
  friend_did: string;
  action: string;
  created_at: number;
}

export class LegacyFriendsStore {
  private readonly db: DatabaseSync;

  constructor(options: { db?: DatabaseSync } = {}) {
    this.db = options.db ?? getDatabase();
  }

  hasTable(name: 'friend_invite' | 'pending_membership'): boolean {
    const row = this.db
      .prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(name) as { ok: number } | undefined;
    return Boolean(row);
  }

  listAcceptedFor(did: string): LegacyAcceptedRow[] {
    if (!this.hasTable('friend_invite')) return [];
    const rows = this.db
      .prepare(
        `SELECT id, inviter_did, invitee_did, created_at, updated_at
           FROM friend_invite
          WHERE status = 'accepted' AND (inviter_did = ? OR invitee_did = ?)
          ORDER BY id ASC`,
      )
      .all(did, did) as unknown as AcceptedRaw[];
    return rows.map((row) => ({
      id: row.id,
      inviterDid: row.inviter_did,
      inviteeDid: row.invitee_did,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }

  listPendingInvitesFor(did: string): LegacyPendingInviteRow[] {
    if (!this.hasTable('friend_invite')) return [];
    const rows = this.db
      .prepare(
        `SELECT id, inviter_did, invitee_did, created_at
           FROM friend_invite
          WHERE status = 'pending' AND (inviter_did = ? OR invitee_did = ?)
          ORDER BY id ASC`,
      )
      .all(did, did) as unknown as PendingRaw[];
    return rows.map((row) => ({
      id: row.id,
      inviterDid: row.inviter_did,
      inviteeDid: row.invitee_did,
      createdAt: row.created_at,
    }));
  }

  listTerminalInviteIdsFor(did: string): number[] {
    if (!this.hasTable('friend_invite')) return [];
    const rows = this.db
      .prepare(
        `SELECT id FROM friend_invite
          WHERE status IN ('declined', 'cancelled') AND (inviter_did = ? OR invitee_did = ?)
          ORDER BY id ASC`,
      )
      .all(did, did) as unknown as { id: number }[];
    return rows.map((row) => row.id);
  }

  deleteInvite(id: number): void {
    if (!this.hasTable('friend_invite')) return;
    this.db.prepare('DELETE FROM friend_invite WHERE id = ?').run(id);
  }

  hasAcceptedFor(a: string, b: string): boolean {
    if (!this.hasTable('friend_invite')) return false;
    const row = this.db
      .prepare(
        `SELECT 1 AS ok FROM friend_invite
          WHERE status = 'accepted'
            AND ((inviter_did = ? AND invitee_did = ?) OR (inviter_did = ? AND invitee_did = ?))
          LIMIT 1`,
      )
      .get(a, b, b, a) as { ok: number } | undefined;
    return Boolean(row);
  }

  deleteAcceptedBetween(a: string, b: string): void {
    if (!this.hasTable('friend_invite')) return;
    this.db
      .prepare(
        `DELETE FROM friend_invite
          WHERE status = 'accepted'
            AND ((inviter_did = ? AND invitee_did = ?) OR (inviter_did = ? AND invitee_did = ?))`,
      )
      .run(a, b, b, a);
  }

  listPendingMembership(ownerDid: string): LegacyPendingMembershipRow[] {
    if (!this.hasTable('pending_membership')) return [];
    const rows = this.db
      .prepare(
        `SELECT owner_did, friend_did, action, created_at
           FROM pending_membership
          WHERE owner_did = ? AND action IN ('add', 'remove')
          ORDER BY created_at ASC, friend_did ASC`,
      )
      .all(ownerDid) as unknown as MembershipRaw[];
    return rows.map((row) => ({
      ownerDid: row.owner_did,
      friendDid: row.friend_did,
      action: row.action === 'remove' ? 'remove' : 'add',
      createdAt: row.created_at,
    }));
  }

  deletePendingMembership(ownerDid: string, friendDid: string): void {
    if (!this.hasTable('pending_membership')) return;
    this.db
      .prepare('DELETE FROM pending_membership WHERE owner_did = ? AND friend_did = ?')
      .run(ownerDid, friendDid);
  }
}

export function getLegacyFriendsStore(): LegacyFriendsStore {
  return new LegacyFriendsStore();
}
