import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

describe('D35 profile hub and top-bar profile button (#101)', () => {
  it('ProfileButton links to /profile with avatar or initials fallback and the three-sparkle frame', async () => {
    const button = await read('src/components/ProfileButton.astro');
    const avatar = await read('src/components/Avatar.astro');
    const sparkled = await read('src/components/SparkledAvatar.astro');

    expect(button).toContain("href=\"/profile\"");
    expect(button).toContain('aria-label="Your profile"');
    expect(button).toContain('aria-current={current ? \'page\' : undefined}');
    expect(button).toContain('src={avatarUrl(viewer.did)}');
    expect(button).toContain('<SparkledAvatar');
    expect(sparkled).toContain('<Avatar');
    expect(avatar).toContain('alt=""');
    expect(avatar).toContain('aria-hidden="true"');
    expect(button).toContain('profileInitial(profile, viewer.did)');
    expect(button).toContain('avatarTint(viewer.did)');
    expect(sparkled).toContain('<SparkleGroup variant="empty" tone="rose" framed');
    expect(button).toContain('--profile-button-size: var(--size-hit-target);');
    expect(button).toContain('width: var(--profile-button-size);');
    expect(button).toContain('height: var(--profile-button-size);');
    expect(sparkled).toContain('var(--size-profile-avatar');
    expect(button).toContain('.profile-button:active');
    expect(button).not.toMatch(/<script/i);
    expect(button).not.toMatch(/\b(private|confidential)\b/i);
  });

  it('SparkleGroup frames the profile button with the canonical D45 44x44 three-sparkle SVG', async () => {
    const sparkle = await read('src/components/SparkleGroup.astro');
    expect(sparkle).toContain('framed?: boolean');
    expect(sparkle).toContain("'sparkle-group--framed': framed && variant === 'empty'");
    expect(sparkle).toContain('viewBox="0 0 19 20"');
    expect(sparkle).toContain('viewBox="0 0 44 44"');
    expect(sparkle).toContain('var(--brand-spark-one)');
    expect(sparkle).toContain('var(--brand-spark-two)');
    expect(sparkle).toContain('var(--brand-spark-three)');
    expect(sparkle).toContain('pointer-events: none;');
    expect(sparkle).toContain('sparkle-group__lg');
    expect(sparkle).toContain('sparkle-group__md');
    expect(sparkle).toContain('sparkle-group__xs');
  });

  it('StoriesTopBar uses the shared AppTopBar for the normal rail and keeps the close link when expanded', async () => {
    const topbar = await read('src/components/StoriesTopBar.astro');
    expect(topbar).toContain("import AppTopBar from './AppTopBar.astro';");
    expect(topbar).toContain('viewer?: { did: string; profile?: PublicProfile | null }');
    expect(topbar).toContain('viewerProfile?: Promise<PublicProfile | null>');
    expect(topbar).toContain('{closeHref ? (');
    expect(topbar).toContain('<AppTopBar');
    expect(topbar).toContain('variant="stories"');
    expect(topbar).toContain('<SparkleGroup variant="wordmark" />');
    expect(topbar).not.toContain('sparkle-cluster');
    expect(topbar).not.toContain('sparkle-main');
    expect(topbar).not.toContain('sparkle-small');
  });

  it('AppTopBar shares the wordmark and profile button with per-page metrics and persistence', async () => {
    const topbar = await read('src/components/AppTopBar.astro');
    expect(topbar).toContain("import ProfileButton from './ProfileButton.astro';");
    expect(topbar).toContain("import SparkleGroup from './SparkleGroup.astro';");
    expect(topbar).toContain('viewer?: { did: string; profile?: PublicProfile | null }');
    expect(topbar).toContain('viewerProfile?: Promise<PublicProfile | null>');
    expect(topbar).toContain('<SparkleGroup variant="wordmark" />');
    expect(topbar).toContain('<ProfileButton viewer={viewer} current={current} />');
    expect(topbar).toContain('profileTabsIdPrefix?: string');
    expect(topbar).toContain('<ProfileTabs activeTab={profileTab} idPrefix={profileTabsIdPrefix} />');
    expect(topbar).toContain('href={wordmarkHref} aria-label="chatmo stories"');
    expect(topbar).toContain('transition:persist="topbar"');
    expect(topbar).toContain('view-transition-name: wordmark;');
    expect(topbar).toContain('margin-block: -10px;');
    expect(topbar).toContain('margin-block: -7.6px;');
    expect(topbar).not.toContain('sparkle-cluster');
    expect(topbar).not.toContain('sparkle-main');
    expect(topbar).not.toContain('sparkle-small');
  });

  it('stories page streams the viewer profile into the shared top bar and points the no-mutuals CTA at /profile', async () => {
    const stories = await read('src/pages/stories.astro');
    expect(stories).toContain('view.getMemberProfile(did)');
    expect(stories).toContain('viewerProfilePromise');
    expect(stories).toContain('viewerProfile={viewerProfilePromise}');
    expect(stories).toContain('viewerDid={did}');
    expect(stories).not.toContain('stories-profile-stream');
    expect(stories).toContain('storyTarget === null &&');
    expect(stories).toContain('ctaHref="/profile"');
    expect(stories).not.toContain('ctaHref="/friends"');

    const preview = await read('src/pages/dev/stories.astro');
    expect(preview).toContain('const previewViewer = {');
    expect(preview).toContain('viewer={previewViewer}');
    expect(preview).not.toContain('activeCount={activeMutuals} />');
    expect(preview).not.toContain('ctaHref="/friends"');
  });

  it('profile page renders the three-tab hub, friends mutations and settings sign out', async () => {
    const profile = await read('src/pages/profile.astro');
    const shell = await read('src/components/ProfileScreen.astro');
    const hub = await read('src/components/ProfileHub.astro');
    const tabs = await read('src/components/ProfileTabs.astro');
    const friends = await read('src/components/ProfileFriendsPanel.astro');
    const settings = await read('src/components/ProfileSettingsPanel.astro');
    const viewModel = await read('src/server/views/profile-view.ts');
    const profileFiles = [profile, shell, hub, tabs, friends, settings].join('\n');

    expect(profile).toContain("if (!session) return Astro.redirect('/');");
    expect(profile).toContain("return Astro.redirect('/profile?tab=friends');");
    expect(profile).toContain("import '../styles/d46.css';");
    expect(profile).toContain('const [state, viewerProfile, viewerHome] = await Promise.all([');
    expect(profile).toContain('view.getMemberProfile(did)');
    expect(profile).toContain('view.getHome(did, did)');
    expect(profile).toContain('buildHomeView({');
    expect(profile).toContain('buildProfileView({');
    expect(profile).toContain('buildSettingsView()');
    expect(viewModel).toContain('profileName(profile, input.viewerDid)');
    expect(viewModel).toContain('handleLabel(profile)');
    expect(viewModel).toContain('shortDid(input.viewerDid)');
    expect(viewModel).toContain('profileInitial(profile, input.viewerDid)');
    expect(viewModel).toContain('avatarTint(input.viewerDid)');
    expect(profile).toContain("import ProfileScreen from '../components/ProfileScreen.astro';");
    expect(profile).toContain('<ProfileScreen');
    expect(profile).toContain('view={profileView}');
    expect(profile).toContain('homeView={homeView}');
    expect(profile).toContain('settingsView={settingsView}');
    expect(profile).toContain('viewer={{ did, profile: viewerProfile }}');
    expect(profile).toContain('activeTab={activeTab}');
    expect(profile).toContain('syncUrl');
    expect(profile).not.toContain('import AppTopBar');
    expect(profile).not.toContain('import ProfileHub');
    expect(shell).toContain("import AppTopBar from './AppTopBar.astro';");
    expect(shell).toContain("import ProfileHub from './ProfileHub.astro';");
    expect(shell).toContain('<AppTopBar');
    expect(shell).toContain('variant="profile"');
    expect(shell).toContain('viewer={viewer}');
    expect(shell).toContain('current');
    expect(shell).toContain('profileTab={activeTab}');
    expect(shell).toContain('profileTabsIdPrefix={idPrefix}');
    expect(shell).toContain('<ProfileHub');
    expect(shell).toContain('defaultTab={activeTab}');
    expect(shell).toContain('idPrefix={idPrefix}');
    expect(shell).toContain('showHeader={false}');
    expect(shell).toContain('syncUrl={syncUrl}');
    expect(shell).toContain('<div class="page">');
    expect(hub).toContain("import HomePage from './HomePage.astro';");
    expect(hub).toContain('<HomePage view={homeView} />');
    expect(hub).toContain('<ProfileFriendsPanel view={view} />');
    expect(hub).toContain('<ProfileSettingsPanel view={settingsView} />');
    expect(hub).toContain('role="tabpanel"');
    expect(hub).toContain('initProfileHub();');
    expect(tabs).toContain('role="tablist"');
    expect(tabs).toContain('role="tab"');
    expect(tabs).toContain('aria-selected={tab === activeTab');
    expect(friends).toContain('data-profile-friend-actions');
    expect(friends).toContain('data-profile-mutation');
    expect(friends).toContain('action="/profile"');
    expect(friends).toContain('placeholder="invite by handle or DID"');
    expect(friends).toContain('id="friends-heading">friends</h2>');
    expect(friends).toContain('href={friend.messageHref}');
    expect(friends).toContain('aria-label={`Message ${friend.name}`}');
    expect(friends).toContain('aria-label={`Remove ${friend.name}`}');
    expect(friends).toContain("import { initProfileMutations } from './profile-mutation';");
    expect(settings).toContain('data-settings-panel');
    expect(settings).toContain('action="/logout"');
    expect(settings).toContain('data-palette-choice');
    expect(settings).toContain('data-motion-toggle');
    expect(settings).toContain('data-feedback-prompt');
    expect(settings).toContain('href={FEEDBACK_EMAIL_HREF}');
    expect(settings).toContain('leave feedback');
    expect(settings).toContain("import { initProfileSettings } from './profile-settings';");
    expect(profileFiles).not.toContain('action="/friends"');
    // D40: the profile hub renders no dock (the main-menu dock lives on
    // /stories and the /messages inbox only).
    expect(profile).not.toContain('StoryDock');
    // No profile editor: only the invite-handle text input exists.
    expect(friends.match(/type="text"/g)?.length).toBe(1);
  });

  it('keeps the profile page split into focused section components and shared primitives', async () => {
    const page = await read('src/pages/profile.astro');
    const shell = await read('src/components/ProfileScreen.astro');
    expect(page.split('\n').length).toBeLessThan(500);
    for (const file of [
      'src/components/ProfileScreen.astro',
      'src/components/ProfileHub.astro',
      'src/components/ProfileTabs.astro',
      'src/components/ProfileFriendsPanel.astro',
      'src/components/ProfileSettingsPanel.astro',
      'src/components/ProfileIdentity.astro',
      'src/components/ProfileFriendsIntro.astro',
      'src/components/ProfileCircleLists.astro',
      'src/components/ProfileSettings.astro',
      'src/styles/profile.css',
    ]) {
      expect((await read(file)).length, file).toBeGreaterThan(0);
    }
    expect(page).toContain("import '../styles/profile.css';");
    expect(page).toContain("import '../styles/d46.css';");
    expect(page).toContain('<ProfileScreen');
    expect(page).toContain('homeView={homeView}');
    expect(page).toContain('settingsView={settingsView}');
    expect(shell).toContain('<ProfileHub');
    expect(shell).toContain('<AppTopBar');
    expect((await read('src/components/ProfileHomeCard.astro')).length).toBeGreaterThan(0);
  });

  it('retires /friends and updates the invite landing and body-limit paths', async () => {
    const friends = await read('src/pages/friends.astro');
    expect(friends).toContain("return Astro.redirect('/profile');");
    expect(friends).not.toContain('app-shell');
    expect(friends).not.toContain('action="/friends"');

    const invite = await read('src/pages/invite/[id].astro');
    expect(invite).toContain('<a id="continue" href="/profile" hidden>Go to profile</a>');
    expect(invite).not.toContain('href="/friends"');

    const limits = await read('src/server/request-limits.ts');
    expect(limits).toContain("['/login', '/logout', '/profile', '/settings', '/messages']");
    expect(limits).not.toContain("'/friends'");

    // Nav retired with its Base wiring and dev-gallery preview (D37): every
    // real page renders its own bare shell.
    const base = await read('src/layouts/Base.astro');
    expect(base).not.toContain('Nav');
    expect(base).not.toContain('activeNav');
    expect(base).not.toMatch(/\bbare\b/);
    const gallery = await read('src/pages/dev/gallery.astro');
    expect(gallery).not.toContain('Nav');
    await expect(read('src/components/Nav.astro')).rejects.toThrow();
  });
});
