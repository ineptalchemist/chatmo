import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

describe('D42 home view page and entry links', () => {
  it('keeps the home view model pure and the page gated fail-closed', async () => {
    const viewModel = await read('src/server/views/home-view.ts');
    const page = await read('src/pages/home/[actor].astro');
    const spaceView = await read('src/server/space-view.ts');
    const space = await read('src/server/space.ts');

    expect(viewModel).not.toMatch(/Date\.now\s*\(/);
    expect(viewModel).not.toMatch(/new Date\(\s*\)/);
    expect(viewModel).toContain('blobUrl');
    expect(viewModel).toContain('HOME_LINK_REL');
    expect(viewModel).toContain("kind: 'default'");
    expect(viewModel).toContain("kind: 'home'");

    expect(spaceView).toContain('resolveActor(viewerDid: string, handleOrDid: string)');
    expect(space).toContain('resolveHandle');
    expect(space).toContain('async function resolveActor(');

    expect(page).toContain("if (!session) return Astro.redirect('/');");
    expect(page).toContain('view.resolveActor(did, rawActor)');
    expect(page).toContain('Astro.response.status = 404');
    expect(page).toContain("return await Astro.rewrite('/404');");
    expect(page).toContain('friends.friends.some((friend) => friend.did === subjectDid)');
    expect(page).toContain('subjectDid === did');
    expect(page).toContain('view.getHome(did, subjectDid)');
    expect(page).toContain('buildHomeView({');
    expect(page).toContain('<HomePage view={homeView} />');
    expect(page).toContain('data-home-stage={homeView.kind}');
    expect(page).toContain('viewerProfilePromise');
    expect(page).toContain('<ProfileButton viewer={{ did, profile }} />');
    expect(page).not.toMatch(/theme.*picker|picker.*theme/i);
    expect(page).not.toMatch(/\b(private|confidential)\b/i);
  });

  it('renders the chatmo-theme home body with escaped text, safe links and proxied images', async () => {
    const component = await read('src/components/HomePage.astro');
    expect(component).toContain('data-home-theme={view.theme}');
    expect(component).toContain('data-home-kind={view.kind}');
    expect(component).toContain('src={identity.avatarSrc}');
    expect(component).toContain('src={home.bannerSrc}');
    expect(component).toContain('href={link.url}');
    expect(component).toContain('rel={link.rel}');
    expect(component).toContain('target="_blank"');
    expect(component).toContain('src={photo.src}');
    expect(component).toContain('alt={photo.alt}');
    expect(component).toContain('{home.headline}');
    expect(component).toContain('{home.status}');
    expect(component).toContain('{home.description}');
    expect(component).toContain('no home page yet');
    // No raw HTML injection and no client script/theme picker in v1.
    expect(component).not.toContain('set:html');
    expect(component).not.toMatch(/<script/i);
    expect(component).not.toMatch(/\b(private|confidential)\b/i);
    // Mobile-first with only the shared desktop media query.
    expect(component).toContain('@media (min-width: 1100px)');
    expect(component).not.toMatch(/100d?vw\b/);
  });

  it('links mutual authors, comments, thread headers and friend rows to /home/<did>', async () => {
    const storyCard = await read('src/components/StoryCard.astro');
    const expanded = await read('src/components/StoryExpandedDesktop.astro');
    const comments = await read('src/components/StoriesComments.astro');
    const thread = await read('src/components/MessagesThread.astro');
    const lists = await read('src/components/ProfileCircleLists.astro');

    expect(storyCard).toContain('authorHref?: string');
    expect(storyCard).toContain('const authorLink = !href && !own && authorHref ? authorHref : undefined;');
    expect(storyCard).toContain("aria-label={authorLink ? `Open ${authorLabel(story)}'s home` : undefined}");
    expect(expanded).toContain('authorHref={ownStory ? undefined : `/home/${story.repo}`}');

    expect(comments).toContain('href={`/home/${row.comment.repo}`}');
    expect(comments).toContain("aria-label={`Open ${row.name}'s home`}");
    expect(comments).toContain('comment-avatar-link');
    expect(comments).toContain('comment-author-link');
    expect(comments).not.toMatch(/\b(private|confidential)\b/i);

    expect(thread).toContain('href={`/home/${view.peer.did}`}');
    expect(thread).toContain("aria-label={`Open ${view.peer.name}'s home`}");

    expect(lists).toContain('href={`/home/${friend.did}`}');
    expect(lists).toContain("aria-label={`Open ${friend.name}'s home`}");
    expect(lists).toContain('class="person-link"');
    // Non-mutual rows (invitations/pending) never carry a home link.
    const inviteSection = lists.slice(
      lists.indexOf('person-row--invite'),
      lists.indexOf('aria-labelledby="mutuals-heading"'),
    );
    expect(inviteSection.length).toBeGreaterThan(0);
    expect(inviteSection).not.toContain('/home/');
  });

  it('registers the dev preview, home screen keys and gallery contract', async () => {
    const dev = await read('src/pages/dev/home.astro');
    expect(dev).toContain("key: 'mobile-home'");
    expect(dev).toContain("key: 'desktop-home'");
    expect(dev).toContain("key: 'no-home'");
    expect(dev).toContain("key: 'builder-mobile'");
    expect(dev).toContain("key: 'builder-desktop'");
    expect(dev).toContain('buildHomeView({');
    expect(dev).toContain('buildHomeEditorView({');
    expect(dev).toContain('buildProfileEditorView({');
    expect(dev).toContain('<HomePage view={view} />');
    expect(dev).toContain('<ProfileEditor');
    expect(dev).toContain('<HomeEditor view={EDITOR_VIEW}');
    expect(dev).not.toMatch(/Date\.now\s*\(/);
    expect(dev).not.toMatch(/\bfetch\s*\(/);
    expect(dev).not.toContain('blobUrl');
    expect(dev).toContain('/dev/story-scenes/dusk.png');
    expect(dev).not.toMatch(/\bavatar:\s*\{/);
    expect(dev).not.toMatch(/\b(private|confidential|encrypted)\b/i);

    const index = await read('src/pages/dev/index.astro');
    expect(index).toContain("href: '/dev/home'");
    expect(index).toContain("key: 'mobile-home'");

    const gallery = await read('src/pages/dev/gallery.astro');
    expect(gallery).toContain('data-gallery-section="home"');
    expect(gallery).toContain('data-gallery-component="HomePage" data-gallery-state="with-home"');
    expect(gallery).toContain('data-gallery-component="HomePage" data-gallery-state="no-home"');
  });
});
