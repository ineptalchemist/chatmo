import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

describe('D46 profile hub 3-tab prototype', () => {
  it('renders profile / friends / settings tabs with the public HomePage in the base panel', async () => {
    const hub = await read('src/components/ProfileHub.astro');
    const tabs = await read('src/components/ProfileTabs.astro');
    const topbar = await read('src/components/AppTopBar.astro');
    expect(hub).toContain("import HomePage from './HomePage.astro';");
    expect(hub).toContain("import ProfileTabs from './ProfileTabs.astro';");
    expect(hub).toContain("import ProfileSettingsPanel from './ProfileSettingsPanel.astro';");
    expect(hub).toContain("const TABS: TabKey[] = ['profile', 'friends', 'settings'];");
    expect(hub).toContain('role="tabpanel"');
    expect(hub).toContain('<ProfileTabs activeTab={activeTab} idPrefix={idPrefix} />');
    expect(hub).toContain('showHeader');
    expect(hub).toContain('syncUrl');
    expect(tabs).toContain('role="tablist"');
    expect(tabs).toContain('role="tab"');
    expect(tabs).toContain('aria-selected={tab === activeTab');
    expect(tabs).toContain('data-profile-tabs');
    expect(hub).toContain('<HomePage view={homeView} />');
    expect(hub).toContain('<ProfileSettingsPanel view={settingsView} />');
    expect(hub).toContain('<ProfileFriendsPanel view={view} />');
    expect(hub).toContain('hidden={activeTab !==');
    expect(hub).toContain('initProfileHub();');
    expect(topbar).toContain("import ProfileTabs from './ProfileTabs.astro';");
    expect(topbar).toContain('<ProfileTabs activeTab={profileTab} idPrefix={profileTabsIdPrefix} />');
    expect(topbar).toContain('data-profile-tabs-slot');
    expect(topbar).toContain('.app-topbar--profile .profile-tabs-slot');
    expect(topbar).toContain(
      "const renderProfileTabs = showProfileTabs && (!inDevPreview || variant === 'profile');",
    );
  });

  it('switches tabs by button click and keyboard with one runtime binding', async () => {
    const runtime = await read('src/components/profile-hub.ts');
    expect(runtime).toContain("registerPageRuntime('profile-hub'");
    expect(runtime).toContain("doc.addEventListener('click', handleClick)");
    expect(runtime).toContain("doc.addEventListener('keydown', handleKeydown)");
    expect(runtime).toContain("['ArrowLeft', 'ArrowRight', 'Home', 'End']");
    expect(runtime).toContain("root.dataset.activeTab = tab");
    expect(runtime).toContain('button.setAttribute(\'aria-selected\'');
    expect(runtime).toContain('panel.hidden = !selected');
    expect(runtime).toContain("[data-profile-tabs] [data-profile-tab]");
    expect(runtime).toContain('hubForTab');
    expect(runtime).toContain("root.dataset.profileHubSyncUrl !== 'true'");
    expect(runtime).toContain("url.searchParams.set('tab', tab)");
  });

  it('friends tab uses the minimal panel with native action hooks preserved', async () => {
    const panel = await read('src/components/ProfileFriendsPanel.astro');
    expect(panel).toContain('data-profile-friend-actions');
    expect(panel).toContain('data-profile-mutation');
    expect(panel).toContain('data-create-invite-link');
    expect(panel).toContain('data-profile-row');
    expect(panel).toContain('initProfileMutations();');
    expect(panel).toContain('placeholder="invite by handle or DID"');
    expect(panel).toContain('href={friend.messageHref}');
    expect(panel).toContain('aria-label={`Message ${friend.name}`}');
    expect(panel).toContain('aria-label={`Remove ${friend.name}`}');
    expect(panel).toContain('id="friends-heading">friends</h2>');
    expect(panel).not.toContain('no mutuals yet');
    expect(panel).not.toContain('brand-note');
    expect(panel).not.toContain('page-lede');
  });

  it('settings tab keeps functional controls minimal and theme wiring intact', async () => {
    const panel = await read('src/components/ProfileSettingsPanel.astro');
    const runtime = await read('src/components/profile-settings.ts');
    expect(panel).toContain('data-settings-panel');
    expect(panel).toContain('data-palette-choice');
    expect(panel).toContain('data-motion-toggle');
    expect(panel).toContain('action="/logout"');
    expect(panel).toContain('section.href');
    expect(panel).toContain("initProfileSettings();");
    expect(panel).not.toContain('quiet controls');
    expect(panel).not.toContain('good to know');
    expect(panel).not.toContain('members-only on AT Protocol spaces');
    expect(runtime).toContain("registerPageRuntime('profile-settings'");
    expect(runtime).toContain('setPalette');
    expect(runtime).toContain('setReducedMotion');
  });

  it('preview exposes the populated public profile fixture and optional tab query', async () => {
    const page = await read('src/pages/dev/profile-prototype.astro');
    expect(page).toContain("import ProfileScreen from '../../components/ProfileScreen.astro';");
    expect(page).toContain('<ProfileScreen');
    expect(page).toContain('view={view}');
    expect(page).toContain('homeView={homeView}');
    expect(page).toContain('settingsView={settingsView}');
    expect(page).toContain('viewer={{ did: VIEWER_DID, profile: viewerProfile }}');
    expect(page).toContain('activeTab={selectedTab}');
    expect(page).toContain('idPrefix={`${screen.key}-`}');
    expect(page).toContain('preview');
    expect(page).toContain("searchParams.get('tab')");
    expect(page).toContain("'Balcony garden'");
    expect(page).not.toContain("import ProfileHub");
    expect(page).not.toContain('<ProfileHub');
  });

  it('live /profile mounts ProfileHub inside the persisted AppTopBar tabs state', async () => {
    const page = await read('src/pages/profile.astro');
    const shell = await read('src/components/ProfileScreen.astro');
    expect(page).toContain("import '../styles/d46.css';");
    expect(page).toContain("import ProfileScreen from '../components/ProfileScreen.astro';");
    expect(page).toContain("import { buildSettingsView } from '../server/views/settings-view';");
    expect(page).toContain('const settingsView = buildSettingsView();');
    expect(page).toContain('<ProfileScreen');
    expect(page).toContain('view={profileView}');
    expect(page).toContain('settingsView={settingsView}');
    expect(page).toContain('activeTab={activeTab}');
    expect(page).toContain('syncUrl');
    expect(page).toContain("Astro.redirect('/profile?tab=friends')");
    expect(page).toContain("Astro.url.searchParams.get('tab')");
    expect(page).not.toContain('StoryDock');

    expect(shell).toContain('<AppTopBar');
    expect(shell).toContain('variant="profile"');
    expect(shell).toContain('profileTab={activeTab}');
    expect(shell).toContain('profileTabsIdPrefix={idPrefix}');
    expect(shell).toContain('<ProfileHub');
    expect(shell).toContain('defaultTab={activeTab}');
    expect(shell).toContain('showHeader={false}');
    expect(shell).toContain('syncUrl={syncUrl}');

    const topbar = await read('src/components/AppTopBar.astro');
    expect(topbar).toContain('profileTab?:');
    expect(topbar).toContain('profileTabsIdPrefix?:');
    expect(topbar).toContain('.app-topbar--profile .profile-tabs-slot');
    expect(topbar).toContain('.app-topbar--profile .profile-slot');
  });
});
