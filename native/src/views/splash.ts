// Pure session-restore splash view model (D38 slice D): restoring and slow
// restoring states while a stored session is checked, plus terminal
// signed-in / signed-out / error outcomes. Explicit now: the slow note appears
// after RESTORE_SLOW_AFTER_MS.
// Tests: native/test/views-splash.test.ts.
export const RESTORE_SLOW_AFTER_MS = 8_000;
export const SPLASH_COPY = {
  title: 'chatmo',
  restoring: 'restoring your session…',
  slowHint: 'still checking your saved session…',
  error: "we couldn't restore your session. sign in again.",
  errorCode: 'restore_failed',
} as const;

export type RestorePhase = 'restoring' | 'signed-in' | 'signed-out' | 'error';

export interface RestoreInput {
  phase: RestorePhase;
  startedAt?: number;
  now: number;
  did?: string;
  errorCode?: string;
}

export interface RestoreViewState {
  kind: 'restoring' | 'slow' | 'signed-in' | 'signed-out' | 'error';
  showSplash: boolean;
  title: string;
  message: string;
  hint?: string;
  did?: string;
  errorCode?: string;
}

export function restoringSplashState(startedAt: number, now: number): RestoreViewState {
  const elapsed =
    Number.isFinite(startedAt) && Number.isFinite(now) ? Math.max(0, now - startedAt) : 0;
  if (elapsed >= RESTORE_SLOW_AFTER_MS) {
    return {
      kind: 'slow',
      showSplash: true,
      title: SPLASH_COPY.title,
      message: SPLASH_COPY.restoring,
      hint: SPLASH_COPY.slowHint,
    };
  }
  return {
    kind: 'restoring',
    showSplash: true,
    title: SPLASH_COPY.title,
    message: SPLASH_COPY.restoring,
  };
}

export function restoreViewState(input: RestoreInput): RestoreViewState {
  switch (input.phase) {
    case 'restoring':
      return restoringSplashState(input.startedAt ?? input.now, input.now);
    case 'signed-in':
      return {
        kind: 'signed-in',
        showSplash: false,
        title: SPLASH_COPY.title,
        message: '',
        ...(typeof input.did === 'string' && input.did.length > 0 ? { did: input.did } : {}),
      };
    case 'signed-out':
      return {
        kind: 'signed-out',
        showSplash: false,
        title: SPLASH_COPY.title,
        message: '',
      };
    case 'error':
      return {
        kind: 'error',
        showSplash: false,
        title: SPLASH_COPY.title,
        message: SPLASH_COPY.error,
        errorCode: SPLASH_COPY.errorCode,
      };
  }
}

export function splashStateFromPhase(
  phase: RestorePhase,
  now: number,
  startedAt?: number,
  did?: string,
): RestoreViewState {
  return restoreViewState({
    phase,
    now,
    ...(startedAt !== undefined ? { startedAt } : {}),
    ...(did !== undefined ? { did } : {}),
  });
}
