// Native app shell (D38 slice D): top bar with wordmark + profile button and
// the primary stories dock, wrapping either the stories rail or a story view.
// Profile hub/friends UI is slice F; the profile button is present here and
// wired through an optional callback.
import { el } from './dom';

export interface AppShellOptions {
  onStories(): void;
  onProfile?(): void;
}

export type ShellView = 'rail' | 'story';

export interface AppShellHandle {
  readonly element: HTMLElement;
  readonly screen: HTMLElement;
  setView(view: ShellView): void;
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
  const dock = el('nav', { className: 'dock', attrs: { 'aria-label': 'Primary' } }, [storiesNav]);
  const element = el('div', { className: 'app-shell', attrs: { 'data-view': 'rail' } }, [
    topbar,
    screen,
    dock,
  ]);

  function setView(view: ShellView): void {
    element.dataset.view = view;
  }

  function destroy(): void {
    element.remove();
  }

  return { element, screen, setView, destroy };
}
