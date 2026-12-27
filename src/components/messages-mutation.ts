// D44 direct-message progressive enhancement: capture-phase optimistic send /
// delete mutations with idempotent submission ids and rollback on failure.
// Bundled by MessagesThread.astro; the no-JS forms remain the fallback.
// D41 lifecycle: one window page-load listener and one AbortController per root.
// Tests: messages-view unit; e2e/12-messages and messages screenshots.
import { newSubmissionId } from '../../shared/story-submission';

export const MESSAGE_GROUP_WINDOW_MS = 10 * 60 * 1000;
export const MESSAGE_MUTATION_TIMEOUT_MS = 12_000;
const THREAD_SELECTOR = '[data-messages-thread]';
const SEND_FAILED_COPY = "Couldn't send your message. Try again.";
const DELETE_FAILED_COPY = "Couldn't delete that message. Try again.";
const JSON_HEADERS = {
  accept: 'application/json',
  'x-chatmo-mutation': '1',
};

interface MessageItem {
  repo: string;
  rkey: string;
  text: string;
  createdAt: string;
  uri?: string;
  cid?: string;
}

interface SendResult {
  kind: 'message-send';
  replayed: boolean;
  item: MessageItem;
  nextSubmissionId: string;
}

interface DeleteResult {
  kind: 'message-delete';
  deleted: true;
  rkey?: string;
}

interface Presentation {
  avatar: HTMLElement;
  meta: HTMLElement | null;
}

interface MessagesMutationRuntime {
  bound: boolean;
  roots: Map<HTMLElement, AbortController>;
}

const presentations = new WeakMap<HTMLElement, Presentation>();

export function shouldGroupMessages(
  previousRepo: string,
  previousCreatedAt: string,
  nextRepo: string,
  nextCreatedAt: string,
): boolean {
  const deltaMs = Date.parse(nextCreatedAt) - Date.parse(previousCreatedAt);
  return (
    previousRepo === nextRepo &&
    Number.isFinite(deltaMs) &&
    deltaMs >= 0 &&
    deltaMs <= MESSAGE_GROUP_WINDOW_MS
  );
}

function isMessageItem(value: unknown): value is MessageItem {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<MessageItem>;
  return (
    typeof item.repo === 'string' &&
    typeof item.rkey === 'string' &&
    typeof item.text === 'string' &&
    typeof item.createdAt === 'string'
  );
}

function isSendResult(value: unknown): value is SendResult {
  if (!value || typeof value !== 'object') return false;
  const result = value as Partial<SendResult>;
  return (
    result.kind === 'message-send' &&
    typeof result.replayed === 'boolean' &&
    isMessageItem(result.item) &&
    typeof result.nextSubmissionId === 'string'
  );
}

function isDeleteResult(value: unknown): value is DeleteResult {
  if (!value || typeof value !== 'object') return false;
  const result = value as Partial<DeleteResult>;
  return result.kind === 'message-delete' && result.deleted === true;
}

function runtime(): MessagesMutationRuntime {
  const runtimeWindow = window as typeof window & {
    __chatmoMessagesMutationRuntime?: MessagesMutationRuntime;
  };
  return (runtimeWindow.__chatmoMessagesMutationRuntime ??= {
    bound: false,
    roots: new Map<HTMLElement, AbortController>(),
  });
}

function copyAstroScope(source: Element | null, target: Element, recursively = false): void {
  if (!source) return;
  const names = source
    .getAttributeNames()
    .filter((name) => name.startsWith('data-astro-cid-'));
  for (const name of names) target.setAttribute(name, source.getAttribute(name) ?? '');
  if (!recursively) return;
  for (const child of target.querySelectorAll<HTMLElement>('*')) {
    for (const name of names) child.setAttribute(name, source.getAttribute(name) ?? '');
  }
}

function appendTextElement<K extends keyof HTMLElementTagNameMap>(
  parent: Node,
  tag: K,
  className: string,
  text: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  parent.appendChild(element);
  return element;
}

function scopeAttributeForSelector(className: string): string | null {
  const classNeedle = `.${className}`;
  const pattern = /\[data-astro-cid-([A-Za-z0-9_-]+)\]/;
  const inspect = (rules: CSSRuleList): string | null => {
    for (const rule of Array.from(rules)) {
      if ('selectorText' in rule && typeof rule.selectorText === 'string') {
        if (rule.selectorText.includes(classNeedle)) {
          const match = pattern.exec(rule.selectorText);
          if (match) return `data-astro-cid-${match[1]}`;
        }
      }
      if ('cssRules' in rule) {
        const nested = inspect((rule as CSSGroupingRule).cssRules);
        if (nested) return nested;
      }
    }
    return null;
  };
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      const found = inspect(sheet.cssRules);
      if (found) return found;
    } catch {
      // Cross-origin sheets cannot contain this component's scoped rules.
    }
  }
  return null;
}

function setDynamicScope(target: HTMLElement, className: string): void {
  const selectorScope = scopeAttributeForSelector(className);
  if (!selectorScope) return;
  target.setAttribute(selectorScope, '');
  for (const child of target.querySelectorAll<HTMLElement>('*')) child.setAttribute(selectorScope, '');
}

function rememberPresentation(row: HTMLElement): Presentation | null {
  if (row.dataset.messageGroupStart !== 'true') return presentations.get(row) ?? null;
  const bubble = row.querySelector<HTMLElement>('.message-bubble');
  const directAvatar = row.firstElementChild as HTMLElement | null;
  if (!bubble || !directAvatar || directAvatar.matches('.message-avatar-spacer')) return null;
  const meta = bubble.querySelector<HTMLElement>('.message-meta');
  const presentation = {
    avatar: directAvatar.cloneNode(true) as HTMLElement,
    meta: (meta?.cloneNode(true) as HTMLElement | undefined) ?? null,
  };
  presentations.set(row, presentation);
  return presentation;
}

function presentationFor(row: HTMLElement, list: HTMLElement, fallback?: HTMLElement): Presentation | null {
  const repo = row.dataset.messageRepo ?? '';
  const candidates = Array.from(list.querySelectorAll<HTMLElement>('[data-message-repo]'));
  if (fallback) candidates.unshift(fallback);
  for (const candidate of candidates) {
    if (candidate.dataset.messageRepo !== repo) continue;
    const presentation = rememberPresentation(candidate) ?? presentations.get(candidate);
    if (presentation) return presentation;
  }
  return null;
}

function genericPresentation(row: HTMLElement, thread?: HTMLElement): Presentation {
  const did = thread?.dataset.viewerDid ?? '';
  const tone = thread?.dataset.viewerTone ?? 'iris';
  const hasAvatar = thread?.dataset.viewerHasAvatar === 'true' && did !== '';
  const avatar = document.createElement(hasAvatar ? 'img' : 'span');
  avatar.className = `message-avatar message-avatar--${tone}${hasAvatar ? ' message-avatar--img' : ''}`;
  avatar.setAttribute('aria-hidden', 'true');
  if (hasAvatar && avatar instanceof HTMLImageElement) {
    avatar.src = `/avatar/${did}`;
    avatar.alt = '';
    avatar.width = 28;
    avatar.height = 28;
  } else {
    avatar.textContent = thread?.dataset.viewerInitial || 'Y';
  }
  const meta = document.createElement('div');
  meta.className = 'message-meta';
  const identity = document.createElement('span');
  identity.className = 'message-identity';
  appendTextElement(identity, 'span', 'message-name', thread?.dataset.viewerName || 'you');
  const handle = thread?.dataset.viewerHandle;
  if (handle) appendTextElement(identity, 'span', 'message-handle', handle);
  meta.appendChild(identity);
  const time = appendTextElement(meta, 'time', 'message-time', 'now');
  time.dateTime = row.dataset.messageCreatedAt ?? new Date().toISOString();
  return { avatar, meta };
}

function setGroupStart(row: HTMLElement, groupStart: boolean, presentation?: Presentation | null): void {
  row.classList.toggle('message-row--group-start', groupStart);
  row.classList.toggle('message-row--cont', !groupStart);
  row.dataset.messageGroupStart = groupStart ? 'true' : 'false';
  const bubble = row.querySelector<HTMLElement>('.message-bubble');
  if (!bubble) return;
  const avatar = row.firstElementChild;
  const meta = bubble.querySelector<HTMLElement>('.message-meta');
  if (!groupStart) {
    meta?.remove();
    if (avatar && !avatar.matches('.message-avatar-spacer')) {
      const spacer = document.createElement('span');
      spacer.className = 'message-avatar-spacer';
      spacer.setAttribute('aria-hidden', 'true');
      copyAstroScope(avatar, spacer);
      avatar.replaceWith(spacer);
    }
    return;
  }
  const source = presentation ?? presentations.get(row) ?? genericPresentation(row);
  if (avatar?.matches('.message-avatar-spacer')) {
    avatar.replaceWith(source.avatar.cloneNode(true));
  } else if (!avatar) {
    row.prepend(source.avatar.cloneNode(true));
  }
  if (!meta && source.meta) bubble.prepend(source.meta.cloneNode(true));
}

function reapplyGrouping(list: HTMLElement, removed?: HTMLElement): void {
  const rows = Array.from(list.querySelectorAll<HTMLElement>(':scope > .message-row'));
  for (const row of rows) rememberPresentation(row);
  if (removed) rememberPresentation(removed);
  let previous: HTMLElement | null = null;
  for (const row of rows) {
    const continuation = previous
      ? shouldGroupMessages(
          previous.dataset.messageRepo ?? '',
          previous.dataset.messageCreatedAt ?? '',
          row.dataset.messageRepo ?? '',
          row.dataset.messageCreatedAt ?? '',
        )
      : false;
    const groupStart = !continuation;
    if (groupStart && row.dataset.messageGroupStart !== 'true') {
      setGroupStart(row, true, presentationFor(row, list, removed));
    } else if (!groupStart && row.dataset.messageGroupStart !== 'false') {
      setGroupStart(row, false);
    } else {
      setGroupStart(row, groupStart, presentations.get(row));
    }
    previous = row;
  }
}

function ensureList(thread: HTMLElement): HTMLUListElement {
  let list = thread.querySelector<HTMLUListElement>('.message-list');
  if (list) return list;
  const inner = thread.querySelector<HTMLElement>('.thread-scroll .thread-inner');
  if (!inner) throw new Error('message thread is missing its log container');
  list = document.createElement('ul');
  list.className = 'message-list';
  list.setAttribute('role', 'log');
  list.setAttribute('aria-relevant', 'additions');
  const scroller = thread.querySelector<HTMLElement>('.thread-scroll');
  const label = scroller?.getAttribute('aria-label');
  if (label) list.setAttribute('aria-label', label);
  copyAstroScope(inner, list, true);
  inner.appendChild(list);
  return list;
}

function ensureEmpty(thread: HTMLElement): HTMLElement {
  let empty = thread.querySelector<HTMLElement>('.thread-empty');
  if (empty) return empty;
  const inner = thread.querySelector<HTMLElement>('.thread-scroll .thread-inner');
  if (!inner) throw new Error('message thread is missing its empty-state container');
  empty = document.createElement('div');
  empty.className = 'thread-empty';
  const icon = document.createElement('span');
  icon.className = 'thread-empty__icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5.5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H11l-4.5 3v-3H5a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"></path></svg>';
  empty.appendChild(icon);
  appendTextElement(empty, 'p', 'thread-empty__title', 'no messages yet');
  appendTextElement(empty, 'p', 'thread-empty__body', 'start the chat — say something nice.');
  copyAstroScope(inner, empty, true);
  setDynamicScope(empty, 'thread-empty');
  inner.appendChild(empty);
  return empty;
}

function syncEmptyState(thread: HTMLElement): void {
  const list = thread.querySelector<HTMLUListElement>('.message-list');
  const hasRows = Boolean(list?.querySelector('.message-row'));
  if (hasRows) {
    if (list) list.hidden = false;
    const empty = thread.querySelector<HTMLElement>('.thread-empty');
    if (empty) empty.hidden = true;
    return;
  }
  if (list) list.hidden = true;
  const empty = ensureEmpty(thread);
  empty.hidden = false;
}

function scrollToBottom(thread: HTMLElement): void {
  const scroll = thread.querySelector<HTMLElement>('.thread-scroll');
  if (!scroll) return;
  scroll.scrollTop = scroll.scrollHeight;
}

function absoluteTime(stamp: string): string {
  const date = new Date(stamp);
  if (Number.isNaN(date.valueOf())) return stamp;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'UTC',
  }).format(date);
}

function relativeTime(stamp: string): string {
  const created = Date.parse(stamp);
  if (!Number.isFinite(created)) return absoluteTime(stamp);
  const minutes = Math.floor(Math.max(0, Date.now() - created) / 60_000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : absoluteTime(stamp);
}

function viewerDid(thread: HTMLElement): string {
  return (
    thread.dataset.viewerDid ||
    thread.querySelector<HTMLElement>('.message-row[data-message-own="true"]')?.dataset.messageRepo ||
    '__optimistic-viewer__'
  );
}

function createPendingRow(
  thread: HTMLElement,
  list: HTMLElement,
  text: string,
  submissionId: string,
): HTMLLIElement {
  const previous = list.querySelector<HTMLElement>('.message-row:last-child');
  const createdAt = new Date().toISOString();
  const repo = viewerDid(thread);
  const groupStart = !previous || !shouldGroupMessages(
    previous.dataset.messageRepo ?? '',
    previous.dataset.messageCreatedAt ?? '',
    repo,
    createdAt,
  );
  const row = document.createElement('li');
  row.className = `message-row message-item message-row--own message-row--pending ${
    groupStart ? 'message-row--group-start' : 'message-row--cont'
  }`;
  row.setAttribute('aria-busy', 'true');
  row.dataset.pendingSubmissionId = submissionId;
  row.dataset.messageRkey = submissionId;
  row.dataset.messageRepo = repo;
  row.dataset.messageCreatedAt = createdAt;
  row.dataset.messageOwn = 'true';
  row.dataset.messageGroupStart = groupStart ? 'true' : 'false';
  const ownTemplate = list.querySelector<HTMLElement>(
    '.message-row[data-message-own="true"][data-message-group-start="true"]',
  );
  const presentation = ownTemplate ? rememberPresentation(ownTemplate) : null;
  const source = presentation ?? genericPresentation(row, thread);
  const avatar = groupStart
    ? source.avatar.cloneNode(true)
    : document.createElement('span');
  if (!groupStart && avatar instanceof HTMLElement) {
    avatar.className = 'message-avatar-spacer';
    avatar.setAttribute('aria-hidden', 'true');
  }
  row.appendChild(avatar);
  const bubble = document.createElement('div');
  bubble.className = 'message-bubble';
  if (groupStart && source.meta) {
    const meta = source.meta.cloneNode(true) as HTMLElement;
    const time = meta.querySelector<HTMLTimeElement>('.message-time');
    if (time) {
      time.dateTime = createdAt;
      time.title = absoluteTime(createdAt);
      time.textContent = 'now';
    }
    bubble.appendChild(meta);
  }
  appendTextElement(bubble, 'p', 'message-text', text);
  row.appendChild(bubble);
  const scopeTemplate =
    ownTemplate ??
    previous ??
    thread
      .querySelector<HTMLTemplateElement>('template[data-message-row-scope]')
      ?.content.querySelector<HTMLElement>('.message-row') ??
    null;
  setDynamicScope(row, 'message-row');
  copyAstroScope(scopeTemplate, row, true);
  presentations.set(row, source);
  list.appendChild(row);
  return row;
}

function deleteLabel(text: string): string {
  const excerpt = text.length > 60 ? `${text.slice(0, 60)}…` : text;
  return `Delete message: ${excerpt}`;
}

function installDeleteForm(row: HTMLElement, item: MessageItem, action: string): void {
  const bubble = row.querySelector<HTMLElement>('.message-bubble');
  if (!bubble || bubble.querySelector('.message-delete')) return;
  const form = document.createElement('form');
  form.className = 'message-delete';
  form.method = 'post';
  form.action = action;
  const intent = document.createElement('input');
  intent.type = 'hidden';
  intent.name = 'intent';
  intent.value = 'delete';
  form.appendChild(intent);
  const rkey = document.createElement('input');
  rkey.type = 'hidden';
  rkey.name = 'rkey';
  rkey.value = item.rkey;
  form.appendChild(rkey);
  const button = document.createElement('button');
  button.className = 'message-delete__button';
  button.type = 'submit';
  button.setAttribute('aria-label', deleteLabel(item.text));
  button.textContent = 'delete';
  form.appendChild(button);
  copyAstroScope(row, form, true);
  bubble.appendChild(form);
}

function reconcilePending(
  thread: HTMLElement,
  row: HTMLElement,
  result: SendResult,
  action: string,
): void {
  row.classList.remove('message-row--pending');
  row.removeAttribute('aria-busy');
  row.removeAttribute('data-pending-submission-id');
  row.dataset.messageRkey = result.item.rkey;
  row.dataset.messageRepo = result.item.repo;
  row.dataset.messageCreatedAt = result.item.createdAt;
  row.dataset.messageOwn = 'true';
  const text = row.querySelector<HTMLElement>('.message-text');
  if (text) text.textContent = result.item.text;
  const time = row.querySelector<HTMLTimeElement>('.message-time');
  if (time) {
    time.dateTime = result.item.createdAt;
    time.title = absoluteTime(result.item.createdAt);
    time.textContent = relativeTime(result.item.createdAt);
  }
  installDeleteForm(row, result.item, action);
  const list = row.closest<HTMLElement>('.message-list');
  if (list) reapplyGrouping(list);
  thread.dataset.viewerDid = result.item.repo;
}

function ensureAlerts(thread: HTMLElement): HTMLElement {
  let alerts = thread.querySelector<HTMLElement>('.messages-alerts');
  if (alerts) return alerts;
  const inner = thread.querySelector<HTMLElement>('.thread-scroll .thread-inner');
  if (!inner) throw new Error('message thread is missing its alerts container');
  alerts = document.createElement('div');
  alerts.className = 'messages-alerts';
  copyAstroScope(inner, alerts, true);
  setDynamicScope(alerts, 'messages-alerts');
  inner.prepend(alerts);
  return alerts;
}

function showAlert(thread: HTMLElement, message: string): void {
  const alerts = ensureAlerts(thread);
  alerts.querySelectorAll('[data-mutation-alert]').forEach((alert) => alert.remove());
  const alert = document.createElement('p');
  alert.className = 'alert';
  alert.setAttribute('role', 'alert');
  alert.dataset.mutationAlert = '';
  alert.textContent = message;
  setDynamicScope(alert, 'alert');
  alerts.appendChild(alert);
}

function formInput(form: HTMLFormElement, name: string): HTMLInputElement | null {
  return form.querySelector<HTMLInputElement>(`input[name="${name}"]`);
}

function ensureSubmissionId(form: HTMLFormElement): string {
  let hidden = formInput(form, 'submissionId');
  if (!hidden) {
    hidden = document.createElement('input');
    hidden.type = 'hidden';
    hidden.name = 'submissionId';
    form.prepend(hidden);
  }
  const existing = hidden.value.trim();
  if (!existing) hidden.value = newSubmissionId();
  form.dataset.submissionId = hidden.value;
  return hidden.value;
}

function lockSend(form: HTMLFormElement): HTMLButtonElement | null {
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  form.dataset.submitting = 'true';
  form.setAttribute('aria-busy', 'true');
  if (button) {
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
  }
  return button;
}

function unlockSend(form: HTMLFormElement, button: HTMLButtonElement | null): void {
  form.removeAttribute('data-submitting');
  form.removeAttribute('aria-busy');
  if (button) {
    button.disabled = false;
    button.removeAttribute('aria-busy');
  }
}

function mutationAbortController(signal: AbortSignal): { controller: AbortController; cleanup: () => void } {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  if (signal.aborted) abort();
  const timer = window.setTimeout(abort, MESSAGE_MUTATION_TIMEOUT_MS);
  return {
    controller,
    cleanup: () => {
      window.clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    },
  };
}

async function mutationJson(
  response: Response,
): Promise<{ payload: unknown; message: string | null }> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    /* Fixed fallback copy below is used for HTML/network gateways. */
  }
  const message =
    payload && typeof payload === 'object' && typeof (payload as { message?: unknown }).message === 'string'
      ? (payload as { message: string }).message
      : null;
  return { payload, message };
}

async function sendMessage(
  thread: HTMLElement,
  form: HTMLFormElement,
  rootSignal: AbortSignal,
): Promise<void> {
  if (form.dataset.submitting === 'true') return;
  const input = formInput(form, 'text');
  if (!input) return;
  const draft = input.value;
  const text = draft.trim();
  if (!text) {
    input.focus();
    return;
  }
  const submissionId = ensureSubmissionId(form);
  const button = lockSend(form);
  const list = ensureList(thread);
  const pending = createPendingRow(thread, list, text, submissionId);
  syncEmptyState(thread);
  scrollToBottom(thread);
  const formData = new FormData(form);
  formData.set('text', text);
  formData.set('submissionId', submissionId);
  const { controller, cleanup: cleanupRequest } = mutationAbortController(rootSignal);
  try {
    const response = await fetch(form.action, {
      method: 'POST',
      body: formData,
      credentials: 'same-origin',
      headers: JSON_HEADERS,
      signal: controller.signal,
    });
    const { payload, message } = await mutationJson(response);
    if ((response.status !== 200 && response.status !== 201) || !isSendResult(payload)) {
      throw new Error(message ?? SEND_FAILED_COPY);
    }
    reconcilePending(thread, pending, payload, form.action);
    if (input.value === draft) input.value = '';
    const hidden = formInput(form, 'submissionId');
    if (hidden) hidden.value = payload.nextSubmissionId;
    form.dataset.submissionId = payload.nextSubmissionId;
  } catch (error) {
    pending.remove();
    syncEmptyState(thread);
    // The draft was never cleared while pending, so preserve any edits typed
    // during the request rather than replacing them with stale captured text.
    input.focus({ preventScroll: true });
    showAlert(
      thread,
      error instanceof Error && error.name !== 'AbortError' ? error.message : SEND_FAILED_COPY,
    );
  } finally {
    cleanupRequest();
    unlockSend(form, button);
  }
}

async function deleteMessage(
  thread: HTMLElement,
  form: HTMLFormElement,
  rootSignal: AbortSignal,
): Promise<void> {
  const row = form.closest<HTMLElement>('.message-row');
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  const rkey = formInput(form, 'rkey')?.value.trim() ?? '';
  if (!row || !button || !rkey || button.disabled) return;
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  const parent = row.parentElement;
  const nextSibling = row.nextSibling;
  const originalIndex = parent ? Array.from(parent.children).indexOf(row) : -1;
  if (!parent) return;
  rememberPresentation(row);
  row.remove();
  syncEmptyState(thread);
  scrollToBottom(thread);
  const body = new FormData();
  body.set('intent', 'delete');
  body.set('rkey', rkey);
  const { controller, cleanup: cleanupRequest } = mutationAbortController(rootSignal);
  try {
    const response = await fetch(form.action, {
      method: 'POST',
      body,
      credentials: 'same-origin',
      headers: JSON_HEADERS,
      signal: controller.signal,
    });
    const { payload, message } = await mutationJson(response);
    if (response.status !== 200 || !isDeleteResult(payload)) {
      throw new Error(message ?? DELETE_FAILED_COPY);
    }
    const list = thread.querySelector<HTMLElement>('.message-list');
    if (list) reapplyGrouping(list, row);
  } catch (error) {
    const insertionPoint =
      nextSibling?.parentNode === parent ? nextSibling : parent.children[originalIndex] ?? null;
    parent.insertBefore(row, insertionPoint);
    button.disabled = false;
    button.removeAttribute('aria-busy');
    syncEmptyState(thread);
    if (parent instanceof HTMLElement) reapplyGrouping(parent, row);
    showAlert(
      thread,
      error instanceof Error && error.name !== 'AbortError' ? error.message : DELETE_FAILED_COPY,
    );
  } finally {
    cleanupRequest();
  }
}

function setupMessagesThread(thread: HTMLElement, signal: AbortSignal): boolean {
  if (thread.dataset.mutationReady === 'true') return false;
  thread.dataset.mutationReady = 'true';
  for (const row of thread.querySelectorAll<HTMLElement>('.message-row')) rememberPresentation(row);
  thread.addEventListener(
    'submit',
    (event) => {
      const target = event.target;
      if (!(target instanceof HTMLFormElement) || !thread.contains(target)) return;
      if (target.matches('[data-message-composer]')) {
        event.preventDefault();
        event.stopPropagation();
        void sendMessage(thread, target, signal);
        return;
      }
      if (target.matches('.message-delete')) {
        event.preventDefault();
        event.stopPropagation();
        void deleteMessage(thread, target, signal);
      }
    },
    { capture: true, signal },
  );
  return true;
}

function bindLifecycle(): void {
  const state = runtime();
  if (state.bound) return;
  state.bound = true;
  document.addEventListener('astro:page-load', () => {
    for (const [root, controller] of state.roots) {
      if (!root.isConnected) {
        controller.abort();
        state.roots.delete(root);
      }
    }
    initMessagesMutations();
  });
}

export function initMessagesMutations(root: ParentNode = document): void {
  bindLifecycle();
  const state = runtime();
  root.querySelectorAll<HTMLElement>(THREAD_SELECTOR).forEach((thread) => {
    if (thread.dataset.mutationReady === 'true') return;
    const controller = new AbortController();
    if (setupMessagesThread(thread, controller.signal)) {
      state.roots.set(thread, controller);
    } else {
      controller.abort();
    }
  });
}
