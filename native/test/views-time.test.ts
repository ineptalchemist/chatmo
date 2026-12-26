import { describe, expect, it } from 'vitest';
import {
  STORY_URGENT_THRESHOLD_MS,
  isStoryActiveAt,
  relativeTimeLabel,
  timeLeftLabel,
} from '../src/views/time';

const NOW = '2026-12-25T12:00:00.000Z';
const NOW_MS = Date.parse(NOW);
const HOUR = 60 * 60 * 1000;

function at(offsetMs: number): string {
  return new Date(NOW_MS + offsetMs).toISOString();
}

describe('timeLeftLabel (D18 compact story pills)', () => {
  it('returns whole hours rounded down for >= 1h remaining', () => {
    expect(timeLeftLabel(at(3 * HOUR), NOW)).toEqual({ label: '3h', urgent: false, expired: false });
    expect(timeLeftLabel(at(3 * HOUR + 59 * 60 * 1000), NOW)).toEqual({
      label: '3h',
      urgent: false,
      expired: false,
    });
    expect(timeLeftLabel(at(HOUR), NOW)).toEqual({ label: '1h', urgent: false, expired: false });
  });

  it('marks strictly under one hour as urgent <1h', () => {
    expect(timeLeftLabel(at(HOUR - 1), NOW)).toEqual({ label: '<1h', urgent: true, expired: false });
    expect(timeLeftLabel(at(59 * 60 * 1000), NOW)).toEqual({
      label: '<1h',
      urgent: true,
      expired: false,
    });
    expect(timeLeftLabel(at(1), NOW)).toEqual({ label: '<1h', urgent: true, expired: false });
  });

  it('marks now, past and invalid timestamps as expired', () => {
    expect(timeLeftLabel(NOW, NOW)).toEqual({ label: 'expired', urgent: false, expired: true });
    expect(timeLeftLabel(at(-1), NOW)).toEqual({ label: 'expired', urgent: false, expired: true });
    expect(timeLeftLabel('not-a-date', NOW)).toEqual({
      label: 'expired',
      urgent: false,
      expired: true,
    });
    expect(timeLeftLabel(at(HOUR), 'not-a-date')).toEqual({
      label: 'expired',
      urgent: false,
      expired: true,
    });
    expect(STORY_URGENT_THRESHOLD_MS).toBe(HOUR);
  });

  it('accepts Date and number now values with the same result', () => {
    expect(timeLeftLabel(at(3 * HOUR), new Date(NOW)).label).toBe('3h');
    expect(timeLeftLabel(at(3 * HOUR), NOW_MS).label).toBe('3h');
  });
});

describe('isStoryActiveAt', () => {
  it('is true only for a finite expiresAt strictly after now', () => {
    expect(isStoryActiveAt(at(1), NOW)).toBe(true);
    expect(isStoryActiveAt(NOW, NOW)).toBe(false);
    expect(isStoryActiveAt(at(-1), NOW)).toBe(false);
    expect(isStoryActiveAt('nope', NOW)).toBe(false);
    expect(isStoryActiveAt(at(1), 'nope')).toBe(false);
  });
});

describe('relativeTimeLabel (chat timestamps)', () => {
  it('uses now / minutes / hours then the absolute UTC date fallback', () => {
    expect(relativeTimeLabel(at(0), NOW)).toBe('now');
    expect(relativeTimeLabel(at(-20_000), NOW)).toBe('now');
    expect(relativeTimeLabel(at(-5 * 60_000), NOW)).toBe('5m');
    expect(relativeTimeLabel(at(-59 * 60_000), NOW)).toBe('59m');
    expect(relativeTimeLabel(at(-HOUR), NOW)).toBe('1h');
    expect(relativeTimeLabel(at(-23 * HOUR), NOW)).toBe('23h');
    expect(relativeTimeLabel(at(-24 * HOUR), NOW)).toBe('Dec 24, 12:00');
  });

  it('falls back to the stamp for invalid dates and treats future times as now', () => {
    expect(relativeTimeLabel('invalid', NOW)).toBe('invalid');
    expect(relativeTimeLabel(at(5 * 60_000), NOW)).toBe('now');
    expect(relativeTimeLabel(at(0), 'nope')).toBe('Dec 25, 12:00');
  });
});
