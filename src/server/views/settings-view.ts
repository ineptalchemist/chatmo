// Pure D42 #145 settings registry and view model: section metadata only, with
// no Astro, session, PDS, network or wall-clock dependencies.
// Tests: settings-view.unit.test.ts.

export type SettingsSectionState = 'ready' | 'reserved';

export interface SettingsSection {
  id: string;
  title: string;
  summary: string;
  state: SettingsSectionState;
}

export type SettingsView =
  | {
      kind: 'empty';
      reserved: readonly SettingsSection[];
    }
  | {
      kind: 'ready';
      sections: readonly SettingsSection[];
      reserved: readonly SettingsSection[];
    };

export const SETTINGS_SECTIONS = Object.freeze([
  Object.freeze({
    id: 'sessions',
    title: 'Sessions',
    summary: 'Manage sessions on signed-in devices.',
    state: 'reserved',
  }),
  Object.freeze({
    id: 'account-deletion',
    title: 'Account deletion',
    summary: 'Permanently delete this chatmo account.',
    state: 'reserved',
  }),
] as const satisfies readonly SettingsSection[]);

const SECTION_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UNSAFE_TEXT = /[\u0000-\u001f\u007f<>]/;

function validateSection(section: SettingsSection): void {
  if (!SECTION_ID.test(section.id)) throw new Error(`unsafe settings section id: ${section.id}`);
  for (const [name, value] of [
    ['title', section.title],
    ['summary', section.summary],
  ] as const) {
    if (!value.trim() || value !== value.trim() || UNSAFE_TEXT.test(value)) {
      throw new Error(`unsafe settings section ${name}`);
    }
  }
  if (section.state !== 'ready' && section.state !== 'reserved') {
    throw new Error(`unknown settings section state: ${String(section.state)}`);
  }
}

export function buildSettingsView(
  sections: readonly SettingsSection[] = SETTINGS_SECTIONS,
): SettingsView {
  const ids = new Set<string>();
  const validated = sections.map((section) => {
    validateSection(section);
    if (ids.has(section.id)) throw new Error(`duplicate settings section id: ${section.id}`);
    ids.add(section.id);
    return Object.freeze({ ...section });
  });

  const ready = Object.freeze(validated.filter((section) => section.state === 'ready'));
  const reserved = Object.freeze(validated.filter((section) => section.state === 'reserved'));
  if (ready.length > 0) return Object.freeze({ kind: 'ready', sections: ready, reserved });
  return Object.freeze({ kind: 'empty', reserved });
}
