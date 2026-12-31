// Hardened outbound HTTP for the confidential OAuth client
// (@atproto/oauth-client-node): metadata discovery, PAR, token/revocation,
// session XRPC requests (including authenticated blob uploads/downloads) and
// the default handle resolver. Reuses the same HTTPS-only, port-443,
// public-IP/DNS-pinned policy as safe-outbound-fetch.ts, with POST support,
// bodies and a bounded cross-origin-aware redirect policy.
// Tests: safe-oauth-fetch.unit.test.ts.
import {
  REDIRECT_STATUSES,
  SAFE_FETCH_MAX_CONCURRENT_LOOKUPS,
  abortError,
  assertResponseSizeAllowed,
  capResponseBody,
  combineAbortSignals,
  combineRequestSignals,
  createBoundedLookup,
  defaultLookup,
  resolvePinnedTarget,
  sendPinnedHttpsRequest,
  validateOutboundUrl,
  withAbort,
  type PinnedAddress,
  type SafeFetchResponse,
} from './safe-outbound-fetch';

export type SafeOAuthFetch = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export type SafeOAuthMethod = 'GET' | 'HEAD' | 'POST';

export interface SafeOAuthFetchRequest {
  url: URL;
  host: string;
  addresses: PinnedAddress[];
  method: SafeOAuthMethod;
  headers: Record<string, string>;
  body?: Uint8Array;
  signal?: AbortSignal;
}

export type SafeOAuthTransport = (request: SafeOAuthFetchRequest) => Promise<SafeFetchResponse>;

export interface SafeOAuthFetchOptions {
  lookup?: (hostname: string) => Promise<PinnedAddress[]>;
  transport?: SafeOAuthTransport;
  timeoutMs?: number;
  maxBytes?: number;
  maxConcurrentLookups?: number;
  maxRedirects?: number;
}

// 120 s: authenticated XRPC blob uploads/downloads up to MAX_MEDIA_BLOB_BYTES
// (10 MiB) run through this fetch and share one DNS+connect+upload+download
// deadline; 120 s covers a 10 MiB transfer at roughly 0.7 Mbps while remaining
// a hard deadline. Public lookups keep the tighter 10 s SAFE_FETCH_TIMEOUT_MS.
export const SAFE_OAUTH_FETCH_TIMEOUT_MS = 120_000;
// 16 MiB: generous enough for authenticated XRPC blob uploads/downloads that
// run through the OAuth session fetch, while still bounding an untrusted
// endpoint (metadata/token documents are much smaller).
export const SAFE_OAUTH_FETCH_MAX_BYTES = 16 * 1024 * 1024;
export const SAFE_OAUTH_FETCH_MAX_CONCURRENT_LOOKUPS = SAFE_FETCH_MAX_CONCURRENT_LOOKUPS;
export const SAFE_OAUTH_FETCH_MAX_REDIRECTS = 5;

const ALLOWED_METHODS = new Set<SafeOAuthMethod>(['GET', 'HEAD', 'POST']);
const FORBIDDEN_REQUEST_HEADERS = new Set([
  'host',
  'connection',
  'content-length',
  'transfer-encoding',
]);
const SENSITIVE_REDIRECT_HEADERS = [
  'authorization',
  'dpop',
  'cookie',
  'proxy-authorization',
] as const;

function sanitizeHeaders(
  headers: HeadersInit | undefined,
  url: URL,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (headers) {
    new Headers(headers).forEach((value, name) => {
      const lower = name.toLowerCase();
      if (FORBIDDEN_REQUEST_HEADERS.has(lower)) return;
      if (lower === 'accept-encoding') return;
      out[lower] = value;
    });
  }
  out['accept-encoding'] = 'identity';
  out.host = url.host;
  return out;
}

function stripSensitiveHeaders(headers: Record<string, string>): void {
  for (const name of SENSITIVE_REDIRECT_HEADERS) delete headers[name];
}

async function readBody(
  input: string | URL | Request,
  init: RequestInit | undefined,
  signal: AbortSignal | undefined,
): Promise<Uint8Array | undefined> {
  let raw: BodyInit | null | undefined = init?.body;
  if (raw === undefined && input instanceof Request && input.body !== null) {
    raw = new Uint8Array(await withAbort(input.arrayBuffer(), signal));
  }
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === 'string') return new TextEncoder().encode(raw);
  if (raw instanceof URLSearchParams) return new TextEncoder().encode(raw.toString());
  if (raw instanceof Blob) {
    return new Uint8Array(await withAbort(raw.arrayBuffer(), signal));
  }
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (ArrayBuffer.isView(raw)) {
    return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  }
  throw new Error('unsupported outbound request body');
}

function destruct(response: SafeFetchResponse): void {
  response.body?.destroy();
}

function buildResponse(
  response: SafeFetchResponse,
  url: URL,
  redirected: boolean,
  maxBytes: number,
  method: SafeOAuthMethod,
): Response {
  if (response.status < 200 || response.status > 599) {
    destruct(response);
    throw new Error('invalid outbound HTTP response');
  }
  const emptyBody =
    method === 'HEAD' ||
    response.status === 204 ||
    response.status === 205 ||
    response.status === 304;
  try {
    if (!emptyBody) assertResponseSizeAllowed(response.headers, maxBytes);
  } catch (error) {
    destruct(response);
    throw error;
  }
  let body: ReadableStream<Uint8Array> | null = null;
  if (emptyBody) {
    destruct(response);
  } else if (response.body) {
    body = capResponseBody(response.body, maxBytes);
  }
  let result: Response;
  try {
    result = new Response(body, {
      status: response.status,
      statusText: response.statusText ?? '',
      headers: response.headers,
    });
  } catch (error) {
    destruct(response);
    if (body) {
      void body.cancel(error).catch(() => {
        /* stream already closed/errored */
      });
    }
    throw error;
  }
  // The SDK checks response.redirected/origin after redirects (e.g. to decide
  // whether a 401 came from the token's resource server); keep fetch semantics.
  Object.defineProperty(result, 'url', { value: url.href, configurable: true });
  if (redirected) {
    Object.defineProperty(result, 'redirected', { value: true, configurable: true });
  }
  return result;
}

const defaultTransport: SafeOAuthTransport = (request) => sendPinnedHttpsRequest(request);

export function createSafeOAuthFetch(options: SafeOAuthFetchOptions = {}): SafeOAuthFetch {
  const lookup = createBoundedLookup(
    options.lookup ?? defaultLookup,
    options.maxConcurrentLookups ?? SAFE_OAUTH_FETCH_MAX_CONCURRENT_LOOKUPS,
  );
  const transport = options.transport ?? defaultTransport;
  const timeoutMs = options.timeoutMs ?? SAFE_OAUTH_FETCH_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? SAFE_OAUTH_FETCH_MAX_BYTES;
  const maxRedirects = options.maxRedirects ?? SAFE_OAUTH_FETCH_MAX_REDIRECTS;

  return async (input, init) => {
    const callerSignal = combineRequestSignals(input, init);
    const signal = combineAbortSignals(timeoutMs, callerSignal);
    if (signal?.aborted) throw abortError();

    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = (
      init?.method ?? (input instanceof Request ? input.method : 'GET')
    ).toUpperCase();
    if (!ALLOWED_METHODS.has(method as SafeOAuthMethod)) {
      throw new Error('method not allowed for outbound request');
    }
    const outboundMethod = method as SafeOAuthMethod;
    const headersInput =
      init?.headers ?? (input instanceof Request ? input.headers : undefined);
    let currentUrl = validateOutboundUrl(rawUrl);
    const body = await readBody(input, init, signal);
    if (signal?.aborted) throw abortError();
    if ((outboundMethod === 'GET' || outboundMethod === 'HEAD') && body !== undefined) {
      throw new Error('body not allowed for outbound GET/HEAD');
    }
    let currentHeaders = sanitizeHeaders(headersInput, currentUrl);
    if (
      init?.body instanceof URLSearchParams &&
      currentHeaders['content-type'] === undefined
    ) {
      currentHeaders['content-type'] = 'application/x-www-form-urlencoded;charset=UTF-8';
    }
    const redirectMode =
      init?.redirect ?? (input instanceof Request ? input.redirect : 'follow');

    let redirected = false;
    let redirects = 0;
    for (;;) {
      const { host, addresses } = await resolvePinnedTarget(currentUrl, lookup, signal);
      const response = await withAbort(
        transport({
          url: currentUrl,
          host,
          addresses,
          method: outboundMethod,
          headers: currentHeaders,
          ...(body !== undefined ? { body } : {}),
          ...(signal ? { signal } : {}),
        }),
        signal,
        destruct,
      );
      if (response.status < 200 || response.status > 599) {
        destruct(response);
        throw new Error('invalid outbound HTTP response');
      }
      if (REDIRECT_STATUSES.has(response.status)) {
        if (redirectMode === 'manual') {
          return buildResponse(response, currentUrl, redirected, maxBytes, outboundMethod);
        }
        if (redirectMode === 'error') {
          destruct(response);
          throw new Error('outbound redirect blocked');
        }
        if (outboundMethod !== 'GET' && outboundMethod !== 'HEAD') {
          destruct(response);
          throw new Error('outbound redirect blocked for non-GET/HEAD request');
        }
        const location = response.headers.get('location');
        if (!location) {
          destruct(response);
          throw new Error('outbound redirect missing location');
        }
        if (redirects >= maxRedirects) {
          destruct(response);
          throw new Error('too many outbound redirects');
        }
        let nextUrl: URL;
        try {
          const resolved = new URL(location, currentUrl).href;
          nextUrl = validateOutboundUrl(resolved);
        } catch (error) {
          destruct(response);
          throw error;
        }
        destruct(response);
        if (nextUrl.origin !== currentUrl.origin) {
          stripSensitiveHeaders(currentHeaders);
        }
        currentHeaders = { ...currentHeaders, host: nextUrl.host, 'accept-encoding': 'identity' };
        currentUrl = nextUrl;
        redirected = true;
        redirects += 1;
        continue;
      }
      return buildResponse(response, currentUrl, redirected, maxBytes, outboundMethod);
    }
  };
}

export const safeOAuthFetch: SafeOAuthFetch = createSafeOAuthFetch();
