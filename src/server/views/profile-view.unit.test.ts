import { describe, expect, it } from 'vitest';
import {
  buildProfileView,
  dateLabel,
  initialOf,
  parseProfilePostForm,
  personMeta,
  personName,
} from './profile-view';
import type { FriendInfo, FriendInviteInfo, FriendsState } from '../space-view';
import { ERROR_COPY } from '../user-errors';

const VIEWER = 'did:plc:p4n7w3x2q6z5v4b3m2k7r6yf';
const MAYA = 'did:plc:mayamayamayamayamayamaya';
const THEO = 'did:plc:theotheotheotheotheotheo';
const BLOB = { cid: 'bafkreitest', mimeType: 'image/png', size: 1024 };
const AVATAR = { cid: 'bafkreiavatar', mimeType: 'image/jpeg', size: 2048 };

function friend(overrides: Partial<FriendInfo> = {}): FriendInfo {
  return {
    did: MAYA,
    displayName: 'Maya',
    handle: 'maya.bsky.social',
    ...overrides,
  };
}

function invite(overrides: Partial<FriendInviteInfo> = {}): FriendInviteInfo {
  return {
    did: THEO,
    createdAt: '2026-12-20T15:30:00.000Z',
    id: 'invite-1',
    handle: 'theo.bsky.social',
    ...overrides,
  };
}

function emptyState(overrides: Partial<FriendsState> = {}): FriendsState {
  return { friends: [], incoming: [], outgoing: [], ...overrides };
}

describe('profile person helpers', () => {
  it('formats row names, meta lines and initials with the D35 fallbacks', () => {
    expect(personName('Maya', MAYA, 'maya.bsky.social')).toBe('Maya');
    expect(personName('  ', MAYA, 'maya.bsky.social')).toBe('@maya.bsky.social');
    expect(personName(undefined, MAYA, undefined)).toBe('did:plc:maya…maya');
    expect(personMeta('maya.bsky.social', MAYA)).toBe('@maya.bsky.social');
    expect(personMeta(' ', MAYA)).toBe('did:plc:maya…maya');
    expect(initialOf('@maya', MAYA)).toBe('M');
    expect(initialOf('   ', MAYA)).toBe('D');
    expect(initialOf('', '---')).toBe('?');
  });

  it('formats UTC short dates and falls back to the raw stamp', () => {
    expect(dateLabel('2026-12-20T15:30:00.000Z')).toBe('dec 20');
    expect(dateLabel('2026-01-02T00:00:00.000Z')).toBe('jan 2');
    expect(dateLabel('not-a-date')).toBe('not-a-date');
  });
});

describe('profile view model union', () => {
  it('builds the read-only identity from the viewer profile with DID fallbacks', () => {
    const view = buildProfileView({
      viewerDid: VIEWER,
      viewerProfile: {
        displayName: 'Alice',
        handle: 'alice.bsky.social',
        avatar: AVATAR,
      },
      friends: emptyState(),
    });
    expect(view.kind).toBe('ready');
    expect(view.identity).toMatchObject({
      did: VIEWER,
      name: 'Alice',
      handle: '@alice.bsky.social',
      shortDid: 'did:plc:p4n7…r6yf',
      initials: 'A',
      hasAvatar: true,
    });
    expect(['gold', 'foam', 'rose', 'iris']).toContain(view.identity.tint);

    const fallback = buildProfileView({
      viewerDid: VIEWER,
      viewerProfile: null,
      friends: emptyState(),
    });
    expect(fallback.identity).toMatchObject({
      did: VIEWER,
      name: 'did:plc:p4n7…r6yf',
      handle: undefined,
      shortDid: 'did:plc:p4n7…r6yf',
      hasAvatar: false,
    });
    expect(fallback.identity.initials).toBe('D');
  });

  it('maps incoming, outgoing and mutual rows with counts, dates and status copy', () => {
    const view = buildProfileView({
      viewerDid: VIEWER,
      friends: {
        friends: [friend({ avatar: BLOB })],
        incoming: [
          invite({ status: 'accepting', displayName: 'Theo', avatar: AVATAR }),
          invite({ id: undefined, did: 'did:plc:other', createdAt: '2026-12-21T01:00:00Z' }),
        ],
        outgoing: [
          invite({ status: undefined, displayName: 'Pending One' }),
          invite({ status: 'declined', did: 'did:plc:declined', id: 'invite-2' }),
          invite({ status: 'accepting', did: 'did:plc:accepting', id: 'invite-3' }),
        ],
      },
    });
    expect(view.kind).toBe('ready');
    if (view.kind !== 'ready') return;

    expect(view.mutualCount).toBe(1);
    expect(view.mutualLabel).toBe('1 mutual');
    expect(view.showEmpty).toBe(false);
    expect(view.alerts).toEqual([]);

    expect(view.incoming[0]).toMatchObject({
      did: THEO,
      name: 'Theo',
      meta: '@theo.bsky.social',
      initial: 'T',
      hasAvatar: true,
      id: 'invite-1',
      invitedLabel: 'dec 20',
      accepting: true,
      acceptLabel: 'continue',
    });
    expect(view.incoming[1]).toMatchObject({
      did: 'did:plc:other',
      name: '@theo.bsky.social',
      meta: '@theo.bsky.social',
      hasAvatar: false,
      id: undefined,
      invitedLabel: 'dec 21',
      accepting: false,
      acceptLabel: 'accept',
    });

    expect(view.mutuals[0]).toMatchObject({
      did: MAYA,
      name: 'Maya',
      meta: '@maya.bsky.social',
      initial: 'M',
      hasAvatar: true,
      messageHref: `/messages/${MAYA}`,
    });

    expect(view.outgoing[0]).toMatchObject({
      name: 'Pending One',
      sentLabel: 'dec 20',
      accepting: false,
      declined: false,
      canCancel: true,
      canDismiss: false,
    });
    expect(view.outgoing[1]).toMatchObject({
      did: 'did:plc:declined',
      declined: true,
      canCancel: false,
      canDismiss: true,
    });
    expect(view.outgoing[2]).toMatchObject({
      did: 'did:plc:accepting',
      accepting: true,
      declined: false,
      canCancel: false,
      canDismiss: false,
    });
  });

  it('maps open outgoing links without fabricating identity fields', () => {
    const view = buildProfileView({
      viewerDid: VIEWER,
      friends: emptyState({ outgoing: [invite({ did: '', id: 'open-link-1', requiresSecret: true, handle: undefined })] }),
    });
    if (view.kind !== 'ready') throw new Error('expected ready');
    expect(view.outgoing[0]).toMatchObject({
      did: '',
      id: 'open-link-1',
      name: 'Invite link',
      meta: 'sent',
      isOpenLink: true,
      canCancel: true,
    });
  });

  it('pluralises the mutual count and shows the empty card only with no circle rows', () => {
    const empty = buildProfileView({
      viewerDid: VIEWER,
      friends: emptyState(),
    });
    expect(empty.kind).toBe('ready');
    if (empty.kind === 'ready') {
      expect(empty.mutualCount).toBe(0);
      expect(empty.mutualLabel).toBe('0 mutuals');
      expect(empty.showEmpty).toBe(true);
    }

    const withInvite = buildProfileView({
      viewerDid: VIEWER,
      friends: emptyState({ incoming: [invite()] }),
    });
    expect(withInvite.kind).toBe('ready');
    if (withInvite.kind === 'ready') expect(withInvite.showEmpty).toBe(false);

    const two = buildProfileView({
      viewerDid: VIEWER,
      friends: emptyState({ friends: [friend(), friend({ did: THEO })] }),
    });
    expect(two.mutualLabel).toBe('2 mutuals');
  });

  it('returns the load-error branch with action error first and no rows', () => {
    const view = buildProfileView({
      viewerDid: VIEWER,
      friends: { friends: [friend()], incoming: [invite()], outgoing: [invite()] },
      actionError: ERROR_COPY.friendsActionFailed,
      loadError: ERROR_COPY.friendsLoadFailed,
    });
    expect(view.kind).toBe('load-error');
    expect(view.alerts).toEqual([
      ERROR_COPY.friendsActionFailed,
      ERROR_COPY.friendsLoadFailed,
    ]);
    expect(view.mutualLabel).toBe('1 mutual');
    expect('incoming' in view).toBe(false);
  });
});

describe('profile POST form parser', () => {
  it('keeps every friends intent and optional invite-id shape', () => {
    const inviteForm = new FormData();
    inviteForm.set('intent', 'invite');
    inviteForm.set('handle', 'friend.bsky.social');
    expect(parseProfilePostForm(inviteForm)).toEqual({
      ok: true,
      intent: 'invite',
      handle: 'friend.bsky.social',
    });

    const acceptForm = new FormData();
    acceptForm.set('intent', 'accept');
    acceptForm.set('did', MAYA);
    acceptForm.set('id', 'invite-1');
    expect(parseProfilePostForm(acceptForm)).toEqual({
      ok: true,
      intent: 'accept',
      did: MAYA,
      inviteId: 'invite-1',
    });

    const bareAccept = new FormData();
    bareAccept.set('intent', 'accept');
    bareAccept.set('did', MAYA);
    bareAccept.set('id', '');
    expect(parseProfilePostForm(bareAccept)).toEqual({
      ok: true,
      intent: 'accept',
      did: MAYA,
    });

    for (const intent of ['decline', 'cancel'] as const) {
      const form = new FormData();
      form.set('intent', intent);
      form.set('did', THEO);
      form.set('id', 'invite-9');
      expect(parseProfilePostForm(form)).toEqual({
        ok: true,
        intent,
        did: THEO,
        inviteId: 'invite-9',
      });

      const withoutId = new FormData();
      withoutId.set('intent', intent);
      withoutId.set('did', THEO);
      expect(parseProfilePostForm(withoutId)).toEqual({
        ok: true,
        intent,
        did: THEO,
      });
    }

    const unfriendForm = new FormData();
    unfriendForm.set('intent', 'unfriend');
    unfriendForm.set('did', MAYA);
    expect(parseProfilePostForm(unfriendForm)).toEqual({
      ok: true,
      intent: 'unfriend',
      did: MAYA,
    });
  });

  it('reports missing fields as empty strings and unknown intents as not ok', () => {
    const missing = new FormData();
    expect(parseProfilePostForm(missing)).toEqual({ ok: false, rawIntent: '' });

    const unknown = new FormData();
    unknown.set('intent', 'delete-everything');
    expect(parseProfilePostForm(unknown)).toEqual({
      ok: false,
      rawIntent: 'delete-everything',
    });

    const emptyInvite = new FormData();
    emptyInvite.set('intent', 'invite');
    expect(parseProfilePostForm(emptyInvite)).toEqual({
      ok: true,
      intent: 'invite',
      handle: '',
    });
  });
});
