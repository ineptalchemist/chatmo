import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { describe, expect, it } from 'vitest';
import StoriesShell from './StoriesShell.astro';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

describe('shared D46 StoriesShell contract', () => {
  it('owns the shared topbar/stage/dock/morph markup and CSS for both story routes', async () => {
    const shell = await read('src/components/StoriesShell.astro');
    const stories = await read('src/pages/stories.astro');
    const preview = await read('src/pages/dev/story-carousel.astro');

    for (const page of [stories, preview]) {
      expect(page).toContain('StoriesShell');
      expect(page).toContain('<StoriesShell');
      expect(page).toContain('<StoryCarousel');
      expect(page).toContain('<StoriesTopBar');
      expect(page).not.toContain('class="morph-dock d46-dock-surface"');
      expect(page).not.toContain('data-morph-dock');
      expect(page).not.toContain('<MorphComposer');
      expect(page).not.toContain('<StoryDock');
      expect(page).not.toContain('.morph-dock {');
      expect(page).not.toContain('.morph-dock__reply {');
      expect(page).not.toContain('.stories-dock {');
      expect(page).not.toContain('.rail-body {');
      expect(page).not.toContain('.stories-screen {');
    }

    expect(shell).toContain("import MorphComposer from './MorphComposer.astro';");
    expect(shell).toContain("import StoryDock from './StoryDock.astro';");
    expect(shell).toContain('<slot name="skeleton" />');
    expect(shell).toContain('<slot name="overlay" />');
    expect(shell).toContain('<slot name="topbar" />');
    expect(shell).toContain('class="stories-dock"');
    expect(shell).toContain('class="morph-dock d46-dock-surface"');
    expect(shell).toContain('data-morph-dock');
    expect(shell).toContain('class="morph-dock__surface d46-dock-surface"');
    expect(shell).toContain('class="morph-dock__reply d46-morph-panel"');
    expect(shell).toContain('<MorphComposer');
    expect(shell).toContain('kind="reply"');
    expect(shell).toContain('<StoryDock');
    expect(shell).toContain('active="stories"');
    expect(shell).not.toContain('dockActive');

    for (const sharedCss of [
      '--stories-layout-h:',
      '--story-card-width:',
      '--stories-dock-bottom:',
      '--story-morph-open-w:',
      '--story-morph-duration:',
      '--story-morph-tab-motion:',
      '--story-morph-reply-motion:',
      '.stories-screen {',
      '.stories-screen > :global(.topbar)',
      '.stories-screen > :global(.rail-body)',
      '.stories-dock {',
      '.morph-dock {',
      '.morph-dock__surface {',
      '.morph-dock__reply {',
      '--sc-dock-scale:',
      '--sc-dock-delta,',
      'scaleX(var(--sc-dock-scale))',
      ':global(.story-carousel[data-state=\'expanded\'])',
      ':global(.story-carousel.is-rail-dragging)',
    ]) {
      expect(shell, sharedCss).toContain(sharedCss);
    }
  });

  it('owns keyboard/short-viewport rules while preview frame sizing stays local', async () => {
    const shell = await read('src/components/StoriesShell.astro');
    const stories = await read('src/pages/stories.astro');
    const preview = await read('src/pages/dev/story-carousel.astro');

    expect(shell).toContain(".stories-screen[data-keyboard-open='true'] .stories-dock");
    expect(shell).toContain('@media (max-height: 559px)');
    expect(shell).toContain('container-type: inline-size;');
    expect(stories).not.toContain("data-keyboard-open='true'");
    expect(stories).not.toContain('max-height: 559px');
    expect(stories).toContain('data-stories-stage');
    expect(stories).toContain('.stories-empty-wrap {');
    expect(preview).not.toContain('--story-morph');
    expect(preview).not.toContain('--story-dock-bottom');
    expect(preview).toContain('--stories-frame-h: var(--d46-preview-mobile-h);');
    expect(preview).toContain('--stories-frame-h: var(--d46-preview-desktop-h);');
    expect(preview).toContain("import StoriesShell from '../../components/StoriesShell.astro';");
    expect(preview).toContain('<StoriesShell preview');
    expect(preview).not.toContain('class="screen-dock"');
    expect(preview).not.toContain('class="carousel-body"');
    expect(preview).not.toContain(':global(.screen)');
  });

  it('renders the shared dock/reply composer with live/preview roots and id prefixes', async () => {
    const container = await AstroContainer.create();
    const liveHtml = await container.renderToString(StoriesShell, {
      props: { expanded: true },
    });
    expect(liveHtml).toContain('class="stories-screen app-shell stories-screen--expanded"');
    expect(liveHtml).toContain('data-stories-shell="live"');
    expect(liveHtml).toContain('data-morph-dock');
    expect(liveHtml).toContain('class="stories-dock"');
    expect(liveHtml).toContain('class="story-dock"');
    expect(liveHtml).toContain('data-morph-reply');
    expect(liveHtml).toContain('id="morph-reply"');
    expect(liveHtml).toContain('data-kind="reply"');
    expect(liveHtml).not.toContain('data-frame=');

    const previewHtml = await container.renderToString(StoriesShell, {
      props: { preview: true, frame: 'mobile', idPrefix: 'mobile-' },
    });
    expect(previewHtml).toContain(
      'class="stories-screen app-shell-surface stories-screen--preview"',
    );
    expect(previewHtml).toContain('data-stories-shell="preview"');
    expect(previewHtml).toContain('data-frame="mobile"');
    expect(previewHtml).toContain('id="mobile-morph-reply"');
    expect(previewHtml).toContain('id="mobile-story-chooser"');
    expect(previewHtml).toContain('data-morph-dock');
    expect(previewHtml).toContain('data-morph-reply');
  });
});
