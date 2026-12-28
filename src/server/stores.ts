// OAuth state and session stores. Memory implementations are kept for tests;
// the default store persists to SQLite and opens the database lazily on first
// use so fake mode and non-auth routes never touch disk.
import type { NodeSavedSession, NodeSavedState } from '@atproto/oauth-client-node';
import type { DatabaseSync } from 'node:sqlite';
import { getDatabase } from './db';
import { loadSessionCipherConfig } from './config';
import { SessionCipher } from './session-cipher';

export interface Store<T> {
  get(key: string): Promise<T | undefined>;
  set(key: string, value: T): Promise<void>;
  del(key: string): Promise<void>;
}

export interface MemoryStore<T> extends Store<T> {
  map: Map<string, T>;
  keys(): string[];
}

function createMemoryStore<T>(): MemoryStore<T> {
  const map = new Map<string, T>();
  return {
    map,
    async get(key) { return map.get(key); },
    async set(key, value) { map.set(key, value); },
    async del(key) { map.delete(key); },
    keys() { return [...map.keys()]; },
  };
}

export function createMemoryStateStore(): MemoryStore<NodeSavedState> {
  return createMemoryStore<NodeSavedState>();
}

export function createMemorySessionStore(): MemoryStore<NodeSavedSession> {
  return createMemoryStore<NodeSavedSession>();
}

export const OAUTH_STATE_TTL_MS = 60 * 60 * 1000;

export interface SqliteStoreOptions {
  db?: DatabaseSync;
  cipher?: SessionCipher;
  now?: () => number;
  ttlMs?: number;
}

// Authorization state expires quickly (the OAuth round-trip is minutes at
// most). Expired rows are pruned on startup/first use and on every insert, and
// reads also reject an expired row.
export class SqliteStateStore implements Store<NodeSavedState> {
  #db: DatabaseSync | undefined;
  #now: () => number;
  #ttlMs: number;
  #pruned = false;

  constructor(options: SqliteStoreOptions = {}) {
    this.#db = options.db;
    this.#now = options.now ?? Date.now;
    this.#ttlMs = options.ttlMs ?? OAUTH_STATE_TTL_MS;
  }

  #database(): DatabaseSync {
    return this.#db ?? getDatabase();
  }

  #pruneExpired(db: DatabaseSync, now: number): void {
    db.prepare('DELETE FROM oauth_state WHERE expires_at <= ?').run(now);
    this.#pruned = true;
  }

  async get(key: string): Promise<NodeSavedState | undefined> {
    const db = this.#database();
    const now = this.#now();
    if (!this.#pruned) this.#pruneExpired(db, now);
    const row = db
      .prepare('SELECT value, expires_at FROM oauth_state WHERE key = ?')
      .get(key) as { value: string; expires_at: number } | undefined;
    if (!row) return undefined;
    if (row.expires_at <= now) {
      db.prepare('DELETE FROM oauth_state WHERE key = ?').run(key);
      return undefined;
    }
    return JSON.parse(row.value) as NodeSavedState;
  }

  async set(key: string, value: NodeSavedState): Promise<void> {
    const db = this.#database();
    const now = this.#now();
    this.#pruneExpired(db, now);
    db.prepare(
      `INSERT INTO oauth_state (key, value, expires_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at`,
    ).run(key, JSON.stringify(value), now + this.#ttlMs);
  }

  async del(key: string): Promise<void> {
    this.#database().prepare('DELETE FROM oauth_state WHERE key = ?').run(key);
  }
}

export class SqliteSessionStore implements Store<NodeSavedSession> {
  #db: DatabaseSync | undefined;
  #cipher: SessionCipher | undefined;

  constructor(options: Pick<SqliteStoreOptions, 'db' | 'cipher'> = {}) {
    this.#db = options.db;
    this.#cipher = options.cipher;
  }

  #database(): DatabaseSync {
    return this.#db ?? getDatabase();
  }

  #sessionCipher(): SessionCipher {
    if (!this.#cipher) {
      // Keep the global store lazy: non-auth routes do not create a dev key
      // file or require production cipher configuration.
      const config = loadSessionCipherConfig();
      if (!config) throw new Error('OAuth session encryption is not configured.');
      this.#cipher = new SessionCipher(config);
    }
    return this.#cipher;
  }

  async get(key: string): Promise<NodeSavedSession | undefined> {
    const db = this.#database();
    const row = db
      .prepare('SELECT value FROM oauth_session WHERE sub = ?')
      .get(key) as { value: string } | undefined;
    if (!row) return undefined;
    // Configuration errors must fail startup/use rather than being mistaken
    // for row corruption and deleting otherwise decryptable sessions.
    const cipher = this.#sessionCipher();
    try {
      const decrypted = cipher.decrypt(key, row.value);
      const value = JSON.parse(decrypted.plaintext) as NodeSavedSession;
      if (!cipher.isCurrentKey(decrypted.keyId)) {
        // Rotation is seamless: a readable previous-key row is best-effort
        // rewritten with the current key after decryption. A failed write
        // must not discard an otherwise valid session read.
        try {
          db.prepare('UPDATE oauth_session SET value = ? WHERE sub = ?')
            .run(cipher.encrypt(key, JSON.stringify(value)), key);
        } catch {
          // Keep returning the decrypted session; a later read/write retries.
        }
      }
      return value;
    } catch {
      // Invalid plaintext, tampering, or a removed key invalidates the OAuth
      // session. Returning undefined makes the client's normal restore path
      // sign the browser out instead of surfacing a secret-bearing 500.
      db.prepare('DELETE FROM oauth_session WHERE sub = ?').run(key);
      return undefined;
    }
  }

  async set(key: string, value: NodeSavedSession): Promise<void> {
    this.#database()
      .prepare(
        `INSERT INTO oauth_session (sub, value) VALUES (?, ?)
         ON CONFLICT(sub) DO UPDATE SET value = excluded.value`,
      )
      .run(key, this.#sessionCipher().encrypt(key, JSON.stringify(value)));
  }

  async del(key: string): Promise<void> {
    this.#database().prepare('DELETE FROM oauth_session WHERE sub = ?').run(key);
  }

  keys(): string[] {
    const rows = this.#database()
      .prepare('SELECT sub FROM oauth_session ORDER BY sub')
      .all() as { sub: string }[];
    return rows.map((row) => row.sub);
  }
}

export function createSqliteStateStore(options: SqliteStoreOptions = {}): SqliteStateStore {
  return new SqliteStateStore(options);
}

export function createSqliteSessionStore(
  options: Pick<SqliteStoreOptions, 'db' | 'cipher'> = {},
): SqliteSessionStore {
  return new SqliteSessionStore(options);
}

export const stateStore = new SqliteStateStore();
export const sessionStore = new SqliteSessionStore();
