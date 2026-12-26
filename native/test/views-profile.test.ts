import { describe, expect, it } from 'vitest';
import { DataLayerError } from '../src/data/errors';
import { InviteRpcError } from '../src/data/invites';
import type { FriendInfo, FriendsState } from '../src/data/friends';
import {
  PROFILE_ERROR_MESSAGES,
  PROFILE_COPY,
  classifyProfileActionError,
} from '../src/views/profile-errors';
import {
  buildProfileIdentity,
  friendPersonInput,
  profilePersonView,
} from '../src/views/profile-identity';
import {
  PROFILE_FRIENDS_COPY,
  beginUnfriend,
  cancelUnfriend,
  friendsListLoaded,
  initialFriendsListState,
  mutualCountLabel,
  requestUnfriend,
  unfriendFailed,
  unfriendSucceeded,
} from '../src/views/profile-friends';
import {
  ADD_FRIEND_COPY,
  addFriendFailed,
  addFriendInputChanged,
  addFriendSucceeded,
  initialAddFriendState,
  pendingAddFriendTarget,
  submitAddFriend,
  validateAddFriendTarget,
} from '../src/views/profile-add-friend';
import {
  initialProfileState,
  loadingProfileState,
  profileFriendsUpdated,
  profileLoadFailed,
  profileLoaded,
  profileRefreshing,
  profileShowEmpty,
  withProfileIdentity,
} from '../src/views/profile';

const NOW = '2026-12-25T12:00:00.000Z';
const NOW_MS = Date.parse(NOW);
const ALICE = 'did:plc:alice';
const BOB = 'did:plc:bobbybobbybobbybobby';
const CAROL = 'did:plc:carolcarolcarolcarol';

function friend(overrides: Partial<FriendInfo> & Pick<FriendInfo, 'did'>): FriendInfo {
  return { ...overrides };
}

function friends(overrides: Partial<FriendsState> = {}): FriendsState {
  return { friends: [], incoming: [], outgoing: [], ...overrides };
}

describe('profile identity and person helpers', () => {
  it('uses display name, then @handle, then short DID with initials and deterministic tone', () => {
    const full = buildProfileIdentity({
      did: BOB,
      displayName: 'Bob B',
      handle: 'bob.bsky.social',
      avatarCid: 'bafyavatar',
    });
    expect(full).toMatchObject({
      did: BOB,
      name: 'Bob B',
      handle: '@bob.bsky.social',
      meta: '@bob.bsky.social',
      initial: 'B',
      hasAvatar: true,
      avatarCid: 'bafyavatar',
    });
    expect(full.shortDid).toContain('…');
    expect(['rose', 'iris', 'foam']).toContain(full.tone);

    const handleOnly = buildProfileIdentity({ did: BOB, handle: 'bob.bsky.social' });
    expect(handleOnly.name).toBe('@bob.bsky.social');
    expect(handleOnly.meta).toBe('@bob.bsky.social');
    expect(handleOnly.hasAvatar).toBe(false);

    const fallback = buildProfileIdentity({ did: BOB });
    expect(fallback.name).toBe(fallback.shortDid);
    expect(fallback.meta).toBe(fallback.shortDid);
    expect(fallback.handle).toBeUndefined();
    expect(fallback.initial).toBe('D');
    expect(fallback.tone).toBe(full.tone);
  });

  it('trims blank labels and builds friend person inputs with avatar cid', () => {
    expect(
      profilePersonView({
        did: CAROL,
        displayName: '   ',
        handle: '  ',
        avatarCid: '',
      }),
    ).toMatchObject({ name: profilePersonView({ did: CAROL }).shortDid, hasAvatar: false });

    const input = friendPersonInput(
      friend({
        did: CAROL,
        displayName: 'Carol',
        handle: 'carol.test',
        avatar: { cid: 'cid-carol', mimeType: 'image/png', size: 10 },
      }),
    );
    expect(input).toEqual({
      did: CAROL,
      displayName: 'Carol',
      handle: 'carol.test',
      avatarCid: 'cid-carol',
    });
    expect(profilePersonView(input)).toMatchObject({
      name: 'Carol',
      handle: '@carol.test',
      avatarCid: 'cid-carol',
      hasAvatar: true,
    });
  });
});

describe('profile friends list view model', () => {
  it('pluralises the mutual count', () => {
    expect(mutualCountLabel(0)).toBe('0 mutuals');
    expect(mutualCountLabel(1)).toBe('1 mutual');
    expect(mutualCountLabel(2)).toBe('2 mutuals');
    expect(initialFriendsListState()).toMatchObject({
      rows: [],
      count: 0,
      countLabel: '0 mutuals',
      confirmUnfriendDid: null,
      pendingUnfriendDid: null,
    });
  });

  it('loads rows with names, handles, handles fallback and clears errors', () => {
    const loaded = friendsListLoaded(
      { ...initialFriendsListState(), error: 'old error', notice: 'old notice' },
      [
        friend({
          did: BOB,
          displayName: 'Bob',
          handle: 'bob.test',
          avatar: { cid: 'cid-bob', mimeType: 'image/png', size: 5 },
        }),
        friend({ did: CAROL, handle: 'carol.test' }),
      ],
    );
    expect(loaded.count).toBe(2);
    expect(loaded.countLabel).toBe('2 mutuals');
    expect(loaded.rows[0]).toMatchObject({
      did: BOB,
      name: 'Bob',
      handle: '@bob.test',
      meta: '@bob.test',
      avatarCid: 'cid-bob',
      hasAvatar: true,
      confirmingUnfriend: false,
      removing: false,
    });
    expect(loaded.rows[1]).toMatchObject({ did: CAROL, name: '@carol.test' });
    expect(loaded.error).toBeUndefined();
    expect(loaded.notice).toBe('old notice');
  });

  it('walks request -> cancel -> confirm with a pending lock and removes on success', () => {
    const loaded = friendsListLoaded(initialFriendsListState(), [
      friend({ did: BOB, displayName: 'Bob' }),
      friend({ did: CAROL, displayName: 'Carol' }),
    ]);

    const requested = requestUnfriend(loaded, BOB);
    expect(requested.confirmUnfriendDid).toBe(BOB);
    expect(requested.rows[0]!.confirmingUnfriend).toBe(true);
    expect(requested.rows[1]!.confirmingUnfriend).toBe(false);
    expect(requestUnfriend(requested, BOB)).toBe(requested);
    expect(requestUnfriend(loaded, 'did:plc:missing')).toBe(loaded);

    const cancelled = cancelUnfriend(requested);
    expect(cancelled.confirmUnfriendDid).toBeNull();
    expect(cancelled.rows[0]!.confirmingUnfriend).toBe(false);
    expect(cancelUnfriend(loaded)).toBe(loaded);

    const begun = beginUnfriend(requestUnfriend(cancelled, BOB));
    expect(begun).toMatchObject({ confirmUnfriendDid: null, pendingUnfriendDid: BOB });
    expect(begun.rows[0]).toMatchObject({ removing: true, confirmingUnfriend: false });
    expect(beginUnfriend(begun)).toBe(begun);
    expect(requestUnfriend(begun, CAROL)).toBe(begun);
    expect(cancelUnfriend(begun)).toBe(begun);
    expect(beginUnfriend(loaded)).toBe(loaded);

    const done = unfriendSucceeded(begun, BOB);
    expect(done.rows.map((row) => row.did)).toEqual([CAROL]);
    expect(done.count).toBe(1);
    expect(done.countLabel).toBe('1 mutual');
    expect(done.pendingUnfriendDid).toBeNull();
    expect(done.notice).toBe(PROFILE_FRIENDS_COPY.removedNotice);
  });

  it('keeps the pending lock when a refresh still lists the friend and drops vanished confirmations', () => {
    const loaded = friendsListLoaded(initialFriendsListState(), [
      friend({ did: BOB, displayName: 'Bob' }),
    ]);
    const begun = beginUnfriend(requestUnfriend(loaded, BOB));
    const stillListed = friendsListLoaded(begun, [friend({ did: BOB, displayName: 'Bob' })]);
    expect(stillListed.pendingUnfriendDid).toBe(BOB);
    expect(stillListed.rows[0]!.removing).toBe(true);

    const gone = friendsListLoaded(begun, [friend({ did: CAROL, displayName: 'Carol' })]);
    expect(gone.pendingUnfriendDid).toBeNull();
    expect(gone.rows[0]!.removing).toBe(false);

    const confirming = requestUnfriend(loaded, BOB);
    const confirmGone = friendsListLoaded(confirming, []);
    expect(confirmGone.confirmUnfriendDid).toBeNull();
  });

  it('clears the lock and classifies unfriend failures with fixed copy', () => {
    const begun = beginUnfriend(
      requestUnfriend(
        friendsListLoaded(initialFriendsListState(), [friend({ did: BOB, displayName: 'Bob' })]),
        BOB,
      ),
    );
    const failed = unfriendFailed(begun, new Error('raw error token=secret'), { online: false });
    expect(failed.pendingUnfriendDid).toBeNull();
    expect(failed.rows[0]!.removing).toBe(false);
    expect(failed.error).toBe(PROFILE_ERROR_MESSAGES.offline);
    expect(failed.notice).toBeUndefined();
    expect(JSON.stringify(failed)).not.toContain('secret');

    const rateLimited = unfriendFailed(begun, new InviteRpcError('RateLimited', 'x', { status: 429 }));
    expect(rateLimited.error).toBe(PROFILE_ERROR_MESSAGES.rate_limited);
  });
});

describe('profile add-friend view model', () => {
  it('validates handles and DIDs locally and rejects empty/self/invalid input', () => {
    expect(validateAddFriendTarget('')).toMatchObject({ ok: false, code: 'required' });
    expect(validateAddFriendTarget('   ')).toMatchObject({ ok: false, code: 'required' });
    expect(validateAddFriendTarget('not a handle')).toMatchObject({ ok: false, code: 'invalid' });
    expect(validateAddFriendTarget('did:plc:alice', ALICE)).toMatchObject({
      ok: false,
      code: 'self',
    });
    expect(validateAddFriendTarget('@bob.bsky.social')).toEqual({
      ok: true,
      target: 'bob.bsky.social',
    });
    expect(validateAddFriendTarget('  @Bob.Test  ')).toEqual({ ok: true, target: 'Bob.Test' });
    expect(validateAddFriendTarget(BOB, ALICE)).toEqual({ ok: true, target: BOB });
  });

  it('walks idle -> validation error -> pending lock -> success', () => {
    const initial = initialAddFriendState();
    expect(initial).toMatchObject({ status: 'idle', input: '', pending: false });

    const emptySubmit = submitAddFriend(initial, ALICE);
    expect(emptySubmit).toMatchObject({
      status: 'error',
      pending: false,
      error: ADD_FRIEND_COPY.required,
      validation: true,
    });

    const invalid = submitAddFriend(addFriendInputChanged(emptySubmit, 'bad handle'), ALICE);
    expect(invalid).toMatchObject({
      status: 'error',
      error: PROFILE_ERROR_MESSAGES.invalid_target,
      validation: true,
    });

    const self = submitAddFriend(addFriendInputChanged(invalid, '@did:plc:alice'), ALICE);
    expect(self).toMatchObject({ status: 'error', error: PROFILE_ERROR_MESSAGES.self });

    const typed = addFriendInputChanged(self, '@bob.bsky.social');
    expect(typed).toEqual({ status: 'idle', input: '@bob.bsky.social', pending: false });
    expect(addFriendInputChanged(typed, '@bob.bsky.social')).toBe(typed);

    const pending = submitAddFriend(typed, ALICE);
    expect(pending).toMatchObject({
      status: 'pending',
      input: '@bob.bsky.social',
      pending: true,
    });
    expect(pendingAddFriendTarget(pending)).toBe('bob.bsky.social');
    expect(submitAddFriend(pending, ALICE)).toBe(pending);
    expect(addFriendInputChanged(pending, 'changed')).toBe(pending);
    expect(pendingAddFriendTarget(typed)).toBeNull();

    const success = addFriendSucceeded(pending, { status: 'pending' });
    expect(success).toEqual({
      status: 'success',
      input: '',
      pending: false,
      success: ADD_FRIEND_COPY.successPending,
    });
    expect(addFriendSucceeded(typed)).toBe(typed);
    expect(addFriendSucceeded(pending, { status: 'already_mutual' })).toMatchObject({
      success: ADD_FRIEND_COPY.successMutual,
    });
  });

  it('maps invite failures to fixed copy without leaking raw error text', () => {
    const pending = submitAddFriend(
      addFriendInputChanged(initialAddFriendState(), 'bob.bsky.social'),
      ALICE,
    );
    const cases: Array<[unknown, string]> = [
      [new InviteRpcError('RateLimited', 'token=abc', { status: 429 }), PROFILE_ERROR_MESSAGES.rate_limited],
      [new InviteRpcError('Conflict', 'secret thing', { status: 409 }), PROFILE_ERROR_MESSAGES.invite_unavailable],
      [new Error('could not resolve that handle'), PROFILE_ERROR_MESSAGES.target_not_found],
      [new Error('enter a valid handle or DID'), PROFILE_ERROR_MESSAGES.invalid_target],
      [new Error('cannot invite yourself'), PROFILE_ERROR_MESSAGES.self],
      [new Error('invalid friend request'), PROFILE_ERROR_MESSAGES.invalid_target],
      [new DataLayerError('transient', 'NetworkError', 'boom'), PROFILE_ERROR_MESSAGES.unavailable],
      [new DataLayerError('scope-or-auth', 'Unauthorized', 'boom'), PROFILE_ERROR_MESSAGES.auth],
      [new Error('something raw with token=xyz'), PROFILE_ERROR_MESSAGES.unexpected],
    ];
    for (const [error, expected] of cases) {
      const failed = addFriendFailed(pending, error);
      expect(failed).toMatchObject({
        status: 'error',
        pending: false,
        input: 'bob.bsky.social',
        error: expected,
        validation: false,
      });
      expect(JSON.stringify(failed)).not.toMatch(/secret|token|abc|xyz/);
    }
    const offline = addFriendFailed(pending, new Error('anything'), { online: false });
    expect(offline).toMatchObject({ error: PROFILE_ERROR_MESSAGES.offline });
    const idle = initialAddFriendState();
    expect(addFriendFailed(idle, new Error('x'))).toBe(idle);
  });
});

describe('profile error classification', () => {
  it('classifies offline, rate limit, not found/conflict, auth and transient failures', () => {
    expect(classifyProfileActionError(new Error('rate limit exceeded offline ignored'), { online: false })).toEqual({
      code: 'offline',
      message: PROFILE_ERROR_MESSAGES.offline,
    });
    expect(classifyProfileActionError(new Error('rate limit exceeded'))).toEqual({
      code: 'rate_limited',
      message: PROFILE_ERROR_MESSAGES.rate_limited,
    });
    expect(classifyProfileActionError(new Error('invitation not found or already answered'))).toEqual({
      code: 'invite_unavailable',
      message: PROFILE_ERROR_MESSAGES.invite_unavailable,
    });
    expect(classifyProfileActionError({ error: 'NotFound', status: 404 })).toEqual({
      code: 'invite_unavailable',
      message: PROFILE_ERROR_MESSAGES.invite_unavailable,
    });
    expect(classifyProfileActionError({ error: 'Conflict', status: 409 })).toEqual({
      code: 'invite_unavailable',
      message: PROFILE_ERROR_MESSAGES.invite_unavailable,
    });
    expect(classifyProfileActionError({ error: 'AuthenticationRequired', status: 401 })).toEqual({
      code: 'auth',
      message: PROFILE_ERROR_MESSAGES.auth,
    });
    expect(classifyProfileActionError({ error: 'ServiceAuthError' })).toEqual({
      code: 'unavailable',
      message: PROFILE_ERROR_MESSAGES.unavailable,
    });
    expect(classifyProfileActionError(new Error('not a mutual'))).toEqual({
      code: 'not_mutual',
      message: PROFILE_ERROR_MESSAGES.not_mutual,
    });
  });
});

describe('profile hub state model', () => {
  it('starts loading with an identity fallback and explicit generatedAt', () => {
    const state = initialProfileState({ viewerDid: ALICE, now: NOW });
    expect(state).toMatchObject({
      status: 'loading',
      refreshing: false,
      viewerDid: ALICE,
      alerts: [],
      generatedAt: NOW_MS,
    });
    expect(state.identity.did).toBe(ALICE);
    expect(state.identity.name).toBe(state.identity.shortDid);
    expect(state.friends.rows).toEqual([]);
    expect(state.invites.incoming).toEqual([]);
    expect(state.settings.status).toBe('idle');
    expect(state.addFriend.status).toBe('idle');
    expect(profileShowEmpty(state)).toBe(true);
  });

  it('loads identity, friends and invites into ready and exposes the empty flag', () => {
    const loading = initialProfileState({ viewerDid: ALICE, now: NOW });
    const ready = profileLoaded(loading, {
      displayName: 'Alice A',
      handle: 'alice.test',
      avatarCid: 'cid-alice',
      friends: friends({
        friends: [friend({ did: BOB, displayName: 'Bob', handle: 'bob.test' })],
        incoming: [
          {
            did: CAROL,
            createdAt: NOW,
            id: 'inv-1',
            status: 'pending',
            expiresAt: new Date(NOW_MS + 3 * 60 * 60 * 1000).toISOString(),
            displayName: 'Carol',
          },
        ],
      }),
      now: NOW,
    });
    expect(ready.status).toBe('ready');
    expect(ready.error).toBeUndefined();
    expect(ready.alerts).toEqual([]);
    expect(ready.identity).toMatchObject({
      name: 'Alice A',
      handle: '@alice.test',
      avatarCid: 'cid-alice',
      hasAvatar: true,
    });
    expect(ready.friends.rows.map((row) => row.name)).toEqual(['Bob']);
    expect(ready.invites.incoming).toHaveLength(1);
    expect(ready.invites.incoming[0]).toMatchObject({
      key: 'inv-1',
      name: 'Carol',
      statusLabel: 'pending',
      timeLeft: { label: '3h', urgent: false, expired: false },
    });
    expect(profileShowEmpty(ready)).toBe(false);

    const emptyReady = profileLoaded(loading, { friends: friends(), now: NOW });
    expect(emptyReady.status).toBe('ready');
    expect(emptyReady.identity).toBe(loading.identity);
    expect(profileShowEmpty(emptyReady)).toBe(true);
  });

  it('classifies initial load failure, preserving identity, and refresh failure keeps data', () => {
    const loading = initialProfileState({
      viewerDid: ALICE,
      displayName: 'Alice',
      handle: 'alice.test',
      now: NOW,
    });
    const offline = profileLoadFailed(loading, new Error('raw secret'), {
      online: false,
      now: NOW,
    });
    expect(offline.status).toBe('error');
    expect(offline.error).toEqual({
      title: PROFILE_COPY.errorTitle,
      message: PROFILE_COPY.offlineBody,
    });
    expect(offline.identity.name).toBe('Alice');
    expect(JSON.stringify(offline)).not.toContain('secret');

    const online = profileLoadFailed(loading, new Error('boom'), { online: true, now: NOW });
    expect(online.error?.message).toBe(PROFILE_COPY.errorBody);

    const ready = profileLoaded(loading, { friends: friends(), now: NOW });
    const refreshing = profileRefreshing(ready, true);
    expect(refreshing.refreshing).toBe(true);
    const failed = profileLoadFailed(refreshing, new Error('boom'), { online: true, now: NOW });
    expect(failed.status).toBe('ready');
    expect(failed.refreshing).toBe(false);
    expect(failed.alerts).toEqual([PROFILE_COPY.refreshError]);
    const again = profileLoadFailed(failed, new Error('boom'), { online: true, now: NOW });
    expect(again.alerts).toEqual([PROFILE_COPY.refreshError]);
  });

  it('retry resets circle lists, keeps identity/add-friend/settings, and friends refresh preserves them', () => {
    const base = initialProfileState({ viewerDid: ALICE, handle: 'alice.test', now: NOW });
    const edited = {
      ...base,
      addFriend: { status: 'idle' as const, input: 'bob.test', pending: false as const },
      settings: { status: 'confirm' as const },
    };
    const failed = profileLoadFailed(edited, { error: 'NetworkError' }, { online: true, now: NOW });
    const retried = loadingProfileState(failed, NOW);
    expect(retried.status).toBe('loading');
    expect(retried.friends.rows).toEqual([]);
    expect(retried.invites.incoming).toEqual([]);
    expect(retried.addFriend.input).toBe('bob.test');
    expect(retried.settings.status).toBe('confirm');
    expect(retried.identity.handle).toBe('@alice.test');

    const ready = profileLoaded(retried, {
      friends: friends({ friends: [friend({ did: BOB })] }),
      now: NOW,
    });
    const updated = profileFriendsUpdated(
      { ...ready, addFriend: { status: 'idle', input: 'typed', pending: false } },
      friends({ outgoing: [{ did: CAROL, createdAt: NOW, id: 'o1', status: 'pending' }] }),
      NOW,
    );
    expect(updated.status).toBe('ready');
    expect(updated.friends.rows).toEqual([]);
    expect(updated.invites.outgoing).toHaveLength(1);
    expect(updated.addFriend.input).toBe('typed');

    const identified = withProfileIdentity(updated, { displayName: 'Alice A' });
    expect(identified.identity.name).toBe('Alice A');
    expect(withProfileIdentity(updated, {})).toBe(updated);
  });
});
