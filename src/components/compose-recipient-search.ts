// Compose popover recipient filter: narrows the rendered mutual rows by name,
// handle/meta or DID. Pure text helpers are exported for unit tests; the DOM
// binding is idempotent per panel and ClientRouter-safe (page-load re-init).
// Used by ComposeRecipientList.astro; tests: compose-recipient-search.unit.
//
// Mobile keyboard notes: the search input stays a 16px text field (no iOS
// zoom), does not autofocus on coarse pointers (the keyboard opens only when
// the user taps the field, so recent contacts stay visible first), and Escape
// clears a non-empty query before the native popover light-dismiss closes it.

export function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchesRecipientQuery(haystack: string, query: string): boolean {
  const tokens = normalizeSearchText(query).split(' ').filter(Boolean);
  if (tokens.length === 0) return true;
  const target = normalizeSearchText(haystack);
  return tokens.every((token) => target.includes(token));
}

type PopoverElement = HTMLElement & {
  matches(selectors: string): boolean;
  showPopover?: () => void;
  hidePopover?: () => void;
};

function visibleRowLinks(rows: HTMLElement[]): HTMLAnchorElement[] {
  const links: HTMLAnchorElement[] = [];
  for (const row of rows) {
    if (row.hidden) continue;
    const link = row.querySelector<HTMLAnchorElement>('a[href]');
    if (link) links.push(link);
  }
  return links;
}

function setupPanel(panel: HTMLElement): void {
  if (panel.dataset.recipientSearchReady === 'true') return;
  const input = panel.querySelector<HTMLInputElement>('[data-recipient-search-input]');
  const clear = panel.querySelector<HTMLButtonElement>('[data-recipient-search-clear]');
  const empty = panel.querySelector<HTMLElement>('[data-recipient-empty]');
  const status = panel.querySelector<HTMLElement>('[data-recipient-status]');
  const scroll = panel.querySelector<HTMLElement>('[data-recipient-scroll]');
  const rows = Array.from(panel.querySelectorAll<HTMLElement>('[data-recipient-row]'));
  if (!input) return;
  panel.dataset.recipientSearchReady = 'true';

  const popover = panel.closest<PopoverElement>('[popover]');

  function apply(resetScroll = false): void {
    const query = input!.value;
    const active = normalizeSearchText(query).length > 0;
    let count = 0;
    for (const row of rows) {
      const matches = matchesRecipientQuery(row.dataset.recipientSearch ?? '', query);
      row.hidden = !matches;
      if (matches) count += 1;
    }
    if (empty) empty.hidden = count > 0;
    if (clear) clear.hidden = query.length === 0;
    panel!.dataset.recipientFilter = active ? 'active' : 'idle';
    if (status) {
      if (!active) {
        status.textContent = `${count} ${count === 1 ? 'contact' : 'contacts'}`;
      } else {
        status.textContent =
          count === 0
            ? 'no matching contacts'
            : `${count} matching ${count === 1 ? 'contact' : 'contacts'}`;
      }
    }
    if (resetScroll && scroll) scroll.scrollTop = 0;
  }

  function clearQuery(focusInput: boolean): void {
    if (input!.value === '') {
      apply();
      return;
    }
    input!.value = '';
    apply(true);
    if (focusInput) input!.focus({ preventScroll: true });
  }

  input.addEventListener('input', () => apply(true));

  clear?.addEventListener('click', () => clearQuery(true));

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (input.value !== '') {
        event.preventDefault();
        event.stopPropagation();
        clearQuery(false);
      }
      return;
    }
    if (event.key === 'ArrowDown') {
      const first = visibleRowLinks(rows)[0];
      if (first) {
        event.preventDefault();
        first.focus({ preventScroll: false });
      }
      return;
    }
    if (event.key === 'Enter') {
      const first = visibleRowLinks(rows)[0];
      event.preventDefault();
      first?.click();
    }
  });

  panel.addEventListener('keydown', (event) => {
    if (event.target === input) return;
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const links = visibleRowLinks(rows);
    if (links.length === 0) return;
    const current = event.target instanceof Element ? event.target.closest('a[href]') : null;
    const index = current ? links.indexOf(current as HTMLAnchorElement) : -1;
    if (index < 0) return;
    event.preventDefault();
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    const next = links[(index + delta + links.length) % links.length];
    next?.focus({ preventScroll: false });
  });

  popover?.addEventListener('toggle', (event) => {
    const toggle = event as ToggleEvent;
    if (toggle.newState === 'open') {
      apply();
      const coarse = window.matchMedia?.('(hover: none), (pointer: coarse)').matches ?? false;
      const mobileFrame = Boolean(popover.closest('[data-frame="mobile"]'));
      if (!coarse && !mobileFrame) {
        requestAnimationFrame(() => {
          if (popover.matches(':popover-open')) input.focus({ preventScroll: true });
        });
      }
    } else {
      if (input.value !== '') clearQuery(false);
      else apply();
      input.blur();
    }
  });

  apply();
}

export function setupComposeRecipientSearches(root: ParentNode = document): void {
  for (const panel of root.querySelectorAll<HTMLElement>('[data-recipient-search-panel]')) {
    setupPanel(panel);
  }
}
