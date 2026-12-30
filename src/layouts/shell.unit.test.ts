import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

describe('mobile app shell foundation (#81, docs/design/mobile-shell.md section 12)', () => {
  it('declares the edge-to-edge viewport, theme-color metas and viewport sync script', async () => {
    const base = await read('src/layouts/Base.astro');
    const head = base.slice(0, base.indexOf('</head>'));

    expect(head).toMatch(
      /<meta\s+name="viewport"\s+content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-visual"\s*\/>/,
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
    expect(head).toContain('root.classList.add("js");');
    expect(head).toContain('--app-height');
    expect(head).toContain('--app-offset-top');
    expect(head).toContain('--keyboard-inset');
    expect(head).toContain('root.dataset.keyboardOpen');
    expect(head).toContain('vv.addEventListener("resize"');
    expect(head).toContain('vv.addEventListener("scroll"');
    expect(head).toContain(
      'document.body?.classList.contains("story-viewer-open")',
    );
    // D41: one document astro:page-load listener re-runs sync after swaps
    // (Astro replaces the <html> attributes, wiping the inline vars).
    expect(head).toContain('document.addEventListener("astro:page-load"');
    expect(head).toContain('frame = 0;');
  });

  it('keeps focused fields visible and bottom-pinned scrollers anchored across keyboards', async () => {
    const base = await read('src/layouts/Base.astro');
    expect(base).toContain("import { startKeyboardReveal } from './keyboard-reveal';");
    expect(base).toContain('startKeyboardReveal();');
    expect(base).toContain('document.addEventListener("focusin", queue);');
    expect(base).toContain('root.dataset.keyboardOpen = keyboardOpen ? "true" : "false";');

    const reveal = await read('src/layouts/keyboard-reveal.ts');
    expect(reveal).toContain("document.addEventListener('focusin'");
    expect(reveal).toContain("window.visualViewport?.addEventListener('resize'");
    expect(reveal).toContain('function revealFocusedField');
    expect(reveal).toContain('function restorePinned');
    expect(reveal).toContain('nearBottom(el)');
    for (const selector of [
      '.page',
      '.thread-scroll',
      '.chat-scroll',
      '.composer-scroll',
      '.messages-hub__chat-scroll',
      '.story-carousel__chat-list',
    ]) {
      expect(reveal, selector).toContain(selector);
    }
    expect(reveal).not.toContain('.messages-hub__rail');
    expect(reveal).not.toContain('.rail-body');

    const stories = await read('src/pages/stories.astro');
    const storiesShell = await read('src/components/StoriesShell.astro');
    expect(storiesShell).toContain('--shell-height,');
    expect(storiesShell).toContain('--app-height, 100dvh');
    expect(storiesShell).toContain('--sc-viewport-h: var(--stories-layout-h);');
    expect(storiesShell).toContain(".stories-screen:not([data-keyboard-open='true'])");
    expect(storiesShell).toContain(".stories-screen[data-keyboard-open='true'] .stories-dock");
    expect(storiesShell).toContain('flex: 0 0 auto;');
    expect(stories).not.toContain(".stories-screen:not([data-keyboard-open='true'])");

    const storiesLive = await read('src/components/stories-live.ts');
    expect(storiesLive).toContain('pinnedLayoutHeight');
    expect(storiesLive).toContain('restingShellHeight');
    expect(storiesLive).toContain('--stories-layout-h');
    expect(storiesLive).toContain('--sc-host-h');

    const messagesLive = await read('src/components/messages-live.ts');
    expect(messagesLive).toContain('visibleBottom');
    expect(messagesLive).toContain('keyboardOpen');
  });

  it('wires the inner-scroll memory entry after main (#138, S0)', async () => {
    const base = await read('src/layouts/Base.astro');
    expect(base).toContain("import { startScrollMemory } from './scroll-memory';");
    expect(base).toContain("import { startKeyboardReveal } from './keyboard-reveal';");
    expect(base).toContain('startScrollMemory();');
    expect(base).toContain('startKeyboardReveal();');
    const memory = await read('src/layouts/scroll-memory.ts');
    expect(memory).toContain('sessionStorage');
    for (const selector of [
      '.messages-page',
      '.thread-scroll',
      '.rail-track',
      '.stories-empty-wrap',
      '.rail-body',
      '.composer-scroll',
      '.chat-scroll',
      '.page',
    ]) {
      expect(memory, selector).toContain(`'${selector}'`);
    }
    // D41: swap-aware flush/restore for ClientRouter navigations.
    expect(memory).toContain("doc.addEventListener('astro:before-swap'");
    expect(memory).toContain("doc.addEventListener('astro:page-load'");
    expect(memory).toContain('let currentKey = key();');
    expect(memory).toContain('storage.set(currentKey, serializeScrollEntry(collect()));');
    expect(memory).toContain('stopRestore');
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
      '--keyboard-inset: 0px;',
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
    expect(shell).toContain('padding-inline: var(--safe-left) var(--safe-right);');
    const surface = css.match(/\.app-shell,\s*\.app-shell-surface\s*\{([^}]+)\}/)?.[1] ?? '';
    expect(surface).toContain('background: var(--color-bg);');
    expect(surface).toContain('background-color: var(--shell, var(--color-bg));');
    expect(surface).toContain('var(--grain-fine),');
  });

  it('wraps every route root in .app-shell and keeps inner scrollers', async () => {
    const files = {
      stories: await read('src/pages/stories.astro'),
      profile: await read('src/pages/profile.astro'),
      profileScreen: await read('src/components/ProfileScreen.astro'),
      friends: await read('src/pages/friends.astro'),
      index: await read('src/components/LoginLanding.astro'),
      errors: await read('src/components/ErrorScreen.astro'),
    };

    expect(files.stories).toContain('<StoriesShell expanded={storyTarget !== null}>');
    const storiesShell = await read('src/components/StoriesShell.astro');
    expect(storiesShell).toContain("'stories-screen'");
    expect(storiesShell).toContain("'app-shell': !preview");
    expect(storiesShell).toContain("'app-shell-surface': preview");
    expect(files.profile).toContain("import ProfileScreen from '../components/ProfileScreen.astro';");
    expect(files.profileScreen).toContain("'profile-screen'");
    expect(files.profileScreen).toContain("'app-shell': !preview");
    expect(files.profileScreen).toContain("'profile-screen--preview': preview");
    expect(files.profileScreen).toMatch(/<div class="page">/);
    expect(files.friends).toContain("Astro.redirect('/profile')");
    expect(files.index).toMatch(/<div class="app-shell">\s*<div class="page">/);
    expect(files.errors).toContain('class="app-shell error-screen"');

    // /friends is now a redirect; the profile hub owns the scrolling shell.
    const scrolled = {
      stories: files.stories,
      profile: files.profileScreen,
      index: files.index,
      errors: files.errors,
    };
    for (const [name, source] of Object.entries(scrolled)) {
      expect(source, `${name} has an inner scroller`).toContain('overflow-y: auto');
      expect(source, `${name} contains overscroll`).toContain('overscroll-behavior: contain');
      expect(source, `${name} has no page min-height lock`).not.toMatch(
        /min-height:\s*100(?:svh|dvh|vh)/,
      );
    }
  });
});

describe('secondary screens inner scrolls and safe areas (#84, D40)', () => {
  it('profile page scrolls inside the shell and renders no dock (D40)', async () => {
    const profile = await read('src/pages/profile.astro');
    const profileScreen = await read('src/components/ProfileScreen.astro');
    const profileIntro = await read('src/components/ProfileFriendsIntro.astro');

    const pageRule = profileScreen.match(/\n  \.page\s*\{([^}]+)\}/)?.[1] ?? '';
    for (const declaration of [
      'flex: 1 1 auto;',
      'min-height: 0;',
      'max-width: var(--size-viewport-desktop);',
      'margin: 0 auto;',
      'padding: var(--profile-page-pad-top) var(--profile-page-pad-x) var(--profile-page-pad-bottom);',
      'overflow-y: auto;',
      'overscroll-behavior: contain;',
      '-webkit-overflow-scrolling: touch;',
      'scroll-padding-bottom: var(--profile-page-pad-bottom);',
    ]) {
      expect(pageRule, declaration).toContain(declaration);
    }
    for (const fallback of [
      'calc(22px + var(--safe-top))',
      'var(--space-5)',
      'var(--space-6)',
      'calc(var(--space-8) + var(--safe-top))',
      'var(--size-gutter-desktop)',
      'calc(var(--space-12) + var(--safe-bottom))',
    ]) {
      expect(profileScreen, fallback).toContain(fallback);
    }
    expect(pageRule).not.toContain('112px');

    // D40 retired the link-mode dock and its .friends-dock footer row: the
    // .page scroll fills the shell, no dock clearance, no dock view-transition
    // name on /profile.
    expect(profile).not.toContain('friends-dock');
    expect(profile).not.toContain('StoryDock');
    expect(profile).not.toMatch(/view-transition-name:\s*dock;/);
    expect(await read('src/components/StoryDock.astro')).not.toContain('libraryHref');

    expect(profile).not.toMatch(/padding:\s*22px\s+20px\s+112px/);
    expect(profile).not.toContain('padding: 32px 56px 132px');
    expect(profileIntro).toContain('autocorrect="off"');
    expect(profileIntro).toContain('enterkeyhint="send"');
  });

  it('login page scrolls inside the shell with safe-area padding and keyboard hints', async () => {
    const index = await read('src/components/LoginLanding.astro');
    const pageRule = index.match(/\n  \.page\s*\{([^}]+)\}/)?.[1] ?? '';
    for (const declaration of [
      'flex: 1 1 auto;',
      'min-height: 0;',
      'width: 100%;',
      'max-width: var(--size-viewport-desktop);',
      'margin: 0 auto;',
      'padding: calc(22px + var(--safe-top)) var(--space-5) calc(50px + var(--safe-bottom));',
      'overflow-y: auto;',
      'overscroll-behavior: contain;',
      '-webkit-overflow-scrolling: touch;',
    ]) {
      expect(pageRule, declaration).toContain(declaration);
    }
    expect(index).not.toMatch(/min-height:\s*100svh/);
    expect(index).toContain('autocomplete="username"');
    expect(index).toContain('autocapitalize="none"');
    expect(index).toContain('autocorrect="off"');
    expect(index).toContain('spellcheck="false"');
    expect(index).toContain('enterkeyhint="go"');
  });

  it('error screen uses the shell lock with a flex inner-scrolling stage and safe padding', async () => {
    const error = await read('src/components/ErrorScreen.astro');
    const stageRule = error.match(/\n  \.error-stage\s*\{([^}]+)\}/)?.[1] ?? '';
    for (const declaration of [
      'display: flex;',
      'flex: 1 1 auto;',
      'min-height: 0;',
      'padding: calc(var(--space-12) + var(--safe-top)) var(--space-5)',
      'calc(var(--space-12) + var(--safe-bottom));',
      'overflow-y: auto;',
      'overscroll-behavior: contain;',
      '-webkit-overflow-scrolling: touch;',
    ]) {
      expect(stageRule, declaration).toContain(declaration);
    }
    expect(error).not.toMatch(/min-height:\s*100(?:svh|dvh|vh)/);
    expect(error).toContain('min-height: var(--size-hit-target);');
    expect(error).toContain('width: min(var(--size-card-expanded-mobile-w), 100%);');
    expect(error).toContain('margin: auto;');
    expect(error).toContain('class="app-shell error-screen"');
  });
});
