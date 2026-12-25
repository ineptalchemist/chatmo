import { JoseKey } from '@atproto/jwk-jose';
import type { Key, RuntimeImplementation } from '@atproto/oauth-client';

/**
 * Serializes a DPoP key into the value persisted inside the encrypted secret
 * store. This is the seam for a future hardware-bound Keystore signer: that
 * implementation would return a Key subclass whose `createJwt` delegates to
 * the native bridge, and the codec would persist only its key reference instead
 * of private JWK material.
 */
export interface DpopKeyCodec {
  serialize(key: Key): string;
  deserialize(serialized: string): Promise<Key>;
}

export const joseDpopKeyCodec: DpopKeyCodec = {
  serialize(key: Key): string {
    if (!key.isPrivate) {
      throw new Error('DPoP key must include private key material');
    }
    return JSON.stringify(key.jwk);
  },
  async deserialize(serialized: string): Promise<Key> {
    if (typeof serialized !== 'string' || serialized.length === 0) {
      throw new Error('Empty DPoP key record');
    }
    const key = await JoseKey.fromJWK(serialized);
    if (!key.isPrivate) {
      throw new Error('Stored DPoP key is not a private key');
    }
    return key;
  },
};

export interface RuntimeImplementationOptions {
  /** Injectable key factory; defaults to a JS-generated P-256 JoseKey. */
  createKey?: (algs: string[]) => Promise<Key>;
  getRandomValues?: (length: number) => Uint8Array;
  digest?: RuntimeImplementation['digest'];
  requestLock?: RuntimeImplementation['requestLock'];
}

export function createRuntimeImplementation(
  options: RuntimeImplementationOptions = {},
): RuntimeImplementation {
  const createKey = options.createKey ?? (async (algs: string[]) => JoseKey.generate(algs));
  const getRandomValues =
    options.getRandomValues ??
    ((length: number) => globalThis.crypto.getRandomValues(new Uint8Array(length)));
  const digest =
    options.digest ??
    (async (data, { name }) => {
      const webAlg = name === 'sha256' ? 'SHA-256' : name === 'sha384' ? 'SHA-384' : 'SHA-512';
      const result = await globalThis.crypto.subtle.digest(webAlg, data as BufferSource);
      return new Uint8Array(result);
    });
  const locks = (globalThis.navigator as (Navigator & { locks?: LockManager }) | undefined)?.locks;
  const requestLock: RuntimeImplementation['requestLock'] =
    options.requestLock ??
    (locks
      ? ((name, fn) => locks.request(name, { mode: 'exclusive' }, async () => await fn())) as RuntimeImplementation['requestLock']
      : undefined);

  return {
    createKey,
    getRandomValues,
    digest,
    ...(requestLock ? { requestLock } : {}),
  };
}
