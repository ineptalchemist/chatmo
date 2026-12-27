// D41 S4 nav polish (#150): unit contract for the Base pending/focus runtime
// (`swap-polish.ts`) — accessible pending semantics, interaction guards,
// cleanup guarantees, focus landing, and the matching global.css contract.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  MAIN_SELECTOR,
  SWAP_POLISH_GLOBAL,
  clearPendingControl,
  markPendingControl,
  needsFocusLanding,
  shouldBlockPendingInteraction,
  startSwapPolish,
} from './swap-polish';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

type Listener = EventListenerOrEventListenerObject;
type RuntimeEventInit = {
  target?: TestElement;
  sourceElement?: TestElement;
  loader?: () => void | Promise<void>;
  signal?: AbortSignal;
  prevented?: boolean;
};

class TestElement {
  private attributes = new Map<string, string>();
  disabled = false;
  parentElement: TestElement | null = null;

  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, String(value));
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  closest(selector: string): TestElement | null {
    if (selector === '[data-nav-pending="true"]' && this.getAttribute('data-nav-pending') === 'true') {
      return this;
    }
    return this.parentElement?.closest(selector) ?? null;
  }

  focus(): void {}
}

class TestDocument {
  defaultView: Record<string, unknown> = {};
  activeElement: TestElement | null = null;
  body = new TestElement();
  documentElement = new TestElement();
  main = new TestElement();
  private listeners = new Map<string, Array<{ listener: Listener; capture: boolean }>>();
  bubbleSeen = new Set<string>();

  querySelector(selector: string): TestElement | null {
    return selector === MAIN_SELECTOR ? this.main : null;
  }

  addEventListener(type: string, listener: Listener, options?: boolean | AddEventListenerOptions): void {
    const entries = this.listeners.get(type) ?? [];
    entries.push({
      listener,
      capture: typeof options === 'boolean' ? options : options?.capture === true,
    });
    this.listeners.set(type, entries);
  }

  dispatch(type: string, init: RuntimeEventInit = {}): Event & RuntimeEventInit {
    const event = new Event(type, { bubbles: true, cancelable: true }) as Event & RuntimeEventInit;
    if (init.target) Object.defineProperty(event, 'target', { configurable: true, value: init.target });
    if (init.sourceElement) event.sourceElement = init.sourceElement;
    if (init.loader) event.loader = init.loader;
    if (init.signal) event.signal = init.signal;
    if (init.prevented) event.preventDefault();

    for (const capture of [true, false]) {
      if (!capture && (event as unknown as { cancelBubble: boolean }).cancelBubble) break;
      if (!capture) this.bubbleSeen.add(type);
      for (const { listener } of this.listeners.get(type)?.filter((entry) => entry.capture === capture) ?? []) {
        if (typeof listener === 'function') listener.call(this, event);
        else listener.handleEvent(event);
      }
    }
    return event;
  }
}

function testRuntime() {
  const priorElement = globalThis.Element;
  const priorHTMLElement = globalThis.HTMLElement;
  Object.defineProperty(globalThis, 'Element', { configurable: true, value: TestElement });
  Object.defineProperty(globalThis, 'HTMLElement', { configurable: true, value: TestElement });
  const doc = new TestDocument();
  startSwapPolish(doc as unknown as Document);
  return {
    doc,
    restore() {
      Object.defineProperty(globalThis, 'Element', { configurable: true, value: priorElement });
      Object.defineProperty(globalThis, 'HTMLElement', { configurable: true, value: priorHTMLElement });
    },
  };
}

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
  it("targets Base's content container and guards once per window", () => {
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

describe('swap-polish visible pending control (#158, Slice 2b)', () => {
  it('adds pending and aria-disabled without touching native disabled, then removes owned state', () => {
    const control = new TestElement() as unknown as HTMLButtonElement;
    control.disabled = false;

    const pending = markPendingControl(control);
    expect(control.getAttribute('data-nav-pending')).toBe('true');
    expect(control.getAttribute('aria-disabled')).toBe('true');
    expect(control.disabled).toBe(false);

    clearPendingControl(pending);
    expect(control.hasAttribute('data-nav-pending')).toBe(false);
    expect(control.hasAttribute('aria-disabled')).toBe(false);
    expect(control.disabled).toBe(false);
  });

  it('restores the prior aria-disabled state and never overwrites a native disabled control', () => {
    const alreadyAriaDisabled = new TestElement() as unknown as HTMLElement;
    alreadyAriaDisabled.setAttribute('aria-disabled', 'false');
    const nativelyDisabled = new TestElement() as unknown as HTMLButtonElement;
    nativelyDisabled.disabled = true;

    clearPendingControl(markPendingControl(alreadyAriaDisabled));
    expect(alreadyAriaDisabled.getAttribute('aria-disabled')).toBe('false');
    expect(alreadyAriaDisabled.hasAttribute('data-nav-pending')).toBe(false);

    clearPendingControl(markPendingControl(nativelyDisabled));
    expect(nativelyDisabled.disabled).toBe(true);
  });

  it('clears the previous control before marking a superseding navigation', () => {
    const { doc, restore } = testRuntime();
    try {
      const first = new TestElement();
      const second = new TestElement();
      doc.dispatch('astro:before-preparation', { sourceElement: first });
      expect(first.getAttribute('data-nav-pending')).toBe('true');

      doc.dispatch('astro:before-preparation', { sourceElement: second });
      expect(first.hasAttribute('data-nav-pending')).toBe(false);
      expect(first.hasAttribute('aria-disabled')).toBe(false);
      expect(second.getAttribute('data-nav-pending')).toBe('true');
      expect(second.getAttribute('aria-disabled')).toBe('true');
      expect(doc.main.getAttribute('aria-busy')).toBe('true');
    } finally {
      restore();
    }
  });

  it('capture-phase click and submit guards block pending controls and descendants', () => {
    const { doc, restore } = testRuntime();
    try {
      const control = new TestElement();
      const child = new TestElement();
      child.parentElement = control;
      markPendingControl(control as unknown as HTMLElement);

      const click = doc.dispatch('click', { target: child });
      const submit = doc.dispatch('submit', { target: child });
      expect(shouldBlockPendingInteraction(click)).toBe(true);
      expect(shouldBlockPendingInteraction(submit)).toBe(true);
      expect(click.defaultPrevented).toBe(true);
      expect(submit.defaultPrevented).toBe(true);
      expect(doc.bubbleSeen.has('click')).toBe(false);
      expect(doc.bubbleSeen.has('submit')).toBe(false);

      const ordinary = doc.dispatch('click', { target: new TestElement() });
      expect(ordinary.defaultPrevented).toBe(false);
    } finally {
      restore();
    }
  });

  it('cleans pending state when the navigation signal aborts without clearing a newer token', async () => {
    const { doc, restore } = testRuntime();
    try {
      const firstController = new AbortController();
      const first = new TestElement();
      doc.dispatch('astro:before-preparation', {
        sourceElement: first,
        signal: firstController.signal,
      });
      firstController.abort();
      expect(first.hasAttribute('data-nav-pending')).toBe(false);
      expect(doc.main.hasAttribute('aria-busy')).toBe(false);

      const staleController = new AbortController();
      const stale = new TestElement();
      const current = new TestElement();
      doc.dispatch('astro:before-preparation', {
        sourceElement: stale,
        signal: staleController.signal,
      });
      doc.dispatch('astro:before-preparation', { sourceElement: current });
      staleController.abort();
      await Promise.resolve();
      expect(current.getAttribute('data-nav-pending')).toBe('true');
      expect(doc.main.getAttribute('aria-busy')).toBe('true');
    } finally {
      restore();
    }
  });

  it('cleans pending state when a loader prevents the navigation', async () => {
    const { doc, restore } = testRuntime();
    try {
      const control = new TestElement();
      const event = doc.dispatch('astro:before-preparation', {
        sourceElement: control,
        loader: () => {
          event.preventDefault();
        },
      });
      await event.loader?.();
      expect(control.hasAttribute('data-nav-pending')).toBe(false);
      expect(doc.main.hasAttribute('aria-busy')).toBe(false);
    } finally {
      restore();
    }
  });

  it('cleans pending state in a loader finally block after an aborted failure', async () => {
    const { doc, restore } = testRuntime();
    try {
      const controller = new AbortController();
      const control = new TestElement();
      const failure = new Error('fetch failed');
      const event = doc.dispatch('astro:before-preparation', {
        sourceElement: control,
        signal: controller.signal,
        loader: () => {
          controller.abort();
          throw failure;
        },
      });
      await expect(event.loader?.()).rejects.toBe(failure);
      expect(control.hasAttribute('data-nav-pending')).toBe(false);
      expect(doc.main.hasAttribute('aria-busy')).toBe(false);
    } finally {
      restore();
    }
  });

  it.each(['astro:after-swap', 'astro:page-load'])('cleans pending state on %s', (type) => {
    const { doc, restore } = testRuntime();
    try {
      const control = new TestElement();
      doc.dispatch('astro:before-preparation', { sourceElement: control });
      doc.dispatch(type);
      expect(control.hasAttribute('data-nav-pending')).toBe(false);
      expect(control.hasAttribute('aria-disabled')).toBe(false);
      expect(doc.main.hasAttribute('aria-busy')).toBe(false);
    } finally {
      restore();
    }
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
    expect(module).toContain("doc.addEventListener('astro:before-preparation'");
    expect(module).toContain("doc.addEventListener('astro:after-swap'");
    expect(module).toContain("doc.addEventListener('astro:page-load'");
    expect(module).toContain("setAttribute('aria-busy', 'true')");
    expect(module).toContain("removeAttribute('aria-busy')");
    expect(module).toContain('__chatmoSwapPolishRuntime');
    expect(module).toContain('globalsBound');
    expect(module).toContain('if (runtime.globalsBound) return;');
    expect(module).toContain('target.focus({ preventScroll: true })');
    expect(module).toContain('needsFocusLanding(doc.activeElement, doc.body, doc.documentElement)');
    expect(module).toMatch(/hasAttribute\('tabindex'\)/);
  });

  it('styles pending controls and the fixed hairline without a box-model footprint', async () => {
    const css = await read('src/styles/global.css');
    expect(css).toMatch(
      /\[data-nav-pending="true"\]\[aria-disabled="true"\]\s*\{[^}]*opacity:\s*0\.65;[^}]*cursor:\s*progress;/s,
    );
    expect(css).toMatch(
      /#main\[aria-busy="true"\]::before\s*\{[^}]*content:\s*['"]['"];[^}]*position:\s*fixed;[^}]*height:\s*2px;[^}]*pointer-events:\s*none;/s,
    );
    expect(css).toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[^}]*#main\[aria-busy="true"\]::before\s*\{[^}]*animation:\s*none;[^}]*opacity:\s*0\.85;[^}]*background:\s*var\(--color-iris\);/s,
    );
  });

  it('keeps the focus landing pixel-neutral in global.css', async () => {
    const css = await read('src/styles/global.css');
    expect(css).toMatch(/#main:focus,\s*#main:focus-visible\s*\{\s*outline:\s*none;\s*\}/);
  });
});
