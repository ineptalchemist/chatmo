// D41 S4 nav polish (#150): unit contract for the Base pending/focus runtime
// (`swap-polish.ts`) — the aria-busy wiring on `#main` around ClientRouter's
// event order, the once-guarded window runtime, the focus-landing decision
// after swaps, and the pixel-neutral focus target in Base/global.css.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MAIN_SELECTOR, SWAP_POLISH_GLOBAL, needsFocusLanding } from './swap-polish';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

describe('swap-polish focus-landing decision (#150, S4)', () => {
  it('lands on the new content when the swap left focus on body or the root', () => {
    const body = {} as Element;
    const root = {} as Element;
    expect(needsFocusLanding(body, body, root)).toBe(true);
    expect(needsFocusLanding(root, body, root)).toBe(true);
    expect(needsFocusLanding(null, body, root)).toBe(true);
  });

  it('keeps focus when it survived in persisted chrome or any focused element', () => {
    const body = {} as Element;
    const root = {} as Element;
    const dockLink = {} as Element;
    const topbarButton = {} as Element;
    expect(needsFocusLanding(dockLink, body, root)).toBe(false);
    expect(needsFocusLanding(topbarButton, body, root)).toBe(false);
  });
});

describe('swap-polish module shape (#150, S4)', () => {
  it('targets Base\u2019s content container and guards once per window', () => {
    expect(MAIN_SELECTOR).toBe('#main');
    expect(SWAP_POLISH_GLOBAL).toBe('__chatmoSwapPolishRuntime');
  });

  it('exposes only the pure decision plus the start entry', async () => {
    const source = await read('src/layouts/swap-polish.ts');
    expect(source).toMatch(/export function startSwapPolish/);
    expect(source).toMatch(/export function needsFocusLanding/);
    // No storage/network side effects: aria-busy and focus only.
    expect(source).not.toMatch(/sessionStorage|localStorage|fetch\(/);
  });
});

describe('Base wiring for the swap-polish runtime (#150, S4)', () => {
  it('imports the runtime in the bundled body script beside scroll-memory', async () => {
    const base = await read('src/layouts/Base.astro');
    expect(base).toContain("import { startSwapPolish } from './swap-polish';");
    expect(base).toContain('startSwapPolish();');
    // Still exactly two script tags in Base: the inline head viewport sync
    // and the one bundled body entry (no extra runtime scripts).
    expect(base.match(/<script\b/g)?.length).toBe(2);
    // The swap/focus target is a programmatic-focus target in markup.
    expect(base).toContain('<main id="main" tabindex="-1">');
  });

  it('registers the pending state and focus listeners once per window', async () => {
    const module = await read('src/layouts/swap-polish.ts');
    // Event order per node_modules/astro/dist/transitions/router.js:
    // before-preparation (outgoing screen busy while HTML buffers) ->
    // after-swap -> page-load.
    expect(module).toContain("doc.addEventListener('astro:before-preparation'");
    expect(module).toContain("doc.addEventListener('astro:after-swap'");
    expect(module).toContain("doc.addEventListener('astro:page-load'");
    // `aria-busy` is set on before-preparation and cleared twice.
    expect(module).toContain("setAttribute('aria-busy', 'true')");
    expect(module).toContain("removeAttribute('aria-busy')");
    // Once-guard matches the dock/topbar runtime pattern.
    expect(module).toContain('__chatmoSwapPolishRuntime');
    expect(module).toContain('globalsBound');
    expect(module).toContain('if (runtime.globalsBound) return;');
    // Focus lands with preventScroll and only when nothing is focused.
    expect(module).toContain('target.focus({ preventScroll: true })');
    expect(module).toContain('needsFocusLanding(doc.activeElement, doc.body, doc.documentElement)');
    expect(module).toMatch(/hasAttribute\('tabindex'\)/);
  });

  it('keeps the focus landing pixel-neutral in global.css', async () => {
    const css = await read('src/styles/global.css');
    // The swap focus target must not paint the global :focus-visible ring.
    expect(css).toMatch(/#main:focus,\s*#main:focus-visible\s*\{\s*outline:\s*none;\s*\}/);
  });
});
