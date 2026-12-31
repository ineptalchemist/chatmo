import { describe, expect, it } from 'vitest';
import { LoginRateLimiter } from './login-rate-limit';

describe('login rate limiter', () => {
  it('bounds the number of tracked keys and evicts the least-recently-used buckets', () => {
    let now = 1_000;
    const limiter = new LoginRateLimiter({
      now: () => now,
      windowMs: 600,
      maxPerHandle: 1,
      maxPerIp: 100,
      maxKeys: 4,
    });
    expect(limiter.consume({ ip: '198.51.100.1', handle: 'a.test' }).allowed).toBe(true);
    expect(limiter.consume({ ip: '198.51.100.2', handle: 'b.test' }).allowed).toBe(true);
    // A denied attempt refreshes a.test's recency; it must survive the flood.
    expect(limiter.consume({ ip: '198.51.100.1', handle: 'a.test' }).allowed).toBe(false);
    // Two new buckets push the map over the cap; the untouched b buckets go.
    expect(limiter.consume({ ip: '198.51.100.3', handle: 'c.test' }).allowed).toBe(true);

    // a/c remain blocked; b was evicted, so b is allowed again.
    expect(limiter.consume({ ip: '198.51.100.99', handle: 'a.test' }).allowed).toBe(false);
    expect(limiter.consume({ ip: '198.51.100.3', handle: 'c.test' }).allowed).toBe(false);
    expect(limiter.consume({ ip: '198.51.100.99', handle: 'b.test' }).allowed).toBe(true);
  });

  it('reports a retry delay from the oldest timestamp and recovers after the window', () => {
    let now = 1_000;
    const limiter = new LoginRateLimiter({
      now: () => now,
      windowMs: 600,
      maxPerHandle: 1,
      maxPerIp: 100,
    });
    expect(limiter.consume({ handle: 'x.test' }).allowed).toBe(true);
    now = 1_250;
    const blocked = limiter.consume({ handle: 'x.test' });
    expect(blocked).toEqual({ allowed: false, retryAfterSeconds: 1 });
    now = 1_600;
    expect(limiter.consume({ handle: 'x.test' }).allowed).toBe(true);
  });

  it('uses the minimum timestamp when a backward clock step leaves timestamps out of order', () => {
    let now = 1_000;
    const limiter = new LoginRateLimiter({
      now: () => now,
      windowMs: 1_000,
      maxPerHandle: 2,
      maxPerIp: 100,
    });
    expect(limiter.consume({ handle: 'back.test' }).allowed).toBe(true);
    now = 500;
    expect(limiter.consume({ handle: 'back.test' }).allowed).toBe(true);
    // Timestamps are [1000, 500]; the oldest is 500, leaving 1000ms, not 1500ms.
    expect(limiter.consume({ handle: 'back.test' })).toEqual({
      allowed: false,
      retryAfterSeconds: 1,
    });
  });

  it('does not consume the other bucket when a request is throttled', () => {
    let now = 1_000;
    const limiter = new LoginRateLimiter({
      now: () => now,
      windowMs: 600,
      maxPerHandle: 1,
      maxPerIp: 1,
    });
    expect(limiter.consume({ ip: '198.51.100.1', handle: 'a.test' }).allowed).toBe(true);
    now = 1_100;
    // Blocked by the handle bucket; the fresh IP bucket must not record this try.
    expect(limiter.consume({ ip: '198.51.100.2', handle: 'a.test' }).allowed).toBe(false);
    now = 1_200;
    expect(limiter.consume({ ip: '198.51.100.2', handle: 'b.test' }).allowed).toBe(true);
  });

  it('reports the maximum Retry-After when both buckets are blocked', () => {
    let now = 1_000;
    const limiter = new LoginRateLimiter({
      now: () => now,
      windowMs: 3_000,
      maxPerHandle: 1,
      maxPerIp: 2,
    });
    expect(limiter.consume({ handle: 'h1.test' }).allowed).toBe(true);
    now = 1_500;
    expect(limiter.consume({ ip: '198.51.100.1', handle: 'h2.test' }).allowed).toBe(true);
    now = 1_600;
    expect(limiter.consume({ ip: '198.51.100.1', handle: 'h3.test' }).allowed).toBe(true);
    now = 2_000;
    // Handle h1.test oldest is 1000ms (2000ms left -> 2s); IP oldest is 1500ms
    // (2500ms left -> 3s). The longer delay wins.
    expect(limiter.consume({ ip: '198.51.100.1', handle: 'h1.test' })).toEqual({
      allowed: false,
      retryAfterSeconds: 3,
    });
  });

  it('prunes expired keys at the cap before evicting a live bucket', () => {
    let now = 0;
    const limiter = new LoginRateLimiter({
      now: () => now,
      windowMs: 600,
      maxPerHandle: 1,
      maxPerIp: 100,
      maxKeys: 2,
    });
    expect(limiter.consume({ handle: 'expired.test' }).allowed).toBe(true);
    now = 200;
    expect(limiter.consume({ handle: 'live.test' }).allowed).toBe(true);
    expect((limiter as unknown as { buckets: Map<string, unknown> }).buckets.size).toBe(2);

    // A denied attempt refreshes expired.test's recency while its only
    // timestamp (0) is still inside the 600 ms window, making the soon-to-be
    // expired bucket the most-recently-used one.
    now = 550;
    expect(limiter.consume({ handle: 'expired.test' }).allowed).toBe(false);
    expect((limiter as unknown as { buckets: Map<string, unknown> }).buckets.size).toBe(2);

    // At 700 the cutoff is 100: expired.test's timestamp 0 is expired while
    // live.test's timestamp 200 is still live.
    now = 700;
    expect(limiter.consume({ handle: 'new.test' }).allowed).toBe(true);
    expect((limiter as unknown as { buckets: Map<string, unknown> }).buckets.size).toBe(2);
    // Without pruning, inserting new.test would evict the oldest bucket
    // (live.test), so the live bucket must still block.
    expect(limiter.consume({ handle: 'live.test' }).allowed).toBe(false);
  });

  it('keeps the key map bounded while flooding new keys', () => {
    const now = 1_000;
    const limiter = new LoginRateLimiter({
      now: () => now,
      windowMs: 60_000,
      maxPerHandle: 1,
      maxPerIp: 100,
      maxKeys: 3,
    });
    for (let i = 0; i < 10; i += 1) {
      expect(limiter.consume({ handle: `flood-${i}.test` }).allowed).toBe(true);
    }
    const buckets = (limiter as unknown as { buckets: Map<string, unknown> }).buckets;
    expect(buckets.size).toBe(3);
    // Only the most recent three keys remain; earlier live counters were evicted.
    for (const i of [7, 8, 9]) {
      expect(limiter.consume({ handle: `flood-${i}.test` }).allowed).toBe(false);
    }
    expect(limiter.consume({ handle: 'flood-0.test' }).allowed).toBe(true);
  });
});
