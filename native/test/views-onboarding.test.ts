import { describe, expect, it } from 'vitest';
import { AuthError } from '../src/oauth-client';
import {
  ONBOARDING_ERROR_MESSAGES,
  SIGN_IN_PENDING_NOTE,
  classifyCallbackFailure,
  classifySignInError,
  hasCallbackDenial,
  initialOnboardingState,
  onboardingError,
  onboardingErrorState,
  onboardingHandleChanged,
  onboardingSignInFailed,
  onboardingSignedIn,
  signedOutOnboardingState,
  submitOnboardingSignIn,
  type OnboardingErrorCode,
  type OnboardingState,
} from '../src/views/onboarding';

describe('onboarding view model', () => {
  it('starts signed out with an empty handle and pending copy fixed', () => {
    expect(initialOnboardingState()).toEqual({ status: 'signed-out', handle: '' });
    expect(SIGN_IN_PENDING_NOTE).toContain('Approve sign-in in your browser');
    expect(signedOutOnboardingState("you've been signed out.")).toEqual({
      status: 'signed-out',
      handle: '',
      notice: "you've been signed out.",
    });
    expect(signedOutOnboardingState()).toEqual({ status: 'signed-out', handle: '' });
  });

  it('updates the handle and clears errors; typing is ignored while pending or signed in', () => {
    const typed = onboardingHandleChanged(initialOnboardingState(), 'alice.bsky.social');
    expect(typed).toEqual({ status: 'signed-out', handle: 'alice.bsky.social' });

    const errorState = onboardingErrorState('bob', onboardingError('handle_not_found'));
    expect(onboardingHandleChanged(errorState, 'bob.bsky.social')).toEqual({
      status: 'signed-out',
      handle: 'bob.bsky.social',
    });

    const withNotice = signedOutOnboardingState('session ended');
    expect(onboardingHandleChanged(withNotice, 'carol')).toEqual({
      status: 'signed-out',
      handle: 'carol',
      notice: 'session ended',
    });

    const pending = submitOnboardingSignIn(typed);
    expect(onboardingHandleChanged(pending, 'ignored')).toBe(pending);
    const signedIn = onboardingSignedIn('did:plc:alice');
    expect(onboardingHandleChanged(signedIn, 'ignored')).toBe(signedIn);
  });

  it('validates an empty handle and moves a non-empty handle to pending with a trimmed value', () => {
    const empty = submitOnboardingSignIn(onboardingHandleChanged(initialOnboardingState(), '   '));
    expect(empty).toEqual({
      status: 'error',
      handle: '   ',
      error: { code: 'handle_required', message: ONBOARDING_ERROR_MESSAGES.handle_required },
    });

    const pending = submitOnboardingSignIn(
      onboardingHandleChanged(initialOnboardingState(), '  alice.bsky.social  '),
    );
    expect(pending).toEqual({
      status: 'pending',
      handle: 'alice.bsky.social',
      note: SIGN_IN_PENDING_NOTE,
    });
    expect(submitOnboardingSignIn(pending)).toBe(pending);
  });

  it('transitions pending -> error preserving the handle and error -> pending on retry', () => {
    const pending = submitOnboardingSignIn(
      onboardingHandleChanged(initialOnboardingState(), 'alice.bsky.social'),
    );
    const failed = onboardingSignInFailed(
      pending,
      onboardingError('could_not_start'),
    );
    expect(failed).toEqual({
      status: 'error',
      handle: 'alice.bsky.social',
      error: {
        code: 'could_not_start',
        message: ONBOARDING_ERROR_MESSAGES.could_not_start,
      },
    });
    const retried = submitOnboardingSignIn(failed);
    expect(retried.status).toBe('pending');
    if (retried.status === 'pending') expect(retried.handle).toBe('alice.bsky.social');
  });

  it('signed-in state carries only the DID and ignores later failures', () => {
    const signedIn = onboardingSignedIn('did:plc:alice');
    expect(signedIn).toEqual({ status: 'signed-in', did: 'did:plc:alice' });
    expect(Object.keys(signedIn).sort()).toEqual(['did', 'status']);
    expect(onboardingSignInFailed(signedIn, onboardingError('unexpected'))).toBe(signedIn);
  });

  it('maps auth error codes to fixed copy (could not start / storage / callback)', () => {
    const cases: Array<[string, OnboardingErrorCode]> = [
      ['invalid_handle', 'invalid_handle'],
      ['handle_resolution_failed', 'handle_not_found'],
      ['sign_in_failed', 'could_not_start'],
      ['client_metadata_fetch_failed', 'could_not_start'],
      ['client_metadata_invalid', 'could_not_start'],
      ['client_unconfigured', 'could_not_start'],
      ['secret_store_unavailable', 'storage_unavailable'],
      ['callback_url_invalid', 'callback_failed'],
      ['callback_failed', 'callback_failed'],
      ['session_restore_failed', 'restore_failed'],
    ];
    for (const [authCode, expected] of cases) {
      const error = new AuthError(authCode as ConstructorParameters<typeof AuthError>[0], 'raw secret detail');
      const mapped = classifySignInError(error);
      expect(mapped.code).toBe(expected);
      expect(mapped.message).toBe(ONBOARDING_ERROR_MESSAGES[expected]);
      expect(mapped.message).not.toContain('raw secret detail');
    }
    expect(classifySignInError(new Error('network down')).code).toBe('could_not_start');
  });

  it('offline context wins over other sign-in errors', () => {
    const mapped = classifySignInError(new AuthError('sign_in_failed', 'x'), { online: false });
    expect(mapped).toEqual({ code: 'offline', message: ONBOARDING_ERROR_MESSAGES.offline });
  });

  it('classifies callback denials separately and never stores raw callback URLs', () => {
    const deniedUrl = 'space.chatmo:/callback?error=access_denied&state=secret-state-code';
    expect(hasCallbackDenial(deniedUrl)).toBe(true);
    expect(hasCallbackDenial('space.chatmo:/callback?code=abc&state=xyz')).toBe(false);
    expect(hasCallbackDenial('not a url')).toBe(false);

    const denied = classifyCallbackFailure(deniedUrl);
    expect(denied).toEqual({ code: 'denied', message: ONBOARDING_ERROR_MESSAGES.denied });

    const callbackErrorUrl = 'space.chatmo:/callback?error=server_error';
    expect(classifyCallbackFailure(callbackErrorUrl)).toEqual({
      code: 'callback_failed',
      message: ONBOARDING_ERROR_MESSAGES.callback_failed,
    });
    const authFailure = classifyCallbackFailure(callbackErrorUrl, new AuthError('callback_failed', 'detail'));
    expect(authFailure.code).toBe('callback_failed');
    const state: OnboardingState = onboardingErrorState('alice', denied);
    expect(JSON.stringify(state)).not.toContain('secret-state-code');
    expect(JSON.stringify(state)).not.toContain('space.chatmo');
  });
});
