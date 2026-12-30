import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { describe, expect, it } from 'vitest';
import ComposeRecipientList from './ComposeRecipientList.astro';
import {
  matchesRecipientQuery,
  normalizeSearchText,
} from './compose-recipient-search';
import { buildComposeRecipientsView } from '../server/views/messages-view';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

const PEER_BOB = 'did:plc:bob';
const PEER_ANA = 'did:plc:ana';

describe('D46 compose recipient search', () => {
  it('normalizes case, accents and extra whitespace', () => {
    expect(normalizeSearchText('  Renée   Ångström  ')).toBe('renee angstrom');
    expect(matchesRecipientQuery('Renée renee.test', 'rene')).toBe(true);
    expect(matchesRecipientQuery('Renée renee.test', 'RENEE test')).toBe(true);
    expect(matchesRecipientQuery('Renée renee.test', 'zzz')).toBe(false);
    expect(matchesRecipientQuery('Bob bob.test', '   ')).toBe(true);
    expect(matchesRecipientQuery('Bob bob.test', '')).toBe(true);
  });

  it('renders the search field and filter hooks only when searchable is opted in', async () => {
    const view = buildComposeRecipientsView({
      mutuals: [PEER_BOB, PEER_ANA],
      threads: [],
      profiles: new Map([
        [PEER_BOB, { displayName: 'Bob', handle: 'bob.test' }],
        [PEER_ANA, { displayName: 'Ana', handle: 'ana.test' }],
      ]),
    });
    const container = await AstroContainer.create();

    const plain = await container.renderToString(ComposeRecipientList, {
      props: { view, idPrefix: 'plain-' },
    });
    expect(plain).not.toContain('data-recipient-search-input');
    expect(plain).not.toContain('recipient-search__icon');
    expect(plain).toContain('data-recipient-row');

    const searchable = await container.renderToString(ComposeRecipientList, {
      props: { view, searchable: true, idPrefix: 'mobile-' },
    });
    expect(searchable).toContain('data-recipient-search-panel="true"');
    expect(searchable).toContain('id="mobile-recipient-search"');
    expect(searchable).toContain('type="search"');
    expect(searchable).toContain('inputmode="search"');
    expect(searchable).toContain('enterkeyhint="search"');
    expect(searchable).toContain('autocomplete="off"');
    expect(searchable).toContain('autocapitalize="none"');
    expect(searchable).toContain('placeholder="contacts"');
    expect(searchable).not.toContain('placeholder="search');
    expect(searchable).toContain('aria-label="Search contacts"');
    expect(searchable).toContain('aria-controls="mobile-recipient-list"');
    expect(searchable).toContain('data-recipient-search-clear');
    expect(searchable).toContain('data-recipient-search="Bob @bob.test did:plc:bob"');
    expect(searchable).toContain('data-recipient-did="did:plc:bob"');
    expect(searchable).toContain('data-recipient-empty');
    expect(searchable).toContain('no matching contacts');
    expect(searchable).toContain('data-recipient-status');
    expect(searchable).toContain('aria-live="polite"');
  });

  it('keeps the no-mutuals card free of search and enables search on the live messages dock', async () => {
    const container = await AstroContainer.create();
    const html = await container.renderToString(ComposeRecipientList, {
      props: { view: { kind: 'no-mutuals' as const }, searchable: true },
    });
    expect(html).toContain('your circle is empty');
    expect(html).not.toContain('data-recipient-search-input');

    const dock = await read('src/components/StoryDock.astro');
    expect(dock).toContain('recipientSearch?: boolean;');
    expect(dock).toContain('recipientSearch = false');
    expect(dock).toContain('data-recipient-searchable');
    expect(dock).toContain('searchable={recipientSearch}');
    expect(dock).toContain("dock-recipients[data-recipient-searchable='true']");
    expect(dock).toContain('--shell-height');

    // Live /messages uses the shared MessagesShell's searchable dock popover
    // and morph form, while the page owns the live runtime wiring.
    const messages = await read('src/pages/messages/index.astro');
    const shell = await read('src/components/MessagesShell.astro');
    expect(messages).toContain('recipientSearch');
    expect(shell).toContain('recipientSearch');
    expect(shell).toContain('<MorphComposer');
    expect(shell).toContain('data-morph-dock');
    expect(messages).toContain("import { initMessagesLive } from '../../components/messages-live';");
  });

  it('wires keyboard-friendly search behaviors and mobile viewport handling', async () => {
    const runtime = await read('src/components/compose-recipient-search.ts');
    expect(runtime).toContain("event.key === 'Escape'");
    expect(runtime).toContain("event.key === 'ArrowDown'");
    expect(runtime).toContain("'ArrowUp'");
    expect(runtime).toContain("event.key === 'Enter'");
    expect(runtime).toContain("popover?.addEventListener('toggle'");
    expect(runtime).toContain('(hover: none), (pointer: coarse)');
    expect(runtime).toContain("popover.closest('[data-frame=\"mobile\"]')");
    expect(runtime).toContain('setupComposeRecipientSearches');

    const list = await read('src/components/ComposeRecipientList.astro');
    expect(list).toContain('d46-search-field');
    expect(list).toContain('d46-search-input');
    expect(list).toContain('d46-search-clear');
    expect(list).toContain('.recipient-item[hidden]');
    expect(list).toContain('overscroll-behavior: contain;');
    expect(list).toContain('scroll-padding-block: var(--recipient-scroll-pad);');
    const sharedCss = await read('src/styles/d46.css');
    expect(sharedCss).toContain("[data-frame='mobile'] .d46-search-input");
    expect(sharedCss).toContain('font-size: var(--typography-size-input);');
    expect(sharedCss).toContain('--d46-search-border-focus');
    expect(sharedCss).toContain('--d46-search-focus-shadow');

    const hub = await read('src/components/messages-hub.ts');
    expect(hub).toContain('syncExpandedHeight');
    expect(hub).toContain('ResizeObserver');
    expect(hub).toContain("window.visualViewport?.addEventListener('resize'");
    expect(hub).toContain('stickToBottom');
    expect(hub).toContain('applyListSearch');
    expect(hub).toContain('normalizeSearchText');
    expect(hub).toContain('data-recipient-searchable="true"');
    expect(hub).toContain('hidePopover?.()');
    expect(hub).toContain('resetListSearch();');

    const live = await read('src/components/messages-live.ts');
    expect(live).toContain('--shell-height');
    expect(live).toContain("messages-hub:send-state");
    expect(live).toContain("messages-hub:state-change");
    expect(live).toContain('keyboardOpen');
    expect(live).toContain("registerPageRuntime('messages-live'");

    const page = await read('src/pages/dev/messages-prototype.astro');
    expect(page).toContain('interactive-widget=resizes-visual');
    expect(page).toContain('viewport-fit=cover');
    expect(page).toContain('window.visualViewport');
    expect(page).toContain("root.classList.toggle('keyboard-open', keyboardOpen)");
    expect(page).toContain('keyboard: 300');
    expect(page).toContain('--keyboard-inset');
    expect(page).toContain('recipientSearch');
    expect(page).toContain('--shell-height');
  });
});
