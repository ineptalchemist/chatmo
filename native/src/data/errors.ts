// Native data-layer failure classification, fetch timeouts and bounded retry
// (D38). Wraps the shared D34/D39 access-error contract so a definitive denial
// is never confused with a scope/auth or transient failure. Never logs URLs,
// tokens or response bodies; summaries carry only name/kind/code/status.
// Tests: native/test/data-errors.test.ts.
import {
  classifySpaceAccessError,
  type SpaceAccessErrorKind,
} from '../../../shared/mutual-rules';
import type { FetchLike } from '../handle-resolver';

export type FailureKind = SpaceAccessErrorKind;

export interface FailureInfo {
  kind: FailureKind;
  code: string;
  status?: number;
}

export const DEFAULT_FETCH_TIMEOUT_MS = 15_000;
export const DEFAULT_RETRY_ATTEMPTS = 3;
export const MAX_RETRY_ATTEMPTS = 5;
export const DEFAULT_RETRY_BASE_DELAY_MS = 200;
export const DEFAULT_RETRY_MAX_DELAY_MS = 2_000;

export class DataLayerError extends Error {
  readonly kind: FailureKind;
  readonly code: string;
  readonly status?: number;

  constructor(
    kind: FailureKind,
    code: string,
    message: string,
    options?: { cause?: unknown; status?: number },
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'DataLayerError';
    this.kind = kind;
    this.code = code;
    if (options?.status !== undefined) this.status = options.status;
  }
}

export class RequestTimeoutError extends DataLayerError {
  constructor() {
    super('transient', 'RequestTimeout', 'Request timed out');
    this.name = 'RequestTimeoutError';
  }
}

function abortReason(signal: AbortSignal): Error {
  if (signal.reason instanceof Error) return signal.reason;
  const error = new Error('Aborted');
  error.name = 'AbortError';
  return error;
}

function withStatus(info: { kind: FailureKind; code: string; status?: number }): FailureInfo {
  const result: FailureInfo = { kind: info.kind, code: info.code };
  if (typeof info.status === 'number') result.status = info.status;
  return result;
}

/** Classify an error into definitive denial, auth/scope, transient or unknown. */
export function classifyFailure(error: unknown): FailureInfo {
  if (error instanceof DataLayerError) {
    return withStatus({ kind: error.kind, code: error.code, ...(error.status !== undefined ? { status: error.status } : {}) });
  }
  if (error instanceof Error && error.name === 'TimeoutError') {
    return { kind: 'transient', code: 'RequestTimeout' };
  }
  if (error instanceof Error && error.name === 'AbortError') {
    return { kind: 'transient', code: 'Aborted' };
  }
  const shared = classifySpaceAccessError(error);
  if (shared.kind !== 'unknown') return withStatus(shared);
  if (error && typeof error === 'object') {
    const candidate = error as { error?: unknown; code?: unknown; status?: unknown };
    const code = typeof candidate.error === 'string'
      ? candidate.error
      : typeof candidate.code === 'string'
        ? candidate.code
        : '';
    const status = typeof candidate.status === 'number' ? candidate.status : undefined;
    // PDS/XRPC record errors use this code with a 400 status, which the
    // shared space-access classifier deliberately leaves as unknown.
    if (code === 'RecordNotFound') {
      return withStatus({ kind: 'definitive-denial', code, ...(status !== undefined ? { status } : {}) });
    }
  }
  return withStatus(shared);
}

export function isDefinitiveDenial(error: unknown): boolean {
  return classifyFailure(error).kind === 'definitive-denial';
}

export function isScopeOrAuth(error: unknown): boolean {
  return classifyFailure(error).kind === 'scope-or-auth';
}

export function isTransient(error: unknown): boolean {
  return classifyFailure(error).kind === 'transient';
}

export function isRetryableFailure(error: unknown): boolean {
  const info = classifyFailure(error);
  return info.kind === 'transient' && info.code !== 'Aborted' && info.code !== 'Canceled';
}

export function isNotFoundFailure(error: unknown): boolean {
  if (error && typeof error === 'object') {
    const candidate = error as { error?: unknown; code?: unknown; status?: unknown };
    if (candidate.error === 'RecordNotFound' || candidate.code === 'RecordNotFound') return true;
    if (candidate.error === 'NotFound' || candidate.code === 'NotFound') return true;
    if (candidate.status === 404) return true;
  }
  return false;
}

/** Safe structured summary for local state/UI: no message, URL, token or body. */
export function errorSummary(error: unknown): {
  name: string;
  kind: FailureKind;
  code: string;
  status?: number;
} {
  const name = error instanceof Error && error.name ? error.name : 'UnknownError';
  return { name, ...classifyFailure(error) };
}

export interface FetchTimeoutOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
}

/**
 * Fetch with an AbortController timeout, optionally linked to a caller signal.
 * A timeout throws RequestTimeoutError (transient); caller aborts propagate.
 */
export async function fetchWithTimeout(
  fetchFn: FetchLike,
  input: string | URL | Request,
  init: RequestInit = {},
  options: FetchTimeoutOptions = {},
): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
  const callerSignal = options.signal;
  if (callerSignal?.aborted) throw abortReason(callerSignal);
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, Math.max(1, timeoutMs));
  const onAbort = () => controller.abort();
  callerSignal?.addEventListener('abort', onAbort, { once: true });
  try {
    // Detached call keeps browsers' fetch from seeing a config object as `this`.
    return await fetchFn(input, { ...init, signal: controller.signal });
  } catch (error) {
    if (callerSignal?.aborted) throw abortReason(callerSignal);
    if (timedOut) throw new RequestTimeoutError();
    throw error;
  } finally {
    clearTimeout(timer);
    callerSignal?.removeEventListener('abort', onAbort);
  }
}

export interface RetryEvent {
  attempt: number;
  nextAttempt: number;
  delayMs: number;
  kind: FailureKind;
  code: string;
}

export interface RetryOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  isRetryable?: (error: unknown) => boolean;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  signal?: AbortSignal;
  onRetry?: (event: RetryEvent) => void;
}

function clampAttempts(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return DEFAULT_RETRY_ATTEMPTS;
  return Math.max(1, Math.min(MAX_RETRY_ATTEMPTS, Math.floor(value)));
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortReason(signal));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortReason(signal as AbortSignal));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Run `fn(attempt)` with bounded exponential backoff. Only transient failures
 * retry by default; maxAttempts is clamped to 1..5.
 */
export async function withRetry<T>(
  fn: (attempt: number) => Promise<T>,
  options: RetryOptions = {},
): Promise<T> {
  const maxAttempts = clampAttempts(options.maxAttempts);
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS);
  const maxDelayMs = Math.max(baseDelayMs, options.maxDelayMs ?? DEFAULT_RETRY_MAX_DELAY_MS);
  const shouldRetry = options.isRetryable ?? isRetryableFailure;
  const sleep = options.sleep ?? defaultSleep;

  for (let attempt = 1; ; attempt += 1) {
    if (options.signal?.aborted) throw abortReason(options.signal);
    try {
      return await fn(attempt);
    } catch (error) {
      if (attempt >= maxAttempts || !shouldRetry(error)) throw error;
      const delayMs = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      const info = classifyFailure(error);
      options.onRetry?.({
        attempt,
        nextAttempt: attempt + 1,
        delayMs,
        kind: info.kind,
        code: info.code,
      });
      if (delayMs > 0) await sleep(delayMs, options.signal);
      else if (options.signal?.aborted) throw abortReason(options.signal);
    }
  }
}
