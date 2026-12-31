import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { NodeSavedSession, NodeSavedState } from '@atproto/oauth-client-node';
import { closeDatabase, databaseFile, getDatabase, openDatabase } from './db';
import { randomBytes } from 'node:crypto';
import { SessionCipher } from './session-cipher';
import {
  SESSION_IDLE_TTL_MS,
  SESSION_TTL_MS,
  createAppSessionStore,
  hashSid,
} from './session';
import {
  OAUTH_STATE_TTL_MS,
  SqliteSessionStore,
  SqliteStateStore,
  createMemoryStateStore,
} from './stores';

const DID = 'did:plc:sessiontest1234567890abcd';

const stateValue = {
  appState: { returnTo: '/' },
  dpopJwk: { kty: 'EC' },
} as unknown as NodeSavedState;

const sessionCipher = () => new SessionCipher({
  current: { id: 'test1', key: randomBytes(32) },
  previous: [],
});

const sessionValue = {
  dpopJwk: { kty: 'EC' },
  authMethod: 'oauth',
  tokenSet: { sub: DID, iss: 'https://pds.test', aud: 'https://chatmo.test' },
} as unknown as NodeSavedSession;

let root: string;
let dataDir: string;
let previousDataDir: string | undefined;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'chatmo-session-test-'));
  dataDir = join(root, 'data');
  previousDataDir = process.env.CHATMO_DATA_DIR;
  process.env.CHATMO_DATA_DIR = dataDir;
  closeDatabase();
});

afterEach(() => {
  closeDatabase();
  if (previousDataDir === undefined) delete process.env.CHATMO_DATA_DIR;
  else process.env.CHATMO_DATA_DIR = previousDataDir;
  rmSync(root, { recursive: true, force: true });
});

describe('app sessions', () => {
  it('migrates a populated old schema by adding and backfilling last-used time', async () => {
    mkdirSync(dataDir, { recursive: true });
    const file = databaseFile();
    const old = new DatabaseSync(file);
    old.exec(`
      CREATE TABLE app_session (
        id_hash TEXT PRIMARY KEY,
        did TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      )
    `);
    const createdAt = Date.now() - 1_000;
    old.prepare(
      'INSERT INTO app_session (id_hash, did, created_at, expires_at) VALUES (?, ?, ?, ?)',
    ).run(hashSid('old-schema-cookie'), DID, createdAt, Date.now() + SESSION_TTL_MS);
    old.close();

    const migrated = openDatabase(file);
    try {
      const columns = migrated.prepare('PRAGMA table_info(app_session)').all() as {
        name: string;
        notnull: number;
      }[];
      expect(columns.map((column) => column.name)).toContain('last_used_at');
      expect(
        migrated.prepare('SELECT created_at, last_used_at FROM app_session').get(),
      ).toEqual({ created_at: createdAt, last_used_at: createdAt });
      const store = createAppSessionStore({ db: migrated, now: () => createdAt + 500 });
      await expect(store.resolve('old-schema-cookie')).resolves.toBe(DID);
      expect(
        migrated.prepare('SELECT last_used_at FROM app_session').get(),
      ).toEqual({ last_used_at: createdAt + 500 });
    } finally {
      migrated.close();
    }
  });

  it('creates last-used time as a required field on new databases', () => {
    const columns = getDatabase().prepare('PRAGMA table_info(app_session)').all() as {
      name: string;
      notnull: number;
    }[];
    const lastUsed = columns.find((column) => column.name === 'last_used_at');
    expect(lastUsed?.notnull).toBe(1);
  });

  it('creates and touches last-used time only for successful resolutions', async () => {
    let now = 1_700_000_000_000;
    const store = createAppSessionStore({ now: () => now, idleTtlMs: SESSION_TTL_MS });
    const created = await store.create(DID);
    const selectLastUsed = () =>
      (
        getDatabase()
          .prepare('SELECT created_at, last_used_at, expires_at FROM app_session WHERE id_hash = ?')
          .get(hashSid(created.sid)) as {
          created_at: number;
          last_used_at: number;
          expires_at: number;
        }
      );

    expect(selectLastUsed()).toEqual({
      created_at: now,
      last_used_at: now,
      expires_at: now + SESSION_TTL_MS,
    });

    now += 1_000;
    expect(await store.resolve('unknown-cookie')).toBeNull();
    expect(selectLastUsed().last_used_at).toBe(1_700_000_000_000);
    expect(await store.resolve(created.sid)).toBe(DID);
    expect(selectLastUsed().last_used_at).toBe(now);

    now = selectLastUsed().expires_at;
    expect(await store.resolve(created.sid)).toBeNull();
    expect(
      getDatabase().prepare('SELECT 1 FROM app_session WHERE id_hash = ?').get(hashSid(created.sid)),
    ).toBeUndefined();
  });

  it('creates, resolves and destroys a session', async () => {
    const store = createAppSessionStore();
    const created = await store.create(DID);

    expect(created.did).toBe(DID);
    expect(created.sid).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await store.resolve(created.sid)).toBe(DID);
    expect(await store.countForDid(DID)).toBe(1);

    expect(await store.destroy(created.sid)).toBe(DID);
    expect(await store.resolve(created.sid)).toBeNull();
    expect(await store.destroy(created.sid)).toBeNull();
    expect(await store.countForDid(DID)).toBe(0);
  });

  it('stores only the sha256 hash of the session id', async () => {
    const store = createAppSessionStore();
    const { sid } = await store.create(DID);

    const rows = getDatabase()
      .prepare('SELECT id_hash, did, created_at, expires_at FROM app_session')
      .all() as { id_hash: string; did: string }[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id_hash: hashSid(sid), did: DID });
    expect(hashSid(sid)).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(rows)).not.toContain(sid);
    expect(
      getDatabase().prepare('SELECT 1 FROM app_session WHERE id_hash = ?').get(sid),
    ).toBeUndefined();
  });

  it('enforces the 30-day absolute expiry and removes the expired row', async () => {
    let now = 1_700_000_000_000;
    const store = createAppSessionStore({ now: () => now, idleTtlMs: SESSION_TTL_MS });
    const { sid } = await store.create(DID);

    now += SESSION_TTL_MS - 1;
    expect(await store.resolve(sid)).toBe(DID);
    now += 1;
    expect(await store.resolve(sid)).toBeNull();
    expect(
      getDatabase().prepare('SELECT 1 FROM app_session WHERE id_hash = ?').get(hashSid(sid)),
    ).toBeUndefined();
  });

  it('expires a session after seven idle days and deletes the row', async () => {
    let now = 1_700_000_000_000;
    const store = createAppSessionStore({ now: () => now });
    const { sid } = await store.create(DID);

    now += SESSION_IDLE_TTL_MS - 1;
    expect(await store.resolve(sid)).toBe(DID);
    now += SESSION_IDLE_TTL_MS;
    expect(await store.countForDid(DID)).toBe(0);
    expect(await store.resolve(sid)).toBeNull();
    expect(
      getDatabase().prepare('SELECT 1 FROM app_session WHERE id_hash = ?').get(hashSid(sid)),
    ).toBeUndefined();
  });

  it('slides the idle deadline on activity but still stops at 30 days absolute', async () => {
    const createdAt = 1_700_000_000_000;
    let now = createdAt;
    const store = createAppSessionStore({ now: () => now });
    const { sid } = await store.create(DID);
    const day = 24 * 60 * 60 * 1000;

    for (const days of [6, 12, 18, 24, 29]) {
      now = createdAt + days * day;
      expect(await store.resolve(sid), `day ${days}`).toBe(DID);
    }
    now = createdAt + SESSION_TTL_MS;
    expect(await store.resolve(sid)).toBeNull();
    expect(
      getDatabase().prepare('SELECT 1 FROM app_session WHERE id_hash = ?').get(hashSid(sid)),
    ).toBeUndefined();
  });

  it('omits and deletes idle-expired rows from session lists and active counts', async () => {
    const createdAt = 1_700_000_000_000;
    let now = createdAt;
    const store = createAppSessionStore({ now: () => now });
    const stale = await store.create(DID);
    now = createdAt + 6 * 24 * 60 * 60 * 1000;
    const current = await store.create(DID);
    now = createdAt + 8 * 24 * 60 * 60 * 1000;

    expect(await store.countForDid(DID)).toBe(1);
    const listed = await store.listForDid(DID, current.sid);
    expect(listed).toHaveLength(1);
    expect(listed[0]?.isCurrent).toBe(true);
    expect(
      getDatabase().prepare('SELECT 1 FROM app_session WHERE id_hash = ?').get(hashSid(stale.sid)),
    ).toBeUndefined();
    expect(await store.resolve(stale.sid)).toBeNull();
  });

  it('lists only safe DID-owned active session summaries newest first', async () => {
    let now = 1_700_000_000_000;
    const store = createAppSessionStore({ now: () => now });
    const older = await store.create(DID);
    now += 1_000;
    const current = await store.create(DID);
    await store.create('did:plc:other-session-owner');
    now += 1_000;
    await store.resolve(older.sid);

    const listed = await store.listForDid(DID, current.sid);

    expect(listed).toHaveLength(2);
    expect(listed[0]?.isCurrent).toBe(true);
    expect(listed[1]?.isCurrent).toBe(false);
    expect(listed[0]?.createdAt).toBe(new Date(1_700_000_001_000).toISOString());
    expect(listed[0]?.lastUsedAt).toBe(new Date(1_700_000_001_000).toISOString());
    expect(listed[1]?.createdAt).toBe(new Date(1_700_000_000_000).toISOString());
    expect(listed[1]?.lastUsedAt).toBe(new Date(now).toISOString());
    expect(listed[0]?.id).toMatch(/^sa_[0-9a-f]{32}$/);
    expect(JSON.stringify(listed)).not.toContain(current.sid);
    expect(JSON.stringify(listed)).not.toContain(older.sid);
    expect(JSON.stringify(listed)).not.toContain(hashSid(current.sid));
    expect(JSON.stringify(listed)).not.toContain(hashSid(older.sid));
  });

  it('revokes one own action id without accepting a raw hash or another DID', async () => {
    const store = createAppSessionStore();
    const first = await store.create(DID);
    const otherDid = 'did:plc:other-session-owner';
    const secondDidSession = await store.create(otherDid);
    const own = (await store.listForDid(DID, first.sid))[0];
    const foreign = (await store.listForDid(otherDid, secondDidSession.sid))[0];
    if (!own || !foreign) throw new Error('expected test session summaries');

    expect(await store.revokeForDid(otherDid, own.id)).toBe(false);
    expect(await store.revokeForDid(DID, hashSid(first.sid))).toBe(false);
    expect(await store.resolve(first.sid)).toBe(DID);
    expect(await store.revokeForDid(DID, foreign.id)).toBe(false);
    expect(await store.resolve(secondDidSession.sid)).toBe(otherDid);
    expect(await store.revokeForDid(DID, own.id)).toBe(true);
    expect(await store.resolve(first.sid)).toBeNull();
  });

  it('destroys every session row for one DID and reports the count', async () => {
    let now = 1_700_000_000_000;
    const store = createAppSessionStore({ now: () => now });
    const own = await store.create(DID);
    await store.create(DID);
    const other = await store.create('did:plc:other-session-owner');
    now += SESSION_TTL_MS + 1;

    expect(await store.destroyAllForDid(DID)).toBe(2);
    expect(await store.resolve(own.sid)).toBeNull();
    expect(await store.countForDid('did:plc:other-session-owner')).toBe(0);
    expect(await store.destroyAllForDid(DID)).toBe(0);
    expect(
      getDatabase().prepare('SELECT did FROM app_session WHERE id_hash = ?').get(hashSid(other.sid)),
    ).toEqual({ did: 'did:plc:other-session-owner' });
  });

  it('counts no active sessions when only idle-expired rows remain after logout', async () => {
    const createdAt = 1_700_000_000_000;
    let now = createdAt;
    const store = createAppSessionStore({ now: () => now });
    const stale = await store.create(DID);
    now = createdAt + 6 * 24 * 60 * 60 * 1000;
    const current = await store.create(DID);
    now = createdAt + 8 * 24 * 60 * 60 * 1000;

    // Signing out the current browser leaves only the idle-expired row, so
    // logout's count check must see zero and revoke the shared OAuth grant.
    expect(await store.destroy(current.sid)).toBe(DID);
    expect(
      getDatabase().prepare('SELECT 1 FROM app_session WHERE id_hash = ?').get(hashSid(stale.sid)),
    ).toBeDefined();
    expect(await store.countForDid(DID)).toBe(0);
    expect(await store.listForDid(DID, current.sid)).toEqual([]);
    expect(
      getDatabase().prepare('SELECT 1 FROM app_session WHERE id_hash = ?').get(hashSid(stale.sid)),
    ).toBeUndefined();
  });

  it('does not count expired sessions for a DID', async () => {
    let now = 1_700_000_000_000;
    const store = createAppSessionStore({ now: () => now });
    await store.create(DID);
    expect(await store.countForDid(DID)).toBe(1);

    now += SESSION_TTL_MS + 1;
    expect(await store.countForDid(DID)).toBe(0);
  });

  it('does not resolve a forged did value passed as the session id', async () => {
    const store = createAppSessionStore();
    await store.create(DID);

    expect(await store.resolve(DID)).toBeNull();
    expect(await store.resolve('did:plc:forged0000000000000000')).toBeNull();
    expect(await store.resolve('')).toBeNull();
  });

  it('persists sessions across a database reopen and restricts file permissions', async () => {
    const store = createAppSessionStore();
    const { sid } = await store.create(DID);

    expect(statSync(dataDir).mode & 0o777).toBe(0o700);
    expect(statSync(databaseFile()).mode & 0o777).toBe(0o600);
    closeDatabase();

    const reopened = createAppSessionStore();
    expect(await reopened.resolve(sid)).toBe(DID);

    const raw = getDatabase()
      .prepare('SELECT journal_mode FROM pragma_journal_mode')
      .get() as { journal_mode: string };
    expect(raw.journal_mode).toBe('wal');
  });

  it('treats an app session whose OAuth session is missing as signed out', async () => {
    const previousData = process.env.CHATMO_DATA;
    delete process.env.CHATMO_DATA;
    try {
      const store = createAppSessionStore();
      const { sid } = await store.create(DID);
      const { resolveViewer } = await import('./space-view');
      expect(await resolveViewer(sid)).toBeNull();
      expect(await store.resolve(sid)).toBeNull();
    } finally {
      if (previousData !== undefined) process.env.CHATMO_DATA = previousData;
    }
  });
});

describe('SQLite OAuth stores', () => {
  it('round-trips state and session values and persists across reopen', async () => {
    const state = new SqliteStateStore();
    const cipher = sessionCipher();
    const sessions = new SqliteSessionStore({ cipher });

    await state.set('state-key', stateValue);
    await sessions.set(DID, sessionValue);
    expect(await state.get('state-key')).toEqual(stateValue);
    expect(await sessions.get(DID)).toEqual(sessionValue);
    closeDatabase();

    const reopenedState = new SqliteStateStore();
    const reopenedSessions = new SqliteSessionStore({ cipher });
    expect(await reopenedState.get('state-key')).toEqual(stateValue);
    expect(await reopenedSessions.get(DID)).toEqual(sessionValue);

    await reopenedState.del('state-key');
    await reopenedSessions.del(DID);
    expect(await reopenedState.get('state-key')).toBeUndefined();
    expect(await reopenedSessions.get(DID)).toBeUndefined();
  });

  it('enumerates OAuth session subjects without decrypting session values', async () => {
    const sessions = new SqliteSessionStore({
      cipher: undefined as never,
    });
    getDatabase().prepare('INSERT INTO oauth_session (sub, value) VALUES (?, ?)').run(DID, 'not-read');
    getDatabase().prepare('INSERT INTO oauth_session (sub, value) VALUES (?, ?)').run(
      'did:plc:other-session-owner',
      'also-not-read',
    );

    expect(sessions.keys()).toEqual([DID, 'did:plc:other-session-owner'].sort());
  });

  it('stores OAuth sessions only as authenticated envelopes', async () => {
    const cipher = sessionCipher();
    const sessions = new SqliteSessionStore({ cipher });
    const secret = { ...sessionValue, tokenSet: { access_token: 'access-secret', refresh_token: 'refresh-secret' } } as unknown as NodeSavedSession;
    await sessions.set(DID, secret);
    const row = getDatabase().prepare('SELECT value FROM oauth_session WHERE sub = ?').get(DID) as { value: string };
    expect(row.value).toMatch(/^enc:v1:test1:/);
    expect(row.value).not.toContain('access_token');
    expect(row.value).not.toContain('refresh_token');
    expect(row.value).not.toContain('access-secret');
    expect(await sessions.get(DID)).toEqual(secret);
  });

  it('deletes plaintext and tampered OAuth session rows instead of accepting them', async () => {
    const cipher = sessionCipher();
    const sessions = new SqliteSessionStore({ cipher });
    getDatabase().prepare('INSERT INTO oauth_session (sub, value) VALUES (?, ?)').run(DID, JSON.stringify(sessionValue));
    expect(await sessions.get(DID)).toBeUndefined();
    expect(getDatabase().prepare('SELECT 1 FROM oauth_session WHERE sub = ?').get(DID)).toBeUndefined();

    const envelope = cipher.encrypt(DID, JSON.stringify(sessionValue));
    getDatabase().prepare('INSERT INTO oauth_session (sub, value) VALUES (?, ?)').run(DID, envelope.replace(/.$/, (x) => x === 'A' ? 'B' : 'A'));
    expect(await sessions.get(DID)).toBeUndefined();
  });

  it('deletes an OAuth session whose envelope key id is unavailable', async () => {
    const unavailable = new SessionCipher({
      current: { id: 'missing1', key: randomBytes(32) }, previous: [],
    });
    getDatabase().prepare('INSERT INTO oauth_session (sub, value) VALUES (?, ?)').run(
      DID, unavailable.encrypt(DID, JSON.stringify(sessionValue)),
    );
    const sessions = new SqliteSessionStore({ cipher: sessionCipher() });
    expect(await sessions.get(DID)).toBeUndefined();
    expect(getDatabase().prepare('SELECT 1 FROM oauth_session WHERE sub = ?').get(DID)).toBeUndefined();
  });

  it('re-encrypts a previous-key row with the current key on read', async () => {
    const old = { id: 'old1', key: randomBytes(32) };
    const current = { id: 'new1', key: randomBytes(32) };
    const oldCipher = new SessionCipher({ current: old, previous: [] });
    const envelope = oldCipher.encrypt(DID, JSON.stringify(sessionValue));
    getDatabase().prepare('INSERT INTO oauth_session (sub, value) VALUES (?, ?)').run(DID, envelope);
    const sessions = new SqliteSessionStore({
      cipher: new SessionCipher({ current, previous: [old] }),
    });
    expect(await sessions.get(DID)).toEqual(sessionValue);
    const row = getDatabase().prepare('SELECT value FROM oauth_session WHERE sub = ?').get(DID) as { value: string };
    expect(row.value).toMatch(/^enc:v1:new1:/);
  });

  it('prunes expired OAuth state on insert and rejects expired reads', async () => {
    expect(OAUTH_STATE_TTL_MS).toBe(60 * 60 * 1000);
    let now = 1_000_000;
    const state = new SqliteStateStore({ now: () => now, ttlMs: 1_000 });

    await state.set('a', stateValue);
    expect(await state.get('a')).toEqual(stateValue);

    now += 1_001;
    await state.set('b', stateValue);
    const keys = (
      getDatabase().prepare('SELECT key FROM oauth_state ORDER BY key').all() as { key: string }[]
    ).map((row) => row.key);
    expect(keys).toEqual(['b']);

    now += 1_000;
    expect(await state.get('b')).toBeUndefined();
    expect(getDatabase().prepare('SELECT key FROM oauth_state').all()).toEqual([]);
  });

  it('keeps the in-memory store available for tests', async () => {
    const memory = createMemoryStateStore();
    await memory.set('key', stateValue);
    expect(memory.keys()).toEqual(['key']);
    expect(await memory.get('key')).toEqual(stateValue);
    await memory.del('key');
    expect(await memory.get('key')).toBeUndefined();
  });
});
