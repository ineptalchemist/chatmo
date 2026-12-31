import { afterEach, describe, expect, it } from 'vitest';
import {
  chmodSync,
  mkdtempSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from './db';
import { SESSION_IDLE_TTL_MS, SESSION_TTL_MS } from './session-ttl';

const dirs: string[] = [];

function scratchDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'chatmo-db-test-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('SQLite file creation (#67)', () => {
  it('creates a new database file 0600 inside a 0700 directory', () => {
    const root = scratchDir();
    const dataDir = join(root, 'nested', 'data');
    const file = join(dataDir, 'chatmo.sqlite');

    const db = openDatabase(file);
    try {
      expect(statSync(dataDir).mode & 0o777).toBe(0o700);
      expect(statSync(file).mode & 0o777).toBe(0o600);
      db.prepare('CREATE TABLE t (value TEXT)').run();
      db.prepare('INSERT INTO t (value) VALUES (?)').run('created');
      expect((db.prepare('SELECT value FROM t').get() as { value: string }).value).toBe('created');
    } finally {
      db.close();
    }
  });

  it('deletes idle-expired app sessions at startup while keeping active rows', () => {
    const root = scratchDir();
    const file = join(root, 'data', 'chatmo.sqlite');
    const now = Date.now();
    const first = openDatabase(file);
    const insert = first.prepare(
      'INSERT INTO app_session (id_hash, did, created_at, last_used_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    );
    // Active row created over seven days ago but used one second ago.
    insert.run(
      'active-id',
      'did:plc:active',
      now - 8 * 24 * 60 * 60 * 1000,
      now - 1_000,
      now + SESSION_TTL_MS,
    );
    // Idle-expired row whose 30-day absolute expiry is still weeks away.
    insert.run(
      'idle-id',
      'did:plc:idle',
      now - 8 * 24 * 60 * 60 * 1000,
      now - SESSION_IDLE_TTL_MS - 1,
      now + SESSION_TTL_MS,
    );
    first.close();

    const reopened = openDatabase(file);
    try {
      expect(
        reopened.prepare('SELECT id_hash FROM app_session ORDER BY id_hash').all(),
      ).toEqual([{ id_hash: 'active-id' }]);
    } finally {
      reopened.close();
    }
  });

  it('keeps an existing database file and restricts its permissions to 0600', () => {
    const root = scratchDir();
    const dataDir = join(root, 'data');
    const file = join(dataDir, 'chatmo.sqlite');
    // Simulate an already-present file with looser permissions.
    const first = openDatabase(file);
    first.prepare('CREATE TABLE t (value TEXT)').run();
    first.prepare('INSERT INTO t (value) VALUES (?)').run('existing');
    first.close();
    chmodSync(file, 0o644);
    expect(statSync(file).mode & 0o777).toBe(0o644);

    const reopened = openDatabase(file);
    try {
      expect(statSync(file).mode & 0o777).toBe(0o600);
      expect((reopened.prepare('SELECT value FROM t').get() as { value: string }).value).toBe(
        'existing',
      );
    } finally {
      reopened.close();
    }
  });
});
