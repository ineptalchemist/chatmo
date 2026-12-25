// Thin invite rendezvous (D34, docs/friends.md, #98). Pending invites are
// ephemeral delivery state in a separate SQLite database; accepted friendships
// live only in each member's space roster. No content, space credentials or
// tokens are stored here.
// Tests: rendezvous.unit.test.ts, test/protocol/*.test.ts.
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, closeSync, mkdirSync, openSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { dataDir } from './db';

export interface RendezvousPolicy {
  ttlMs: number;
  claimLeaseMs: number;
  terminalRetentionMs: number;
  cooldownMs: number;
  rateWindowMs: number;
  createsPerDay: number;
  createsPerIpPerDay: number;
  pendingOutgoingMax: number;
  openPendingMax: number;
  rowCap: number;
  pruneIntervalMs: number;
}

export const DEFAULT_RENDEZVOUS_POLICY: RendezvousPolicy = {
  ttlMs: 7 * 24 * 60 * 60 * 1000,
  claimLeaseMs: 2 * 60 * 1000,
  terminalRetentionMs: 7 * 24 * 60 * 60 * 1000,
  cooldownMs: 24 * 60 * 60 * 1000,
  rateWindowMs: 24 * 60 * 60 * 1000,
  createsPerDay: 20,
  createsPerIpPerDay: 60,
  pendingOutgoingMax: 5,
  openPendingMax: 5,
  rowCap: 50_000,
  pruneIntervalMs: 60_000,
};

export type InviteStatus = 'pending' | 'accepting' | 'accepted' | 'declined';

export interface InviteView {
  id: string;
  inviterDid: string;
  inviteeDid: string | null;
  status: InviteStatus;
  createdAt: string;
  expiresAt: string;
  respondedAt?: string;
  claimExpiresAt?: string;
  requiresSecret: boolean;
}

export interface CreatedInvite {
  invite: InviteView;
  /** Capability secret returned once on open-link create; null for targeted. */
  secret: string | null;
  reused: boolean;
}

export interface InviteListPage {
  invites: InviteView[];
  nextCursor?: string;
}

export type InviteDirection = 'incoming' | 'outgoing' | 'all';

export type RendezvousErrorCode =
  | 'InvalidRequest'
  | 'NotFound'
  | 'Conflict'
  | 'RateLimited';

const STATUS_BY_CODE: Record<RendezvousErrorCode, number> = {
  InvalidRequest: 400,
  NotFound: 404,
  Conflict: 409,
  RateLimited: 429,
};

const ERROR_MESSAGE: Record<RendezvousErrorCode, string> = {
  InvalidRequest: 'invalid request',
  NotFound: 'invite not found',
  Conflict: 'invite state conflict',
  RateLimited: 'rate limit exceeded',
};

export class RendezvousError extends Error {
  readonly code: RendezvousErrorCode;
  readonly status: number;
  constructor(code: RendezvousErrorCode) {
    super(ERROR_MESSAGE[code]);
    this.name = 'RendezvousError';
    this.code = code;
    this.status = STATUS_BY_CODE[code];
  }
}

const DID_RE = /^did:[a-z][a-z0-9]*:[A-Za-z0-9._:%-]+$/;
const ID_RE = /^[A-Za-z0-9_-]{16,64}$/;
const SECRET_RE = /^[A-Za-z0-9_-]{32,128}$/;

export function isRendezvousDid(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 2048 && DID_RE.test(value);
}

export const RENDEZVOUS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS rendezvous_invite (
    id TEXT PRIMARY KEY,
    inviter_did TEXT NOT NULL,
    invitee_did TEXT,
    status TEXT NOT NULL CHECK(status IN ('pending', 'accepting', 'accepted', 'declined')),
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    responded_at INTEGER,
    responder_did TEXT,
    claim_expires_at INTEGER,
    capability_hash TEXT,
    acked_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_rendezvous_invite_inviter
    ON rendezvous_invite(inviter_did, created_at);
  CREATE INDEX IF NOT EXISTS idx_rendezvous_invite_invitee
    ON rendezvous_invite(invitee_did, created_at);
  CREATE INDEX IF NOT EXISTS idx_rendezvous_invite_status
    ON rendezvous_invite(status, expires_at);
  CREATE INDEX IF NOT EXISTS idx_rendezvous_invite_claim
    ON rendezvous_invite(status, claim_expires_at);
  CREATE TABLE IF NOT EXISTS rendezvous_rate (
    bucket TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_rendezvous_rate_bucket
    ON rendezvous_rate(bucket, created_at);
  CREATE TABLE IF NOT EXISTS rendezvous_cooldown (
    pair_low TEXT NOT NULL,
    pair_high TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY(pair_low, pair_high)
  );
`;

export function rendezvousDatabaseFile(env: NodeJS.ProcessEnv = process.env): string {
  return join(dataDir(env), 'chatmo-rendezvous.sqlite');
}

export function openRendezvousDatabase(file: string = rendezvousDatabaseFile()): DatabaseSync {
  const dir = dirname(file);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  closeSync(openSync(file, 'a', 0o600));
  chmodSync(file, 0o600);
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec('PRAGMA journal_mode = WAL');
  db.exec(RENDEZVOUS_SCHEMA);
  return db;
}

export function initializeRendezvousSchema(db: DatabaseSync): void {
  db.exec(RENDEZVOUS_SCHEMA);
}

export function hashInviteSecret(secret: string): string {
  return createHash('sha256').update(secret, 'utf8').digest('hex');
}

function secretMatches(storedHash: string | null, secret: unknown): boolean {
  if (!storedHash || typeof secret !== 'string' || !SECRET_RE.test(secret)) return false;
  const actual = Buffer.from(hashInviteSecret(secret), 'hex');
  const expected = Buffer.from(storedHash, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

interface InviteRow {
  id: string;
  inviter_did: string;
  invitee_did: string | null;
  status: InviteStatus;
  created_at: number;
  expires_at: number;
  responded_at: number | null;
  responder_did: string | null;
  claim_expires_at: number | null;
  capability_hash: string | null;
  acked_at: number | null;
}

interface CursorPayload {
  t: number;
  id: string;
}

function encodeCursor(row: InviteRow): string {
  return Buffer.from(JSON.stringify({ t: row.created_at, id: row.id }), 'utf8').toString(
    'base64url',
  );
}

function decodeCursor(cursor: unknown): CursorPayload {
  if (typeof cursor !== 'string' || cursor.length === 0 || cursor.length > 512) {
    throw new RendezvousError('InvalidRequest');
  }
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as unknown;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof (parsed as CursorPayload).t !== 'number' ||
      !Number.isFinite((parsed as CursorPayload).t) ||
      typeof (parsed as CursorPayload).id !== 'string' ||
      (parsed as CursorPayload).id.length === 0
    ) {
      throw new Error('bad cursor');
    }
    return parsed as CursorPayload;
  } catch {
    throw new RendezvousError('InvalidRequest');
  }
}

function validId(id: unknown): id is string {
  return typeof id === 'string' && ID_RE.test(id);
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

function inviteView(row: InviteRow): InviteView {
  const view: InviteView = {
    id: row.id,
    inviterDid: row.inviter_did,
    inviteeDid: row.invitee_did,
    status: row.status,
    createdAt: iso(row.created_at),
    expiresAt: iso(row.expires_at),
    requiresSecret: row.capability_hash !== null,
  };
  if (row.responded_at !== null) view.respondedAt = iso(row.responded_at);
  if (row.status === 'accepting' && row.claim_expires_at !== null) {
    view.claimExpiresAt = iso(row.claim_expires_at);
  }
  return view;
}

function orderedPair(a: string, b: string): [string, string] {
  return a <= b ? [a, b] : [b, a];
}

export interface RendezvousStoreOptions {
  db: DatabaseSync;
  now?: () => number;
  policy?: Partial<RendezvousPolicy>;
}

export class RendezvousStore {
  private readonly db: DatabaseSync;
  private readonly now: () => number;
  private readonly policy: RendezvousPolicy;
  private lastPruneAt = 0;

  constructor(options: RendezvousStoreOptions) {
    this.db = options.db;
    this.now = options.now ?? Date.now;
    this.policy = { ...DEFAULT_RENDEZVOUS_POLICY, ...(options.policy ?? {}) };
    initializeRendezvousSchema(this.db);
  }

  get ttlMs(): number {
    return this.policy.ttlMs;
  }

  get claimLeaseMs(): number {
    return this.policy.claimLeaseMs;
  }

  // Whether the invite has already been accepted for this DID (used so an
  // accept failure never rolls back a half a concurrent accept confirmed).
  isAcceptedFor(id: string, did: string): boolean {
    if (!validId(id) || !isRendezvousDid(did)) return false;
    const row = this.rowById(id);
    return Boolean(row && row.status === 'accepted' && row.responder_did === did);
  }

  private rowById(id: string): InviteRow | null {
    const row = this.db.prepare('SELECT * FROM rendezvous_invite WHERE id = ?').get(id) as
      | InviteRow
      | undefined;
    return row ?? null;
  }

  private deleteInvite(id: string): void {
    this.db.prepare('DELETE FROM rendezvous_invite WHERE id = ?').run(id);
  }

  private expireLeases(now: number): void {
    this.db
      .prepare(
        `UPDATE rendezvous_invite
            SET status = 'pending', responder_did = NULL, claim_expires_at = NULL
          WHERE status = 'accepting' AND claim_expires_at IS NOT NULL AND claim_expires_at <= ?`,
      )
      .run(now);
  }

  // Remove expired invites, expire stale claims, prune old rate/cooldown rows,
  // and cap terminal history. Called lazily (throttled) by every operation and
  // directly by tests/operators.
  prune(now: number = this.now()): void {
    this.expireLeases(now);
    this.db
      .prepare(
        `DELETE FROM rendezvous_invite
          WHERE status IN ('pending', 'accepting') AND expires_at <= ?`,
      )
      .run(now);
    this.db
      .prepare(
        `DELETE FROM rendezvous_invite
          WHERE status IN ('accepted', 'declined')
            AND responded_at IS NOT NULL AND responded_at <= ?`,
      )
      .run(now - this.policy.terminalRetentionMs);
    this.db
      .prepare('DELETE FROM rendezvous_rate WHERE created_at <= ?')
      .run(now - this.policy.rateWindowMs);
    this.db
      .prepare('DELETE FROM rendezvous_cooldown WHERE created_at <= ?')
      .run(now - this.policy.cooldownMs);
    const count = (
      this.db.prepare('SELECT COUNT(*) AS c FROM rendezvous_invite').get() as { c: number }
    ).c;
    if (count > this.policy.rowCap) {
      const excess = count - this.policy.rowCap;
      this.db
        .prepare(
          `DELETE FROM rendezvous_invite WHERE id IN (
             SELECT id FROM rendezvous_invite
              WHERE status IN ('accepted', 'declined')
              ORDER BY responded_at ASC, id ASC LIMIT ?
           )`,
        )
        .run(excess);
    }
    this.lastPruneAt = now;
  }

  private maybePrune(now: number): void {
    if (now - this.lastPruneAt >= this.policy.pruneIntervalMs) this.prune(now);
  }

  // Fetch a live invite; expired rows are deleted, stale leases released.
  private liveInvite(id: string, now: number): InviteRow | null {
    let row = this.rowById(id);
    if (!row) return null;
    if ((row.status === 'pending' || row.status === 'accepting') && row.expires_at <= now) {
      this.deleteInvite(id);
      return null;
    }
    if (
      (row.status === 'accepted' || row.status === 'declined') &&
      row.responded_at !== null &&
      row.responded_at <= now - this.policy.terminalRetentionMs
    ) {
      this.deleteInvite(id);
      return null;
    }
    if (row.status === 'accepting' && row.claim_expires_at !== null && row.claim_expires_at <= now) {
      this.expireLeases(now);
      row = this.rowById(id);
    }
    return row;
  }

  private countBucket(bucket: string, now: number): number {
    this.db
      .prepare('DELETE FROM rendezvous_rate WHERE bucket = ? AND created_at <= ?')
      .run(bucket, now - this.policy.rateWindowMs);
    return (
      this.db.prepare('SELECT COUNT(*) AS c FROM rendezvous_rate WHERE bucket = ?').get(bucket) as {
        c: number;
      }
    ).c;
  }

  private recordRate(bucket: string, now: number): void {
    this.db.prepare('INSERT INTO rendezvous_rate (bucket, created_at) VALUES (?, ?)').run(bucket, now);
  }

  private recordCooldown(inviterDid: string, otherDid: string, now: number): void {
    if (this.policy.cooldownMs <= 0 || inviterDid === otherDid) return;
    const [low, high] = orderedPair(inviterDid, otherDid);
    this.db
      .prepare(
        `INSERT INTO rendezvous_cooldown (pair_low, pair_high, created_at) VALUES (?, ?, ?)
         ON CONFLICT(pair_low, pair_high) DO UPDATE SET created_at = excluded.created_at`,
      )
      .run(low, high, now);
  }

  private hasCooldown(inviterDid: string, inviteeDid: string, now: number): boolean {
    if (this.policy.cooldownMs <= 0) return false;
    const [low, high] = orderedPair(inviterDid, inviteeDid);
    const row = this.db
      .prepare('SELECT created_at FROM rendezvous_cooldown WHERE pair_low = ? AND pair_high = ?')
      .get(low, high) as { created_at: number } | undefined;
    return Boolean(row && row.created_at > now - this.policy.cooldownMs);
  }

  private newId(): string {
    return randomBytes(16).toString('base64url');
  }

  createInvite(input: {
    inviterDid: string;
    inviteeDid?: string | null;
    clientIp?: string | null;
  }): CreatedInvite {
    const now = this.now();
    this.maybePrune(now);
    if (!isRendezvousDid(input.inviterDid)) throw new RendezvousError('InvalidRequest');
    const inviteeDid =
      input.inviteeDid === undefined || input.inviteeDid === null
        ? null
        : input.inviteeDid;
    if (inviteeDid !== null && !isRendezvousDid(inviteeDid)) {
      throw new RendezvousError('InvalidRequest');
    }
    if (inviteeDid !== null && inviteeDid === input.inviterDid) {
      throw new RendezvousError('InvalidRequest');
    }
    const clientIp =
      typeof input.clientIp === 'string' && input.clientIp.length > 0 && input.clientIp.length <= 64
        ? input.clientIp
        : null;
    const clientIpBucket = clientIp
      ? `create:ip:${createHash('sha256').update(clientIp, 'utf8').digest('hex')}`
      : null;

    if (inviteeDid !== null) {
      const existing = this.db
        .prepare(
          `SELECT * FROM rendezvous_invite
            WHERE inviter_did = ? AND invitee_did = ?
              AND status IN ('pending', 'accepting') AND expires_at > ?
            ORDER BY created_at DESC, id DESC LIMIT 1`,
        )
        .get(input.inviterDid, inviteeDid, now) as InviteRow | undefined;
      if (existing) {
        const live = this.liveInvite(existing.id, now);
        if (live) return { invite: inviteView(live), secret: null, reused: true };
      }
      if (this.hasCooldown(input.inviterDid, inviteeDid, now)) {
        throw new RendezvousError('RateLimited');
      }
    }

    if (this.countBucket(`create:did:${input.inviterDid}`, now) >= this.policy.createsPerDay) {
      throw new RendezvousError('RateLimited');
    }
    if (clientIpBucket && this.countBucket(clientIpBucket, now) >= this.policy.createsPerIpPerDay) {
      throw new RendezvousError('RateLimited');
    }
    const activeOutgoing = (
      this.db
        .prepare(
          `SELECT COUNT(*) AS c FROM rendezvous_invite
            WHERE inviter_did = ? AND status IN ('pending', 'accepting') AND expires_at > ?`,
        )
        .get(input.inviterDid, now) as { c: number }
    ).c;
    if (activeOutgoing >= this.policy.pendingOutgoingMax) {
      throw new RendezvousError('RateLimited');
    }
    if (inviteeDid === null) {
      const openPending = (
        this.db
          .prepare(
            `SELECT COUNT(*) AS c FROM rendezvous_invite
              WHERE inviter_did = ? AND invitee_did IS NULL
                AND status = 'pending' AND expires_at > ?`,
          )
          .get(input.inviterDid, now) as { c: number }
      ).c;
      if (openPending >= this.policy.openPendingMax) {
        throw new RendezvousError('RateLimited');
      }
    }
    const total = (
      this.db.prepare('SELECT COUNT(*) AS c FROM rendezvous_invite').get() as { c: number }
    ).c;
    if (total >= this.policy.rowCap) {
      throw new RendezvousError('RateLimited');
    }

    const secret = inviteeDid === null ? randomBytes(32).toString('base64url') : null;
    const capabilityHash = secret === null ? null : hashInviteSecret(secret);
    const id = this.newId();
    this.db
      .prepare(
        `INSERT INTO rendezvous_invite
           (id, inviter_did, invitee_did, status, created_at, expires_at,
            responded_at, responder_did, claim_expires_at, capability_hash, acked_at)
         VALUES (?, ?, ?, 'pending', ?, ?, NULL, NULL, NULL, ?, NULL)`,
      )
      .run(id, input.inviterDid, inviteeDid, now, now + this.policy.ttlMs, capabilityHash);
    this.recordRate(`create:did:${input.inviterDid}`, now);
    if (clientIpBucket) this.recordRate(clientIpBucket, now);
    const row = this.rowById(id);
    if (!row) throw new RendezvousError('Conflict');
    return { invite: inviteView(row), secret, reused: false };
  }

  listInvites(input: {
    did: string;
    direction?: InviteDirection;
    cursor?: string | null;
    limit?: number;
  }): InviteListPage {
    const now = this.now();
    this.maybePrune(now);
    if (!isRendezvousDid(input.did)) throw new RendezvousError('InvalidRequest');
    const direction = input.direction ?? 'all';
    if (direction !== 'incoming' && direction !== 'outgoing' && direction !== 'all') {
      throw new RendezvousError('InvalidRequest');
    }
    const limit = input.limit ?? 50;
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new RendezvousError('InvalidRequest');
    }
    const cursor = input.cursor ? decodeCursor(input.cursor) : null;
    this.expireLeases(now);
    const partyClause =
      direction === 'incoming'
        ? '(invitee_did = ? OR responder_did = ?)'
        : direction === 'outgoing'
          ? 'inviter_did = ?'
          : '(inviter_did = ? OR invitee_did = ? OR responder_did = ?)';
    const params: (string | number)[] = [];
    if (direction === 'incoming') params.push(input.did, input.did);
    else if (direction === 'outgoing') params.push(input.did);
    else params.push(input.did, input.did, input.did);
    let sql = `SELECT * FROM rendezvous_invite
                WHERE ${partyClause}
                  AND (
                    (status IN ('pending', 'accepting') AND expires_at > ?)
                    OR (status IN ('accepted', 'declined') AND responded_at IS NOT NULL AND responded_at > ?)
                  )`;
    params.push(now, now - this.policy.terminalRetentionMs);
    if (cursor) {
      sql += ' AND (created_at < ? OR (created_at = ? AND id < ?))';
      params.push(cursor.t, cursor.t, cursor.id);
    }
    sql += ' ORDER BY created_at DESC, id DESC LIMIT ?';
    params.push(limit + 1);
    const rows = this.db.prepare(sql).all(...params) as unknown as InviteRow[];
    const pageRows = rows.slice(0, limit);
    const page: InviteListPage = { invites: pageRows.map(inviteView) };
    if (rows.length > limit) {
      const last = pageRows[pageRows.length - 1];
      if (last) page.nextCursor = encodeCursor(last);
    }
    return page;
  }

  private authorizeOpenOrTargeted(
    row: InviteRow,
    did: string,
    secret: unknown,
  ): void {
    if (row.invitee_did !== null) {
      if (row.invitee_did !== did) throw new RendezvousError('NotFound');
      return;
    }
    if (!secretMatches(row.capability_hash, secret)) throw new RendezvousError('NotFound');
  }

  claimInvite(input: { id: string; did: string; secret?: string | null }): InviteView {
    const now = this.now();
    this.maybePrune(now);
    if (!validId(input.id) || !isRendezvousDid(input.did)) throw new RendezvousError('InvalidRequest');
    const row = this.liveInvite(input.id, now);
    if (!row) throw new RendezvousError('NotFound');
    if (row.inviter_did === input.did) throw new RendezvousError('Conflict');
    this.authorizeOpenOrTargeted(row, input.did, input.secret);
    if (row.status === 'accepted') {
      if (row.responder_did === input.did || row.invitee_did === input.did) {
        return inviteView(row);
      }
      throw new RendezvousError('NotFound');
    }
    if (row.status === 'declined') throw new RendezvousError('NotFound');
    if (row.status === 'accepting') {
      if (row.responder_did === input.did) return inviteView(row);
      throw new RendezvousError('Conflict');
    }
    if (row.status !== 'pending') throw new RendezvousError('Conflict');
    this.db
      .prepare(
        `UPDATE rendezvous_invite
            SET status = 'accepting', responder_did = ?, claim_expires_at = ?
          WHERE id = ? AND status = 'pending'`,
      )
      .run(input.did, now + this.policy.claimLeaseMs, input.id);
    const updated = this.rowById(input.id);
    if (!updated || updated.status !== 'accepting' || updated.responder_did !== input.did) {
      throw new RendezvousError('Conflict');
    }
    return inviteView(updated);
  }

  confirmInvite(input: { id: string; did: string }): InviteView {
    const now = this.now();
    this.maybePrune(now);
    if (!validId(input.id) || !isRendezvousDid(input.did)) throw new RendezvousError('InvalidRequest');
    const row = this.liveInvite(input.id, now);
    if (!row) throw new RendezvousError('NotFound');
    if (row.status === 'accepted') {
      if (row.responder_did === input.did || row.invitee_did === input.did) {
        return inviteView(row);
      }
      throw new RendezvousError('NotFound');
    }
    if (row.status === 'declined') throw new RendezvousError('Conflict');
    if (row.status !== 'accepting' || row.responder_did !== input.did) {
      if (row.status === 'accepting' && row.responder_did !== input.did) {
        throw new RendezvousError('NotFound');
      }
      throw new RendezvousError('Conflict');
    }
    this.db
      .prepare(
        `UPDATE rendezvous_invite
            SET status = 'accepted', responded_at = ?, claim_expires_at = NULL,
                invitee_did = COALESCE(invitee_did, ?)
          WHERE id = ? AND status = 'accepting' AND responder_did = ?`,
      )
      .run(now, input.did, input.id, input.did);
    const updated = this.rowById(input.id);
    if (!updated || updated.status !== 'accepted') throw new RendezvousError('Conflict');
    return inviteView(updated);
  }

  abortInvite(input: { id: string; did: string; secret?: string | null }): InviteView {
    const now = this.now();
    this.maybePrune(now);
    if (!validId(input.id) || !isRendezvousDid(input.did)) throw new RendezvousError('InvalidRequest');
    const row = this.liveInvite(input.id, now);
    if (!row) throw new RendezvousError('NotFound');
    if (row.status === 'accepted' || row.status === 'declined') {
      throw new RendezvousError('Conflict');
    }
    if (row.status === 'pending') {
      if (row.invitee_did !== null) {
        if (row.invitee_did === input.did) return inviteView(row);
        throw new RendezvousError('NotFound');
      }
      if (secretMatches(row.capability_hash, input.secret)) return inviteView(row);
      throw new RendezvousError('NotFound');
    }
    if (row.responder_did !== input.did) throw new RendezvousError('NotFound');
    this.db
      .prepare(
        `UPDATE rendezvous_invite
            SET status = 'pending', responder_did = NULL, claim_expires_at = NULL
          WHERE id = ? AND status = 'accepting' AND responder_did = ?`,
      )
      .run(input.id, input.did);
    const updated = this.rowById(input.id);
    if (!updated || updated.status !== 'pending') throw new RendezvousError('Conflict');
    return inviteView(updated);
  }

  declineInvite(input: { id: string; did: string; secret?: string | null }): InviteView {
    const now = this.now();
    this.maybePrune(now);
    if (!validId(input.id) || !isRendezvousDid(input.did)) throw new RendezvousError('InvalidRequest');
    const row = this.liveInvite(input.id, now);
    if (!row) throw new RendezvousError('NotFound');
    if (row.inviter_did === input.did) throw new RendezvousError('Conflict');
    if (row.status === 'accepted') throw new RendezvousError('Conflict');
    if (row.status === 'declined') {
      if (row.responder_did === input.did || row.invitee_did === input.did) {
        return inviteView(row);
      }
      throw new RendezvousError('NotFound');
    }
    // Open invites are capability protected; targeted invites check the DID.
    if (row.invitee_did !== null) {
      if (row.invitee_did !== input.did) throw new RendezvousError('NotFound');
    } else if (!secretMatches(row.capability_hash, input.secret)) {
      throw new RendezvousError('NotFound');
    }
    if (row.status === 'accepting' && row.responder_did !== null && row.responder_did !== input.did) {
      throw new RendezvousError('Conflict');
    }
    this.db
      .prepare(
        `UPDATE rendezvous_invite
            SET status = 'declined', responded_at = ?, responder_did = ?,
                invitee_did = COALESCE(invitee_did, ?), claim_expires_at = NULL
          WHERE id = ? AND status IN ('pending', 'accepting')`,
      )
      .run(now, input.did, input.did, input.id);
    const updated = this.rowById(input.id);
    if (!updated || updated.status !== 'declined') throw new RendezvousError('Conflict');
    this.recordCooldown(updated.inviter_did, input.did, now);
    return inviteView(updated);
  }

  cancelInvite(input: { id: string; did: string }): { id: string; status: 'cancelled' } {
    const now = this.now();
    this.maybePrune(now);
    if (!validId(input.id) || !isRendezvousDid(input.did)) throw new RendezvousError('InvalidRequest');
    const row = this.liveInvite(input.id, now);
    if (!row || row.inviter_did !== input.did) throw new RendezvousError('NotFound');
    if (row.status !== 'pending') throw new RendezvousError('Conflict');
    if (row.invitee_did !== null) this.recordCooldown(row.inviter_did, row.invitee_did, now);
    this.deleteInvite(input.id);
    return { id: input.id, status: 'cancelled' };
  }

  ackInvite(input: { id: string; did: string }): { id: string; acknowledged: true } {
    const now = this.now();
    this.maybePrune(now);
    if (!validId(input.id) || !isRendezvousDid(input.did)) throw new RendezvousError('InvalidRequest');
    const row = this.liveInvite(input.id, now);
    if (!row || row.inviter_did !== input.did) throw new RendezvousError('NotFound');
    if (row.status !== 'accepted' && row.status !== 'declined') {
      throw new RendezvousError('Conflict');
    }
    this.db.prepare('UPDATE rendezvous_invite SET acked_at = ? WHERE id = ?').run(now, input.id);
    this.deleteInvite(input.id);
    return { id: input.id, acknowledged: true };
  }
}

let sharedRendezvousDb: DatabaseSync | undefined;

export function getRendezvousDatabase(): DatabaseSync {
  if (!sharedRendezvousDb) sharedRendezvousDb = openRendezvousDatabase();
  return sharedRendezvousDb;
}

export function closeRendezvousDatabase(): void {
  if (!sharedRendezvousDb) return;
  sharedRendezvousDb.close();
  sharedRendezvousDb = undefined;
}
