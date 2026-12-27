import { afterEach, describe, expect, it, vi } from 'vitest';
import { MUTATION_HEADERS, mutationJson, submitMutation } from './mutation-client';

afterEach(() => vi.useRealTimers());

describe('submitMutation', () => {
  it('uses mutation JSON headers and reports validated success', async () => {
    const calls: string[] = [];
    const payload = { kind: 'ok' };
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.headers).toEqual(MUTATION_HEADERS);
      expect(init?.credentials).toBe('same-origin');
      return new Response(JSON.stringify(payload), { status: 201 });
    });

    const response = await submitMutation({
      action: '/mutation', body: new FormData(), timeoutMs: 1000,
      fallbackError: 'failed', validate: (value): value is { kind: 'ok' } =>
        Boolean(value && typeof value === 'object' && (value as { kind?: string }).kind === 'ok'),
      pending: () => calls.push('pending'),
      success: () => calls.push('success'),
      finally: () => calls.push('finally'),
      fetcher,
    });

    expect(response.result).toEqual(payload);
    expect(calls).toEqual(['pending', 'success', 'finally']);
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('rolls back and throws the server message on invalid responses', async () => {
    const rollback = vi.fn();
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ message: 'nope' }), { status: 400 }));
    await expect(submitMutation({
      action: '/mutation', body: 'x', timeoutMs: 1000, fallbackError: 'failed',
      validate: (_value): _value is never => true, rollback, fetcher,
    })).rejects.toThrow('nope');
    expect(rollback).toHaveBeenCalledWith(expect.objectContaining({ message: 'nope' }));
  });

  it('falls back safely when the response is not JSON', async () => {
    const rollback = vi.fn();
    const fetcher = vi.fn(async () => new Response('<html>', { status: 500 }));
    await expect(submitMutation({
      action: '/mutation', body: 'x', timeoutMs: 1000, fallbackError: 'fixed failure',
      validate: (_value): _value is never => false, rollback, fetcher,
    })).rejects.toThrow('fixed failure');
    expect(rollback).toHaveBeenCalledWith(expect.objectContaining({ message: 'fixed failure' }));
  });

  it('parses JSON and extracts string messages', async () => {
    await expect(mutationJson(new Response('{"value":1,"message":"bad"}'))).resolves.toEqual({
      payload: { value: 1, message: 'bad' }, message: 'bad',
    });
  });
});
