import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

describe('D35 stories dock native capture/gallery + composer popup contract', () => {
  it('dock offers gallery photo-library and camera capture labels with no friends label or /stories link', async () => {
    const dock = await read('src/components/StoryDock.astro');

    expect(dock).not.toContain('active?:');
    expect(dock).not.toMatch(/>\s*friends\s*</);
    expect(dock).not.toContain('href="/friends"');
    expect(dock).not.toContain('aria-current');
    expect(dock).not.toContain('?compose=1');

    // Two native file inputs, both JPEG/PNG/WebP only; the camera input
    // carries capture="environment" (mobile opens the device camera).
    expect(dock).toContain('data-composer-library');
    expect(dock).toContain('data-composer-camera');
    expect(dock).toContain('capture="environment"');
    expect(dock.match(/accept="image\/jpeg,image\/png,image\/webp"/g)?.length).toBe(2);
    expect(dock).toContain('type="file"');
    expect(dock).toContain('name="image"');
    expect(dock).toContain('form={formId}');
    expect(dock).toContain('data-composer-trigger="gallery"');
    expect(dock).toContain('data-composer-trigger="camera"');

    // Gallery is a label for the library picker, not a link.
    expect(dock).toContain('<label');
    expect(dock).toContain('>gallery');
    expect(dock).not.toContain('href="/stories"');

    // The pill rebalances to grid around gallery + centered camera (224x64)
    // with the concave cradle maintained.
    expect(dock).toContain(
      'grid-template-columns: 1fr calc(var(--size-camera-button) + var(--space-4)) 1fr;',
    );
    expect(dock).toContain('width: var(--size-dock-w);');
    expect(dock).toContain('height: var(--size-dock-h);');
    expect(dock).toContain('background: var(--color-bg);');
  });

  it('keeps one hidden file-input rule and relies on the global visually-hidden utility', async () => {
    const dock = await read('src/components/StoryDock.astro');
    expect(dock.match(/^\s*\.dock-file-input\s*\{/gm)?.length).toBe(1);
    expect(dock).not.toContain('.dock-label input.dock-file-input');
    expect(dock).not.toContain('.camera-button input.dock-file-input');
    expect(dock).not.toMatch(/^\s*\.visually-hidden\s*\{/m);
    expect(dock).toContain('class="visually-hidden"');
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
    expect(composer).toContain('data-composer-preview');
    expect(composer).toContain('role=\"alert\"');

    // D32 submit lock and bfcache reset retained.
    expect(composer).toContain('data-submitting');
    expect(composer).toContain('aria-busy');
    expect(composer).toContain('button.disabled = true');
    expect(composer).toContain("button.setAttribute('aria-disabled', 'true')");
    expect(composer).toContain("window.addEventListener('pageshow'");
    expect(composer).toContain("if (!event.persisted) return");

    // Progressive browser-native script only: no client framework, no fetch,
    // no external URLs; popup open/close via inline tiny vanilla script.
    expect(composer).not.toMatch(/https?:\/\//i);
    expect(composer).not.toContain('fetch(');
    expect(composer).not.toMatch(/from ['"](?:react|vue|svelte|solid)/i);
    expect(composer).toContain('URL.createObjectURL(file)');
    expect(composer).toContain('URL.revokeObjectURL');
    expect(composer).toContain('finePointer.matches');
    expect(composer).toContain("event.key !== 'Escape'");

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

  it('stories page retires the separate compose body and keeps a no-JS fallback + validated multi-input image handling', async () => {
    const stories = await read('src/pages/stories.astro');
    const viewModel = await read('src/server/views/stories-view.ts');

    expect(stories).not.toContain('.compose-body');
    expect(stories).not.toContain('compose-back');
    expect(stories).toContain('<StoryDock />');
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
});
