// D46 profile hub tab switcher: button-driven, keyboard-accessible in-page
// tabs (profile / friends / settings) scoped per `[data-profile-hub]` root so
// multiple dev-preview frames coexist, with an optional external tablist
// (`[data-profile-tabs]` in the live shared AppTopBar) linked by aria-controls.
// Tests: profile-hub-tabs.unit.test.ts.
import { registerPageRuntime } from '../layouts/page-runtime';

const TABS = ['profile', 'friends', 'settings'] as const;
type ProfileTab = (typeof TABS)[number];

function isProfileTab(value: string | undefined): value is ProfileTab {
  return value === 'profile' || value === 'friends' || value === 'settings';
}

function hubFrom(node: Element | null): HTMLElement | null {
  return node?.closest<HTMLElement>('[data-profile-hub]') ?? null;
}

function hubForTab(button: HTMLButtonElement): HTMLElement | null {
  const direct = hubFrom(button);
  if (direct) return direct;
  const panelId = button.getAttribute('aria-controls');
  if (!panelId) return null;
  const panel = button.ownerDocument.getElementById(panelId);
  return panel?.closest<HTMLElement>('[data-profile-hub]') ?? null;
}

function tabButtons(root: HTMLElement): HTMLButtonElement[] {
  const internal = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-profile-tab]'));
  if (internal.length > 0) return internal;
  const panelIds = new Set(
    Array.from(root.querySelectorAll<HTMLElement>('[role="tabpanel"]'))
      .map((panel) => panel.id)
      .filter(Boolean),
  );
  return Array.from(
    root.ownerDocument.querySelectorAll<HTMLButtonElement>(
      '[data-profile-tabs] [data-profile-tab]',
    ),
  ).filter((button) => {
    const panelId = button.getAttribute('aria-controls');
    return Boolean(panelId && panelIds.has(panelId));
  });
}

function syncUrl(root: HTMLElement, tab: ProfileTab): void {
  if (root.dataset.profileHubSyncUrl !== 'true') return;
  const win = root.ownerDocument.defaultView;
  if (!win) return;
  const url = new URL(win.location.href);
  if (tab === 'profile') url.searchParams.delete('tab');
  else url.searchParams.set('tab', tab);
  const next = `${url.pathname}${url.search}${url.hash}`;
  if (next !== `${win.location.pathname}${win.location.search}${win.location.hash}`) {
    win.history.replaceState(win.history.state, '', next);
  }
}

export function selectProfileTab(root: HTMLElement, tab: string): void {
  if (!isProfileTab(tab)) return;
  root.dataset.activeTab = tab;
  for (const button of tabButtons(root)) {
    const key = button.dataset.profileTab;
    const selected = key === tab;
    button.setAttribute('aria-selected', selected ? 'true' : 'false');
    button.tabIndex = selected ? 0 : -1;
    const panelId = button.getAttribute('aria-controls');
    if (panelId) {
      const panel = root.ownerDocument.getElementById(panelId);
      if (panel) panel.hidden = !selected;
    }
  }
  syncUrl(root, tab);
}

function handleClick(event: MouseEvent): void {
  const target = event.target instanceof Element ? event.target : null;
  const button = target?.closest<HTMLButtonElement>('[data-profile-tab]');
  if (!button) return;
  const root = hubForTab(button);
  if (!root) return;
  const tab = button.dataset.profileTab;
  if (isProfileTab(tab)) selectProfileTab(root, tab);
}

function handleKeydown(event: KeyboardEvent): void {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  const target = event.target instanceof Element ? event.target : null;
  const button = target?.closest<HTMLButtonElement>('[data-profile-tab]');
  if (!button) return;
  const root = hubForTab(button);
  if (!root) return;
  const buttons = tabButtons(root);
  if (buttons.length === 0) return;
  const current = buttons.indexOf(button);
  if (current < 0) return;
  let next = current;
  if (event.key === 'ArrowLeft') next = (current - 1 + buttons.length) % buttons.length;
  else if (event.key === 'ArrowRight') next = (current + 1) % buttons.length;
  else if (event.key === 'Home') next = 0;
  else next = buttons.length - 1;
  const nextButton = buttons[next];
  if (!nextButton) return;
  event.preventDefault();
  const tab = nextButton.dataset.profileTab;
  if (isProfileTab(tab)) selectProfileTab(root, tab);
  nextButton.focus();
}

function syncAllHubs(doc: Document): void {
  for (const root of doc.querySelectorAll<HTMLElement>('[data-profile-hub]')) {
    const active = root.dataset.activeTab;
    if (isProfileTab(active)) selectProfileTab(root, active);
  }
}

export function initProfileHub(): void {
  registerPageRuntime('profile-hub', (doc) => {
    doc.addEventListener('click', handleClick);
    doc.addEventListener('keydown', handleKeydown);
    doc.addEventListener('astro:page-load', () => syncAllHubs(doc));
    syncAllHubs(doc);
  });
}
