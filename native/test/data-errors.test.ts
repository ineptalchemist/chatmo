import { describe, expect, it, vi } from 'vitest';
import {
  DataLayerError,
  RequestTimeoutError,
  classifyFailure,
  errorSummary,
  fetchWithTimeout,
  isDefinitiveDenial,
  isRetryableFailure,
  isScopeOrAuth,
  isTransient,
  withRetry,
  type RetryEvent,
} from '../src/data/errors';
import type { FetchLike } from '../src/handle-resolver';

function errorWith(fields: Record<string, unknown>, message = 'failure'): Error {
  const error = new Error(message);
  Object.assign(error, fields);
  return error;
}

describe('failure classification (D38)', () => {
  it('classifies definitive denials', () => {
    for (const error of [
      errorWith({ status: 403, error: 'Forbidden' }),
      errorWith({ status: 404 }),
      errorWith({ error: 'SpaceNotFound' }),
      errorWith({ error: 'RepoNotFound' }),
      errorWith({ error: 'RecordNotFound', status: 400 }),
    ]) {
      expect(classifyFailure(error).kind).toBe('definitive-denial');
      expect(isDefinitiveDenial(error)).toBe(true);
      expect(isRetryableFailure(error)).toBe(false);
    }
  });

  it('classifies auth/scope failures separately', () => {
    for (const error of [
      errorWith({ status: 401 }),
      errorWith({ error: 'AuthenticationRequired' }),
      errorWith({ error: 'InsufficientScope' }),
      errorWith({ message: 'missing required scope: space:read' }),
      errorWith({ message: 'token has been revoked' }),
    ]) {
      expect(classifyFailure(error).kind).toBe('scope-or-auth');
      expect(isScopeOrAuth(error)).toBe(true);
      expect(isDefinitiveDenial(error)).toBe(false);
      expect(isRetryableFailure(error)).toBe(false);
    }
  });

  it('classifies transient failures and makes them retryable', () => {
    for (const error of [
      errorWith({ status: 503 }),
      errorWith({ status: 429 }),
      errorWith({ message: 'fetch failed: ECONNRESET' }),
      new TypeError('fetch failed'),
      new RequestTimeoutError(),
      Object.assign(new Error('timed out'), { name: 'TimeoutError' }),
    ]) {
      expect(classifyFailure(error).kind).toBe('transient');
      expect(isTransient(error)).toBe(true);
      expect(isRetryableFailure(error)).toBe(true);
    }
    const aborted = Object.assign(new Error('Aborted'), { name: 'AbortError' });
    expect(classifyFailure(aborted)).toEqual({ kind: 'transient', code: 'Aborted' });
    expect(isRetryableFailure(aborted)).toBe(false);
  });

  it('keeps unknown failures unknown and DataLayerError preserves its kind', () => {
    expect(classifyFailure(new Error('something odd'))).toEqual({ kind: 'unknown', code: '' });
    const denial = new DataLayerError('definitive-denial', 'Nope', 'Denied', { status: 403 });
    expect(classifyFailure(denial)).toEqual({ kind: 'definitive-denial', code: 'Nope', status: 403 });
    expect(isScopeOrAuth(denial)).toBe(false);
  });

  it('safe summaries never include messages, URLs, tokens or bodies', () => {
    const secret = 'https://pds.example/xrpc?token=secret-token response-body=leak';
    const summary = errorSummary(new Error(secret));
    expect(JSON.stringify(summary)).not.toContain('secret-token');
    expect(JSON.stringify(summary)).not.toContain('pds.example');
    expect(JSON.stringify(summary)).not.toContain('response-body');
    expect(summary).toEqual({ name: 'Error', kind: 'unknown', code: '' });
    expect(errorSummary(errorWith({ status: 403 }))).toEqual({
      name: 'Error',
      kind: 'definitive-denial',
      code: '',
      status: 403,
    });
  });
});

describe('fetchWithTimeout', () => {
  it('passes an AbortSignal and returns the response', async () => {
    const calls: Array<{ url: string; signal?: AbortSignal }> = [];
    const fetchFn: FetchLike = async (input, init) => {
      calls.push({ url: String(input), signal: init?.signal as AbortSignal });
      return new Response('ok');
    };
    const response = await fetchWithTimeout(fetchFn, 'https://example.test/data', {}, { timeoutMs: 1000 });
    expect(await response.text()).toBe('ok');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('aborts a hanging request with a transient timeout error', async () => {
    const fetchFn: FetchLike = (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const error = new Error('aborted');
          error.name = 'AbortError';
          reject(error);
        });
      });
    const started = Date.now();
    await expect(
      fetchWithTimeout(fetchFn, 'https://example.test/slow', {}, { timeoutMs: 10 }),
    ).rejects.toBeInstanceOf(RequestTimeoutError);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('propagates a caller abort without turning it into a timeout', async () => {
    const controller = new AbortController();
    const fetchFn: FetchLike = (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const error = new Error('cancelled by caller');
          error.name = 'AbortError';
          reject(error);
        });
      });
    const promise = fetchWithTimeout(
      fetchFn,
      'https://example.test/slow',
      {},
      { timeoutMs: 5000, signal: controller.signal },
    );
    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('withRetry', () => {
  it('retries transient failures with bounded exponential backoff', async () => {
    const delays: number[] = [];
    const events: RetryEvent[] = [];
    const fn = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(errorWith({ status: 503 }))
      .mockRejectedValueOnce(errorWith({ message: 'fetch failed: ECONNRESET' }))
      .mockResolvedValueOnce('ok');
    const result = await withRetry(fn, {
      maxAttempts: 5,
      baseDelayMs: 100,
      maxDelayMs: 150,
      sleep: async (ms) => {
        delays.push(ms);
      },
      onRetry: (event) => events.push(event),
    });
    expect(result).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(3);
    expect(delays).toEqual([100, 150]);
    expect(events.map((e) => e.kind)).toEqual(['transient', 'transient']);
    expect(JSON.stringify(events)).not.toContain('fetch failed');
  });

  it('does not retry definitive denials or auth failures', async () => {
    for (const error of [errorWith({ status: 403 }), errorWith({ status: 401 })]) {
      const fn = vi.fn(async () => {
        throw error;
      });
      await expect(withRetry(fn, { maxAttempts: 4, sleep: async () => {} })).rejects.toBe(error);
      expect(fn).toHaveBeenCalledTimes(1);
    }
  });

  it('stops at maxAttempts and clamps the attempt bound', async () => {
    const fn = vi.fn(async () => {
      throw errorWith({ status: 503 });
    });
    await expect(
      withRetry(fn, { maxAttempts: 2, baseDelayMs: 1, sleep: async () => {} }),
    ).rejects.toMatchObject({ status: 503 });
    expect(fn).toHaveBeenCalledTimes(2);

    const many = vi.fn(async () => {
      throw errorWith({ status: 503 });
    });
    await expect(
      withRetry(many, { maxAttempts: 99, baseDelayMs: 0, sleep: async () => {} }),
    ).rejects.toBeTruthy();
    expect(many).toHaveBeenCalledTimes(5);
  });

  it('respects an aborted signal', async () => {
    const controller = new AbortController();
    controller.abort();
    const fn = vi.fn(async () => 'never');
    await expect(withRetry(fn, { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(fn).not.toHaveBeenCalled();
  });
});
