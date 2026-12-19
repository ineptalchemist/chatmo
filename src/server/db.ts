// Persistent local state (app sessions and OAuth state/sessions) in the
// built-in SQLite module. Opened lazily so fake mode, the gallery and unit
// tests that never touch auth do not create a database on disk.
import { DatabaseSync } from 'node:sqlite';
import { chmodSync, closeSync, existsSync, mkdirSync, openSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS app_session (
    id_hash TEXT PRIMARY KEY,
    did TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS oauth_state (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS oauth_session (
    sub TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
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

export function dataDir(env: NodeJS.ProcessEnv = process.env): string {
  return resolve(env.YAPCHAT_DATA_DIR ?? 'data');
}

export function databaseFile(env: NodeJS.ProcessEnv = process.env): string {
  return join(dataDir(env), 'yapchat.sqlite');
}

// Open (or create) a database file with the schema applied. The directory is
// created 0700 and the file is restricted to 0600; WAL keeps concurrent reads
// from blocking on writes.
export function openDatabase(file: string = databaseFile()): DatabaseSync {
  const dir = dirname(file);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (!existsSync(file)) closeSync(openSync(file, 'a', 0o600));
  chmodSync(file, 0o600);
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec('PRAGMA journal_mode = WAL');
  db.exec(SCHEMA);
  // Prune expired OAuth state and app sessions on startup.
  const now = Date.now();
  db.prepare('DELETE FROM oauth_state WHERE expires_at <= ?').run(now);
  db.prepare('DELETE FROM app_session WHERE expires_at <= ?').run(now);
  return db;
}

let shared: DatabaseSync | undefined;

export function getDatabase(): DatabaseSync {
  if (!shared) shared = openDatabase();
  return shared;
}

// Close the process-wide database handle. Tests use this to reopen a file and
// check persistence; production keeps the handle for the process lifetime.
export function closeDatabase(): void {
  if (!shared) return;
  shared.close();
  shared = undefined;
}
