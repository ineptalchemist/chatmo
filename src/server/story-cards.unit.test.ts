import { describe, expect, it } from 'vitest';
import {
  STORY_URGENT_THRESHOLD_MS,
  avatarToneFor,
  groupStoryCards,
  isStoryActive,
  storyCardAnchorId,
  storyInitial,
  timeLeftLabel,
} from './story-cards';
import type { StoryItem } from './space-view';

const NOW = '2026-12-21T18:00:00.000Z';
const HOUR = 60 * 60 * 1000;

const image = {
  cid: 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku',
  mimeType: 'image/png',
  size: 11054,
};

function story(
  repo: string,
  rkey: string,
  createdAt: string,
  expiresAt: string,
  text = `${repo}/${rkey}`,
): StoryItem {
  return {
    repo,
    rkey,
    text,
    image: { ...image },
    createdAt,
    expiresAt,
    cid: 'bafkreistorycid',
    uri: `at:space/${repo}/com.yapchat.community/self/${repo}/com.yapchat.story/${rkey}`,
  };
}

function at(offsetMs: number): string {
  return new Date(Date.parse(NOW) + offsetMs).toISOString();
}

describe('groupStoryCards', () => {
  it('returns no cards for empty inputs', () => {
    expect(groupStoryCards({ own: [], mutuals: [] }, NOW)).toEqual({
      cards: [],
      activeMutualCount: 0,
    });
  });

  it('ignores expired records at and before the expiry boundary', () => {
    const feed = {
      own: [],
      mutuals: [
        story('did:plc:a', 'expired', '2026-12-21T10:00:00.000Z', at(-1)),
        story('did:plc:a', 'exactly-now', '2026-12-21T10:00:00.000Z', NOW),
        story('did:plc:a', 'active', '2026-12-21T10:00:00.000Z', at(1)),
      ],
    };

    const result = groupStoryCards(feed, NOW);
    expect(result.cards.map((c) => c.story.rkey)).toEqual(['active']);
    expect(result.activeMutualCount).toBe(1);
  });

  it('groups multiple active stories per person, newest active first', () => {
    const feed = {
      own: [],
      mutuals: [
        story('did:plc:maya', 'old', '2026-12-21T16:00:00.000Z', at(3 * HOUR)),
        story('did:plc:maya', 'newest', '2026-12-21T17:30:00.000Z', at(2 * HOUR)),
        story('did:plc:maya', 'expired-newest', '2026-12-21T17:50:00.000Z', at(-1)),
        story('did:plc:maya', 'middle', '2026-12-21T17:00:00.000Z', at(4 * HOUR)),
      ],
    };

    const result = groupStoryCards(feed, NOW);
    expect(result.cards).toHaveLength(1);
    expect(result.cards[0]?.repo).toBe('did:plc:maya');
    expect(result.cards[0]?.own).toBe(false);
    expect(result.cards[0]?.story.rkey).toBe('newest');
    expect(result.cards[0]?.stories.map((s) => s.rkey)).toEqual(['newest', 'middle', 'old']);
    // A person with several active stories is still one mutual.
    expect(result.activeMutualCount).toBe(1);
  });

  it('puts own active story cards first even when a mutual is newer', () => {
    const feed = {
      own: [story('did:plc:you', 'own', '2026-12-21T15:00:00.000Z', at(3 * HOUR))],
      mutuals: [
        story('did:plc:maya', 'maya', '2026-12-21T17:30:00.000Z', at(3 * HOUR)),
        story('did:plc:theo', 'theo', '2026-12-21T16:30:00.000Z', at(3 * HOUR)),
      ],
    };

    const result = groupStoryCards(feed, NOW);
    expect(result.cards.map((c) => `${c.own ? 'own' : 'mutual'}:${c.repo}`)).toEqual([
      'own:did:plc:you',
      'mutual:did:plc:maya',
      'mutual:did:plc:theo',
    ]);
    expect(result.activeMutualCount).toBe(2);
  });

  it('drops expired own stories and emits no own placeholder card', () => {
    const feed = {
      own: [story('did:plc:you', 'old-own', '2026-12-21T10:00:00.000Z', NOW)],
      mutuals: [story('did:plc:maya', 'maya', '2026-12-21T17:00:00.000Z', at(HOUR))],
    };

    const result = groupStoryCards(feed, NOW);
    expect(result.cards.map((c) => c.repo)).toEqual(['did:plc:maya']);
    expect(result.cards.some((c) => c.own)).toBe(false);
    expect(result.activeMutualCount).toBe(1);
  });

  it('orders mutual cards by newest active story, with deterministic ties', () => {
    const feed = {
      own: [],
      mutuals: [
        story('did:plc:ines', 'ines', '2026-12-21T16:10:00.000Z', at(2 * HOUR)),
        story('did:plc:theo', 'theo-1', '2026-12-21T17:00:00.000Z', at(2 * HOUR)),
        story('did:plc:maya', 'maya', '2026-12-21T17:00:00.000Z', at(2 * HOUR)),
        story('did:plc:theo', 'theo-2', '2026-12-21T16:30:00.000Z', at(4 * HOUR)),
        story('did:plc:zoe', 'zoe', '2026-12-21T17:30:00.000Z', at(2 * HOUR)),
      ],
    };

    const result = groupStoryCards(feed, NOW);
    // zoe newest, then maya before theo (same 17:00 createdAt, repo tie-break),
    // then ines; theo's representative is theo-1, not theo-2.
    expect(result.cards.map((c) => c.repo)).toEqual([
      'did:plc:zoe',
      'did:plc:maya',
      'did:plc:theo',
      'did:plc:ines',
    ]);
    expect(result.cards.find((c) => c.repo === 'did:plc:theo')?.story.rkey).toBe('theo-1');
    expect(result.activeMutualCount).toBe(4);
  });

  it('counts only mutuals with at least one active story and excludes own', () => {
    const feed = {
      own: [
        story('did:plc:you', 'own-1', '2026-12-21T15:00:00.000Z', at(HOUR)),
        story('did:plc:you', 'own-2', '2026-12-21T15:10:00.000Z', at(2 * HOUR)),
      ],
      mutuals: [
        story('did:plc:maya', 'maya', '2026-12-21T17:00:00.000Z', at(HOUR)),
        story('did:plc:theo', 'theo-expired', '2026-12-21T10:00:00.000Z', at(-1)),
        // Defensive: a viewer repo accidentally present in mutuals is not counted.
        story('did:plc:you', 'dup-own', '2026-12-21T17:30:00.000Z', at(2 * HOUR)),
      ],
    };

    const result = groupStoryCards(feed, NOW);
    expect(result.cards.filter((c) => c.own)).toHaveLength(1);
    expect(result.cards[0]?.stories.map((s) => s.rkey)).toEqual(['own-2', 'own-1']);
    expect(result.cards.map((c) => c.repo)).toEqual(['did:plc:you', 'did:plc:maya']);
    expect(result.activeMutualCount).toBe(1);
  });

  it('excludes viewerDid from the mutual feed and count when provided', () => {
    const feed = {
      own: [],
      mutuals: [
        story('did:plc:you', 'own', '2026-12-21T17:00:00.000Z', at(HOUR)),
        story('did:plc:maya', 'maya', '2026-12-21T17:00:00.000Z', at(2 * HOUR)),
      ],
    };

    const result = groupStoryCards(feed, NOW, { viewerDid: 'did:plc:you' });
    expect(result.cards.map((c) => c.repo)).toEqual(['did:plc:maya']);
    expect(result.activeMutualCount).toBe(1);
  });

  it('handles invalid timestamps safely', () => {
    const feed = {
      own: [story('did:plc:you', 'bad-own', 'nope', 'not-a-date')],
      mutuals: [
        story('did:plc:maya', 'bad-expiry', '2026-12-21T17:00:00.000Z', 'not-a-date'),
        story('did:plc:theo', 'bad-created', 'not-a-date', at(2 * HOUR)),
        story('did:plc:ines', 'good', '2026-12-21T16:00:00.000Z', at(2 * HOUR)),
      ],
    };

    const result = groupStoryCards(feed, NOW);
    expect(result.cards.map((c) => c.story.rkey)).toEqual(['good', 'bad-created']);
    expect(result.activeMutualCount).toBe(2);
    // Invalid now treats everything as inactive rather than throwing.
    expect(groupStoryCards(feed, 'not-a-date').cards).toEqual([]);
  });

  it('accepts Date and numeric now values and does not mutate inputs', () => {
    const feed = {
      own: [],
      mutuals: [
        story('did:plc:maya', 'a', '2026-12-21T17:00:00.000Z', at(HOUR)),
        story('did:plc:maya', 'b', '2026-12-21T16:00:00.000Z', at(2 * HOUR)),
      ],
    };
    const beforeOwn: unknown[] = [];
    const beforeMutuals = feed.mutuals.map((s) => s.rkey);

    const fromDate = groupStoryCards(feed, new Date(NOW));
    const fromNumber = groupStoryCards(feed, Date.parse(NOW));
    expect(fromDate.cards[0]?.stories.map((s) => s.rkey)).toEqual(['a', 'b']);
    expect(fromNumber.cards[0]?.stories.map((s) => s.rkey)).toEqual(['a', 'b']);
    expect(feed.own).toEqual(beforeOwn);
    expect(feed.mutuals.map((s) => s.rkey)).toEqual(beforeMutuals);
  });
});

describe('isStoryActive', () => {
  it('is strictly after now and false on invalid input', () => {
    expect(isStoryActive({ expiresAt: NOW }, NOW)).toBe(false);
    expect(isStoryActive({ expiresAt: at(1) }, NOW)).toBe(true);
    expect(isStoryActive({ expiresAt: at(-1) }, NOW)).toBe(false);
    expect(isStoryActive({ expiresAt: 'bad' }, NOW)).toBe(false);
    expect(isStoryActive(null, NOW)).toBe(false);
  });
});

describe('timeLeftLabel', () => {
  it('formats whole hours rounded down', () => {
    expect(timeLeftLabel(at(3 * HOUR), NOW)).toEqual({
      label: '3h left',
      urgent: false,
      expired: false,
    });
    expect(timeLeftLabel(at(5 * HOUR), NOW)).toEqual({
      label: '5h left',
      urgent: false,
      expired: false,
    });
    expect(timeLeftLabel(at(3 * HOUR + 59 * 60 * 1000), NOW)).toEqual({
      label: '3h left',
      urgent: false,
      expired: false,
    });
    expect(timeLeftLabel(at(2 * HOUR + 59 * 60 * 1000), NOW)).toEqual({
      label: '2h left',
      urgent: false,
      expired: false,
    });
  });

  it('treats exactly one hour as 1h left and not urgent', () => {
    expect(timeLeftLabel(at(HOUR), NOW)).toEqual({
      label: '1h left',
      urgent: false,
      expired: false,
    });
    expect(timeLeftLabel(at(HOUR + 1), NOW)).toEqual({
      label: '1h left',
      urgent: false,
      expired: false,
    });
  });

  it('marks sub-hour active stories as urgent <1h left', () => {
    expect(timeLeftLabel(at(HOUR - 1), NOW)).toEqual({
      label: '<1h left',
      urgent: true,
      expired: false,
    });
    expect(timeLeftLabel(at(59 * 60 * 1000), NOW)).toEqual({
      label: '<1h left',
      urgent: true,
      expired: false,
    });
    expect(timeLeftLabel(at(1), NOW)).toEqual({
      label: '<1h left',
      urgent: true,
      expired: false,
    });
    expect(STORY_URGENT_THRESHOLD_MS).toBe(HOUR);
  });

  it('reports expired at and before now, and for invalid timestamps', () => {
    expect(timeLeftLabel(NOW, NOW)).toEqual({
      label: 'expired',
      urgent: false,
      expired: true,
    });
    expect(timeLeftLabel(at(-1), NOW)).toEqual({
      label: 'expired',
      urgent: false,
      expired: true,
    });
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
  });

  it('accepts Date and numeric now values', () => {
    expect(timeLeftLabel(at(3 * HOUR), new Date(NOW)).label).toBe('3h left');
    expect(timeLeftLabel(at(3 * HOUR), Date.parse(NOW)).label).toBe('3h left');
  });
});

describe('storyCardAnchorId', () => {
  it('produces a stable HTML-safe anchor id', () => {
    expect(storyCardAnchorId('did:plc:maya')).toBe('story-card-did-plc-maya');
    expect(storyCardAnchorId('')).toBe('story-card-unknown');
  });
});

describe('avatarToneFor and storyInitial', () => {
  it('maps the same repo deterministically to one of the three pastel tones', () => {
    const tones = ['rose', 'iris', 'foam'];
    for (const repo of ['did:plc:maya', 'did:plc:theo', 'did:plc:ines', 'did:plc:jules']) {
      const tone = avatarToneFor(repo);
      expect(tones).toContain(tone);
      expect(avatarToneFor(repo)).toBe(tone);
    }
    expect(avatarToneFor('')).toBe('rose');
  });

  it('takes the first alphanumeric grapheme uppercased and falls back to ?', () => {
    expect(storyInitial('maya')).toBe('M');
    expect(storyInitial('  _theo')).toBe('T');
    expect(storyInitial('9lives')).toBe('9');
    expect(storyInitial('')).toBe('?');
    expect(storyInitial('!!!')).toBe('?');
  });
});
