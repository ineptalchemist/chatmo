// Lightweight scheduled expiry cleanup for persisted web-BFF sessions.
// Tests: expiry-worker.unit.test.ts.
import { mapBounded } from './list';
import { sessionStore } from './stores';
import { createSpaceService } from './space';

export const DEFAULT_EXPIRY_SWEEP_MS = 30 * 60 * 1000;

export interface ExpiryWorkerOptions {
  keys?: () => string[];
  cleanup?: (did: string) => Promise<unknown>;
  intervalMs?: number;
  warn?: (message: string) => void;
  setIntervalFn?: typeof setInterval;
  clearIntervalFn?: typeof clearInterval;
}

export interface ExpiryWorker {
  stop(): void;
  runOnce(): Promise<void>;
}

export function startExpiryWorker(options: ExpiryWorkerOptions = {}): ExpiryWorker {
  const keys = options.keys ?? (() => sessionStore.keys());
  let defaultService: ReturnType<typeof createSpaceService> | undefined;
  const cleanup = options.cleanup ?? ((did: string) => {
    defaultService ??= createSpaceService();
    return defaultService.cleanupExpiredFor(did);
  });
  const intervalMs = options.intervalMs ?? DEFAULT_EXPIRY_SWEEP_MS;
  const warn = options.warn ?? ((message) => console.warn(message));
  const setTimer = options.setIntervalFn ?? setInterval;
  const clearTimer = options.clearIntervalFn ?? clearInterval;
  let running = false;
  let timer: ReturnType<typeof setInterval> | undefined;

  async function runOnce(): Promise<void> {
    if (running) return;
    running = true;
    try {
      const subjects = keys();
      await mapBounded(subjects, 2, async (did) => {
        try {
          await cleanup(did);
        } catch {
          warn('chatmo: expiry sweep skipped an unavailable session');
        }
      });
    } catch {
      warn('chatmo: expiry sweep could not enumerate sessions');
    } finally {
      running = false;
    }
  }

  if (intervalMs > 0 && Number.isFinite(intervalMs)) {
    timer = setTimer(() => { void runOnce(); }, intervalMs);
    timer.unref?.();
  }
  return {
    runOnce,
    stop() {
      if (timer !== undefined) clearTimer(timer);
      timer = undefined;
    },
  };
}
