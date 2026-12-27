// D44 direct-message progressive enhancement: optimistic state is authoritative only after JSON success.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Listener = (event: TestEvent) => void;
interface TestEvent {
  type: string;
  target: TestElement;
  currentTarget?: TestElement;
  defaultPrevented: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}

class TestClassList {
  constructor(private element: TestElement) {}
  private names(): Set<string> { return new Set(this.element.className.split(/\s+/).filter(Boolean)); }
  add(...names: string[]) { const all = this.names(); names.forEach((name) => all.add(name)); this.element.className = [...all].join(' '); }
  remove(...names: string[]) { const all = this.names(); names.forEach((name) => all.delete(name)); this.element.className = [...all].join(' '); }
  contains(name: string) { return this.names().has(name); }
  toggle(name: string, force = !this.contains(name)) { force ? this.add(name) : this.remove(name); return force; }
}

class TestElement {
  children: TestElement[] = [];
  parentElement: TestElement | null = null;
  parentNode: TestElement | null = null;
  className = '';
  value = '';
  private typeValue = '';
  get type() { return this.typeValue; }
  set type(value: string) { this.typeValue = value; this.setAttribute('type', value); }
  name = '';
  method = 'get';
  action = '';
  disabled = false;
  hidden = false;
  inert = false;
  ownText = '';
  get textContent(): string { return this.ownText + this.children.map((child) => child.textContent).join(''); }
  set textContent(value: string) { this.ownText = String(value); this.children = []; }
  innerHTML = '';
  id = '';
  title = '';
  dateTime = '';
  scrollTop = 0;
  scrollHeight = 100;
  draggable = false;
  src = '';
  alt = '';
  clientWidth = 1400;
  clientHeight = 900;
  dataset: Record<string, string> = {};
  readonly classList = new TestClassList(this);
  private attributes = new Map<string, string>();
  private listeners = new Map<string, Listener[]>();
  constructor(readonly tagName: string = 'div', readonly ownerDocument: TestDocument = testDocument) {}

  get firstElementChild() { return this.children[0] ?? null; }
  get nextSibling(): TestElement | null { if (!this.parentElement) return null; return this.parentElement.children[this.parentElement.children.indexOf(this) + 1] ?? null; }
  get nodeName() { return this.tagName.toUpperCase(); }
  get isConnected() { let node: TestElement | null = this; while (node?.parentElement) node = node.parentElement; return node === this.ownerDocument.body || node?.parentElement === this.ownerDocument.body; }
  setAttribute(name: string, value: string) { this.attributes.set(name, String(value)); if (name.startsWith('data-')) this.dataset[toCamel(name.slice(5))] = String(value); }
  getAttribute(name: string) { if (name === 'class') return this.className || null; if (name === 'id') return this.id || null; return this.attributes.get(name) ?? (name.startsWith('data-') ? this.dataset[toCamel(name.slice(5))] ?? null : null); }
  hasAttribute(name: string) { return this.getAttribute(name) !== null; }
  removeAttribute(name: string) { this.attributes.delete(name); if (name.startsWith('data-')) delete this.dataset[toCamel(name.slice(5))]; }
  getAttributeNames() { return [...new Set([...this.attributes.keys(), ...Object.keys(this.dataset).map((key) => `data-${toKebab(key)}`)])]; }
  appendChild(child: TestElement) { child.parentElement?.removeChild(child); child.parentElement = this; child.parentNode = this; this.children.push(child); return child; }
  append(...children: TestElement[]) { children.forEach((child) => this.appendChild(child)); }
  prepend(child: TestElement) { child.parentElement?.removeChild(child); child.parentElement = this; child.parentNode = this; this.children.unshift(child); }
  insertBefore(child: TestElement, before: TestElement | null) { child.parentElement?.removeChild(child); const index = before ? this.children.indexOf(before) : -1; child.parentElement = this; child.parentNode = this; index < 0 ? this.children.push(child) : this.children.splice(index, 0, child); return child; }
  removeChild(child: TestElement) { const index = this.children.indexOf(child); if (index >= 0) this.children.splice(index, 1); child.parentElement = null; child.parentNode = null; return child; }
  remove() { this.parentElement?.removeChild(this); }
  replaceChildren(...children: TestElement[]) { this.children = []; children.forEach((child) => this.appendChild(child)); }
  replaceWith(child: TestElement) { this.parentElement?.insertBefore(child, this); this.remove(); }
  cloneNode(deep = false): TestElement {
    const clone = this.ownerDocument.createElement(this.tagName) as TestElement;
    clone.className = this.className; clone.value = this.value; clone.textContent = this.textContent;
    clone.id = this.id; clone.dataset = { ...this.dataset }; this.attributes.forEach((value, key) => clone.attributes.set(key, value));
    if (deep) this.children.forEach((child) => clone.appendChild(child.cloneNode(true)));
    return clone;
  }
  matches(selector: string) { return matches(this, selector); }
  querySelectorAll<T extends TestElement = TestElement>(selector: string): T[] {
    const ownChildren = selector.startsWith(':scope > ');
    const normalized = ownChildren ? selector.slice(':scope > '.length) : selector;
    const found: T[] = [];
    const visit = (node: TestElement, direct: boolean) => forEachChild(node, (child) => { if (matches(child, normalized)) found.push(child as T); if (!direct) visit(child, false); });
    visit(this, ownChildren);
    return found;
  }
  querySelector<T extends TestElement = TestElement>(selector: string): T | null { return this.querySelectorAll<T>(selector)[0] ?? null; }
  closest<T extends TestElement = TestElement>(selector: string): T | null { for (let node: TestElement | null = this; node; node = node.parentElement) if (node.matches(selector)) return node as T; return null; }
  contains(node: TestElement): boolean { return node === this || this.children.some((child) => child.contains(node)); }
  addEventListener(type: string, listener: Listener, options?: { signal?: AbortSignal }) { if (options?.signal?.aborted) return; const list = this.listeners.get(type) ?? []; list.push(listener); this.listeners.set(type, list); options?.signal?.addEventListener('abort', () => this.removeEventListener(type, listener), { once: true }); }
  removeEventListener(type: string, listener: Listener) { this.listeners.set(type, (this.listeners.get(type) ?? []).filter((item) => item !== listener)); }
  dispatchEvent(event: TestEvent) { event.currentTarget = this; for (const listener of [...(this.listeners.get(event.type) ?? [])]) listener(event); return !event.defaultPrevented; }
  focus(_options?: unknown) { this.ownerDocument.activeElement = this; }
}
class TestForm extends TestElement { override method = 'post'; }
class TestDocument extends TestElement {
  override readonly ownerDocument = this;
  body = new TestElement('body', this);
  activeElement: TestElement | null = null;
  styleSheets: never[] = [];
  constructor() { super('document'); this.appendChild(this.body); }
  createElement(tag: string): TestElement { return tag.toLowerCase() === 'form' ? new TestForm(tag, this) : new TestElement(tag, this); }
  getElementById(id: string) { return this.querySelector(`#${id}`); }
}
function toCamel(name: string) { return name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()); }
function toKebab(name: string) { return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`); }
function forEachChild(node: TestElement, fn: (child: TestElement) => void) { node.children.forEach(fn); }
function matches(node: TestElement, selector: string): boolean {
  const groups = selector.split(',').map((item) => item.trim());
  return groups.some((group) => {
    if (group === ':scope') return true;
    const parts = group.split(/\s+/);
    const simple = parts.pop() ?? '';
    const attr = [...simple.matchAll(/\[([^=\]]+)(?:="([^"]*)")?\]/g)];
    const bare = simple.replace(/\[[^\]]*\]/g, '').replace(/\.[\w-]+/g, '').replace(/#[\w-]+/g, '');
    const tag = /^[a-z]+/i.exec(bare)?.[0]?.toLowerCase();
    const classes = [...simple.matchAll(/\.([\w-]+)/g)].map((match) => match[1]);
    const id = /#([\w-]+)/.exec(simple)?.[1];
    if (tag && node.tagName.toLowerCase() !== tag) return false;
    if (id && node.id !== id) return false;
    if (classes.some((name) => !node.classList.contains(name))) return false;
    if (attr.some((match) => !node.hasAttribute(match[1]) || (match[2] !== undefined && node.getAttribute(match[1]) !== match[2]))) return false;
    let ancestor = node.parentElement;
    while (parts.length) { const wanted = parts.pop()!; while (ancestor && !matches(ancestor, wanted)) ancestor = ancestor.parentElement; if (!ancestor) return false; ancestor = ancestor.parentElement; }
    return true;
  });
}
let testDocument!: TestDocument;
class TestFormData {
  private entries = new Map<string, string>();
  constructor(form?: TestElement) { form?.querySelectorAll('[name]').forEach((input) => this.entries.set(input.getAttribute('name')!, input.value)); }
  set(name: string, value: string) { this.entries.set(name, String(value)); }
  get(name: string) { return this.entries.get(name) ?? null; }
}
function fireSubmit(form: TestElement): TestEvent {
  let stopped = false;
  const event: TestEvent = { type: 'submit', target: form, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { stopped = true; } };
  for (let node: TestElement | null = form; node && !stopped; node = node.parentElement) node.dispatchEvent(event);
  return event;
}
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (reason?: unknown) => void; const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; }); return { promise, resolve, reject }; }
async function flush() { await Promise.resolve(); await Promise.resolve(); await new Promise((resolve) => setTimeout(resolve, 0)); }
function el(tag: string, className = '', text = '') { const node = testDocument.createElement(tag); node.className = className; node.textContent = text; return node; }
function input(name: string, value: string) { const node = el('input'); node.setAttribute('name', name); node.value = value; return node; }
function row(rkey: string, repo: string, text: string, createdAt: string, groupStart = true, own = true) {
  const item = el('li', `message-row message-item ${groupStart ? 'message-row--group-start' : 'message-row--cont'}${own ? ' message-row--own' : ''}`);
  item.dataset.messageRkey = rkey; item.dataset.messageRepo = repo; item.dataset.messageCreatedAt = createdAt; item.dataset.messageOwn = String(own); item.dataset.messageGroupStart = String(groupStart);
  item.append(groupStart ? el('span', 'message-avatar', 'A') : el('span', 'message-avatar-spacer'));
  const bubble = el('div', 'message-bubble'); if (groupStart) { const meta = el('div', 'message-meta'); meta.append(el('time', 'message-time', 'now')); bubble.append(meta); } bubble.append(el('p', 'message-text', text)); item.append(bubble);
  if (own) { const form = el('form', 'message-delete') as TestForm; form.action = '/messages/peer'; form.append(input('intent', 'delete'), input('rkey', rkey)); const button = el('button', 'message-delete__button', 'delete'); button.type = 'submit'; form.append(button); bubble.append(form); }
  return item;
}
function fixture(rows: TestElement[] = []) {
  const thread = el('section'); thread.setAttribute('data-messages-thread', ''); thread.dataset.viewerDid = 'did:viewer';
  const scroll = el('div', 'thread-scroll'); const inner = el('div', 'thread-inner'); const list = el('ul', 'message-list'); rows.forEach((item) => list.append(item)); inner.append(list); scroll.append(inner); thread.append(scroll);
  const composer = el('form', 'message-composer') as TestForm; composer.action = '/messages/peer'; composer.setAttribute('data-message-composer', ''); composer.append(input('intent', 'send'), input('submissionId', 'submit-1')); const text = input('text', ''); text.className = 'message-composer__input'; composer.append(text); const send = el('button'); send.type = 'submit'; composer.append(send); thread.append(composer);
  testDocument.body.append(thread); return { thread, list, composer, text, send, scroll };
}

let initMessagesMutations: typeof import('./messages-mutation').initMessagesMutations;
let shouldGroupMessages: typeof import('./messages-mutation').shouldGroupMessages;
beforeEach(async () => {
  testDocument = new TestDocument();
  const windowMock = { location: { pathname: '/messages/peer', hash: '', origin: 'https://chatmo.test' }, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), requestAnimationFrame: (callback: () => void) => { callback(); return 1; }, cancelAnimationFrame() {}, setTimeout, clearTimeout };
  Object.assign(globalThis, { document: testDocument, window: windowMock, Element: TestElement, HTMLElement: TestElement, Node: TestElement, HTMLFormElement: TestForm, HTMLUListElement: TestElement, HTMLInputElement: TestElement, FormData: TestFormData });
  vi.stubGlobal('fetch', vi.fn());
  vi.resetModules();
  ({ initMessagesMutations, shouldGroupMessages } = await import('./messages-mutation'));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('D44 message mutation optimistic state', () => {
  it('groups messages at the exact ten-minute boundary', () => {
    expect(shouldGroupMessages('did:viewer', '2026-12-27T10:00:00Z', 'did:viewer', '2026-12-27T10:10:00Z')).toBe(true);
  });

  it('inserts one pending row and reuses the captured key when submits repeat in flight', async () => {
    const response = deferred<Response>(); vi.mocked(fetch).mockReturnValue(response.promise);
    const { composer, text, send, list } = fixture(); initMessagesMutations(testDocument as unknown as ParentNode); text.value = 'hello';
    fireSubmit(composer); fireSubmit(composer);
    expect(fetch).toHaveBeenCalledTimes(1); expect(list.querySelectorAll('.message-row--pending')).toHaveLength(1);
    expect(send.disabled).toBe(true); expect(text.value).toBe('hello');
    const body = vi.mocked(fetch).mock.calls[0][1]!.body as unknown as TestFormData; expect(body.get('submissionId')).toBe('submit-1');
    response.resolve(new Response(JSON.stringify({ kind: 'message-send', replayed: false, item: { repo: 'did:viewer', rkey: 'submit-1', text: 'hello', createdAt: '2026-12-27T10:00:00Z' }, nextSubmissionId: 'submit-2' }), { status: 201 })); await flush();
    expect(list.querySelector('.message-row--pending')).toBeNull(); expect(list.querySelector('.message-delete')).not.toBeNull();
    expect(text.value).toBe(''); expect((composer.querySelector('[name="submissionId"]') as TestElement).value).toBe('submit-2'); expect(send.disabled).toBe(false);
  });

  it('reconciles a replay with the first writer text and never echoes different retry text', async () => {
    const { composer, text, list } = fixture(); initMessagesMutations(testDocument as unknown as ParentNode); text.value = 'changed retry';
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ kind: 'message-send', replayed: true, item: { repo: 'did:viewer', rkey: 'submit-1', text: 'first writer', createdAt: '2026-12-27T09:00:00Z' }, nextSubmissionId: 'submit-2' }), { status: 200 }));
    fireSubmit(composer); await flush();
    const canonical = list.querySelector('.message-row[data-message-rkey="submit-1"]')!;
    expect(canonical.querySelector('.message-text')?.textContent).toBe('first writer'); expect(list.querySelectorAll('.message-row')).toHaveLength(1); expect(text.value).toBe('');
  });

  it('uses the real viewer presentation for an optimistic row in an empty thread', async () => {
    const request = deferred<Response>(); vi.mocked(fetch).mockReturnValue(request.promise); const { thread, composer, text, list } = fixture();
    thread.dataset.viewerName = 'Alice'; thread.dataset.viewerHandle = '@alice.test'; thread.dataset.viewerInitial = 'A'; thread.dataset.viewerTone = 'foam';
    initMessagesMutations(testDocument as unknown as ParentNode); text.value = 'hello'; fireSubmit(composer);
    const pending = list.querySelector('.message-row--pending')!;
    expect(pending.dataset.messageRepo).toBe('did:viewer'); expect(pending.querySelector('.message-name')?.textContent).toBe('Alice'); expect(pending.querySelector('.message-handle')?.textContent).toBe('@alice.test'); expect(pending.querySelector('.message-avatar')?.textContent).toBe('A'); expect(pending.querySelector('.message-avatar')?.classList.contains('message-avatar--foam')).toBe(true);
    request.reject(new Error('stop')); await flush();
  });

  it('rolls a failed send back, preserves later draft edits, and keeps the id for retry', async () => {
    const request = deferred<Response>(); vi.mocked(fetch).mockReturnValue(request.promise);
    const { thread, composer, text, list } = fixture(); initMessagesMutations(testDocument as unknown as ParentNode); text.value = 'captured'; fireSubmit(composer); text.value = 'captured plus edit';
    request.resolve(new Response(JSON.stringify({ message: 'service unavailable' }), { status: 503 })); await flush();
    expect(list.querySelector('.message-row--pending')).toBeNull(); expect(text.value).toBe('captured plus edit'); expect((composer.querySelector('[name="submissionId"]') as TestElement).value).toBe('submit-1');
    expect(thread.textContent).toContain('service unavailable'); expect(testDocument.activeElement).toBe(text);
  });

  it('optimistically removes a delete and restores exact order and grouping on rejection', async () => {
    const before = row('own-1', 'did:viewer', 'first', '2026-12-27T09:00:00Z', true, true);
    const deleted = row('peer-1', 'did:peer', 'middle', '2026-12-27T09:01:00Z', true, false);
    const after = row('own-2', 'did:viewer', 'last', '2026-12-27T09:02:00Z', true, true);
    const request = deferred<Response>(); vi.mocked(fetch).mockReturnValue(request.promise); const { thread, list } = fixture([before, deleted, after]); initMessagesMutations(testDocument as unknown as ParentNode);
    const form = after.querySelector<TestForm>('.message-delete')!; fireSubmit(form); expect(list.children).toEqual([before, deleted]);
    request.resolve(new Response(JSON.stringify({ message: 'delete failed' }), { status: 500 })); await flush();
    expect(list.children).toEqual([before, deleted, after]); expect(before.dataset.messageGroupStart).toBe('true'); expect(deleted.dataset.messageGroupStart).toBe('true'); expect(form.querySelector('button')?.disabled).toBe(false); expect(thread.textContent).toContain('delete failed');
  });

  it('keeps a successful idempotent delete absent for a 200 response', async () => {
    const own = row('own-1', 'did:viewer', 'only', '2026-12-27T09:00:00Z'); const { thread, list } = fixture([own]); initMessagesMutations(testDocument as unknown as ParentNode);
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ kind: 'message-delete', deleted: true, rkey: 'own-1' }), { status: 200 }));
    fireSubmit(own.querySelector('.message-delete')!); await flush(); expect(list.querySelector('.message-row')).toBeNull(); expect(thread.querySelector('.thread-empty')?.hidden).toBe(false); expect(fetch).toHaveBeenCalledTimes(1);
  });
});
