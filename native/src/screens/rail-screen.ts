// Stories rail screen (D38 slice D): plain DOM rail of active stories backed
// by the pure rail view model. Cards show author avatar/display name, photo
// (object URL from slice A blob fetch), compact time-left pill and caption;
// own story first and labelled `your story`. Loading, empty, error + retry
// and refreshing states included.
import type { StoryCardView, StoriesRailState } from '../views/stories-rail';
import { STORIES_RAIL_COPY } from '../views/stories-rail';
import type { PhotoUrlStore } from './photo-urls';
import { attachPhotoImage } from './photo-element';
import { clearNode, el } from './dom';

export interface RailScreenOptions {
  photos: PhotoUrlStore;
  avatars: PhotoUrlStore;
  onOpenStory(repo: string, rkey: string): void;
  onRetry(): void;
}

export interface RailScreenHandle {
  readonly element: HTMLElement;
  update(state: StoriesRailState): void;
  destroy(): void;
}

function buildCard(
  card: StoryCardView,
  options: RailScreenOptions,
  cleanups: Array<() => void>,
): HTMLElement {
  const photoWrap = el('div', { className: 'card-photo', attrs: { 'data-photo-state': 'idle' } }, [
    el('span', { className: 'photo-placeholder', attrs: { 'aria-hidden': 'true' } }),
    el('img', {
      className: 'story-card-photo',
      attrs: { alt: '', draggable: 'false', decoding: 'async', hidden: true },
    }),
    el('span', { className: 'photo-error', text: 'photo unavailable' }),
  ]);
  const photoImg = photoWrap.querySelector('img') as HTMLImageElement;
  cleanups.push(attachPhotoImage(photoWrap, photoImg, options.photos, card.repo, card.photo.cid));

  const timePill = el('span', {
    className: `time-pill${card.timeLeft.urgent ? ' is-urgent' : ''}${card.timeLeft.expired ? ' is-expired' : ''}`,
    text: card.timeLeft.label,
    attrs: {
      'aria-label': card.timeLeft.expired ? 'expired' : `${card.timeLeft.label} left`,
      title: card.timeLeft.expired ? 'expired' : `${card.timeLeft.label} left`,
    },
  });

  const avatarInitial = el('span', {
    className: 'avatar-initial',
    text: card.author.initial,
    attrs: { 'aria-hidden': 'true' },
  });
  const avatarAvatar = el('img', {
    className: 'avatar-img',
    attrs: { alt: '', draggable: 'false', decoding: 'async', hidden: true },
  });
  const avatarWrap = el(
    'span',
    {
      className: `avatar avatar-${card.author.tone}`,
      attrs: { 'aria-hidden': 'true', 'data-photo-state': 'idle' },
    },
    [avatarInitial, avatarAvatar],
  );
  if (card.author.avatarCid) {
    cleanups.push(
      attachPhotoImage(avatarWrap, avatarAvatar, options.avatars, card.repo, card.author.avatarCid),
    );
  }

  const secondary = card.author.secondary ?? (card.own ? card.author.handle : undefined);
  const authorText = el('span', { className: 'card-author-text' }, [
    el('span', { className: 'author-name', text: card.label }),
    secondary ? el('span', { className: 'author-secondary', text: secondary }) : null,
    card.caption ? el('span', { className: 'card-caption', text: card.caption }) : null,
  ]);

  const button = el(
    'button',
    {
      className: `story-card${card.own ? ' is-own' : ''}`,
      attrs: {
        type: 'button',
        'data-own': card.own ? 'true' : 'false',
        'aria-label': card.own ? 'Open your story' : `Open story from ${card.label}`,
      },
      on: {
        click: () => options.onOpenStory(card.repo, card.rkey),
      },
    },
    [
      photoWrap,
      timePill,
      el('div', { className: 'card-scrim' }, [
        el('div', { className: 'card-author' }, [avatarWrap, authorText]),
      ]),
    ],
  );
  return el('li', { className: 'rail-item' }, [button]);
}

function renderStateCard(
  title: string,
  body: string,
  actionLabel: string | null,
  onAction: (() => void) | null,
): HTMLElement {
  return el('section', { className: 'state-card', attrs: { role: 'status' } }, [
    el('h2', { className: 'state-title', text: title }),
    el('p', { className: 'state-body', text: body }),
    actionLabel && onAction
      ? el('button', {
          className: 'secondary-button',
          text: actionLabel,
          attrs: { type: 'button' },
          on: { click: onAction },
        })
      : null,
  ]);
}

export function mountRailScreen(options: RailScreenOptions): RailScreenHandle {
  const metaLabel = el('span', { className: 'meta-label' }, [
    el('span', { className: 'active-dot', attrs: { 'aria-hidden': 'true' } }),
    el('span', { text: 'ACTIVE NOW' }),
  ]);
  const metaCount = el('span', { className: 'meta-count' });
  const metaRow = el('div', { className: 'rail-meta' }, [metaLabel, metaCount]);
  const statusRow = el('div', { className: 'rail-status-row', attrs: { 'aria-live': 'polite' } });
  const alertsWrap = el('div', { className: 'rail-alerts' });
  const railBody = el('div', { className: 'rail-body' });
  const element = el('section', { className: 'rail-screen', attrs: { 'aria-label': 'Stories' } }, [
    metaRow,
    statusRow,
    alertsWrap,
    railBody,
  ]);
  let cleanups: Array<() => void> = [];
  let lastScrollLeft = 0;

  function clearCleanups(): void {
    for (const cleanup of cleanups) {
      try {
        cleanup();
      } catch {
        // ignore listener cleanup errors
      }
    }
    cleanups = [];
  }

  function update(state: StoriesRailState): void {
    const previousRail = railBody.querySelector('.story-rail') as HTMLElement | null;
    if (previousRail) lastScrollLeft = previousRail.scrollLeft;
    clearCleanups();
    clearNode(alertsWrap);
    clearNode(railBody);
    clearNode(statusRow);

    if (state.status === 'ready') {
      metaCount.textContent = `${state.activeMutualCount} from your circle`;
    } else if (state.status === 'loading') {
      metaCount.textContent = '';
    } else {
      metaCount.textContent = '';
    }

    if (state.refreshing && state.status !== 'loading') {
      statusRow.append(
        el('p', { className: 'rail-refreshing', text: STORIES_RAIL_COPY.refreshing, attrs: { role: 'status' } }),
      );
    }

    for (const alert of state.alerts) {
      alertsWrap.append(
        el('p', { className: 'banner-alert', text: alert, attrs: { role: 'alert' } }),
      );
    }

    if (state.status === 'loading') {
      statusRow.append(
        el('p', { className: 'rail-status', text: STORIES_RAIL_COPY.loading, attrs: { role: 'status' } }),
      );
      railBody.append(
        el('div', { className: 'rail-skeleton', attrs: { 'aria-hidden': 'true' } }, [
          el('div', { className: 'skeleton-card' }),
          el('div', { className: 'skeleton-card skeleton-card-peek' }),
        ]),
      );
      return;
    }

    if (state.status === 'error') {
      const title = state.error?.title ?? STORIES_RAIL_COPY.errorTitle;
      const message = state.error?.message ?? STORIES_RAIL_COPY.errorBody;
      const card = renderStateCard(title, message, 'try again', options.onRetry);
      card.setAttribute('role', 'alert');
      railBody.append(card);
      return;
    }

    if (state.status === 'empty') {
      railBody.append(
        renderStateCard(
          STORIES_RAIL_COPY.emptyTitle,
          STORIES_RAIL_COPY.emptyBody,
          'refresh',
          options.onRetry,
        ),
      );
      return;
    }

    const rail = el('ul', { className: 'story-rail', attrs: { 'aria-label': 'Stories' } });
    for (const card of state.cards) {
      rail.append(buildCard(card, options, cleanups));
    }
    railBody.append(rail);
    rail.scrollLeft = lastScrollLeft;
  }

  function destroy(): void {
    clearCleanups();
    element.remove();
  }

  return { element, update, destroy };
}
