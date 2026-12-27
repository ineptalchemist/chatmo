// AES-256-GCM envelopes for persisted OAuth sessions. Server-only.
// Tests: session-cipher.unit.test.ts, session.unit.test.ts.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const PREFIX = 'enc';
const VERSION = 'v1';
const KEY_ID = /^[A-Za-z0-9_-]{1,32}$/;
const B64URL = /^[A-Za-z0-9_-]+$/;

export interface SessionKey {
  id: string;
  key: Buffer;
}

export interface SessionCipherConfig {
  current: SessionKey;
  previous: SessionKey[];
}

export class SessionCipher {
  readonly #current: SessionKey;
  readonly #keys = new Map<string, Buffer>();

  constructor(config: SessionCipherConfig) {
    this.#current = config.current;
    const entries = [config.current, ...config.previous];
    for (const entry of entries) {
      validateKey(entry.id, entry.key);
      if (this.#keys.has(entry.id)) throw new Error(`duplicate session key id: ${entry.id}`);
      this.#keys.set(entry.id, entry.key);
    }
  }

  encrypt(rowKey: string, plaintext: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.#current.key, iv);
    cipher.setAAD(Buffer.from(aad(rowKey), 'utf8'));
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [
      PREFIX,
      VERSION,
      this.#current.id,
      iv.toString('base64url'),
      tag.toString('base64url'),
      ciphertext.toString('base64url'),
    ].join(':');
  }

  decrypt(rowKey: string, envelope: string): { plaintext: string; keyId: string } {
    const parts = envelope.split(':');
    if (
      parts.length !== 6 ||
      parts[0] !== PREFIX ||
      parts[1] !== VERSION ||
      !KEY_ID.test(parts[2]!) ||
      !parts[3] || !B64URL.test(parts[3]) ||
      !parts[4] || !B64URL.test(parts[4]) ||
      !parts[5] || !B64URL.test(parts[5])
    ) {
      throw new Error('OAuth session value is not a valid encrypted envelope.');
    }
    const keyId = parts[2]!;
    const key = this.#keys.get(keyId);
    if (!key) throw new Error(`OAuth session encryption key id is unavailable (${keyId}).`);

    let iv: Buffer;
    let tag: Buffer;
    let ciphertext: Buffer;
    try {
      iv = decodeBase64Url(parts[3]!);
      tag = decodeBase64Url(parts[4]!);
      ciphertext = decodeBase64Url(parts[5]!);
    } catch {
      throw new Error('OAuth session value is not a valid encrypted envelope.');
    }
    if (iv.length !== 12 || tag.length !== 16 || ciphertext.length === 0) {
      throw new Error('OAuth session value is not a valid encrypted envelope.');
    }
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAAD(Buffer.from(aad(rowKey), 'utf8'));
      decipher.setAuthTag(tag);
      const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
      return { plaintext, keyId };
    } catch {
      throw new Error('OAuth session encrypted value failed authentication.');
    }
  }

  isCurrentKey(keyId: string): boolean {
    return keyId === this.#current.id;
  }
}

function aad(rowKey: string): string {
  if (!rowKey) throw new Error('OAuth session row key is empty.');
  return `oauth_session:${rowKey}`;
}

function decodeBase64Url(raw: string): Buffer {
  const decoded = Buffer.from(raw, 'base64url');
  if (decoded.toString('base64url') !== raw) throw new Error('invalid base64url');
  return decoded;
}

export function decodeSessionKey(raw: string, source: string): Buffer {
  if (!/^[A-Za-z0-9+/_=-]+$/.test(raw)) {
    throw new Error(`${source} must contain a base64 or base64url 32-byte key (value not shown).`);
  }
  let key: Buffer;
  try {
    key = Buffer.from(raw, 'base64url');
    const canonical = raw.includes('+') || raw.includes('/') || raw.includes('=')
      ? key.toString('base64')
      : key.toString('base64url');
    if (canonical !== raw) throw new Error('non-canonical base64');
  } catch {
    throw new Error(`${source} must contain a valid base64 or base64url key (value not shown).`);
  }
  if (key.length !== 32) {
    throw new Error(`${source} must decode to exactly 32 bytes (value not shown).`);
  }
  return key;
}

export function parseSessionKey(raw: string, source: string): SessionKey {
  const colon = raw.indexOf(':');
  if (colon <= 0 || colon === raw.length - 1) {
    throw new Error(`${source} must use <keyId>:<base64-or-base64url-32-byte-key> (value not shown).`);
  }
  const id = raw.slice(0, colon);
  if (!KEY_ID.test(id)) {
    throw new Error(`${source} key id must match [A-Za-z0-9_-]{1,32} (value not shown).`);
  }
  const key = decodeSessionKey(raw.slice(colon + 1), source);
  return { id, key };
}

export function parsePreviousSessionKeys(
  raw: string | undefined,
  source: string,
): SessionKey[] {
  if (!raw?.trim()) return [];
  return raw
    .split(',')
    .map((entry, index) => parseSessionKey(entry.trim(), `${source} entry ${index + 1}`));
}

function validateKey(id: string, key: Buffer): void {
  if (!KEY_ID.test(id) || key.length !== 32) {
    throw new Error('Invalid OAuth session encryption key configuration.');
  }
}
