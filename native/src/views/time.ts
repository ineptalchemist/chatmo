// Pure time helpers for the native view models (D38): compact story time-left
// pills (mirrors the web story-cards contract: `3h` / `1h` / `<1h` / `expired`)
// and deterministic relative chat timestamps (`now` / `2m` / `1h` / date).
// No Date.now(): every caller passes an explicit now.
// Tests: native/test/views-*.test.ts.
export type TimeInput = Date | string | number;

export const STORY_URGENT_THRESHOLD_MS = 60 * 60 * 1000;
const HOUR_MS = STORY_URGENT_THRESHOLD_MS;

export interface TimeLeftInfo {
  label: string;
  urgent: boolean;
  expired: boolean;
}

export function toMs(value: TimeInput): number {
  if (value instanceof Date) return value.valueOf();
  if (typeof value === 'number') return value;
  return Date.parse(value);
}

// A story is active while expiresAt parses to a finite timestamp strictly
// after now. Invalid values are inactive rather than an error.
export function isStoryActiveAt(expiresAt: string, now: TimeInput): boolean {
  if (typeof expiresAt !== 'string') return false;
  const expiresMs = Date.parse(expiresAt);
  const nowMs = toMs(now);
  return Number.isFinite(expiresMs) && Number.isFinite(nowMs) && expiresMs > nowMs;
}

export function timeLeftLabel(expiresAt: string, now: TimeInput): TimeLeftInfo {
  const expiresMs = typeof expiresAt === 'string' ? Date.parse(expiresAt) : Number.NaN;
  const nowMs = toMs(now);
  if (!Number.isFinite(expiresMs) || !Number.isFinite(nowMs)) {
    return { label: 'expired', urgent: false, expired: true };
  }
  const remainingMs = expiresMs - nowMs;
  if (remainingMs <= 0) return { label: 'expired', urgent: false, expired: true };
  if (remainingMs < HOUR_MS) return { label: '<1h', urgent: true, expired: false };
  return { label: `${Math.floor(remainingMs / HOUR_MS)}h`, urgent: false, expired: false };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function absoluteTimeLabel(stamp: string): string {
  const ms = Date.parse(stamp);
  if (!Number.isFinite(ms)) return stamp;
  const date = new Date(ms);
  const month = MONTHS[date.getUTCMonth()] ?? '';
  const day = String(date.getUTCDate()).padStart(2, '0');
  const hour = String(date.getUTCHours()).padStart(2, '0');
  const minute = String(date.getUTCMinutes()).padStart(2, '0');
  return `${month} ${day}, ${hour}:${minute}`;
}

// Deterministic relative chat timestamp: `now`, `2m`, `1h`, `2h`, then the
// absolute UTC fallback for a day or more / invalid dates. The absolute
// fallback is computed without Intl so tests are locale-independent.
export function relativeTimeLabel(stamp: string, now: TimeInput): string {
  const createdMs = Date.parse(stamp);
  const nowMs = toMs(now);
  if (!Number.isFinite(createdMs) || !Number.isFinite(nowMs)) return absoluteTimeLabel(stamp);
  const minutes = Math.floor(Math.max(0, nowMs - createdMs) / 60_000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return absoluteTimeLabel(stamp);
}

export function absoluteChatTime(stamp: string): string {
  return absoluteTimeLabel(stamp);
}
