import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  deleteExpiredStories,
  isExpiredStory,
  type ExpirableStoryEntry,
} from './story-cleanup';
import { fakeSpaceView } from './fake-space';

const viewer = 'did:plc:viewer1234567890abcdefghij';
const other = 'did:plc:other1234567890abcdefghijk';

function entry(
  rkey: string,
  expiresAt: unknown,
  repo: string = viewer,
): ExpirableStoryEntry {
  return { repo, rkey, expiresAt };
}

const now = '2026-12-18T12:00:00.000Z';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('isExpiredStory', () => {
  it('treats expiry at or before now as expired', () => {
    expect(isExpiredStory('2026-12-18T11:59:59.999Z', now)).toBe(true);
    expect(isExpiredStory('2026-12-18T12:00:00.000Z', now)).toBe(true);
    expect(isExpiredStory('2026-12-18T12:00:00.001Z', now)).toBe(false);
    expect(isExpiredStory('2026-12-19T12:00:00.000Z', now)).toBe(false);
  });

  it('compares instants across datetime offsets', () => {
    expect(isExpiredStory('2026-12-18T14:00:00+02:00', now)).toBe(true); // 12:00Z
    expect(isExpiredStory('2026-12-18T14:00:01+02:00', now)).toBe(false); // 12:00:01Z
  });

  it('never treats missing, empty or unparseable expiry as expired', () => {
    expect(isExpiredStory(undefined, now)).toBe(false);
    expect(isExpiredStory(null, now)).toBe(false);
    expect(isExpiredStory('', now)).toBe(false);
    expect(isExpiredStory('   ', now)).toBe(false);
    expect(isExpiredStory('not-a-date', now)).toBe(false);
    expect(isExpiredStory(1797582380, now)).toBe(false);
    expect(isExpiredStory({}, now)).toBe(false);
  });

  it('rejects an unparseable now rather than guessing', () => {
    expect(isExpiredStory('2026-12-18T11:00:00.000Z', 'not-a-date')).toBe(false);
  });

  it('accepts a numeric now and defaults to the current time', () => {
    const expires = Date.parse('2026-12-18T12:00:00.000Z');
    expect(isExpiredStory('2026-12-18T12:00:00.000Z', expires)).toBe(true);
    expect(isExpiredStory('2026-12-18T12:00:00.000Z', expires - 1)).toBe(false);

    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-18T12:00:00.000Z'));
    expect(isExpiredStory('2026-12-18T11:00:00.000Z')).toBe(true);
    expect(isExpiredStory('2026-12-18T13:00:00.000Z')).toBe(false);
  });
});

describe('deleteExpiredStories', () => {
  it('deletes only expired stories in the viewer repo', async () => {
    const deleteRecord = vi.fn();
    const entries = [
      entry('own-expired', '2026-12-18T11:00:00.000Z'),
      entry('own-exactly-now', '2026-12-18T12:00:00.000Z'),
      entry('own-active', '2026-12-18T13:00:00.000Z'),
      entry('own-unparseable', 'not-a-date'),
      entry('own-missing', undefined),
      entry('other-expired', '2026-12-17T12:00:00.000Z', other),
      entry('other-active', '2027-01-01T00:00:00.000Z', other),
    ];

    const result = await deleteExpiredStories({
      entries,
      viewerDid: viewer,
      now,
      deleteRecord,
    });

    expect(result).toEqual({ deleted: 2, failed: 0, errors: [] });
    expect(deleteRecord.mock.calls.map(([arg]) => arg)).toEqual([
      { repo: viewer, rkey: 'own-expired', expiresAt: '2026-12-18T11:00:00.000Z' },
      { repo: viewer, rkey: 'own-exactly-now', expiresAt: '2026-12-18T12:00:00.000Z' },
    ]);
    // The input entries are not mutated.
    expect(entries.map((e) => e.rkey)).toEqual([
      'own-expired',
      'own-exactly-now',
      'own-active',
      'own-unparseable',
      'own-missing',
      'other-expired',
      'other-active',
    ]);
  });

  it('does nothing when there are no eligible entries', async () => {
    const deleteRecord = vi.fn();
    const result = await deleteExpiredStories({
      entries: [
        entry('active', '2027-01-01T00:00:00.000Z'),
        entry('other-expired', '2020-01-01T00:00:00.000Z', other),
        entry('bad-expiry', 'never'),
      ],
      viewerDid: viewer,
      now,
      deleteRecord,
    });
    expect(result).toEqual({ deleted: 0, failed: 0, errors: [] });
    expect(deleteRecord).not.toHaveBeenCalled();

    const empty = await deleteExpiredStories({
      entries: [],
      viewerDid: viewer,
      now,
      deleteRecord,
    });
    expect(empty).toEqual({ deleted: 0, failed: 0, errors: [] });
    expect(deleteRecord).not.toHaveBeenCalled();
  });

  it('continues after a delete failure and reports it without throwing', async () => {
    const deletedRkeys: string[] = [];
    const warn = vi.fn();
    const deleteRecord = vi.fn(async ({ rkey }: { rkey: string }) => {
      if (rkey === 'fails') throw new Error('permission denied');
      deletedRkeys.push(rkey);
    });

    const result = await deleteExpiredStories({
      entries: [
        entry('first', '2026-12-18T10:00:00.000Z'),
        entry('fails', '2026-12-18T10:30:00.000Z'),
        entry('last', '2026-12-18T11:00:00.000Z'),
      ],
      viewerDid: viewer,
      now,
      deleteRecord,
      warn,
    });

    expect(deletedRkeys).toEqual(['first', 'last']);
    expect(deleteRecord).toHaveBeenCalledTimes(3);
    expect(result).toEqual({
      deleted: 2,
      failed: 1,
      errors: [{ repo: viewer, rkey: 'fails', message: 'permission denied' }],
    });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain(`fails`);
    expect(warn.mock.calls[0]?.[0]).toContain('permission denied');
  });


  it('bounds concurrent deletes while isolating failures and preserving result order', async () => {
    let active = 0;
    let maxActive = 0;
    const releases = new Map<string, () => void>();
    const deleteRecord = vi.fn(async ({ rkey }: { rkey: string }) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise<void>((resolve) => releases.set(rkey, resolve));
      active -= 1;
      if (rkey === 'fails') throw new Error('permission denied');
    });
    const entries = ['one', 'two', 'fails', 'four', 'five'].map((rkey) =>
      entry(rkey, '2026-12-18T10:00:00.000Z'),
    );
    const pending = deleteExpiredStories({
      entries,
      viewerDid: viewer,
      now,
      deleteRecord,
      warn: vi.fn(),
      concurrency: 2,
    });
    await vi.waitFor(() => expect(deleteRecord).toHaveBeenCalledTimes(2));
    releases.get('two')?.();
    releases.get('one')?.();
    await vi.waitFor(() => expect(deleteRecord).toHaveBeenCalledTimes(4));
    releases.get('four')?.();
    releases.get('fails')?.();
    await vi.waitFor(() => expect(deleteRecord).toHaveBeenCalledTimes(5));
    releases.get('five')?.();

    await expect(pending).resolves.toEqual({
      deleted: 4,
      failed: 1,
      errors: [{ repo: viewer, rkey: 'fails', message: 'permission denied' }],
    });
    expect(maxActive).toBe(2);
  });

  it('accepts a synchronous delete callback and defaults now to the clock', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(now));
    const deleteRecord = vi.fn(() => undefined);

    const result = await deleteExpiredStories({
      entries: [
        entry('past', '2026-12-18T11:00:00.000Z'),
        entry('future', '2026-12-18T13:00:00.000Z'),
      ],
      viewerDid: viewer,
      deleteRecord,
    });

    expect(result).toEqual({ deleted: 1, failed: 0, errors: [] });
    expect(deleteRecord).toHaveBeenCalledWith({
      repo: viewer,
      rkey: 'past',
      expiresAt: '2026-12-18T11:00:00.000Z',
    });
  });
});

describe('fake SpaceView story cleanup', () => {
  const alice = 'did:plc:k72mqx4v5tz2b3n7w6r4yf2a';
  const bob = 'did:plc:p4n7w3x2q6z5v4b3m2k7r6yf';
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  it('deletes expired own stories on read, leaves other repos and fixtures alone', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(now));

    const aliceWritten = await fakeSpaceView.createStory(alice, png, 'image/png', 'alice soon');
    const bobWritten = await fakeSpaceView.createStory(bob, png, 'image/png', 'bob soon');
    const aliceRkey = aliceWritten.uri.split('/').pop()!;
    const bobRkey = bobWritten.uri.split('/').pop()!;

    // Active before expiry and both are listed.
    expect((await fakeSpaceView.listStories(alice)).items.some((s) => s.rkey === aliceRkey)).toBe(
      true,
    );
    expect((await fakeSpaceView.listStories(bob)).items.some((s) => s.rkey === bobRkey)).toBe(true);

    // Advance past 24h: expired stories are hidden for everyone.
    vi.setSystemTime(new Date('2026-12-19T12:00:01.000Z'));
    const aliceList = await fakeSpaceView.listStories(alice);
    expect(aliceList.items.some((s) => s.rkey === aliceRkey)).toBe(false);
    expect(aliceList.items.some((s) => s.rkey === bobRkey)).toBe(false);
    // Fixture stories load relative to the process clock; the fake December
    // date is before their expiry, so they remain active here.
    expect(aliceList.items.map((s) => s.rkey)).toEqual(
      expect.arrayContaining(['3lbc8a1s2d3f', '3lbc8b4g5h6j']),
    );

    // Alice's expired story was deleted; Bob's was only hidden (not owned by alice).
    vi.setSystemTime(new Date(now));
    expect((await fakeSpaceView.listStories(alice)).items.some((s) => s.rkey === aliceRkey)).toBe(
      false,
    );
    expect((await fakeSpaceView.listStories(bob)).items.some((s) => s.rkey === bobRkey)).toBe(true);

    // Bob's own read after expiry deletes his story too.
    vi.setSystemTime(new Date('2026-12-19T12:00:01.000Z'));
    const bobList = await fakeSpaceView.listStories(bob);
    expect(bobList.items.some((s) => s.rkey === bobRkey)).toBe(false);
    expect(bobList.items.some((s) => s.rkey === '3lbc8b4g5h6j')).toBe(true);
  });
});
