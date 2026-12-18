// App sessions: opaque random ids in a cookie, only their SHA-256 hash in the
// database. The `sid` cookie maps to a DID; the DID itself is never trusted
// from the browser.
import { createHash, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { loadConfig } from './config';
import { getDatabase } from './db';

export const SESSION_COOKIE = 'sid';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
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
}

export interface CreatedAppSession {
  sid: string;
  did: string;
  expiresAt: number;
}

export class AppSessionStore {
  #db: DatabaseSync | undefined;
  #now: () => number;
  #ttlMs: number;

  constructor(options: AppSessionStoreOptions = {}) {
    this.#db = options.db;
    this.#now = options.now ?? Date.now;
    this.#ttlMs = options.ttlMs ?? SESSION_TTL_MS;
  }

  #database(): DatabaseSync {
    return this.#db ?? getDatabase();
  }

  async create(did: string): Promise<CreatedAppSession> {
    const sid = createSid();
    const createdAt = this.#now();
    const expiresAt = createdAt + this.#ttlMs;
    const db = this.#database();
    db.prepare('DELETE FROM app_session WHERE did = ? AND expires_at <= ?').run(did, createdAt);
    db.prepare(
      'INSERT INTO app_session (id_hash, did, created_at, expires_at) VALUES (?, ?, ?, ?)',
    ).run(hashSid(sid), did, createdAt, expiresAt);
    return { sid, did, expiresAt };
  }

  async resolve(sid: string): Promise<string | null> {
    if (!sid) return null;
    const db = this.#database();
    const idHash = hashSid(sid);
    const row = db
      .prepare('SELECT did, expires_at FROM app_session WHERE id_hash = ?')
      .get(idHash) as { did: string; expires_at: number } | undefined;
    if (!row) return null;
    if (row.expires_at <= this.#now()) {
      db.prepare('DELETE FROM app_session WHERE id_hash = ?').run(idHash);
      return null;
    }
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
    const row = this.#database()
      .prepare('SELECT COUNT(*) AS count FROM app_session WHERE did = ? AND expires_at > ?')
      .get(did, this.#now()) as { count: number };
    return Number(row.count);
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
