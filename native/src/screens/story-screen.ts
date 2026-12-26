// Expanded story + D18 bottom-sheet chat room (D38 slice D): plain DOM screen
// backed by the pure story-view and comments-sheet view models. Photo bytes
// arrive as object URLs in the story view photo state (revoked by the
// controller's PhotoUrlStore); comments load/post/pending lock/errors and the
// 72% sheet presentation follow D18/D31 copy. The DOM skeleton is persistent
// so typing in the composer never loses focus.
import type { CommentsSheetState, CommentRowView } from '../views/comments-sheet';
import { COMMENT_MAX_GRAPHEMES, STORY_CHAT_COPY } from '../views/comments-sheet';
import type { StoryViewState } from '../views/story-view';
import { STORY_VIEW_COPY } from '../views/story-view';
import type { PhotoUrlStore } from './photo-urls';
import { attachPhotoImage } from './photo-element';
import { clearNode, el } from './dom';

export const STORY_CHAT_SHEET_ID = 'story-chat-sheet';

export interface StoryScreenOptions {
  avatars: PhotoUrlStore;
  onCloseStory(): void;
  onOpenComments(): void;
  onCloseComments(): void;
  onDraftChange(text: string): void;
  onSendComment(): void;
  onRetryComments(): void;
}

export interface StoryScreenHandle {
  readonly element: HTMLElement;
  update(view: StoryViewState, sheet: CommentsSheetState): void;
  destroy(): void;
}

function rowSignature(sheet: CommentsSheetState): string {
  return `${sheet.storyKey ?? ''}|${sheet.items
    .map((row) => `${row.key}:${row.relativeTime}:${row.groupStart ? 's' : 'c'}`)
    .join(',')}`;
}

export function mountStoryScreen(options: StoryScreenOptions): StoryScreenHandle {
  let currentView: StoryViewState = { status: 'loading' };
  let currentSheet: CommentsSheetState | null = null;
  let avatarCleanups: Array<() => void> = [];
  let avatarStoryKey: string | null = null;
  let rowCleanups: Array<() => void> = [];
  let rowsKey = '';
  let lastRowCount = 0;

  // State card (loading / empty / expired).
  const stateTitle = el('h2', { className: 'state-title' });
  const stateBody = el('p', { className: 'state-body' });
  const stateAction = el(
    'button',
    {
      className: 'secondary-button',
      text: STORY_VIEW_COPY.backLabel,
      attrs: { type: 'button' },
      on: { click: () => options.onCloseStory() },
    },
  );
  const stateCard = el('section', { className: 'state-card story-state', hidden: true }, [
    stateTitle,
    stateBody,
    stateAction,
  ]);

  // Photo layer.
  const photoTime = el('span', { className: 'time-pill story-time-pill' });
  const closeButton = el('button', {
    className: 'photo-close',
    text: '×',
    attrs: { type: 'button', 'aria-label': STORY_VIEW_COPY.closeLabel },
    on: { click: () => options.onCloseStory() },
  });
  const photoImg = el('img', {
    className: 'story-photo-img',
    attrs: { alt: '', draggable: 'false', decoding: 'async', hidden: true },
  });
  const photoError = el('span', { className: 'story-photo-error', text: STORY_VIEW_COPY.photoError });
  const photoLayer = el(
    'div',
    { className: 'story-photo', attrs: { 'data-photo-state': 'loading' } },
    [
      el('span', { className: 'photo-placeholder', attrs: { 'aria-hidden': 'true' } }),
      photoImg,
      photoError,
      photoTime,
      closeButton,
    ],
  );

  // Author overlay.
  const authorInitial = el('span', { className: 'avatar-initial', attrs: { 'aria-hidden': 'true' } });
  const authorImg = el('img', {
    className: 'avatar-img',
    attrs: { alt: '', draggable: 'false', decoding: 'async', hidden: true },
  });
  const authorAvatar = el(
    'span',
    { className: 'avatar story-author-avatar', attrs: { 'aria-hidden': 'true', 'data-photo-state': 'idle' } },
    [authorInitial, authorImg],
  );
  const authorName = el('span', { className: 'story-author-name' });
  const authorSecondary = el('span', { className: 'story-author-secondary' });
  const authorCaption = el('span', { className: 'story-author-caption' });
  const authorBlock = el('div', { className: 'story-author' }, [
    authorAvatar,
    el('div', { className: 'story-author-text' }, [authorName, authorSecondary, authorCaption]),
  ]);

  const chatHandle = el('button', {
    className: 'chat-handle',
    attrs: {
      type: 'button',
      'aria-controls': STORY_CHAT_SHEET_ID,
      'aria-expanded': 'false',
    },
  });
  const chatHandleLabel = el('span', { className: 'chat-handle-label', text: 'start the chat' });
  chatHandle.append(chatHandleLabel, el('span', { className: 'chat-handle-chevron', text: '⌃', attrs: { 'aria-hidden': 'true' } }));

  const photoScrim = el('div', { className: 'story-photo-scrim' }, [authorBlock, chatHandle]);
  const storyView = el('div', { className: 'story-view', hidden: true }, [photoLayer, photoScrim]);

  // Chat sheet.
  const sheetCount = el('span', { className: 'sheet-count', text: STORY_CHAT_COPY.heading });
  const collapseButton = el('button', {
    className: 'sheet-collapse',
    text: '⌄',
    attrs: { type: 'button', 'aria-label': 'Collapse chat' },
    on: { click: () => options.onCloseComments() },
  });
  const sheetHead = el('header', { className: 'sheet-head' }, [
    el('span', { className: 'sheet-grip', attrs: { 'aria-hidden': 'true' } }),
    el('div', { className: 'sheet-head-row' }, [
      el('span', { className: 'sheet-title', text: STORY_CHAT_COPY.heading }),
      sheetCount,
      collapseButton,
    ]),
  ]);

  const chatLoading = el('p', {
    className: 'chat-loading',
    text: STORY_CHAT_COPY.loading,
    attrs: { role: 'status', hidden: true },
  });
  const chatLoadError = el('p', {
    className: 'alert chat-load-error',
    attrs: { role: 'alert', hidden: true },
  });
  const chatRetry = el('button', {
    className: 'secondary-button chat-retry',
    text: 'try again',
    attrs: { type: 'button' },
  });
  chatRetry.addEventListener('click', () => options.onRetryComments());
  const chatLoadErrorWrap = el('div', { className: 'chat-error-wrap', hidden: true }, [
    chatLoadError,
    chatRetry,
  ]);
  const chatEmpty = el('div', { className: 'chat-empty', hidden: true }, [
    el('p', { className: 'chat-empty-title', text: STORY_CHAT_COPY.emptyTitle }),
    el('p', { className: 'chat-empty-body', text: STORY_CHAT_COPY.emptyBody }),
  ]);
  const chatList = el('ul', {
    className: 'chat-list',
    attrs: { role: 'log', 'aria-relevant': 'additions', 'aria-label': 'Messages' },
  });
  const chatScroll = el(
    'div',
    { className: 'chat-scroll', attrs: { tabindex: '0', 'aria-label': 'Messages' } },
    [chatLoading, chatLoadErrorWrap, chatEmpty, chatList],
  );

  const sendError = el('p', {
    className: 'alert chat-send-error',
    attrs: { role: 'alert', hidden: true },
  });
  const chatInput = el('input', {
    className: 'chat-input',
    attrs: {
      type: 'text',
      maxlength: String(COMMENT_MAX_GRAPHEMES),
      placeholder: STORY_CHAT_COPY.placeholder,
      'aria-label': STORY_CHAT_COPY.inputLabel,
      autocomplete: 'off',
      autocorrect: 'off',
      autocapitalize: 'sentences',
      enterkeyhint: 'send',
    },
  });
  const sendLabel = el('span', { className: 'send-label', text: 'send' });
  const sendButton = el(
    'button',
    {
      className: 'send-button',
      attrs: { type: 'submit', 'aria-label': STORY_CHAT_COPY.sendLabel },
    },
    [sendLabel],
  );
  const composerForm = el('form', { className: 'chat-composer', attrs: { novalidate: true } }, [
    sendError,
    el('div', { className: 'composer-row' }, [chatInput, sendButton]),
  ]);
  const chatSheet = el(
    'section',
    {
      className: 'chat-sheet',
      attrs: {
        id: STORY_CHAT_SHEET_ID,
        'aria-label': STORY_CHAT_COPY.heading,
        'data-open': 'false',
        'aria-hidden': 'true',
      },
    },
    [sheetHead, chatScroll, composerForm],
  );

  const element = el('main', { className: 'story-screen', attrs: { 'data-view-status': 'loading' } }, [
    storyView,
    chatSheet,
    stateCard,
  ]);

  chatInput.addEventListener('input', () => options.onDraftChange(chatInput.value));
  composerForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (sendButton.disabled) return;
    options.onSendComment();
  });
  chatHandle.addEventListener('click', () => options.onOpenComments());

  function clearAvatarCleanups(): void {
    for (const cleanup of avatarCleanups) cleanup();
    avatarCleanups = [];
  }

  function clearRowCleanups(): void {
    for (const cleanup of rowCleanups) cleanup();
    rowCleanups = [];
  }

  function buildRow(row: CommentRowView): HTMLElement {
    if (row.continuation) {
      return el('li', {
        className: `chat-message chat-message-cont${row.own ? ' is-own' : ''}`,
      }, [el('div', { className: 'chat-bubble', text: row.text })]);
    }
    const initial = el('span', { className: 'avatar-initial', text: row.initial, attrs: { 'aria-hidden': 'true' } });
    const avatarImg = el('img', {
      className: 'avatar-img',
      attrs: { alt: '', draggable: 'false', decoding: 'async', hidden: true },
    });
    const avatarWrap = el(
      'span',
      { className: `avatar chat-avatar avatar-${row.tone}`, attrs: { 'aria-hidden': 'true', 'data-photo-state': 'idle' } },
      [initial, avatarImg],
    );
    if (row.avatarCid) {
      rowCleanups.push(attachPhotoImage(avatarWrap, avatarImg, options.avatars, row.repo, row.avatarCid));
    }
    return el('li', { className: `chat-message chat-message-start${row.own ? ' is-own' : ''}` }, [
      avatarWrap,
      el('div', { className: 'chat-message-body' }, [
        el('div', { className: 'chat-meta' }, [
          el('span', { className: 'chat-name', text: row.name }),
          row.secondary ? el('span', { className: 'chat-secondary', text: row.secondary }) : null,
          el('time', {
            className: 'chat-time',
            text: row.relativeTime,
            attrs: { datetime: row.createdAt, title: row.absoluteTime },
          }),
        ]),
        el('div', { className: 'chat-bubble', text: row.text }),
      ]),
    ]);
  }

  function update(view: StoryViewState, sheet: CommentsSheetState): void {
    currentView = view;
    currentSheet = sheet;
    element.dataset.viewStatus = view.status;
    const ready = view.status === 'ready';
    storyView.hidden = !ready;
    stateCard.hidden = ready;

    if (!ready) {
      if (view.status === 'loading') {
        stateTitle.textContent = STORY_VIEW_COPY.loading;
        stateBody.textContent = '';
        stateAction.hidden = true;
      } else {
        stateTitle.textContent = view.title;
        stateBody.textContent = view.body;
        stateAction.hidden = false;
      }
      clearAvatarCleanups();
      avatarStoryKey = null;
      chatSheet.dataset.open = 'false';
      chatSheet.setAttribute('aria-hidden', 'true');
      (chatSheet as HTMLElement & { inert: boolean }).inert = true;
      return;
    }

    // Photo state.
    const photoState = view.photo;
    photoLayer.dataset.photoState = photoState.status;
    if (photoState.status === 'ready') {
      if (photoImg.getAttribute('src') !== photoState.url) photoImg.src = photoState.url;
      photoImg.hidden = false;
    } else {
      photoImg.hidden = true;
      photoImg.removeAttribute('src');
    }

    // Time pill.
    const { timeLeft } = view;
    photoTime.textContent = timeLeft.label;
    photoTime.className = `time-pill story-time-pill${timeLeft.urgent ? ' is-urgent' : ''}${timeLeft.expired ? ' is-expired' : ''}`;
    photoTime.setAttribute('title', timeLeft.expired ? 'expired' : `${timeLeft.label} left`);
    photoTime.setAttribute('aria-label', timeLeft.expired ? 'expired' : `${timeLeft.label} left`);

    // Author line + avatar.
    authorName.textContent = view.story.label;
    authorSecondary.textContent = view.author.secondary ?? (view.own ? (view.author.handle ?? '') : '');
    authorSecondary.hidden = authorSecondary.textContent.length === 0;
    authorCaption.textContent = view.story.caption ?? '';
    authorCaption.hidden = authorCaption.textContent.length === 0;
    authorAvatar.className = `avatar story-author-avatar avatar-${view.author.tone}`;
    authorInitial.textContent = view.author.initial;
    if (avatarStoryKey !== view.story.key) {
      clearAvatarCleanups();
      avatarStoryKey = view.story.key;
      authorAvatar.dataset.photoState = 'idle';
      authorImg.hidden = true;
      authorImg.removeAttribute('src');
      if (view.author.avatarCid) {
        avatarCleanups.push(
          attachPhotoImage(authorAvatar, authorImg, options.avatars, view.story.repo, view.author.avatarCid),
        );
      }
    }

    // Comments affordance + sheet visibility.
    chatHandleLabel.textContent = view.commentsAffordance.label;
    chatHandle.setAttribute('aria-label', view.commentsAffordance.ariaLabel);
    chatHandle.setAttribute('aria-expanded', view.commentsAffordance.open ? 'true' : 'false');
    chatHandle.hidden = view.commentsAffordance.open;
    const open = view.commentsOpen && sheet.open;
    element.dataset.commentsOpen = open ? 'true' : 'false';
    chatSheet.dataset.open = open ? 'true' : 'false';
    chatSheet.setAttribute('aria-hidden', open ? 'false' : 'true');
    (chatSheet as HTMLElement & { inert: boolean }).inert = !open;

    // Sheet header.
    sheetCount.textContent = sheet.countLabel;

    // List state.
    const loadError = sheet.loadError ?? '';
    chatLoadErrorWrap.hidden = loadError.length === 0;
    chatLoadError.textContent = loadError;
    const showList = sheet.items.length > 0 && sheet.status !== 'error';
    chatList.hidden = !showList;
    chatLoading.hidden = !(sheet.status === 'loading' && sheet.items.length === 0);
    chatEmpty.hidden = !(sheet.status === 'ready' && sheet.empty && loadError.length === 0);

    const nextRowsKey = rowSignature(sheet);
    if (nextRowsKey !== rowsKey) {
      rowsKey = nextRowsKey;
      clearRowCleanups();
      clearNode(chatList);
      for (const row of sheet.items) {
        chatList.append(buildRow(row));
      }
    }
    if (open && sheet.items.length > lastRowCount) {
      chatScroll.scrollTop = chatScroll.scrollHeight;
    }
    lastRowCount = sheet.items.length;

    // Composer.
    if (chatInput.value !== sheet.draft) chatInput.value = sheet.draft;
    chatInput.disabled = sheet.posting;
    sendButton.disabled = !sheet.canSend;
    sendButton.setAttribute('aria-busy', sheet.posting ? 'true' : 'false');
    sendLabel.textContent = sheet.posting ? 'sending…' : 'send';
    sendError.textContent = sheet.error ?? '';
    sendError.hidden = !sheet.error;
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    if (currentView.status !== 'ready') return;
    event.preventDefault();
    if (currentSheet?.open) options.onCloseComments();
    else options.onCloseStory();
  }
  document.addEventListener('keydown', onKeyDown);

  function destroy(): void {
    document.removeEventListener('keydown', onKeyDown);
    clearAvatarCleanups();
    clearRowCleanups();
    element.remove();
  }

  return { element, update, destroy };
}
