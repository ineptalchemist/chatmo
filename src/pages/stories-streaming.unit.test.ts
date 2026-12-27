import { beforeEach, describe, expect, it, vi } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';

// Replace only the session/view resolution so the real stories page renders
// against a delayed fake SpaceView; avatar/blob helpers stay real.
const mockState = vi.hoisted(() => ({
  viewer: { did: 'did:plc:ownuser', view: undefined as unknown } as null | {
    did: string;
    view: unknown;
  },
}));

vi.mock('../server/space-view', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../server/space-view')>();
  return {
    ...actual,
    resolveViewer: async () => mockState.viewer,
  };
});

import StoriesPage from './stories.astro';
import { GET as getStoryComments } from './api/stories/comments';

const VIEWER_DID = 'did:plc:ownuser';
const MUTUAL_DID = 'did:plc:mutualuser';

function activeStory(repo: string, rkey: string) {
  const now = Date.now();
  return {
    repo,
    rkey,
    text: 'golden hour walk',
    image: {
      cid: 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku',
      mimeType: 'image/png',
      size: 11054,
    },
    createdAt: new Date(now - 60_000).toISOString(),
    expiresAt: new Date(now + 3 * 60 * 60_000).toISOString(),
    cid: 'bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku',
    uri: `at:space/${repo}/space.chatmo.community/self/${repo}/space.chatmo.story/${rkey}`,
    author: { displayName: 'mutual', handle: 'mutual.bsky.social' },
  };
}

function makeView(feedPromise: Promise<unknown>, profilePromise?: Promise<unknown>) {
  return {
    getStoryFeed: vi.fn(() => feedPromise),
    getMemberProfile: vi.fn(
      () => profilePromise ?? Promise.resolve({ displayName: 'You', handle: 'you.bsky.social' }),
    ),
    getFriendsState: vi.fn(async () => ({ friends: [], incoming: [], outgoing: [] })),
    listStoryComments: vi.fn(async () => ({ items: [], errors: [] })),
  };
}

beforeEach(() => {
  process.env.CHATMO_ORIGIN = 'https://chatmo.localtest.me';
  process.env.CHATMO_DEV_PLC_URL = 'https://plc.chatmo.test';
  mockState.viewer = { did: VIEWER_DID, view: undefined };
});

describe('D37 /stories streaming shell', () => {
  it('flushes head, top bar, dock and skeleton before a delayed feed resolves', async () => {
    let resolveFeed!: (value: unknown) => void;
    const delayedFeed = new Promise((resolve) => {
      resolveFeed = resolve;
    });
    let resolveProfile!: (value: unknown) => void;
    const delayedProfile = new Promise((resolve) => {
      resolveProfile = resolve;
    });
    const fakeView = makeView(delayedFeed, delayedProfile);
    mockState.viewer = { did: VIEWER_DID, view: fakeView };

    const container = await AstroContainer.create({ streaming: true });
    const response = await container.renderToResponse(StoriesPage, {
      request: new Request('https://chatmo.localtest.me/stories'),
    });
    expect(response.status).toBe(200);
    const reader = response.body?.getReader();
    expect(reader).toBeTruthy();
    const decoder = new TextDecoder();
    let html = '';

    const readUntil = async (predicate: (text: string) => boolean) => {
      while (!predicate(html)) {
        const chunk = await reader!.read();
        if (chunk.done) break;
        html += decoder.decode(chunk.value, { stream: true });
      }
    };

    // D37 shell first: even with both the feed and viewer profile PDS reads
    // still pending, the shared top bar shell (page-owned active row +
    // wordmark), skeleton, dock and composer flush before the profile promise.
    await readUntil(
      (text) =>
        text.includes('<head') &&
        text.includes('class="topbar"') &&
        text.includes('stories-skeleton') &&
        text.includes('stories-dock'),
    );

    // The shell is flushed while the profile and feed promises are pending.
    expect(html).toContain('<head');
    expect(html).toContain('class="topbar"');
    expect(html).toContain('ACTIVE NOW');
    expect(html).toContain('active-count--pending');
    expect(html).toContain('stories-skeleton');
    expect(html).toContain('stories-dock');
    expect(html).not.toContain('Your profile');
    expect(html).not.toContain('Active stories');
    expect(html).not.toContain('data-stories-active-count');
    expect(html).not.toContain('class="rail-body"');
    expect(fakeView.getStoryFeed).toHaveBeenCalledTimes(1);

    resolveProfile({ displayName: 'You', handle: 'you.bsky.social' });

    resolveFeed({
      own: [],
      mutuals: [activeStory(MUTUAL_DID, 'mutual-story')],
      errors: [],
    });

    for (;;) {
      const chunk = await reader!.read();
      if (chunk.done) break;
      html += decoder.decode(chunk.value, { stream: true });
    }
    html += decoder.decode();

    expect(html).toContain('Active stories');
    expect(html).toContain('class="rail-body"');
    expect(html).toContain('1 from your circle');
    expect(html).toContain('data-stories-active-count');
    expect(html).toContain('data-stories-stage="feed"');
    expect(html).toContain('app-topbar--stories');
    expect(html).toContain('Your profile');
    expect(html).not.toContain('class="stories-empty-wrap"');
    expect(html).toMatch(/<html[^>]*>/);
  });
});


describe('Slice 3 selected-slide comment loading', () => {
  it('SSR-loads comments only for the selected carousel slide', async () => {
    const first = activeStory(MUTUAL_DID, 'newer-story');
    const second = activeStory('did:plc:othermutual', 'older-story');
    first.createdAt = new Date(Date.now() - 30_000).toISOString();
    second.createdAt = new Date(Date.now() - 60_000).toISOString();
    const fakeView = makeView(
      Promise.resolve({ own: [], mutuals: [first, second], errors: [] }),
    );
    mockState.viewer = { did: VIEWER_DID, view: fakeView };

    const target = `${second.repo}/${second.rkey}`;
    const container = await AstroContainer.create();
    const response = await container.renderToResponse(StoriesPage, {
      request: new Request(
        `https://chatmo.localtest.me/stories?story=${encodeURIComponent(target)}&carousel=1`,
      ),
    });
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(fakeView.listStoryComments).toHaveBeenCalledTimes(1);
    expect(fakeView.listStoryComments).toHaveBeenCalledWith(VIEWER_DID, {
      uri: second.uri,
      cid: second.cid,
    });
    expect(html).toContain('data-comments-loaded="true"');
    expect(html).toContain('data-comments-loaded="false"');
  });

  it('requires a session before serving lazy comments', async () => {
    mockState.viewer = null;
    const request = new Request(
      'https://chatmo.localtest.me/api/stories/comments?uri=invalid',
    );
    const response = await getStoryComments({
      request,
      cookies: { get: () => undefined },
    } as never);

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: 'Unauthorized',
      message: 'sign in required',
    });
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  it('validates lazy comment references and fails closed without leaking errors', async () => {
    const listStoryComments = vi.fn(async () => ({ items: [], errors: [] }));
    mockState.viewer = {
      did: VIEWER_DID,
      view: { listStoryComments },
    };
    const cookies = { get: () => ({ value: 'sid-1' }) };

    for (const query of [
      '',
      'uri=not-a-story',
      `uri=${encodeURIComponent(activeStory(MUTUAL_DID, 'x').uri)}&cid=not-a-cid`,
      `uri=${encodeURIComponent('at:space/did:plc:other/space.chatmo.community/self/did:plc:wrong/space.chatmo.story/x')}`,
    ]) {
      const response = await getStoryComments({
        request: new Request(`https://chatmo.localtest.me/api/stories/comments?${query}`),
        cookies,
      } as never);
      expect(response.status).toBe(400);
    }
    expect(listStoryComments).not.toHaveBeenCalled();

    listStoryComments.mockRejectedValueOnce(new Error('secret upstream token did:plc:hidden'));
    const story = activeStory(MUTUAL_DID, 'valid');
    const errorResponse = await getStoryComments({
      request: new Request(
        `https://chatmo.localtest.me/api/stories/comments?uri=${encodeURIComponent(story.uri)}&cid=${encodeURIComponent(story.cid)}`,
      ),
      cookies,
    } as never);
    const errorBody = await errorResponse.text();
    expect(errorResponse.status).toBe(500);
    expect(errorBody).not.toContain('secret');
    expect(errorBody).toContain('comments unavailable');
    expect(errorResponse.headers.get('cache-control')).toBe('private, no-store');
  });

  it('returns comments for the authenticated strong reference', async () => {
    const story = activeStory(MUTUAL_DID, 'valid');
    const comment = {
      repo: 'did:plc:commenter',
      rkey: 'comment-1',
      storyUri: story.uri,
      text: 'hello',
      createdAt: new Date().toISOString(),
      expiresAt: story.expiresAt,
    };
    const listStoryComments = vi.fn(async () => ({ items: [comment], errors: [] }));
    mockState.viewer = { did: VIEWER_DID, view: { listStoryComments } };

    const response = await getStoryComments({
      request: new Request(
        `https://chatmo.localtest.me/api/stories/comments?uri=${encodeURIComponent(story.uri)}&cid=${encodeURIComponent(story.cid)}`,
        { headers: { 'sec-fetch-site': 'same-origin' } },
      ),
      cookies: { get: () => ({ value: 'sid-1' }) },
    } as never);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(await response.json()).toEqual({ comments: [comment] });
    expect(listStoryComments).toHaveBeenCalledWith(VIEWER_DID, {
      uri: story.uri,
      cid: story.cid,
    });
  });
});
