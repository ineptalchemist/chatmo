import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { describe, expect, it } from 'vitest';
import MessagesShell from './MessagesShell.astro';
import {
  buildComposeRecipientsView,
  buildMessagesInboxView,
} from '../server/views/messages-view';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');
const NOW = '2026-12-21T18:00:00.000Z';
const PEER = 'did:plc:peer';
const VIEWER = 'did:plc:viewer';

function inboxView() {
  return buildMessagesInboxView({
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
}

function threadView() {
  return {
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
      did: VIEWER,
      name: 'Alice',
      handle: '@alice.test',
      initial: 'A',
      tone: 'iris' as const,
      hasAvatar: false,
    },
  };
}

function recipientsView() {
  return buildComposeRecipientsView({
    mutuals: [PEER],
    threads: [],
    profiles: new Map([[PEER, { displayName: 'Bob', handle: 'bob.test' }]]),
  });
}

describe('D46 shared MessagesShell', () => {
  it('owns the common messages shell markup, dock morph and timing in one component', async () => {
    const shell = await read('src/components/MessagesShell.astro');
    for (const token of [
      "import AppTopBar from './AppTopBar.astro';",
      "import MessagesHub from './MessagesHub.astro';",
      "import MessagesSkeleton from './MessagesSkeleton.astro';",
      "import MorphComposer from './MorphComposer.astro';",
      "import StoryDock from './StoryDock.astro';",
      '<AppTopBar',
      '<MessagesHub',
      '<MessagesSkeleton />',
      '<MorphComposer',
      '<StoryDock',
      'class="messages-page"',
      'class="messages-inner"',
      'class="messages-stage"',
      'data-messages-stage={data.view.kind}',
      'data-morph-dock',
      'morph-dock d46-dock-surface',
      'morph-dock__composer d46-morph-panel',
      '--messages-dock-bottom:',
      '--messages-dock-bottom-keyboard:',
      '--messages-dock-clear-extra:',
      '--messages-dock-clear-keyboard:',
      '--messages-morph-duration: 400ms;',
      '--messages-morph-ease: cubic-bezier(0.33, 1, 0.68, 1);',
      '--messages-morph-open-w: min(600px, calc(100% - 20px));',
      '--messages-morph-tab-motion: 240ms cubic-bezier(0.33, 1, 0.68, 1);',
      'width var(--messages-morph-duration) var(--messages-morph-ease)',
      'opacity 180ms ease',
      'visibility 0s linear 160ms',
      'visibility 0s linear 180ms',
      'opacity 220ms ease 60ms',
      'transform 300ms var(--messages-morph-ease) 20ms',
      "data-keyboard-open='true'",
      ':global(.frame--keyboard)',
      ':global(html.keyboard-open)',
    ]) {
      expect(shell, token).toContain(token);
    }
    // Skeleton flushes before the resolved/streamed hub stage; the morph dock follows.
    expect(shell.indexOf('<MessagesSkeleton')).toBeLessThan(shell.indexOf('resolvedStage?.then'));
    expect(shell.indexOf('resolvedStage?.then')).toBeLessThan(shell.indexOf('<StoryDock'));
  });

  it('keeps live and prototype pages free of duplicated shell markup and CSS', async () => {
    const live = await read('src/pages/messages/index.astro');
    const prototype = await read('src/pages/dev/messages-prototype.astro');
    for (const token of [
      '<MessagesShell',
      'preview',
      'recipientSearch',
      'view: viewFor(screen)',
      'keyboard-sim',
    ]) {
      expect(prototype, token).toContain(token);
    }
    for (const token of [
      '<MessagesShell',
      'stream={hubPromise}',
      'viewerProfile={viewerProfilePromise}',
      'initMessagesLive()',
    ]) {
      expect(live, token).toContain(token);
    }
    for (const file of [
      'src/pages/messages/index.astro',
      'src/pages/dev/messages-prototype.astro',
    ]) {
      const source = await read(file);
      for (const duplicated of [
        'class="app-shell messages-screen"',
        'class="messages-dock"',
        'class="morph-dock d46-dock-surface"',
        'class="morph-dock__composer d46-morph-panel"',
        '.morph-dock {',
        '.morph-dock__composer {',
        '--messages-dock-bottom:',
        '--messages-dock-bottom-keyboard:',
        '--messages-morph-duration:',
        '--messages-morph-ease:',
        '--messages-morph-open-w:',
        '--messages-morph-tab-motion:',
        'width var(--messages-morph-duration) var(--messages-morph-ease)',
        '<MorphComposer',
        '<StoryDock',
        '<AppTopBar',
      ]) {
        expect(source, `${file} duplicates ${duplicated}`).not.toContain(duplicated);
      }
    }
  });

  it('renders resolved preview stage data with prefixed dock ids', async () => {
    const container = await AstroContainer.create();
    const html = await container.renderToString(MessagesShell, {
      props: {
        preview: true,
        viewer: {
          did: VIEWER,
          profile: { displayName: 'Alice', handle: 'alice.test' },
        },
        stage: {
          view: inboxView(),
          conversationViews: [threadView()],
          unreadCount: 3,
        },
        idPrefix: 'mobile-',
        recipients: recipientsView(),
        recipientSearch: true,
      },
    });

    expect(html).toContain('class="messages-screen app-shell-surface messages-screen--preview"');
    expect(html).toContain('data-messages-shell="preview"');
    expect(html).toContain('app-topbar--messages');
    expect(html).toContain('data-messages-stage="ready"');
    expect(html).toContain('3 unread messages');
    expect(html).toContain('id="mobile-morph-message"');
    expect(html).toContain('id="mobile-compose-chooser"');
    expect(html).toContain('data-morph-dock');
    expect(html).toContain('data-recipient-searchable="true"');
    expect(html).toContain('data-astro-transition-persist="topbar"');
    expect(html).toContain('data-astro-transition-persist="dock"');
    expect(html).not.toContain('data-hub-live="true"');
    expect(html).not.toContain('messages-skeleton');
  });

  it('passes live mode and default dock ids through to the hub and composer', async () => {
    const container = await AstroContainer.create();
    const html = await container.renderToString(MessagesShell, {
      props: {
        viewerDid: VIEWER,
        viewerProfile: Promise.resolve({ displayName: 'Alice', handle: 'alice.test' }),
        stage: {
          view: inboxView(),
          conversationViews: [threadView()],
        },
        composePopoverId: 'compose-chooser',
        live: true,
        recipients: recipientsView(),
        recipientSearch: true,
      },
    });

    expect(html).toContain('data-hub-live="true"');
    expect(html).toContain('id="morph-message"');
    expect(html).toContain('id="compose-chooser"');
    expect(html).toContain('data-viewer-did="did:plc:viewer"');
    expect(html).toContain('data-messages-conversations');
  });
});
