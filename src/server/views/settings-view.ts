// Pure D42 #145/#155 settings registry and view model: validated section
// metadata only, with no Astro, session, PDS, network or clock dependencies.
// Tests: settings-view.unit.test.ts.

interface SettingsSectionMetadata {
  id: string;
  title: string;
  summary: string;
}

export interface SettingsReservedSection extends SettingsSectionMetadata {
  state: 'reserved';
}

export interface SettingsReadySection extends SettingsSectionMetadata {
  state: 'ready';
  href: string;
}

export type SettingsSection = SettingsReservedSection | SettingsReadySection;

export type SettingsView =
  | {
      kind: 'empty';
      reserved: readonly SettingsReservedSection[];
    }
  | {
      kind: 'ready';
      sections: readonly SettingsReadySection[];
      reserved: readonly SettingsReservedSection[];
    };

const SECTION_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UNSAFE_TEXT = /[\u0000-\u001f\u007f<>]/;

export const SETTINGS_SECTIONS = Object.freeze([
  Object.freeze({
    id: 'sessions',
    title: 'Sessions',
    summary: 'Manage sessions on signed-in devices.',
    state: 'ready',
    href: settingsHref('sessions'),
  }),
  Object.freeze({
    id: 'account-deletion',
    title: 'Account deletion',
    summary: 'Permanently delete this chatmo account.',
    state: 'reserved',
  }),
] as const satisfies readonly SettingsSection[]);

function assertSafeSectionId(id: string): void {
  if (!SECTION_ID.test(id)) throw new Error(`unsafe settings section id: ${id}`);
}

export function settingsHref(id: string): string {
  assertSafeSectionId(id);
  return `/settings/${id}`;
}

function validateSection(section: SettingsSection): void {
  const state = (section as { state: unknown }).state;
  if (state !== 'ready' && state !== 'reserved') {
    throw new Error(`unknown settings section state: ${String(state)}`);
  }
  assertSafeSectionId(section.id);

  for (const [name, value] of [
    ['title', section.title],
    ['summary', section.summary],
  ] as const) {
    if (!value.trim() || value !== value.trim() || UNSAFE_TEXT.test(value)) {
      throw new Error(`unsafe settings section ${name}`);
    }
  }
  if (section.state === 'ready') {
    if (section.href !== settingsHref(section.id)) {
      throw new Error(`unsafe settings section href: ${section.href}`);
    }
    return;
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
    if (section.state === 'ready') {
      return Object.freeze({
        id: section.id,
        title: section.title,
        summary: section.summary,
        state: 'ready' as const,
        href: section.href,
      }) satisfies SettingsReadySection;
    }
    return Object.freeze({
      id: section.id,
      title: section.title,
      summary: section.summary,
      state: 'reserved' as const,
    }) satisfies SettingsReservedSection;
  });

  const ready = Object.freeze(
    validated.filter((section): section is SettingsReadySection => section.state === 'ready'),
  );
  const reserved = Object.freeze(
    validated.filter(
      (section): section is SettingsReservedSection => section.state === 'reserved',
    ),
  );
  if (ready.length > 0) return Object.freeze({ kind: 'ready', sections: ready, reserved });
  return Object.freeze({ kind: 'empty', reserved });
}
