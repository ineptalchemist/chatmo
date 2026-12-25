import type {
  InternalStateData,
  Session,
  SessionStore,
  StateStore,
  TokenSet,
} from '@atproto/oauth-client';
import { joseDpopKeyCodec, type DpopKeyCodec } from './runtime';
import { SecretStoreError, type SecretStore } from './secret-store';

/**
 * OAuth secrets persisted only through the native AES-GCM secret store:
 *   - oauth.pending_states  (state -> IS + PKCE verifier + DPoP key)
 *   - oauth.session.<sub>   (session JSON/tokens + DPoP key)
 *   - oauth.active_sub      (last signed-in DID pointer)
 *   - oauth.client_metadata_url (non-secret config needed to rebuild the client)
 *
 * Non-secret caches (DID docs, handle cache, server metadata, DPoP nonce) stay
 * in memory and are never persisted by this module.
 */

export const PENDING_STATES_KEY = 'oauth.pending_states';
export const ACTIVE_SUB_KEY = 'oauth.active_sub';
export const SESSION_KEY_PREFIX = 'oauth.session.';
export const METADATA_URL_KEY = 'oauth.client_metadata_url';
export const DEFAULT_PENDING_TTL_MS = 10 * 60_000;

export interface OAuthSecureStoresOptions {
  secretStore: SecretStore;
  keyCodec?: DpopKeyCodec;
  pendingTtlMs?: number;
  now?: () => number;
}

type PendingRecord = {
  v: 1;
  iss: string;
  authMethod: Session['authMethod'];
  verifier: string;
  appState?: string;
  dpopKey: string;
  createdAt: number;
};

type PendingBlob = {
  v: 1;
  states: Record<string, PendingRecord>;
};

type StoredSessionRecord = {
  v: 1;
  dpopKey: string;
  authMethod: Session['authMethod'];
  tokenSet: TokenSet;
};

export class OAuthSecureStores {
  readonly secretStore: SecretStore;
  private readonly keyCodec: DpopKeyCodec;
  private readonly pendingTtlMs: number;
  private readonly now: () => number;
  readonly stateStore: StateStore;
  readonly sessionStore: SessionStore;

  constructor(options: OAuthSecureStoresOptions) {
    this.secretStore = options.secretStore;
    this.keyCodec = options.keyCodec ?? joseDpopKeyCodec;
    this.pendingTtlMs = options.pendingTtlMs ?? DEFAULT_PENDING_TTL_MS;
    this.now = options.now ?? (() => Date.now());
    this.stateStore = this.createStateStore();
    this.sessionStore = this.createSessionStore();
  }

  /**
   * Read the active DID (if any). Corrupt or unreadable markers are removed and
   * treated as signed out.
   */
  async getActiveSub(): Promise<string | null> {
    const raw = await this.readRaw(ACTIVE_SUB_KEY);
    if (raw == null) return null;
    const sub = raw.trim();
    if (!/^did:(plc|web):[A-Za-z0-9._:%-]+$/.test(sub)) {
      await this.safeRemove(ACTIVE_SUB_KEY);
      return null;
    }
    return sub;
  }

  async clearActiveSub(): Promise<void> {
    await this.safeRemove(ACTIVE_SUB_KEY);
  }

  async forgetSession(sub: string): Promise<void> {
    await this.safeRemove(sessionKey(sub));
    const active = await this.getActiveSub();
    if (active === sub) {
      await this.safeRemove(ACTIVE_SUB_KEY);
    }
  }

  /** Wipe every secret entry (sessions, pending state, DPoP keys, config). */
  async clearAll(): Promise<void> {
    await this.secretStore.clear();
  }

  /** Store a non-secret metadata URL so cold-start restore can rebuild the client. */
  async saveMetadataUrl(metadataUrl: string): Promise<void> {
    await this.secretStore.set(METADATA_URL_KEY, metadataUrl);
  }

  async readMetadataUrl(): Promise<string | null> {
    const raw = await this.readRaw(METADATA_URL_KEY);
    if (raw == null) return null;
    try {
      const url = new URL(raw.trim());
      if (url.protocol !== 'https:') {
        await this.safeRemove(METADATA_URL_KEY);
        return null;
      }
      return url.href;
    } catch {
      await this.safeRemove(METADATA_URL_KEY);
      return null;
    }
  }

  private createStateStore(): StateStore {
    return {
      get: async (state, options) => {
        options?.signal?.throwIfAborted();
        const loaded = await this.readPendingBlob();
        if (!loaded) return undefined;
        const { blob, pruned } = loaded;
        const record = blob.states[state];
        if (!record) {
          if (pruned) await this.writePendingBlob(blob);
          return undefined;
        }
        try {
          const dpopKey = await this.keyCodec.deserialize(record.dpopKey);
          if (pruned) await this.writePendingBlob(blob);
          const value: InternalStateData = {
            iss: record.iss,
            dpopKey,
            authMethod: record.authMethod,
            verifier: record.verifier,
            ...(typeof record.appState === 'string' ? { appState: record.appState } : {}),
          };
          return value;
        } catch {
          delete blob.states[state];
          await this.writePendingBlob(blob);
          return undefined;
        }
      },
      set: async (state, value) => {
        if (typeof state !== 'string' || state.length === 0 || state.length > 4096) {
          throw new TypeError('Invalid OAuth state key');
        }
        const loaded = await this.readPendingBlob();
        const states = loaded?.blob.states ?? {};
        const record: PendingRecord = {
          v: 1,
          iss: value.iss,
          authMethod: value.authMethod,
          verifier: value.verifier,
          dpopKey: this.keyCodec.serialize(value.dpopKey),
          createdAt: this.now(),
          ...(typeof value.appState === 'string' ? { appState: value.appState } : {}),
        };
        states[state] = record;
        // Must throw on storage failure so the caller never opens the browser
        // without durable pending state.
        await this.writePendingBlob({ v: 1, states });
      },
      del: async (state) => {
        const loaded = await this.readPendingBlob();
        if (!loaded) return;
        const { blob, pruned } = loaded;
        if (blob.states[state]) {
          delete blob.states[state];
          await this.writePendingBlob(blob);
        } else if (pruned) {
          await this.writePendingBlob(blob);
        }
      },
    };
  }

  private createSessionStore(): SessionStore {
    return {
      get: async (sub, options) => {
        options?.signal?.throwIfAborted();
        if (!isDidLike(sub)) {
          await this.clearActiveIf(sub);
          return undefined;
        }
        const raw = await this.readRaw(sessionKey(sub));
        if (raw == null) {
          await this.clearActiveIf(sub);
          return undefined;
        }
        const record = parseSessionRecord(raw);
        if (!record) {
          await this.forgetSession(sub);
          return undefined;
        }
        try {
          const dpopKey = await this.keyCodec.deserialize(record.dpopKey);
          return {
            dpopKey,
            authMethod: record.authMethod,
            tokenSet: record.tokenSet,
          };
        } catch {
          await this.forgetSession(sub);
          return undefined;
        }
      },
      set: async (sub, session) => {
        if (!isDidLike(sub) || session.tokenSet.sub !== sub) {
          throw new TypeError('Session subject mismatch');
        }
        const record: StoredSessionRecord = {
          v: 1,
          dpopKey: this.keyCodec.serialize(session.dpopKey),
          authMethod: session.authMethod,
          tokenSet: session.tokenSet,
        };
        // Write the session before pointing the active marker at it.
        await this.secretStore.set(sessionKey(sub), JSON.stringify(record));
        await this.secretStore.set(ACTIVE_SUB_KEY, sub);
      },
      del: async (sub) => {
        await this.forgetSession(sub);
      },
    };
  }

  private isExpired(record: PendingRecord): boolean {
    return this.now() - record.createdAt >= this.pendingTtlMs;
  }

  private async readPendingBlob(): Promise<{ blob: PendingBlob; pruned: boolean } | null> {
    const raw = await this.readRaw(PENDING_STATES_KEY);
    if (raw == null) return null;
    const parsed = parsePendingBlob(raw, this.pendingTtlMs, this.now());
    if (!parsed) {
      await this.safeRemove(PENDING_STATES_KEY);
      return null;
    }
    return parsed;
  }

  private async writePendingBlob(blob: PendingBlob): Promise<void> {
    await this.secretStore.set(PENDING_STATES_KEY, JSON.stringify(blob));
  }

  /**
   * Read a secret; a missing entry is null. Device/decrypt errors fail closed
   * (the unreadable entry is removed and treated as absent), never falling back
   * to plaintext storage.
   */
  private async readRaw(key: string): Promise<string | null> {
    try {
      return await this.secretStore.get(key);
    } catch (err) {
      if (err instanceof SecretStoreError || err instanceof Error) {
        await this.safeRemove(key);
        return null;
      }
      throw err;
    }
  }

  private async safeRemove(key: string): Promise<void> {
    try {
      await this.secretStore.remove(key);
    } catch {
      // Best effort cleanup; the value is already unusable.
    }
  }

  private async clearActiveIf(sub: string): Promise<void> {
    const active = await this.getActiveSub();
    if (active === sub) {
      await this.safeRemove(ACTIVE_SUB_KEY);
    }
  }
}

export function sessionKey(sub: string): string {
  return `${SESSION_KEY_PREFIX}${sub}`;
}

function isDidLike(value: unknown): value is string {
  return typeof value === 'string' && /^did:(plc|web):[A-Za-z0-9._:%-]+$/.test(value);
}

function parsePendingBlob(
  raw: string,
  ttlMs: number,
  now: number,
): { blob: PendingBlob; pruned: boolean } | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed.v !== 1 || !isRecord(parsed.states)) return null;
  const states: Record<string, PendingRecord> = {};
  let pruned = false;
  for (const [state, value] of Object.entries(parsed.states)) {
    if (!isRecord(value)) {
      pruned = true;
      continue;
    }
    if (value.v !== 1) {
      pruned = true;
      continue;
    }
    if (
      typeof value.iss !== 'string' ||
      typeof value.verifier !== 'string' ||
      typeof value.dpopKey !== 'string' ||
      value.dpopKey.length === 0 ||
      typeof value.createdAt !== 'number' ||
      !Number.isFinite(value.createdAt) ||
      !isAuthMethod(value.authMethod) ||
      (value.appState !== undefined && typeof value.appState !== 'string')
    ) {
      pruned = true;
      continue;
    }
    if (now - value.createdAt >= ttlMs) {
      pruned = true;
      continue;
    }
    states[state] = {
      v: 1,
      iss: value.iss,
      authMethod: value.authMethod,
      verifier: value.verifier,
      dpopKey: value.dpopKey,
      createdAt: value.createdAt,
      ...(typeof value.appState === 'string' ? { appState: value.appState } : {}),
    };
  }
  return { blob: { v: 1, states }, pruned };
}

function parseSessionRecord(raw: string): StoredSessionRecord | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed.v !== 1) return null;
  if (typeof parsed.dpopKey !== 'string' || parsed.dpopKey.length === 0) return null;
  if (!isAuthMethod(parsed.authMethod)) return null;
  if (!isTokenSet(parsed.tokenSet)) return null;
  return {
    v: 1,
    dpopKey: parsed.dpopKey,
    authMethod: parsed.authMethod,
    tokenSet: parsed.tokenSet,
  };
}

function isAuthMethod(value: unknown): value is Session['authMethod'] {
  if (!isRecord(value) || typeof value.method !== 'string') return false;
  if (value.method === 'none') return true;
  return value.method === 'private_key_jwt' && typeof value.kid === 'string';
}

function isTokenSet(value: unknown): value is TokenSet {
  if (!isRecord(value)) return false;
  if (
    typeof value.iss !== 'string' ||
    typeof value.sub !== 'string' ||
    typeof value.aud !== 'string' ||
    typeof value.scope !== 'string' ||
    typeof value.access_token !== 'string' ||
    value.access_token.length === 0
  ) {
    return false;
  }
  if (value.token_type !== 'DPoP') return false;
  if (value.refresh_token !== undefined && typeof value.refresh_token !== 'string') return false;
  if (value.expires_at !== undefined && typeof value.expires_at !== 'string') return false;
  return true;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
