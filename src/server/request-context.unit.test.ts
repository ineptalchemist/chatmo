import { describe, expect, it } from 'vitest';
import { invalidateRequest, memoizeRequest, runWithRequestContext } from './request-context';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('request-context', () => {
  it('dedupes within one request and bypasses caching outside a request context', async () => {
    const scope = {};
    let outside = 0;
    expect(await memoizeRequest(scope, 'did:plc:alice', 'k', async () => ++outside)).toBe(1);
    expect(await memoizeRequest(scope, 'did:plc:alice', 'k', async () => ++outside)).toBe(2);

    let calls = 0;
    const gate = deferred<string>();
    await runWithRequestContext(async () => {
      const p1 = memoizeRequest(scope, 'did:plc:alice', 'k', () => (++calls, gate.promise));
      const p2 = memoizeRequest(scope, 'did:plc:alice', 'k', async () => (++calls, 'dup'));
      gate.resolve('shared');
      expect(await Promise.all([p1, p2])).toEqual(['shared', 'shared']);
      expect(await memoizeRequest(scope, 'did:plc:alice', 'k', async () => (++calls, 'seq'))).toBe('shared');
      expect(calls).toBe(1);
    });
  });

  it('isolates separate requests and scopes while reusing Astro locals across rewrite', async () => {
    const scope = {};
    let n = 0;
    const [a, b] = await Promise.all([
      runWithRequestContext(() => memoizeRequest(scope, 'did:plc:alice', 'oauth', async () => ++n)),
      runWithRequestContext(() => memoizeRequest(scope, 'did:plc:alice', 'oauth', async () => ++n)),
    ]);
    expect([a, b]).toEqual([1, 2]);

    const locals1 = {};
    const locals2 = {};
    let localsCalls = 0;
    await runWithRequestContext(async () => {
      expect(await memoizeRequest(scope, 'did:plc:alice', 'sid', async () => ++localsCalls)).toBe(1);
      await runWithRequestContext(async () => {
        expect(await memoizeRequest(scope, 'did:plc:alice', 'sid', async () => ++localsCalls)).toBe(1);
      }, locals1);
    }, locals1);
    await runWithRequestContext(async () => {
      expect(await memoizeRequest(scope, 'did:plc:alice', 'sid', async () => ++localsCalls)).toBe(2);
    }, locals2);
    expect(localsCalls).toBe(2);
  });

  it('isolates memos across viewer DIDs and scope objects in one request', async () => {
    const scopeA = {};
    const scopeB = {};
    await runWithRequestContext(async () => {
      expect(await memoizeRequest(scopeA, 'did:plc:alice', 'm', async () => 'a')).toBe('a');
      expect(await memoizeRequest(scopeA, 'did:plc:bob', 'm', async () => 'b')).toBe('b');
      expect(await memoizeRequest(scopeB, 'did:plc:alice', 'm', async () => 'b2')).toBe('b2');
    });
  });

  it('shares concurrent rejections, clears on failure, and blocks stale in-flight settles/rejections after invalidation', async () => {
    const scope = {};
    const alice = 'did:plc:alice';

    await runWithRequestContext(async () => {
      let attempts = 0;
      const failGate = deferred<string>();
      const r1 = memoizeRequest(scope, alice, 'roster', () => (++attempts, failGate.promise));
      const r2 = memoizeRequest(scope, alice, 'roster', async () => (++attempts, 'dup'));
      failGate.reject(new Error('transient'));
      await expect(r1).rejects.toThrow('transient');
      await expect(r2).rejects.toThrow('transient');
      expect(attempts).toBe(1);
      expect(await memoizeRequest(scope, alice, 'roster', async () => (++attempts, 'ok'))).toBe('ok');
      expect(attempts).toBe(2);

      const staleResolve = deferred<string>();
      const pre1 = memoizeRequest(scope, alice, 'half', () => staleResolve.promise);
      invalidateRequest(({ scope: s, viewer, key }) => s === scope && viewer === alice && key === 'half');
      expect(await memoizeRequest(scope, alice, 'half', async () => 'post-1')).toBe('post-1');
      staleResolve.resolve('pre-stale');
      expect(await pre1).toBe('pre-stale');
      expect(await memoizeRequest(scope, alice, 'half', async () => 'overwrite')).toBe('post-1');

      const staleReject = deferred<string>();
      const pre2 = memoizeRequest(scope, alice, 'half2', () => staleReject.promise);
      invalidateRequest(({ scope: s, viewer, key }) => s === scope && viewer === alice && key === 'half2');
      let postCalls = 0;
      expect(await memoizeRequest(scope, alice, 'half2', async () => (++postCalls, 'post-2'))).toBe('post-2');
      staleReject.reject(new Error('stale-boom'));
      await expect(pre2).rejects.toThrow('stale-boom');
      expect(await memoizeRequest(scope, alice, 'half2', async () => (++postCalls, 'recompute'))).toBe('post-2');
      expect(postCalls).toBe(1);
    });
  });
});
