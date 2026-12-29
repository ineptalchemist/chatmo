import { beforeEach, describe, expect, it, vi } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';

// Replace only the session/view resolution so the real stories page renders
// against a delayed fake SpaceView; avatar/blob helpers stay real.
const mockState = vi.hoisted(() => ({
  viewer: { did: 'did:plc:ownuser', view: undefined as unknown } as null | {
    did: string;
    view: unknown;
  },
  resolveViewerError: undefined as unknown,
}));

vi.mock('../server/space-view', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../server/space-view')>();
  return {
    ...actual,
    resolveViewer: async () => {
      if (mockState.resolveViewerError) throw mockState.resolveViewerError;
      return mockState.viewer;
    },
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
    createStoryComment: vi.fn(),
    deleteStory: vi.fn(),
  };
}

const SUBMISSION_ID = '3k2z6x5w4v3t2';
const MUTATION_HEADERS = {
  accept: 'application/json',
  'x-chatmo-mutation': '1',
  'sec-fetch-site': 'same-origin',
  cookie: 'sid=test-session',
};

function commentBody(story = activeStory(MUTUAL_DID, 'mutation-story')): URLSearchParams {
  return new URLSearchParams({
    intent: 'comment',
    storyUri: story.uri,
    storyCid: story.cid,
    text: 'great light',
    submissionId: SUBMISSION_ID,
  });
}

function storiesRequest(
  body: BodyInit,
  options: { enhanced?: boolean; headers?: Record<string, string> } = {},
): Request {
  return new Request('https://chatmo.localtest.me/stories', {
    method: 'POST',
    headers: options.enhanced
      ? { ...MUTATION_HEADERS, ...options.headers }
      : { cookie: 'sid=test-session', ...options.headers },
    body,
  });
}

async function renderStories(request: Request): Promise<Response> {
  const container = await AstroContainer.create();
  return container.renderToResponse(StoriesPage, { request });
}

function expectJsonResponse(response: Response, status: number): void {
  expect(response.status).toBe(status);
  expect(response.headers.get('content-type')).toContain('application/json');
  expect(response.headers.get('cache-control')).toBe('private, no-store');
}

beforeEach(() => {
  process.env.CHATMO_ORIGIN = 'https://chatmo.localtest.me';
  process.env.CHATMO_DEV_PLC_URL = 'https://plc.chatmo.test';
  mockState.viewer = { did: VIEWER_DID, view: undefined };
  mockState.resolveViewerError = undefined;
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

    expect(html).toContain('class="story-carousel');
    expect(html).toContain('data-carousel-live="true"');
    expect(html).toContain('data-carousel-slides');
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
    expect(html).toContain('data-carousel-live="true"');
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


describe('D44 /stories enhanced comment POST boundary', () => {
  it.each([
    [false, 201],
    [true, 200],
  ])('returns %s replay as JSON status %s', async (replayed, status) => {
    const story = activeStory(MUTUAL_DID, 'mutation-story');
    const created = {
      repo: VIEWER_DID,
      rkey: SUBMISSION_ID,
      storyUri: story.uri,
      text: 'great light',
      createdAt: '2026-12-27T10:00:00.000Z',
      expiresAt: story.expiresAt,
      uri: `at:space/${VIEWER_DID}/space.chatmo.storyComment/${SUBMISSION_ID}`,
      cid: 'bafkreicomment',
      replayed,
      validationStatus: 'valid',
    };
    const fakeView = makeView(Promise.resolve({ own: [], mutuals: [], errors: [] }));
    fakeView.createStoryComment = vi.fn(async () => created);
    mockState.viewer = { did: VIEWER_DID, view: fakeView };

    const response = await renderStories(storiesRequest(commentBody(story), { enhanced: true }));

    expectJsonResponse(response, status);
    const body = await response.json();
    expect(body).toMatchObject({
      kind: 'story-comment',
      replayed,
      item: {
        repo: VIEWER_DID,
        rkey: SUBMISSION_ID,
        storyUri: story.uri,
        text: 'great light',
        createdAt: created.createdAt,
        expiresAt: story.expiresAt,
        uri: created.uri,
        cid: 'bafkreicomment',
        author: { displayName: 'You', handle: 'you.bsky.social' },
      },
    });
    expect(fakeView.getMemberProfile).toHaveBeenCalledWith(VIEWER_DID);
    expect(body.item).not.toHaveProperty('replayed');
    expect(body.item).not.toHaveProperty('validationStatus');
    expect(body.nextSubmissionId).toMatch(/^[234567a-z]{13}$/);
    expect(fakeView.createStoryComment).toHaveBeenCalledWith(
      VIEWER_DID,
      { uri: story.uri, cid: story.cid },
      'great light',
      SUBMISSION_ID,
    );
  });

  it.each([
    [400, 'invalid comment form', undefined],
    [401, 'missing session', undefined],
    [403, 'cross-origin request', { 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' }],
  ])('returns fixed JSON status %s for %s', async (status, scenario, headers) => {
    const fakeView = makeView(Promise.resolve({ own: [], mutuals: [], errors: [] }));
    mockState.viewer = { did: VIEWER_DID, view: fakeView };
    if (scenario === 'missing session') mockState.viewer = null;
    const body = scenario === 'invalid comment form'
      ? new URLSearchParams({ intent: 'comment', text: 'missing references', submissionId: SUBMISSION_ID })
      : commentBody();

    const response = await renderStories(storiesRequest(body, { enhanced: true, headers }));

    expectJsonResponse(response, status);
    const expected: Record<number, readonly [string, string]> = {
      400: ['InvalidRequest', 'invalid request'],
      401: ['Unauthorized', 'sign in required'],
      403: ['Forbidden', 'same-origin request required'],
    };
    expect(await response.json()).toEqual({
      error: expected[status]![0],
      message: expected[status]![1],
    });
    expect(fakeView.createStoryComment).not.toHaveBeenCalled();
  });

  it.each([
    [404, new Error('story not found'), 'NotFound', 'resource not found'],
    [409, new Error('story reference mismatch'), 'Conflict', 'submission id already used'],
    [410, new Error('story has expired'), 'Gone', 'resource has expired'],
    [413, { name: 'PayloadTooLargeError' }, 'PayloadTooLarge', 'request body too large'],
  ])('maps comment service failure to %s JSON', async (status, error, code, message) => {
    const fakeView = makeView(Promise.resolve({ own: [], mutuals: [], errors: [] }));
    fakeView.createStoryComment = vi.fn(async () => {
      throw error;
    });
    mockState.viewer = { did: VIEWER_DID, view: fakeView };

    const response = await renderStories(storiesRequest(commentBody(), { enhanced: true }));

    expectJsonResponse(response, status);
    expect(await response.json()).toEqual({ error: code, message });
  });

  it('returns 503 when enhanced session lookup fails', async () => {
    mockState.resolveViewerError = new Error('session backend unavailable');

    const response = await renderStories(storiesRequest(commentBody(), { enhanced: true }));

    expectJsonResponse(response, 503);
    expect(await response.json()).toEqual({
      error: 'ServiceUnavailable',
      message: 'session lookup failed',
    });
  });

  it('rejects malformed enhanced form encoding with 400', async () => {
    const fakeView = makeView(Promise.resolve({ own: [], mutuals: [], errors: [] }));
    mockState.viewer = { did: VIEWER_DID, view: fakeView };

    const response = await renderStories(
      storiesRequest('{not-form-data', {
        enhanced: true,
        headers: { 'content-type': 'application/json' },
      }),
    );

    expectJsonResponse(response, 400);
    expect(await response.json()).toEqual({ error: 'InvalidRequest', message: 'invalid request' });
    expect(fakeView.createStoryComment).not.toHaveBeenCalled();
  });

  it('enforces SMALL_BODY_LIMIT for enhanced comments with 413', async () => {
    const fakeView = makeView(Promise.resolve({ own: [], mutuals: [], errors: [] }));
    mockState.viewer = { did: VIEWER_DID, view: fakeView };
    const oversized = new URLSearchParams({
      intent: 'comment',
      storyUri: activeStory(MUTUAL_DID, 'large').uri,
      storyCid: 'bafkreicid',
      text: 'x'.repeat(64 * 1024),
      submissionId: SUBMISSION_ID,
    });

    const response = await renderStories(storiesRequest(oversized, { enhanced: true }));

    expectJsonResponse(response, 413);
    expect(await response.json()).toEqual({
      error: 'PayloadTooLarge',
      message: 'request body too large',
    });
    expect(fakeView.createStoryComment).not.toHaveBeenCalled();
  });

  it('keeps ordinary native/no-JS comment POST as a 302 redirect', async () => {
    const story = activeStory(MUTUAL_DID, 'native-comment');
    const fakeView = makeView(Promise.resolve({ own: [], mutuals: [], errors: [] }));
    fakeView.createStoryComment = vi.fn(async () => ({
      ...story,
      repo: VIEWER_DID,
      rkey: SUBMISSION_ID,
      storyUri: story.uri,
      text: 'great light',
      uri: `at:space/${VIEWER_DID}/space.chatmo.storyComment/${SUBMISSION_ID}`,
      replayed: false,
    }));
    mockState.viewer = { did: VIEWER_DID, view: fakeView };

    const response = await renderStories(storiesRequest(commentBody(story)));

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(
      `/stories?story=${encodeURIComponent(`${MUTUAL_DID}/native-comment`)}&carousel=1#story-chat-did-plc-mutualuser-native-comment`,
    );
    expect(fakeView.createStoryComment).toHaveBeenCalledTimes(1);
  });
});

describe('D92 /stories story deletion POST boundary', () => {
  it('returns canonical progressive JSON and calls owner-only delete', async () => {
    const fakeView = makeView(Promise.resolve({ own: [], mutuals: [], errors: [] }));
    mockState.viewer = { did: VIEWER_DID, view: fakeView };

    const response = await renderStories(storiesRequest(
      new URLSearchParams({ intent: 'delete', rkey: 'own-story' }),
      { enhanced: true },
    ));

    expectJsonResponse(response, 200);
    expect(await response.json()).toEqual({ ok: true, deleted: true, rkey: 'own-story' });
    expect(fakeView.deleteStory).toHaveBeenCalledWith(VIEWER_DID, 'own-story');
  });

  it('returns 302 to /stories for a native delete POST', async () => {
    const fakeView = makeView(Promise.resolve({ own: [], mutuals: [], errors: [] }));
    mockState.viewer = { did: VIEWER_DID, view: fakeView };

    const response = await renderStories(storiesRequest(
      new URLSearchParams({ intent: 'delete', rkey: 'own-story' }),
    ));

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/stories');
    expect(fakeView.deleteStory).toHaveBeenCalledWith(VIEWER_DID, 'own-story');
  });

  it.each(['', '   '])('rejects invalid or empty rkey %j before deletion', async (rkey) => {
    const fakeView = makeView(Promise.resolve({ own: [], mutuals: [], errors: [] }));
    mockState.viewer = { did: VIEWER_DID, view: fakeView };

    const response = await renderStories(storiesRequest(
      new URLSearchParams({ intent: 'delete', rkey }),
      { enhanced: true },
    ));

    expectJsonResponse(response, 400);
    expect(await response.json()).toEqual({ error: 'InvalidRequest', message: 'invalid story rkey' });
    expect(fakeView.deleteStory).not.toHaveBeenCalled();
  });

  it('does not let a request select another owner', async () => {
    const fakeView = makeView(Promise.resolve({ own: [], mutuals: [], errors: [] }));
    mockState.viewer = { did: VIEWER_DID, view: fakeView };

    await renderStories(storiesRequest(
      new URLSearchParams({ intent: 'delete', rkey: 'their-story', owner: MUTUAL_DID }),
      { enhanced: true },
    ));

    expect(fakeView.deleteStory).toHaveBeenCalledWith(VIEWER_DID, 'their-story');
    expect(fakeView.deleteStory).not.toHaveBeenCalledWith(MUTUAL_DID, expect.anything());
  });
});
