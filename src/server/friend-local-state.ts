// Web BFF local friend-sync observations (D34, #99). Not authoritative
// friendship state: friendships live in the two space halves. This small table
// only remembers (a) that an edge was previously verified mutual so unfriend
// cleanup can require the 24h/two-sync grace, (b) when an accepted invite's own
// half was written so an inviter's half that never appears can be rolled back
// after the invite TTL, and (c) that a legacy SQLite accepted row was already
// migrated for one side. Rows are ephemeral local state and are removed when
// no longer needed.
import type { DatabaseSync } from 'node:sqlite';
import { getDatabase } from './db';

export const FRIEND_LOCAL_STATE_SCHEMA = `
  CREATE TABLE IF NOT EXISTS friend_local_state (
    viewer_did TEXT NOT NULL,
    other_did TEXT NOT NULL,
    previously_verified_at INTEGER,
    first_denied_at INTEGER,
    denial_syncs INTEGER NOT NULL DEFAULT 0,
    pending_half_expires_at INTEGER,
    legacy_migrated_at INTEGER,
    PRIMARY KEY(viewer_did, other_did)
  );
`;

export interface FriendLocalState {
  viewerDid: string;
  otherDid: string;
  previouslyVerifiedAt: number | null;
  firstDeniedAt: number | null;
  denialSyncs: number;
  pendingHalfExpiresAt: number | null;
  legacyMigratedAt: number | null;
}

interface Row {
  viewer_did: string;
  other_did: string;
  previously_verified_at: number | null;
  first_denied_at: number | null;
  denial_syncs: number;
  pending_half_expires_at: number | null;
  legacy_migrated_at: number | null;
}

function rowToState(row: Row): FriendLocalState {
  return {
    viewerDid: row.viewer_did,
    otherDid: row.other_did,
    previouslyVerifiedAt: row.previously_verified_at,
    firstDeniedAt: row.first_denied_at,
    denialSyncs: row.denial_syncs,
    pendingHalfExpiresAt: row.pending_half_expires_at,
    legacyMigratedAt: row.legacy_migrated_at,
  };
}

export function initializeFriendLocalStateSchema(db: DatabaseSync): void {
  db.exec(FRIEND_LOCAL_STATE_SCHEMA);
}

export class FriendLocalStateStore {
  private readonly db: DatabaseSync;

  constructor({ db }: { db: DatabaseSync }) {
    this.db = db;
    initializeFriendLocalStateSchema(db);
  }

  get(viewerDid: string, otherDid: string): FriendLocalState | null {
    const row = this.db
      .prepare('SELECT * FROM friend_local_state WHERE viewer_did = ? AND other_did = ?')
      .get(viewerDid, otherDid) as Row | undefined;
    return row ? rowToState(row) : null;
  }

  recordVerified(viewerDid: string, otherDid: string, now: number): void {
    this.db
      .prepare(
        `INSERT INTO friend_local_state
           (viewer_did, other_did, previously_verified_at, first_denied_at,
            denial_syncs, pending_half_expires_at)
         VALUES (?, ?, ?, NULL, 0, NULL)
         ON CONFLICT(viewer_did, other_did) DO UPDATE SET
           previously_verified_at = excluded.previously_verified_at,
           first_denied_at = NULL,
           denial_syncs = 0,
           pending_half_expires_at = NULL`,
      )
      .run(viewerDid, otherDid, now);
  }

  recordDefinitiveDenial(
    viewerDid: string,
    otherDid: string,
    now: number,
  ): FriendLocalState {
    this.db
      .prepare(
        `INSERT INTO friend_local_state
           (viewer_did, other_did, previously_verified_at, first_denied_at,
            denial_syncs, pending_half_expires_at)
         VALUES (?, ?, NULL, ?, 1, NULL)
         ON CONFLICT(viewer_did, other_did) DO UPDATE SET
           first_denied_at = COALESCE(friend_local_state.first_denied_at, excluded.first_denied_at),
           denial_syncs = friend_local_state.denial_syncs + 1`,
      )
      .run(viewerDid, otherDid, now);
    const row = this.db
      .prepare('SELECT * FROM friend_local_state WHERE viewer_did = ? AND other_did = ?')
      .get(viewerDid, otherDid) as unknown as Row;
    return rowToState(row);
  }

  // Record the expiry of the own half written while accepting an invite. Once
  // the edge has been verified mutual the pending marker is irrelevant.
  markAcceptedPending(viewerDid: string, otherDid: string, expiresAt: number): void {
    this.db
      .prepare(
        `INSERT INTO friend_local_state
           (viewer_did, other_did, previously_verified_at, first_denied_at,
            denial_syncs, pending_half_expires_at)
         VALUES (?, ?, NULL, NULL, 0, ?)
         ON CONFLICT(viewer_did, other_did) DO UPDATE SET
           pending_half_expires_at = CASE
             WHEN friend_local_state.previously_verified_at IS NULL THEN excluded.pending_half_expires_at
             ELSE friend_local_state.pending_half_expires_at
           END`,
      )
      .run(viewerDid, otherDid, expiresAt);
  }

  markLegacyMigrated(viewerDid: string, otherDid: string, now: number): void {
    this.db
      .prepare(
        `INSERT INTO friend_local_state
           (viewer_did, other_did, previously_verified_at, first_denied_at,
            denial_syncs, pending_half_expires_at, legacy_migrated_at)
         VALUES (?, ?, NULL, NULL, 0, NULL, ?)
         ON CONFLICT(viewer_did, other_did) DO UPDATE SET
           legacy_migrated_at = excluded.legacy_migrated_at`,
      )
      .run(viewerDid, otherDid, now);
  }

  // Clear active cleanup state after removing an own half. Preserve only the
  // legacy migration marker if one exists, so an old SQLite accepted row can
  // never re-add a friend the user removed.
  clearAfterOwnHalfRemoved(viewerDid: string, otherDid: string): void {
    this.db
      .prepare(
        `UPDATE friend_local_state
            SET previously_verified_at = NULL,
                first_denied_at = NULL,
                denial_syncs = 0,
                pending_half_expires_at = NULL
          WHERE viewer_did = ? AND other_did = ?`,
      )
      .run(viewerDid, otherDid);
    this.db
      .prepare(
        `DELETE FROM friend_local_state
          WHERE viewer_did = ? AND other_did = ?
            AND previously_verified_at IS NULL
            AND first_denied_at IS NULL
            AND denial_syncs = 0
            AND pending_half_expires_at IS NULL
            AND legacy_migrated_at IS NULL`,
      )
      .run(viewerDid, otherDid);
  }
}

let shared: FriendLocalStateStore | undefined;

export function getFriendLocalStateStore(): FriendLocalStateStore {
  return (shared ??= new FriendLocalStateStore({ db: getDatabase() }));
}
