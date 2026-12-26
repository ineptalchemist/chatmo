import { describe, expect, it, vi } from 'vitest';
import { PhotoUrlStore, type PhotoBytes } from '../src/screens/photo-urls';

const PNG: PhotoBytes = {
  bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]),
  mimeType: 'image/png',
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('PhotoUrlStore (object URL lifecycle)', () => {
  it('loads once per repo/cid, creates one object URL and reuses it', async () => {
    const load = vi.fn(async () => PNG);
    const created: string[] = [];
    const revoked: string[] = [];
    const store = new PhotoUrlStore({
      load,
      createObjectUrl: (_bytes, mimeType) => {
        expect(mimeType).toBe('image/png');
        const url = `blob:${created.length + 1}`;
        created.push(url);
        return url;
      },
      revokeObjectUrl: (url) => revoked.push(url),
    });
    const events: string[] = [];
    store.subscribe(() => events.push(store.peek('did:plc:alice', 'cid1').status));

    expect(store.peek('did:plc:alice', 'cid1')).toEqual({ status: 'idle' });
    expect(store.request('did:plc:alice', 'cid1')).toEqual({ status: 'loading' });
    expect(store.request('did:plc:alice', 'cid1')).toEqual({ status: 'loading' });
    await vi.waitFor(() => expect(store.peek('did:plc:alice', 'cid1').status).toBe('ready'));
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith('did:plc:alice', 'cid1', expect.any(AbortSignal));
    expect(store.peek('did:plc:alice', 'cid1')).toEqual({ status: 'ready', url: 'blob:1' });
    expect(created).toEqual(['blob:1']);
    expect(events).toContain('loading');
    expect(events).toContain('ready');
    expect(store.size).toBe(1);

    await store.request('did:plc:alice', 'cid1');
    expect(created).toEqual(['blob:1']);
    store.clear();
    expect(revoked).toEqual(['blob:1']);
    expect(store.peek('did:plc:alice', 'cid1')).toEqual({ status: 'idle' });
    expect(store.size).toBe(0);
  });

  it('records errors, retries, and ignores aborted loads after clear', async () => {
    const first = deferred<PhotoBytes>();
    const second = deferred<PhotoBytes>();
    let call = 0;
    const load = vi.fn(() => {
      call += 1;
      return call === 1 ? first.promise : second.promise;
    });
    const urls: string[] = [];
    const revoked: string[] = [];
    const store = new PhotoUrlStore({
      load,
      createObjectUrl: () => {
        const url = `blob:${urls.length + 1}`;
        urls.push(url);
        return url;
      },
      revokeObjectUrl: (url) => revoked.push(url),
    });

    store.request('did:plc:bob', 'cid2');
    first.reject(new Error('network'));
    await vi.waitFor(() => expect(store.peek('did:plc:bob', 'cid2').status).toBe('error'));
    expect(store.request('did:plc:bob', 'cid2')).toEqual({ status: 'error' });
    expect(load).toHaveBeenCalledTimes(1);

    expect(store.retry('did:plc:bob', 'cid2')).toEqual({ status: 'loading' });
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    second.resolve(PNG);
    await vi.waitFor(() => expect(store.peek('did:plc:bob', 'cid2').status).toBe('ready'));
    expect(store.peek('did:plc:bob', 'cid2').url).toBe('blob:1');

    const pending = deferred<PhotoBytes>();
    let pendingSignal: AbortSignal | undefined;
    const store2 = new PhotoUrlStore({
      load: (_repo, _cid, signal) => {
        pendingSignal = signal;
        return pending.promise;
      },
      createObjectUrl: vi.fn(() => 'blob:should-not-exist'),
    });
    store2.request('did:plc:carol', 'cid3');
    store2.clear();
    expect(pendingSignal?.aborted).toBe(true);
    pending.resolve(PNG);
    await Promise.resolve();
    await Promise.resolve();
    expect(store2.peek('did:plc:carol', 'cid3')).toEqual({ status: 'idle' });
    expect(store2.size).toBe(0);
    expect(revoked).toEqual([]);
  });

  it('retains only active keys and evicts the oldest ready entries past the cap', async () => {
    const revoked: string[] = [];
    let urlSeq = 0;
    const store = new PhotoUrlStore({
      load: async () => PNG,
      createObjectUrl: () => {
        urlSeq += 1;
        return `blob:${urlSeq}`;
      },
      revokeObjectUrl: (url) => revoked.push(url),
      maxEntries: 2,
    });
    store.request('r', '1');
    store.request('r', '2');
    await vi.waitFor(() => expect(store.peek('r', '2').status).toBe('ready'));
    await vi.waitFor(() => expect(store.peek('r', '1').status).toBe('ready'));
    store.request('r', '3');
    await vi.waitFor(() => expect(store.peek('r', '3').status).toBe('ready'));
    expect(store.size).toBe(2);
    expect(revoked).toHaveLength(1);
    expect(store.peek('r', '1').status).toBe('idle');

    store.retain([{ repo: 'r', cid: '3' }]);
    expect(store.size).toBe(1);
    expect(store.peek('r', '3').status).toBe('ready');
    expect(store.peek('r', '2').status).toBe('idle');
    expect(revoked).toHaveLength(2);

    store.dispose();
    expect(store.size).toBe(0);
    expect(revoked).toHaveLength(3);
  });

  it('requires a load function', () => {
    expect(() => new PhotoUrlStore({} as never)).toThrow(TypeError);
  });
});
