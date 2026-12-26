import { describe, expect, it } from 'vitest';
import {
  SETTINGS_SECTIONS,
  buildSettingsView,
  type SettingsSection,
} from './settings-view';

describe('settings view registry', () => {
  it('exposes stable reserved extension points in order', () => {
    expect(SETTINGS_SECTIONS.map(({ id, state }) => ({ id, state }))).toEqual([
      { id: 'sessions', state: 'reserved' },
      { id: 'account-deletion', state: 'reserved' },
    ]);
  });

  it('builds the stable empty view while keeping reserved metadata', () => {
    const view = buildSettingsView();

    expect(view.kind).toBe('empty');
    expect(view.reserved).toEqual(SETTINGS_SECTIONS);
    expect('sections' in view).toBe(false);
  });

  it('exposes ready metadata separately from reserved extension points', () => {
    const ready: SettingsSection = {
      id: 'sessions',
      title: 'Sessions',
      summary: 'Manage sessions on signed-in devices.',
      state: 'ready',
    };
    const view = buildSettingsView([ready, SETTINGS_SECTIONS[1]]);

    expect(view.kind).toBe('ready');
    if (view.kind !== 'ready') throw new Error('expected a ready settings view');
    expect(view.sections).toEqual([ready]);
    expect(view.reserved).toEqual([SETTINGS_SECTIONS[1]]);
  });

  it.each([
    ['empty id', { id: '', title: 'Sessions', summary: 'Manage sessions.', state: 'reserved' }],
    ['unsafe id', { id: '../sessions', title: 'Sessions', summary: 'Manage sessions.', state: 'reserved' }],
    ['empty title', { id: 'sessions', title: ' ', summary: 'Manage sessions.', state: 'reserved' }],
    ['unsafe summary', { id: 'sessions', title: 'Sessions', summary: '<script>bad</script>', state: 'reserved' }],
  ] as const)('rejects %s registry metadata', (_label, section) => {
    expect(() => buildSettingsView([section as SettingsSection])).toThrow();
  });

  it('rejects duplicate section ids', () => {
    const duplicate = [SETTINGS_SECTIONS[0], SETTINGS_SECTIONS[0]];

    expect(() => buildSettingsView(duplicate)).toThrow(/duplicate/i);
  });
});
