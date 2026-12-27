// D44 /profile friend progressive enhancement: optimistic row updates with
// pending controls, rollback, and inline errors; native POST/redirect forms
// remain the no-JS fallback. One lifecycle binding, one controller per root.
// Tests: profile-hub/profile-mutation units; e2e/04-profile, 11-friends-handshake.

export const PROFILE_MUTATION_TIMEOUT_MS = 12_000;
const ROOT_SELECTOR = '[data-profile-friend-actions]';
const FAILED_COPY = "Couldn't update your circle. Try again.";
const JSON_HEADERS = { accept: 'application/json', 'x-chatmo-mutation': '1' };

interface ProfileMutationResult {
  kind: 'profile-friend-action';
  intent: 'invite' | 'accept' | 'decline' | 'cancel' | 'unfriend';
  did?: string;
}

interface Runtime {
  bound: boolean;
  roots: Map<HTMLElement, AbortController>;
}

interface Snapshot {
  parent: HTMLElement;
  nextSibling: Node | null;
  row: HTMLElement;
  count: HTMLElement | null;
  countText: string | null;
  mutualCount: HTMLElement | null;
  mutualCountText: string | null;
  empty: HTMLElement | null;
  emptyDisplay: string | null;
}

function runtime(): Runtime {
  const mutationWindow = window as typeof window & {
    __chatmoProfileMutationRuntime?: Runtime;
  };
  return (mutationWindow.__chatmoProfileMutationRuntime ??= {
    bound: false,
    roots: new Map<HTMLElement, AbortController>(),
  });
}

function isResult(value: unknown): value is ProfileMutationResult {
  if (!value || typeof value !== 'object') return false;
  const result = value as Partial<ProfileMutationResult>;
  return (
    result.kind === 'profile-friend-action' &&
    ['invite', 'accept', 'decline', 'cancel', 'unfriend'].includes(result.intent ?? '')
  );
}

function setBusy(form: HTMLFormElement, busy: boolean): void {
  form.toggleAttribute('data-profile-pending', busy);
  form.toggleAttribute('aria-busy', busy);
  for (const button of form.querySelectorAll<HTMLButtonElement>('button')) {
    button.disabled = busy;
    button.toggleAttribute('aria-busy', busy);
  }
}

function updateCounts(snapshot: Snapshot, delta: number): void {
  if (snapshot.count && delta !== 0) {
    const value = Number.parseInt(snapshot.count.textContent ?? '', 10);
    if (Number.isFinite(value)) snapshot.count.textContent = String(Math.max(0, value + delta));
  }
  if (snapshot.mutualCount && snapshot.row.dataset.profileKind === 'mutual') {
    const value = Number.parseInt(snapshot.mutualCount.textContent ?? '', 10);
    if (Number.isFinite(value)) {
      const next = Math.max(0, value + delta);
      snapshot.mutualCount.textContent = `${next} ${next === 1 ? 'mutual' : 'mutuals'}`;
    }
  }
}

function syncGroups(root: HTMLElement): void {
  for (const group of root.querySelectorAll<HTMLElement>('.group')) {
    const rows = group.querySelectorAll('[data-profile-row]:not([hidden])');
    const count = group.querySelector<HTMLElement>('.group__count');
    if (count) count.textContent = String(rows.length);
    group.hidden = rows.length === 0;
  }
  const hasRows = root.querySelector('[data-profile-row]:not([hidden])') !== null;
  const empty = document.querySelector<HTMLElement>('.empty-card');
  if (empty) empty.hidden = hasRows;
}

function ensureAlerts(): HTMLElement {
  let alerts = document.querySelector<HTMLElement>('.friends-alerts[data-mutation-alerts]');
  if (alerts) return alerts;
  alerts = document.createElement('div');
  alerts.className = 'friends-alerts';
  alerts.dataset.mutationAlerts = '';
  const layout = document.querySelector<HTMLElement>('.friends-layout');
  (layout?.parentElement ?? document.querySelector('.page'))?.insertBefore(alerts, layout ?? null);
  return alerts;
}

function showAlert(message: string): void {
  const alerts = ensureAlerts();
  alerts.querySelectorAll('[data-mutation-alert]').forEach((item) => item.remove());
  const alert = document.createElement('p');
  alert.className = 'friends-alert';
  alert.setAttribute('role', 'alert');
  alert.dataset.mutationAlert = '';
  alert.textContent = message;
  alerts.appendChild(alert);
}

function clearAlert(): void {
  document.querySelectorAll('[data-mutation-alert]').forEach((item) => item.remove());
}

function capture(form: HTMLFormElement, root: HTMLElement): Snapshot | null {
  const row = form.closest<HTMLElement>('[data-profile-row]');
  if (!row?.parentElement) return null;
  const group = row.closest<HTMLElement>('.group');
  const count = group?.querySelector<HTMLElement>('.group__count') ?? null;
  const mutualCount = root.closest<HTMLElement>('.page')?.querySelector<HTMLElement>('.friends-count') ?? null;
  const empty = root.closest<HTMLElement>('.page')?.querySelector<HTMLElement>('.empty-card') ?? null;
  return {
    parent: row.parentElement,
    nextSibling: row.nextSibling,
    row,
    count,
    countText: count?.textContent ?? null,
    mutualCount,
    mutualCountText: mutualCount?.textContent ?? null,
    empty,
    emptyDisplay: empty?.hidden ? 'none' : '',
  };
}

function optimistic(snapshot: Snapshot, root: HTMLElement): void {
  snapshot.row.hidden = true;
  updateCounts(snapshot, -1);
  syncGroups(root);
}

function rollback(snapshot: Snapshot, root: HTMLElement): void {
  const point = snapshot.nextSibling?.parentNode === snapshot.parent ? snapshot.nextSibling : null;
  snapshot.row.hidden = false;
  snapshot.parent.insertBefore(snapshot.row, point);
  if (snapshot.count && snapshot.countText !== null) snapshot.count.textContent = snapshot.countText;
  if (snapshot.mutualCount && snapshot.mutualCountText !== null) {
    snapshot.mutualCount.textContent = snapshot.mutualCountText;
  }
  if (snapshot.empty) snapshot.empty.style.display = snapshot.emptyDisplay ?? '';
  syncGroups(root);
}

function mutationController(signal: AbortSignal): { controller: AbortController; cleanup: () => void } {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  if (signal.aborted) abort();
  const timer = window.setTimeout(abort, PROFILE_MUTATION_TIMEOUT_MS);
  return {
    controller,
    cleanup: () => {
      window.clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    },
  };
}

async function reconcileFromProfile(root: HTMLElement): Promise<void> {
  const response = await fetch('/profile', {
    credentials: 'same-origin',
    headers: { accept: 'text/html' },
  });
  if (!response.ok) throw new Error(FAILED_COPY);
  const next = new DOMParser().parseFromString(await response.text(), 'text/html');
  const nextLists = next.querySelector<HTMLElement>('.circle-lists');
  const currentLists = root.querySelector<HTMLElement>('.circle-lists');
  if (nextLists && currentLists) {
    currentLists.replaceChildren(
      ...Array.from(nextLists.childNodes).map((node) => document.importNode(node, true)),
    );
  }
  const currentCount = root.closest<HTMLElement>('.page')?.querySelector<HTMLElement>('.friends-count');
  const nextCount = next.querySelector<HTMLElement>('.friends-count');
  if (currentCount && nextCount) currentCount.textContent = nextCount.textContent;
  syncGroups(root);
}

async function submitProfileAction(
  root: HTMLElement,
  form: HTMLFormElement,
  rootSignal: AbortSignal,
): Promise<void> {
  if (form.dataset.profileSubmitting === 'true') return;
  form.dataset.profileSubmitting = 'true';
  setBusy(form, true);
  const snapshot = capture(form, root);
  if (snapshot) optimistic(snapshot, root);
  clearAlert();
  const { controller, cleanup } = mutationController(rootSignal);
  try {
    const response = await fetch(form.action, {
      method: 'POST',
      body: new FormData(form),
      credentials: 'same-origin',
      headers: JSON_HEADERS,
      signal: controller.signal,
    });
    let payload: unknown = null;
    try { payload = await response.json(); } catch { /* fixed fallback copy */ }
    if (response.status !== 200 || !isResult(payload)) {
      const message = payload && typeof payload === 'object' &&
        typeof (payload as { message?: unknown }).message === 'string'
        ? (payload as { message: string }).message
        : FAILED_COPY;
      throw new Error(message);
    }
    // Invite/accept need authoritative person data to become a list row. Keep
    // their no-layout-shift success signal by clearing the submitted invite,
    // while a normal revisit/backfill is still exact server-rendered state.
    if (new FormData(form).get('intent') === 'invite') {
      const input = form.querySelector<HTMLInputElement>('[name="handle"]');
      if (input) input.value = '';
    }
    try {
      await reconcileFromProfile(root);
    } catch {
      // The mutation committed; never restore a stale row after a refresh failure.
      showAlert('Your circle changed. Refresh to see the latest state.');
    }
  } catch (error) {
    if (snapshot) rollback(snapshot, root);
    showAlert(error instanceof Error && error.name !== 'AbortError' ? error.message : FAILED_COPY);
  } finally {
    cleanup();
    delete form.dataset.profileSubmitting;
    setBusy(form, false);
  }
}

function setupRoot(root: HTMLElement, signal: AbortSignal): void {
  if (root.dataset.mutationReady === 'true') return;
  root.dataset.mutationReady = 'true';
  root.addEventListener('submit', (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || !root.contains(form)) return;
    if (!form.matches('[data-profile-mutation], .invite-form')) return;
    event.preventDefault();
    event.stopPropagation();
    void submitProfileAction(root, form, signal);
  }, { capture: true, signal });
}

function bindLifecycle(): void {
  const state = runtime();
  if (state.bound) return;
  state.bound = true;
  const refresh = () => initProfileMutations();
  document.addEventListener('astro:after-swap', refresh);
  document.addEventListener('astro:page-load', refresh);
}


interface CreateInviteLinkResponse {
  invite: { id: string };
  secret: string;
}

function isCreateInviteLinkResponse(value: unknown): value is CreateInviteLinkResponse {
  if (!value || typeof value !== 'object') return false;
  const response = value as Partial<CreateInviteLinkResponse>;
  return Boolean(
    response.invite &&
      typeof response.invite.id === 'string' &&
      typeof response.secret === 'string',
  );
}

async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const input = document.createElement('textarea');
  input.value = text;
  input.setAttribute('readonly', '');
  input.style.position = 'fixed';
  input.style.opacity = '0';
  document.body.appendChild(input);
  input.select();
  const copied = document.execCommand?.('copy') === true;
  input.remove();
  if (!copied) throw new Error('copy failed');
}

export function createInviteLinkResult(status: number, ok: boolean, payload: unknown, origin: string):
  | { ok: true; url: string }
  | { ok: false; message: string } {
  if (status === 429) return { ok: false, message: 'You have five open invite links. Cancel one before creating another.' };
  if (!ok || !isCreateInviteLinkResponse(payload)) {
    return { ok: false, message: 'Could not create an invite link. Try again.' };
  }
  return { ok: true, url: `${origin}/invite/${encodeURIComponent(payload.invite.id)}#${payload.secret}` };
}

async function createInviteLink(root: HTMLElement, button: HTMLButtonElement): Promise<void> {
  const status = root.querySelector<HTMLElement>('[data-invite-link-status]');
  const result = root.querySelector<HTMLElement>('[data-invite-link-result]');
  const field = root.querySelector<HTMLInputElement>('[data-invite-link-url]');
  const setStatus = (text: string) => { if (status) status.textContent = text; };
  button.disabled = true;
  setStatus('Creating invite link…');
  try {
    const response = await fetch('/api/invites/create', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: '{}',
    });
    const payload: unknown = await response.json().catch(() => null);
    const created = createInviteLinkResult(response.status, response.ok, payload, window.location.origin);
    if (!created.ok) {
      setStatus(created.message);
      return;
    }
    const url = created.url;
    if (field) field.value = url;
    setStatus('Refreshing your pending invites…');
    try { await reconcileFromProfile(root); } catch { /* the one-time URL remains usable */ }
    if (result) result.hidden = false;
    setStatus('Your invite link is ready to share.');
  } catch {
    setStatus('Could not create an invite link. Try again.');
  } finally {
    button.disabled = false;
  }
}

export function initInviteLinkCreation(root: ParentNode = document): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  root.querySelectorAll<HTMLElement>('[data-profile-friend-actions]').forEach((profileRoot) => {
    if (profileRoot.dataset.inviteLinkReady === 'true') return;
    profileRoot.dataset.inviteLinkReady = 'true';
    const create = profileRoot.querySelector<HTMLButtonElement>('[data-create-invite-link]');
    const copy = profileRoot.querySelector<HTMLButtonElement>('[data-copy-invite-link]');
    const field = profileRoot.querySelector<HTMLInputElement>('[data-invite-link-url]');
    create?.addEventListener('click', () => { void createInviteLink(profileRoot, create); });
    copy?.addEventListener('click', async () => {
      if (!field?.value) return;
      const status = profileRoot.querySelector<HTMLElement>('[data-invite-link-status]');
      copy.disabled = true;
      try {
        await copyText(field.value);
        if (status) status.textContent = 'Invite link copied.';
      } catch {
        field.focus();
        field.select();
        if (status) status.textContent = 'Select and copy the invite link.';
      } finally {
        copy.disabled = false;
      }
    });
  });
}

export function initProfileMutations(root: ParentNode = document): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  bindLifecycle();
  initInviteLinkCreation(root);
  const state = runtime();
  for (const [element, controller] of state.roots) {
    if (!element.isConnected) {
      controller.abort();
      state.roots.delete(element);
    }
  }
  root.querySelectorAll<HTMLElement>(ROOT_SELECTOR).forEach((element) => {
    if (element.dataset.mutationReady === 'true') return;
    const controller = new AbortController();
    setupRoot(element, controller.signal);
    state.roots.set(element, controller);
  });
}
