// Native profile hub screen (D35/D38 slice F): plain DOM sections for the
// read-only identity header, friends circle (invite by handle or DID, incoming
// invites accept/decline, outgoing cancel/dismiss, mutuals with unfriend
// confirmation) and Settings sign-out. Backed by the pure profile view models;
// DOM skeleton is persistent so typing in the invite field never loses focus.
// Never renders tokens, DIDs beyond the profile label/tooltip or raw errors.
// Tests: native/test/screens-profile.test.ts.
import type { ProfileHubState } from '../views/profile';
import { profileShowEmpty, PROFILE_COPY } from '../views/profile';
import {
  mutualCountLabel,
  PROFILE_FRIENDS_COPY,
  type ProfileFriendRow,
} from '../views/profile-friends';
import { ADD_FRIEND_COPY } from '../views/profile-add-friend';
import {
  INVITES_COPY,
  type IncomingInviteRow,
  type OutgoingInviteRow,
} from '../views/profile-invites';
import { PROFILE_SETTINGS_COPY, type SignOutState } from '../views/profile-settings';
import type { ProfilePersonView } from '../views/profile-identity';
import type { PhotoUrlStore } from './photo-urls';
import { attachPhotoImage } from './photo-element';
import { clearNode, el } from './dom';

export interface ProfileScreenOptions {
  avatars: PhotoUrlStore;
  onRetry(): void;
  onAddFriendInput(value: string): void;
  onSubmitAddFriend(): void;
  onAcceptInvite(key: string): void;
  onDeclineInvite(key: string): void;
  onCancelInvite(key: string): void;
  onRequestUnfriend(did: string): void;
  onConfirmUnfriend(): void;
  onCancelUnfriend(): void;
  onRequestSignOut(): void;
  onConfirmSignOut(): void;
  onCancelSignOut(): void;
}

export interface ProfileScreenHandle {
  readonly element: HTMLElement;
  update(state: ProfileHubState): void;
  destroy(): void;
}

export const PROFILE_INVITE_INPUT_ID = 'profile-invite-input';
export const PROFILE_INVITE_NOTE_ID = 'profile-invite-note';

export function mountProfileScreen(options: ProfileScreenOptions): ProfileScreenHandle {
  const cleanups: Array<() => void> = [];
  let identityCleanup: (() => void) | null = null;
  let identityKey = '';

  // Alerts + refresh status.
  const alertsWrap = el('div', { className: 'profile-alerts' });
  const refreshingNote = el('p', {
    className: 'profile-refreshing',
    text: PROFILE_COPY.refreshing,
    attrs: { role: 'status', hidden: true },
  });

  // Identity header.
  const identityInitial = el('span', { className: 'avatar-initial', attrs: { 'aria-hidden': 'true' } });
  const identityImg = el('img', {
    className: 'avatar-img',
    attrs: { alt: '', draggable: 'false', decoding: 'async', hidden: true },
  });
  const identityAvatar = el(
    'span',
    { className: 'avatar profile-identity-avatar', attrs: { 'aria-hidden': 'true', 'data-photo-state': 'idle' } },
    [identityInitial, identityImg],
  );
  const identityName = el('h1', { className: 'profile-name', attrs: { id: 'profile-name' } });
  const identityHandle = el('p', { className: 'profile-handle', hidden: true });
  const identityDid = el('p', { className: 'profile-did' });
  const identitySection = el(
    'section',
    { className: 'profile-identity', attrs: { 'aria-label': 'Your profile' } },
    [identityAvatar, el('div', { className: 'profile-identity-text' }, [identityName, identityHandle, identityDid])],
  );

  // Circle intro + invite form.
  const mutualCount = el('p', { className: 'profile-count' });
  const eyebrowRow = el('div', { className: 'profile-eyebrow-row' }, [
    el('p', { className: 'eyebrow' }, [
      el('span', { className: 'active-dot', attrs: { 'aria-hidden': 'true' } }),
      el('span', { text: PROFILE_FRIENDS_COPY.eyebrow }),
    ]),
    mutualCount,
  ]);
  const circleTitle = el('h2', {
    className: 'display-title profile-title',
    text: PROFILE_COPY.heading,
    attrs: { id: 'profile-circle-title' },
  });
  const circleLede = el('p', { className: 'lede', text: PROFILE_COPY.lede });

  const inviteInput = el('input', {
    className: 'field-input profile-invite-input',
    attrs: {
      id: PROFILE_INVITE_INPUT_ID,
      name: 'handle',
      type: 'text',
      placeholder: ADD_FRIEND_COPY.placeholder,
      autocomplete: 'off',
      autocapitalize: 'none',
      autocorrect: 'off',
      spellcheck: 'false',
      enterkeyhint: 'send',
      'aria-label': ADD_FRIEND_COPY.inputLabel,
      'aria-describedby': `${PROFILE_INVITE_NOTE_ID}`,
      required: true,
    },
  });
  const inviteSubmitLabel = el('span', { className: 'button-label', text: ADD_FRIEND_COPY.submitLabel });
  const inviteSubmit = el(
    'button',
    { className: 'secondary-button invite-submit', attrs: { type: 'submit', 'aria-label': ADD_FRIEND_COPY.submitLabel } },
    [inviteSubmitLabel],
  );
  const inviteFeedback = el('p', { className: 'field-note profile-invite-feedback', attrs: { role: 'status', hidden: true } });
  const inviteNote = el('p', {
    className: 'field-note',
    text: ADD_FRIEND_COPY.note,
    attrs: { id: PROFILE_INVITE_NOTE_ID },
  });
  const inviteForm = el(
    'form',
    { className: 'profile-invite-form', attrs: { novalidate: true } },
    [
      el('div', { className: 'profile-invite-field-row' }, [inviteInput, inviteSubmit]),
      inviteFeedback,
    ],
  );
  const inviteCard = el(
    'section',
    { className: 'profile-invite-card', attrs: { 'aria-labelledby': 'profile-invite-title' } },
    [
      el('div', { className: 'profile-invite-head' }, [
        el('h3', { className: 'profile-invite-title', text: ADD_FRIEND_COPY.heading, attrs: { id: 'profile-invite-title' } }),
        el('span', { className: 'field-hint', text: ADD_FRIEND_COPY.hint }),
      ]),
      inviteForm,
      inviteNote,
    ],
  );

  // State card (loading / error).
  const stateTitle = el('h2', { className: 'state-title' });
  const stateBody = el('p', { className: 'state-body' });
  const stateRetry = el('button', {
    className: 'secondary-button',
    text: 'try again',
    attrs: { type: 'button', 'data-action': 'retry-profile' },
    on: { click: () => options.onRetry() },
  });
  const stateCard = el('section', { className: 'state-card profile-state', hidden: true }, [
    stateTitle,
    stateBody,
    stateRetry,
  ]);

  // Empty circle card.
  const emptyCta = el('button', {
    className: 'secondary-button',
    text: PROFILE_FRIENDS_COPY.emptyCta,
    attrs: { type: 'button', 'data-action': 'focus-invite' },
    on: {
      click: () => {
        if (typeof inviteInput.focus === 'function') inviteInput.focus();
      },
    },
  });
  const emptyCard = el(
    'section',
    { className: 'profile-empty-card', hidden: true, attrs: { 'aria-labelledby': 'profile-empty-title' } },
    [
      el('span', { className: 'profile-empty-sparkle sparkle-rose', text: '✦', attrs: { 'aria-hidden': 'true' } }),
      el('h2', { className: 'profile-empty-title', text: PROFILE_FRIENDS_COPY.emptyTitle, attrs: { id: 'profile-empty-title' } }),
      el('p', { className: 'profile-empty-body', text: PROFILE_FRIENDS_COPY.emptyBody }),
      emptyCta,
    ],
  );

  // Incoming invites.
  const incomingCount = el('span', { className: 'profile-group-count' });
  const incomingList = el('ul', { className: 'rows-card profile-invite-list', attrs: { 'aria-label': INVITES_COPY.incomingTitle } });
  const incomingSection = el('section', { className: 'profile-group', hidden: true }, [
    el('div', { className: 'profile-group-head' }, [
      el('h2', { className: 'profile-group-title', text: INVITES_COPY.incomingTitle }),
      incomingCount,
    ]),
    incomingList,
  ]);

  // Outgoing invites.
  const outgoingCount = el('span', { className: 'profile-group-count' });
  const outgoingList = el('ul', { className: 'rows-card profile-invite-list', attrs: { 'aria-label': INVITES_COPY.outgoingTitle } });
  const outgoingSection = el('section', { className: 'profile-group', hidden: true }, [
    el('div', { className: 'profile-group-head' }, [
      el('h2', { className: 'profile-group-title', text: INVITES_COPY.outgoingTitle }),
      outgoingCount,
    ]),
    outgoingList,
  ]);

  // Mutuals.
  const friendsCount = el('span', { className: 'profile-group-count' });
  const friendsError = el('p', { className: 'alert profile-friends-error', attrs: { role: 'alert', hidden: true } });
  const friendsNotice = el('p', { className: 'notice profile-friends-notice', attrs: { role: 'status', hidden: true } });
  const friendsList = el('ul', { className: 'rows-card profile-friends-list', attrs: { 'aria-label': PROFILE_FRIENDS_COPY.mutualsTitle } });
  const friendsSection = el('section', { className: 'profile-group', hidden: true }, [
    el('div', { className: 'profile-group-head' }, [
      el('h2', { className: 'profile-group-title', text: PROFILE_FRIENDS_COPY.mutualsTitle }),
      friendsCount,
    ]),
    friendsError,
    friendsNotice,
    friendsList,
  ]);

  const circleSection = el(
    'section',
    { className: 'profile-circle', attrs: { 'aria-labelledby': 'profile-circle-title' } },
    [eyebrowRow, circleTitle, circleLede, inviteCard, stateCard, emptyCard, incomingSection, outgoingSection, friendsSection],
  );

  // Settings / sign-out.
  const settingsControls = el('div', { className: 'profile-signout-controls' });
  const settingsSection = el(
    'section',
    { className: 'profile-settings', attrs: { 'aria-labelledby': 'profile-settings-title' } },
    [
      el('div', { className: 'profile-group-head' }, [
        el('h2', {
          className: 'profile-group-title',
          text: PROFILE_SETTINGS_COPY.heading,
          attrs: { id: 'profile-settings-title' },
        }),
      ]),
      el('div', { className: 'rows-card profile-settings-card' }, [
        el('div', { className: 'profile-setting-row' }, [
          el('div', { className: 'profile-setting-copy' }, [
            el('p', { className: 'profile-setting-title', text: PROFILE_SETTINGS_COPY.rowTitle }),
            el('p', { className: 'profile-setting-meta', text: PROFILE_SETTINGS_COPY.rowMeta }),
          ]),
          settingsControls,
        ]),
      ]),
    ],
  );

  const scroll = el('div', { className: 'profile-scroll' }, [
    alertsWrap,
    refreshingNote,
    identitySection,
    circleSection,
    settingsSection,
  ]);
  const element = el('main', { className: 'profile-screen', attrs: { 'data-screen': 'profile', 'data-status': 'loading' } }, [
    scroll,
  ]);

  inviteInput.addEventListener('input', () => options.onAddFriendInput(inviteInput.value));
  inviteForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (inviteSubmit.disabled) return;
    options.onSubmitAddFriend();
  });

  function renderAvatar(
    person: ProfilePersonView,
    sizeClass: string,
    target: Array<() => void>,
  ): HTMLElement {
    const initial = el('span', { className: 'avatar-initial', text: person.initial, attrs: { 'aria-hidden': 'true' } });
    const img = el('img', {
      className: 'avatar-img',
      attrs: { alt: '', draggable: 'false', decoding: 'async', hidden: true },
    });
    const wrap = el(
      'span',
      {
        className: `avatar ${sizeClass} avatar-${person.tone}`,
        attrs: { 'aria-hidden': 'true', 'data-photo-state': 'idle' },
      },
      [initial, img],
    );
    if (person.hasAvatar && person.avatarCid) {
      target.push(attachPhotoImage(wrap, img, options.avatars, person.did, person.avatarCid));
    }
    return wrap;
  }

  function renderIncomingRow(row: IncomingInviteRow): HTMLElement {
    const acceptButton = el('button', {
      className: 'row-button accept-button',
      text: row.acceptLabel,
      attrs: {
        type: 'button',
        'data-action': 'accept',
        disabled: row.acceptDisabled,
        'aria-label': `${row.acceptLabel} invitation from ${row.name}`,
      },
      on: { click: () => options.onAcceptInvite(row.key) },
    });
    const declineButton = el('button', {
      className: 'text-button decline-button',
      text: row.declineLabel,
      attrs: {
        type: 'button',
        'data-action': 'decline',
        disabled: row.declineDisabled,
        'aria-label': `${row.declineLabel} invitation from ${row.name}`,
      },
      on: { click: () => options.onDeclineInvite(row.key) },
    });
    return el(
      'li',
      {
        className: 'person-row profile-invite-row',
        attrs: { 'data-did': row.did, 'data-invite-key': row.key, 'data-status': row.status },
      },
      [
        renderAvatar(row, 'avatar-lg', cleanups),
        el('div', { className: 'person-info' }, [
          el('p', { className: 'person-name', text: row.name }),
          el('p', { className: 'person-meta' }, [
            el('span', { className: 'person-handle', text: row.meta, attrs: { title: row.did } }),
            el('span', { className: 'person-date', text: ` · ${INVITES_COPY.invitedPrefix} ${row.dateLabel}` }),
            el('span', { className: 'invite-status', text: ` · ${row.statusLabel}` }),
            row.expiryLabel
              ? el('span', { className: 'invite-expiry', text: ` · ${row.expiryLabel}` })
              : null,
          ]),
        ]),
        el('div', { className: 'row-actions' }, [acceptButton, declineButton]),
      ],
    );
  }

  function renderOutgoingRow(row: OutgoingInviteRow): HTMLElement {
    const actionButton = row.actionLabel
      ? el('button', {
          className: 'text-button cancel-invite',
          text: row.actionLabel,
          attrs: {
            type: 'button',
            'data-action': 'cancel-invite',
            disabled: row.actionDisabled,
            'aria-label': `${row.actionLabel} invitation for ${row.name}`,
          },
          on: { click: () => options.onCancelInvite(row.key) },
        })
      : null;
    return el(
      'li',
      {
        className: 'person-row profile-invite-row profile-invite-row-pending',
        attrs: { 'data-did': row.did, 'data-invite-key': row.key, 'data-status': row.status },
      },
      [
        renderAvatar(row, 'avatar-sm', cleanups),
        el('div', { className: 'person-info' }, [
          el('p', { className: 'person-name', text: row.name }),
          el('p', { className: 'person-meta' }, [
            el('span', { className: 'person-handle', text: row.meta, attrs: { title: row.did } }),
            el('span', { className: 'person-date', text: ` · ${INVITES_COPY.sentPrefix} ${row.dateLabel}` }),
            el('span', { className: 'invite-status', text: ` · ${row.statusLabel}` }),
            row.expiryLabel
              ? el('span', { className: 'invite-expiry', text: ` · ${row.expiryLabel}` })
              : null,
          ]),
        ]),
        el('div', { className: 'row-actions' }, [actionButton]),
      ],
    );
  }

  function renderFriendRow(row: ProfileFriendRow): HTMLElement {
    const actions: HTMLElement[] = [];
    if (row.removing) {
      actions.push(
        el('span', {
          className: 'pending-note',
          text: PROFILE_FRIENDS_COPY.removePendingLabel,
          attrs: { role: 'status' },
        }),
      );
    } else if (row.confirmingUnfriend) {
      actions.push(
        el('span', { className: 'confirm-copy', text: PROFILE_FRIENDS_COPY.confirmPrompt }),
        el('button', {
          className: 'text-button confirm-remove',
          text: PROFILE_FRIENDS_COPY.confirmLabel,
          attrs: {
            type: 'button',
            'data-action': 'confirm-unfriend',
            'data-did': row.did,
            'aria-label': `${PROFILE_FRIENDS_COPY.confirmLabel} ${row.name}`,
          },
          on: { click: () => options.onConfirmUnfriend() },
        }),
        el('button', {
          className: 'text-button cancel-remove',
          text: PROFILE_FRIENDS_COPY.cancelLabel,
          attrs: { type: 'button', 'data-action': 'cancel-unfriend' },
          on: { click: () => options.onCancelUnfriend() },
        }),
      );
    } else {
      actions.push(
        el('button', {
          className: 'text-button remove-button',
          text: PROFILE_FRIENDS_COPY.removeLabel,
          attrs: {
            type: 'button',
            'data-action': 'request-unfriend',
            'data-did': row.did,
            'aria-label': `remove ${row.name}`,
          },
          on: { click: () => options.onRequestUnfriend(row.did) },
        }),
      );
    }
    return el(
      'li',
      {
        className: `person-row profile-friend-row${row.confirmingUnfriend ? ' is-confirming' : ''}${row.removing ? ' is-removing' : ''}`,
        attrs: { 'data-did': row.did },
      },
      [
        renderAvatar(row, 'avatar-lg', cleanups),
        el('div', { className: 'person-info' }, [
          el('p', { className: 'person-name', text: row.name }),
          el('p', { className: 'person-meta' }, [
            el('span', { className: 'person-handle', text: row.meta, attrs: { title: row.did } }),
          ]),
        ]),
        el('div', { className: 'row-actions' }, actions),
      ],
    );
  }

  function renderSettings(settings: SignOutState): void {
    clearNode(settingsControls);
    settingsControls.dataset.status = settings.status;
    if (settings.status === 'idle') {
      settingsControls.append(
        el('button', {
          className: 'sign-out-button',
          text: PROFILE_SETTINGS_COPY.signOutLabel,
          attrs: { type: 'button', 'data-action': 'signout-request' },
          on: { click: () => options.onRequestSignOut() },
        }),
      );
      return;
    }
    if (settings.status === 'confirm') {
      settingsControls.append(
        el('div', { className: 'profile-signout-confirm' }, [
          el('p', { className: 'confirm-title', text: PROFILE_SETTINGS_COPY.confirmTitle }),
          el('p', { className: 'field-note', text: PROFILE_SETTINGS_COPY.confirmBody }),
          el('div', { className: 'profile-signout-buttons' }, [
            el('button', {
              className: 'sign-out-button',
              text: PROFILE_SETTINGS_COPY.confirmLabel,
              attrs: { type: 'button', 'data-action': 'signout-confirm' },
              on: { click: () => options.onConfirmSignOut() },
            }),
            el('button', {
              className: 'text-button',
              text: PROFILE_SETTINGS_COPY.cancelLabel,
              attrs: { type: 'button', 'data-action': 'signout-cancel' },
              on: { click: () => options.onCancelSignOut() },
            }),
          ]),
        ]),
      );
      return;
    }
    if (settings.status === 'pending') {
      settingsControls.append(
        el('button', {
          className: 'sign-out-button',
          text: PROFILE_SETTINGS_COPY.pendingLabel,
          attrs: { type: 'button', disabled: true, 'aria-busy': 'true', 'data-action': 'signout-pending' },
        }),
      );
      return;
    }
    settingsControls.append(
      el('div', { className: 'profile-signout-confirm' }, [
        el('p', { className: 'alert', text: settings.message, attrs: { role: 'alert' } }),
        el('div', { className: 'profile-signout-buttons' }, [
          el('button', {
            className: 'sign-out-button',
            text: PROFILE_SETTINGS_COPY.retryLabel,
            attrs: { type: 'button', 'data-action': 'signout-confirm' },
            on: { click: () => options.onConfirmSignOut() },
          }),
          el('button', {
            className: 'text-button',
            text: PROFILE_SETTINGS_COPY.cancelLabel,
            attrs: { type: 'button', 'data-action': 'signout-cancel' },
            on: { click: () => options.onCancelSignOut() },
          }),
        ]),
      ]),
    );
  }

  function clearCleanups(): void {
    for (const cleanup of cleanups) {
      try {
        cleanup();
      } catch {
        // listener cleanup errors never break rendering
      }
    }
    cleanups.length = 0;
  }

  function updateIdentity(state: ProfileHubState): void {
    const identity = state.identity;
    identityName.textContent = identity.name;
    identityHandle.textContent = identity.handle ?? '';
    identityHandle.hidden = identity.handle === undefined;
    identityDid.textContent = identity.shortDid;
    identityDid.setAttribute('title', identity.did);
    identityAvatar.className = `avatar profile-identity-avatar avatar-${identity.tone}`;
    identityInitial.textContent = identity.initial;
    const nextKey = `${identity.did}|${identity.avatarCid ?? ''}|${identity.initial}|${identity.tone}`;
    if (nextKey !== identityKey) {
      identityKey = nextKey;
      identityCleanup?.();
      identityCleanup = null;
      identityImg.hidden = true;
      identityImg.removeAttribute('src');
      identityAvatar.dataset.photoState = 'idle';
      if (identity.hasAvatar && identity.avatarCid) {
        identityCleanup = attachPhotoImage(
          identityAvatar,
          identityImg,
          options.avatars,
          identity.did,
          identity.avatarCid,
        );
      }
    }
  }

  function update(state: ProfileHubState): void {
    element.dataset.status = state.status;
    updateIdentity(state);

    clearNode(alertsWrap);
    for (const alert of state.alerts) {
      alertsWrap.append(el('p', { className: 'banner-alert', text: alert, attrs: { role: 'alert' } }));
    }
    refreshingNote.hidden = !state.refreshing;

    const ready = state.status === 'ready';
    stateCard.hidden = ready;
    if (!ready) {
      if (state.status === 'loading') {
        stateTitle.textContent = PROFILE_COPY.loading;
        stateBody.textContent = '';
        stateRetry.hidden = true;
      } else {
        stateTitle.textContent = state.error?.title ?? PROFILE_COPY.errorTitle;
        stateBody.textContent = state.error?.message ?? PROFILE_COPY.errorBody;
        stateRetry.hidden = false;
      }
    }

    // Invite form.
    if (inviteInput.value !== state.addFriend.input) inviteInput.value = state.addFriend.input;
    const inviteLocked = !ready || state.addFriend.pending;
    inviteInput.disabled = inviteLocked;
    inviteSubmit.disabled = inviteLocked;
    inviteSubmit.setAttribute('aria-busy', state.addFriend.pending ? 'true' : 'false');
    inviteSubmitLabel.textContent = state.addFriend.pending
      ? ADD_FRIEND_COPY.submitPendingLabel
      : ADD_FRIEND_COPY.submitLabel;
    const feedback =
      state.addFriend.status === 'error'
        ? state.addFriend.error
        : state.addFriend.status === 'success'
          ? state.addFriend.success
          : '';
    inviteFeedback.textContent = feedback;
    inviteFeedback.hidden = feedback.length === 0;
    inviteFeedback.className =
      state.addFriend.status === 'error'
        ? 'alert profile-invite-feedback'
        : 'field-note profile-invite-feedback';
    inviteFeedback.setAttribute('role', state.addFriend.status === 'error' ? 'alert' : 'status');

    // Circle lists.
    clearCleanups();
    clearNode(incomingList);
    clearNode(outgoingList);
    clearNode(friendsList);
    clearNode(friendsError);
    clearNode(friendsNotice);

    mutualCount.textContent = mutualCountLabel(state.friends.count);
    const showEmpty = ready && profileShowEmpty(state);
    emptyCard.hidden = !showEmpty;
    incomingSection.hidden = !ready || state.invites.incoming.length === 0;
    outgoingSection.hidden = !ready || state.invites.outgoing.length === 0;
    friendsSection.hidden = !ready || state.friends.rows.length === 0;

    renderSettings(state.settings);
    if (!ready) return;

    incomingCount.textContent = String(state.invites.incoming.length);
    for (const row of state.invites.incoming) incomingList.append(renderIncomingRow(row));
    outgoingCount.textContent = String(state.invites.outgoing.length);
    for (const row of state.invites.outgoing) outgoingList.append(renderOutgoingRow(row));
    friendsCount.textContent = String(state.friends.rows.length);
    for (const row of state.friends.rows) friendsList.append(renderFriendRow(row));

    if (state.friends.error) {
      friendsError.textContent = state.friends.error;
      friendsError.hidden = false;
    }
    const notice = [state.friends.notice, state.invites.notice]
      .filter((value): value is string => Boolean(value))
      .join(' ');
    if (notice) {
      friendsNotice.textContent = notice;
      friendsNotice.hidden = false;
    }
    if (state.invites.error) {
      // Surface invite errors above the lists as a role=alert banner.
      alertsWrap.append(el('p', { className: 'banner-alert', text: state.invites.error, attrs: { role: 'alert' } }));
    }
  }

  function destroy(): void {
    identityCleanup?.();
    identityCleanup = null;
    clearCleanups();
    element.remove();
  }

  return { element, update, destroy };
}
