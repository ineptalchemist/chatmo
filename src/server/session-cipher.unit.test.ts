import { describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { loadSessionCipherConfig } from './config';
import { SessionCipher, parseSessionKey } from './session-cipher';

const developmentKeyRace = vi.hoisted(() => ({
  afterRandomBytes: null as (() => void) | null,
}));

vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return {
    ...actual,
    randomBytes: vi.fn((size: number) => {
      const result = actual.randomBytes(size);
      developmentKeyRace.afterRandomBytes?.();
      developmentKeyRace.afterRandomBytes = null;
      return result;
    }),
  };
});

const key = (id: string) => ({ id, key: randomBytes(32) });
const encoded = (id: string, material: Buffer) =>
  `${id}:${material.toString('base64url')}`;

describe('OAuth session AEAD', () => {
  it('round-trips with a versioned random-IV envelope', () => {
    const cipher = new SessionCipher({ current: key('k2'), previous: [] });
    const first = cipher.encrypt('did:plc:alice', '{"access_token":"secret"}');
    const second = cipher.encrypt('did:plc:alice', '{"access_token":"secret"}');
    expect(first).toMatch(
      /^enc:v1:k2:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+$/,
    );
    expect(second).not.toBe(first);
    expect(cipher.decrypt('did:plc:alice', first).plaintext).toBe('{"access_token":"secret"}');
  });

  it('rejects wrong keys, tampering, and ciphertext swapped between rows', () => {
    const current = key('k1');
    const cipher = new SessionCipher({ current, previous: [] });
    const envelope = cipher.encrypt('did:plc:alice', 'secret-json');
    const wrong = new SessionCipher({ current: key('k1'), previous: [] });
    expect(() => wrong.decrypt('did:plc:alice', envelope)).toThrow(/authentication/);
    const parts = envelope.split(':');
    const tampered = Buffer.from(parts[5]!, 'base64url');
    tampered[0] ^= 1;
    parts[5] = tampered.toString('base64url');
    expect(() => cipher.decrypt('did:plc:alice', parts.join(':'))).toThrow(/authentication/);
    expect(() => cipher.decrypt('did:plc:bob', envelope)).toThrow(/authentication/);
  });

  it('decrypts previous keys and encrypts with only the current key', () => {
    const old = key('k1');
    const next = key('k2');
    const previousEnvelope = new SessionCipher({ current: old, previous: [] }).encrypt(
      'did:plc:alice',
      'session',
    );
    const rotated = new SessionCipher({ current: next, previous: [old] });
    const decrypted = rotated.decrypt('did:plc:alice', previousEnvelope);
    expect(decrypted).toEqual({ plaintext: 'session', keyId: 'k1' });
    expect(rotated.encrypt('did:plc:alice', 'session')).toMatch(/^enc:v1:k2:/);
  });

  it('rejects malformed key formats and lengths without exposing material', () => {
    const sentinel = 'SENTINEL_KEY_MATERIAL';
    for (const raw of [
      sentinel,
      `bad id:${Buffer.alloc(32).toString('base64url')}`,
      `k:${Buffer.alloc(31).toString('base64url')}`,
    ]) {
      let message = '';
      try {
        parseSessionKey(raw, 'CHATMO_SESSION_KEY');
      } catch (error) {
        message = String(error instanceof Error ? error.message : error);
      }
      expect(message).toMatch(/CHATMO_SESSION_KEY/);
      expect(message).not.toContain(sentinel);
    }
  });

  it('loads current and previous external keys and rejects duplicate ids', () => {
    const first = randomBytes(32);
    const second = randomBytes(32);
    const loaded = loadSessionCipherConfig({
      CHATMO_SESSION_KEY: encoded('k2', first),
      CHATMO_SESSION_PREVIOUS_KEYS: encoded('k1', second),
    }, 'unused', false)!;
    expect(loaded.current.key).toEqual(first);
    expect(loaded.previous[0]!.key).toEqual(second);
    expect(() => loadSessionCipherConfig({
      CHATMO_SESSION_KEY: encoded('same', first),
      CHATMO_SESSION_PREVIOUS_KEYS: encoded('same', second),
    }, 'unused', false)).toThrow(/unique/);
  });

  it('uses the winning key when another process creates it during generation', () => {
    const dir = mkdtempSync(join(tmpdir(), 'chatmo-session-key-race-'));
    const path = join(dir, '.dev-keys', 'session-key.json');
    const winningKey = Buffer.alloc(32, 9);
    try {
      developmentKeyRace.afterRandomBytes = () => {
        mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
        writeFileSync(
          path,
          JSON.stringify({ key: encoded('winner', winningKey) }),
          { flag: 'wx', mode: 0o600 },
        );
      };

      const loaded = loadSessionCipherConfig({}, path, true)!;

      expect(loaded.current.id).toBe('winner');
      expect(loaded.current.key).toEqual(winningKey);
      expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({
        key: encoded('winner', winningKey),
      });
    } finally {
      developmentKeyRace.afterRandomBytes = null;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('persists and reuses a generated development key at mode 0600', () => {
    const dir = mkdtempSync(join(tmpdir(), 'chatmo-session-key-'));
    const path = join(dir, '.dev-keys', 'session-key.json');
    try {
      const first = loadSessionCipherConfig({}, path, true)!;
      const second = loadSessionCipherConfig({}, path, true)!;
      expect(first.current.id).toBe(second.current.id);
      expect(first.current.key).toEqual(second.current.key);
      const persisted = readFileSync(path, 'utf8');
      expect(persisted).not.toContain('access_token');
      expect(statSync(path).mode & 0o777).toBe(0o600);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fails closed in production when the current key is missing', () => {
    expect(() => loadSessionCipherConfig({}, 'missing-dev-key', false)).toThrow(/CHATMO_SESSION_KEY.*required/);
  });
});
