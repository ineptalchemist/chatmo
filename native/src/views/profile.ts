// Pure profile-hub view model (D35/D38 slice F): combines the read-only
// identity, friends list, add-friend form, invites and settings sign-out into
// one typed loading/ready/error state with explicit now. Sub-states live in
// profile-identity/friends/add-friend/invites/settings; this module owns data
// load/refresh transitions and the empty-circle flag. No DOM, no network.
// Tests: native/test/views-profile.test.ts.
import type { FriendsState } from '../data/friends';
import { toMs, type TimeInput } from './time';
import {
  PROFILE_COPY,
  classifyProfileActionError,
  type ProfileActionError,
} from './profile-errors';
import { buildProfileIdentity, type ProfileIdentityView } from './profile-identity';
import {
  friendsListLoaded,
  initialFriendsListState,
  type FriendsListState,
} from './profile-friends';
import { initialAddFriendState, type AddFriendState } from './profile-add-friend';
import { initialInvitesState, invitesLoaded, type InvitesState } from './profile-invites';
import { initialSignOutState, type SignOutState } from './profile-settings';

export interface ProfileIdentityFields {
  displayName?: string | null;
  handle?: string | null;
  avatarCid?: string | null;
}

export interface ProfileErrorInfo {
  title: string;
  message: string;
}

export type ProfileHubStatus = 'loading' | 'ready' | 'error';

export interface ProfileHubState {
  status: ProfileHubStatus;
  refreshing: boolean;
  viewerDid: string;
  identity: ProfileIdentityView;
  friends: FriendsListState;
  addFriend: AddFriendState;
  invites: InvitesState;
  settings: SignOutState;
  alerts: string[];
  error?: ProfileErrorInfo;
  generatedAt: number;
}

export interface InitialProfileInput extends ProfileIdentityFields {
  viewerDid: string;
  now: TimeInput;
}

function identityFromFields(
  viewerDid: string,
  fields: ProfileIdentityFields,
): ProfileIdentityView {
  return buildProfileIdentity({
    did: viewerDid,
    displayName: fields.displayName,
    handle: fields.handle,
    avatarCid: fields.avatarCid,
  });
}

function hasIdentityFields(fields: ProfileIdentityFields): boolean {
  return (
    fields.displayName != null || fields.handle != null || fields.avatarCid != null
  );
}

export function initialProfileState(input: InitialProfileInput): ProfileHubState {
  return {
    status: 'loading',
    refreshing: false,
    viewerDid: input.viewerDid,
    identity: identityFromFields(input.viewerDid, input),
    friends: initialFriendsListState(),
    addFriend: initialAddFriendState(),
    invites: initialInvitesState(),
    settings: initialSignOutState(),
    alerts: [],
    generatedAt: toMs(input.now),
  };
}

/** Retry from the error state (or refresh the initial loading state). */
export function loadingProfileState(
  state: ProfileHubState,
  now: TimeInput,
): ProfileHubState {
  return {
    ...state,
    status: 'loading',
    refreshing: false,
    friends: state.status === 'error' ? initialFriendsListState() : state.friends,
    invites: state.status === 'error' ? initialInvitesState() : state.invites,
    alerts: [],
    error: undefined,
    generatedAt: toMs(now),
  };
}

export function profileRefreshing(
  state: ProfileHubState,
  refreshing: boolean,
): ProfileHubState {
  return { ...state, refreshing };
}

/** Update only the read-only identity fields (e.g. identity arrived late). */
export function withProfileIdentity(
  state: ProfileHubState,
  fields: ProfileIdentityFields,
): ProfileHubState {
  if (!hasIdentityFields(fields)) return state;
  return { ...state, identity: identityFromFields(state.viewerDid, fields) };
}

export interface ProfileLoadedInput extends ProfileIdentityFields {
  friends: FriendsState;
  now: TimeInput;
}

/**
 * Data loaded: rebuild the identity (when fields are supplied), friends rows
 * and invite rows from a fresh friends read, clear load errors/alerts and
 * leave the add-friend form and sign-out state untouched.
 */
export function profileLoaded(
  state: ProfileHubState,
  input: ProfileLoadedInput,
): ProfileHubState {
  const identity = hasIdentityFields(input)
    ? identityFromFields(state.viewerDid, input)
    : state.identity;
  return {
    ...state,
    status: 'ready',
    refreshing: false,
    identity,
    friends: friendsListLoaded(state.friends, input.friends.friends),
    invites: invitesLoaded(state.invites, input.friends, input.now),
    alerts: [],
    error: undefined,
    generatedAt: toMs(input.now),
  };
}

/** Refresh only the friends/invites lists after an action (same identity). */
export function profileFriendsUpdated(
  state: ProfileHubState,
  friends: FriendsState,
  now: TimeInput,
): ProfileHubState {
  return {
    ...state,
    status: 'ready',
    refreshing: false,
    friends: friendsListLoaded(state.friends, friends.friends),
    invites: invitesLoaded(state.invites, friends, now),
    alerts: [],
    error: undefined,
    generatedAt: toMs(now),
  };
}

export interface ProfileLoadErrorContext {
  online?: boolean;
  now: TimeInput;
}

export function profileLoadFailed(
  state: ProfileHubState,
  error: unknown,
  context: ProfileLoadErrorContext,
): ProfileHubState {
  if (state.status === 'ready') {
    // Refresh failure: keep the loaded hub and surface a fixed alert.
    const alerts = state.alerts.includes(PROFILE_COPY.refreshError)
      ? state.alerts
      : [...state.alerts, PROFILE_COPY.refreshError];
    return { ...state, refreshing: false, alerts };
  }
  const failure: ProfileActionError = classifyProfileActionError(error, {
    online: context.online,
  });
  return {
    ...state,
    status: 'error',
    refreshing: false,
    alerts: [],
    error: {
      title: PROFILE_COPY.errorTitle,
      message:
        failure.code === 'offline' ? PROFILE_COPY.offlineBody : PROFILE_COPY.errorBody,
    },
    generatedAt: toMs(context.now),
  };
}

/** No mutuals and no incoming/outgoing invites: show the calm empty card. */
export function profileShowEmpty(state: ProfileHubState): boolean {
  return (
    state.friends.rows.length === 0 &&
    state.invites.incoming.length === 0 &&
    state.invites.outgoing.length === 0
  );
}

export type {
  AddFriendState,
  FriendsListState,
  InvitesState,
  SignOutState,
};
export { PROFILE_COPY };
