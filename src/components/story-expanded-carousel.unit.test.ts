import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AXIS_THRESHOLD,
  CAROUSEL_SELECTOR,
  FLICK_VELOCITY,
  INTERACTIVE_SELECTOR,
  MOTION_REDUCE_QUERY,
  SNAP_FRACTION,
  arrowStatesAt,
  axisLock,
  clampIndex,
  clampProgress,
  isLiveStoriesPath,
  progressForDetent,
  resolveDesktopLayout,
  resolveInitialSlide,
  settleDetent,
} from './story-expanded-carousel';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

describe('D18 sheet detent gesture math', () => {
  it('pins the documented axis-lock, snap and flick constants', () => {
    expect(AXIS_THRESHOLD).toBe(8);
    expect(SNAP_FRACTION).toBe(0.35);
    expect(FLICK_VELOCITY).toBe(0.45);
    expect(MOTION_REDUCE_QUERY).toBe('(prefers-reduced-motion: reduce)');
    expect(CAROUSEL_SELECTOR).toBe('.expanded-carousel');
    expect(INTERACTIVE_SELECTOR).toContain('.stories-comments');
  });

  it('latches the horizontal or vertical axis after an 8px threshold', () => {
    expect(axisLock(0, 0)).toBe('pending');
    expect(axisLock(7, 7)).toBe('pending');
    expect(axisLock(-7, -7)).toBe('pending');
    expect(axisLock(8, 0)).toBe('horizontal');
    expect(axisLock(8, 8)).toBe('horizontal');
    expect(axisLock(0, 8)).toBe('vertical');
    expect(axisLock(5, -8)).toBe('vertical');
    expect(axisLock(-8, 5)).toBe('horizontal');
  });

  it('maps photo/comments drag deltas to sheet progress and clamps to 0..1', () => {
    expect(progressForDetent('photo', -72, 100)).toBeCloseTo(0.72);
    expect(progressForDetent('photo', 20, 100)).toBeCloseTo(-0.2);
    expect(progressForDetent('comments', 0, 100)).toBeCloseTo(1);
    expect(progressForDetent('comments', 28, 100)).toBeCloseTo(0.72);
    expect(clampProgress(-0.5)).toBe(0);
    expect(clampProgress(0.4)).toBe(0.4);
    expect(clampProgress(1.5)).toBe(1);
  });

  it('settles photo drags at the 35% snap or the upward 0.45px/ms flick', () => {
    expect(settleDetent('photo', 200, 160, 0, 100)).toBe('comments');
    expect(settleDetent('photo', 200, 165, 0, 100)).toBe('comments');
    expect(settleDetent('photo', 200, 166, 0, 100)).toBe('photo');
    expect(settleDetent('photo', 200, 200, -FLICK_VELOCITY, 100)).toBe('comments');
    expect(settleDetent('photo', 200, 200, -0.44, 100)).toBe('photo');
    expect(settleDetent('photo', 200, 230, 1, 100)).toBe('photo');
  });

  it('settles comments drags at 65% remaining or the downward 0.45px/ms flick', () => {
    expect(settleDetent('comments', 200, 265, 0, 100)).toBe('photo');
    expect(settleDetent('comments', 200, 235, 0, 100)).toBe('photo');
    expect(settleDetent('comments', 200, 234, 0, 100)).toBe('comments');
    expect(settleDetent('comments', 200, 230, 0, 100)).toBe('comments');
    expect(settleDetent('comments', 200, 200, FLICK_VELOCITY, 100)).toBe('photo');
    expect(settleDetent('comments', 200, 200, 0.44, 100)).toBe('comments');
  });
});

describe('carousel index, arrow and hash helpers', () => {
  it('clamps slide indices and recognises the live /stories path', () => {
    expect(clampIndex(-3, 3)).toBe(0);
    expect(clampIndex(1, 3)).toBe(1);
    expect(clampIndex(9, 3)).toBe(2);
    expect(clampIndex(0, 0)).toBe(0);
    expect(isLiveStoriesPath('/stories')).toBe(true);
    expect(isLiveStoriesPath('/stories/')).toBe(true);
    expect(isLiveStoriesPath('/profile')).toBe(false);
    expect(isLiveStoriesPath('/stories/extra')).toBe(false);
  });

  it('resolves desktop layout from the preview frame before the viewport query', () => {
    expect(resolveDesktopLayout('desktop', false)).toBe(true);
    expect(resolveDesktopLayout('mobile', true)).toBe(false);
    expect(resolveDesktopLayout(null, true)).toBe(true);
    expect(resolveDesktopLayout(null, false)).toBe(false);
  });

  it('resolves the initial slide from a slide id, anchor owner, or selected fallback', () => {
    const slideIds = ['story-slide-maya', 'story-slide-theo', 'story-slide-you'];
    expect(
      resolveInitialSlide({ hash: '#story-slide-theo', slideIds, selectedIndex: 0 }),
    ).toEqual({ index: 1, opensChat: false });
    expect(
      resolveInitialSlide({
        hash: '#story-slide-my%20story',
        slideIds: ['x', 'story-slide-my story'],
        selectedIndex: 0,
      }),
    ).toEqual({ index: 1, opensChat: false });

    // Post-comment landing on a chat anchor selects the owning slide and opens
    // the sheet; a photo anchor selects the slide without opening it.
    expect(
      resolveInitialSlide({
        hash: '#story-chat-maya',
        slideIds,
        selectedIndex: 0,
        targetOwnerIndex: 2,
        targetOpensChat: true,
      }),
    ).toEqual({ index: 2, opensChat: true });
    expect(
      resolveInitialSlide({
        hash: '#story-photo-maya',
        slideIds,
        selectedIndex: 0,
        targetOwnerIndex: 1,
        targetOpensChat: false,
      }),
    ).toEqual({ index: 1, opensChat: false });
    // A direct slide id wins over an unrelated target owner.
    expect(
      resolveInitialSlide({
        hash: '#story-slide-maya',
        slideIds,
        selectedIndex: 2,
        targetOwnerIndex: 2,
        targetOpensChat: true,
      }),
    ).toEqual({ index: 0, opensChat: false });

    // No hash: selected slide, then data-selected-index, clamped to range.
    expect(resolveInitialSlide({ hash: '', slideIds, selectedIndex: 1 })).toEqual({
      index: 1,
      opensChat: false,
    });
    expect(
      resolveInitialSlide({ hash: '', slideIds, selectedIndex: -1, selectedIndexData: '2' }),
    ).toEqual({ index: 2, opensChat: false });
    expect(
      resolveInitialSlide({ hash: '', slideIds, selectedIndex: -1, selectedIndexData: '9' }),
    ).toEqual({ index: 2, opensChat: false });
    expect(
      resolveInitialSlide({ hash: '', slideIds, selectedIndex: -1, selectedIndexData: '-2' }),
    ).toEqual({ index: 0, opensChat: false });
    expect(
      resolveInitialSlide({ hash: '', slideIds, selectedIndex: -1, selectedIndexData: 'nope' }),
    ).toEqual({ index: 0, opensChat: false });
    expect(resolveInitialSlide({ hash: '', slideIds: [] })).toEqual({
      index: 0,
      opensChat: false,
    });
  });

  it('falls back on malformed hash escapes and out-of-range anchor owners', () => {
    const slideIds = ['story-slide-maya', 'story-slide-theo'];
    expect(
      resolveInitialSlide({ hash: '#%E0%A4%A', slideIds, selectedIndex: 1 }),
    ).toEqual({ index: 1, opensChat: false });
    expect(
      resolveInitialSlide({
        hash: '#story-chat-maya',
        slideIds,
        selectedIndex: 1,
        targetOwnerIndex: 5,
        targetOpensChat: true,
      }),
    ).toEqual({ index: 1, opensChat: false });
    expect(
      resolveInitialSlide({
        hash: '#story-chat-maya',
        slideIds,
        selectedIndex: -1,
        targetOwnerIndex: -1,
        targetOpensChat: true,
        selectedIndexData: '0',
      }),
    ).toEqual({ index: 0, opensChat: false });
  });

  it('clamps carousel-level arrows at both ends with default story labels', () => {
    const slideIds = ['a', 'b', 'c'];
    const labels = ['Maya', 'Theo', ''];

    const first = arrowStatesAt(0, slideIds, labels);
    expect(first.prev).toEqual({
      hidden: true,
      href: null,
      label: 'Previous story',
      ariaDisabled: true,
    });
    expect(first.next).toEqual({
      hidden: false,
      href: '#b',
      label: 'Next story: Theo',
      ariaDisabled: false,
    });

    const middle = arrowStatesAt(1, slideIds, labels);
    expect(middle.prev).toEqual({
      hidden: false,
      href: '#a',
      label: 'Previous story: Maya',
      ariaDisabled: false,
    });
    expect(middle.next).toEqual({
      hidden: false,
      href: '#c',
      label: 'Next story: story',
      ariaDisabled: false,
    });

    const last = arrowStatesAt(2, slideIds, labels);
    expect(last.prev.href).toBe('#b');
    expect(last.next).toEqual({
      hidden: true,
      href: null,
      label: 'Next story',
      ariaDisabled: true,
    });

    const only = arrowStatesAt(0, ['a'], ['solo']);
    expect(only.prev.hidden).toBe(true);
    expect(only.next.hidden).toBe(true);
  });
});

describe('StoryExpandedCarousel module split contract (D37)', () => {
  it('bundles the script from the sibling TS module with only the init import inline', async () => {
    const component = await read('src/components/StoryExpandedCarousel.astro');
    expect(component).toContain(
      "import { initStoryExpandedCarousels } from './story-expanded-carousel';",
    );
    expect(component).toContain('initStoryExpandedCarousels();');
    expect(component).toContain('astro:page-load');
    expect(component.match(/<script\b/g)?.length).toBe(1);
    expect(component).not.toContain('is:inline');
    // Behavior lives in the module, not the Astro template.
    expect(component).not.toContain('addEventListener');
    expect(component).not.toContain('AXIS_THRESHOLD');
    expect(component).not.toContain('sheet.inert');
    expect(component).not.toContain('requestAnimationFrame');
  });

  it('initializes per root on astro:page-load and tears down document/window listeners once', async () => {
    const module = await read('src/components/story-expanded-carousel.ts');
    expect(module).toContain("doc.addEventListener('astro:page-load'");
    expect(module).toContain('__chatmoCarouselRuntime');
    expect(module).toContain("registerPageRuntime('story-carousel'");
    expect(module).toContain('if (!root.isConnected)');
    expect(module).toContain('AbortController');
    expect(module).toContain('signal: AbortSignal');
    expect(module).toContain('bindCarouselLifecycle()');
    expect(module).toContain('carousel.dataset.enhanced === \'true\'');
    // Every listener in the gesture/root layer carries the abort signal.
    const lines = module.split('\n');
    let listenerCount = 0;
    lines.forEach((line, index) => {
      if (!line.includes('addEventListener(')) return;
      if (line.includes("'astro:page-load'")) return;
      listenerCount += 1;
      const callSite = lines.slice(index, index + 14).join('\n');
      expect(callSite, line.trim()).toMatch(/\bsignal\b/);
    });
    expect(listenerCount).toBeGreaterThan(10);
  });

  it('documents the DOM contract in the module and keeps the matching component hooks', async () => {
    const module = await read('src/components/story-expanded-carousel.ts');
    const component = await read('src/components/StoryExpandedCarousel.astro');
    for (const token of [
      '.expanded-carousel',
      '.expanded-track',
      '.expanded-slide',
      '.expanded-arrow--prev',
      '.expanded-arrow--next',
      '.expanded-collapse',
      '.expanded-inner',
      '.stories-comments',
      '.sheet-head',
      '.chat-handle',
      '.comment-input',
      'data-detent',
      'data-open-chat-hash',
      'data-selected-index',
      'data-frame',
    ]) {
      expect(module, `DOM contract mentions ${token}`).toContain(token);
    }
    for (const hook of [
      'data-selected-index={safeSelected}',
      'data-slide-index={index}',
      'data-slide-label={label}',
      'data-story-key=',
      'class="expanded-arrow expanded-arrow--prev"',
      'class="expanded-arrow expanded-arrow--next"',
      'class="expanded-collapse"',
    ]) {
      expect(component, hook).toContain(hook);
    }
  });

  it('keeps the extracted script progressive-enhancement only', async () => {
    const module = await read('src/components/story-expanded-carousel.ts');
    expect(module).not.toMatch(/\/\/.*https?:\/\//i);
    expect(module).not.toContain('fetch(');
    expect(module).not.toMatch(/from ['"](?:react|vue|svelte|solid)/i);
    expect(module).not.toMatch(/navigator\.vibrate|\bvibrate\s*\(/);
    expect(module).not.toMatch(/window\.addEventListener\(\s*['"]touchmove['"]/);
    expect(module).toContain("chatScroll.addEventListener('touchmove'");
  });
});


// D44 comment mutation uses the same real module event flow without adding a
// DOM dependency to the repo. This fixture implements only the browser
// surfaces exercised by the carousel's desktop desktop/mutation path.
type CarouselEvent = { type: string; target: CarouselElement; currentTarget?: CarouselElement; defaultPrevented: boolean; preventDefault(): void; stopPropagation(): void; key?: string };
type CarouselListener = (event: CarouselEvent) => void;
class CarouselClassList {
  constructor(private element: CarouselElement) {}
  names() { return new Set(this.element.className.split(/\s+/).filter(Boolean)); }
  add(...names: string[]) { const all = this.names(); names.forEach((name) => all.add(name)); this.element.className = [...all].join(' '); }
  remove(...names: string[]) { const all = this.names(); names.forEach((name) => all.delete(name)); this.element.className = [...all].join(' '); }
  contains(name: string) { return this.names().has(name); }
  toggle(name: string, force = !this.contains(name)) { force ? this.add(name) : this.remove(name); return force; }
}
class CarouselElement {
  children: CarouselElement[] = []; parentElement: CarouselElement | null = null; parentNode: CarouselElement | null = null;
  className = ''; id = ''; value = ''; type = ''; method = 'post'; action = ''; disabled = false; hidden = false; inert = false;
  private ownText = ''; get textContent(): string { return this.ownText + this.children.map((child) => child.textContent).join(''); } set textContent(value: string) { this.ownText = String(value); this.children = []; }
  innerHTML = ''; title = ''; dateTime = ''; src = ''; alt = ''; draggable = false; scrollTop = 0; scrollHeight = 100; scrollLeft = 0; clientWidth = 1400; clientHeight = 900;
  dataset: Record<string, string> = {}; readonly classList = new CarouselClassList(this); private attrs = new Map<string, string>(); private listeners = new Map<string, CarouselListener[]>();
  constructor(readonly tagName = 'div', readonly ownerDocument: CarouselDocument = carouselDocument) {}
  get firstElementChild() { return this.children[0] ?? null; } get isConnected() { return this.ownerDocument.contains(this); } get nextSibling(): CarouselElement | null { return this.parentElement ? this.parentElement.children[this.parentElement.children.indexOf(this) + 1] ?? null : null; }
  setAttribute(name: string, value: string) { this.attrs.set(name, String(value)); if (name.startsWith('data-')) this.dataset[carouselCamel(name.slice(5))] = String(value); }
  getAttribute(name: string) { if (name === 'class') return this.className || null; if (name === 'id') return this.id || null; return this.attrs.get(name) ?? (name.startsWith('data-') ? this.dataset[carouselCamel(name.slice(5))] ?? null : null); }
  hasAttribute(name: string) { return this.getAttribute(name) !== null; } removeAttribute(name: string) { this.attrs.delete(name); if (name.startsWith('data-')) delete this.dataset[carouselCamel(name.slice(5))]; }
  getAttributeNames() { return [...new Set([...this.attrs.keys(), ...Object.keys(this.dataset).map((key) => `data-${carouselKebab(key)}`)])]; }
  appendChild(child: CarouselElement) { child.remove(); child.parentElement = this; child.parentNode = this; this.children.push(child); return child; }
  append(...children: CarouselElement[]) { children.forEach((child) => this.appendChild(child)); } prepend(child: CarouselElement) { child.remove(); child.parentElement = this; child.parentNode = this; this.children.unshift(child); }
  insertBefore(child: CarouselElement, before: CarouselElement | null) { child.remove(); const index = before ? this.children.indexOf(before) : -1; child.parentElement = this; child.parentNode = this; index < 0 ? this.children.push(child) : this.children.splice(index, 0, child); return child; }
  removeChild(child: CarouselElement) { const index = this.children.indexOf(child); if (index >= 0) this.children.splice(index, 1); child.parentElement = null; child.parentNode = null; }
  remove() { this.parentElement?.removeChild(this); } replaceChildren(...children: CarouselElement[]) { this.children = []; children.forEach((child) => this.appendChild(child)); }
  replaceWith(child: CarouselElement) { this.parentElement?.insertBefore(child, this); this.remove(); }
  cloneNode(deep = false) { const clone = this.ownerDocument.createElement(this.tagName); clone.className = this.className; clone.id = this.id; clone.dataset = { ...this.dataset }; this.attrs.forEach((v, k) => clone.attrs.set(k, v)); if (deep) this.children.forEach((child) => clone.appendChild(child.cloneNode(true))); else clone.textContent = this.ownText; return clone; }
  matches(selector: string) { return carouselMatches(this, selector); } querySelectorAll<T extends CarouselElement = CarouselElement>(selector: string): T[] { const found: T[] = []; const visit = (node: CarouselElement) => node.children.forEach((child) => { if (carouselMatches(child, selector)) found.push(child as T); visit(child); }); visit(this); return found; }
  querySelector<T extends CarouselElement = CarouselElement>(selector: string): T | null { return this.querySelectorAll<T>(selector)[0] ?? null; }
  closest<T extends CarouselElement = CarouselElement>(selector: string): T | null { for (let node: CarouselElement | null = this; node; node = node.parentElement) if (node.matches(selector)) return node as T; return null; }
  contains(node: CarouselElement): boolean { return node === this || this.children.some((child) => child.contains(node)); }
  addEventListener(type: string, listener: CarouselListener, options?: { signal?: AbortSignal }) { if (options?.signal?.aborted) return; const list = this.listeners.get(type) ?? []; list.push(listener); this.listeners.set(type, list); options?.signal?.addEventListener('abort', () => this.removeEventListener(type, listener), { once: true }); }
  removeEventListener(type: string, listener: CarouselListener) { this.listeners.set(type, (this.listeners.get(type) ?? []).filter((item) => item !== listener)); }
  dispatchEvent(event: CarouselEvent) { event.currentTarget = this; for (const listener of [...(this.listeners.get(event.type) ?? [])]) listener(event); return !event.defaultPrevented; }
  focus(_options?: unknown) { this.ownerDocument.activeElement = this; } reportValidity() { return true; }
  getBoundingClientRect() { return { left: 0, width: 100, top: 0, height: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON() {} }; }
}
class CarouselForm extends CarouselElement {}
class CarouselDocument extends CarouselElement {
  body = new CarouselElement('body', this); activeElement: CarouselElement | null = null; styleSheets: never[] = [];
  constructor() { super('document'); this.ownerDocument = this; this.appendChild(this.body); }
  override readonly ownerDocument: CarouselDocument;
  createElement(tag: string) { return tag === 'form' ? new CarouselForm(tag, this) : new CarouselElement(tag, this); }
  getElementById(id: string) { return this.querySelector(`#${id}`); }
}
let carouselDocument: CarouselDocument;
function carouselCamel(name: string) { return name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()); }
function carouselKebab(name: string) { return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`); }
function carouselMatches(node: CarouselElement, selector: string): boolean {
  return selector.split(',').map((part) => part.trim()).some((group) => {
    const parts = group.split(/\s+/); const simple = parts.pop()!;
    const attrs = [...simple.matchAll(/\[([^=\]]+)(?:="([^"]*)")?\]/g)]; const bare = simple.replace(/\[[^\]]*\]/g, '').replace(/\.[\w-]+/g, '').replace(/#[\w-]+/g, '');
    const tag = /^[a-z]+/i.exec(bare)?.[0]?.toLowerCase(); const classes = [...simple.matchAll(/\.([\w-]+)/g)].map((m) => m[1]);
    if (tag && node.tagName !== tag) return false; if (classes.some((name) => !node.classList.contains(name))) return false;
    if (attrs.some((m) => !node.hasAttribute(m[1]) || (m[2] !== undefined && node.getAttribute(m[1]) !== m[2]))) return false;
    let ancestor = node.parentElement; while (parts.length) { const wanted = parts.pop()!; while (ancestor && !carouselMatches(ancestor, wanted)) ancestor = ancestor.parentElement; if (!ancestor) return false; ancestor = ancestor.parentElement; } return true;
  });
}
class CarouselFormData { private values = new Map<string, string>(); constructor(form?: CarouselElement) { form?.querySelectorAll('[name]').forEach((node) => this.values.set(node.getAttribute('name')!, node.value)); } set(name: string, value: string) { this.values.set(name, String(value)); } get(name: string) { return this.values.get(name) ?? null; } }
function carouselEl(tag: string, className = '', text = '') { const node = carouselDocument.createElement(tag); node.className = className; node.textContent = text; return node; }
function carouselInput(name: string, value: string) { const node = carouselEl('input'); node.setAttribute('name', name); node.value = value; return node; }
function carouselFireSubmit(form: CarouselElement) { let stopped = false; const event: CarouselEvent = { type: 'submit', target: form, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { stopped = true; } }; for (let node: CarouselElement | null = form; node && !stopped; node = node.parentElement) node.dispatchEvent(event); return event; }
function carouselDeferred<T>() { let resolve!: (v: T) => void; let reject!: (e?: unknown) => void; const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; }); return { promise, resolve, reject }; }
async function carouselFlush() { await Promise.resolve(); await Promise.resolve(); await new Promise((resolve) => setTimeout(resolve, 0)); }
function carouselFixture(loaded = true) {
  const frame = carouselEl('div'); frame.setAttribute('data-frame', 'desktop'); const root = carouselEl('section', 'expanded-carousel'); root.clientWidth = 1400; root.dataset.selectedIndex = '0';
  const track = carouselEl('div', 'expanded-track'); const slide = carouselEl('article', 'expanded-slide'); slide.id = 'story-slide-one'; slide.dataset.slideIndex = '0'; slide.dataset.slideLabel = 'One'; slide.dataset.storyUri = 'at://story'; slide.dataset.storyCid = 'cid-story'; slide.dataset.commentsLoaded = String(loaded); slide.dataset.selected = 'true';
  const inner = carouselEl('div', 'expanded-inner'); inner.dataset.detent = 'photo'; inner.dataset.storyExpiresAt = '2026-12-28T00:00:00Z';
  const sheet = carouselEl('section', 'stories-comments'); sheet.id = 'story-chat-one'; const count = carouselEl('span', 'sheet-count', '0 messages'); sheet.append(count); const scroll = carouselEl('div', 'chat-scroll'); sheet.append(scroll); inner.append(sheet);
  const form = carouselEl('form', 'comment-bar') as CarouselForm; form.action = '/stories'; form.append(carouselInput('intent', 'comment'), carouselInput('submissionId', 'comment-1'), carouselInput('storyUri', 'at://story'), carouselInput('storyCid', 'cid-story')); const input = carouselInput('text', ''); input.className = 'comment-input'; form.append(input); const send = carouselEl('button', 'comment-send'); send.type = 'submit'; send.setAttribute('type', 'submit'); form.append(send); inner.append(form);
  slide.append(inner); track.append(slide); root.append(track); frame.append(root); carouselDocument.body.append(frame); return { frame, root, track, slide, inner, sheet, scroll, form, input, send, count };
}
let initStoryExpandedCarousels: typeof import('./story-expanded-carousel').initStoryExpandedCarousels;
beforeEach(async () => {
  carouselDocument = new CarouselDocument();
  const windowMock = { addEventListener() {}, removeEventListener() {}, history: { replaceState() {} }, location: { pathname: '/stories', hash: '', origin: 'https://chatmo.test' }, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), requestAnimationFrame(callback: () => void) { callback(); return 1; }, cancelAnimationFrame() {}, setTimeout, clearTimeout };
  Object.assign(globalThis, { document: carouselDocument, window: windowMock, Element: CarouselElement, HTMLElement: CarouselElement, Node: CarouselElement, HTMLFormElement: CarouselForm, FormData: CarouselFormData });
  vi.stubGlobal('fetch', vi.fn()); vi.resetModules(); ({ initStoryExpandedCarousels } = await import('./story-expanded-carousel'));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('D44 story comment optimistic mutation', () => {
  it('adds one pending comment, blocks a duplicate submit, and reconciles an authoritative replay', async () => {
    const request = carouselDeferred<Response>(); vi.mocked(fetch).mockReturnValue(request.promise); const f = carouselFixture(); initStoryExpandedCarousels(carouselDocument as unknown as ParentNode); f.input.value = 'retry text'; carouselFireSubmit(f.form); carouselFireSubmit(f.form);
    expect(fetch).toHaveBeenCalledTimes(1); const pending = f.slide.querySelector('[data-pending-submission-id]'); expect(pending?.getAttribute('aria-busy')).toBe('true'); expect(pending?.querySelector('.comment-text')?.textContent).toBe('retry text'); expect(f.send.disabled).toBe(true);
    const body = vi.mocked(fetch).mock.calls[0][1]!.body as unknown as CarouselFormData; expect(body.get('submissionId')).toBe('comment-1');
    request.resolve(new Response(JSON.stringify({ kind: 'story-comment', replayed: true, item: { repo: 'did:viewer', rkey: 'comment-1', storyUri: 'at://story', text: 'first writer', createdAt: '2026-12-27T09:00:00Z', expiresAt: '2026-12-28T00:00:00Z', author: { displayName: 'Alice' } }, nextSubmissionId: 'comment-2' }), { status: 200 })); await carouselFlush();
    expect(f.slide.querySelector('[data-pending-submission-id]')).toBeNull(); expect(f.slide.querySelectorAll('[data-comment-rkey]')).toHaveLength(1); expect(f.slide.querySelector('.comment-text')?.textContent).toBe('first writer'); expect(f.input.value).toBe(''); expect((f.form.querySelector('[name="submissionId"]') as CarouselElement).value).toBe('comment-2'); expect(f.send.disabled).toBe(false);
  });

  it('rolls a rejected comment back without replacing edits typed in flight', async () => {
    const request = carouselDeferred<Response>(); vi.mocked(fetch).mockReturnValue(request.promise); const f = carouselFixture(); initStoryExpandedCarousels(carouselDocument as unknown as ParentNode); f.input.value = 'keep this'; carouselFireSubmit(f.form); expect(f.slide.querySelector('[data-pending-submission-id]')).not.toBeNull(); f.input.value = 'keep this plus edit';
    request.resolve(new Response(JSON.stringify({ message: 'nope' }), { status: 503 })); await carouselFlush();
    expect(f.slide.querySelector('[data-pending-submission-id]')).toBeNull(); expect(f.slide.querySelectorAll('[data-comment-rkey]')).toHaveLength(0); expect(f.input.value).toBe('keep this plus edit'); expect((f.form.querySelector('[name="submissionId"]') as CarouselElement).value).toBe('comment-1'); expect(f.sheet.querySelector('[data-comment-mutation-error]')?.textContent).toContain("Couldn't add your comment"); expect(carouselDocument.activeElement).toBe(f.input);
  });

  it('clears a successful draft only when the user did not edit it in flight', async () => {
    const request = carouselDeferred<Response>(); vi.mocked(fetch).mockReturnValue(request.promise); const f = carouselFixture(); initStoryExpandedCarousels(carouselDocument as unknown as ParentNode); f.input.value = 'captured'; carouselFireSubmit(f.form); f.input.value = 'new draft';
    request.resolve(new Response(JSON.stringify({ kind: 'story-comment', replayed: false, item: { repo: 'did:viewer', rkey: 'comment-1', storyUri: 'at://story', text: 'captured', createdAt: '2026-12-27T09:00:00Z', expiresAt: '2026-12-28T00:00:00Z' }, nextSubmissionId: 'comment-2' }), { status: 201 })); await carouselFlush();
    expect(f.input.value).toBe('new draft');
  });

  it('keeps a failed lazy comment load on the native POST path', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response('{}', { status: 503 }));
    const f = carouselFixture(false); initStoryExpandedCarousels(carouselDocument as unknown as ParentNode); await carouselFlush();
    expect(f.slide.dataset.commentsLoaded).toBe('error'); expect(f.scroll.textContent).toContain('Some messages could not be loaded.');
    const event = carouselFireSubmit(f.form);
    expect(event.defaultPrevented).toBe(false); expect(f.form.hasAttribute('data-astro-reload')).toBe(true); expect(vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0);
  });

  it('leaves unloaded comments on the native POST path and marks the form for full-document submission', () => {
    const f = carouselFixture(false); initStoryExpandedCarousels(carouselDocument as unknown as ParentNode); f.input.value = 'native'; const event = carouselFireSubmit(f.form);
    expect(event.defaultPrevented).toBe(false); expect(f.form.hasAttribute('data-astro-reload')).toBe(true); expect(vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0); expect(f.slide.querySelector('[data-pending-submission-id]')).toBeNull();
  });
});
