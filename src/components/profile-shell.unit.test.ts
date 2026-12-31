import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { describe, expect, it } from 'vitest';
import ProfileScreen from './ProfileScreen.astro';
import { buildProfileView } from '../server/views/profile-view';
import { buildHomeView } from '../server/views/home-view';
import { buildSettingsView } from '../server/views/settings-view';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

function screenProps() {
  const viewerDid = 'did:plc:viewer';
  const profile = { displayName: 'Alice', handle: 'alice.test' };
  return {
    viewer: { did: viewerDid, profile },
    view: buildProfileView({
      viewerDid,
      viewerProfile: profile,
      friends: { friends: [], incoming: [], outgoing: [] },
    }),
    homeView: buildHomeView({ viewerDid, subjectDid: viewerDid, profile, home: null }),
    settingsView: buildSettingsView(),
  };
}

describe('D46 shared profile screen shell', () => {
  it('renders the shared AppTopBar + ProfileHub shell for live and preview props', async () => {
    const container = await AstroContainer.create();
    const props = screenProps();
    const liveHtml = await container.renderToString(ProfileScreen, {
      props: { ...props, activeTab: 'friends', syncUrl: true },
    });
    expect(liveHtml).toContain('class="profile-screen app-shell"');
    expect(liveHtml).toContain('data-profile-screen="live"');
    expect(liveHtml).toContain('app-topbar--profile');
    expect(liveHtml).toContain('data-profile-tabs');
    expect(liveHtml).toContain('class="page"');
    expect(liveHtml).toContain('data-profile-hub');
    expect(liveHtml).not.toContain('profile-hub__header');
    expect(liveHtml).toContain('data-profile-tab="friends"');

    const previewHtml = await container.renderToString(ProfileScreen, {
      props: { ...props, activeTab: 'settings', idPrefix: 'mobile-', preview: true },
    });
    expect(previewHtml).toContain('class="profile-screen app-shell-surface profile-screen--preview"');
    expect(previewHtml).toContain('data-profile-screen="preview"');
    expect(previewHtml).not.toContain('app-shell"');
    expect(previewHtml).toContain('id="mobile-profile-tab-profile"');
    expect(previewHtml).toContain('app-topbar--profile');
    expect(previewHtml).not.toContain('syncUrl');
  });

  it('owns the app-shell/page/topbar structure and renders AppTopBar + ProfileHub from props', async () => {
    const shell = await read('src/components/ProfileScreen.astro');
    expect(shell).toContain("import AppTopBar from './AppTopBar.astro';");
    expect(shell).toContain("import ProfileHub from './ProfileHub.astro';");
    expect(shell).toContain("'profile-screen'");
    expect(shell).toContain("'app-shell': !preview");
    expect(shell).toContain("'app-shell-surface': preview");
    expect(shell).toContain("'profile-screen--preview': preview");
    expect(shell).toContain('<div class="page">');
    expect(shell).toContain('<AppTopBar');
    expect(shell).toContain('variant="profile"');
    expect(shell).toContain('viewer={viewer}');
    expect(shell).toContain('current');
    expect(shell).toContain('profileTab={activeTab}');
    expect(shell).toContain('profileTabsIdPrefix={idPrefix}');
    expect(shell).toContain('<ProfileHub');
    expect(shell).toContain('defaultTab={activeTab}');
    expect(shell).toContain('showHeader={false}');
    expect(shell).toContain('syncUrl={syncUrl}');
    expect(shell).toContain('preview?: boolean');
    expect(shell).toContain('data-profile-screen={preview ?');
  });

  it('keeps one shared .page scroller/padding rule for live and preview with documented handles', async () => {
    const shell = await read('src/components/ProfileScreen.astro');
    const pageRule = shell.match(/\n  \.page\s*\{([^}]+)\}/)?.[1] ?? '';
    for (const declaration of [
      'flex: 1 1 auto;',
      'min-height: 0;',
      'max-width: var(--size-viewport-desktop);',
      'margin: 0 auto;',
      'padding: var(--profile-page-pad-top) var(--profile-page-pad-x) var(--profile-page-pad-bottom);',
      'overflow-y: auto;',
      'overscroll-behavior: contain;',
      '-webkit-overflow-scrolling: touch;',
      'scroll-padding-bottom: var(--profile-page-pad-bottom);',
    ]) {
      expect(pageRule, declaration).toContain(declaration);
    }
    for (const handle of [
      '--profile-page-pad-top: calc(22px + var(--safe-top));',
      '--profile-page-pad-x: var(--space-5);',
      '--profile-page-pad-bottom: var(--space-6);',
      '--profile-page-wide-pad-top: calc(var(--space-8) + var(--safe-top));',
      '--profile-page-wide-pad-x: var(--size-gutter-desktop);',
      '--profile-page-wide-pad-bottom: calc(var(--space-12) + var(--safe-bottom));',
    ]) {
      expect(shell, handle).toContain(handle);
    }
    expect(shell).toContain('.profile-screen--preview');
    expect(shell).toContain('position: absolute;');
    expect(shell).toContain('container-type: inline-size;');

    // The prototype relies on the shell's padding handles instead of restating them.
    const prototype = await read('src/pages/dev/profile-prototype.astro');
    expect(prototype).not.toContain('--profile-preview-page-pad-');
    expect(prototype).not.toContain('  .page {');
    expect(prototype).not.toContain('.preview-shell');
  });

  it('keeps the profile screen root a column flex container so .page scrolls in preview', async () => {
    const shell = await read('src/components/ProfileScreen.astro');
    const rootRule = shell.match(/\n  \.profile-screen\s*\{([^}]+)\}/)?.[1] ?? '';
    for (const declaration of ['display: flex;', 'flex-direction: column;', 'min-height: 0;']) {
      expect(rootRule, declaration).toContain(declaration);
    }
  });

  it('routes both live /profile and the dev prototype through the shared shell', async () => {
    const live = await read('src/pages/profile.astro');
    const prototype = await read('src/pages/dev/profile-prototype.astro');

    expect(live).toContain("import ProfileScreen from '../components/ProfileScreen.astro';");
    expect(live).toContain('<ProfileScreen');
    expect(live).toContain('viewer={{ did, profile: viewerProfile }}');
    expect(live).toContain('activeTab={activeTab}');
    expect(live).toContain('syncUrl');
    const liveScreen = live.slice(live.indexOf('<ProfileScreen'));
    expect(liveScreen).not.toContain('preview');
    expect(liveScreen).not.toContain('idPrefix');

    expect(prototype).toContain("import ProfileScreen from '../../components/ProfileScreen.astro';");
    expect(prototype).toContain('<ProfileScreen');
    expect(prototype).toContain('viewer={{ did: VIEWER_DID, profile: viewerProfile }}');
    expect(prototype).toContain('activeTab={selectedTab}');
    expect(prototype).toContain('idPrefix={`${screen.key}-`}');
    expect(prototype).toContain('preview');
    expect(prototype).not.toContain("import ProfileHub");
    expect(prototype).not.toContain('<ProfileHub');
    expect(prototype).not.toContain('syncUrl');
  });

  it('AppTopBar exposes the profile-tabs state per frame in dev previews with prefixed ids', async () => {
    const topbar = await read('src/components/AppTopBar.astro');
    expect(topbar).toContain('profileTabsIdPrefix?: string');
    expect(topbar).toContain("const inDevPreview = Astro.url.pathname.startsWith('/dev/');");
    expect(topbar).toContain(
      "const renderProfileTabs = showProfileTabs && (!inDevPreview || variant === 'profile');",
    );
    expect(topbar).toContain('<ProfileTabs activeTab={profileTab} idPrefix={profileTabsIdPrefix} />');
  });
});
