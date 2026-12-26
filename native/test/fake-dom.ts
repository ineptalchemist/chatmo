// Minimal in-memory DOM for the native screen/wiring tests (D38 slice F).
// Supports exactly the surface the plain-TS screens use: element/text creation,
// attributes and reflected boolean/property values, classList, dataset,
// append/remove, event listeners and simple selectors. No network, no jsdom.

export interface FakeEvent {
  type: string;
  target?: unknown;
  defaultPrevented?: boolean;
  preventDefault(): void;
}

function createEvent(type: string): FakeEvent {
  return {
    type,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
  };
}

export function fire(node: FakeElement, type: string): FakeEvent {
  const event = createEvent(type);
  event.target = node;
  node.dispatchEvent(event);
  return event;
}

export class FakeTextNode {
  readonly nodeType = 3;
  readonly tagName = '#text';
  parentNode: FakeElement | null = null;
  private data: string;

  constructor(text: string) {
    this.data = text;
  }

  get textContent(): string {
    return this.data;
  }

  set textContent(value: string) {
    this.data = value;
  }

  remove(): void {
    if (this.parentNode) this.parentNode.removeChild(this);
  }
}

function kebab(name: string): string {
  return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

interface ParsedSimple {
  tag?: string;
  id?: string;
  classes: string[];
  attrs: Array<{ name: string; value?: string }>;
}

function parseSimple(selector: string): ParsedSimple | null {
  const simple: ParsedSimple = { classes: [], attrs: [] };
  let rest = selector.trim();
  if (rest.length === 0) return null;
  const tagMatch = /^[a-zA-Z][a-zA-Z0-9-]*/.exec(rest);
  if (tagMatch) {
    simple.tag = tagMatch[0].toLowerCase();
    rest = rest.slice(tagMatch[0].length);
  } else if (rest.startsWith('*')) {
    simple.tag = '*';
    rest = rest.slice(1);
  }
  while (rest.length > 0) {
    if (rest.startsWith('.')) {
      const match = /^\.([A-Za-z0-9_-]+)/.exec(rest);
      if (!match) return null;
      simple.classes.push(match[1]!);
      rest = rest.slice(match[0].length);
    } else if (rest.startsWith('#')) {
      const match = /^#([A-Za-z0-9_-]+)/.exec(rest);
      if (!match) return null;
      simple.id = match[1]!;
      rest = rest.slice(match[0].length);
    } else if (rest.startsWith('[')) {
      const match = /^\[([A-Za-z0-9:_-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/.exec(rest);
      if (!match) return null;
      const value = match[2] ?? match[3] ?? match[4];
      simple.attrs.push(value === undefined ? { name: match[1]! } : { name: match[1]!, value });
      rest = rest.slice(match[0].length);
    } else {
      return null;
    }
  }
  return simple;
}

export class FakeElement {
  readonly nodeType = 1;
  readonly tagName: string;
  parentNode: FakeElement | null = null;
  children: Array<FakeElement | FakeTextNode> = [];
  readonly document: FakeDocument;
  value = '';
  scrollLeft = 0;
  scrollHeight = 0;
  inert = false;
  private readonly attributes = new Map<string, string>();
  private readonly listeners = new Map<string, Array<(event: FakeEvent) => void>>();
  readonly dataset: Record<string, string | undefined>;
  readonly classList: {
    add(...names: string[]): void;
    remove(...names: string[]): void;
    contains(name: string): boolean;
    toggle(name: string, force?: boolean): boolean;
  };

  constructor(tag: string, document: FakeDocument) {
    this.tagName = tag.toLowerCase();
    this.document = document;
    const attrs = this.attributes;
    this.dataset = new Proxy({} as Record<string, string | undefined>, {
      get(_target, prop) {
        if (typeof prop !== 'string') return undefined;
        return attrs.get(`data-${kebab(prop)}`);
      },
      set(_target, prop, value) {
        if (typeof prop !== 'string') return true;
        const name = `data-${kebab(prop)}`;
        if (value === undefined || value === null) attrs.delete(name);
        else attrs.set(name, String(value));
        return true;
      },
      has(_target, prop) {
        return typeof prop === 'string' && attrs.has(`data-${kebab(prop)}`);
      },
    });
    const self = this;
    this.classList = {
      add(...names: string[]) {
        const current = new Set(self.className.split(/\s+/).filter(Boolean));
        for (const name of names) if (name) current.add(name);
        self.className = [...current].join(' ');
      },
      remove(...names: string[]) {
        const current = new Set(self.className.split(/\s+/).filter(Boolean));
        for (const name of names) current.delete(name);
        self.className = [...current].join(' ');
      },
      contains(name: string) {
        return self.className.split(/\s+/).includes(name);
      },
      toggle(name: string, force?: boolean) {
        const has = self.classList.contains(name);
        const next = force === undefined ? !has : Boolean(force);
        if (next) self.classList.add(name);
        else self.classList.remove(name);
        return next;
      },
    };
  }

  get id(): string {
    return this.attributes.get('id') ?? '';
  }

  set id(value: string) {
    this.setAttribute('id', value);
  }

  get className(): string {
    return this.attributes.get('class') ?? '';
  }

  set className(value: string) {
    if (value) this.attributes.set('class', value);
    else this.attributes.delete('class');
  }

  get title(): string {
    return this.attributes.get('title') ?? '';
  }

  set title(value: string) {
    this.setAttribute('title', value);
  }

  get src(): string {
    return this.attributes.get('src') ?? '';
  }

  set src(value: string) {
    if (value) this.setAttribute('src', value);
    else this.attributes.delete('src');
  }

  get hidden(): boolean {
    return this.attributes.has('hidden');
  }

  set hidden(value: boolean) {
    if (value) this.setAttribute('hidden', '');
    else this.attributes.delete('hidden');
  }

  get disabled(): boolean {
    return this.attributes.has('disabled');
  }

  set disabled(value: boolean) {
    if (value) this.setAttribute('disabled', '');
    else this.attributes.delete('disabled');
  }

  get textContent(): string {
    return this.children.map((child) => child.textContent).join('');
  }

  set textContent(value: string) {
    const previous = this.children;
    this.children = [];
    for (const child of previous) child.parentNode = null;
    if (value && value.length > 0) {
      const text = new FakeTextNode(String(value));
      text.parentNode = this;
      this.children.push(text);
    }
  }

  get firstChild(): FakeElement | FakeTextNode | null {
    return this.children[0] ?? null;
  }

  get parentElement(): FakeElement | null {
    const parent = this.parentNode;
    return parent && parent.nodeType === 1 ? parent : null;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name.toLowerCase(), String(value));
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name.toLowerCase()) ?? null;
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name.toLowerCase());
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name.toLowerCase());
  }

  append(...nodes: Array<FakeElement | FakeTextNode | string>): void {
    for (const node of nodes) {
      const child: FakeElement | FakeTextNode =
        typeof node === 'string' ? new FakeTextNode(node) : node;
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
    }
  }

  removeChild(child: FakeElement | FakeTextNode): void {
    const index = this.children.indexOf(child);
    if (index >= 0) {
      this.children.splice(index, 1);
      child.parentNode = null;
    }
  }

  remove(): void {
    this.parentNode?.removeChild(this);
  }

  focus(): void {
    this.document.activeElement = this;
  }

  addEventListener(type: string, handler: (event: FakeEvent) => void): void {
    const list = this.listeners.get(type) ?? [];
    if (!list.includes(handler)) list.push(handler);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, handler: (event: FakeEvent) => void): void {
    const list = this.listeners.get(type);
    if (!list) return;
    const index = list.indexOf(handler);
    if (index >= 0) list.splice(index, 1);
  }

  dispatchEvent(event: FakeEvent): boolean {
    if (!event.target) event.target = this;
    // Browsers do not dispatch click events on disabled controls.
    if (this.disabled && event.type === 'click') return false;
    for (const handler of [...(this.listeners.get(event.type) ?? [])]) {
      handler(event);
    }
    return !event.defaultPrevented;
  }

  matches(selector: string): boolean {
    const parts = splitSelector(selector);
    return matchParts(this, parts, parts.length - 1);
  }

  querySelectorAll(selector: string): FakeElement[] {
    const groups = splitGroups(selector);
    const results: FakeElement[] = [];
    const visit = (node: FakeElement): void => {
      for (const child of node.children) {
        if (child.nodeType === 1) {
          const element = child as FakeElement;
          if (groups.some((group) => element.matches(group))) results.push(element);
          visit(element);
        }
      }
    };
    visit(this);
    return results;
  }

  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

function splitGroups(selector: string): string[] {
  const groups: string[] = [];
  let current = '';
  let depth = 0;
  let quote = '';
  for (const ch of selector) {
    if (quote) {
      current += ch;
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === '[') {
      depth += 1;
      current += ch;
    } else if (ch === ']') {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if (ch === ',' && depth === 0) {
      if (current.trim()) groups.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) groups.push(current.trim());
  return groups;
}

function splitSelector(selector: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  let quote = '';
  for (const ch of selector.trim()) {
    if (quote) {
      current += ch;
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === '[') {
      depth += 1;
      current += ch;
    } else if (ch === ']') {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if (/\s/.test(ch) && depth === 0) {
      if (current) {
        parts.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current) parts.push(current);
  return parts;
}

function matchesSimple(element: FakeElement, simple: ParsedSimple): boolean {
  if (simple.tag && simple.tag !== '*' && element.tagName !== simple.tag) return false;
  if (simple.id && element.id !== simple.id) return false;
  for (const name of simple.classes) {
    if (!element.classList.contains(name)) return false;
  }
  for (const attr of simple.attrs) {
    if (!element.hasAttribute(attr.name)) return false;
    if (attr.value !== undefined && element.getAttribute(attr.name) !== attr.value) return false;
  }
  return true;
}

function matchParts(element: FakeElement, parts: string[], index: number): boolean {
  const simple = parseSimple(parts[index]!);
  if (!simple || !matchesSimple(element, simple)) return false;
  if (index === 0) return true;
  let ancestor = element.parentNode;
  while (ancestor) {
    if (matchParts(ancestor, parts, index - 1)) return true;
    ancestor = ancestor.parentNode;
  }
  return false;
}

export class FakeDocument {
  readonly root = new FakeElement('html', this);
  readonly body = new FakeElement('body', this);
  activeElement: FakeElement | null = null;
  private readonly listeners = new Map<string, Array<(event: FakeEvent) => void>>();

  constructor() {
    this.root.append(this.body);
  }

  createElement(tag: string): FakeElement {
    return new FakeElement(tag, this);
  }

  createTextNode(text: string): FakeTextNode {
    return new FakeTextNode(text);
  }

  createDocumentFragment(): FakeElement {
    return new FakeElement('fragment', this);
  }

  addEventListener(type: string, handler: (event: FakeEvent) => void): void {
    const list = this.listeners.get(type) ?? [];
    if (!list.includes(handler)) list.push(handler);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, handler: (event: FakeEvent) => void): void {
    const list = this.listeners.get(type);
    if (!list) return;
    const index = list.indexOf(handler);
    if (index >= 0) list.splice(index, 1);
  }

  dispatchEvent(event: FakeEvent): void {
    for (const handler of [...(this.listeners.get(event.type) ?? [])]) handler(event);
  }
}

export interface FakeDomHandle {
  document: FakeDocument;
  root: FakeElement;
  restore(): void;
}

/** Install a fake document global and return a mount root (#app). */
export function installFakeDom(): FakeDomHandle {
  const document = new FakeDocument();
  const root = document.createElement('div');
  root.id = 'app';
  document.body.append(root);
  const previous = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = document;
  return {
    document,
    root,
    restore(): void {
      if (previous === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document?: unknown }).document = previous;
    },
  };
}

export function asHtml(root: FakeElement): HTMLElement {
  return root as unknown as HTMLElement;
}
