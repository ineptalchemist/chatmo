// Native app shell (D38 slices D/E/F): top bar with wordmark + profile button,
// the primary stories dock and the D35 composer triggers (gallery + camera)
// wrapping the stories rail, a story view, the composer overlay or the profile
// hub. `setView('profile')` marks the top-bar profile button current
// (aria-current="page") and drops the dock stories active state; the dock
// stories item stays and returns to the rail.
import type { ComposerPickSource } from '../views/composer';
import { COMPOSER_COPY } from '../views/composer';
import { el } from './dom';

export interface AppShellOptions {
  onStories(): void;
  onProfile?(): void;
  onCompose?(source: ComposerPickSource): void;
}

export type ShellView = 'rail' | 'profile' | 'story';
export interface AppShellHandle {
  readonly element: HTMLElement;
  readonly screen: HTMLElement;
  setView(view: ShellView): void;
  focusComposerTrigger(source?: ComposerPickSource | null): void;
  destroy(): void;
}

export function mountAppShell(options: AppShellOptions): AppShellHandle {
  const wordmark = el(
    'button',
    {
      className: 'wordmark-button',
      attrs: { type: 'button', 'aria-label': 'chatmo stories' },
    },
    [
      el('span', { className: 'wordmark', text: 'chatmo' }),
      el('span', { className: 'sparkles', attrs: { 'aria-hidden': 'true' } }, [
        el('span', { className: 'sparkle sparkle-rose', text: '✦' }),
        el('span', { className: 'sparkle sparkle-iris', text: '✦' }),
      ]),
    ],
  );
  wordmark.addEventListener('click', () => options.onStories());

  const profile = el(
    'button',
    {
      className: 'profile-button',
      attrs: { type: 'button', 'aria-label': 'Your profile' },
    },
    [
      el('span', { className: 'profile-sparkle sparkle-rose', text: '✦', attrs: { 'aria-hidden': 'true' } }),
      el('span', { className: 'profile-sparkle sparkle-iris', text: '✦', attrs: { 'aria-hidden': 'true' } }),
      el('span', { className: 'profile-sparkle sparkle-gold', text: '✦', attrs: { 'aria-hidden': 'true' } }),
      el('span', { className: 'profile-avatar', attrs: { 'aria-hidden': 'true' } }),
    ],
  );
  profile.addEventListener('click', () => options.onProfile?.());

  const topbar = el('header', { className: 'topbar' }, [wordmark, profile]);
  const screen = el('div', { className: 'shell-screen' });
  const storiesNav = el(
    'button',
    {
      className: 'dock-item is-active',
      text: 'stories',
      attrs: { type: 'button', 'aria-current': 'page' },
    },
  );
  storiesNav.addEventListener('click', () => options.onStories());

  const galleryButton = el(
    'button',
    {
      className: 'dock-gallery',
      attrs: { type: 'button', 'aria-label': COMPOSER_COPY.galleryLabel },
    },
    [el('span', { className: 'dock-gallery-label', text: 'gallery' })],
  );
  galleryButton.addEventListener('click', () => options.onCompose?.('gallery'));
  const cameraButton = el(
    'button',
    {
      className: 'dock-camera',
      attrs: { type: 'button', 'aria-label': COMPOSER_COPY.cameraLabel },
    },
    [el('span', { className: 'camera-glyph', attrs: { 'aria-hidden': 'true' } })],
  );
  cameraButton.addEventListener('click', () => options.onCompose?.('camera'));
  const dockCapture = el(
    'div',
    {
      className: 'dock-capture',
      attrs: { role: 'group', 'aria-label': 'Share a story' },
    },
    [galleryButton, cameraButton],
  );
  const dock = el('nav', { className: 'dock', attrs: { 'aria-label': 'Primary' } }, [
    storiesNav,
    dockCapture,
  ]);
  const element = el('div', { className: 'app-shell', attrs: { 'data-view': 'rail' } }, [
    topbar,
    screen,
    dock,
  ]);

  function setView(view: ShellView): void {
    element.dataset.view = view;
    const onRail = view === 'rail';
    storiesNav.classList.toggle('is-active', onRail);
    if (onRail) storiesNav.setAttribute('aria-current', 'page');
    else storiesNav.removeAttribute('aria-current');
    const onProfile = view === 'profile';
    profile.classList.toggle('is-active', onProfile);
    if (onProfile) profile.setAttribute('aria-current', 'page');
    else profile.removeAttribute('aria-current');
  }

  function focusComposerTrigger(source?: ComposerPickSource | null): void {
    try {
      if (source === 'gallery') galleryButton.focus();
      else if (source === 'camera') cameraButton.focus();
      else storiesNav.focus();
    } catch {
      // focus is best effort
    }
  }

  function destroy(): void {
    element.remove();
  }

  return { element, screen, setView, focusComposerTrigger, destroy };
}
