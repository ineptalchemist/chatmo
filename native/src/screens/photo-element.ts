// DOM binding for a PhotoUrlStore entry: starts the load once and updates
// the <img> src / wrapper data-photo-state when the object URL arrives or
// fails. Returns an unsubscribe function cleaned up on rerender/destroy.
import type { PhotoUrlStore } from './photo-urls';

export function attachPhotoImage(
  wrapper: HTMLElement,
  img: HTMLImageElement,
  store: PhotoUrlStore,
  repo: string,
  cid: string,
): () => void {
  const apply = (): void => {
    const state = store.peek(repo, cid);
    wrapper.dataset.photoState = state.status;
    if (state.status === 'ready' && state.url) {
      if (img.getAttribute('src') !== state.url) img.src = state.url;
      img.hidden = false;
    } else {
      img.hidden = true;
      img.removeAttribute('src');
    }
  };
  const unsubscribe = store.subscribe(apply);
  store.request(repo, cid);
  apply();
  return unsubscribe;
}
