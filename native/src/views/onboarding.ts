// Pure onboarding/sign-in view model (D38 slice D): typed signed-out,
// pending, error and signed-in states with fixed user-facing copy. Never
// carries tokens, callback URLs or raw provider error strings.
// Tests: native/test/views-onboarding.test.ts.
export type OnboardingErrorCode =
  | 'handle_required'
  | 'invalid_handle'
  | 'handle_not_found'
  | 'could_not_start'
  | 'denied'
  | 'callback_failed'
  | 'offline'
  | 'storage_unavailable'
  | 'restore_failed'
  | 'unexpected';

export interface OnboardingError {
  code: OnboardingErrorCode;
  message: string;
}

export const ONBOARDING_ERROR_MESSAGES: Record<OnboardingErrorCode, string> = {
  handle_required: 'Enter your atmosphere handle to continue.',
  invalid_handle: 'Enter a valid handle (for example alice.bsky.social).',
  handle_not_found: "We couldn't find that handle. Check the spelling and try again.",
  could_not_start: 'Sign-in could not be started. Check your connection and try again.',
  denied: 'Sign-in was cancelled or denied.',
  callback_failed: "Sign-in couldn't be completed. Try again.",
  offline: "You're offline. Check your connection and try again.",
  storage_unavailable: "This device couldn't store sign-in state. Try again.",
  restore_failed: "we couldn't restore your session. sign in again.",
  unexpected: 'Something went wrong. Try again.',
};

export const SIGN_IN_PENDING_NOTE = 'Approve sign-in in your browser, then come back to chatmo.';

export type OnboardingState =
  | { status: 'signed-out'; handle: string; notice?: string; error?: undefined }
  | { status: 'pending'; handle: string; note: string; error?: undefined }
  | { status: 'error'; handle: string; error: OnboardingError }
  | { status: 'signed-in'; did: string };

export interface SignInErrorContext {
  online?: boolean;
}

function errorFor(code: OnboardingErrorCode): OnboardingError {
  return { code, message: ONBOARDING_ERROR_MESSAGES[code] };
}

export function onboardingError(code: OnboardingErrorCode): OnboardingError {
  return errorFor(code);
}

export function initialOnboardingState(): OnboardingState {
  return { status: 'signed-out', handle: '' };
}

export function signedOutOnboardingState(notice?: string): OnboardingState {
  return notice ? { status: 'signed-out', handle: '', notice } : { status: 'signed-out', handle: '' };
}

// Typing is ignored while a pending browser hand-off is in flight or once
// signed in. Editing the handle leaves the error state and clears the error.
export function onboardingHandleChanged(state: OnboardingState, handle: string): OnboardingState {
  if (state.status === 'pending' || state.status === 'signed-in') return state;
  const nextHandle = typeof handle === 'string' ? handle : '';
  const notice = state.status === 'signed-out' && state.notice ? state.notice : undefined;
  return notice !== undefined
    ? { status: 'signed-out', handle: nextHandle, notice }
    : { status: 'signed-out', handle: nextHandle };
}

// Validate locally and move to pending; empty input lands on the error state.
export function submitOnboardingSignIn(state: OnboardingState): OnboardingState {
  if (state.status === 'pending' || state.status === 'signed-in') return state;
  const handle = state.handle.trim();
  if (!handle) {
    return { status: 'error', handle: state.handle, error: errorFor('handle_required') };
  }
  return { status: 'pending', handle, note: SIGN_IN_PENDING_NOTE };
}

export function onboardingErrorState(handle: string, error: OnboardingError): OnboardingState {
  return { status: 'error', handle, error };
}

export function onboardingSignInFailed(state: OnboardingState, error: OnboardingError): OnboardingState {
  if (state.status === 'signed-in') return state;
  const handle = state.status === 'error' ? state.handle : state.handle;
  return { status: 'error', handle, error };
}

export function onboardingSignedIn(did: string): OnboardingState {
  return { status: 'signed-in', did };
}

function isAuthErrorLike(value: unknown): value is { code: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { code?: unknown }).code === 'string' &&
    (value as { name?: unknown }).name === 'AuthError'
  );
}

// Map an auth/service failure to fixed onboarding copy. Raw error messages,
// URLs, codes and tokens are never copied into the view state.
export function classifySignInError(
  error: unknown,
  context: SignInErrorContext = {},
): OnboardingError {
  if (context.online === false) return errorFor('offline');
  const code = isAuthErrorLike(error) ? error.code : '';
  switch (code) {
    case 'invalid_handle':
      return errorFor('invalid_handle');
    case 'handle_resolution_failed':
      return errorFor('handle_not_found');
    case 'callback_url_invalid':
    case 'callback_failed':
      return errorFor('callback_failed');
    case 'secret_store_unavailable':
      return errorFor('storage_unavailable');
    case 'sign_in_failed':
    case 'client_unconfigured':
    case 'client_metadata_url_invalid':
    case 'client_metadata_fetch_failed':
    case 'client_metadata_invalid':
      return errorFor('could_not_start');
    case 'session_restore_failed':
      return errorFor('restore_failed');
    default:
      return errorFor('could_not_start');
  }
}

// Inspect a callback URL only for its OAuth error code (never stored or
// rendered). `access_denied` becomes the denied state; all other callback
// failures become the fixed callback-failed state.
export function classifyCallbackFailure(rawUrl: string, error?: unknown): OnboardingError {
  let denied = false;
  try {
    const url = new URL(rawUrl);
    denied = url.searchParams.get('error') === 'access_denied';
  } catch {
    denied = false;
  }
  if (denied) return errorFor('denied');
  if (error !== undefined) return classifySignInError(error);
  return errorFor('callback_failed');
}

export function hasCallbackDenial(rawUrl: string): boolean {
  try {
    return new URL(rawUrl).searchParams.get('error') === 'access_denied';
  } catch {
    return false;
  }
}
