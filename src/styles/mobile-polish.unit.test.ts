import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

interface Rule {
  prelude: string;
  body: string;
  insideHoverMedia: boolean;
}

interface Scanned {
  rules: Rule[];
  preludes: string[];
  all: string;
}

const HOVER_MEDIA = /^@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)$/;

function norm(value: string): string {
  return value
    .replace(/\s+/g, ' ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .trim();
}

function clean(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function styleBlocks(source: string, file: string): string {
  if (file.endsWith('.css')) return source;
  return [...source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)]
    .map((match) => match[1] ?? '')
    .join('\n');
}

// Minimal block scanner: enough for the repo's plain CSS/astro style blocks.
// Tracks leaf rules, their bodies and whether :hover sits inside the
// fine-pointer media guard; also returns every at-rule prelude in order.
function scan(css: string): Scanned {
  const source = clean(css);
  const rules: Rule[] = [];
  const preludes: string[] = [];
  const stack: {
    prelude: string;
    start: number;
    nested: boolean;
    insideHoverMedia: boolean;
  }[] = [];
  let tokenStart = 0;

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (char === '{') {
      const prelude = norm(source.slice(tokenStart, index));
      const parentHover = stack[stack.length - 1]?.insideHoverMedia ?? false;
      preludes.push(prelude);
      stack.push({
        prelude,
        start: index + 1,
        nested: false,
        insideHoverMedia: parentHover || HOVER_MEDIA.test(prelude),
      });
      tokenStart = index + 1;
    } else if (char === '}') {
      const frame = stack.pop();
      if (frame) {
        if (!frame.nested) {
          rules.push({
            prelude: frame.prelude,
            body: source.slice(frame.start, index).trim(),
            insideHoverMedia: frame.insideHoverMedia,
          });
        }
        const parent = stack[stack.length - 1];
        if (parent) parent.nested = true;
      }
      tokenStart = index + 1;
    } else if (char === ';') {
      tokenStart = index + 1;
    }
  }
  return { rules, preludes, all: source };
}

async function sourceFiles(dir = 'src', out: string[] = []): Promise<string[]> {
  for (const entry of await readdir(path.join(ROOT, dir), { withFileTypes: true })) {
    const relative = path.join(dir, entry.name);
    if (entry.isDirectory()) await sourceFiles(relative, out);
    else if (entry.name.endsWith('.astro') || entry.name.endsWith('.css')) out.push(relative);
  }
  return out;
}

async function productionSources(): Promise<Record<string, string>> {
  const files = await sourceFiles();
  const out: Record<string, string> = {};
  for (const file of files) {
    if (file.startsWith('src/styles/tokens.css')) continue;
    out[file] = await read(file);
  }
  return out;
}

describe('mobile polish contract (#85, docs/design/mobile-shell.md section 12.4)', () => {
  it('sets touch-action: manipulation on controls and confines the sheet drag surface to touch-action: none', async () => {
    const globalCss = await read('src/styles/global.css');
    const scanned = scan(globalCss);
    const touchRule = scanned.rules.find(
      (rule) => rule.prelude === 'button, a, input, select, textarea',
    );
    expect(touchRule, 'interactive touch-action group').toBeTruthy();
    expect(touchRule?.body).toContain('touch-action: manipulation;');

    const allowedTouchNone = new Set([
      '.sheet-head',
      '.story-viewer__card',
      '.story-carousel__card[data-active=\'true\']',
      '.story-carousel__card[data-current=\'true\']',
      '.story-carousel__chat-list[data-scrollable=\'false\']',
      '.showcase-card',
    ]);
    const noneRules: string[] = [];
    for (const [file, source] of Object.entries(await productionSources())) {
      const rules = scan(styleBlocks(source, file)).rules;
      for (const rule of rules) {
        if (/touch-action:\s*none/.test(rule.body)) {
          noneRules.push(`${file}: ${rule.prelude}`);
          // D18/D45: only dedicated swipe/drag surfaces (legacy .sheet-head,
          // D45 .story-viewer__card, and D45 landing .showcase-card) use
          // touch-action: none; never html/body/lists.
          expect(allowedTouchNone.has(rule.prelude), `${file}: unexpected touch-action: none on ${rule.prelude}`).toBe(true);
        }
      }
    }
    expect(noneRules).toEqual([
      'src/components/LoginLanding.astro: .showcase-card',
      'src/components/StoriesComments.astro: .sheet-head',
      'src/components/StoryCarousel.astro: .story-carousel__card[data-active=\'true\']',
      'src/components/StoryCarousel.astro: .story-carousel__card[data-current=\'true\']',
      'src/components/StoryCarousel.astro: .story-carousel__chat-list[data-scrollable=\'false\']',
      'src/components/StoryViewerDialog.astro: .story-viewer__card',
    ]);

    const base = await read('src/layouts/Base.astro');
    expect(base).not.toMatch(/maximum-scale|user-scalable\s*=\s*no|user-scalable=no/i);
  });

  it('gates every hover-only visual rule behind (hover: hover) and (pointer: fine)', async () => {
    const offenders: string[] = [];
    for (const [file, source] of Object.entries(await productionSources())) {
      const scanned = scan(styleBlocks(source, file));
      for (const rule of scanned.rules) {
        if (rule.prelude.includes(':hover') && !rule.insideHoverMedia) {
          offenders.push(`${file}: ${rule.prelude}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('keeps pressed states unconditional and preserves focus-visible', async () => {
    const scanned = scan(await read('src/styles/global.css'));
    const pressed = scanned.rules.find(
      (rule) => rule.prelude === 'button:not(:disabled):active, a:active, select:active',
    );
    expect(pressed, 'global pressed state').toBeTruthy();
    expect(pressed?.body).toContain('filter: brightness(0.95);');

    const focus = scanned.rules.find((rule) => rule.prelude === ':focus-visible');
    expect(focus, ':focus-visible stays unconditional').toBeTruthy();
    expect(focus?.body).toContain('outline: var(--border-width-strong) solid var(--color-focus);');

    const componentActive: [string, string, string][] = [
      ['src/components/StoryCard.astro', '.story-card:active', 'brightness(0.97)'],
      ['src/components/StoryDock.astro', '.camera-button:active', 'brightness(0.95)'],
      ['src/components/StoryDock.astro', '.dock-tab:active', 'var(--color-text)'],
      ['src/components/StoriesTopBar.astro', '.close-link:active::before', 'brightness(0.94)'],
      ['src/components/CommentBar.astro', '.comment-send:active', 'brightness(0.95)'],
      ['src/components/StoryRail.astro', '.rail-arrow:active', 'brightness(0.95)'],
      ['src/components/StoryExpandedCarousel.astro', '.expanded-arrow:active', 'brightness(0.95)'],
      ['src/components/ErrorScreen.astro', '.error-cta:active', 'brightness(0.95)'],
      ['src/components/ProfileButton.astro', '.profile-button:active', 'var(--profile-button-press-filter)'],
      ['src/components/ProfileFriendsIntro.astro', '.invite-form__submit:active', 'brightness(0.95)'],
    ];
    for (const [file, selector, value] of componentActive) {
      const rules = scan(styleBlocks(await read(file), file)).rules;
      const rule = rules.find((entry) => entry.prelude === selector);
      expect(rule, `${file} ${selector}`).toBeTruthy();
      expect(rule?.body, `${file} ${selector}`).toContain(value);
    }
    const profileButton = await read('src/components/ProfileButton.astro');
    expect(profileButton).toContain('--profile-button-press-filter: brightness(0.94);');
  });

  it('disables text selection only on chrome/cards and keeps readable content selectable', async () => {
    const allowedNone = new Set([
      '.topbar',
      '.landing-header',
      '.error-topbar',
      '.dock',
      '.story-indicator',
      '.stories-indicator',
      '.story-card',
      '.story-rail',
      '.story-image',
      '.story-carousel',
      '.story-carousel__image',
      '.story-viewer__card',
      '.story-viewer__img',
      '.sheet-head',
      '.chat-handle',
    ]);
    const noneSelectors = new Set<string>();
    const textSelectors = new Set<string>();
    for (const [file, source] of Object.entries(await productionSources())) {
      const scanned = scan(styleBlocks(source, file));
      for (const rule of scanned.rules) {
        if (/(?:^|[;\s])(?:-webkit-)?user-select:\s*none\b/.test(rule.body)) {
          for (const selector of rule.prelude.split(',')) {
            const single = norm(selector);
            noneSelectors.add(single);
            expect(allowedNone.has(single), `${file}: user-select none on ${single}`).toBe(true);
          }
        }
        if (/(?:^|[;\s])(?:-webkit-)?user-select:\s*text\b/.test(rule.body)) {
          for (const selector of rule.prelude.split(',')) textSelectors.add(norm(selector));
        }
      }
    }
    for (const selector of allowedNone) {
      expect(noneSelectors.has(selector), `${selector} opts out of selection`).toBe(true);
    }
    for (const selector of [
      'input',
      'select',
      'textarea',
      '.stories-comments',
      '.comment-text',
      '.error-card',
      '.story-card .caption',
      '.story-card .alt-text',
    ]) {
      expect(textSelectors.has(selector), `${selector} stays selectable`).toBe(true);
    }

    const globalCss = clean(await read('src/styles/global.css'));
    const bodyRule = globalCss.match(/(?:^|\n)body\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(bodyRule).not.toContain('user-select');
  });

  it('keeps 16px touch inputs and the reduced-motion rule unchanged', async () => {
    const tokens = await read('src/styles/tokens.css');
    expect(tokens).toContain('--typography-size-input: 1rem;');

    const globalCss = await read('src/styles/global.css');
    expect(globalCss).toMatch(
      /@media \(max-width: 1023px\), \(hover: none\) \{\s*button,\s*input,\s*select,\s*textarea \{\s*font-size: var\(--typography-size-input\);/,
    );
    expect(globalCss).toContain('@media (prefers-reduced-motion: reduce)');
    expect(globalCss).toContain('animation-duration: 0.01ms !important;');
    expect(globalCss).toContain('transition-duration: 0.01ms !important;');

    for (const file of [
      'src/components/StoryComposer.astro',
      'src/components/CommentBar.astro',
      'src/components/ProfileFriendsIntro.astro',
      'src/components/LoginLanding.astro',
    ]) {
      const source = await read(file);
      expect(source, `${file}: 16px input floor`).toContain('var(--typography-size-input)');
    }
  });

  it('sets keyboard hints on every text input', async () => {
    const composer = await read('src/components/StoryComposer.astro');
    const caption = composer.slice(composer.indexOf('id={captionId}'), composer.indexOf('/>', composer.indexOf('id={captionId}')));
    expect(caption).toContain('enterkeyhint="done"');
    expect(caption).toContain('autocapitalize="sentences"');
    expect(caption).toContain('autocomplete="off"');

    const comment = await read('src/components/CommentBar.astro');
    const commentInput = comment.slice(comment.indexOf('class="comment-input"'), comment.indexOf('/>', comment.indexOf('class="comment-input"')));
    expect(commentInput).toContain('enterkeyhint="send"');
    expect(commentInput).toContain('autocorrect="off"');
    expect(commentInput).toContain('autocapitalize="sentences"');
    expect(commentInput).toContain('autocomplete="off"');

    const profilePage = await read('src/components/ProfileFriendsIntro.astro');
    const invite = profilePage.slice(profilePage.indexOf('id="invite-handle"'), profilePage.indexOf('/>', profilePage.indexOf('id="invite-handle"')));
    expect(invite).toContain('autocorrect="off"');
    expect(invite).toContain('enterkeyhint="send"');

    const index = await read('src/components/LoginLanding.astro');
    const handle = index.slice(index.indexOf('id="handle"'), index.indexOf('/>', index.indexOf('id="handle"')));
    expect(handle).toContain('autocorrect="off"');
    expect(handle).toContain('enterkeyhint="go"');
  });

  it('contains horizontal tracks and gives every inner scroller overscroll/scroll-padding', async () => {
    const rail = scan(styleBlocks(await read('src/components/StoryRail.astro'), 'StoryRail.astro'));
    expect(rail.rules.find((rule) => rule.prelude === '.rail-track')?.body).toContain(
      'overscroll-behavior-x: contain;',
    );

    const carousel = scan(
      styleBlocks(await read('src/components/StoryExpandedCarousel.astro'), 'StoryExpandedCarousel.astro'),
    );
    expect(carousel.rules.find((rule) => rule.prelude === '.expanded-track')?.body).toContain(
      'overscroll-behavior-x: contain;',
    );

    const scrollers: [string, string][] = [
      ['src/pages/stories.astro', '.stories-empty-wrap'],
      ['src/components/StoryComposer.astro', '.composer-scroll'],
      ['src/components/ProfileScreen.astro', '.page'],
      ['src/components/LoginLanding.astro', '.page'],
      ['src/components/ErrorScreen.astro', '.error-stage'],
      ['src/components/StoriesComments.astro', '.chat-scroll'],
    ];
    for (const [file, selector] of scrollers) {
      const rules = scan(styleBlocks(await read(file), file)).rules.filter(
        (entry) => entry.prelude === selector,
      );
      expect(rules.length, `${file} ${selector}`).toBeGreaterThan(0);
      const scrollerRule = rules.find(
        (entry) =>
          entry.body.includes('overscroll-behavior: contain;') &&
          /scroll-padding-(?:block|bottom|top)/.test(entry.body),
      );
      expect(scrollerRule, `${file} ${selector}: overscroll + scroll-padding`).toBeTruthy();
    }
  });

  it('uses one fluid formula per component and no per-device breakpoint or 100vw matrix', async () => {
    const tokensCss = await read('src/styles/tokens.css');
    const allowedMedia = new Set([
      '@media (min-width: 1024px)',
      '@media (max-width: 1023px)',
      '@media (max-width: 1023px), (hover: none)',
      '@media (min-width: 1100px)',
      '@media (max-width: 1099px), (hover: none)',
      '@media (max-height: 559px)',
      '@media (hover: hover) and (pointer: fine)',
      '@media (prefers-reduced-motion: reduce)',
      '@media (prefers-reduced-motion: no-preference)',
      '@media (prefers-color-scheme: dark)',
    ]);
    const allowedContainer = new Set([
      '@container expanded (min-width: 720px)',
      '@container expanded-viewport (min-width: 1024px)',
      '@container expanded-viewport (max-width: 1023px)',
      '@container landing (min-width: 760px)',
    ]);

    for (const [file, source] of Object.entries(await productionSources())) {
      const css = styleBlocks(source, file);
      const scanned = scan(css);
      for (const prelude of scanned.preludes) {
        if (prelude.startsWith('@media')) {
          expect(allowedMedia.has(prelude), `${file}: unexpected media query ${prelude}`).toBe(true);
        }
        if (prelude.startsWith('@container')) {
          expect(allowedContainer.has(prelude), `${file}: unexpected container query ${prelude}`).toBe(
            true,
          );
        }
      }
      if (!file.startsWith('src/pages/dev/')) {
        expect(css, `${file}: no 100vw clamp (shell content width/cqw instead)`).not.toMatch(
          /100d?vw\b/,
        );
      }
    }

    // D40 (2026-12-26): the one deliberate viewport-derived width is the
    // main-menu dock, and it lives in the generated token --size-dock-w
    // (min(15.5rem, calc(100vw - 2rem))); tokens.css is excluded from the
    // scan above, so the exception is pinned here.
    expect(tokensCss).toContain('--size-dock-w: min(15.5rem, calc(100vw - 2rem));');

    const rail = await read('src/components/StoryRail.astro');
    expect(rail).toContain('--rail-card-w: var(');
    expect(rail).toContain('--story-card-width');
    const stories = await read('src/pages/stories.astro');
    expect(stories).toContain('var(--story-card-width)');
    const card = await read('src/components/StoryCard.astro');
    expect(card).toContain('aspect-ratio: 306 / 480;');
    expect(card).toContain('aspect-ratio: 350 / 624;');
    const expanded = await read('src/components/StoryExpandedDesktop.astro');
    // D18 mobile expanded is a fluid photo detent + 72% chat sheet, not the
    // D17 card-width formula: the photo fills the shell minus the 8px inset
    // and safe areas, the sheet is 72% of the visible shell and the floating
    // bar is min(350px, 100% - 40px).
    expect(expanded).toContain('--photo-inset: var(--space-2);');
    expect(expanded).toContain('--sheet-height: 72%;');
    expect(expanded).toContain('--comment-bar-h: 64px;');
    expect(expanded).toContain('--comment-bar-bottom: calc(30px + var(--safe-bottom));');
    expect(expanded).toContain('--chat-handle-h: 44px;');
    expect(expanded).toContain('top: calc(var(--photo-inset) + var(--safe-top));');
    expect(expanded).toContain('bottom: calc(var(--photo-inset) + var(--safe-bottom));');
    expect(expanded).toContain('height: var(--sheet-height);');
    expect(expanded).toContain('bottom: 154px;');
    expect(expanded).toContain('width: min(350px, calc(100% - 2 * var(--space-5)));');
    expect(expanded).not.toContain('calc((100cqh - 130px) * 350 / 624)');
  });

  it('keeps the D18 chat-sheet CSS contract: closed sheet hidden, target fallback, axis locks, no haptics', async () => {
    const expanded = await read('src/components/StoryExpandedDesktop.astro');
    const comments = await read('src/components/StoriesComments.astro');
    const carouselComponent = await read('src/components/StoryExpandedCarousel.astro');
    const carousel = await read('src/components/story-expanded-carousel.ts');
    const card = await read('src/components/StoryCard.astro');
    const bar = await read('src/components/CommentBar.astro');

    // Closed sheet is visibility:hidden; data-detent and no-JS :target open it.
    expect(expanded).toMatch(
      /\.expanded-inner > :global\(\.stories-comments\)\s*\{[^}]*visibility:\s*hidden;/s,
    );
    expect(expanded).toMatch(
      /\.expanded-inner\[data-detent='comments'\] > :global\(\.stories-comments\),[\s\S]*?visibility:\s*visible;/,
    );
    expect(expanded).toContain(":target");
    expect(expanded).toContain("touch-action: pan-x;");
    expect(expanded).toContain("touch-action: pan-y;");
    expect(expanded).toContain("data-detent={detent}");
    // JS sets inert on the closed sheet and restores visibility before focus;
    // the attribute is never server-rendered (so no-JS :target stays usable).
    expect(carousel).toContain('sheet.inert = detent !== \'comments\'');
    expect(carousel).toContain('sheet.inert = false;');
    expect(carouselComponent).not.toMatch(/<section[^>]*\binert\b/);
    expect(carousel).toContain('AXIS_THRESHOLD = 8');
    expect(carousel).toContain('SNAP_FRACTION = 0.35');
    expect(carousel).toContain('FLICK_VELOCITY = 0.45');
    expect(carousel).toContain("handle.setAttribute('aria-hidden', 'true')");
    expect(carousel).toContain("handle.setAttribute('tabindex', '-1')");
    expect(carousel).toMatch(/focus\s*\(\s*\{\s*preventScroll:\s*true\s*\}\s*\)/);
    // No haptics anywhere, no global touchmove blocking.
    const scriptSources = {
      ...(await productionSources()),
      'src/components/story-expanded-carousel.ts': carousel,
    };
    for (const [file, source] of Object.entries(scriptSources)) {
      expect(source, `${file}: no haptics`).not.toMatch(/navigator\.vibrate|\bvibrate\s*\(/);
      expect(source, `${file}: no global touchmove`).not.toMatch(
        /(?:document|window|body)\.addEventListener\(\s*['"]touchmove['"]/,
      );
    }
    expect(carousel).toContain("chatScroll.addEventListener('touchmove'");
    // Image drag cannot cancel pointer gestures (mouse drag / touch).
    expect(card).toContain('draggable="false"');
    expect(card).toContain('-webkit-user-drag: none');
    // Sheet is labelled by its heading; scroll region focusable; list role=log.
    expect(comments).toContain('aria-labelledby={headingId}');
    expect(comments).toContain('role="log"');
    expect(comments).toContain('tabindex="0"');
    expect(comments).toContain('aria-label="Messages"');
    // Reduced motion disables the sheet slide transition.
    expect(expanded).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.expanded-inner > :global\(\.stories-comments\),[\s\S]*?transition:\s*none\s*!important;/,
    );
    // Floating bar copy and message input keep the same form contract.
    expect(bar).toContain('placeholder="write a message…"');
    expect(bar).toContain('Write a message');
    expect(bar).toContain('aria-label="Send message"');
    expect(bar).toContain('name="intent" value="comment"');
    expect(bar).toContain('name="text"');
    expect(bar).toContain('maxlength="300"');
  });
});
