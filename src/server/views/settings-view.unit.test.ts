import { describe, expect, it } from 'vitest';
import {
  SETTINGS_SECTIONS,
  buildSettingsView,
  settingsHref,
  type SettingsReadySection,
  type SettingsSection,
} from './settings-view';

const ready = (id: string): SettingsReadySection => ({
  id,
  title: `${id} title`,
  summary: `${id} summary`,
  state: 'ready',
  href: settingsHref(id),
});

describe('settings view registry', () => {
  it('exposes stable reserved extension points in order', () => {
    expect(SETTINGS_SECTIONS.map(({ id, state }) => ({ id, state }))).toEqual([
      { id: 'sessions', state: 'reserved' },
      { id: 'account-deletion', state: 'reserved' },
    ]);
  });

  it('builds a frozen stable empty view while keeping reserved metadata', () => {
    const view = buildSettingsView();

    expect(view.kind).toBe('empty');
    expect(view.reserved).toEqual(SETTINGS_SECTIONS);
    expect('sections' in view).toBe(false);
    expect(Object.isFrozen(view)).toBe(true);
    expect(Object.isFrozen(view.reserved)).toBe(true);
    expect(view.reserved.every(Object.isFrozen)).toBe(true);
  });

  it('separates ready and reserved sections in registry order', () => {
    const firstReady = ready('sessions');
    const secondReady = ready('account-deletion');
    const reserved: SettingsSection = {
      id: 'appearance',
      title: 'Appearance',
      summary: 'Choose how chatmo looks.',
      state: 'reserved',
    };
    const view = buildSettingsView([secondReady, reserved, firstReady]);

    expect(view.kind).toBe('ready');
    if (view.kind !== 'ready') throw new Error('expected a ready settings view');
    expect(view.sections).toEqual([secondReady, firstReady]);
    expect(view.reserved).toEqual([reserved]);
    expect(view.sections.every((section) => section.state === 'ready')).toBe(true);
    expect(view.reserved.every((section) => section.state === 'reserved')).toBe(true);
  });

  it.each([
    ['external', 'https://example.com/settings/sessions'],
    ['relative', 'settings/sessions'],
    ['root-relative wrong prefix', '/account/settings/sessions'],
    ['cross-id', '/settings/account-deletion'],
    ['query', '/settings/sessions?from=profile'],
    ['hash', '/settings/sessions#danger'],
    ['trailing slash', '/settings/sessions/'],
  ])('rejects a ready section with an %s href', (_label, href) => {
    const section = { ...ready('sessions'), href };

    expect(() => buildSettingsView([section])).toThrow(/href/i);
  });

  it.each([
    ['empty id', { id: '', title: 'Sessions', summary: 'Manage sessions.', state: 'reserved' }],
    ['path id', { id: '../sessions', title: 'Sessions', summary: 'Manage sessions.', state: 'reserved' }],
    ['uppercase id', { id: 'Sessions', title: 'Sessions', summary: 'Manage sessions.', state: 'reserved' }],
    ['empty title', { id: 'sessions', title: ' ', summary: 'Manage sessions.', state: 'reserved' }],
    ['untrimmed title', { id: 'sessions', title: ' Sessions', summary: 'Manage sessions.', state: 'reserved' }],
    ['unsafe title', { id: 'sessions', title: '<Sessions>', summary: 'Manage sessions.', state: 'reserved' }],
    ['control in summary', { id: 'sessions', title: 'Sessions', summary: 'Manage\u0000 sessions.', state: 'reserved' }],
    ['unsafe summary', { id: 'sessions', title: 'Sessions', summary: '<script>bad</script>', state: 'reserved' }],
  ] as const)('rejects %s registry metadata', (_label, section) => {
    expect(() => buildSettingsView([section as unknown as SettingsSection])).toThrow();
  });

  it('rejects duplicate section ids across states', () => {
    expect(() => buildSettingsView([SETTINGS_SECTIONS[0], ready('sessions')])).toThrow(
      /duplicate/i,
    );
  });

  it('builds an exact href only for a safe section id', () => {
    expect(settingsHref('account-deletion')).toBe('/settings/account-deletion');
    expect(() => settingsHref('../sessions')).toThrow(/id/i);
  });
});
