import { registerPlugin } from '@capacitor/core';

/**
 * Native plugin bridge contract. The Kotlin side encrypts every value with
 * AES-256-GCM under a non-exportable Android Keystore key.
 */
export interface SecretStoreBridge {
  get(options: { key: string }): Promise<{ value: string | null }>;
  set(options: { key: string; value: string }): Promise<void>;
  remove(options: { key: string }): Promise<void>;
  clear(): Promise<void>;
}

export interface SecretStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
  clear(): Promise<void>;
}

export type SecretStoreOperation = 'get' | 'set' | 'remove' | 'clear';

/**
 * Raised whenever the native store fails or is unavailable. Callers must treat
 * this as a hard failure: there is no plaintext / WebView-storage fallback.
 */
export class SecretStoreError extends Error {
  readonly operation: SecretStoreOperation;
  readonly code: string;

  constructor(operation: SecretStoreOperation, message: string) {
    super(message);
    this.name = 'SecretStoreError';
    this.operation = operation;
    this.code = 'secret_store_unavailable';
  }
}

const PLUGIN_NAME = 'ChatmoSecretStore';

function registerNativeBridge(): SecretStoreBridge {
  return registerPlugin<SecretStoreBridge>(PLUGIN_NAME);
}

export class NativeSecretStore implements SecretStore {
  private readonly bridge: SecretStoreBridge;

  constructor(bridge?: SecretStoreBridge) {
    this.bridge = bridge ?? registerNativeBridge();
  }

  async get(key: string): Promise<string | null> {
    assertKey(key);
    try {
      const result = await this.bridge.get({ key });
      if (result == null || typeof result.value === 'undefined') {
        return null;
      }
      if (result.value === null) {
        return null;
      }
      if (typeof result.value !== 'string') {
        throw new SecretStoreError('get', 'Secret store returned an invalid value');
      }
      return result.value;
    } catch (err) {
      if (err instanceof SecretStoreError) throw err;
      throw new SecretStoreError('get', 'Secret store read failed');
    }
  }

  async set(key: string, value: string): Promise<void> {
    assertKey(key);
    if (typeof value !== 'string') {
      throw new SecretStoreError('set', 'Secret store value must be a string');
    }
    try {
      await this.bridge.set({ key, value });
    } catch (err) {
      if (err instanceof SecretStoreError) throw err;
      throw new SecretStoreError('set', 'Secret store write failed');
    }
  }

  async remove(key: string): Promise<void> {
    assertKey(key);
    try {
      await this.bridge.remove({ key });
    } catch (err) {
      if (err instanceof SecretStoreError) throw err;
      throw new SecretStoreError('remove', 'Secret store delete failed');
    }
  }

  async clear(): Promise<void> {
    try {
      await this.bridge.clear();
    } catch (err) {
      if (err instanceof SecretStoreError) throw err;
      throw new SecretStoreError('clear', 'Secret store clear failed');
    }
  }
}

function assertKey(key: string): void {
  if (typeof key !== 'string' || key.length === 0 || key.length > 256) {
    throw new SecretStoreError('get', 'Invalid secret key');
  }
}

export function createNativeSecretStore(bridge?: SecretStoreBridge): SecretStore {
  return new NativeSecretStore(bridge);
}
