import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

describe('D35 profile hub and top-bar profile button (#101)', () => {
  it('ProfileButton links to /profile with avatar or initials fallback and the three-sparkle frame', async () => {
    const button = await read('src/components/ProfileButton.astro');

    expect(button).toContain("href=\"/profile\"");
    expect(button).toContain('aria-label="Your profile"');
    expect(button).toContain('aria-current={current ? \'page\' : undefined}');
    expect(button).toContain('src={avatarUrl(viewer.did)}');
    expect(button).toContain('alt=""');
    expect(button).toContain('profileInitial(profile, viewer.did)');
    expect(button).toContain('avatarTint(viewer.did)');
    expect(button).toContain('<SparkleGroup variant="empty" tone="rose" framed');
    expect(button).toContain('width: var(--size-hit-target);');
    expect(button).toContain('height: var(--size-hit-target);');
    expect(button).toContain('var(--size-profile-avatar)');
    expect(button).toContain('.profile-button:active');
    expect(button).not.toMatch(/<script/i);
    expect(button).not.toMatch(/\b(private|confidential)\b/i);
  });

  it('SparkleGroup frames the profile button with the empty three-sparkle motif and tokens', async () => {
    const sparkle = await read('src/components/SparkleGroup.astro');
    expect(sparkle).toContain('framed?: boolean');
    expect(sparkle).toContain("'sparkle-group--framed': framed && variant === 'empty'");
    expect(sparkle).toContain('var(--size-profile-sparkle-large)');
    expect(sparkle).toContain('var(--size-profile-sparkle-medium)');
    expect(sparkle).toContain('var(--size-profile-sparkle-small)');
    expect(sparkle).toContain('pointer-events: none;');
    expect(sparkle).toContain('sparkle-group__lg');
    expect(sparkle).toContain('sparkle-group__md');
    expect(sparkle).toContain('sparkle-group__xs');
  });

  it('StoriesTopBar shows the profile button on the normal top bar and keeps the close link when expanded', async () => {
    const topbar = await read('src/components/StoriesTopBar.astro');
    expect(topbar).toContain("import ProfileButton from './ProfileButton.astro';");
    expect(topbar).toContain("import SparkleGroup from './SparkleGroup.astro';");
    expect(topbar).toContain('viewer?: { did: string; profile?: PublicProfile | null }');
    expect(topbar).toContain('<SparkleGroup variant="wordmark" />');
    expect(topbar).toContain('{closeHref ? (');
    expect(topbar).toContain('<ProfileButton viewer={viewer} />');
    expect(topbar).not.toContain('sparkle-cluster');
    expect(topbar).not.toContain('sparkle-main');
    expect(topbar).not.toContain('sparkle-small');
    expect(topbar).toContain('margin-block: -10px;');
    expect(topbar).toContain('margin-block: -7.6px;');
  });

  it('stories page streams the viewer profile and points the no-mutuals CTA at /profile', async () => {
    const stories = await read('src/pages/stories.astro');
    expect(stories).toContain('view.getMemberProfile(did)');
    expect(stories).toContain('viewerProfilePromise');
    expect(stories).toContain('<ProfileButton viewer={{ did, profile }} />');
    expect(stories).toContain('stories-profile-stream');
    expect(stories).toContain('storyTarget === null &&');
    expect(stories).toContain('ctaHref="/profile"');
    expect(stories).not.toContain('ctaHref="/friends"');

    const preview = await read('src/pages/dev/stories.astro');
    expect(preview).toContain('const previewViewer = {');
    expect(preview).toContain('viewer={previewViewer}');
    expect(preview).not.toContain('activeCount={activeMutuals} />');
    expect(preview).not.toContain('ctaHref="/friends"');
  });

  it('profile page renders read-only identity, friends, settings and sign out', async () => {
    const profile = await read('src/pages/profile.astro');
    expect(profile).toContain("if (!session) return Astro.redirect('/');");
    expect(profile).toContain("return Astro.redirect('/profile');");
    expect(profile).toContain('viewerProfile = await view.getMemberProfile(did);');
    expect(profile).toContain('profileName(viewerProfile ?? undefined, did)');
    expect(profile).toContain('handleLabel(viewerProfile ?? undefined)');
    expect(profile).toContain('shortDid(did)');
    expect(profile).toContain('profileInitial(viewerProfile ?? undefined, did)');
    expect(profile).toContain('src={avatarUrl(did)}');
    expect(profile).toContain('<SparkleGroup variant="wordmark" />');
    expect(profile).toContain('<ProfileButton viewer={{ did, profile: viewerProfile }} current />');
    expect(profile).toContain('class="identity"');
    expect(profile).toContain('class="identity__avatar');
    expect(profile).toContain('class="identity__name"');
    expect(profile).toContain('class="identity__handle"');
    expect(profile).toContain('class="identity__did"');
    expect(profile).toContain('id="settings-heading">Settings</h2>');
    expect(profile).toContain('action="/logout"');
    expect(profile).toContain('action="/profile"');
    expect(profile).not.toContain('action="/friends"');
    expect(profile).toContain('StoryDock libraryHref="/stories" cameraHref="/stories?compose=1"');
    expect(profile).toContain('<h2 class="page-title" id="friends-title">your circle</h2>');
    expect(profile).not.toContain('<script');
    // No profile editor: only the invite-handle text input exists.
    expect(profile.match(/type="text"/g)?.length).toBe(1);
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
    expect(limits).toContain("['/login', '/logout', '/profile']");
    expect(limits).not.toContain("'/friends'");

    const nav = await read('src/components/Nav.astro');
    expect(nav).toContain("href: '/profile'");
    expect(nav).not.toContain("href: '/friends'");
  });
});
