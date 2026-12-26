import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OAuthSession } from '@atproto/oauth-client';
import type { AppSession } from '../src/data/session';
import type { FriendInfo, FriendInviteInfo, FriendsState } from '../src/data/friends';
import { InviteRpcError } from '../src/data/invites';
import {
  initialProfileState,
  profileLoaded,
  type ProfileHubState,
} from '../src/views/profile';
import {
  beginInviteAction,
  inviteActionFailed,
  inviteActionSucceeded,
  invitesLoaded,
} from '../src/views/profile-invites';
import { PROFILE_ERROR_MESSAGES } from '../src/views/profile-errors';
import {
  beginSignOut,
  requestSignOut,
  signOutFailed,
} from '../src/views/profile-settings';
import {
  beginUnfriend,
  requestUnfriend,
  unfriendFailed,
  unfriendSucceeded,
} from '../src/views/profile-friends';
import {
  mountProfileScreen,
  type ProfileScreenHandle,
  type ProfileScreenOptions,
} from '../src/screens/profile-screen';
import { PhotoUrlStore } from '../src/screens/photo-urls';
import { AppController, type AppAuth } from '../src/screens/app';
import type { ProfileFriendsService, StoryRuntime } from '../src/screens/story-runtime';
import { createStoryRuntime } from '../src/screens/story-runtime';
import {
  FakeElement,
  asHtml,
  fire,
  installFakeDom,
  type FakeDomHandle,
} from './fake-dom';

const NOW = '2026-12-25T12:00:00.000Z';
const NOW_MS = Date.parse(NOW);
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const ALICE = 'did:plc:alicealicealicealice';
const BOB = 'did:plc:bobbobbobbobbobbobbob';
const CAROL = 'did:plc:carolcarolcarolcarol';
const DAVE = 'did:plc:davedavedavedavedave';

function at(offsetMs: number): string {
  return new Date(NOW_MS + offsetMs).toISOString();
}

function friend(overrides: Partial<FriendInfo> & Pick<FriendInfo, 'did'>): FriendInfo {
  return { ...overrides };
}

function incomingInvite(overrides: Partial<FriendInviteInfo> = {}): FriendInviteInfo {
  return {
    did: CAROL,
    createdAt: at(-2 * HOUR),
    id: 'inv-1',
    status: 'pending',
    expiresAt: at(3 * DAY),
    displayName: 'Carol',
    handle: 'carol.test',
    ...overrides,
  };
}

function outgoingInvite(overrides: Partial<FriendInviteInfo> = {}): FriendInviteInfo {
  return {
    did: DAVE,
    createdAt: at(-HOUR),
    id: 'out-1',
    status: 'pending',
    expiresAt: at(5 * DAY),
    displayName: 'Dave',
    handle: 'dave.test',
    ...overrides,
  };
}

function friendsState(overrides: Partial<FriendsState> = {}): FriendsState {
  return { friends: [], incoming: [], outgoing: [], ...overrides };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/* ------------------------------------------------------------------ */
/* Profile screen (DOM)                                                */
/* ------------------------------------------------------------------ */

describe('profile screen DOM', () => {
  let dom: FakeDomHandle;
  let root: FakeElement;
  let handle: ProfileScreenHandle;
  let options: ProfileScreenOptions;
  let store: PhotoUrlStore;
  let revoked: string[];

  beforeEach(() => {
    dom = installFakeDom();
    root = dom.document.createElement('div');
    dom.document.body.append(root);
    let urlSeq = 0;
    revoked = [];
    store = new PhotoUrlStore({
      load: async () => ({ bytes: new Uint8Array([1, 2, 3]), mimeType: 'image/png' }),
      createObjectUrl: () => {
        urlSeq += 1;
        return `blob:${urlSeq}`;
      },
      revokeObjectUrl: (url) => revoked.push(url),
    });
    options = {
      avatars: store,
      onRetry: vi.fn(),
      onAddFriendInput: vi.fn(),
      onSubmitAddFriend: vi.fn(),
      onAcceptInvite: vi.fn(),
      onDeclineInvite: vi.fn(),
      onCancelInvite: vi.fn(),
      onRequestUnfriend: vi.fn(),
      onConfirmUnfriend: vi.fn(),
      onCancelUnfriend: vi.fn(),
      onRequestSignOut: vi.fn(),
      onConfirmSignOut: vi.fn(),
      onCancelSignOut: vi.fn(),
    };
    handle = mountProfileScreen(options);
    root.append(handle.element as unknown as FakeElement);
  });

  afterEach(() => {
    handle.destroy();
    store.dispose();
    dom.restore();
  });

  function readyState(overrides: Partial<FriendsState> = {}): ProfileHubState {
    const base = initialProfileState({ viewerDid: ALICE, now: NOW });
    return profileLoaded(base, {
      displayName: 'Alice A',
      handle: 'alice.test',
      avatarCid: undefined,
      friends: friendsState({
        friends: [
          friend({ did: BOB, displayName: 'Bob', handle: 'bob.test' }),
          friend({
            did: CAROL,
            handle: 'carol.test',
            avatar: { cid: 'cid-carol', mimeType: 'image/png', size: 3 },
          }),
        ],
        incoming: [incomingInvite()],
        outgoing: [outgoingInvite()],
        ...overrides,
      }),
      now: NOW,
    });
  }

  it('renders the identity header, groups, rows and default sign-out control', () => {
    handle.update(readyState());
    const el = (selector: string): FakeElement => {
      const found = root.querySelector(selector);
      expect(found, selector).not.toBeNull();
      return found!;
    };
    expect(el('.profile-name').textContent).toBe('Alice A');
    expect(el('.profile-handle').textContent).toBe('@alice.test');
    expect(el('.profile-did').textContent).toBe(el('.profile-did').textContent.trim());
    expect(el('.profile-did').getAttribute('title')).toBe(ALICE);
    expect(el('.profile-count').textContent).toBe('2 mutuals');
    expect(el('.profile-state').hidden).toBe(true);
    expect(el('.profile-empty-card').hidden).toBe(true);

    const friendRows = root.querySelectorAll('.profile-friend-row');
    expect(friendRows).toHaveLength(2);
    expect(friendRows[0]!.querySelector('.person-name')?.textContent).toBe('Bob');
    expect(friendRows[0]!.querySelector('.person-handle')?.textContent).toBe('@bob.test');
    expect(friendRows[0]!.querySelector('.person-handle')?.getAttribute('title')).toBe(BOB);
    expect(friendRows[1]!.querySelector('.person-name')?.textContent).toBe('@carol.test');

    const inviteRows = root.querySelectorAll('.profile-invite-row');
    expect(inviteRows).toHaveLength(2);
    const incomingRow = inviteRows[0]!;
    expect(incomingRow.getAttribute('data-did')).toBe(CAROL);
    expect(incomingRow.getAttribute('data-invite-key')).toBe('inv-1');
    expect(incomingRow.querySelector('.person-name')?.textContent).toBe('Carol');
    expect(incomingRow.textContent).toContain('invited dec 25');
    expect(incomingRow.textContent).toContain('pending');
    expect(incomingRow.textContent).toContain('expires in 3d');
    expect(incomingRow.querySelector('[data-action="accept"]')?.textContent).toBe('accept');
    expect(incomingRow.querySelector('[data-action="decline"]')?.textContent).toBe('decline');
    const outgoingRow = inviteRows[1]!;
    expect(outgoingRow.getAttribute('data-did')).toBe(DAVE);
    expect(outgoingRow.textContent).toContain('sent dec 25');
    expect(outgoingRow.textContent).toContain('awaiting');
    expect(outgoingRow.querySelector('[data-action="cancel-invite"]')?.textContent).toBe('cancel');
    expect(el('[data-action="signout-request"]').textContent).toBe('Sign out');
  });

  it('shows loading and error states with retry while keeping Settings reachable', () => {
    handle.update(initialProfileState({ viewerDid: ALICE, now: NOW }));
    expect(root.querySelector('.profile-state')!.hidden).toBe(false);
    expect(root.querySelector('.profile-state')!.textContent).toContain('loading your circle…');
    expect(root.querySelector('[data-action="retry-profile"]')!.hidden).toBe(true);
    expect(root.querySelector('.profile-friends-list')!.parentElement!.hidden).toBe(true);
    expect(root.querySelector('.profile-invite-input')!.disabled).toBe(true);
    expect(root.querySelector('[data-action="signout-request"]')).not.toBeNull();

    const failed = {
      ...initialProfileState({ viewerDid: ALICE, now: NOW }),
      status: 'error' as const,
      error: { title: "couldn't load your circle", message: 'check your connection and try again.' },
    };
    handle.update(failed);
    expect(root.querySelector('.state-title')!.textContent).toBe(
      "couldn't load your circle",
    );
    expect(root.querySelector('.state-body')!.textContent).toBe('check your connection and try again.');
    const retry = root.querySelector('[data-action="retry-profile"]') as FakeElement;
    expect(retry.hidden).toBe(false);
    fire(retry, 'click');
    expect(options.onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows the calm empty card only when there are no mutuals or invites and focuses the invite field', () => {
    const base = initialProfileState({ viewerDid: ALICE, now: NOW });
    handle.update(profileLoaded(base, { friends: friendsState(), now: NOW }));
    const empty = root.querySelector('.profile-empty-card')!;
    expect(empty.hidden).toBe(false);
    expect(empty.textContent).toContain('no mutuals yet');
    expect(root.querySelector('.profile-friends-list')!.parentElement!.hidden).toBe(true);
    fire(root.querySelector('[data-action="focus-invite"]') as FakeElement, 'click');
    expect(dom.document.activeElement).toBe(root.querySelector('.profile-invite-input'));

    handle.update(readyState({ friends: [], incoming: [incomingInvite()] }));
    expect(root.querySelector('.profile-empty-card')!.hidden).toBe(true);
  });

  it('edits the invite input, submits, and reflects pending/error/success feedback', () => {
    handle.update(readyState());
    const input = root.querySelector('.profile-invite-input') as FakeElement;
    input.value = '@carol.test';
    fire(input, 'input');
    expect(options.onAddFriendInput).toHaveBeenCalledWith('@carol.test');
    const form = root.querySelector('.profile-invite-form') as FakeElement;
    fire(form, 'submit');
    expect(options.onSubmitAddFriend).toHaveBeenCalledTimes(1);

    const base = readyState();
    handle.update({
      ...base,
      addFriend: { status: 'pending', input: '@carol.test', pending: true },
    });
    expect(input.disabled).toBe(true);
    expect(root.querySelector('.invite-submit')!.disabled).toBe(true);
    expect(root.querySelector('.invite-submit')!.textContent).toBe('sending…');
    expect(root.querySelector('.profile-invite-feedback')!.hidden).toBe(true);
    fire(form, 'submit');
    expect(options.onSubmitAddFriend).toHaveBeenCalledTimes(1);

    handle.update({
      ...base,
      addFriend: {
        status: 'error',
        input: '@carol.test',
        pending: false,
        error: PROFILE_ERROR_MESSAGES.rate_limited,
        validation: false,
      },
    });
    const feedback = root.querySelector('.profile-invite-feedback')!;
    expect(feedback.hidden).toBe(false);
    expect(feedback.className).toContain('alert');
    expect(feedback.getAttribute('role')).toBe('alert');
    expect(feedback.textContent).toBe(PROFILE_ERROR_MESSAGES.rate_limited);
    expect(input.value).toBe('@carol.test');
    expect(input.disabled).toBe(false);

    handle.update({
      ...base,
      addFriend: { status: 'success', input: '', pending: false, success: 'invite sent.' },
    });
    expect(root.querySelector('.profile-invite-feedback')!.textContent).toBe('invite sent.');
    expect(input.value).toBe('');
  });

  it('fires invite actions and renders the pending lock labels/disabled buttons', () => {
    const ready = readyState();
    handle.update(ready);
    fire(root.querySelector('[data-invite-key="inv-1"] [data-action="accept"]') as FakeElement, 'click');
    expect(options.onAcceptInvite).toHaveBeenCalledWith('inv-1');
    fire(root.querySelector('[data-invite-key="inv-1"] [data-action="decline"]') as FakeElement, 'click');
    expect(options.onDeclineInvite).toHaveBeenCalledWith('inv-1');
    fire(root.querySelector('[data-invite-key="out-1"] [data-action="cancel-invite"]') as FakeElement, 'click');
    expect(options.onCancelInvite).toHaveBeenCalledWith('out-1');

    const accepting = invitesLoaded(
      beginInviteAction(ready.invites, 'inv-1', 'accept'),
      friendsState({ incoming: [incomingInvite()], outgoing: [outgoingInvite()] }),
      NOW,
    );
    handle.update({ ...ready, invites: accepting });
    const accept = root.querySelector('[data-invite-key="inv-1"] [data-action="accept"]') as FakeElement;
    const decline = root.querySelector('[data-invite-key="inv-1"] [data-action="decline"]') as FakeElement;
    expect(accept.textContent).toBe('accepting…');
    expect(accept.disabled).toBe(true);
    expect(decline.disabled).toBe(true);
    expect((root.querySelector('[data-invite-key="out-1"] [data-action="cancel-invite"]') as FakeElement).disabled).toBe(true);
    fire(accept, 'click');
    expect(options.onAcceptInvite).toHaveBeenCalledTimes(1);

    const failed = inviteActionFailed(accepting, new InviteRpcError('NotFound', 'gone', { status: 404 }));
    handle.update({ ...ready, invites: failed });
    expect(root.querySelector('.profile-alerts')!.textContent).toContain('that invitation is no longer available.');
    expect((root.querySelector('[data-invite-key="inv-1"] [data-action="accept"]') as FakeElement).disabled).toBe(false);
    const declined = inviteActionSucceeded(accepting, { action: 'decline', key: 'inv-1' });
    handle.update({ ...ready, invites: declined });
    expect(root.textContent).toContain('invitation declined.');
    expect(root.querySelector('[data-invite-key="inv-1"]')).toBeNull();
  });

  it('shows the unfriend confirmation, pending removal and result notices', () => {
    const ready = readyState();
    handle.update(ready);
    fire(root.querySelector('[data-did="' + BOB + '"] [data-action="request-unfriend"]') as FakeElement, 'click');
    expect(options.onRequestUnfriend).toHaveBeenCalledWith(BOB);

    const confirming = { ...ready, friends: requestUnfriend(ready.friends, BOB) };
    handle.update(confirming);
    const bobRow = root.querySelector(`.profile-friend-row[data-did="${BOB}"]`)!;
    expect(bobRow.textContent).toContain('Remove from your circle?');
    expect(bobRow.querySelector('[data-action="request-unfriend"]')).toBeNull();
    fire(bobRow.querySelector('[data-action="confirm-unfriend"]') as FakeElement, 'click');
    expect(options.onConfirmUnfriend).toHaveBeenCalledTimes(1);
    fire(bobRow.querySelector('[data-action="cancel-unfriend"]') as FakeElement, 'click');
    expect(options.onCancelUnfriend).toHaveBeenCalledTimes(1);

    const removing = {
      ...ready,
      friends: beginUnfriend(confirming.friends),
    };
    handle.update(removing);
    const removingRow = root.querySelector(`.profile-friend-row[data-did="${BOB}"]`)!;
    expect(removingRow.textContent).toContain('removing…');
    expect(removingRow.querySelector('button')).toBeNull();

    const removed = {
      ...ready,
      friends: unfriendSucceeded(removing.friends, BOB),
    };
    handle.update(removed);
    expect(root.querySelector(`.profile-friend-row[data-did="${BOB}"]`)).toBeNull();
    expect(root.textContent).toContain('removed from your circle.');

    const failed = {
      ...ready,
      friends: unfriendFailed(removing.friends, new Error('not a mutual')),
    };
    handle.update(failed);
    expect(root.querySelector(`.profile-friend-row[data-did="${BOB}"]`)).not.toBeNull();
    expect(root.querySelector('.profile-friends-error')!.textContent).toBe(
      PROFILE_ERROR_MESSAGES.not_mutual,
    );

    const capped = {
      ...ready,
      friends: {
        ...ready.friends,
        rows: [
          {
            ...ready.friends.rows[0]!,
            did: DAVE,
            name: 'Dave',
            confirmingUnfriend: false,
            removing: false,
          },
        ],
        count: 1,
        countLabel: '1 mutual',
      },
    };
    handle.update(capped);
    expect(root.querySelector('.profile-count')!.textContent).toBe('1 mutual');
  });

  it('walks Settings sign-out through confirm, pending and error controls', () => {
    const ready = readyState();
    handle.update(ready);
    fire(root.querySelector('[data-action="signout-request"]') as FakeElement, 'click');
    expect(options.onRequestSignOut).toHaveBeenCalledTimes(1);

    handle.update({ ...ready, settings: requestSignOut(ready.settings) });
    expect(root.textContent).toContain('Sign out on this device?');
    fire(root.querySelector('[data-action="signout-confirm"]') as FakeElement, 'click');
    expect(options.onConfirmSignOut).toHaveBeenCalledTimes(1);
    fire(root.querySelector('[data-action="signout-cancel"]') as FakeElement, 'click');
    expect(options.onCancelSignOut).toHaveBeenCalledTimes(1);

    const pending = beginSignOut(requestSignOut(ready.settings));
    handle.update({ ...ready, settings: pending });
    const pendingButton = root.querySelector('[data-action="signout-pending"]') as FakeElement;
    expect(pendingButton.disabled).toBe(true);
    expect(pendingButton.textContent).toBe('signing out…');
    expect(pendingButton.getAttribute('aria-busy')).toBe('true');

    const failed = signOutFailed(pending, new Error('raw secret'));
    handle.update({ ...ready, settings: failed });
    expect(root.textContent).toContain("couldn't sign you out. try again.");
    expect(root.textContent).not.toContain('raw secret');
    fire(root.querySelector('[data-action="signout-confirm"]') as FakeElement, 'click');
    expect(options.onConfirmSignOut).toHaveBeenCalledTimes(2);
  });

  it('attaches avatar object URLs and revokes them on destroy', async () => {
    const ready = readyState();
    handle.update(ready);
    await vi.waitFor(() => {
      const img = root.querySelector(
        `.profile-friend-row[data-did="${CAROL}"] .avatar-img`,
      ) as FakeElement;
      expect(img.hidden).toBe(false);
      expect(img.src).toBe('blob:1');
      expect(img.parentElement?.dataset.photoState).toBe('ready');
    });
    const bobRow = root.querySelector(`.profile-friend-row[data-did="${BOB}"]`)!;
    expect((bobRow.querySelector('img') as FakeElement).hidden).toBe(true);
    handle.destroy();
    store.dispose();
    expect(revoked).toEqual(['blob:1']);
    expect(store.size).toBe(0);
  });
});

/* ------------------------------------------------------------------ */
/* AppController wiring with fake runtime/friends                      */
/* ------------------------------------------------------------------ */

interface World {
  friends: FriendInfo[];
  incoming: FriendInviteInfo[];
  outgoing: FriendInviteInfo[];
  calls: string[];
}

function makeWorld(): World {
  return {
    friends: [friend({ did: BOB, displayName: 'Bob', handle: 'bob.test' })],
    incoming: [incomingInvite()],
    outgoing: [outgoingInvite()],
    calls: [],
  };
}

function makeFriendsService(world: World): ProfileFriendsService & {
  getFriendsState: ReturnType<typeof vi.fn>;
  inviteFriend: ReturnType<typeof vi.fn>;
  acceptInvite: ReturnType<typeof vi.fn>;
  declineInvite: ReturnType<typeof vi.fn>;
  cancelInvite: ReturnType<typeof vi.fn>;
  unfriend: ReturnType<typeof vi.fn>;
  reconcileOwnFriendChanges: ReturnType<typeof vi.fn>;
} {
  return {
    getFriendsState: vi.fn(async (viewerDid: string) => {
      world.calls.push(`get:${viewerDid}`);
      return {
        friends: world.friends.map((entry) => ({ ...entry })),
        incoming: world.incoming.map((entry) => ({ ...entry })),
        outgoing: world.outgoing.map((entry) => ({ ...entry })),
      };
    }),
    inviteFriend: vi.fn(async (_viewerDid: string, handleOrDid: string) => {
      world.calls.push(`invite:${handleOrDid}`);
      world.outgoing.push({
        did: CAROL,
        createdAt: NOW,
        id: `out-${world.outgoing.length + 1}`,
        status: 'pending',
        expiresAt: at(5 * DAY),
        displayName: 'New Friend',
      });
      return { status: 'pending' as const, did: CAROL };
    }),
    acceptInvite: vi.fn(async (viewerDid: string, inviterDid: string, options?: { inviteId?: string }) => {
      world.calls.push(`accept:${viewerDid}:${inviterDid}:${options?.inviteId ?? ''}`);
      world.incoming = world.incoming.filter((invite) => invite.did !== inviterDid);
      if (!world.friends.some((entry) => entry.did === inviterDid)) {
        world.friends.push(friend({ did: inviterDid, displayName: 'Carol', handle: 'carol.test' }));
      }
    }),
    declineInvite: vi.fn(async (_viewerDid: string, inviterDid: string, inviteId?: string) => {
      world.calls.push(`decline:${inviterDid}:${inviteId ?? ''}`);
      world.incoming = world.incoming.filter((invite) => invite.did !== inviterDid);
    }),
    cancelInvite: vi.fn(async (_viewerDid: string, inviteeDid: string, inviteId?: string) => {
      world.calls.push(`cancel:${inviteeDid}:${inviteId ?? ''}`);
      world.outgoing = world.outgoing.filter((invite) => invite.did !== inviteeDid);
    }),
    unfriend: vi.fn(async (_viewerDid: string, friendDid: string) => {
      world.calls.push(`unfriend:${friendDid}`);
      world.friends = world.friends.filter((entry) => entry.did !== friendDid);
    }),
    reconcileOwnFriendChanges: vi.fn(async (viewerDid: string) => {
      world.calls.push(`reconcile:${viewerDid}`);
    }),
    clearMutualCache: vi.fn(),
  };
}

function makeRuntime(world: World, friendsService = makeFriendsService(world)) {
  let identityCalls: string[] = [];
  const runtime = {
    session: { did: ALICE } as AppSession,
    viewerDid: ALICE,
    credentials: { toSpaceCredentialProvider: () => ({}) as never, clear: vi.fn() },
    spaces: {} as never,
    identity: {
      resolveDidDocument: vi.fn(async (did: string) => {
        identityCalls.push(`doc:${did}`);
        return { handle: 'alice.test', pdsUrl: null };
      }),
      getPublicProfile: vi.fn(async (did: string) => {
        identityCalls.push(`profile:${did}`);
        return { displayName: 'Alice A', avatarCid: null, handle: 'alice.test' };
      }),
    },
    friends: {
      readOwnHalf: vi.fn(async () => ({ roster: [], members: [] })),
      verifyMutual: vi.fn(async () => ({ mutual: false })),
    },
    friendsService,
    data: {
      loadFeed: vi.fn(async () => ({ own: [], mutuals: [], errors: [] })),
      loadStoryPhoto: vi.fn(async () => ({ bytes: new Uint8Array([1]), mimeType: 'image/png' })),
      loadAvatar: vi.fn(async () => null),
    },
    dispose: vi.fn(),
  };
  return { runtime: runtime as unknown as StoryRuntime, friendsService, identityCalls };
}

interface Harness {
  dom: FakeDomHandle;
  root: FakeElement;
  controller: AppController;
  world: World;
  runtime: StoryRuntime;
  friendsService: ReturnType<typeof makeFriendsService>;
  auth: AppAuth & { signOut: ReturnType<typeof vi.fn> };
  closeBrowser: ReturnType<typeof vi.fn>;
  setOffline(value: boolean): void;
}

async function setupController(
  options: { world?: World; signOutImpl?: () => Promise<{ revoked: boolean }> } = {},
): Promise<Harness> {
  const dom = installFakeDom();
  const root = dom.document.createElement('div');
  root.id = 'app';
  dom.document.body.append(root);
  const world = options.world ?? makeWorld();
  const { runtime, friendsService } = makeRuntime(world);
  const auth = {
    startSignIn: vi.fn(async () => 'https://example.test/auth'),
    handleCallback: vi.fn(async () => ({}) as OAuthSession),
    restoreSession: vi.fn(async () => ({ did: ALICE, fetchHandler: async () => new Response('{}') }) as unknown as OAuthSession),
    signOut: vi.fn(options.signOutImpl ?? (async () => ({ revoked: true }))),
  } as AppAuth & { signOut: ReturnType<typeof vi.fn> };
  let offline = false;
  const closeBrowser = vi.fn(async () => {});
  const controller = new AppController({
    root: asHtml(root),
    auth,
    createRuntime: () => runtime,
    openBrowser: vi.fn(async () => {}),
    closeBrowser,
    now: () => NOW_MS,
    isOffline: () => offline,
    createSession: () => ({
      did: ALICE,
      oauthSession: { did: ALICE, fetchHandler: async () => new Response('{}') },
      client: {},
      agent: {},
      fetch: async () => new Response('{}'),
    }) as unknown as AppSession,
  });
  await controller.start();
  // Let the initial feed load settle and render the rail.
  await vi.waitFor(() => expect(root.querySelector('.app-shell')).not.toBeNull());
  return {
    dom,
    root,
    controller,
    world,
    runtime,
    friendsService,
    auth,
    closeBrowser,
    setOffline(value: boolean) {
      offline = value;
    },
  };
}

async function openProfile(h: Harness): Promise<void> {
  const button = h.root.querySelector('button[aria-label="Your profile"]') as FakeElement;
  expect(button).not.toBeNull();
  fire(button, 'click');
  await vi.waitFor(() => expect(h.root.querySelector('.profile-screen')).not.toBeNull());
  await vi.waitFor(() => expect(h.root.querySelector('.profile-name')?.textContent).toBe('Alice A'));
}

function cleanupHarness(h: Harness | null): void {
  if (!h) return;
  h.dom.restore();
}

describe('app controller profile wiring', () => {
  let active: Harness | null = null;

  afterEach(() => {
    cleanupHarness(active);
    active = null;
  });

  it('opens the profile hub from the top-bar button, loads data, reconciles, and returns to rail', async () => {
    const h = await setupController();
    active = h;
    const shell = h.root.querySelector('.app-shell')!;
    expect(shell.getAttribute('data-view')).toBe('rail');
    const profileButton = h.root.querySelector('button[aria-label="Your profile"]') as FakeElement;
    expect(profileButton.hasAttribute('aria-current')).toBe(false);

    await openProfile(h);
    expect(shell.getAttribute('data-view')).toBe('profile');
    expect(profileButton.getAttribute('aria-current')).toBe('page');
    expect(profileButton.classList.contains('is-active')).toBe(true);
    const dock = h.root.querySelector('.dock-item') as FakeElement;
    expect(dock.classList.contains('is-active')).toBe(false);
    expect(dock.hasAttribute('aria-current')).toBe(false);
    expect(dock.textContent).toBe('stories');

    expect(h.friendsService.reconcileOwnFriendChanges).toHaveBeenCalledWith(ALICE);
    expect(h.friendsService.getFriendsState).toHaveBeenCalledWith(ALICE);
    expect(h.runtime.identity.resolveDidDocument).toHaveBeenCalledWith(ALICE);
    expect(h.runtime.identity.getPublicProfile).toHaveBeenCalledWith(ALICE);
    expect(h.root.querySelector('.profile-handle')!.textContent).toBe('@alice.test');
    expect(h.root.querySelector('.profile-did')!.getAttribute('title')).toBe(ALICE);
    expect(h.root.querySelectorAll('.profile-friend-row')).toHaveLength(1);
    expect(h.root.querySelectorAll('.profile-invite-row')).toHaveLength(2);

    // Android back returns to the rail with the stories dock active again.
    expect(h.controller.goBack()).toBe(true);
    expect(h.root.querySelector('.profile-screen')).toBeNull();
    expect(shell.getAttribute('data-view')).toBe('rail');
    expect(h.root.querySelector('.rail-screen')).not.toBeNull();
    expect(dock.classList.contains('is-active')).toBe(true);
    expect(dock.getAttribute('aria-current')).toBe('page');
    expect(profileButton.hasAttribute('aria-current')).toBe(false);
    expect(h.controller.goBack()).toBe(false);

    // Dock stories item returns to the rail from the profile hub.
    await openProfile(h);
    fire(dock, 'click');
    expect(h.root.querySelector('.profile-screen')).toBeNull();
    expect(shell.getAttribute('data-view')).toBe('rail');

    // Wordmark also returns to the rail.
    await openProfile(h);
    fire(h.root.querySelector('button[aria-label="chatmo stories"]') as FakeElement, 'click');
    expect(h.root.querySelector('.profile-screen')).toBeNull();
    expect(shell.getAttribute('data-view')).toBe('rail');
  });

  it('validates add-friend input, locks while pending, succeeds and refreshes', async () => {
    const h = await setupController();
    active = h;
    await openProfile(h);
    const input = h.root.querySelector('.profile-invite-input') as FakeElement;
    const form = h.root.querySelector('.profile-invite-form') as FakeElement;
    const submit = h.root.querySelector('.invite-submit') as FakeElement;
    const getCalls = (): number => h.friendsService.getFriendsState.mock.calls.length;

    // Invalid handle fails locally without calling the service.
    input.value = 'not a handle';
    fire(input, 'input');
    fire(form, 'submit');
    expect(h.friendsService.inviteFriend).not.toHaveBeenCalled();
    expect(h.root.querySelector('.profile-invite-feedback')!.textContent).toBe(
      PROFILE_ERROR_MESSAGES.invalid_target,
    );
    expect(h.root.querySelector('.profile-invite-feedback')!.getAttribute('role')).toBe('alert');

    // Valid input locks the field and sends once.
    const pending = deferred<{ status: 'pending'; did: string }>();
    h.friendsService.inviteFriend.mockImplementationOnce(() => pending.promise);
    input.value = '@carol.test';
    fire(input, 'input');
    fire(form, 'submit');
    expect(h.friendsService.inviteFriend).toHaveBeenCalledWith(ALICE, 'carol.test');
    expect(input.disabled).toBe(true);
    expect(submit.disabled).toBe(true);
    expect(submit.textContent).toBe('sending…');
    fire(form, 'submit');
    expect(h.friendsService.inviteFriend).toHaveBeenCalledTimes(1);
    const callsBefore = getCalls();
    pending.resolve({ status: 'pending', did: CAROL });
    await vi.waitFor(() =>
      expect(h.root.querySelector('.profile-invite-feedback')!.textContent).toBe('invite sent.'),
    );
    expect(input.disabled).toBe(false);
    expect(input.value).toBe('');
    await vi.waitFor(() => expect(getCalls()).toBeGreaterThan(callsBefore));

    // Service failure maps to fixed copy without raw error text.
    h.friendsService.inviteFriend.mockRejectedValueOnce(
      new InviteRpcError('RateLimited', 'token=secret', { status: 429 }),
    );
    input.value = 'erin.test';
    fire(input, 'input');
    fire(form, 'submit');
    await vi.waitFor(() =>
      expect(h.root.querySelector('.profile-invite-feedback')!.textContent).toBe(
        PROFILE_ERROR_MESSAGES.rate_limited,
      ),
    );
    expect(h.root.textContent).not.toContain('secret');
    expect(input.value).toBe('erin.test');
  });

  it('accepts and declines incoming invites with a pending lock and refresh', async () => {
    const h = await setupController();
    active = h;
    await openProfile(h);
    const acceptButton = h.root.querySelector('[data-invite-key="inv-1"] [data-action="accept"]') as FakeElement;
    const declineButton = h.root.querySelector('[data-invite-key="inv-1"] [data-action="decline"]') as FakeElement;

    const accepting = deferred<void>();
    h.friendsService.acceptInvite.mockImplementationOnce(async () => {
      await accepting.promise;
      h.world.incoming = [];
      h.world.friends.push(friend({ did: CAROL, displayName: 'Carol', handle: 'carol.test' }));
    });
    fire(acceptButton, 'click');
    expect(h.friendsService.acceptInvite).toHaveBeenCalledWith(ALICE, CAROL, { inviteId: 'inv-1' });
    expect(
      (h.root.querySelector('[data-invite-key="inv-1"] [data-action="accept"]') as FakeElement).disabled,
    ).toBe(true);
    expect(h.root.querySelector('[data-invite-key="inv-1"] [data-action="accept"]')!.textContent).toBe(
      'accepting…',
    );
    fire(h.root.querySelector('[data-invite-key="inv-1"] [data-action="decline"]') as FakeElement, 'click');
    expect(h.friendsService.declineInvite).not.toHaveBeenCalled();
    accepting.resolve();
    await vi.waitFor(() => expect(h.root.querySelectorAll('.profile-friend-row')).toHaveLength(2));
    expect(h.root.querySelector('[data-invite-key="inv-1"]')).toBeNull();
    expect(h.root.querySelector('.profile-friends-notice')?.textContent ?? '').not.toContain('declined');

    // Decline on a fresh incoming invite removes the row and shows a notice.
    const declineHarness = await (async () => {
      cleanupHarness(h);
      return setupController();
    })();
    active = declineHarness;
    await openProfile(declineHarness);
    const decline = declineHarness.root.querySelector(
      '[data-invite-key="inv-1"] [data-action="decline"]',
    ) as FakeElement;
    declineHarness.friendsService.declineInvite.mockImplementationOnce(async () => {
      declineHarness.world.incoming = [];
    });
    fire(decline, 'click');
    expect(declineHarness.friendsService.declineInvite).toHaveBeenCalledWith(ALICE, CAROL, 'inv-1');
    await vi.waitFor(() =>
      expect(declineHarness.root.querySelector('.profile-friends-notice')?.textContent).toBe(
        'invitation declined.',
      ),
    );
    expect(declineHarness.root.querySelector('[data-invite-key="inv-1"]')).toBeNull();
  });

  it('cancels outgoing invites with a pending lock, and reports failures with fixed copy', async () => {
    const h = await setupController();
    active = h;
    await openProfile(h);
    const cancel = h.root.querySelector(
      '[data-invite-key="out-1"] [data-action="cancel-invite"]',
    ) as FakeElement;
    const cancelling = deferred<void>();
    h.friendsService.cancelInvite.mockImplementationOnce(async () => {
      await cancelling.promise;
      h.world.outgoing = [];
    });
    fire(cancel, 'click');
    expect(h.friendsService.cancelInvite).toHaveBeenCalledWith(ALICE, DAVE, 'out-1');
    expect(
      (h.root.querySelector('[data-invite-key="out-1"] [data-action="cancel-invite"]') as FakeElement).textContent,
    ).toBe('cancelling…');
    cancelling.resolve();
    await vi.waitFor(() =>
      expect(h.root.querySelector('.profile-friends-notice')?.textContent).toBe('invite cancelled.'),
    );
    expect(h.root.querySelector('[data-invite-key="out-1"]')).toBeNull();

    const failing = await (async () => {
      cleanupHarness(h);
      return setupController({ world: makeWorld() });
    })();
    active = failing;
    await openProfile(failing);
    failing.friendsService.declineInvite.mockRejectedValueOnce(
      new InviteRpcError('Conflict', 'raw', { status: 409 }),
    );
    fire(
      failing.root.querySelector('[data-invite-key="inv-1"] [data-action="decline"]') as FakeElement,
      'click',
    );
    await vi.waitFor(() =>
      expect(failing.root.querySelector('.profile-alerts')!.textContent).toBe(
        PROFILE_ERROR_MESSAGES.invite_unavailable,
      ),
    );
    // Row is still there with actions re-enabled after the failure.
    expect(
      (failing.root.querySelector('[data-invite-key="inv-1"] [data-action="decline"]') as FakeElement)
        .disabled,
    ).toBe(false);
    expect(failing.root.textContent).not.toContain('raw');
  });

  it('confirms before unfriending, locks while removing, and refreshes the list', async () => {
    const h = await setupController();
    active = h;
    await openProfile(h);
    const row = h.root.querySelector(`.profile-friend-row[data-did="${BOB}"]`)!;
    fire(row.querySelector('[data-action="request-unfriend"]') as FakeElement, 'click');
    expect(h.friendsService.unfriend).not.toHaveBeenCalled();
    const confirmingRow = h.root.querySelector(`.profile-friend-row[data-did="${BOB}"]`)!;
    expect(confirmingRow.textContent).toContain('Remove from your circle?');
    // Cancel clears the confirmation.
    fire(confirmingRow.querySelector('[data-action="cancel-unfriend"]') as FakeElement, 'click');
    expect(
      h.root
        .querySelector(`.profile-friend-row[data-did="${BOB}"]`)!
        .textContent,
    ).not.toContain('Remove from your circle?');

    fire(
      h.root.querySelector(`.profile-friend-row[data-did="${BOB}"] [data-action="request-unfriend"]`) as FakeElement,
      'click',
    );
    const pending = deferred<void>();
    h.friendsService.unfriend.mockImplementationOnce(async () => {
      await pending.promise;
      h.world.friends = [];
    });
    fire(
      h.root.querySelector(`.profile-friend-row[data-did="${BOB}"] [data-action="confirm-unfriend"]`) as FakeElement,
      'click',
    );
    expect(h.friendsService.unfriend).toHaveBeenCalledWith(ALICE, BOB);
    expect(h.root.querySelector(`.profile-friend-row[data-did="${BOB}"]`)!.textContent).toContain(
      'removing…',
    );
    fire(
      h.root.querySelector(`.profile-friend-row[data-did="${BOB}"]`) as unknown as FakeElement,
      'click',
    );
    expect(h.friendsService.unfriend).toHaveBeenCalledTimes(1);
    pending.resolve();
    await vi.waitFor(() => expect(h.root.querySelector(`.profile-friend-row[data-did="${BOB}"]`)).toBeNull());
    expect(h.root.querySelector('.profile-friends-notice')?.textContent).toBe(
      'removed from your circle.',
    );

    // Failure restores the row and shows classified copy.
    const failing = await (async () => {
      cleanupHarness(h);
      return setupController({ world: makeWorld() });
    })();
    active = failing;
    await openProfile(failing);
    failing.friendsService.unfriend.mockRejectedValueOnce(new Error('not a mutual'));
    fire(
      failing.root.querySelector(`.profile-friend-row[data-did="${BOB}"] [data-action="request-unfriend"]`) as FakeElement,
      'click',
    );
    fire(
      failing.root.querySelector(`.profile-friend-row[data-did="${BOB}"] [data-action="confirm-unfriend"]`) as FakeElement,
      'click',
    );
    await vi.waitFor(() =>
      expect(failing.root.querySelector('.profile-friends-error')!.textContent).toBe(
        PROFILE_ERROR_MESSAGES.not_mutual,
      ),
    );
    expect(failing.root.querySelector(`.profile-friend-row[data-did="${BOB}"]`)).not.toBeNull();
  });

  it('signs out with confirmation, revokes/wipes via auth, disposes the runtime and lands on onboarding', async () => {
    const revoking = deferred<{ revoked: boolean }>();
    const h = await setupController({ signOutImpl: () => revoking.promise });
    active = h;
    await openProfile(h);
    fire(h.root.querySelector('[data-action="signout-request"]') as FakeElement, 'click');
    expect(h.auth.signOut).not.toHaveBeenCalled();
    expect(h.root.textContent).toContain('Sign out on this device?');
    // Cancel leaves the session alone.
    fire(h.root.querySelector('[data-action="signout-cancel"]') as FakeElement, 'click');
    expect(h.root.querySelector('[data-action="signout-request"]')).not.toBeNull();
    expect(h.auth.signOut).not.toHaveBeenCalled();

    fire(h.root.querySelector('[data-action="signout-request"]') as FakeElement, 'click');
    fire(h.root.querySelector('[data-action="signout-confirm"]') as FakeElement, 'click');
    expect(h.auth.signOut).toHaveBeenCalledTimes(1);
    const pendingButton = h.root.querySelector('[data-action="signout-pending"]') as FakeElement;
    expect(pendingButton.disabled).toBe(true);
    expect(pendingButton.textContent).toBe('signing out…');
    expect(h.runtime.dispose).not.toHaveBeenCalled();

    revoking.resolve({ revoked: false });
    await vi.waitFor(() => expect(h.root.querySelector('.onboarding')).not.toBeNull());
    expect(h.runtime.dispose).toHaveBeenCalledTimes(1);
    expect(h.root.querySelector('.app-shell')).toBeNull();
    expect(h.root.querySelector('.profile-screen')).toBeNull();
    expect(h.root.textContent).toContain("you've been signed out.");
    expect(h.root.querySelector('.onboarding input#handle')).not.toBeNull();
  });

  it('keeps the session on the profile screen when sign-out fails and allows retry', async () => {
    let attempts = 0;
    const h = await setupController({
      signOutImpl: async () => {
        attempts += 1;
        if (attempts === 1) throw new Error('keystore token=raw');
        return { revoked: true };
      },
    });
    active = h;
    await openProfile(h);
    fire(h.root.querySelector('[data-action="signout-request"]') as FakeElement, 'click');
    fire(h.root.querySelector('[data-action="signout-confirm"]') as FakeElement, 'click');
    await vi.waitFor(() =>
      expect(h.root.querySelector('.profile-signout-controls .alert')?.textContent).toBe(
        "couldn't sign you out. try again.",
      ),
    );
    expect(h.root.querySelector('.profile-screen')).not.toBeNull();
    expect(h.root.textContent).not.toContain('token=raw');
    // Cancel returns to idle; retry from error can confirm again.
    fire(h.root.querySelector('[data-action="signout-confirm"]') as FakeElement, 'click');
    await vi.waitFor(() => expect(h.root.querySelector('.onboarding')).not.toBeNull());
    expect(attempts).toBe(2);
    expect(h.runtime.dispose).toHaveBeenCalledTimes(1);
  });

  it('shows a load error with retry, keeps profile functioning when reconcile fails, and refreshes on resume', async () => {
    const world = makeWorld();
    const h = await setupController({ world });
    active = h;
    h.friendsService.reconcileOwnFriendChanges.mockRejectedValueOnce(new Error('reconcile boom'));
    h.friendsService.getFriendsState.mockRejectedValueOnce(new Error('NetworkError'));
    fire(h.root.querySelector('button[aria-label="Your profile"]') as FakeElement, 'click');
    await vi.waitFor(() => expect(h.root.querySelector('.profile-screen')).not.toBeNull());
    await vi.waitFor(() =>
      expect(h.root.querySelector('.state-title')!.textContent).toBe(
        "couldn't load your circle",
      ),
    );
    expect(h.root.querySelector('.profile-state')!.hidden).toBe(false);
    expect(h.root.querySelector('.state-body')!.textContent).toBe('check your connection and try again.');
    // Retry succeeds.
    fire(h.root.querySelector('[data-action="retry-profile"]') as FakeElement, 'click');
    await vi.waitFor(() => expect(h.root.querySelectorAll('.profile-friend-row')).toHaveLength(1));

    // Resume refreshes the profile data and shows new friends.
    world.friends.push(friend({ did: CAROL, displayName: 'Carol', handle: 'carol.test' }));
    h.controller.refreshOnResume();
    await vi.waitFor(() => expect(h.root.querySelectorAll('.profile-friend-row')).toHaveLength(2));

    // A failed refresh keeps the loaded rows and shows a fixed alert.
    h.friendsService.getFriendsState.mockRejectedValueOnce(new Error('offline raw detail'));
    h.controller.refreshOnResume();
    await vi.waitFor(() =>
      expect(h.root.querySelector('.profile-alerts')!.textContent).toContain(
        "couldn't refresh your circle.",
      ),
    );
    expect(h.root.querySelectorAll('.profile-friend-row')).toHaveLength(2);
    expect(h.root.textContent).not.toContain('offline raw detail');
  });

  it('reports offline load failures with the offline copy', async () => {
    const h = await setupController();
    active = h;
    h.setOffline(true);
    h.friendsService.getFriendsState.mockRejectedValueOnce(new Error('offline raw'));
    await openProfile(h);
    await vi.waitFor(() =>
      expect(h.root.querySelector('.state-body')!.textContent).toBe(
        "you're offline. check your connection and try again.",
      ),
    );
    expect(h.root.querySelector('.profile-state')!.hidden).toBe(false);
    expect(h.root.textContent).not.toContain('offline raw');
  });
});

describe('createStoryRuntime friends service wiring (slice F)', () => {
  it('exposes the full FriendsService and lets factories override friends / friendsService', () => {
    const world = makeWorld();
    const service = makeFriendsService(world);
    const mutualSource = {
      readOwnHalf: vi.fn(async () => ({ roster: [], members: [] })),
      verifyMutual: vi.fn(async () => ({ mutual: false })),
      clearMutualCache: vi.fn(),
    };
    const session = {
      did: ALICE,
      oauthSession: { fetchHandler: async () => new Response('{}') },
    } as unknown as AppSession;
    const runtime = createStoryRuntime(session, {
      now: () => NOW_MS,
      credentialsFactory: () => ({
        toSpaceCredentialProvider: () => ({}) as never,
        clear: vi.fn(),
      }),
      spacesFactory: () => ({}) as never,
      identityFactory: () => ({}) as never,
      friendsFactory: () => mutualSource,
      friendsServiceFactory: () => service,
    });
    expect(runtime.friends).toBe(mutualSource);
    expect(runtime.friendsService).toBe(service);
    runtime.dispose();
    expect(mutualSource.clearMutualCache).toHaveBeenCalledTimes(1);
    expect(service.clearMutualCache).toHaveBeenCalledTimes(1);
    runtime.dispose();
    expect(service.clearMutualCache).toHaveBeenCalledTimes(1);
  });
});

