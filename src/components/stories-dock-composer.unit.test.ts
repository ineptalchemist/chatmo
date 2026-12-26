import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

describe('D40 main-menu dock: tab bar, camera chooser and composer popup contract', () => {
  it('dock is a two-tab main-menu nav with the camera popover chooser and no gallery/friends labels or hint copy', async () => {
    const dock = await read('src/components/StoryDock.astro');

    // Two plain links plus the centre camera button; no D35 labels, no
    // hint copy, no link mode and no ?compose=1 fallback link in the dock.
    expect(dock).not.toMatch(/>\s*gallery\s*</);
    expect(dock).not.toMatch(/>\s*friends\s*</);
    expect(dock).not.toContain('href="/friends"');
    expect(dock).not.toContain('?compose=1');
    expect(dock).not.toContain('dock-hint');
    expect(dock).not.toContain('tap to share');
    expect(dock).not.toContain('click to share');
    expect(dock).not.toContain('libraryHref');
    expect(dock).not.toContain('cameraHref');

    // Active tab: aria-current="page" plus the 0.25rem berry dot (never the
    // only signal); the inactive tab stays muted.
    expect(dock).toContain(`active?: 'stories' | 'messages';`);
    expect(dock).toContain(`aria-current={active === 'stories' ? 'page' : undefined}`);
    expect(dock).toContain(`aria-current={active === 'messages' ? 'page' : undefined}`);
    expect(dock).toContain('aria-current');
    expect(dock).toContain('.dock-tab[aria-current=\'page\'] .dock-tab-dot {');
    expect(dock).toContain('var(--size-dock-active-dot)');

    // The camera button is a native popover trigger; the chooser card holds
    // two label rows wrapping hidden file inputs that feed StoryComposer.
    expect(dock).toContain('popover');
    expect(dock).toContain('popovertarget={chooserId}');
    expect(dock).toContain('aria-haspopup="dialog"');
    expect(dock).toContain('chooserOpen');
    expect(dock).toContain('>take a photo</span>');
    expect(dock).toContain('>choose from gallery</span>');
    expect(dock).toContain('data-composer-library');
    expect(dock).toContain('data-composer-camera');
    expect(dock).toContain('capture="environment"');
    expect(dock.match(/accept="image\/jpeg,image\/png,image\/webp"/g)?.length).toBe(2);
    expect(dock).toContain('type="file"');
    expect(dock).toContain('name="image"');
    expect(dock).toContain('form={formId}');
    expect(dock).toContain('data-composer-trigger="gallery"');
    expect(dock).toContain('data-composer-trigger="camera"');
    expect(dock).toContain('data-composer-input');
    expect(dock).toContain('data-composer-target={composerId}');
    expect(dock.match(/<label/g)?.length).toBe(2);

    // Rem/fluid geometry (D40): fluid width token on a 1fr auto 1fr grid,
    // 4rem pill, 3.5rem camera, 2rem pill radius, concave cradle kept.
    expect(dock).toContain('grid-template-columns: 1fr auto 1fr;');
    expect(dock).toContain('width: var(--size-dock-w);');
    expect(dock).toContain('height: var(--size-dock-h);');
    expect(dock).toContain('border-radius: var(--radius-dock);');
    expect(dock).toContain('width: var(--size-camera-button);');
    expect(dock).toContain('font-size: var(--typography-size-body);');
    expect(dock).toContain('background: var(--color-bg);');
    expect(dock).not.toContain('224');
    expect(dock).not.toContain('56px');
    expect(dock).not.toContain('64px');
  });

  it('keeps one hidden file-input rule and relies on the global visually-hidden pattern', async () => {
    const dock = await read('src/components/StoryDock.astro');
    expect(dock.match(/^\s*\.dock-file-input\s*\{/gm)?.length).toBe(1);
    expect(dock).not.toContain('.chooser-row input.dock-file-input');
    const inputRule = dock.match(/^\s*\.dock-file-input\s*\{([^}]+)\}/m)?.[1] ?? '';
    expect(inputRule).toContain('clip-path: inset(50%);');
    expect(inputRule).toContain('position: absolute;');
    const globalCss = await read('src/styles/global.css');
    expect(globalCss).toMatch(/^\.visually-hidden\s*\{/m);
  });

  it('composer is an in-page dialog popup with preview, caption, Post/Cancel and D32 lock/id', async () => {
    const composer = await read('src/components/StoryComposer.astro');

    expect(composer).toContain('role="dialog"');
    expect(composer).toContain('aria-modal="true"');
    expect(composer).toContain('aria-labelledby={headingId}');
    expect(composer).toContain('data-open={open ? \'true\' : undefined}');
    expect(composer).toContain('.story-composer[data-open=\'true\']');
    expect(composer).toContain('data-composer-preview');
    expect(composer).toContain('data-composer-preview-img');
    expect(composer).toContain('name=\"intent\" value=\"story\"');
    expect(composer).toContain('name=\"submissionId\"');
    expect(composer).toContain('maxlength=\"200\"');
    expect(composer).toContain('accept=\"image/jpeg,image/png,image/webp\"');
    expect(composer).toContain('Post story');
    expect(composer).toContain('Cancel');
    expect(composer).toContain('data-composer-cancel');
    expect(composer).toContain('role=\"alert\"');

    // D41 submit lock and bfcache reset retained, now on astro:page-load
    // idempotent per-root init with once-registered global listeners.
    expect(composer).toContain('data-submitting');
    expect(composer).toContain('aria-busy');
    expect(composer).toContain('button.disabled = true');
    expect(composer).toContain("button.setAttribute('aria-disabled', 'true')");
    expect(composer).toContain("window.addEventListener('pageshow'");
    expect(composer).toContain("if (!event.persisted) return");
    expect(composer).toContain('data-astro-reload');
    expect(composer).toContain("document.addEventListener('astro:page-load'");
    expect(composer).toContain('root.dataset.composerReady = \'true\'');
    expect(composer).toContain('data-composer-trigger');
    expect(composer).toContain('composerRootFor');
    expect(composer).toContain('composerRuntime.globalsBound');
    expect(composer).toContain('__chatmoComposerRuntime');
    // No per-trigger or per-input binding loop survives from the one-shot init.
    expect(composer).not.toContain('composerRoots');
    expect(composer).not.toContain('for (const trigger of triggers)');
    expect(composer).not.toContain('for (const input of inputs)');

    // Progressive browser-native script only: no client framework, no fetch,
    // no external URLs; popup open/close via inline tiny vanilla script.
    expect(composer).not.toMatch(/https?:\/\//i);
    expect(composer).not.toContain('fetch(');
    expect(composer).not.toMatch(/from ['\"](?:react|vue|svelte|solid)/i);
    expect(composer).toContain('URL.createObjectURL(file)');
    expect(composer).toContain('URL.revokeObjectURL');
    expect(composer).toContain('finePointer.matches');
    expect(composer).toContain("event.key !== 'Escape'");

    // D40: chooser popovers close themselves when a row picks a photo or the
    // fine-pointer trigger opens the popup over the dock.
    expect(composer).toContain("input.closest('[popover]')");
    expect(composer).toContain("chooser?.matches(':popover-open')");
    expect(composer.match(/chooser\.hidePopover\?\.\(\)/g)?.length).toBe(2);

    // Popup panel is a locked-shell overlay with an inner scroller; desktop
    // keeps the file selector while mobile preview replaces it after a pick.
    expect(composer).toContain('position: absolute;');
    expect(composer).toContain('inset: 0;');
    expect(composer).toContain('overflow-y: auto;');
    expect(composer).toContain('overscroll-behavior: contain;');
    expect(composer).toContain('scroll-padding-bottom: var(--space-4);');
    expect(composer).toContain("width: min(var(--size-composer-w), 100%);");
    expect(composer).toContain('background: var(--glass-scrim-card);');
    expect(composer).toContain('background: var(--color-surface);');
    expect(composer).toContain("data-has-file='true'");
    expect(composer).toContain('var(--typography-size-input)');
  });

  it('stories page renders the dock with stories active and keeps the no-JS fallback + validated multi-input image handling', async () => {
    const stories = await read('src/pages/stories.astro');
    const viewModel = await read('src/server/views/stories-view.ts');

    expect(stories).not.toContain('.compose-body');
    expect(stories).not.toContain('compose-back');
    expect(stories).toContain('<StoryDock active="stories" />');
    expect(stories).toContain('<StoryComposer');
    expect(stories).toContain('open={composeOpen}');
    expect(stories).toContain('error={composeError ?? undefined}');
    expect(stories).toContain('submissionId={postedSubmissionId ?? newStorySubmissionId()}');
    expect(stories).not.toContain("getAll('image')");
    expect(stories).toContain('parseStoriesPostForm(form)');
    expect(viewModel).toContain("getAll('image')");
    expect(stories).toContain('stories-noscript');
    expect(stories).toContain('href="/stories?compose=1"');
    expect(stories).toContain('action={composeAction}');
    expect(stories).toContain('cancelHref={composerCancelHref}');
    expect(stories).toContain('commentError');
  });

  it('D41 S2: the shared dock persists and re-syncs its active tab across swaps', async () => {
    const dock = await read('src/components/StoryDock.astro');

    // The persist key sits on the shared outer `.story-dock` element (both
    // pages emit the same `data-astro-transition-persist="dock"` key); the
    // scoped stylesheet and view-transition geometry are untouched.
    expect(dock).toMatch(/<div class="story-dock" transition:persist="dock">/);
    expect(dock).toContain('grid-template-columns: 1fr auto 1fr;');
    expect(dock).toContain('width: var(--size-dock-w);');

    // One window-guarded runtime (single global listeners, idempotent init on
    // astro:page-load plus the initial load).
    expect(dock).toContain('__chatmoDockRuntime');
    expect(dock).toContain('dockRuntime.globalsBound');
    expect(dock.match(/document\.addEventListener\('astro:page-load'/g)?.length).toBe(1);
    expect(dock).toContain("document.addEventListener('astro:before-swap', closeDockChoosers)");

    // Active-tab sync from location.pathname; the dot follows CSS from the
    // same aria-current attribute the server renders.
    expect(dock).toContain('window.location.pathname');
    expect(dock).toContain("tab.setAttribute('aria-current', 'page')");
    expect(dock).toContain("tab.removeAttribute('aria-current')");
    expect(dock).toContain("if (isActive) tab.setAttribute('aria-current', 'page');");
    // Dev preview paths (/dev/stories, /dev/messages, /dev/gallery) keep the
    // server-rendered active tab instead of clearing both (screenshots).
    expect(dock).toContain('if (!storiesActive && !messagesActive) return;');

    // An open camera chooser closes before the swap and defensively on
    // page-load (composer runtime closes its own too).
    expect(dock).toContain('closeDockChoosers();\n    syncDockTabs();');
    expect(dock).toContain(".dock-chooser[popover]");

    // No-JS server markup unchanged: aria-current stays server-rendered.
    expect(dock).toContain(`aria-current={active === 'stories' ? 'page' : undefined}`);
    expect(dock).toContain(`aria-current={active === 'messages' ? 'page' : undefined}`);
  });

  it('D41 S2: the /messages inbox renders the static composer the persisted dock feeds', async () => {
    const messages = await read('src/pages/messages/index.astro');

    expect(messages).toContain(
      "import StoryComposer from '../../components/StoryComposer.astro';",
    );
    expect(messages).toContain(
      "import { newStorySubmissionId } from '../../server/story-submission';",
    );
    expect(messages).toContain('<StoryComposer');
    expect(messages).toContain('action="/stories"');
    expect(messages).toContain('cancelHref="/messages"');
    expect(messages).toContain('submissionId={newStorySubmissionId()}');

    // The messages composer is never server-opened (no open/error/preview
    // props): it exists so the persisted dock's camera chooser can feed the
    // closed root on this page.
    expect(messages).not.toMatch(/<StoryComposer[\s\S]*?(open|error|previewSrc)=/);

    // Streaming order kept: top bar and skeleton flush first, the streamed
    // inbox stage follows, and the static composer markup sits after the
    // stage (posting stays a full-document POST to /stories via the form's
    // data-astro-reload in StoryComposer).
    const topBarIndex = messages.indexOf('<MessagesTopBar');
    const skeletonIndex = messages.indexOf('<MessagesSkeleton');
    const stageIndex = messages.indexOf('{inboxPromise.then');
    const composerIndex = messages.indexOf('<StoryComposer');
    for (const [label, index] of [
      ['top bar', topBarIndex],
      ['skeleton', skeletonIndex],
      ['stage', stageIndex],
      ['composer', composerIndex],
    ] as const) {
      expect(index, label).toBeGreaterThan(-1);
    }
    expect(topBarIndex).toBeLessThan(stageIndex);
    expect(skeletonIndex).toBeLessThan(stageIndex);
    expect(stageIndex).toBeLessThan(composerIndex);
  });
});
