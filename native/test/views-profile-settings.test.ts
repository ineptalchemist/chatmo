import { describe, expect, it } from 'vitest';
import {
  PROFILE_SETTINGS_COPY,
  beginSignOut,
  canBeginSignOut,
  cancelSignOut,
  initialSignOutState,
  requestSignOut,
  signOutFailed,
  signOutSucceeded,
} from '../src/views/profile-settings';

describe('profile settings sign-out view model', () => {
  it('starts idle and walks idle -> confirm -> pending -> idle on success', () => {
    const idle = initialSignOutState();
    expect(idle).toEqual({ status: 'idle' });
    expect(canBeginSignOut(idle)).toBe(false);
    expect(beginSignOut(idle)).toBe(idle);
    expect(cancelSignOut(idle)).toBe(idle);

    const confirm = requestSignOut(idle);
    expect(confirm).toEqual({ status: 'confirm' });
    expect(canBeginSignOut(confirm)).toBe(true);
    expect(requestSignOut(confirm)).toBe(confirm);
    expect(cancelSignOut(confirm)).toEqual({ status: 'idle' });

    const pending = beginSignOut(confirm);
    expect(pending).toEqual({ status: 'pending' });
    expect(requestSignOut(pending)).toBe(pending);
    expect(cancelSignOut(pending)).toBe(pending);
    expect(beginSignOut(pending)).toBe(pending);

    expect(signOutSucceeded()).toEqual({ status: 'idle' });
  });

  it('surfaces fixed offline and generic error copy and allows retry/cancel', () => {
    const pending = beginSignOut(requestSignOut(initialSignOutState()));
    const offline = signOutFailed(pending, new Error('raw secret token'), { online: false });
    expect(offline).toEqual({
      status: 'error',
      message: PROFILE_SETTINGS_COPY.offlineError,
    });
    expect(JSON.stringify(offline)).not.toContain('secret');

    const generic = signOutFailed(pending, new Error('raw secret token'), { online: true });
    expect(generic).toEqual({
      status: 'error',
      message: PROFILE_SETTINGS_COPY.errorMessage,
    });
    const idle = initialSignOutState();
    expect(signOutFailed(idle, new Error('x'))).toBe(idle);

    // Retry starts from the error state; cancel returns to idle.
    expect(canBeginSignOut(generic)).toBe(true);
    expect(beginSignOut(generic)).toEqual({ status: 'pending' });
    expect(cancelSignOut(generic)).toEqual({ status: 'idle' });
    expect(requestSignOut(generic)).toEqual({ status: 'confirm' });
  });
});
