// Pure friends-list view model for the native profile hub (D35/D38 slice F):
// mutual rows from the slice C FriendsState with deterministic person fields,
// an unfriend confirmation step and a pending lock while a removal is in
// flight. Fixed copy; explicit state, no DOM, no clock.
// Tests: native/test/views-profile.test.ts.
import type { FriendInfo } from '../data/friends';
import { classifyProfileActionError } from './profile-errors';
import {
  friendPersonInput,
  profilePersonView,
  type ProfilePersonView,
} from './profile-identity';

export const PROFILE_FRIENDS_COPY = {
  eyebrow: 'friends',
  heading: 'your circle',
  emptyTitle: 'no mutuals yet',
  emptyBody:
    'invite a friend by handle or DID. once they accept, their stories appear on your home feed.',
  emptyCta: 'invite a friend',
  mutualsTitle: 'Mutuals',
  removeLabel: 'remove',
  removePendingLabel: 'removing…',
  confirmPrompt: 'Remove from your circle? Their stories hide right away.',
  confirmLabel: 'remove friend',
  cancelLabel: 'cancel',
  removedNotice: 'removed from your circle.',
} as const;

export interface ProfileFriendRow extends ProfilePersonView {
  confirmingUnfriend: boolean;
  removing: boolean;
}

export interface FriendsListState {
  rows: ProfileFriendRow[];
  count: number;
  countLabel: string;
  confirmUnfriendDid: string | null;
  pendingUnfriendDid: string | null;
  error?: string;
  notice?: string;
}

export function mutualCountLabel(count: number): string {
  const total = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  return `${total} ${total === 1 ? 'mutual' : 'mutuals'}`;
}

function buildRows(
  friends: readonly FriendInfo[],
  confirmUnfriendDid: string | null,
  pendingUnfriendDid: string | null,
): ProfileFriendRow[] {
  return friends.map((friend) => {
    const person = profilePersonView(friendPersonInput(friend));
    const confirming = confirmUnfriendDid === friend.did;
    const removing = pendingUnfriendDid === friend.did;
    return {
      ...person,
      confirmingUnfriend: confirming && !removing,
      removing,
    };
  });
}

export function initialFriendsListState(): FriendsListState {
  return {
    rows: [],
    count: 0,
    countLabel: mutualCountLabel(0),
    confirmUnfriendDid: null,
    pendingUnfriendDid: null,
  };
}

function withRows(
  friends: readonly FriendInfo[],
  confirmUnfriendDid: string | null,
  pendingUnfriendDid: string | null,
): ProfileFriendRow[] {
  return buildRows(friends, confirmUnfriendDid, pendingUnfriendDid);
}

/**
 * Replace the list from a fresh friends read. Keeps an in-flight removal lock
 * when that DID is still present and drops a confirmation whose row vanished;
 * clears the last error and keeps the success notice until the next action.
 */
export function friendsListLoaded(
  state: FriendsListState,
  friends: readonly FriendInfo[],
): FriendsListState {
  const dids = new Set(friends.map((friend) => friend.did));
  const pendingUnfriendDid =
    state.pendingUnfriendDid !== null && dids.has(state.pendingUnfriendDid)
      ? state.pendingUnfriendDid
      : null;
  const confirmUnfriendDid =
    state.confirmUnfriendDid !== null &&
    dids.has(state.confirmUnfriendDid) &&
    state.confirmUnfriendDid !== pendingUnfriendDid
      ? state.confirmUnfriendDid
      : null;
  const rows = withRows(friends, confirmUnfriendDid, pendingUnfriendDid);
  const base: FriendsListState = {
    rows,
    count: rows.length,
    countLabel: mutualCountLabel(rows.length),
    confirmUnfriendDid,
    pendingUnfriendDid,
  };
  if (state.notice !== undefined) base.notice = state.notice;
  return base;
}

/** First tap on remove: ask for confirmation; ignored while a removal runs. */
export function requestUnfriend(state: FriendsListState, did: string): FriendsListState {
  if (state.pendingUnfriendDid !== null) return state;
  if (!state.rows.some((row) => row.did === did)) return state;
  if (state.confirmUnfriendDid === did) return state;
  const next: FriendsListState = {
    ...state,
    confirmUnfriendDid: did,
    rows: state.rows.map((row) => ({
      ...row,
      confirmingUnfriend: row.did === did,
    })),
  };
  delete next.error;
  delete next.notice;
  return next;
}

export function cancelUnfriend(state: FriendsListState): FriendsListState {
  if (state.pendingUnfriendDid !== null) return state;
  if (state.confirmUnfriendDid === null) return state;
  return {
    ...state,
    confirmUnfriendDid: null,
    rows: state.rows.map((row) => ({ ...row, confirmingUnfriend: false })),
  };
}

/**
 * Confirmation accepted: lock the row and clear the confirmation prompts so
 * the caller can run the removal once. Returns the same state when there is
 * nothing confirmed or a removal is already pending.
 */
export function beginUnfriend(state: FriendsListState): FriendsListState {
  if (state.pendingUnfriendDid !== null) return state;
  const did = state.confirmUnfriendDid;
  if (did === null) return state;
  if (!state.rows.some((row) => row.did === did)) return state;
  const next: FriendsListState = {
    ...state,
    confirmUnfriendDid: null,
    pendingUnfriendDid: did,
    rows: state.rows.map((row) => ({
      ...row,
      confirmingUnfriend: false,
      removing: row.did === did,
    })),
  };
  delete next.error;
  delete next.notice;
  return next;
}

export function unfriendSucceeded(state: FriendsListState, did: string): FriendsListState {
  const rows = state.rows
    .filter((row) => row.did !== did)
    .map((row) => ({
      ...row,
      confirmingUnfriend: false,
      removing: row.removing && row.did === did ? false : row.removing,
    }));
  return {
    rows,
    count: rows.length,
    countLabel: mutualCountLabel(rows.length),
    confirmUnfriendDid: null,
    pendingUnfriendDid: state.pendingUnfriendDid === did ? null : state.pendingUnfriendDid,
    notice: PROFILE_FRIENDS_COPY.removedNotice,
  };
}

export function unfriendFailed(
  state: FriendsListState,
  error: unknown,
  context: { online?: boolean } = {},
): FriendsListState {
  const failure = classifyProfileActionError(error, context);
  const next: FriendsListState = {
    ...state,
    confirmUnfriendDid: null,
    pendingUnfriendDid: null,
    error: failure.message,
    rows: state.rows.map((row) => ({
      ...row,
      confirmingUnfriend: false,
      removing: false,
    })),
  };
  delete next.notice;
  return next;
}
