import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

describe('D37 native cross-document view transitions and font preload (#107)', () => {
  it('opts into cross-document View Transitions in CSS with a reduced-motion guard', async () => {
    const css = await read('src/styles/global.css');
    expect(css).toMatch(/@view-transition\s*\{\s*navigation:\s*auto;\s*\}/);
    expect(css).toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*@view-transition\s*\{\s*navigation:\s*none;\s*\}\s*\}/,
    );
    // The guard is present alongside the existing transition/animation collapse.
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('transition-duration: 0.01ms !important;');
  });

  it('adds no ClientRouter, server islands or speculation/prefetch script', async () => {
    const base = await read('src/layouts/Base.astro');
    for (const forbidden of [
      'ClientRouter',
      'astro:transitions',
      'transition:persist',
      'server-island',
      'speculationrules',
      'prefetch',
    ]) {
      expect(base.toLowerCase(), forbidden).not.toContain(forbidden.toLowerCase());
    }
    // The pre-existing inline viewport sync plus the bundled inner-scroll
    // memory entry (src/layouts/scroll-memory.ts, S0 #138); still no
    // router/islands/speculation and no external src in the source.
    expect(base.match(/<script\b/g)?.length).toBe(2);
    expect(base).toContain('is:inline');
    expect(base).not.toMatch(/<script[^>]+src=/);
  });

  it('names only the wordmark and dock for stable cross-document morphs', async () => {
    const wordmarkFiles = [
      'src/components/StoriesTopBar.astro',
      'src/components/ErrorScreen.astro',
      'src/components/LoginLanding.astro',
      'src/pages/profile.astro',
    ];
    for (const file of wordmarkFiles) {
      const source = await read(file);
      expect(source, file).toMatch(/view-transition-name:\s*wordmark;/);
    }
    expect(await read('src/pages/stories.astro')).toMatch(/view-transition-name:\s*dock;/);
    expect(await read('src/pages/messages/index.astro')).toMatch(/view-transition-name:\s*dock;/);
    // D40: /profile renders no dock, so it must not name the dock snapshot.
    expect(await read('src/pages/profile.astro')).not.toMatch(/view-transition-name:\s*dock;/);

    // Keep the set tiny: no other files declare a view-transition-name.
    const globalCss = await read('src/styles/global.css');
    expect(globalCss).not.toContain('view-transition-name');
  });

  it('preloads Space Mono Bold plus the DM Mono Regular/Medium weights used above the fold', async () => {
    const base = await read('src/layouts/Base.astro');
    const head = base.slice(0, base.indexOf('</head>'));
    for (const font of [
      'SpaceMono-Bold.woff2',
      'DMMono-Regular.woff2',
      'DMMono-Medium.woff2',
    ]) {
      expect(head).toContain(
        `<link rel="preload" href="/fonts/${font}" as="font" type="font/woff2" crossorigin />`,
      );
    }
    expect(head.match(/rel="preload"/g)?.length).toBe(3);

    const globalCss = await read('src/styles/global.css');
    expect(globalCss.match(/font-display:\s*swap;/g)?.length).toBe(4);
    expect(globalCss).not.toMatch(/fonts\.googleapis|fonts\.gstatic/i);
  });
});
