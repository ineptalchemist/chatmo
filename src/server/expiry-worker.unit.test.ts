import { afterEach, describe, expect, it, vi } from 'vitest';
import { startExpiryWorker } from './expiry-worker';

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('expiry worker', () => {
  it('does not overlap slow sweeps', async () => {
    const gate = deferred();
    const cleanup = vi.fn(() => gate.promise);
    const worker = startExpiryWorker({ keys: () => ['one'], cleanup, intervalMs: 0 });
    const first = worker.runOnce();
    await worker.runOnce();
    expect(cleanup).toHaveBeenCalledTimes(1);
    gate.resolve();
    await first;
    worker.stop();
  });

  it('bounds cleanup concurrency at two', async () => {
    const gates = Array.from({ length: 5 }, () => deferred());
    let active = 0;
    let maximum = 0;
    const cleanup = vi.fn(async (did: string) => {
      active += 1;
      maximum = Math.max(maximum, active);
      await gates[Number(did)].promise;
      active -= 1;
    });
    const worker = startExpiryWorker({ keys: () => ['0', '1', '2', '3', '4'], cleanup, intervalMs: 0 });
    const sweep = worker.runOnce();
    await vi.waitFor(() => expect(cleanup).toHaveBeenCalledTimes(2));
    expect(maximum).toBe(2);
    gates[0].resolve();
    gates[1].resolve();
    await vi.waitFor(() => expect(cleanup).toHaveBeenCalledTimes(4));
    gates[2].resolve();
    gates[3].resolve();
    await vi.waitFor(() => expect(cleanup).toHaveBeenCalledTimes(5));
    gates[4].resolve();
    await sweep;
    expect(maximum).toBe(2);
  });

  it('isolates per-DID failures and never logs a DID', async () => {
    const warn = vi.fn();
    const cleanup = vi.fn(async (did: string) => {
      if (did === 'did:plc:secret') throw new Error('token=secret');
    });
    const worker = startExpiryWorker({
      keys: () => ['did:plc:secret', 'did:plc:good'], cleanup, warn, intervalMs: 0,
    });
    await worker.runOnce();
    expect(cleanup).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith('chatmo: expiry sweep skipped an unavailable session');
    expect(JSON.stringify(warn.mock.calls)).not.toContain('did:plc:');
    expect(JSON.stringify(warn.mock.calls)).not.toContain('token=');
  });

  it('does not create an interval when disabled with zero', () => {
    const setIntervalFn = vi.fn();
    const worker = startExpiryWorker({ intervalMs: 0, setIntervalFn: setIntervalFn as never });
    expect(setIntervalFn).not.toHaveBeenCalled();
    worker.stop();
  });

  it('unrefs the interval and stop clears it', () => {
    const unref = vi.fn();
    const timer = { unref } as unknown as NodeJS.Timeout;
    const setIntervalFn = vi.fn(() => timer);
    const clearIntervalFn = vi.fn();
    const worker = startExpiryWorker({
      intervalMs: 1234,
      setIntervalFn: setIntervalFn as never,
      clearIntervalFn: clearIntervalFn as never,
    });
    expect(unref).toHaveBeenCalledTimes(1);
    worker.stop();
    worker.stop();
    expect(clearIntervalFn).toHaveBeenCalledTimes(1);
    expect(clearIntervalFn).toHaveBeenCalledWith(timer);
  });

  it('runs scheduled ticks and ignores a tick while running', async () => {
    vi.useFakeTimers();
    const gate = deferred();
    const cleanup = vi.fn(() => gate.promise);
    const worker = startExpiryWorker({ keys: () => ['one'], cleanup, intervalMs: 10 });
    await vi.advanceTimersByTimeAsync(10);
    await vi.advanceTimersByTimeAsync(10);
    expect(cleanup).toHaveBeenCalledTimes(1);
    gate.resolve();
    await Promise.resolve();
    worker.stop();
  });
});
