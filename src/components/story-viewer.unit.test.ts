import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { describe, expect, it } from 'vitest';
import StoryViewerDialog from './StoryViewerDialog.astro';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

const VIEWER_DID = 'did:plc:viewer';
const OTHER_DID = 'did:plc:friend';
const NOW = Date.parse('2026-12-28T12:00:00Z');

function fixtureSlide() {
  const nowIso = new Date(NOW - 5 * 60_000).toISOString();
  return {
    story: {
      repo: OTHER_DID,
      rkey: 'story1',
      text: 'morning fog',
      image: { cid: 'cid-image', mimeType: 'image/png', size: 10 },
      createdAt: nowIso,
      expiresAt: new Date(NOW + 3 * 60 * 60_000).toISOString(),
      uri: `at:space/${OTHER_DID}/space.chatmo.community/self/${OTHER_DID}/space.chatmo.story/story1`,
      cid: 'cid-story',
      author: { displayName: 'Gia', handle: 'gia.test' },
    },
    own: false,
    comments: [
      {
        repo: OTHER_DID,
        rkey: 'c1',
        storyUri: 'at://story1',
        text: 'left side reply',
        createdAt: nowIso,
        expiresAt: new Date(NOW + 3 * 60 * 60_000).toISOString(),
        author: { displayName: 'Gia' },
      },
      {
        repo: VIEWER_DID,
        rkey: 'c2',
        storyUri: 'at://story1',
        text: 'right side reply',
        createdAt: new Date(NOW - 60_000).toISOString(),
        expiresAt: new Date(NOW + 3 * 60 * 60_000).toISOString(),
        author: { displayName: 'You' },
      },
    ],
  };
}

describe('D45 story chat comments/chat-room mode toggle', () => {
  it('renders the comment icon toggle instead of the author/your-story pill and marks own comments', async () => {
    const container = await AstroContainer.create();
    const html = await container.renderToString(StoryViewerDialog, {
      props: {
        slides: [fixtureSlide() as never],
        now: NOW,
        viewerDid: VIEWER_DID,
      },
    });

    expect(html).toContain(`data-viewer-did="${VIEWER_DID}"`);
    expect(html).toContain('data-chat-mode="comments"');
    expect(html).not.toContain('expanded-chat-author');
    expect(html).not.toContain('story-viewer__chat-author');
    expect(html).toContain('id="expanded-chat-mode"');
    expect(html).toContain('aria-controls="expanded-story-chat-list"');
    expect(html).toContain('aria-pressed="false"');
    // Progressive enhancement: the toggle only appears once the JS runtime binds it.
    expect(html).toMatch(/id="expanded-chat-mode"[^>]*\bhidden\b/);
    expect(html).toContain('data-own="false"');
    expect(html).toContain('data-own="true"');

    const otherIndex = html.indexOf('data-own="false"');
    const ownIndex = html.indexOf('data-own="true"');
    expect(otherIndex).toBeGreaterThan(-1);
    expect(ownIndex).toBeGreaterThan(otherIndex);
    expect(html).toContain('left side reply');
    expect(html).toContain('right side reply');
  });

  it('passes the signed-in viewer DID from /stories into the live carousel', async () => {
    const stories = await read('src/pages/stories.astro');
    expect(stories).toMatch(/<StoryCarousel[\s\S]*viewerDid=\{did\}/);
    expect(stories).toMatch(/<StoryCarousel[\s\S]*live/);
  });

  it('styles room mode as a left/right speaker chat while keeping comments mode as the default list', async () => {
    const component = await read('src/components/StoryViewerDialog.astro');
    expect(component).toContain('.story-viewer__chat[data-chat-mode="room"] .story-viewer__chat-list');
    expect(component).toContain(
      '.story-viewer__chat[data-chat-mode="room"] .story-viewer__chat-list :global(.story-viewer__chat-item[data-own="true"])',
    );
    expect(component).toContain('flex-direction: row-reverse;');
    expect(component).toContain(
      '.story-viewer__chat-list :global(.story-viewer__chat-item[data-own="true"] .story-viewer__chat-avatar)',
    );
    expect(component).toContain('display: none;');
    expect(component).toContain(
      '.story-viewer__chat[data-chat-mode="room"] .story-viewer__chat-list :global(.story-viewer__chat-item-copy)',
    );
    expect(component).toContain(
      '.story-viewer__chat[data-chat-mode="room"] .story-viewer__chat-list :global(.story-viewer__chat-item[data-own="true"] .story-viewer__chat-item-copy)',
    );
    expect(component).toContain('border-radius: 16px 16px 5px 16px;');
    expect(component).toContain('.story-viewer__chat-mode[hidden]');
  });

  it('wires own-comment identity, lazy comments, submissions and the toggle state in the runtime', async () => {
    const runtime = await read('src/components/story-viewer.ts');
    expect(runtime).toContain('own: boolean;');
    expect(runtime).toContain('li.dataset.own = item.own ? \'true\' : \'false\';');
    expect(runtime).toContain('const viewerDid = dialog.dataset.viewerDid || \'\';');
    expect(runtime).toContain('own: Boolean(viewerDid && c.repo === viewerDid)');
    expect(runtime).toContain('own: true,');
  });

  it('uses the authenticated lazy-comments API and toggles comments/room with aria state', async () => {
    const runtime = await read('src/components/story-viewer.ts');
    expect(runtime).not.toContain('/stories/comments?story=');
    expect(runtime).toContain('`/api/stories/comments?uri=${encodeURIComponent(slide.uri)}&cid=${encodeURIComponent(slide.cid)}`');
    expect(runtime).toContain('chat.dataset.chatMode = mode;');
    expect(runtime).toContain('chatModeBtn.hidden = false;');
    expect(runtime).toContain("chatModeBtn.setAttribute('aria-pressed', inRoom ? 'true' : 'false');");
    expect(runtime).toContain("chatList.setAttribute('aria-label', inRoom ? 'Story chat' : 'Story comments');");
    expect(runtime).toContain(
      "chatModeBtn?.addEventListener(\n    'click',\n    () => setChatMode(chatMode === 'comments' ? 'room' : 'comments'),",
    );
  });
});
