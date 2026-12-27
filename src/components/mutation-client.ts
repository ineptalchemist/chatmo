// Shared same-origin mutation request transport with optimistic lifecycle.
// Callers own DOM rendering and result validation; this helper owns request
// headers, timeout/parent abort linkage, pending/error rollback and submission.

export const MUTATION_HEADERS = {
  accept: 'application/json',
  'x-chatmo-mutation': '1',
} as const;

export interface MutationRequestOptions<T> {
  action: string | URL;
  body: BodyInit;
  signal?: AbortSignal;
  timeoutMs: number;
  fallbackError: string;
  validate: (payload: unknown) => payload is T;
  validStatuses?: readonly number[];
  pending?: () => void;
  success?: (result: T) => void;
  rollback?: (error: Error) => void;
  finally?: () => void;
  fetcher?: typeof fetch;
}

export interface MutationResponse<T> {
  result: T;
  payload: unknown;
  message: string | null;
  response: Response;
}

export async function mutationJson(
  response: Response,
): Promise<{ payload: unknown; message: string | null }> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    // Non-JSON gateways and auth redirects use the caller's fixed fallback.
  }
  const message =
    payload && typeof payload === 'object' &&
    typeof (payload as { message?: unknown }).message === 'string'
      ? (payload as { message: string }).message
      : null;
  return { payload, message };
}

function requestAbort(signal: AbortSignal | undefined, timeoutMs: number) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  const timer = globalThis.setTimeout(abort, timeoutMs);
  return {
    signal: controller.signal,
    cleanup() {
      globalThis.clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    },
  };
}

export async function submitMutation<T>(
  options: MutationRequestOptions<T>,
): Promise<MutationResponse<T>> {
  const statuses = options.validStatuses ?? [200, 201];
  const request = requestAbort(options.signal, options.timeoutMs);
  options.pending?.();
  try {
    const response = await (options.fetcher ?? fetch)(options.action, {
      method: 'POST',
      body: options.body,
      credentials: 'same-origin',
      headers: MUTATION_HEADERS,
      signal: request.signal,
    });
    const { payload, message } = await mutationJson(response);
    if (!statuses.includes(response.status) || !options.validate(payload)) {
      throw new Error(message ?? options.fallbackError);
    }
    options.success?.(payload);
    return { result: payload, payload, message, response };
  } catch (error) {
    const failure =
      error instanceof Error && error.name !== 'AbortError'
        ? error
        : new Error(options.fallbackError);
    options.rollback?.(failure);
    throw failure;
  } finally {
    request.cleanup();
    options.finally?.();
  }
}
