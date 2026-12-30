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

  it('persists only the shared nav pill across /stories <-> /messages swaps (D41 S2, D43)', async () => {
    const dock = await read('src/components/StoryDock.astro');
    // D43: the persist key lives on the `<nav class="dock">` pill only, so
    // both pages emit the same data-astro-transition-persist="dock" key while
    // the `.story-dock` wrapper and page-owned popovers are replaced.
    expect(dock).toMatch(/<nav class="dock" aria-label="Main menu" transition:persist="dock">/);
    expect(dock).not.toMatch(/<div class="story-dock" transition:persist/);
    expect(dock).toContain('data-dock-popover="camera"');
    expect(dock).toContain('data-dock-popover="compose"');
    // Persisted content is not refreshed: the dock runtime re-syncs tabs and
    // the centre mode from location.pathname, and closes open popovers.
    expect(dock).toContain("registerPageRuntime('dock'");
    expect(dock).toContain("doc.addEventListener('astro:after-swap', syncDock)");
    expect(dock).toContain("doc.addEventListener('astro:page-load', syncDock)");
    expect(dock).toContain("doc.addEventListener('astro:before-swap', closeDockPopovers)");

    // Both dock pages render the shared component with the live defaults;
    // /stories mounts StoryDock through the shared StoriesShell.
    const storiesPage = await read('src/pages/stories.astro');
    const storiesShell = await read('src/components/StoriesShell.astro');
    expect(storiesPage).toContain('<StoriesShell');
    expect(storiesShell).toContain('<StoryDock');
    expect(storiesShell).toContain('active="stories"');
    expect(storiesShell).not.toContain('dockActive');
    const messagesPage = await read('src/pages/messages/index.astro');
    const messagesShell = await read('src/components/MessagesShell.astro');
    expect(messagesPage).toContain("import MessagesShell from '../../components/MessagesShell.astro';");
    expect(messagesPage).toContain('recipients={composeRecipientsPromise}');
    expect(messagesPage).toContain('recipientSearch');
    expect(messagesShell).toContain('<StoryDock');
    expect(messagesShell).toContain('active="messages"');
    expect(messagesShell).toContain('recipients={recipients}');
    expect(messagesShell).toContain('recipientSearch={recipientSearch}');
  });

  it('persists the shared top bar across /stories, the /messages inbox and /profile (D41 S3)', async () => {
    const topbar = await read('src/components/AppTopBar.astro');
    expect(topbar).toContain('transition:persist="topbar"');
    expect(topbar).toContain("registerPageRuntime('topbar'");
    expect(topbar).toContain("doc.addEventListener('astro:page-load', syncTopbars)");
    expect(topbar).toContain("if (path.startsWith('/dev/')) return;");
    expect(topbar).toContain("button.setAttribute('aria-current', 'page')");
    expect(topbar).toContain("button.removeAttribute('aria-current')");
    expect(topbar).toContain("wordmarkHref = '/stories'");

    const stories = await read('src/pages/stories.astro');
    expect(stories).toContain('viewerProfile={viewerProfilePromise}');
    const storiesTopBar = await read('src/components/StoriesTopBar.astro');
    expect(storiesTopBar).toContain("import AppTopBar from './AppTopBar.astro';");
    expect(storiesTopBar).toContain('{closeHref ? (');

    const messages = await read('src/pages/messages/index.astro');
    const messagesShell = await read('src/components/MessagesShell.astro');
    expect(messages).toContain("import MessagesShell from '../../components/MessagesShell.astro';");
    expect(messagesShell).toContain("import AppTopBar from './AppTopBar.astro';");
    expect(messagesShell).toContain('<AppTopBar');
    expect(messagesShell).toContain('variant="messages"');

    const profile = await read('src/pages/profile.astro');
    const profileScreen = await read('src/components/ProfileScreen.astro');
    expect(profile).toContain("import ProfileScreen from '../components/ProfileScreen.astro';");
    expect(profileScreen).toContain("import AppTopBar from './AppTopBar.astro';");
    expect(profileScreen).toContain('variant="profile"');
    expect(profileScreen).toContain('current');

    // Thread and expanded-story bars stay native: no matching persist key.
    expect(await read('src/components/MessagesTopBar.astro')).not.toContain('transition:persist');
    expect(await read('src/pages/messages/[peer].astro')).toContain('<MessagesTopBar');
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
    ];
    for (const [file, pattern] of guarded) {
      expect(await read(file), file).toMatch(pattern);
    }
    // D44 comments progressively enhance only after their lazy list is loaded;
    // unloaded slides add the reload guard at submit time before ClientRouter runs.
    const commentBar = await read('src/components/CommentBar.astro');
    expect(commentBar).not.toContain('data-astro-reload');
    expect(commentBar).toContain('name="submissionId"');
    const commentRuntime = await read('src/components/story-expanded-carousel.ts');
    expect(commentRuntime).toContain("addEventListener('submit'");
    expect(commentRuntime).toContain("form.setAttribute('data-astro-reload', '')");
    expect(commentRuntime).toContain('capture: true');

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

  it('names only the wordmark, dock and dock centre icon for stable cross-document morphs', async () => {
    const wordmarkFiles = [
      'src/components/AppTopBar.astro',
      'src/components/StoriesTopBar.astro',
      'src/components/ErrorScreen.astro',
      'src/components/LoginLanding.astro',
    ];
    for (const file of wordmarkFiles) {
      const source = await read(file);
      expect(source, file).toMatch(/view-transition-name:\s*wordmark;/);
    }
    // D43: view-transition-name: dock moved from the page wrappers onto the
    // persisted nav pill; the dual camera/pencil icon group gets its own name.
    const dock = await read('src/components/StoryDock.astro');
    expect(dock).toMatch(/view-transition-name:\s*dock;/);
    expect(dock).toMatch(/view-transition-name:\s*dock-centre-icon;/);
    expect(await read('src/pages/stories.astro')).not.toMatch(/view-transition-name:\s*dock;/);
    expect(await read('src/pages/messages/index.astro')).not.toMatch(
      /view-transition-name:\s*dock;/,
    );
    expect(await read('src/pages/dev/messages.astro')).not.toMatch(
      /view-transition-name:\s*dock;/,
    );
    // D40: /profile renders no dock, so it must not name the dock snapshot.
    expect(await read('src/pages/profile.astro')).not.toMatch(/view-transition-name:\s*dock;/);

    // Keep the set tiny: no shared stylesheet declares a view-transition-name.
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
