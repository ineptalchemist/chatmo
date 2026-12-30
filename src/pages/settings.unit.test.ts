import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockState = vi.hoisted(() => ({
  session: null as null | { did: string; view: Record<string, never> },
}));

vi.mock('../server/space-view', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../server/space-view')>();
  return {
    ...actual,
    resolveViewer: async () => mockState.session,
  };
});

import SettingsFramework from '../components/SettingsFramework.astro';
import SettingsPage from './settings.astro';
import { buildSettingsView, settingsHref } from '../server/views/settings-view';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

beforeEach(() => {
  mockState.session = null;
});

describe('D42 unlinked /settings framework', () => {
  it('redirects signed-out GET requests to /', async () => {
    const container = await AstroContainer.create();
    const response = await container.renderToResponse(SettingsPage, {
      request: new Request('https://chatmo.localtest.me/settings'),
    });

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/');
  });

  it('renders the authenticated settings shell with appearance controls and ready sessions link without reserved actions', async () => {
    mockState.session = { did: 'did:plc:settingsviewer', view: {} };
    const container = await AstroContainer.create();
    const response = await container.renderToResponse(SettingsPage, {
      request: new Request('https://chatmo.localtest.me/settings', {
        headers: { cookie: 'sid=settings-session' },
      }),
    });
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain('class="settings-stage"');
    expect(html).toContain('id="settings-title"');
    expect(html).toContain('data-settings-state="ready"');
    expect(html).toContain('href="/settings/sessions"');
    expect(html).toContain('<strong>Sessions</strong>');
    expect(html).toContain('data-palette-choice="pearl-dark"');
    expect(html).toContain('data-palette-choice="sunfade-light"');
    expect(html).toContain('data-motion-toggle');
    expect(html).toContain('data-feedback-prompt');
    expect(html).toContain('href="mailto:liminal.architect@proton.me?subject=chatmo%20feedback"');
    expect(html).toContain('<strong>leave feedback</strong>');
    expect(html).not.toContain('Settings sections will appear here.');
    expect(html).not.toContain('Account deletion');
  });

  it('renders ready sections as links without surfacing reserved metadata', async () => {
    const view = buildSettingsView([
      {
        id: 'sessions',
        title: 'Sessions',
        summary: 'Manage sessions on signed-in devices.',
        state: 'ready',
        href: settingsHref('sessions'),
      },
      {
        id: 'account-deletion',
        title: 'Account deletion',
        summary: 'Permanently delete this chatmo account.',
        state: 'reserved',
      },
    ]);
    const container = await AstroContainer.create();
    const html = await container.renderToString(SettingsFramework, { props: { view } });

    expect(html).toContain('data-settings-state="ready"');
    expect(html).toContain('<ul');
    // one ready section row plus the two fixed policy links
    expect(html.match(/<li\b/g)).toHaveLength(3);
    expect(html).toContain('href="/settings/sessions"');
    expect(html).toContain('<strong>Sessions</strong>');
    expect(html).toContain('<span>Manage sessions on signed-in devices.</span>');
    expect(html).toContain('aria-label="Policies"');
    expect(html).toContain('href="/privacy"');
    expect(html).toContain('href="/terms"');
    expect(html).not.toContain('Account deletion');
    expect(html).not.toContain('Permanently delete this chatmo account.');
  });
  it('rejects POST without a settings form action', async () => {
    mockState.session = { did: 'did:plc:settingsviewer', view: {} };
    const container = await AstroContainer.create();
    const response = await container.renderToResponse(SettingsPage, {
      request: new Request('https://chatmo.localtest.me/settings', { method: 'POST' }),
    });

    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET');
  });

  it('owns /settings with the framework registry and GET-only route boundary', async () => {
    const route = await read('src/pages/settings.astro');

    expect(route).toContain("if (!session) return Astro.redirect('/');");
    expect(route).toContain("buildSettingsView");
    expect(route).toContain("../server/views/settings-view");
    expect(route).toContain("SettingsFramework");
    expect(route).toContain("Astro.request.method !== 'GET'");
    expect(route).not.toMatch(/FormData|action=|Astro\.request\.method\s*===\s*['"]POST['"]/i);
  });
});
