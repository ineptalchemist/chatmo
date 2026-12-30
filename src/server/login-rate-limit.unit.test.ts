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
});
