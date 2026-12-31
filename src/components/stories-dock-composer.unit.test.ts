import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

describe('D40 main-menu dock: tab bar, camera chooser and composer popup contract', () => {
  it('dock is a two-tab main-menu nav with the camera popover chooser and no gallery/friends labels or hint copy', async () => {
    const dock = await read('src/components/StoryDock.astro');

    // Two plain links plus the centre action; no D35 labels, no hint copy, no
    // link mode and no ?compose=1 story fallback link in the dock.
    expect(dock).not.toMatch(/>\s*gallery\s*</);
    expect(dock).not.toMatch(/>\s*friends\s*</);
    expect(dock).not.toContain('href="/friends"');
    expect(dock).not.toContain('href="/stories?compose=1"');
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

    // The centre is a native popover trigger: the camera chooser on /stories
    // holds the two file-input rows feeding StoryComposer; the compose centre
    // on the inbox points at the page-owned recipient popover (D43).
    expect(dock).toContain('popover');
    expect(dock).toContain('popovertarget={centrePopoverId}');
    expect(dock).toContain('aria-haspopup="dialog"');
    expect(dock).toContain('chooserOpen');
    expect(dock).toContain('composeOpen');
    expect(dock).toContain('recipients?: ComposeRecipientsView | Promise<ComposeRecipientsView>;');
    expect(dock).toContain('>take a photo</span>');
    expect(dock).toContain('>choose from gallery</span>');
    expect(dock).not.toContain('chooser-eyebrow');
    expect(dock).not.toContain('chooser-row-text');
    expect(dock.match(/class="chooser-icon"/g)?.length).toBe(2);
    expect(dock).toContain('flex-direction: column;');
    expect(dock).toContain('border-radius: 999px;');
    expect(dock).toContain('--dock-popover-border: var(--dock-border);');
    expect(dock).toContain('--dock-popover-bg: var(--dock-bg);');
    expect(dock).toContain('--dock-popover-shadow: var(--dock-shadow);');
    expect(dock).toContain('data-composer-library');
    expect(dock).toContain('data-composer-camera');
    expect(dock).toContain('capture="environment"');
    // The camera input advertises all images so iOS honours capture and opens
    // the camera directly; the gallery input keeps the exact server formats so
    // Safari transcodes HEIC picks to JPEG.
    expect(dock).toContain('accept="image/*"');
    expect(dock.match(/accept="image\/jpeg,image\/png,image\/webp"/g)?.length).toBe(1);
    expect(dock).toContain('type="file"');
    expect(dock).toContain('name="image"');
    expect(dock).toContain('form={formId}');
    expect(dock).toContain('data-composer-trigger="gallery"');
    expect(dock).toContain('data-composer-trigger="camera"');
    expect(dock).toContain('data-composer-input');
    expect(dock).toContain('data-composer-target={composerId}');
    expect(dock.match(/<label/g)?.length).toBe(2);

    // D43 centre action per tab: dual camera/pencil SVGs in one icon group
    // toggled by data-centre-mode; gradient.camera on /stories and
    // gradient.compose on the inbox; aria-label + popovertarget per page.
    expect(dock).toContain('data-centre-mode={centreMode}');
    expect(dock).toContain('data-dock-popover="camera"');
    expect(dock).toContain('data-dock-popover="compose"');
    expect(dock).toContain('class="dock-centre-icon"');
    expect(dock).toContain('view-transition-name: dock-centre-icon;');
    // D45 centre icon parity: 22x22 glyph inside the 56px padding-free button.
    expect(dock).toContain('flex: 0 1 auto;\n    min-width: 0;\n    width: 22px;\n    height: 22px;');
    expect(dock).toContain('.camera-button svg {\n    width: 100%;\n    height: 100%;');
    expect(dock).toContain('view-transition-name: dock;');
    expect(dock).toContain('var(--gradient-camera)');
    expect(dock).toContain('var(--gradient-compose)');
    expect(dock).toContain("'New message'");
    expect(dock).toContain("'Share a story'");
    expect(dock).toContain('centre-icon--camera');
    expect(dock).toContain('centre-icon--compose');
    expect(dock).toContain('<ComposeRecipientList');

    // Rem/fluid geometry (D40/D45): fluid width token on a 1fr auto 1fr grid,
    // 4rem pill, 3.5rem camera, D45 29px pill radius via --radius-dock, soft halo ring.
    expect(dock).toContain('grid-template-columns: 1fr auto 1fr;');
    expect(dock).toContain('width: var(--size-dock-w);');
    expect(dock).toContain('height: var(--size-dock-h);');
    expect(dock).toContain('border-radius: var(--radius-dock);');
    expect(dock).toContain('width: var(--size-camera-button);');
    expect(dock).toContain('font-size: 11px;');
    expect(dock).toContain('background: var(--action-ring);');
    expect(dock).not.toContain('224');
    expect(dock).not.toContain('56px');
    expect(dock).not.toContain('64px');
  });

  it('D43 recipient popover content renders mutual rows/no-mutuals from the pure view model', async () => {
    const list = await read('src/components/ComposeRecipientList.astro');
    expect(list).toContain('ComposeRecipientsView');
    expect(list).toContain("view.kind === 'no-mutuals'");
    expect(list).toContain('your circle is empty');
    expect(list).toContain('invite a friend to start messaging.');
    expect(list).toContain('href="/profile"');
    expect(list).toContain('invite friends');
    expect(list).toContain('href={row.href}');
    expect(list).toContain('min-height: var(--size-hit-target);');
    expect(list).toContain(':focus-visible');
    expect(list).toContain('--recipient-avatar-size: var(--size-friend-avatar);');
    expect(list).toContain('width: var(--recipient-avatar-size);');
    expect(list).toContain('src={avatarUrl(row.peerDid)}');
    expect(list).toContain('recipient-name');
    expect(list).toContain('recipient-meta');
    // Long lists scroll in a capped card on the popover shell.
    const dock = await read('src/components/StoryDock.astro');
    expect(dock).toContain('--dock-popover-max-h: min(22rem, 50dvh);');
    expect(dock).toContain('max-height: var(--dock-popover-max-h);');
    expect(dock).toContain('overscroll-behavior: contain;');
    expect(dock).toContain('position-anchor: --dock-chooser;');
    expect(dock).toContain('position-area: top;');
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
    expect(composer).toContain('class="visually-hidden">Share a story</h2>');
    expect(composer).toContain(
      'Only your approved friends on Chatmo can see your story, and it disappears after 24 hours. It is not encrypted.',
    );

    // D41 submit lock and bfcache reset retained, now on astro:page-load
    // idempotent per-root init with once-registered global listeners.
    expect(composer).toContain('data-submitting');
    expect(composer).toContain('aria-busy');
    expect(composer).toContain('button.disabled = true');
    expect(composer).toContain("button.setAttribute('aria-disabled', 'true')");
    expect(composer).toContain("doc.defaultView?.addEventListener('pageshow'");
    expect(composer).toContain("if (!event.persisted) return");
    expect(composer).toContain('data-astro-reload');
    expect(composer).toContain("doc.addEventListener('astro:page-load'");
    expect(composer).toContain('root.dataset.composerReady = \'true\'');
    expect(composer).toContain('data-composer-trigger');
    expect(composer).toContain('composerRootFor');
    expect(composer).toContain("registerPageRuntime('composer'");
    const pageRuntime = await read('src/layouts/page-runtime.ts');
    expect(pageRuntime).toContain('__chatmoPageRuntimes');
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
    expect(composer).toContain('finePointerClick');
    expect(composer).toContain('coarsePointer.matches');
    expect(composer).toContain("event.key !== 'Escape'");
    expect(composer).toContain('data-composer-close');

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
    expect(composer).toContain('background-color: var(--composer-surface);');
    expect(composer).toContain('--composer-border:');
    expect(composer).toContain('--composer-field-bg:');
    expect(composer).toContain('var(--brand-spark-one)');
    expect(composer).toContain('var(--brand-spark-two)');
    expect(composer).toContain('var(--brand-spark-three)');
    expect(composer).toContain('.composer-eyebrow {');
    expect(composer).toContain('.composer-close {');
    expect(composer).toContain('.composer-submit {');
    expect(composer).toContain('.composer-note-icon {');
    expect(composer).toContain('@keyframes composer-panel-in');
    expect(composer).toContain("data-has-file='true'");
    expect(composer).toContain('var(--typography-size-input)');
  });

  it('stories page renders the dock with stories active and the JS-backed reply boundary', async () => {
    const stories = await read('src/pages/stories.astro');
    const storiesShell = await read('src/components/StoriesShell.astro');
    const viewModel = await read('src/server/views/stories-view.ts');

    expect(stories).not.toContain('.compose-body');
    expect(stories).not.toContain('compose-back');
    expect(stories).toContain("import StoriesShell from '../components/StoriesShell.astro';");
    expect(stories).toContain('<StoriesShell');
    expect(storiesShell).toContain('<StoryDock');
    expect(storiesShell).toContain('active="stories"');
    expect(storiesShell).not.toContain('dockActive');
    expect(stories).toContain('<StoryComposer');
    expect(stories).toContain('open={composeOpen}');
    expect(stories).toContain('error={composeError ?? undefined}');
    expect(stories).toContain('submissionId={postedSubmissionId ?? newStorySubmissionId()}');
    expect(stories).not.toContain("getAll('image')");
    expect(stories).toContain('parseStoriesPostForm(form)');
    expect(viewModel).toContain("getAll('image')");
    expect(stories).not.toContain('noscript');
    expect(stories).toContain('ctaHref="/stories?compose=1"');
    expect(stories).toContain('action={composeAction}');
    expect(stories).toContain('cancelHref={composerCancelHref}');
    expect(stories).toContain('commentError');
  });

  it('D43: only the nav pill persists; page-owned popovers and centre mode re-sync across swaps', async () => {
    const dock = await read('src/components/StoryDock.astro');

    // D43 restructure: the persist key sits on `<nav class="dock">` only; the
    // `.story-dock` wrapper and the `[data-dock-popover]` siblings are
    // page-owned so recipient rows/chooser inputs are fresh per render.
    expect(dock).toMatch(/<nav class="dock" aria-label="Main menu" transition:persist="dock">/);
    expect(dock).not.toMatch(/<div class="story-dock" transition:persist/);
    expect(dock).toContain('data-dock-popover="camera"');
    expect(dock).toContain('data-dock-popover="compose"');
    expect(dock).toContain('view-transition-name: dock;');
    expect(dock).toContain('view-transition-name: dock-centre-icon;');
    expect(dock).toContain('grid-template-columns: 1fr auto 1fr;');
    expect(dock).toContain('width: var(--size-dock-w);');

    // One window-guarded runtime (single global listeners, idempotent init on
    // initial load + astro:after-swap + astro:page-load, popovers closed on
    // astro:before-swap).
    expect(dock).toContain("registerPageRuntime('dock'");
    expect(dock).toContain('registerPageRuntime');
    expect(dock.match(/doc\.addEventListener\('astro:page-load'/g)?.length).toBe(1);
    expect(dock.match(/doc\.addEventListener\('astro:after-swap'/g)?.length).toBe(1);
    expect(dock).toContain(
      "doc.addEventListener('astro:before-swap', closeDockPopovers)",
    );
    expect(dock).toContain("doc.addEventListener('astro:after-swap', syncDock)");
    expect(dock).toContain("doc.addEventListener('astro:page-load', syncDock)");
    expect(dock).toContain('[data-dock-popover][popover]');

    // Active-tab + centre-mode sync from location.pathname: aria-current, the
    // current page's popover id, aria-label and data-centre-mode.
    expect(dock).toContain('window.location.pathname');
    expect(dock).toContain("tab.setAttribute('aria-current', 'page')");
    expect(dock).toContain("tab.removeAttribute('aria-current')");
    expect(dock).toContain("if (isActive) tab.setAttribute('aria-current', 'page');");
    expect(dock).toContain("return { tab: 'stories', centre: 'camera', label: 'Share a story' };");
    expect(dock).toContain("return { tab: 'messages', centre: 'compose', label: 'New message' };");
    expect(dock).toContain("`[data-dock-popover=\"${mode.centre}\"]`");
    expect(dock).toContain("button.setAttribute('popovertarget', popover.id)");
    expect(dock).toContain("button.setAttribute('aria-label', mode.label)");
    expect(dock).toContain('button.dataset.centreMode = mode.centre');
    expect(dock).toContain('icon.dataset.centreMode = mode.centre');
    // Dev preview paths (/dev/stories, /dev/messages, /dev/gallery) keep the
    // server-rendered active tab instead of clearing both (screenshots).
    expect(dock).toContain('if (!mode) return;');

    // No-JS server markup unchanged: aria-current stays server-rendered and
    // the banner centre carries the page's mode, gradient and label.
    expect(dock).toContain(`aria-current={active === 'stories' ? 'page' : undefined}`);
    expect(dock).toContain(`aria-current={active === 'messages' ? 'page' : undefined}`);
    expect(dock).toContain('const centreMode = active === \'messages\' ? \'compose\' : \'camera\';');
    expect(dock).toContain('popovertarget={centrePopoverId}');
    expect(dock).toContain('aria-label={centreLabel}');
  });

  it('D43: the /messages inbox retires the static composer/camera chooser and feeds the recipient popover', async () => {
    const messages = await read('src/pages/messages/index.astro');
    const shell = await read('src/components/MessagesShell.astro');

    expect(messages).not.toContain('StoryComposer.astro');
    expect(messages).not.toContain('<StoryComposer');
    expect(messages).not.toContain('newStorySubmissionId');
    expect(messages).not.toContain('cancelHref="/messages"');
    expect(messages).toContain("import MessagesShell from '../../components/MessagesShell.astro';");
    expect(messages).toContain('stream={hubPromise}');
    expect(messages).toContain('recipients={composeRecipientsPromise}');
    expect(messages).toContain('recipientSearch');
    expect(messages).toContain('buildComposeRecipientsView(');
    expect(messages).toContain('type ComposeRecipientsView');
    expect(messages).not.toContain('composePopoverId="compose-chooser"');
    expect(shell).toContain('composePopoverId = `${idPrefix}compose-chooser`');
    expect(shell).toContain(
      "import StoryDock from './StoryDock.astro';",
    );
    expect(shell).toContain('<StoryDock');
    expect(shell).toContain('active="messages"');
    expect(shell).toContain('recipients={recipients}');
    expect(shell).toContain('recipientSearch={recipientSearch}');

    // Streaming order kept in the shared shell: top bar and skeleton flush
    // first, the streamed hub stage follows, and the morph dock shell sits
    // after the stage.
    const topBarIndex = shell.indexOf('<AppTopBar');
    const skeletonIndex = shell.indexOf('<MessagesSkeleton');
    const stageIndex = shell.indexOf('resolvedStage?.then');
    const dockIndex = shell.indexOf('<StoryDock');
    for (const [label, index] of [
      ['top bar', topBarIndex],
      ['skeleton', skeletonIndex],
      ['stage', stageIndex],
      ['dock', dockIndex],
    ] as const) {
      expect(index, label).toBeGreaterThan(-1);
    }
    expect(topBarIndex).toBeLessThan(stageIndex);
    expect(skeletonIndex).toBeLessThan(stageIndex);
    expect(stageIndex).toBeLessThan(dockIndex);
  });

  it('D43: inbox empty card CTA and thread compose handoff markup/script contract', async () => {
    const inbox = await read('src/components/MessagesInbox.astro');
    expect(inbox).toContain('composePopoverId?: string;');
    expect(inbox).toContain('start a chat with someone in your circle.');
    expect(inbox).toContain('messages-card__cta');
    expect(inbox).toContain('popovertarget={composePopoverId}');
    expect(inbox).toContain('new message');
    expect(inbox).toContain('messages-card__quiet');
    expect(inbox).toContain('go to your circle');
    // No-mutuals and error cards stay unchanged.
    expect(inbox).toContain('your circle is empty');
    expect(inbox).toContain('invite a friend to start messaging.');
    expect(inbox).toContain('invite friends');
    expect(inbox).toContain('messages unavailable');

    const thread = await read('src/components/MessagesThread.astro');
    expect(thread).toContain('composeFocus?: boolean;');
    expect(thread).toContain("data-scroll-skip={composeFocus ? '' : undefined}");
    expect(thread).toContain('autofocus={composeFocus}');
    const composer = await read('src/components/MessageComposer.astro');
    expect(composer).toContain('autofocus?: boolean;');
    expect(composer).toContain('autofocus={autofocus ? true : undefined}');

    const pageSource = await read('src/pages/messages/[peer].astro');
    expect(pageSource).toContain("Astro.url.searchParams.get('compose') === '1'");
    expect(pageSource).toContain('data-compose-focus=');
    expect(pageSource).toContain('composeFocus={composeRequested');
    expect(pageSource).toContain("registerPageRuntime('thread-compose'");
    expect(pageSource).toContain("doc.addEventListener('astro:after-swap'");
    expect(pageSource).toContain("doc.addEventListener('astro:page-load'");
    expect(pageSource).toContain("stage.dataset.threadStage === 'error'");
    expect(pageSource).toContain('scroller.scrollTop = scroller.scrollHeight;');
    expect(pageSource).toContain("document.getElementById('message-text')");
    expect(pageSource).toContain('focus({ preventScroll: true })');
    expect(pageSource).toContain("url.searchParams.delete('compose')");
    expect(pageSource).toContain('window.history.replaceState(');
    expect(pageSource).toContain('data-scroll-skip');
    // The thread view model ignores the query (no compose marker field).
    const viewModel = await read('src/server/views/messages-view.ts');
    expect(viewModel).toContain('messageComposeHref');
    expect(viewModel).toContain('?compose=1');
  });
});
