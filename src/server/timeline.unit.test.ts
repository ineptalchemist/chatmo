import { describe, expect, it } from 'vitest';
import { fakeSpaceView, fakeViewerDid } from './fake-space';

function key(item: { kind?: string; repo: string; rkey: string }): string {
  return `${item.kind ?? 'story'}:${item.repo}/${item.rkey}`;
}

describe('fake SpaceView timeline contract', () => {
  it('returns the ListResult envelope with errors and joined authors', async () => {
    const feed = await fakeSpaceView.listFeed(fakeViewerDid);
    expect(feed.errors).toEqual([]);
    expect(feed.cursor).toBeUndefined();
    expect(feed.items).toHaveLength(6);
    expect(feed.items.map((item) => `${item.kind}:${item.rkey}`)).toEqual([
      'post:3lbc7e6r2t8m',
      'post:3lbc7d9p3v6c',
      'post:3lbc7c4t7e5n',
      'media:3lbc8m1a2b3c',
      'post:3lbc7b8m1w9r',
      'post:3lbc7a2k4q2x',
    ]);

    const media = feed.items.find((item) => item.kind === 'media');
    expect(media?.author?.displayName).toBe('Bob');
    expect(media?.cid).toEqual(expect.any(String));

    const bobPost = feed.items.find((item) => item.rkey === '3lbc7e6r2t8m');
    expect(bobPost?.author?.displayName).toBe('Bob');
    expect(bobPost?.author?.avatar?.cid).toEqual(expect.any(String));
    expect(bobPost?.cid).toEqual(expect.any(String));

    const alicePost = feed.items.find((item) => item.rkey === '3lbc7a2k4q2x');
    expect(alicePost?.author?.displayName).toBe('Alice');
  });

  it('pages the merged timeline with limit 2 without duplicates or skips', async () => {
    const all = (await fakeSpaceView.listFeed(fakeViewerDid)).items.map(key);
    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;

    do {
      const page = await fakeSpaceView.listFeed(fakeViewerDid, {
        limit: 2,
        ...(cursor !== undefined ? { cursor } : {}),
      });
      expect(page.errors).toEqual([]);
      expect(page.items.length).toBeLessThanOrEqual(2);
      seen.push(...page.items.map(key));
      cursor = page.cursor;
      pages += 1;
    } while (cursor !== undefined && pages < 10);

    expect(pages).toBe(3);
    expect(cursor).toBeUndefined();
    expect(seen).toEqual(all);
    expect(new Set(seen).size).toBe(all.length);
  });

  it('rejects an invalid cursor on feed, stories and media', async () => {
    await expect(
      fakeSpaceView.listFeed(fakeViewerDid, { cursor: 'not-a-cursor' }),
    ).rejects.toThrow(new Error('invalid cursor'));
    await expect(
      fakeSpaceView.listStories(fakeViewerDid, { cursor: 'not-a-cursor' }),
    ).rejects.toThrow(new Error('invalid cursor'));
    await expect(
      fakeSpaceView.listMedia(fakeViewerDid, { cursor: 'not-a-cursor' }),
    ).rejects.toThrow(new Error('invalid cursor'));
  });

  it('returns stories and media as ListResult with joined authors', async () => {
    const stories = await fakeSpaceView.listStories(fakeViewerDid);
    expect(stories.errors).toEqual([]);
    expect(stories.items).toHaveLength(7);
    expect(stories.items.every((story) => story.author?.displayName)).toBe(true);
    // Newest createdAt first across the seven fixture stories: Bob's own
    // (60m ago) then mutuals newest-first down to Fin's 23h15m-old story.
    expect(stories.items.map((story) => story.rkey)).toEqual([
      '3lbc8a1s2d3f', // Bob
      '3lbc8f4g5h6j', // Gia
      '3lbc8g5h6j7k', // Hugo
      '3lbc8d2e3f4g', // Erin
      '3lbc8c1a2b3c', // Alice
      '3lbc8b4g5h6j', // Carol
      '3lbc8e3f4g5h', // Fin
    ]);
    expect(stories.items.map((story) => story.author?.displayName)).toEqual([
      'Bob',
      'Gia',
      'Hugo',
      'Erin',
      'Alice',
      'Carol',
      'Fin',
    ]);
    expect(stories.items.find((story) => story.rkey === '3lbc8a1s2d3f')?.author?.displayName).toBe(
      'Bob',
    );

    const all = stories.items.map(key);
    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = await fakeSpaceView.listStories(fakeViewerDid, {
        limit: 2,
        ...(cursor !== undefined ? { cursor } : {}),
      });
      expect(page.errors).toEqual([]);
      expect(page.items.length).toBeLessThanOrEqual(2);
      expect(page.items.length).toBeGreaterThan(0);
      seen.push(...page.items.map(key));
      cursor = page.cursor;
      pages += 1;
    } while (cursor !== undefined && pages < 10);
    expect(pages).toBe(4);
    expect(cursor).toBeUndefined();
    expect(seen).toEqual(all);
    expect(new Set(seen).size).toBe(all.length);

    const media = await fakeSpaceView.listMedia(fakeViewerDid);
    expect(media.errors).toEqual([]);
    expect(media.items).toHaveLength(1);
    expect(media.items[0]?.kind).toBe('media');
    expect(media.items[0]?.author?.displayName).toBe('Bob');
  });

  it('shows newly created posts and media in the merged timeline in order', async () => {
    const did = 'did:plc:y8z2a4b6c8d2e4f6g8h2j4k6';
    await fakeSpaceView.putProfile(did, 'Zed');
    const mediaWrite = await fakeSpaceView.createMedia(
      did,
      [{ data: new Uint8Array([1, 2, 3, 4]), mime: 'image/png' }],
      'new photo',
      ['a new photo'],
    );
    const postWrite = await fakeSpaceView.createPost(did, 'new post after media');

    const feed = await fakeSpaceView.listFeed(did);
    const postRkey = postWrite.uri.split('/').pop();
    const mediaRkey = mediaWrite.uri.split('/').pop();
    const created = feed.items.filter(
      (item) => item.repo === did && (item.rkey === postRkey || item.rkey === mediaRkey),
    );
    expect(created.map((item) => item.kind)).toEqual(['post', 'media']);
    expect(created[0]?.cid).toBe(postWrite.cid);
    expect(created[1]?.cid).toBe(mediaWrite.cid);
    expect(created[0]?.author?.displayName).toBe('Zed');
  });
});
