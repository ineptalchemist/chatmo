import { readFile, readdir } from 'node:fs/promises';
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

async function astroSources(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) return astroSources(absolute);
      return entry.name.endsWith('.astro') ? [await readFile(absolute, 'utf8')] : [];
    }),
  );
  return files.flat();
}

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

  it('renders the authenticated ready sessions link without reserved actions', async () => {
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
    expect(html).toContain('<h1 id="settings-title">Settings</h1>');
    expect(html).toContain('data-settings-state="ready"');
    expect(html).toContain('<a href="/settings/sessions">');
    expect(html).toContain('<h2>Sessions</h2>');
    expect(html).not.toContain('Settings sections will appear here.');
    expect(html).not.toContain('Account deletion');
    expect(html).not.toMatch(/<(form|button)\b/i);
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
    expect(html.match(/<li\b/g)).toHaveLength(1);
    expect(html).toContain('<a href="/settings/sessions">');
    expect(html).toContain('<h2>Sessions</h2>');
    expect(html).toContain('<p>Manage sessions on signed-in devices.</p>');
    expect(html).not.toContain('Account deletion');
    expect(html).not.toContain('Permanently delete this chatmo account.');
    expect(html).not.toMatch(/<(form|button|script)\b/i);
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

  it('owns /settings with the framework registry and no app link or POST contract', async () => {
    const route = await read('src/pages/settings.astro');
    const framework = await read('src/components/SettingsFramework.astro');
    const routeAndFramework = `${route}\n${framework}`;

    expect(route).toContain("if (!session) return Astro.redirect('/');");
    expect(route).toContain("buildSettingsView");
    expect(route).toContain("../server/views/settings-view");
    expect(route).toContain("SettingsFramework");
    expect(routeAndFramework).not.toMatch(/href\s*=\s*["'](?:\/profile|\/settings)["']/);
    expect(routeAndFramework).not.toMatch(/<(form|button|script)\b/i);
    expect(route).toContain("Astro.request.method !== 'GET'");
    expect(route).not.toMatch(/FormData|action=|Astro\.request\.method\s*===\s*['"]POST['"]/i);

    const appSources = (
      await Promise.all([
        astroSources(path.join(ROOT, 'src/pages')),
        astroSources(path.join(ROOT, 'src/components')),
      ])
    ).flat();
    expect(appSources.join('\n')).not.toMatch(/href\s*=\s*["']\/settings(?:[/?#][^"']*)?["']/);
  });
});
