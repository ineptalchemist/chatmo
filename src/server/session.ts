// App sessions: opaque random ids in a cookie, only their SHA-256 hash in the
// database. The `sid` cookie maps to a DID; the DID itself is never trusted
// from the browser.
import { createHash, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { loadConfig } from './config';
import { getDatabase } from './db';

export const SESSION_COOKIE = 'sid';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_IDLE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_COOKIE_MAX_AGE = 30 * 24 * 60 * 60; // seconds

export function createSid(): string {
  return randomBytes(32).toString('base64url');
}

export function hashSid(sid: string): string {
  return createHash('sha256').update(sid).digest('hex');
}

export interface AppSessionStoreOptions {
  db?: DatabaseSync;
  now?: () => number;
  ttlMs?: number;
  idleTtlMs?: number;
}

export interface CreatedAppSession {
  sid: string;
  did: string;
  expiresAt: number;
}

export interface AppSessionSummary {
  id: string;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

const ACTION_ID_PREFIX = 'sa_';
const ACTION_ID_CONTEXT = 'chatmo:web-session-action:v1:';

// Action ids select a DID-owned database row in the management route. They are
// derived separately from the raw cookie and its stored hash, contain no
// credential, and can never replace the `sid` hash used for authentication.
export function sessionActionId(idHash: string): string {
  return `${ACTION_ID_PREFIX}${createHash('sha256')
    .update(ACTION_ID_CONTEXT)
    .update(idHash)
    .digest('hex')
    .slice(0, 32)}`;
}

export class AppSessionStore {
  #db: DatabaseSync | undefined;
  #now: () => number;
  #ttlMs: number;
  #idleTtlMs: number;

  constructor(options: AppSessionStoreOptions = {}) {
    this.#db = options.db;
    this.#now = options.now ?? Date.now;
    this.#ttlMs = options.ttlMs ?? SESSION_TTL_MS;
    this.#idleTtlMs = options.idleTtlMs ?? SESSION_IDLE_TTL_MS;
  }

  #database(): DatabaseSync {
    return this.#db ?? getDatabase();
  }

  async create(did: string): Promise<CreatedAppSession> {
    const sid = createSid();
    const createdAt = this.#now();
    const expiresAt = createdAt + this.#ttlMs;
    const db = this.#database();
    db.prepare(
      'DELETE FROM app_session WHERE did = ? AND (expires_at <= ? OR last_used_at <= ?)',
    ).run(did, createdAt, createdAt - this.#idleTtlMs);
    db.prepare(
      'INSERT INTO app_session (id_hash, did, created_at, last_used_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    ).run(hashSid(sid), did, createdAt, createdAt, expiresAt);
    return { sid, did, expiresAt };
  }

  async resolve(sid: string): Promise<string | null> {
    if (!sid) return null;
    const db = this.#database();
    const idHash = hashSid(sid);
    const row = db
      .prepare('SELECT did, expires_at, last_used_at FROM app_session WHERE id_hash = ?')
      .get(idHash) as { did: string; expires_at: number; last_used_at: number } | undefined;
    if (!row) return null;
    const now = this.#now();
    if (row.expires_at <= now || row.last_used_at <= now - this.#idleTtlMs) {
      db.prepare('DELETE FROM app_session WHERE id_hash = ?').run(idHash);
      return null;
    }
    db.prepare('UPDATE app_session SET last_used_at = ? WHERE id_hash = ?').run(now, idHash);
    return row.did;
  }

  // Delete the session and return the DID it belonged to, or null if unknown.
  async destroy(sid: string): Promise<string | null> {
    if (!sid) return null;
    const db = this.#database();
    const idHash = hashSid(sid);
    const row = db
      .prepare('SELECT did FROM app_session WHERE id_hash = ?')
      .get(idHash) as { did: string } | undefined;
    if (!row) return null;
    db.prepare('DELETE FROM app_session WHERE id_hash = ?').run(idHash);
    return row.did;
  }

  async countForDid(did: string): Promise<number> {
    const now = this.#now();
    const row = this.#database()
      .prepare(
        'SELECT COUNT(*) AS count FROM app_session WHERE did = ? AND expires_at > ? AND last_used_at > ?',
      )
      .get(did, now, now - this.#idleTtlMs) as { count: number };
    return Number(row.count);
  }

  async listForDid(did: string, currentSid: string): Promise<AppSessionSummary[]> {
    const now = this.#now();
    const idleCutoff = now - this.#idleTtlMs;
    const db = this.#database();
    db.prepare(
      'DELETE FROM app_session WHERE did = ? AND (expires_at <= ? OR last_used_at <= ?)',
    ).run(did, now, idleCutoff);
    const currentHash = hashSid(currentSid);
    const rows = db
      .prepare(
        'SELECT id_hash, created_at, last_used_at, expires_at FROM app_session WHERE did = ? AND expires_at > ? AND last_used_at > ? ORDER BY created_at DESC',
      )
      .all(did, now, idleCutoff) as {
      id_hash: string;
      created_at: number;
      last_used_at: number;
      expires_at: number;
    }[];
    return rows
      .map((row) => ({
        id: sessionActionId(row.id_hash),
        createdAt: new Date(row.created_at).toISOString(),
        lastUsedAt: new Date(row.last_used_at).toISOString(),
        expiresAt: new Date(row.expires_at).toISOString(),
        isCurrent: row.id_hash === currentHash,
      }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
  }

  async revokeForDid(did: string, actionId: string): Promise<boolean> {
    if (!/^sa_[0-9a-f]{32}$/.test(actionId)) return false;
    const db = this.#database();
    const rows = db.prepare('SELECT id_hash FROM app_session WHERE did = ?').all(did) as {
      id_hash: string;
    }[];
    const matches = rows.filter((row) => sessionActionId(row.id_hash) === actionId);
    if (matches.length !== 1) return false;
    const result = db
      .prepare('DELETE FROM app_session WHERE did = ? AND id_hash = ?')
      .run(did, matches[0]!.id_hash);
    return Number(result.changes) === 1;
  }

  async destroyAllForDid(did: string): Promise<number> {
    const result = this.#database().prepare('DELETE FROM app_session WHERE did = ?').run(did);
    return Number(result.changes);
  }
}

let shared: AppSessionStore | undefined;

export function createAppSessionStore(options: AppSessionStoreOptions = {}): AppSessionStore {
  return new AppSessionStore(options);
}

export function appSessionStore(): AppSessionStore {
  return (shared ??= new AppSessionStore());
}

export function createAppSession(did: string): Promise<CreatedAppSession> {
  return appSessionStore().create(did);
}

export function resolveAppSession(sid: string): Promise<string | null> {
  return appSessionStore().resolve(sid);
}

export function destroyAppSession(sid: string): Promise<string | null> {
  return appSessionStore().destroy(sid);
}

export function countAppSessionsForDid(did: string): Promise<number> {
  return appSessionStore().countForDid(did);
}

export function listForDid(did: string, currentSid: string): Promise<AppSessionSummary[]> {
  return appSessionStore().listForDid(did, currentSid);
}

export function revokeForDid(did: string, actionId: string): Promise<boolean> {
  return appSessionStore().revokeForDid(did, actionId);
}

export function destroyAllForDid(did: string): Promise<number> {
  return appSessionStore().destroyAllForDid(did);
}

export function listAppSessionsForDid(did: string, currentSid: string): Promise<AppSessionSummary[]> {
  return listForDid(did, currentSid);
}

export function revokeAppSessionForDid(did: string, actionId: string): Promise<boolean> {
  return revokeForDid(did, actionId);
}

export function destroyAllAppSessionsForDid(did: string): Promise<number> {
  return destroyAllForDid(did);
}

export function sessionCookieOptions(origin: string = loadConfig().origin) {
  return {
    path: '/',
    httpOnly: true,
    sameSite: 'lax' as const,
    maxAge: SESSION_COOKIE_MAX_AGE,
    ...(origin.startsWith('https://') ? { secure: true } : {}),
  };
}

export function sessionCookieDeleteOptions(origin: string = loadConfig().origin) {
  const { maxAge: _maxAge, ...options } = sessionCookieOptions(origin);
  return options;
}
