import { describe, expect, it } from 'vitest';
import {
  NativeSecretStore,
  SecretStoreError,
  createNativeSecretStore,
  type SecretStoreBridge,
} from '../src/secret-store';

function fakeBridge(map: Map<string, string>, options: { fail?: string } = {}): SecretStoreBridge {
  return {
    async get({ key }) {
      if (options.fail === 'get') throw new Error('bridge failure');
      return { value: map.has(key) ? (map.get(key) as string) : null };
    },
    async set({ key, value }) {
      if (options.fail === 'set') throw new Error('bridge failure');
      map.set(key, value);
    },
    async remove({ key }) {
      if (options.fail === 'remove') throw new Error('bridge failure');
      map.delete(key);
    },
    async clear() {
      if (options.fail === 'clear') throw new Error('bridge failure');
      map.clear();
    },
  };
}

describe('NativeSecretStore wrapper', () => {
  it('round-trips string values through the injected bridge', async () => {
    const map = new Map<string, string>();
    const store = createNativeSecretStore(fakeBridge(map));
    expect(await store.get('a')).toBeNull();
    await store.set('a', 'secret-value');
    expect(await store.get('a')).toBe('secret-value');
    await store.set('a', 'second-value');
    expect(await store.get('a')).toBe('second-value');
    await store.remove('a');
    expect(await store.get('a')).toBeNull();
  });

  it('clears all values via the bridge', async () => {
    const map = new Map<string, string>([
      ['a', '1'],
      ['b', '2'],
    ]);
    const store = new NativeSecretStore(fakeBridge(map));
    await store.clear();
    expect(map.size).toBe(0);
  });

  it('fails closed on every bridge failure and preserves the operation code', async () => {
    const map = new Map<string, string>();
    for (const op of ['get', 'set', 'remove', 'clear'] as const) {
      const store = new NativeSecretStore(fakeBridge(map, { fail: op }));
      let caught: unknown;
      try {
        if (op === 'get') await store.get('k');
        else if (op === 'set') await store.set('k', 'v');
        else if (op === 'remove') await store.remove('k');
        else await store.clear();
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(SecretStoreError);
      expect((caught as SecretStoreError).operation).toBe(op);
      expect((caught as SecretStoreError).code).toBe('secret_store_unavailable');
      // No plaintext fallback side effect.
      expect(map.size).toBe(0);
    }
  });

  it('rejects malformed bridge values and invalid keys', async () => {
    const map = new Map<string, string>();
    const invalidBridge: SecretStoreBridge = {
      ...fakeBridge(map),
      async get() {
        return { value: 42 as unknown as string };
      },
    };
    await expect(new NativeSecretStore(invalidBridge).get('k')).rejects.toBeInstanceOf(
      SecretStoreError,
    );
    await expect(new NativeSecretStore(fakeBridge(map)).set('', 'v')).rejects.toBeInstanceOf(
      SecretStoreError,
    );
    await expect(
      new NativeSecretStore(fakeBridge(map)).set('x'.repeat(257), 'v'),
    ).rejects.toBeInstanceOf(SecretStoreError);
  });
});
