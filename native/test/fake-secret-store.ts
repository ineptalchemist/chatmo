import { SecretStoreError, type SecretStore } from '../src/secret-store';

/**
 * In-memory secret store backed by a Map that can be shared between instances
 * to simulate a process force-stop and relaunch.
 */
export class FakeSecretStore implements SecretStore {
  readonly failGet = new Set<string>();
  readonly failSet = new Set<string>();
  readonly failRemove = new Set<string>();
  failClear = false;
  readonly operations: string[] = [];

  constructor(private readonly map: Map<string, string>) {}

  async get(key: string): Promise<string | null> {
    this.operations.push(`get:${key}`);
    if (this.failGet.has(key)) {
      throw new SecretStoreError('get', 'Secret store read failed');
    }
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }

  async set(key: string, value: string): Promise<void> {
    this.operations.push(`set:${key}`);
    if (this.failSet.has(key)) {
      throw new SecretStoreError('set', 'Secret store write failed');
    }
    this.map.set(key, value);
  }

  async remove(key: string): Promise<void> {
    this.operations.push(`remove:${key}`);
    if (this.failRemove.has(key)) {
      throw new SecretStoreError('remove', 'Secret store delete failed');
    }
    this.map.delete(key);
  }

  async clear(): Promise<void> {
    this.operations.push('clear');
    if (this.failClear) {
      throw new SecretStoreError('clear', 'Secret store clear failed');
    }
    this.map.clear();
  }
}
