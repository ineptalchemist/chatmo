// Pure profile action error classification (D38 slice F): maps failures from
// the slice C friends service, the invite rendezvous client and data-layer
// transport/classification into fixed user-facing copy. Never carries raw
// error messages, URLs, tokens or response bodies into view state.
// Tests: native/test/views-profile.test.ts.
import { classifyFailure } from '../data/errors';

export type ProfileErrorCode =
  | 'offline'
  | 'invalid_target'
  | 'target_not_found'
  | 'self'
  | 'not_mutual'
  | 'invite_unavailable'
  | 'rate_limited'
  | 'auth'
  | 'unavailable'
  | 'unexpected';

export const PROFILE_ERROR_MESSAGES: Record<ProfileErrorCode, string> = {
  offline: "you're offline. check your connection and try again.",
  invalid_target: 'enter a valid handle or DID.',
  target_not_found: "couldn't find that handle — check the spelling.",
  self: "you can't invite yourself.",
  not_mutual: "that person is no longer in your circle.",
  invite_unavailable: 'that invitation is no longer available.',
  rate_limited: "that's too many invite changes for now — try again later.",
  auth: 'your sign-in expired. sign in again and retry.',
  unavailable: "couldn't reach chatmo. try again.",
  unexpected: "couldn't save that change. try again.",
};

export const PROFILE_COPY = {
  heading: 'your circle',
  loading: 'loading your circle…',
  refreshing: 'refreshing…',
  errorTitle: "couldn't load your circle",
  errorBody: 'check your connection and try again.',
  offlineBody: "you're offline. check your connection and try again.",
  refreshError: "couldn't refresh your circle.",
  eyelet: 'friends',
  lede: "invite friends by handle or DID. when you both accept, you're mutuals.",
  brandNote: 'no feed · no strangers · just your circle',
  settingsHeading: 'Settings',
} as const;

export interface ProfileActionError {
  code: ProfileErrorCode;
  message: string;
}

function errorCode(code: ProfileErrorCode): ProfileActionError {
  return { code, message: PROFILE_ERROR_MESSAGES[code] };
}

function stringField(error: unknown, field: 'code' | 'error'): string {
  if (!error || typeof error !== 'object') return '';
  const value = (error as Record<string, unknown>)[field];
  return typeof value === 'string' ? value : '';
}

function statusField(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const value = (error as { status?: unknown }).status;
  return typeof value === 'number' ? value : undefined;
}

const TRANSIENT_CODES = new Set([
  'NetworkError',
  'ServiceUnavailable',
  'RequestTimeout',
  'RequestTimeoutError',
  'InvalidResponse',
  'InternalError',
  'ServiceAuthError',
  'MethodNotAllowed',
  'MethodNotFound',
  'PayloadTooLarge',
]);

const AUTH_CODES = new Set([
  'Unauthorized',
  'AuthenticationRequired',
  'AuthRequired',
  'Forbidden',
  'ScopeMissing',
  'InvalidToken',
]);

/**
 * Classify a friend/invite action failure. The slice C FriendsService wraps
 * server errors into a few fixed messages (`friendActionError`); transport and
 * data-layer errors are classified through slice A `classifyFailure`.
 */
export function classifyProfileActionError(
  error: unknown,
  context: { online?: boolean } = {},
): ProfileActionError {
  if (context.online === false) return errorCode('offline');
  const code = stringField(error, 'code') || stringField(error, 'error');
  const status = statusField(error);
  const message = error instanceof Error ? error.message.toLowerCase() : '';
  if (code === 'RateLimited' || status === 429 || message.includes('rate limit')) {
    return errorCode('rate_limited');
  }
  if (
    code === 'NotFound' ||
    code === 'Conflict' ||
    status === 404 ||
    status === 409 ||
    message.includes('not found') ||
    message.includes('already answered')
  ) {
    return errorCode('invite_unavailable');
  }
  if (message.includes('could not resolve')) return errorCode('target_not_found');
  if (message.includes('valid handle or did')) return errorCode('invalid_target');
  if (message.includes('invalid friend request')) return errorCode('invalid_target');
  if (message.includes('yourself')) return errorCode('self');
  if (message.includes('not a mutual') || message.includes('no longer in your circle')) {
    return errorCode('not_mutual');
  }
  if (AUTH_CODES.has(code) || status === 401 || status === 403) return errorCode('auth');
  if (TRANSIENT_CODES.has(code)) return errorCode('unavailable');
  const info = classifyFailure(error);
  if (info.kind === 'scope-or-auth') return errorCode('auth');
  if (info.kind === 'transient') return errorCode('unavailable');
  if (info.kind === 'definitive-denial') return errorCode('invite_unavailable');
  return errorCode('unexpected');
}
