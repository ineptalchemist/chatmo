import { beforeEach, describe, expect, it, vi } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';

// Replace only session/view resolution so the real pages render against a
// delayed fake SpaceView; avatar/blob helpers stay real.
const mockState = vi.hoisted(() => ({
  viewer: { did: 'did:plc:ownuser', view: undefined as unknown },
}));

vi.mock('../server/space-view', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../server/space-view')>();
  return {
    ...actual,
    resolveViewer: async () => mockState.viewer,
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

beforeEach(() => {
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
    expect(html).toContain('direct messages');
    expect(html).toContain('data-messages-stage="ready"');
    expect(html).toContain('Mutual');
    expect(html).toContain('Are you going to the market?');
    expect(html).toContain(`href="/messages/${MUTUAL_DID}"`);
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
