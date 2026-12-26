import { describe, expect, it } from 'vitest';
import {
  RESTORE_SLOW_AFTER_MS,
  SPLASH_COPY,
  restoreViewState,
  restoringSplashState,
  splashStateFromPhase,
} from '../src/views/splash';

describe('session-restore splash view model', () => {
  it('shows the restoring splash before the slow threshold', () => {
    const state = restoringSplashState(1000, 1000 + RESTORE_SLOW_AFTER_MS - 1);
    expect(state).toEqual({
      kind: 'restoring',
      showSplash: true,
      title: 'chatmo',
      message: SPLASH_COPY.restoring,
    });
  });

  it('shows the slow-restore hint at and after the threshold', () => {
    const at = restoringSplashState(1000, 1000 + RESTORE_SLOW_AFTER_MS);
    expect(at.kind).toBe('slow');
    expect(at.showSplash).toBe(true);
    expect(at.hint).toBe(SPLASH_COPY.slowHint);
    expect(restoringSplashState(0, 60_000).kind).toBe('slow');
  });

  it('treats invalid timings as freshly started', () => {
    expect(restoringSplashState(Number.NaN, 5000).kind).toBe('restoring');
    expect(restoringSplashState(5000, 1000).kind).toBe('restoring');
  });

  it('signed-in and signed-out outcomes hide the splash; signed-in carries only the DID', () => {
    const signedIn = restoreViewState({ phase: 'signed-in', now: 100, did: 'did:plc:alice' });
    expect(signedIn).toEqual({
      kind: 'signed-in',
      showSplash: false,
      title: 'chatmo',
      message: '',
      did: 'did:plc:alice',
    });
    const noDid = restoreViewState({ phase: 'signed-in', now: 100 });
    expect(noDid.kind).toBe('signed-in');
    expect(noDid.did).toBeUndefined();
    const signedOut = restoreViewState({ phase: 'signed-out', now: 100 });
    expect(signedOut).toEqual({
      kind: 'signed-out',
      showSplash: false,
      title: 'chatmo',
      message: '',
    });
  });

  it('error state carries fixed copy and a fixed code, never a raw error', () => {
    const error = restoreViewState({ phase: 'error', now: 100, errorCode: 'raw detail' });
    expect(error).toEqual({
      kind: 'error',
      showSplash: false,
      title: 'chatmo',
      message: SPLASH_COPY.error,
      errorCode: SPLASH_COPY.errorCode,
    });
    expect(JSON.stringify(error)).not.toContain('raw detail');
  });

  it('convenience helper maps phases with explicit timings', () => {
    expect(splashStateFromPhase('restoring', 9000, 0).kind).toBe('slow');
    expect(splashStateFromPhase('signed-in', 9000, 0, 'did:plc:bob').did).toBe('did:plc:bob');
  });
});
