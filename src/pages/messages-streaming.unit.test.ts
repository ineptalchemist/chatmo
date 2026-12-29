import { beforeEach, describe, expect, it, vi } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';

// Replace only session/view resolution so the real pages render against a
// delayed fake SpaceView; avatar/blob helpers stay real.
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

import MessagesInboxPage from './messages/index.astro';
import MessagesThreadPage from './messages/[peer].astro';

const VIEWER_DID = 'did:plc:ownuser';
const MUTUAL_DID = 'did:plc:mutualuser';

function message(repo: string, rkey: string, text: string, minutesAgo: number) {
  const now = Date.now();
  return {
    repo,
    rkey,
    text,
    createdAt: new Date(now - minutesAgo * 60_000).toISOString(),
    uri: `at:space/${repo}/space.chatmo.direct/dm-x/${repo}/space.chatmo.message/${rkey}`,
    cid: 'bafkreimsg',
  };
}

function makeView(options: {
  threadsPromise: Promise<{ items: unknown[]; errors: [] }>;
  threadPromise?: Promise<{ items: unknown[]; errors: [] }>;
}) {
  return {
    getMemberProfile: vi.fn(async (_did: string, subject?: string) =>
      subject
        ? { displayName: 'Mutual', handle: 'mutual.test' }
        : { displayName: 'You', handle: 'you.test' },
    ),
    getFriendsState: vi.fn(async () => ({
      friends: [{ did: MUTUAL_DID }],
      incoming: [],
      outgoing: [],
    })),
    listDirectThreads: vi.fn(() => options.threadsPromise),
    listDirectThread: vi.fn(() =>
      options.threadPromise ?? Promise.resolve({ items: [], errors: [] }),
    ),
    sendDirectMessage: vi.fn(),
    deleteDirectMessage: vi.fn(),
  };
}

async function readUntil(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  decoder: TextDecoder,
  html: string,
  predicate: (text: string) => boolean,
): Promise<string> {
  let current = html;
  while (!predicate(current)) {
    const chunk = await reader.read();
    if (chunk.done) break;
    current += decoder.decode(chunk.value, { stream: true });
  }
  return current;
}

async function readRest(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  decoder: TextDecoder,
  html: string,
): Promise<string> {
  let current = html;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    current += decoder.decode(chunk.value, { stream: true });
  }
  return current + decoder.decode();
}


const SUBMISSION_ID = '3k2z6x5w4v3t2';
const MUTATION_HEADERS = {
  accept: 'application/json',
  'x-chatmo-mutation': '1',
  'sec-fetch-site': 'same-origin',
  cookie: 'sid=test-session',
};

function formBody(entries: Record<string, string>): URLSearchParams {
  return new URLSearchParams(entries);
}

function threadRequest(
  body: BodyInit,
  options: { enhanced?: boolean; headers?: Record<string, string> } = {},
): Request {
  return new Request(`https://chatmo.localtest.me/messages/${MUTUAL_DID}`, {
    method: 'POST',
    headers: options.enhanced
      ? { ...MUTATION_HEADERS, ...options.headers }
      : { cookie: 'sid=test-session', ...options.headers },
    body,
  });
}

async function renderThread(request: Request): Promise<Response> {
  const container = await AstroContainer.create();
  return container.renderToResponse(MessagesThreadPage, {
    request,
    params: { peer: MUTUAL_DID },
  });
}

function expectJsonResponse(response: Response, status: number): void {
  expect(response.status).toBe(status);
  expect(response.headers.get('content-type')).toContain('application/json');
  expect(response.headers.get('cache-control')).toBe('private, no-store');
}

beforeEach(() => {
  mockState.resolveViewerError = undefined;
  mockState.viewer = { did: VIEWER_DID, view: undefined };
  process.env.CHATMO_ORIGIN = 'https://chatmo.localtest.me';
  process.env.CHATMO_DEV_PLC_URL = 'https://plc.chatmo.test';
});

describe('D39 /messages streaming shells', () => {
  it('flushes head, top bar and skeleton before a delayed inbox resolves', async () => {
    let resolveThreads!: (value: { items: unknown[]; errors: [] }) => void;
    const delayedThreads = new Promise<{ items: unknown[]; errors: [] }>((resolve) => {
      resolveThreads = resolve;
    });
    const fakeView = makeView({ threadsPromise: delayedThreads });
    mockState.viewer = { did: VIEWER_DID, view: fakeView };

    const container = await AstroContainer.create({ streaming: true });
    const response = await container.renderToResponse(MessagesInboxPage, {
      request: new Request('https://chatmo.localtest.me/messages'),
    });
    expect(response.status).toBe(200);
    const reader = response.body?.getReader();
    expect(reader).toBeTruthy();
    const decoder = new TextDecoder();
    let html = '';

    html = await readUntil(
      reader!,
      decoder,
      html,
      (text) =>
        text.includes('<head') &&
        text.includes('messages-topbar') &&
        text.includes('messages-skeleton'),
    );

    expect(html).toContain('<head');
    expect(html).toContain('messages-topbar');
    expect(html).toContain('messages-skeleton');
    expect(html).toContain('Loading messages');
    expect(html).not.toContain('data-messages-stage');
    expect(html).not.toContain('direct messages');
    expect(fakeView.listDirectThreads).toHaveBeenCalledTimes(1);

    const lastMessage = message(MUTUAL_DID, 'm1', 'Are you going to the market?', 4);
    resolveThreads({
      items: [
        {
          peerDid: MUTUAL_DID,
          messages: [lastMessage],
          lastMessage,
          lastMessageAt: lastMessage.createdAt,
        },
      ],
      errors: [],
    });

    html = await readRest(reader!, decoder, html);
    expect(html).toContain('Direct messages');
    expect(html).toContain('messages-hub');
    expect(html).toContain('data-hub-live="true"');
    expect(html).toContain('data-messages-conversations');
    expect(html).toContain('data-messages-stage="ready"');
    expect(html).toContain('Mutual');
    expect(html).toContain('Are you going to the market?');
    expect(html).toContain(`href="/messages/${MUTUAL_DID}"`);
    expect(html).toContain('data-morph-message');
    expect(html).toContain('data-recipient-searchable="true"');
    expect(html).toContain('Your profile');
    expect(html).toContain('app-topbar--messages');
    expect(html).toContain('data-astro-transition-persist="topbar"');
  });

  it('flushes the thread shell before a delayed thread read resolves', async () => {
    let resolveThread!: (value: { items: unknown[]; errors: [] }) => void;
    const delayedThread = new Promise<{ items: unknown[]; errors: [] }>((resolve) => {
      resolveThread = resolve;
    });
    const fakeView = makeView({
      threadsPromise: Promise.resolve({ items: [], errors: [] }),
      threadPromise: delayedThread,
    });
    mockState.viewer = { did: VIEWER_DID, view: fakeView };

    const container = await AstroContainer.create({ streaming: true });
    const response = await container.renderToResponse(MessagesThreadPage, {
      request: new Request(
        `https://chatmo.localtest.me/messages/${MUTUAL_DID}`,
      ),
      params: { peer: MUTUAL_DID },
    });
    expect(response.status).toBe(200);
    const reader = response.body?.getReader();
    expect(reader).toBeTruthy();
    const decoder = new TextDecoder();
    let html = '';

    html = await readUntil(
      reader!,
      decoder,
      html,
      (text) =>
        text.includes('<head') &&
        text.includes('messages-topbar') &&
        text.includes('messages-skeleton'),
    );
    expect(html).toContain('messages-topbar');
    expect(html).toContain('messages-skeleton');
    expect(html).not.toContain('data-thread-stage');
    expect(fakeView.listDirectThread).toHaveBeenCalledTimes(1);

    resolveThread({
      items: [message(MUTUAL_DID, 'm1', 'Soup on Saturday?', 3)],
      errors: [],
    });

    html = await readRest(reader!, decoder, html);
    expect(html).toContain('data-thread-stage="thread"');
    expect(html).toContain('Soup on Saturday?');
    expect(html).toContain('name="text"');
    expect(html).toContain('Write a message');
    expect(html).toContain('Send message');
    expect(html).not.toContain('data-thread-stage="error"');
    // The thread bar stays the native MessagesTopBar without the shared
    // persisted top-bar key (no stale persisted bar can survive there).
    expect(html).not.toContain('app-topbar');
    expect(html).not.toContain('data-astro-transition-persist="topbar"');
  });
});


describe('D44 /messages enhanced POST boundary', () => {
  it.each([
    [false, 201],
    [true, 200],
  ])('returns %s replay as JSON status %s', async (replayed, status) => {
    const created = {
      repo: VIEWER_DID,
      rkey: SUBMISSION_ID,
      text: 'hello',
      createdAt: '2026-12-27T10:00:00.000Z',
      uri: `at:space/${VIEWER_DID}/space.chatmo.direct/dm-x/${SUBMISSION_ID}`,
      cid: 'bafkreimessage',
      replayed,
      validationStatus: 'valid',
    };
    const fakeView = makeView({ threadsPromise: Promise.resolve({ items: [], errors: [] }) });
    fakeView.sendDirectMessage = vi.fn(async () => created);
    mockState.viewer = { did: VIEWER_DID, view: fakeView };

    const response = await renderThread(
      threadRequest(
        formBody({ intent: 'send', text: 'hello', submissionId: SUBMISSION_ID }),
        { enhanced: true },
      ),
    );

    expectJsonResponse(response, status);
    const body = await response.json();
    expect(body).toMatchObject({
      kind: 'message-send',
      replayed,
      item: {
        repo: VIEWER_DID,
        rkey: SUBMISSION_ID,
        text: 'hello',
        createdAt: '2026-12-27T10:00:00.000Z',
        uri: created.uri,
        cid: 'bafkreimessage',
      },
    });
    expect(body.item).not.toHaveProperty('replayed');
    expect(body.item).not.toHaveProperty('validationStatus');
    expect(body.nextSubmissionId).toMatch(/^[234567a-z]{13}$/);
    expect(fakeView.sendDirectMessage).toHaveBeenCalledWith(
      VIEWER_DID,
      MUTUAL_DID,
      'hello',
      SUBMISSION_ID,
    );
  });

  it('returns 200 for an idempotent delete', async () => {
    const fakeView = makeView({ threadsPromise: Promise.resolve({ items: [], errors: [] }) });
    fakeView.deleteDirectMessage = vi.fn(async () => undefined);
    mockState.viewer = { did: VIEWER_DID, view: fakeView };

    const response = await renderThread(
      threadRequest(formBody({ intent: 'delete', rkey: SUBMISSION_ID }), { enhanced: true }),
    );

    expectJsonResponse(response, 200);
    expect(await response.json()).toEqual({
      kind: 'message-delete',
      rkey: SUBMISSION_ID,
      deleted: true,
    });
    expect(fakeView.deleteDirectMessage).toHaveBeenCalledWith(
      VIEWER_DID,
      MUTUAL_DID,
      SUBMISSION_ID,
    );
  });

  it.each([
    ['MalformedRequest', 400, 'invalid request body'],
    ['Unauthorized', 401, 'missing session'],
    ['Forbidden', 403, 'cross-origin request'],
  ])('returns fixed JSON %s status', async (name, status, scenario) => {
    const fakeView = makeView({ threadsPromise: Promise.resolve({ items: [], errors: [] }) });
    mockState.viewer = { did: VIEWER_DID, view: fakeView };
    if (scenario === 'missing session') mockState.viewer = null;
    const body = scenario === 'invalid request body'
      ? '{not-json'
      : formBody({ intent: 'send', text: 'hello', submissionId: SUBMISSION_ID });
    const headers: Record<string, string> | undefined =
      scenario === 'invalid request body'
        ? { 'content-type': 'application/json' }
        : scenario === 'cross-origin request'
          ? { 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' }
          : undefined;

    const response = await renderThread(threadRequest(body, { enhanced: true, headers }));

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
    expect(fakeView.sendDirectMessage).not.toHaveBeenCalled();
    expect(name).toBeTruthy();
  });

  it.each([
    [404, { error: 'SpaceNotFound' }, 'NotFound', 'resource not found'],
    [413, { name: 'PayloadTooLargeError' }, 'PayloadTooLarge', 'request body too large'],
    [503, { status: 503 }, 'ServiceUnavailable', 'service unavailable'],
  ])('maps send service failure to %s JSON', async (status, error, code, message) => {
    const fakeView = makeView({ threadsPromise: Promise.resolve({ items: [], errors: [] }) });
    fakeView.sendDirectMessage = vi.fn(async () => {
      throw error;
    });
    mockState.viewer = { did: VIEWER_DID, view: fakeView };

    const response = await renderThread(
      threadRequest(
        formBody({ intent: 'send', text: 'hello', submissionId: SUBMISSION_ID }),
        { enhanced: true },
      ),
    );

    expectJsonResponse(response, status);
    expect(await response.json()).toEqual({ error: code, message });
  });

  it('returns 503 when enhanced session lookup fails', async () => {
    mockState.resolveViewerError = new Error('session backend unavailable');

    const response = await renderThread(
      threadRequest(
        formBody({ intent: 'send', text: 'hello', submissionId: SUBMISSION_ID }),
        { enhanced: true },
      ),
    );

    expectJsonResponse(response, 503);
    expect(await response.json()).toEqual({
      error: 'ServiceUnavailable',
      message: 'session lookup failed',
    });
  });

  it('rejects an enhanced body larger than SMALL_BODY_LIMIT with 413', async () => {
    const fakeView = makeView({ threadsPromise: Promise.resolve({ items: [], errors: [] }) });
    mockState.viewer = { did: VIEWER_DID, view: fakeView };
    const oversized = 'x'.repeat(64 * 1024 + 1);

    const response = await renderThread(threadRequest(oversized, { enhanced: true }));

    expectJsonResponse(response, 413);
    expect(await response.json()).toEqual({
      error: 'PayloadTooLarge',
      message: 'request body too large',
    });
    expect(fakeView.sendDirectMessage).not.toHaveBeenCalled();
  });

  it('keeps ordinary native/no-JS send and delete as 302 redirects', async () => {
    const fakeView = makeView({ threadsPromise: Promise.resolve({ items: [], errors: [] }) });
    fakeView.sendDirectMessage = vi.fn(async () => message(VIEWER_DID, SUBMISSION_ID, 'hello', 0));
    fakeView.deleteDirectMessage = vi.fn(async () => undefined);
    mockState.viewer = { did: VIEWER_DID, view: fakeView };

    for (const body of [
      formBody({ intent: 'send', text: 'hello', submissionId: SUBMISSION_ID }),
      formBody({ intent: 'delete', rkey: SUBMISSION_ID }),
    ]) {
      const response = await renderThread(threadRequest(body));
      expect(response.status).toBe(302);
      expect(response.headers.get('location')).toBe(`/messages/${MUTUAL_DID}`);
    }
  });
});
