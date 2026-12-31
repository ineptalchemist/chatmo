// In-memory sliding-window throttle for POST /login. Buckets are keyed by a
// SHA-256 digest of the client IP and normalized handle, so raw addresses and
// handles are not retained; the map and each bucket are bounded. Single-process
// state is intentional for the one-instance web app; a restart clears budgets.
// At the key cap, least-recently-used buckets (including live counters) are
// evicted to make room, so a distributed flood of new IP/handle keys can reset
// active counters. Production runs behind the Cloudflare named tunnel, which
// supplies CF-Connecting-IP for the per-IP key.
// Tests: login.unit.test.ts and login-rate-limit.unit.test.ts.
import { createHash } from 'node:crypto';

export const LOGIN_RATE_WINDOW_MS = 10 * 60 * 1000;
export const LOGIN_RATE_MAX_PER_IP = 20;
export const LOGIN_RATE_MAX_PER_HANDLE = 10;
export const LOGIN_RATE_MAX_KEYS = 10_000;

export interface LoginRateLimitInput {
  ip?: string | null;
  handle: string;
}

export type LoginRateLimitResult =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number };

export interface LoginRateLimiterOptions {
  now?: () => number;
  windowMs?: number;
  maxPerIp?: number;
  maxPerHandle?: number;
  maxKeys?: number;
}

interface Bucket {
  key: string;
  limit: number;
  timestamps: number[];
}

function digest(kind: 'ip' | 'handle', value: string): string {
  return `${kind}:${createHash('sha256').update(value, 'utf8').digest('hex')}`;
}

export class LoginRateLimiter {
  private readonly now: () => number;
  private readonly windowMs: number;
  private readonly maxPerIp: number;
  private readonly maxPerHandle: number;
  private readonly maxKeys: number;
  private readonly buckets = new Map<string, number[]>();

  constructor(options: LoginRateLimiterOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.windowMs = options.windowMs ?? LOGIN_RATE_WINDOW_MS;
    this.maxPerIp = options.maxPerIp ?? LOGIN_RATE_MAX_PER_IP;
    this.maxPerHandle = options.maxPerHandle ?? LOGIN_RATE_MAX_PER_HANDLE;
    this.maxKeys = options.maxKeys ?? LOGIN_RATE_MAX_KEYS;
  }

  consume(input: LoginRateLimitInput): LoginRateLimitResult {
    const now = this.now();
    const cutoff = now - this.windowMs;
    const normalizedHandle = input.handle.trim().toLowerCase();
    const buckets: Bucket[] = [];
    if (typeof input.ip === 'string' && input.ip.length > 0) {
      buckets.push({ key: digest('ip', input.ip), limit: this.maxPerIp, timestamps: [] });
    }
    if (normalizedHandle.length > 0) {
      buckets.push({ key: digest('handle', normalizedHandle), limit: this.maxPerHandle, timestamps: [] });
    }

    let retryAfterMs = 0;
    for (const bucket of buckets) {
      const live = (this.buckets.get(bucket.key) ?? []).filter((time) => time > cutoff);
      if (live.length === 0) {
        this.buckets.delete(bucket.key);
      } else {
        // Refresh recency so a flood of new keys evicts the least-recently-used
        // bucket, not an actively defended or attacked one.
        this.buckets.delete(bucket.key);
        this.buckets.set(bucket.key, live);
      }
      bucket.timestamps = live;
      if (live.length >= bucket.limit) {
        // Use the minimum timestamp, not live[0]: a backward clock step (NTP)
        // can leave timestamps out of chronological order. Clamp to the window
        // so a future timestamp never advertises longer than one window.
        let oldest = live[0]!;
        for (const time of live) {
          if (time < oldest) oldest = time;
        }
        const remaining = Math.min(this.windowMs, oldest + this.windowMs - now);
        retryAfterMs = Math.max(retryAfterMs, remaining);
      }
    }

    if (retryAfterMs > 0) {
      // Throttled requests return before recording, so neither bucket consumes
      // a timestamp.
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
      };
    }

    // Only record after every bucket has room. Refresh existing buckets and
    // insert new keys after pruning expired entries, then evict the
    // least-recently-used keys if the map is still over the cap.
    if (
      buckets.length > 0 &&
      buckets.some((bucket) => !this.buckets.has(bucket.key))
    ) {
      this.prune(cutoff);
    }
    for (const bucket of buckets) {
      const existing = this.buckets.get(bucket.key) ?? [];
      existing.push(now);
      this.buckets.delete(bucket.key);
      this.buckets.set(bucket.key, existing);
    }
    this.enforceKeyCap();
    return { allowed: true };
  }

  reset(): void {
    this.buckets.clear();
  }

  private prune(cutoff: number): void {
    for (const [key, timestamps] of this.buckets) {
      const live = timestamps.filter((time) => time > cutoff);
      if (live.length === 0) this.buckets.delete(key);
      else this.buckets.set(key, live);
    }
  }

  // New keys have already been preceded by a full prune(cutoff) in consume(),
  // so eviction here only removes least-recently-used live buckets when the
  // cap is still exceeded.
  private enforceKeyCap(): void {
    while (this.buckets.size > this.maxKeys) {
      const oldest = this.buckets.keys().next().value;
      if (oldest === undefined) break;
      this.buckets.delete(oldest);
    }
  }
}

const shared = new LoginRateLimiter();

export function consumeLoginAttempt(input: LoginRateLimitInput): LoginRateLimitResult {
  return shared.consume(input);
}

export function resetLoginRateLimiterForTests(): void {
  shared.reset();
}
