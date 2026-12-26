import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

const COMPONENTS = [
  'MessagesTopBar',
  'MessagesSkeleton',
  'MessagesInbox',
  'MessagesThread',
  'MessageRow',
  'MessageComposer',
  'ProfileButton',
  'ProfileIdentity',
  'ProfileFriendsIntro',
  'ProfileCircleLists',
  'ProfileHomeCard',
  'ProfileSettings',
  'StoriesTopBar',
  'StoryCard',
  'StoryComposer',
  'CommentBar',
  'StoriesComments',
  'StoriesEmptyState',
  'StoriesRailSkeleton',
  'StoryDock',
  'StoryIndicator',
  'ErrorScreen',
  'HomePage',
  'ProfileEditor',
  'HomeEditor',
] as const;

const STATES: ReadonlyArray<readonly [string, string]> = [
  ['MessagesTopBar', 'default'],
  ['MessagesSkeleton', 'inbox'],
  ['MessagesSkeleton', 'thread'],
  ['MessagesInbox', 'populated'],
  ['MessagesInbox', 'empty'],
  ['MessagesInbox', 'no-mutuals'],
  ['MessagesInbox', 'error'],
  ['MessagesThread', 'populated'],
  ['MessagesThread', 'empty'],
  ['MessagesThread', 'non-mutual'],
  ['MessageRow', 'own-peer-delete'],
  ['MessageComposer', 'draft'],
  ['MessageComposer', 'placeholder'],
  ['ProfileButton', 'default-current'],
  ['ProfileIdentity', 'default'],
  ['ProfileFriendsIntro', 'three-mutuals'],
  ['ProfileCircleLists', 'populated'],
  ['ProfileCircleLists', 'empty'],
  ['ProfileSettings', 'default'],
  ['ProfileHomeCard', 'with-home'],
  ['ProfileHomeCard', 'no-home'],
  ['StoriesTopBar', 'active'],
  ['StoriesTopBar', 'pending'],
  ['StoryCard', 'peer-and-own'],
  ['StoryComposer', 'preview'],
  ['StoryComposer', 'validation-error'],
  ['CommentBar', 'default'],
  ['StoriesComments', 'populated'],
  ['StoriesComments', 'empty'],
  ['StoriesEmptyState', 'empty'],
  ['StoriesEmptyState', 'no-mutuals'],
  ['StoriesEmptyState', 'expired'],
  ['StoriesRailSkeleton', 'default'],
  ['StoryDock', 'tab-bar'],
  ['StoryDock', 'chooser-open'],
  ['StoryDock', 'compose-centre'],
  ['StoryDock', 'compose-popover-open'],
  ['StoryDock', 'compose-no-mutuals'],
  ['StoryIndicator', 'position-3-of-4'],
  ['ErrorScreen', '500-signed-in'],
  ['HomePage', 'with-home'],
  ['HomePage', 'no-home'],
  ['ProfileEditor', 'populated'],
  ['HomeEditor', 'populated'],
];

describe('/dev/gallery live component contract (#130)', () => {
  it('renders every shared component from docs/shape.md component contracts', async () => {
    const gallery = await read('src/pages/dev/gallery.astro');
    expect(gallery).toContain("import Base from '../../layouts/Base.astro';");

    for (const component of COMPONENTS) {
      expect(gallery, component).toContain(
        `import ${component} from '../../components/${component}.astro';`,
      );
      expect(gallery, component).toContain(`<${component}`);
      expect(gallery, component).toContain(`data-gallery-component="${component}"`);
    }

    for (const [component, state] of STATES) {
      const marker = `data-gallery-component="${component}" data-gallery-state="${state}"`;
      expect(gallery, `${component} ${state}`).toContain(marker);
    }

    expect((gallery.match(/<MessagesSkeleton\b/g) ?? []).length).toBe(2);
    expect((gallery.match(/<MessagesInbox\b/g) ?? []).length).toBe(4);
    expect((gallery.match(/<MessagesThread\b/g) ?? []).length).toBe(3);
    expect((gallery.match(/<MessageRow\b/g) ?? []).length).toBe(1);
    expect((gallery.match(/<ProfileCircleLists\b/g) ?? []).length).toBe(2);
    expect((gallery.match(/<StoriesEmptyState\b/g) ?? []).length).toBe(3);
    expect((gallery.match(/<StoryComposer\b/g) ?? []).length).toBe(2);
    expect((gallery.match(/<HomePage\b/g) ?? []).length).toBe(2);
    expect((gallery.match(/<ProfileEditor\b/g) ?? []).length).toBe(1);
    expect((gallery.match(/<HomeEditor\b/g) ?? []).length).toBe(1);
    expect((gallery.match(/<ProfileHomeCard\b/g) ?? []).length).toBe(2);
  });

  it('builds the chat, circle and story states from the pure view models and explicit props', async () => {
    const gallery = await read('src/pages/dev/gallery.astro');

    expect(gallery).toContain("import { buildProfileView } from '../../server/views/profile-view';");
    expect(gallery).toContain("import { buildHomeView } from '../../server/views/home-view';");
    expect(gallery).toContain(
      "import { buildHomeEditorView } from '../../server/views/home-edit-view';",
    );
    expect(gallery).toContain(
      "import { buildProfileEditorView } from '../../server/views/profile-edit-view';",
    );
    expect(gallery).toContain('buildMessagesInboxView(');
    expect(gallery).toContain('buildMessagesThreadView(');
    expect(gallery).toContain('buildComposeRecipientsView(');
    expect(gallery).toContain('notMutual: true');
    expect(gallery).toContain('hasMutuals: false');
    expect(gallery).toContain('loadError: ERROR_COPY.messagesLoadFailed');
    expect(gallery).toContain('row.own && row.canDelete');
    expect(gallery).toContain('!row.own && row.groupStart');
    expect(gallery).toContain('!row.own && row.continuation');
    expect(gallery).toContain('now={NOW}');
    expect(gallery).toContain('activeCount={null}');
    expect(gallery).toContain('showEmpty={emptyCircle.showEmpty}');
    expect(gallery).toContain('viewerProfile={viewerProfilePromise}');
    expect(gallery).not.toMatch(/activeCount=\{activeMutuals\}/);
  });

  it('keeps the existing primitive sections (tokens, DidBadge, Alert, EmptyState)', async () => {
    const gallery = await read('src/pages/dev/gallery.astro');

    for (const section of ['tokens', 'badge', 'alert', 'empty-state']) {
      expect(gallery).toContain(`data-gallery-section="${section}"`);
    }
    expect(gallery).toContain("['--color-bg', 'var(--color-bg)']");
    expect(gallery).toContain("['--color-danger-bg', 'var(--color-danger-bg)']");
    expect(gallery).toContain("import DidBadge from '../../components/DidBadge.astro';");
    expect(gallery).toContain("import Alert from '../../components/Alert.astro';");
    expect(gallery).toContain("import EmptyState from '../../components/EmptyState.astro';");
    expect(gallery).toContain('<DidBadge did={viewerDid} />');
    expect(gallery).toContain('<DidBadge did={longDid} truncate={false} />');
    expect(gallery).toContain('<Alert message="Pick an image first." />');
    expect(gallery).toContain('<EmptyState');
  });

  it('links the whole-page-only components to their /dev preview screens', async () => {
    const gallery = await read('src/pages/dev/gallery.astro');
    expect(gallery).toContain('data-gallery-section="whole-pages"');
    expect(gallery).toContain('StoryRail · mobile rail');
    expect(gallery).toContain('StoryExpandedCarousel · mobile expanded');
    expect(gallery).toContain('StoryExpandedDesktop · desktop slide');
    expect(gallery).toContain('href="/dev/stories?screen=mobile-rail"');
    expect(gallery).toContain('href="/dev/stories?screen=desktop-expanded"');
    expect(gallery).toContain('href="/dev/messages"');
    expect(gallery).toContain('href="/dev/home?screen=mobile-home"');
    expect(gallery).toContain('href="/dev/home?screen=builder-mobile"');
  });

  it('stays deterministic: fixed NOW, local assets, no wall clock, network or avatar requests', async () => {
    const gallery = await read('src/pages/dev/gallery.astro');

    expect(gallery).toContain("const NOW = '2026-12-21T18:00:00.000Z';");
    expect(gallery).not.toMatch(/Date\.now\s*\(/);
    expect(gallery).not.toMatch(/\bfetch\s*\(/);
    expect(gallery).not.toMatch(/Math\.random\s*\(/);
    expect(gallery).not.toMatch(/new Date\(\s*\)/);
    expect(gallery).not.toMatch(/avatarUrl/);
    expect(gallery).not.toMatch(/\/avatar\//);
    expect(gallery).not.toContain('blobUrl');
    expect(gallery).not.toMatch(/https?:\/\//);
    expect(gallery).not.toMatch(/<img[^>]+src=["']\/\//i);

    // Local dev scene assets and initials chips only; no avatar blobs.
    expect(gallery).toContain("src: '/dev/story-scenes/dusk.png'");
    expect(gallery).toContain("src: '/dev/story-scenes/sea.png'");
    expect(gallery).not.toMatch(/\bavatar:\s*\{/);

    // D16 wording: direct messages are members-only, never called private/encrypted.
    expect(gallery).not.toMatch(/\b(private|confidential|encrypted)\b/i);
    // Nav was removed in #106; the gallery never reintroduces it.
    expect(gallery).not.toContain('Nav');
  });

  it('stays responsive: a single-column mobile grid with desktop side-by-side specimens', async () => {
    const gallery = await read('src/pages/dev/gallery.astro');
    expect(gallery).toContain(
      'grid-template-columns: repeat(auto-fill, minmax(min(390px, 100%), 1fr));',
    );
    expect(gallery).toContain('@media (min-width: 1024px)');
    expect(gallery).toContain('overflow: visible;');
  });
});
