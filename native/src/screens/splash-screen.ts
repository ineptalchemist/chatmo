// Session-restore splash screen (D38 slice D): wordmark + restoring status
// while the stored session is checked, with the slow-restore hint.
import type { RestoreViewState } from '../views/splash';
import { el } from './dom';

export interface SplashScreenHandle {
  readonly element: HTMLElement;
  update(state: RestoreViewState): void;
  destroy(): void;
}

export function mountSplashScreen(): SplashScreenHandle {
  const messageEl = el('p', { className: 'splash-message', attrs: { role: 'status' } });
  const hintEl = el('p', { className: 'splash-hint', hidden: true });
  const element = el('main', { className: 'splash', attrs: { 'data-screen': 'splash' } }, [
    el('div', { className: 'splash-brand' }, [
      el('span', { className: 'wordmark splash-wordmark', text: 'chatmo' }),
      el('span', { className: 'sparkles', attrs: { 'aria-hidden': 'true' } }, [
        el('span', { className: 'sparkle sparkle-rose', text: '✦' }),
        el('span', { className: 'sparkle sparkle-iris', text: '✦' }),
      ]),
    ]),
    el('div', { className: 'splash-status' }, [messageEl, hintEl]),
  ]);

  function update(state: RestoreViewState): void {
    messageEl.textContent = state.message;
    hintEl.textContent = state.hint ?? '';
    hintEl.hidden = !state.hint;
  }

  function destroy(): void {
    element.remove();
  }

  return { element, update, destroy };
}
