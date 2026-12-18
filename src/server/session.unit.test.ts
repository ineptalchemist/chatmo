import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NodeSavedSession, NodeSavedState } from '@atproto/oauth-client-node';
import { closeDatabase, databaseFile, getDatabase } from './db';
import {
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

const sessionValue = {
  dpopJwk: { kty: 'EC' },
  authMethod: 'oauth',
  tokenSet: { sub: DID, iss: 'https://pds.test', aud: 'https://yapchat.test' },
} as unknown as NodeSavedSession;

let root: string;
let dataDir: string;
let previousDataDir: string | undefined;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'yapchat-session-test-'));
  dataDir = join(root, 'data');
  previousDataDir = process.env.YAPCHAT_DATA_DIR;
  process.env.YAPCHAT_DATA_DIR = dataDir;
  closeDatabase();
});

afterEach(() => {
  closeDatabase();
  if (previousDataDir === undefined) delete process.env.YAPCHAT_DATA_DIR;
  else process.env.YAPCHAT_DATA_DIR = previousDataDir;
  rmSync(root, { recursive: true, force: true });
});

describe('app sessions', () => {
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

  it('enforces expiry and removes the expired row', async () => {
    let now = 1_700_000_000_000;
    const store = createAppSessionStore({ now: () => now });
    const { sid } = await store.create(DID);

    now += SESSION_TTL_MS - 1;
    expect(await store.resolve(sid)).toBe(DID);
    now += 1;
    expect(await store.resolve(sid)).toBeNull();
    expect(
      getDatabase().prepare('SELECT 1 FROM app_session WHERE id_hash = ?').get(hashSid(sid)),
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
    const previousData = process.env.YAPCHAT_DATA;
    delete process.env.YAPCHAT_DATA;
    try {
      const store = createAppSessionStore();
      const { sid } = await store.create(DID);
      const { resolveViewer } = await import('./space-view');
      expect(await resolveViewer(sid)).toBeNull();
      expect(await store.resolve(sid)).toBeNull();
    } finally {
      if (previousData !== undefined) process.env.YAPCHAT_DATA = previousData;
    }
  });
});

describe('SQLite OAuth stores', () => {
  it('round-trips state and session values and persists across reopen', async () => {
    const state = new SqliteStateStore();
    const sessions = new SqliteSessionStore();

    await state.set('state-key', stateValue);
    await sessions.set(DID, sessionValue);
    expect(await state.get('state-key')).toEqual(stateValue);
    expect(await sessions.get(DID)).toEqual(sessionValue);
    closeDatabase();

    const reopenedState = new SqliteStateStore();
    const reopenedSessions = new SqliteSessionStore();
    expect(await reopenedState.get('state-key')).toEqual(stateValue);
    expect(await reopenedSessions.get(DID)).toEqual(sessionValue);

    await reopenedState.del('state-key');
    await reopenedSessions.del(DID);
    expect(await reopenedState.get('state-key')).toBeUndefined();
    expect(await reopenedSessions.get(DID)).toBeUndefined();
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
