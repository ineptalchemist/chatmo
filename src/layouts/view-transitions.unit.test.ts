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

  it('mounts Astro ClientRouter in Base with prefetch disabled and keeps inline scripts source-bundled', async () => {
    const base = await read('src/layouts/Base.astro');
    const head = base.slice(0, base.indexOf('</head>'));
    expect(base).toContain("import { ClientRouter } from 'astro:transitions';");
    expect(head).toContain('<ClientRouter />');

    const config = await read('astro.config.mjs');
    expect(config).toMatch(/\bprefetch:\s*false,/);
    expect(config).not.toMatch(/\bprefetch:\s*true/);

    // No server islands / speculation rules / prefetch link attrs; the
    // pre-existing inline viewport sync plus the bundled inner-scroll memory
    // entry (S0 #138) remain the only two script tags, with no external src
    // in the source.
    for (const forbidden of ['server-island', 'speculationrules', 'data-astro-prefetch']) {
      expect(base.toLowerCase(), forbidden).not.toContain(forbidden.toLowerCase());
    }
    expect(base.match(/<script\b/g)?.length).toBe(2);
    expect(base).toContain('is:inline');
    expect(base).not.toMatch(/<script[^>]+src=/);

    // The layout itself carries no persist directive: D41 S2 puts
    // `transition:persist` on the shared StoryDock component (asserted in the
    // dock test below), not on Base.
    expect(base).not.toContain('transition:persist');
  });

  it('persists the shared dock across /stories <-> /messages swaps (D41 S2)', async () => {
    const dock = await read('src/components/StoryDock.astro');
    // The persist key lives on the shared outer `.story-dock` element so both
    // pages emit the same `data-astro-transition-persist="dock"` key.
    expect(dock).toMatch(/<div class="story-dock" transition:persist="dock">/);
    // Persisted content is not refreshed: the dock runtime re-syncs the
    // active tab from location.pathname and closes an open chooser.
    expect(dock).toContain('__chatmoDockRuntime');
    expect(dock).toContain("document.addEventListener('astro:page-load'");
    expect(dock).toContain("document.addEventListener('astro:before-swap'");

    // Both dock pages render the shared component with the same default
    // composer ids so the persisted chooser keeps targeting the new page's
    // composer root (no idPrefix on live pages).
    expect(await read('src/pages/stories.astro')).toContain('<StoryDock active="stories" />');
    expect(await read('src/pages/messages/index.astro')).toContain('<StoryDock active="messages" />');
  });

  it('re-syncs the Base visualViewport inline vars after ClientRouter swaps', async () => {
    const base = await read('src/layouts/Base.astro');
    const head = base.slice(0, base.indexOf('</head>'));
    expect(head).toContain('document.addEventListener("astro:page-load"');
    expect(head).toContain('--app-height');
    expect(head).toContain('--app-offset-top');
  });

  it('guards full-document navigations with data-astro-reload on login/logout and fragment-redirect forms', async () => {
    const guarded: Array<[string, RegExp]> = [
      ['src/components/LoginLanding.astro', /<form[^>]*action="\/login"[^>]*data-astro-reload/],
      ['src/components/ProfileSettings.astro', /<form[^>]*action="\/logout"[^>]*data-astro-reload/],
      ['src/components/ErrorScreen.astro', /<form[^>]*action="\/logout"[^>]*data-astro-reload/],
      ['src/components/StoryComposer.astro', /<form[\s\S]*?class="composer-form"[\s\S]*?data-astro-reload/],
      ['src/components/CommentBar.astro', /<form[^>]*class="comment-bar"[^>]*data-astro-reload/],
    ];
    for (const [file, pattern] of guarded) {
      expect(await read(file), file).toMatch(pattern);
    }
    // Message/friend POST forms stay inline swaps (no data-astro-reload).
    for (const file of [
      'src/components/MessageComposer.astro',
      'src/components/MessageRow.astro',
      'src/components/ProfileFriendsIntro.astro',
      'src/components/ProfileCircleLists.astro',
    ]) {
      expect(await read(file), file).not.toContain('data-astro-reload');
    }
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
