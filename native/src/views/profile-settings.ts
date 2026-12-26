// Pure settings / sign-out view model for the native profile hub (D35/D38
// slice F): idle -> confirm -> pending -> error transitions with fixed copy.
// Sign-out performs the D36 revoke-at-PDS + local-wipe flow; the view model
// never carries tokens or raw error text.
// Tests: native/test/views-profile-settings.test.ts.
export const PROFILE_SETTINGS_COPY = {
  heading: 'Settings',
  rowTitle: 'Session',
  rowMeta: 'End this session on this device.',
  signOutLabel: 'Sign out',
  confirmTitle: 'Sign out on this device?',
  confirmBody: 'your local session is cleared and you can sign in again anytime.',
  confirmLabel: 'sign out',
  cancelLabel: 'cancel',
  pendingLabel: 'signing out…',
  retryLabel: 'try again',
  offlineError: "you're offline. check your connection and try again.",
  errorMessage: "couldn't sign you out. try again.",
  signedOutNotice: "you've been signed out.",
} as const;

export type SignOutState =
  | { status: 'idle' }
  | { status: 'confirm' }
  | { status: 'pending' }
  | { status: 'error'; message: string };

export function initialSignOutState(): SignOutState {
  return { status: 'idle' };
}

/** Tap Sign out: ask for confirmation (a pending sign-out ignores input). */
export function requestSignOut(state: SignOutState): SignOutState {
  if (state.status === 'pending') return state;
  if (state.status === 'confirm') return state;
  return { status: 'confirm' };
}

export function cancelSignOut(state: SignOutState): SignOutState {
  if (state.status === 'pending') return state;
  if (state.status === 'idle') return state;
  return { status: 'idle' };
}

/**
 * Confirm sign-out: acquire the pending lock. Only a confirmed (or failed,
 * retry) state can start; idle is not allowed to skip the confirmation.
 */
export function beginSignOut(state: SignOutState): SignOutState {
  if (state.status === 'pending') return state;
  if (state.status === 'idle') return state;
  return { status: 'pending' };
}

export function signOutFailed(
  state: SignOutState,
  _error: unknown,
  context: { online?: boolean } = {},
): SignOutState {
  if (state.status !== 'pending') return state;
  return {
    status: 'error',
    message: context.online === false ? PROFILE_SETTINGS_COPY.offlineError : PROFILE_SETTINGS_COPY.errorMessage,
  };
}

export function signOutSucceeded(): SignOutState {
  return initialSignOutState();
}

export function canBeginSignOut(state: SignOutState): boolean {
  return state.status === 'confirm' || state.status === 'error';
}
