import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

function block(source: string, selector: string): string {
  const start = source.indexOf(selector);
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

describe('stories rail fluid contract (#82, docs/design/stories-mobile.md section 12.1)', () => {
  it('makes the rail body a size container and keeps the shell locked', async () => {
    const stories = await read('src/pages/stories.astro');
    const screen = block(stories, '.stories-screen {');
    expect(screen).toContain('display: flex;');
    expect(screen).toContain('flex-direction: column;');
    expect(screen).not.toContain('overflow-y: auto');

    const railBody = block(stories, '.rail-body {');
    expect(railBody).toContain('flex: 0 1 512px;');
    expect(railBody).toContain('height: 512px;');
    expect(railBody).toContain('min-height: 0;');
    expect(railBody).toContain('display: flex;');
    expect(railBody).toContain('flex-direction: column;');
    expect(railBody).toContain('margin-top: var(--space-8);');
    expect(railBody).toContain('container-type: size;');
    expect(railBody).toContain('container-name: rail;');

    // Indicator reuses the shared container formula instead of 100vw.
    const indicator = block(stories, '.stories-indicator {');
    expect(indicator).toContain('--rail-card-w: min(');
    expect(indicator).toContain('calc(100cqw - 2 * var(--space-5))');
    expect(indicator).toContain('calc((100cqh - 32px) * 306 / 480)');
    expect(indicator).toContain('padding-inline: max(var(--space-5), calc((100% - var(--rail-card-w)) / 2));');
    expect(stories).not.toContain('min(var(--size-card-rail-mobile-w), calc(100vw');
  });

  it('applies safe-area padding to the dock and inner scrollers to empty/composer states', async () => {
    const stories = await read('src/pages/stories.astro');
    const composer = await read('src/components/StoryComposer.astro');
    const dock = block(stories, '.stories-dock {');
    expect(dock).toContain('flex: none;');
    expect(dock).toContain('margin-top: auto;');
    expect(dock).toContain('padding-bottom: calc(var(--space-4) + var(--safe-bottom));');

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

    expect(stories).toContain('@media (max-height: 559px)');
    expect(stories).toContain('overflow-y: auto;');
    expect(stories).toContain('calc(240px * 306 / 480)');
  });

  it('drives the rail and card from one container-width variable with the 306:480 ratio', async () => {
    const rail = await read('src/components/StoryRail.astro');
    const storyRail = block(rail, '.story-rail {');
    expect(storyRail).toContain('--rail-card-w: min(');
    expect(storyRail).toContain('calc(100cqw - 2 * var(--space-5))');
    expect(storyRail).toContain('calc((100cqh - 32px) * 306 / 480)');
    expect(storyRail).toContain('--rail-pad: max(0px, calc((100% - var(--rail-card-w)) / 2));');
    expect(storyRail).toContain('display: flex;');
    expect(storyRail).toContain('align-items: center;');
    expect(storyRail).toContain('flex: 1 1 auto;');
    expect(storyRail).toContain('height: 100%;');
    expect(storyRail).toContain('user-select: none;');

    const track = block(rail, '.rail-track {');
    expect(track).toContain('align-items: center;');
    expect(track).toContain('height: 100%;');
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
    expect(topbar).toContain('padding: calc(var(--space-6) + var(--safe-top)) var(--space-5) 0;');
  });
});
