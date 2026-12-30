import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relative: string) => readFile(path.join(ROOT, relative), 'utf8');

describe('D46 prototype modularity, handles and shared components', () => {
  it('defines shared D46 handles and primitives in one stylesheet', async () => {
    const css = await read('src/styles/d46.css');
    for (const handle of [
      '--d46-border-card',
      '--d46-border-accent',
      '--d46-border-popover',
      '--d46-dock-bg',
      '--d46-dock-border',
      '--d46-dock-radius',
      '--d46-dock-shadow',
      '--d46-panel-shadow',
      '--d46-search-bg',
      '--d46-search-border-focus',
      '--d46-search-focus-shadow',
      '--d46-search-input-height',
      '--d46-action-bg',
      '--d46-action-shadow',
      '--d46-action-border',
      '--d46-action-hover-filter',
      '--d46-list-radius',
      '--d46-list-radius-wide',
      '--d46-list-divider',
      '--d46-morph-panel-padding',
      '--d46-frame-ring-width',
    ]) {
      expect(css, handle).toContain(`${handle}:`);
    }
    expect(css).toContain('.d46-dock-surface');
    expect(css).toContain('.d46-morph-panel');
    expect(css).toContain('.d46-search-field');
    expect(css).toContain('.d46-search-input');
    expect(css).toContain('.d46-search-clear');
    expect(css).toContain('.d46-action-button');
    expect(css).toContain('.d46-list-card');
    expect(css).toContain("[data-frame='mobile'] .d46-search-input");
    expect(css).toContain('font-size: var(--typography-size-input);');
  });

  it('shares MorphComposer and the shared preview/dock styles across both prototypes', async () => {
    const composer = await read('src/components/MorphComposer.astro');
    expect(composer).toContain("kind: 'message' | 'reply'");
    expect(composer).toContain('data-morph-message');
    expect(composer).toContain('data-morph-reply');
    expect(composer).toContain('d46-action-button');
    expect(composer).toContain('--morph-input-size');
    expect(composer).toContain('--morph-send-icon-stroke');

    const messagesPage = await read('src/pages/dev/messages-prototype.astro');
    const messagesShell = await read('src/components/MessagesShell.astro');
    const storyPage = await read('src/pages/dev/story-carousel.astro');
    const storiesShell = await read('src/components/StoriesShell.astro');
    for (const page of [messagesPage, storyPage]) {
      expect(page).toContain("import '../../styles/d46.css';");
      expect(page).not.toContain('morph-composer__send');
      expect(page).not.toContain('morph-reply__send');
      expect(page).not.toContain('.preview-head {');
    }
    expect(messagesPage).toContain("import MessagesShell from '../../components/MessagesShell.astro';");
    expect(messagesPage).toContain('<MessagesShell');
    expect(storyPage).toContain(
      "import StoriesShell from '../../components/StoriesShell.astro';",
    );
    expect(storyPage).toContain('<StoriesShell');
    for (const shell of [messagesShell, storiesShell]) {
      expect(shell).toContain("import MorphComposer from './MorphComposer.astro';");
      expect(shell).toContain('<MorphComposer');
      expect(shell).toContain('d46-dock-surface');
      expect(shell).toContain('d46-morph-panel');
    }
  });

  it('uses SparkledAvatar for both the top-bar profile button and messages cards', async () => {
    const sparkled = await read('src/components/SparkledAvatar.astro');
    expect(sparkled).toContain("import Avatar from './Avatar.astro';");
    expect(sparkled).toContain("import SparkleGroup from './SparkleGroup.astro';");
    expect(sparkled).toContain('<SparkleGroup variant="empty" tone="rose" framed');
    expect(sparkled).toContain('--sparkled-avatar-frame: 44px;');
    expect(sparkled).toContain('--sparkled-avatar-border:');
    expect(sparkled).toContain('--sparkled-avatar-radius:');

    const profileButton = await read('src/components/ProfileButton.astro');
    expect(profileButton).toContain("import SparkledAvatar from './SparkledAvatar.astro';");
    expect(profileButton).toContain('<SparkledAvatar');
    expect(profileButton).toContain('avatarClass="profile-button__avatar"');
    expect(profileButton).toContain('--profile-button-size: var(--size-hit-target);');

    const hub = await read('src/components/MessagesHub.astro');
    expect(hub).toContain("import SparkledAvatar from './SparkledAvatar.astro';");
    expect(hub).toContain('<SparkledAvatar');
    expect(hub).toContain('avatarClass="friend-avatar__avatar"');
    expect(hub).toContain('.friend-card :global(.friend-avatar)');
  });

  it('routes messages and story styles through their documented component handles', async () => {
    const hub = await read('src/components/MessagesHub.astro');
    expect(hub).toContain('/* D46 MessagesHub design handles');
    for (const handle of [
      '--messages-morph-dur: 400ms;',
      '--messages-dock-gap: 8px;',
      '--messages-card-active-border:',
      '--messages-card-active-shadow:',
      '--messages-card-active-radius:',
      '--messages-search-open-w:',
      '--messages-bubble-border:',
      '--messages-bubble-shadow:',
      '--messages-bubble-radius-in:',
    ]) {
      expect(hub, handle).toContain(handle);
    }
    expect(hub).toContain('box-shadow: var(--messages-card-active-shadow);');
    expect(hub).toContain('border: var(--messages-bubble-border);');
    expect(hub).toContain('d46-search-field');

    const hubRuntime = await read('src/components/messages-hub.ts');
    expect(hubRuntime).toContain("cssNumber(root, '--messages-morph-dur', MORPH_DURATION_MS)");
    expect(hubRuntime).toContain("cssNumber(root, '--messages-dock-gap', EXPANDED_DOCK_GAP)");
    expect(hubRuntime).toContain("const dockGap = cssNumber(root, '--messages-dock-gap', EXPANDED_DOCK_GAP)");
    expect(hubRuntime).toContain('dockTop - dockGap - desiredTop');

    const carousel = await read('src/components/StoryCarousel.astro');
    expect(carousel).toContain('/* D46 StoryCarousel design handles');
    for (const handle of [
      '--sc-card-border:',
      '--sc-card-border-active:',
      '--sc-card-radius:',
      '--sc-card-radius-active:',
      '--sc-card-shadow:',
      '--sc-card-shadow-active:',
      '--sc-arrow-shadow:',
    ]) {
      expect(carousel, handle).toContain(handle);
    }
    expect(carousel).toContain('box-shadow: var(--sc-card-shadow-active);');

    const list = await read('src/components/ComposeRecipientList.astro');
    expect(list).toContain('/* Compose recipient popover design handles');
    expect(list).toContain('--recipient-row-radius:');
    expect(list).toContain('--recipient-avatar-size:');
    expect(list).toContain('d46-search-field');

    const dock = await read('src/components/StoryDock.astro');
    expect(dock).toContain('/* StoryDock design handles */');
    expect(dock).toContain('--dock-shadow:');
    expect(dock).toContain('--dock-popover-shadow:');
  });

  it('routes the profile prototype through d46 shared chrome, handles and primitives', async () => {
    const page = await read('src/pages/dev/profile-prototype.astro');
    expect(page).toContain("import '../../styles/d46.css';");
    expect(page).not.toContain('--profile-preview-page-pad-');
    expect(page).toContain('--d46-preview-intro-max:');
    expect(page).not.toContain('.preview-head {');
    expect(page).not.toContain('.frame--mobile {');

    const hub = await read('src/components/ProfileHub.astro');
    expect(hub).toContain('/* D46 ProfileHub design handles');
    for (const handle of [
      '--profile-hub-max-w:',
      '--profile-brand-wordmark-size:',
      '--profile-panel-profile-mt:',
      '--profile-alert-border:',
      '--profile-home-photo-radius:',
    ]) {
      expect(hub, handle).toContain(handle);
    }
    expect(hub).toContain('<ProfileTabs activeTab={activeTab} idPrefix={idPrefix} />');
    expect(hub).toContain('showHeader = true');
    expect(hub).toContain('syncUrl = false');

    const tabs = await read('src/components/ProfileTabs.astro');
    expect(tabs).toContain('/* D46 ProfileTabs design handles');
    for (const handle of [
      '--profile-tab-width:',
      '--profile-tab-wide-width:',
      '--profile-tab-icon-size:',
      '--profile-tab-dot-color:',
      '--profile-tab-color-active:',
      '--profile-tab-focus-ring:',
    ]) {
      expect(tabs, handle).toContain(handle);
    }
    expect(tabs).toContain('color: var(--profile-tab-color-active);');
    expect(tabs).toContain('data-profile-tabs');

    const friends = await read('src/components/ProfileFriendsPanel.astro');
    expect(friends).toContain('/* D46 ProfileFriendsPanel design handles');
    for (const handle of [
      '--friends-panel-max-w:',
      '--friends-invite-height:',
      '--friends-invite-wide-height:',
      '--friends-invite-border:',
      '--friends-invite-radius:',
      '--friends-invite-submit-border:',
      '--friends-icon-btn-size:',
      '--friends-avatar-size:',
      '--friends-empty-pad:',
    ]) {
      expect(friends, handle).toContain(handle);
    }
    expect(friends).toContain('class="invite-bar__submit d46-action-button"');
    expect(friends).toContain('--d46-action-border: var(--friends-invite-submit-border);');
    expect(friends).toContain('class="friend-list d46-list-card"');
    expect(friends).not.toContain('border-radius: var(--radius-card-md);');
    expect(friends).not.toContain('.friend-row + .friend-row');

    const settings = await read('src/components/ProfileSettingsPanel.astro');
    expect(settings).toContain('/* D46 ProfileSettingsPanel design handles');
    for (const handle of [
      '--settings-panel-max-w:',
      '--settings-panel-gap:',
      '--settings-row-min-h:',
      '--settings-swatch-btn-w:',
      '--settings-swatch-border:',
      '--settings-swatch-selected-ring:',
      '--settings-swatch-pearl-dark-1:',
      '--settings-link-min-h:',
      '--settings-focus-ring:',
    ]) {
      expect(settings, handle).toContain(handle);
    }
    expect(settings).toContain('class="settings-card d45-glass-card d46-list-card"');
    expect(settings).not.toContain('.settings-card > * + *');

    const hubRuntime = await read('src/components/profile-hub.ts');
    expect(hubRuntime).toContain("registerPageRuntime('profile-hub'");
    const settingsRuntime = await read('src/components/profile-settings.ts');
    expect(settingsRuntime).toContain("registerPageRuntime('profile-settings'");
  });

  it('reuses the D46 messages layer and documented handles on live /messages', async () => {
    const page = await read('src/pages/messages/index.astro');
    const shell = await read('src/components/MessagesShell.astro');
    expect(page).toContain("import '../../styles/d46.css';");
    expect(page).toContain("import MessagesShell from '../../components/MessagesShell.astro';");
    expect(page).toContain('<MessagesShell');
    expect(page).toContain('stream={hubPromise}');
    expect(page).toContain('live');
    expect(page).toContain('recipients={composeRecipientsPromise}');
    expect(page).toContain('recipientSearch');
    expect(shell).toContain("import MessagesHub from './MessagesHub.astro';");
    expect(shell).toContain("import MorphComposer from './MorphComposer.astro';");
    expect(shell).toContain('<MessagesHub');
    expect(shell).toContain('conversationViews={data.conversationViews}');
    expect(shell).toContain('data-morph-dock');
    expect(shell).toContain('recipientSearch');
    expect(shell).toContain('--messages-dock-bottom:');
    expect(shell).toContain('--messages-morph-open-w:');

    const live = await read('src/components/messages-live.ts');
    expect(live).toContain("registerPageRuntime('messages-live'");
    expect(live).toContain('--shell-height');
    expect(live).toContain('messages-hub:send-state');

    const docs = await read('docs/design-handles.md');
    expect(docs).toContain('messages-live.ts');
    expect(docs).toContain('--messages-dock-bottom');
    expect(docs).toContain('Live `/messages` integration');
  });

  it('indexes the D46 handles and components for agents in docs/design-handles.md', async () => {
    const docs = await read('docs/design-handles.md');
    expect(docs).toContain('src/styles/d46.css');
    expect(docs).toContain('## 6. D46 prototype layer');
    expect(docs).toContain('MorphComposer.astro');
    expect(docs).toContain('SparkledAvatar.astro');
    expect(docs).toContain('--messages-card-active-shadow');
    expect(docs).toContain('--sc-card-shadow');
    expect(docs).toContain('--d46-search-focus-shadow');
    expect(docs).toContain('--d46-dock-shadow');
    expect(docs).toContain('--d46-list-divider');
    expect(docs).toContain('ProfileHub.astro');
    expect(docs).toContain('ProfileTabs.astro');
    expect(docs).toContain('ProfileFriendsPanel.astro');
    expect(docs).toContain('ProfileSettingsPanel.astro');
    expect(docs).toContain('--profile-tab-color-active');
    expect(docs).toContain('--friends-invite-height');
    expect(docs).toContain('--settings-swatch-btn-w');
    expect(docs).toContain('--messages-delete-color');
    expect(docs).toContain('/dev/primitives');
  });

  it('renders the shared D46 handles and classes on the /dev/primitives workbench', async () => {
    const page = await read('src/pages/dev/primitives.astro');
    expect(page).toContain("import '../../styles/d46.css';");
    for (const className of [
      'd46-dock-surface',
      'd46-search-field',
      'd46-search-input',
      'd46-action-button',
      'd46-list-card',
      'd46-morph-panel',
    ]) {
      expect(page, className).toContain(className);
    }
    for (const handle of [
      '--d46-dock-shadow',
      '--d46-search-focus-shadow',
      '--d46-action-radius',
      '--d46-list-divider',
      '--d46-morph-panel-padding',
    ]) {
      expect(page, handle).toContain(handle);
    }

    const css = await read('src/styles/d46.css');
    expect(css).not.toContain('var(--color-');
    expect(css).not.toContain('var(--glass-border)');
    expect(css).toContain('outline: 2px solid var(--focus-ring);');
    expect(css).toContain('D46 shared UI layer');
  });
});
