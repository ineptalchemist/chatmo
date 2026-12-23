import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

describe('mobile app shell foundation (#81, docs/design.md section 12)', () => {
  it('declares the edge-to-edge viewport, theme-color metas and viewport sync script', async () => {
    const base = await read('src/layouts/Base.astro');
    const head = base.slice(0, base.indexOf('</head>'));

    expect(head).toMatch(
      /<meta\s+name="viewport"\s+content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content"\s*\/>/,
    );
    expect(head).not.toMatch(/maximum-scale|user-scalable\s*=\s*no|user-scalable=no/i);
    expect(head).toContain(
      '<meta name="theme-color" content="#FAF4ED" media="(prefers-color-scheme: light)" />',
    );
    expect(head).toContain(
      '<meta name="theme-color" content="#191724" media="(prefers-color-scheme: dark)" />',
    );

    expect(head).toMatch(/<script\s+is:inline>/);
    expect(head).toContain('window.visualViewport');
    expect(head).toContain('Math.abs(vv.scale - 1) > 0.01');
    expect(head).toContain('--app-height');
    expect(head).toContain('--app-offset-top');
    expect(head).toContain('vv.addEventListener("resize"');
    expect(head).toContain('vv.addEventListener("scroll"');
  });

  it('locks the root document and defines .app-shell in global.css', async () => {
    const css = await read('src/styles/global.css');
    for (const declaration of [
      '--safe-top: env(safe-area-inset-top, 0px);',
      '--safe-right: env(safe-area-inset-right, 0px);',
      '--safe-bottom: env(safe-area-inset-bottom, 0px);',
      '--safe-left: env(safe-area-inset-left, 0px);',
      '--app-height: 100dvh;',
      '--app-offset-top: 0px;',
      'block-size: 100%;',
      'overflow: hidden;',
      'overscroll-behavior: none;',
      '-webkit-text-size-adjust: 100%;',
      '-webkit-tap-highlight-color: transparent;',
    ]) {
      expect(css, declaration).toContain(declaration);
    }

    const shell = css.match(/\.app-shell\s*\{([^}]+)\}/)?.[1] ?? '';
    expect(shell).toContain('position: fixed;');
    expect(shell).toContain('inset-inline: 0;');
    expect(shell).toContain('top: var(--app-offset-top, 0px);');
    expect(shell).toContain('display: flex;');
    expect(shell).toContain('flex-direction: column;');
    expect(shell).toContain('width: 100%;');
    expect(shell).toContain('height: 100vh;');
    expect(shell).toContain('height: 100dvh;');
    expect(shell).toContain('height: var(--app-height, 100dvh);');
    expect(shell).toContain('max-height: var(--app-height, 100dvh);');
    expect(shell).toContain('overflow: hidden;');
    expect(shell).toContain('overscroll-behavior: none;');
    expect(shell).toContain('background: var(--color-bg);');
    expect(shell).toContain('padding-inline: var(--safe-left) var(--safe-right);');
  });

  it('wraps every route root in .app-shell and keeps inner scrollers', async () => {
    const files = {
      stories: await read('src/pages/stories.astro'),
      friends: await read('src/pages/friends.astro'),
      index: await read('src/pages/index.astro'),
      errors: await read('src/components/ErrorScreen.astro'),
    };

    expect(files.stories).toContain("class:list={['app-shell', 'stories-screen'");
    expect(files.friends).toMatch(/<div class="app-shell">\s*<div class="page">/);
    expect(files.index).toMatch(/<div class="app-shell">\s*<div class="page">/);
    expect(files.errors).toContain('class="app-shell error-screen"');

    for (const [name, source] of Object.entries(files)) {
      expect(source, `${name} has an inner scroller`).toContain('overflow-y: auto');
      expect(source, `${name} contains overscroll`).toContain('overscroll-behavior: contain');
      expect(source, `${name} has no page min-height lock`).not.toMatch(
        /min-height:\s*100(?:svh|dvh|vh)/,
      );
    }
  });
});
