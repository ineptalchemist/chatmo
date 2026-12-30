import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

function block(source: string, selector: string): string {
  const topLevel = source.indexOf(`\n  ${selector}`);
  const start = topLevel >= 0 ? topLevel + 1 : source.indexOf(selector);
  if (start < 0) return '';
  const open = source.indexOf('{', start);
  if (open < 0) return '';
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    if (source[index] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, index);
    }
  }
  return '';
}

describe('stories rail fluid contract (D45 / docs/design/stories-mobile.md)', () => {
  it('mounts the fluid D46 StoryCarousel inside the locked live /stories shell', async () => {
    const stories = await read('src/pages/stories.astro');
    const shell = await read('src/components/StoriesShell.astro');
    const screen = block(shell, '.stories-screen {');
    expect(screen).toContain('display: flex;');
    expect(screen).toContain('flex-direction: column;');
    expect(screen).not.toContain('overflow-y: auto');

    const railBody = block(shell, ':global(.rail-body) {');
    expect(railBody).toContain('flex: 1 1 auto;');
    expect(railBody).toContain('min-height: 0;');
    expect(railBody).toContain('display: flex;');
    expect(railBody).toContain('flex-direction: column;');

    expect(stories).toContain("import StoriesShell from '../components/StoriesShell.astro';");
    expect(stories).toContain('<StoriesShell expanded={storyTarget !== null}>');
    expect(stories).toContain('<StoryCarousel');
    expect(stories).toContain('viewerDid={did}');
    expect(shell).toContain('data-morph-dock');
    expect(stories).not.toContain('<StoryRail');
    expect(stories).not.toContain('min(var(--size-card-rail-mobile-w), calc(100vw');

    // The old D45 StoryRail reference component stays intact for the
    // deterministic /dev/stories preview.
    const reference = await read('src/components/StoryRail.astro');
    expect(reference).toContain('data-story-comments-href');
    expect(reference).toContain('class="story-rail"');
  });

  it('applies safe-area padding to the dock and inner scrollers to empty/composer states', async () => {
    const stories = await read('src/pages/stories.astro');
    const shell = await read('src/components/StoriesShell.astro');
    const composer = await read('src/components/StoryComposer.astro');
    const screen = block(shell, '.stories-screen {');
    expect(screen).toContain('--stories-dock-bottom:');
    expect(screen).toContain('var(--safe-bottom)');
    const dock = block(shell, '.stories-dock {');
    expect(dock).toContain('flex: none;');
    expect(dock).toContain('margin-top: auto;');
    expect(dock).toContain('padding: 0 0 var(--stories-dock-bottom);');

    const scrollers: [string, string][] = [
      ['src/pages/stories.astro', '.stories-empty-wrap {'],
      ['src/components/StoryComposer.astro', '.composer-scroll {'],
    ];
    for (const [file, selector] of scrollers) {
      const source = file.endsWith('stories.astro') ? stories : composer;
      const scroller = block(source, selector);
      expect(scroller, `${file} ${selector}`).toContain('flex: 1 1 auto;');
      expect(scroller, `${file} ${selector}`).toContain('min-height: 0;');
      expect(scroller, `${file} ${selector}`).toContain('overflow-y: auto;');
      expect(scroller, `${file} ${selector}`).toContain('overscroll-behavior: contain;');
      expect(scroller, `${file} ${selector}`).toContain('-webkit-overflow-scrolling: touch;');
      expect(scroller, `${file} ${selector}`).toContain('scroll-padding-bottom:');
    }

    const alerts = block(stories, '.stories-alerts {');
    expect(alerts).toContain('flex: none;');

    const storiesShell = await read('src/components/StoriesShell.astro');
    expect(storiesShell).toContain('@media (max-height: 559px)');
    expect(storiesShell).toContain('overflow-y: auto;');
    expect(stories).not.toContain('@media (max-height: 559px)');
  });

  it('drives the rail and card from one D45 fluid width variable with the 306:480 ratio', async () => {
    const rail = await read('src/components/StoryRail.astro');
    const storyRail = block(rail, '.story-rail {');
    expect(storyRail).toContain('--rail-card-w: var(');
    expect(storyRail).toContain('--story-card-width');
    expect(storyRail).toContain('--rail-pad: max(20px, calc((100cqw - var(--rail-card-w)) / 2));');
    expect(storyRail).toContain('display: flex;');
    expect(storyRail).toContain('align-items: center;');
    expect(storyRail).toContain('user-select: none;');

    const track = block(rail, '.rail-track {');
    expect(track).toContain('align-items: center;');
    expect(track).toContain('overscroll-behavior-x: contain;');
    expect(rail).not.toContain('calc(100vw');
    expect(rail).toContain('@media (max-height: 559px)');
    expect(rail).toContain('flex: 0 0 240px;');

    const card = await read('src/components/StoryCard.astro');
    const railCard = block(card, '.story-card--rail {');
    expect(railCard).toContain('width: var(--rail-card-w, 306px);');
    expect(railCard).toContain('height: auto;');
    expect(railCard).toContain('aspect-ratio: 306 / 480;');
    expect(railCard).not.toContain('100vw');
    expect(block(card, '.story-card {')).toContain('user-select: none;');
  });

  it('adds safe-area top padding to the top bar', async () => {
    const topBar = await read('src/components/StoriesTopBar.astro');
    const topbar = block(topBar, '.topbar {');
    expect(topbar).toContain('flex: none;');
    expect(topbar).toContain('var(--safe-top)');
  });
});
