import { describe, expect, it } from 'vitest';
import type { StoryItem } from './space-view';
import { orderCarouselStories } from './story-carousel-order';

const NOW = Date.parse('2026-12-21T18:00:00.000Z');

function story(repo: string, rkey: string, createdAt: string, text = rkey): StoryItem {
  return {
    repo,
    rkey,
    text,
    image: { cid: `cid-${rkey}`, mimeType: 'image/png', size: 10 },
    createdAt,
    expiresAt: '2026-12-22T18:00:00.000Z',
    cid: `cid-${rkey}`,
    uri: `at:space/${repo}/space.chatmo.community/self/${repo}/space.chatmo.story/${rkey}`,
  };
}

const YOU = 'did:plc:you';
const MAYA = 'did:plc:maya';
const PRIYA = 'did:plc:priya';

describe('D46 carousel story ordering', () => {
  it('pins the viewer latest active story first and orders the rest oldest to newest', () => {
    const ownLatest = story(YOU, 'you-evening', '2026-12-21T16:50:00.000Z');
    const ownOlder = story(YOU, 'you-morning', '2026-12-21T15:10:00.000Z');
    const mayaEarly = story(MAYA, 'maya-lunch', '2026-12-21T15:40:00.000Z');
    const mayaLate = story(MAYA, 'maya-dusk', '2026-12-21T17:05:00.000Z');
    const priya = story(PRIYA, 'priya-rooftop', '2026-12-21T16:05:00.000Z');
    const expired = {
      ...story(MAYA, 'maya-old', '2026-12-21T14:00:00.000Z'),
      expiresAt: '2026-12-21T17:00:00.000Z',
    };

    const ordered = orderCarouselStories(
      {
        own: [ownOlder, ownLatest],
        mutuals: [mayaLate, priya, expired, mayaEarly],
      },
      NOW,
      { viewerDid: YOU },
    );

    expect(ordered.slides.map((entry) => entry.story.rkey)).toEqual([
      'you-evening',
      'you-morning',
      'maya-lunch',
      'priya-rooftop',
      'maya-dusk',
    ]);
    expect(ordered.slides[0]?.own).toBe(true);
    // The viewer's older story is a normal timestamped card, not pinned.
    expect(ordered.slides[1]?.own).toBe(true);
    expect(ordered.slides.filter((entry) => entry.own).map((entry) => entry.story.rkey)).toEqual([
      'you-evening',
      'you-morning',
    ]);
    // Distinct mutual authors only; expired and own stories do not count.
    expect(ordered.activeMutualCount).toBe(2);
  });

  it('orders all active mutual stories oldest to newest when the viewer has no active story', () => {
    const ordered = orderCarouselStories(
      {
        own: [],
        mutuals: [
          story(MAYA, 'maya-late', '2026-12-21T17:05:00.000Z'),
          story(PRIYA, 'priya', '2026-12-21T16:05:00.000Z'),
          story(MAYA, 'maya-early', '2026-12-21T15:40:00.000Z'),
        ],
      },
      NOW,
      { viewerDid: YOU },
    );

    expect(ordered.slides.map((entry) => entry.story.rkey)).toEqual([
      'maya-early',
      'priya',
      'maya-late',
    ]);
    expect(ordered.slides.every((entry) => entry.own === false)).toBe(true);
    expect(ordered.activeMutualCount).toBe(2);
  });
});
