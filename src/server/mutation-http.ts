// D44 canonical JSON mutation boundary: same-origin negotiation and fixed errors.
// Tests: mutation-http.unit.test.ts; used by mutation pages and comment reads.
const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'private, no-store',
};

import { loadConfig } from './config';

function configuredOrigin(): string | null {
  try {
    return loadConfig().origin;
  } catch {
    return null;
  }
}

export function isSameOrigin(request: Request, expectedOrigin?: string): boolean {
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') return false;
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    const parsedOrigin = new URL(origin).origin;
    if (parsedOrigin === new URL(request.url).origin) return true;
    const configured = expectedOrigin ?? configuredOrigin();
    return configured !== null && parsedOrigin === configured;
  } catch {
    return false;
  }
}

export function isEnhancedMutationRequest(request: Request): boolean {
  const accept = (request.headers.get('accept') ?? '').toLowerCase();
  return (
    accept.split(',').some((part) => part.trim().split(';', 1)[0] === 'application/json') &&
    request.headers.get('x-chatmo-mutation') === '1'
  );
}

export function mutationJson(
  status: number,
  body: Record<string, unknown>,
  extra: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...JSON_HEADERS, ...extra },
  });
}

const ERROR_STATUS: Readonly<Record<string, number>> = {
  PayloadError: 400,
  InvalidRequest: 400,
  LexValidationError: 400,
  Unauthorized: 401,
  Forbidden: 403,
  NotFound: 404,
  MutationConflictError: 409,
  Gone: 410,
  PayloadTooLargeError: 413,
  ServiceUnavailable: 503,
};

const STATUS_BODIES: Readonly<Record<number, readonly [string, string]>> = {
  400: ['InvalidRequest', 'invalid request'],
  401: ['Unauthorized', 'sign in required'],
  403: ['Forbidden', 'request not allowed'],
  404: ['NotFound', 'resource not found'],
  409: ['Conflict', 'submission id already used'],
  410: ['Gone', 'resource has expired'],
  413: ['PayloadTooLarge', 'request body too large'],
  503: ['ServiceUnavailable', 'service unavailable'],
  500: ['InternalError', 'request failed'],
};

export function mutationErrorStatus(error: unknown): number {
  if (!error || typeof error !== 'object') return 500;
  const candidate = error as { name?: unknown; status?: unknown; error?: unknown; message?: unknown };
  if (typeof candidate.status === 'number' && candidate.status in STATUS_BODIES) {
    return candidate.status;
  }
  if (typeof candidate.name === 'string' && ERROR_STATUS[candidate.name]) {
    return ERROR_STATUS[candidate.name] as number;
  }
  const message = typeof candidate.message === 'string' ? candidate.message : '';
  if (message.startsWith('invalid story URI') || message === 'invalid story reference') return 400;
  if (message === 'sign-in session unavailable') return 401;
  if (message === 'not a mutual' || message === 'only mutuals can comment on this story') return 403;
  if (message === 'story not found') return 404;
  if (message === 'story reference mismatch') return 409;
  if (message === 'story has expired') return 410;
  if (typeof candidate.error === 'string') {
    if (candidate.error === 'InvalidRequest') return 400;
    if (['SpaceNotFound', 'RecordNotFound', 'NotFound'].includes(candidate.error)) return 404;
    if (['Forbidden', 'PermissionDenied', 'AccessDenied'].includes(candidate.error)) return 403;
    if (['AuthenticationRequired', 'Unauthorized'].includes(candidate.error)) return 401;
    if (['RecordAlreadyExists', 'Conflict'].includes(candidate.error)) return 409;
  }
  return 500;
}

export function mutationErrorJson(error: unknown): Response {
  const status = mutationErrorStatus(error);
  const [code, message] = STATUS_BODIES[status] ?? STATUS_BODIES[500]!;
  return mutationJson(status, { error: code, message });
}
