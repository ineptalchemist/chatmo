import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { describe, expect, it } from 'vitest';
import MessagesHub from './MessagesHub.astro';
import { buildMessagesInboxView } from '../server/views/messages-view';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');
const NOW = '2026-12-21T18:00:00.000Z';
const PEER = 'did:plc:peer';

describe('D46 MessagesHub bare messages prototype', () => {
  it('renders the list directly without the messages heading row, + actions menu, or status row', async () => {
    const view = buildMessagesInboxView({
      now: NOW,
      threads: [
        {
          peerDid: PEER,
          lastMessageAt: '2026-12-21T17:58:00.000Z',
          lastMessage: {
            repo: PEER,
            rkey: 'm1',
            text: 'see you soon',
            createdAt: '2026-12-21T17:58:00.000Z',
            uri: 'at://peer/m1',
            cid: 'cid',
          },
          messages: [
            {
              repo: PEER,
              rkey: 'm1',
              text: 'see you soon',
              createdAt: '2026-12-21T17:58:00.000Z',
              uri: 'at://peer/m1',
              cid: 'cid',
            },
          ],
        },
      ],
      hasMutuals: true,
      mutualDids: [PEER],
      profiles: new Map([[PEER, { displayName: 'Bob', handle: 'bob.test' }]]),
    });

    const container = await AstroContainer.create();
    const html = await container.renderToString(MessagesHub, {
      props: { view, composePopoverId: 'compose-chooser', unreadCount: 3 },
    });

    expect(html).toContain('class="messages-hub');
    expect(html).toContain('messages-hub__rail');
    expect(html).toContain('messages-hub__soft-dot');
    expect(html).toContain('3 unread messages');
    expect(html).not.toContain('3 new');
    expect(html).toContain('data-hub-search-input');
    expect(html).toContain('placeholder="chats"');
    expect(html).not.toContain('placeholder="search');
    expect(html).toContain('data-hub-search-trigger');
    expect(html).toContain('aria-label="Search conversations"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('data-open="false"');
    expect(html).toContain('data-hub-search-field');
    expect(html).toContain('data-hub-search-clear');
    expect(html).toContain('data-hub-search-empty');
    expect(html).toContain('no matching conversations');
    expect(html).toContain('data-hub-search=');
    expect(html).toContain('friend-avatar__avatar');
    expect(html).toContain('sparkle-group--framed');
    expect(html).not.toContain('d45-avatar-spark');
    expect(html).toContain('friend-card__chat');
    expect(html).toContain('data-messages-conversations');
    expect(html).toContain('data-chat-collapse');
    expect(html).not.toContain('data-chat-back');
    expect(html).toContain('Bob');
    const runtime = await read('src/components/messages-hub.ts');
    expect(runtime).toContain('isDoubleTap');
    expect(runtime).toContain('SWIPE_COLLAPSE_PX');
    expect(runtime).toContain('applyListSearch');
    expect(runtime).toContain('resetListSearch');
    expect(runtime).toContain('setSearchOpen');
    expect(runtime).toContain('data-hub-search-trigger');
    expect(runtime).toContain("'.dock-recipients[data-recipient-searchable=\"true\"] a[data-recipient-did]'");
    expect(runtime).toContain('popover.hidePopover?.()');
    expect(runtime).not.toContain('panel.animate');
    expect(runtime).not.toContain('scale(');
    expect(runtime).toContain("messages-hub:send-state");
    expect(runtime).toContain('sendExpandedMessage');
    expect(runtime).toContain('deleteExpandedMessage');
    expect(runtime).toContain('data-chat-delete');
    expect(runtime).toContain('messages-hub:state-change');
    expect(runtime).toContain('messages-hub:focus-composer');
    expect(html).not.toContain('messages-heading-row');
    expect(html).not.toContain('friend-actions');
    expect(html).not.toContain('messages-status');
    expect(html).not.toContain('id="messages-heading"');
  });

  it('keeps search available with zero unread and exposes live viewer/action data', async () => {
    const peer = {
      peerDid: PEER,
      lastMessageAt: '2026-12-21T17:58:00.000Z',
      lastMessage: {
        repo: PEER,
        rkey: 'm1',
        text: 'see you soon',
        createdAt: '2026-12-21T17:58:00.000Z',
        uri: 'at://peer/m1',
        cid: 'cid',
      },
      messages: [
        {
          repo: PEER,
          rkey: 'm1',
          text: 'see you soon',
          createdAt: '2026-12-21T17:58:00.000Z',
          uri: 'at://peer/m1',
          cid: 'cid',
        },
      ],
    };
    const view = buildMessagesInboxView({
      now: NOW,
      threads: [peer],
      hasMutuals: true,
      mutualDids: [PEER],
      profiles: new Map([[PEER, { displayName: 'Bob', handle: 'bob.test' }]]),
    });
    const threadView = {
      kind: 'thread' as const,
      alerts: [],
      peer: {
        did: PEER,
        name: 'Bob',
        meta: '@bob.test',
        initial: 'B',
        tint: 'rose' as const,
        hasAvatar: false,
      },
      rows: [
        {
          repo: PEER,
          rkey: 'm1',
          uri: 'at://peer/m1',
          text: 'see you soon',
          createdAt: '2026-12-21T17:58:00.000Z',
          relativeTime: '2m',
          absoluteTime: 'Dec 21, 17:58',
          own: false,
          name: 'Bob',
          handle: '@bob.test',
          initial: 'B',
          tone: 'rose' as const,
          hasAvatar: false,
          groupStart: true,
          continuation: false,
          canDelete: false,
        },
      ],
      countLabel: '1 message',
      viewer: {
        did: 'did:plc:viewer',
        name: 'Alice',
        handle: '@alice.test',
        initial: 'A',
        tone: 'iris' as const,
        hasAvatar: false,
      },
    };

    const container = await AstroContainer.create();
    const html = await container.renderToString(MessagesHub, {
      props: {
        view,
        composePopoverId: 'compose-chooser',
        unreadCount: 0,
        conversationViews: [threadView],
        live: true,
      },
    });

    expect(html).toContain('messages-hub__micro--search-only');
    expect(html).not.toContain('messages-hub__soft-dot');
    expect(html).toContain('data-hub-search-trigger');
    expect(html).toContain('data-hub-live="true"');
    expect(html).toContain('data-viewer-did="did:plc:viewer"');
    expect(html).toContain('data-viewer-name="Alice"');
    expect(html).toContain('data-viewer-initial="A"');
    expect(html).toContain('"action":"/messages/did:plc:peer"');
    expect(html).toContain('data-chat-alert');
    expect(html).toContain('role="alert"');
  });

  it('keeps the prototype isolated in a dedicated dev preview route', async () => {
    const page = await read('src/pages/dev/messages-prototype.astro');
    expect(page).toContain("import MessagesShell from '../../components/MessagesShell.astro'");
    expect(page).toContain('<MessagesShell');
    const shell = await read('src/components/MessagesShell.astro');
    expect(shell).toContain("import MessagesHub from './MessagesHub.astro'");
    expect(shell).toContain('variant="messages"');
    const index = await read('src/pages/dev/index.astro');
    expect(index).toContain("href: '/dev/messages-prototype'");
  });
});
