// Persistent local state (app sessions and OAuth state/sessions) in the
// built-in SQLite module. Opened lazily so fake mode, the gallery and unit
// tests that never touch auth do not create a database on disk.
import { DatabaseSync } from 'node:sqlite';
import { chmodSync, closeSync, mkdirSync, openSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { SESSION_IDLE_TTL_MS } from './session-ttl';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS app_session (
    id_hash TEXT PRIMARY KEY,
    did TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_used_at INTEGER NOT NULL,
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
`;

export function dataDir(env: NodeJS.ProcessEnv = process.env): string {
  return resolve(env.CHATMO_DATA_DIR ?? 'data');
}

export function databaseFile(env: NodeJS.ProcessEnv = process.env): string {
  return join(dataDir(env), 'chatmo.sqlite');
}

// Open (or create) a database file with the schema applied. The directory is
// created 0700 and the file is restricted to 0600; WAL keeps concurrent reads
// from blocking on writes.
export function openDatabase(file: string = databaseFile()): DatabaseSync {
  const dir = dirname(file);
  // Idempotent and race-free: mode only applies when this call creates the
  // directory. Opening with 'a' unconditionally creates the SQLite file when
  // missing (mode 0600) without a check-then-open window, and chmod below also
  // restricts a pre-existing file to 0600.
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  closeSync(openSync(file, 'a', 0o600));
  chmodSync(file, 0o600);
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec('PRAGMA journal_mode = WAL');
  db.exec(SCHEMA);
  const appSessionColumns = db.prepare('PRAGMA table_info(app_session)').all() as {
    name: string;
  }[];
  if (!appSessionColumns.some((column) => column.name === 'last_used_at')) {
    // A nullable ALTER column is accepted by SQLite for populated tables; all
    // existing rows are backfilled before startup returns. New databases use
    // the NOT NULL shape in SCHEMA and every write remains explicit.
    db.exec('ALTER TABLE app_session ADD COLUMN last_used_at INTEGER');
  }
  db.exec('UPDATE app_session SET last_used_at = created_at WHERE last_used_at IS NULL');
  // Prune expired OAuth state and app sessions on startup, including rows
  // whose 30-day absolute expiry is later but that have been idle past the
  // 7-day session idle TTL.
  const now = Date.now();
  db.prepare('DELETE FROM oauth_state WHERE expires_at <= ?').run(now);
  db.prepare('DELETE FROM app_session WHERE expires_at <= ? OR last_used_at <= ?').run(
    now,
    now - SESSION_IDLE_TTL_MS,
  );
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
