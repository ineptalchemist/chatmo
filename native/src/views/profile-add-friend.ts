// Pure add-friend (targeted invite by handle or DID) view model for the native
// profile hub (D38 slice F). Validates the handle or DID locally with the same
// shapes FriendsService accepts, then models the pending lock, fixed success
// copy and classified error copy. No DOM, no network.
// Tests: native/test/views-profile.test.ts.
import type { InviteResult } from '../data/friends';
import { classifyProfileActionError, PROFILE_ERROR_MESSAGES } from './profile-errors';

export const ADD_FRIEND_COPY = {
  heading: 'Invite a friend',
  hint: 'handle or DID',
  inputLabel: 'Handle or DID',
  placeholder: 'friend.bsky.social',
  submitLabel: 'Send invite',
  submitPendingLabel: 'sending…',
  note: 'no one sees your stories until you\'re mutuals.',
  required: 'enter a handle or DID.',
  successPending: 'invite sent.',
  successMutual: "you're already mutuals.",
} as const;

// Mirrors FriendsService.resolveInviteTarget (slice C): optional leading @,
// then either a DID or a dotted handle.
export const FRIEND_DID_PATTERN = /^did:[a-z]+:[a-zA-Z0-9._:%-]+$/i;
export const FRIEND_HANDLE_PATTERN =
  /^[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?\.[a-zA-Z]{2,}$/;

export type AddFriendValidationCode = 'required' | 'invalid' | 'self';

export type AddFriendValidation =
  | { ok: true; target: string }
  | { ok: false; code: AddFriendValidationCode; message: string };

export type AddFriendState =
  | { status: 'idle'; input: string; pending: false; error?: undefined; success?: undefined }
  | { status: 'pending'; input: string; pending: true; error?: undefined; success?: undefined }
  | {
      status: 'success';
      input: string;
      pending: false;
      error?: undefined;
      success: string;
    }
  | {
      status: 'error';
      input: string;
      pending: false;
      error: string;
      validation: boolean;
      success?: undefined;
    };

export function normalizeFriendTarget(input: string): string {
  if (typeof input !== 'string') return '';
  return input.trim().replace(/^@/, '');
}

export function validateAddFriendTarget(
  input: string,
  viewerDid = '',
): AddFriendValidation {
  const target = normalizeFriendTarget(input);
  if (target.length === 0) {
    return { ok: false, code: 'required', message: ADD_FRIEND_COPY.required };
  }
  if (FRIEND_DID_PATTERN.test(target)) {
    if (viewerDid.length > 0 && target.toLowerCase() === viewerDid.toLowerCase()) {
      return { ok: false, code: 'self', message: PROFILE_ERROR_MESSAGES.self };
    }
    return { ok: true, target };
  }
  if (!FRIEND_HANDLE_PATTERN.test(target)) {
    return { ok: false, code: 'invalid', message: PROFILE_ERROR_MESSAGES.invalid_target };
  }
  return { ok: true, target };
}

export function initialAddFriendState(): AddFriendState {
  return { status: 'idle', input: '', pending: false };
}

export function addFriendInputChanged(state: AddFriendState, input: string): AddFriendState {
  if (state.pending) return state;
  const nextInput = typeof input === 'string' ? input : '';
  if (state.status === 'idle' && state.input === nextInput) return state;
  return { status: 'idle', input: nextInput, pending: false };
}

/**
 * Submit: local validation first (required / invalid / self), then the pending
 * lock. Returns the same state while a request is already in flight.
 */
export function submitAddFriend(state: AddFriendState, viewerDid = ''): AddFriendState {
  if (state.pending) return state;
  const validation = validateAddFriendTarget(state.input, viewerDid);
  if (!validation.ok) {
    return {
      status: 'error',
      input: state.input,
      pending: false,
      error: validation.message,
      validation: true,
    };
  }
  return { status: 'pending', input: state.input, pending: true };
}

/** The normalized target of a pending submission, or null when not pending. */
export function pendingAddFriendTarget(state: AddFriendState): string | null {
  if (state.status !== 'pending') return null;
  const target = normalizeFriendTarget(state.input);
  return target.length > 0 ? target : null;
}

export function addFriendSucceeded(
  state: AddFriendState,
  result?: Pick<InviteResult, 'status'>,
): AddFriendState {
  if (!state.pending) return state;
  const success =
    result?.status === 'already_mutual'
      ? ADD_FRIEND_COPY.successMutual
      : ADD_FRIEND_COPY.successPending;
  return { status: 'success', input: '', pending: false, success };
}

export function addFriendFailed(
  state: AddFriendState,
  error: unknown,
  context: { online?: boolean } = {},
): AddFriendState {
  if (!state.pending) return state;
  const failure = classifyProfileActionError(error, context);
  return {
    status: 'error',
    input: state.input,
    pending: false,
    error: failure.message,
    validation: false,
  };
}
