// Hardened outbound HTTP for server-side lookups of user-controlled URLs
// (public PDS profiles/avatars, DID documents, service-auth issuer documents).
// Only public HTTPS GET/HEAD is allowed; redirects are rejected; the validated
// DNS answers are pinned for the actual socket connection, so a second DNS
// answer cannot rebind the request to a private address. Response bodies are
// capped and DNS lookups share a bounded concurrency gate.
// Tests: safe-outbound-fetch.unit.test.ts.
import { lookup as dnsLookup } from 'node:dns/promises';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';

export type SafeFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface PinnedAddress {
  address: string;
  family: 4 | 6;
}

export interface SafeFetchRequest {
  url: URL;
  host: string;
  addresses: PinnedAddress[];
  method: 'GET' | 'HEAD';
  headers: Record<string, string>;
  signal?: AbortSignal;
}

export interface SafeFetchResponse {
  status: number;
  statusText?: string;
  headers: Headers;
  body: Readable | null;
}

export type SafeFetchTransport = (request: SafeFetchRequest) => Promise<SafeFetchResponse>;

export interface SafeOutboundFetchOptions {
  lookup?: (hostname: string) => Promise<PinnedAddress[]>;
  transport?: SafeFetchTransport;
  /** Hard deadline for the whole lookup when no shorter caller signal is given. */
  timeoutMs?: number;
  /** Maximum response body bytes accepted (declared length and streamed bytes). */
  maxBytes?: number;
  /** Maximum concurrent DNS lookups (default 8; default lookup uses libuv getaddrinfo). */
  maxConcurrentLookups?: number;
}

export const SAFE_FETCH_TIMEOUT_MS = 10_000;
// Fetch defines only these statuses as redirects; other 3xx responses (300,
// 304, 305, ...) are ordinary responses and are returned as-is.
export const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);
// 8 MiB: comfortably above MAX_AVATAR_BYTES (2 MiB) so the same fetch can serve
// profile records (64 KiB callers cap tighter) and avatar bytes, while still
// bounding a hostile public PDS.
export const SAFE_FETCH_MAX_BYTES = 8 * 1024 * 1024;
export const SAFE_FETCH_MAX_CONCURRENT_LOOKUPS = 8;

// Non-public IPv4 ranges: loopback, private, CGNAT, link-local, documentation,
// benchmarking and multicast/reserved space.
const BLOCKED_IPS = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  BLOCKED_IPS.addSubnet(network, prefix, 'ipv4');
}
// Non-public IPv6 ranges. IPv4-compatible (::/96), NAT64 (64:ff9b::/96) and
// 6to4 (2002::/16) can embed an IPv4 address in hex or expanded form; block
// the whole prefix rather than matching only dotted IPv4-mapped strings.
for (const [network, prefix] of [
  ['::', 96],
  ['::ffff:0:0:0', 96],
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['100::', 64],
  ['2001:0::', 32],
  ['2001:2::', 48],
  ['2001:10::', 28],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
  ['fec0::', 10],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  BLOCKED_IPS.addSubnet(network, prefix, 'ipv6');
}
// IPv4-mapped IPv6 (::ffff:0:0/96) is checked on its own: Node's BlockList
// matches IPv4 lookups against mapped IPv6 rules, so adding it to BLOCKED_IPS
// would block every IPv4 address. Fail closed on all mapped forms instead of
// matching only dotted ones. (IPv4-translated ::ffff:0:0:0/96 does not alias
// IPv4 lookups and is in BLOCKED_IPS above.)
const MAPPED_IPV6 = new BlockList();
MAPPED_IPV6.addSubnet('::ffff:0:0', 96, 'ipv6');

export function isPublicIp(address: string): boolean {
  const bare = address.includes('%') ? address.slice(0, address.indexOf('%')) : address;
  const family = isIP(bare);
  if (family === 4) return !BLOCKED_IPS.check(bare, 'ipv4');
  if (family === 6) {
    if (MAPPED_IPV6.check(bare, 'ipv6')) return false;
    return !BLOCKED_IPS.check(bare, 'ipv6');
  }
  return false;
}

// Only headers that are harmless on an unauthenticated lookup. Never forward
// cookies, authorization or proxy credentials to a URL supplied by a member.
const ALLOWED_HEADERS = new Set(['accept', 'user-agent']);

export function abortError(): Error {
  const error = new Error('The operation was aborted');
  error.name = 'AbortError';
  return error;
}

// Rejects with AbortError when the signal fires, and always keeps the
// underlying promise observed so a rejection after abort cannot surface as an
// unhandledRejection. A value that resolves after abort is handed to
// onLateValue (callers still own transport responses, so they destroy them).
export function withAbort<T>(
  promise: Promise<T>,
  signal?: AbortSignal,
  onLateValue?: (value: T) => void,
): Promise<T> {
  if (!signal) return promise;
  const consumeLate = (value: T) => {
    try {
      onLateValue?.(value);
    } catch {
      /* late cleanup must not throw into an unobserved handler */
    }
  };
  if (signal.aborted) {
    promise.then(consumeLate, () => {});
    return Promise.reject(abortError());
  }
  return new Promise<T>((resolve, reject) => {
    let aborted = false;
    const onAbort = () => {
      aborted = true;
      reject(abortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        if (aborted) {
          consumeLate(value);
          return;
        }
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', onAbort);
        if (aborted) return;
        reject(error);
      },
    );
  });
}

export function normalizeHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/^\[|\]$/g, '');
}

export async function defaultLookup(hostname: string): Promise<PinnedAddress[]> {
  const entries = await dnsLookup(hostname, { all: true, verbatim: true });
  return entries.map((entry) => ({
    address: entry.address,
    family: entry.family === 6 ? 6 : 4,
  }));
}

export type LookupFn = (hostname: string) => Promise<PinnedAddress[]>;

interface LookupWaiter {
  resolve: () => void;
  reject: (error: Error) => void;
  signal?: AbortSignal;
  onAbort?: () => void;
}

// Bounds concurrent DNS lookups (the default lookup runs on libuv's thread
// pool). Queued lookups abort immediately; a running lookup releases its slot
// when it settles, even if the caller already aborted.
export function createBoundedLookup(
  lookup: LookupFn,
  maxConcurrent: number,
): (hostname: string, signal?: AbortSignal) => Promise<PinnedAddress[]> {
  const limit =
    maxConcurrent === Infinity
      ? Infinity
      : Number.isFinite(maxConcurrent)
        ? Math.max(1, Math.floor(maxConcurrent))
        : 1;
  let active = 0;
  const queue: LookupWaiter[] = [];
  const pump = () => {
    while (active < limit && queue.length > 0) {
      const waiter = queue.shift()!;
      if (waiter.signal && waiter.onAbort) {
        waiter.signal.removeEventListener('abort', waiter.onAbort);
      }
      if (waiter.signal?.aborted) {
        waiter.reject(abortError());
        continue;
      }
      active += 1;
      waiter.resolve();
    }
  };
  return async (hostname, signal) => {
    if (signal?.aborted) throw abortError();
    await new Promise<void>((resolve, reject) => {
      if (active < limit) {
        active += 1;
        resolve();
        return;
      }
      const waiter: LookupWaiter = { resolve, reject, ...(signal ? { signal } : {}) };
      if (signal) {
        waiter.onAbort = () => {
          const index = queue.indexOf(waiter);
          if (index !== -1) queue.splice(index, 1);
          reject(abortError());
        };
        signal.addEventListener('abort', waiter.onAbort, { once: true });
      }
      queue.push(waiter);
    });
    try {
      return await lookup(hostname);
    } finally {
      active -= 1;
      pump();
    }
  };
}

export function combineRequestSignals(
  input: string | URL | Request,
  init?: RequestInit,
): AbortSignal | undefined {
  const inputSignal = input instanceof Request ? input.signal : undefined;
  const initSignal = init?.signal ?? undefined;
  if (inputSignal && initSignal) return AbortSignal.any([inputSignal, initSignal]);
  return initSignal ?? inputSignal;
}

export function combineAbortSignals(
  timeoutMs: number,
  ...signals: Array<AbortSignal | undefined>
): AbortSignal | undefined {
  const combined = signals.filter((signal): signal is AbortSignal => signal !== undefined);
  if (timeoutMs > 0) combined.push(AbortSignal.timeout(timeoutMs));
  if (combined.length === 0) return undefined;
  if (combined.length === 1) return combined[0];
  return AbortSignal.any(combined);
}

export function validateOutboundUrl(rawUrl: string): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error('invalid outbound URL');
  }
  if (url.protocol !== 'https:') throw new Error('https required');
  if (url.port && url.port !== '443') throw new Error('default https port required');
  if (url.username || url.password) throw new Error('credentials not allowed in outbound URL');
  const host = normalizeHostname(url.hostname);
  const bareHost = host.endsWith('.') ? host.slice(0, -1) : host;
  if (!host || host.includes('%') || bareHost === 'localhost' || bareHost.endsWith('.localhost')) {
    throw new Error('blocked outbound host');
  }
  return url;
}

export async function resolvePinnedTarget(
  url: URL,
  lookup: (hostname: string, signal?: AbortSignal) => Promise<PinnedAddress[]>,
  signal?: AbortSignal,
): Promise<{ host: string; addresses: PinnedAddress[] }> {
  const host = normalizeHostname(url.hostname);
  const literalFamily = isIP(host);
  if (literalFamily === 4 || literalFamily === 6) {
    if (!isPublicIp(host)) throw new Error('blocked outbound address');
    return { host, addresses: [{ address: host, family: literalFamily }] };
  }
  const addresses = await withAbort(lookup(host, signal), signal);
  if (addresses.length === 0 || addresses.some((entry) => !isPublicIp(entry.address))) {
    throw new Error('blocked outbound address');
  }
  return { host, addresses };
}

function headersToRecord(headers: HeadersInit | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) return out;
  const normalized = new Headers(headers);
  normalized.forEach((value, name) => {
    if (ALLOWED_HEADERS.has(name.toLowerCase())) out[name.toLowerCase()] = value;
  });
  return out;
}

export function responseHeaders(
  raw: HeadersInit | Record<string, string | string[] | undefined>,
): Headers {
  if (raw instanceof Headers) return new Headers(raw);
  const out = new Headers();
  for (const [name, value] of Object.entries(raw)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const entry of value) out.append(name, entry);
    } else {
      out.append(name, value);
    }
  }
  return out;
}

export function assertResponseSizeAllowed(headers: Headers, maxBytes: number): void {
  const declared = headers.get('content-length');
  if (declared === null) return;
  const length = Number(declared);
  if (Number.isFinite(length) && length > maxBytes) {
    throw new Error('response exceeds byte limit');
  }
}

// Wraps a Node response body in a web stream that errors when more than
// maxBytes are read, cancelling the underlying Node stream so it stops
// downloading.
export function capResponseBody(
  body: Readable,
  maxBytes: number,
): ReadableStream<Uint8Array> {
  const source = Readable.toWeb(body) as unknown as NodeReadableStream<Uint8Array>;
  const reader = source.getReader();
  let total = 0;
  let finished = false;
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        for (;;) {
          let result: ReadableStreamReadResult<Uint8Array>;
          try {
            result = await reader.read();
          } catch (error) {
            finished = true;
            controller.error(error);
            return;
          }
          if (result.done) {
            finished = true;
            controller.close();
            return;
          }
          const value = result.value;
          if (!value || value.byteLength === 0) continue;
          total += value.byteLength;
          if (total > maxBytes) {
            finished = true;
            try {
              await reader.cancel();
            } catch {
              /* stream already closed/errored */
            }
            controller.error(new Error('response exceeds byte limit'));
            return;
          }
          controller.enqueue(value);
          return;
        }
      },
      async cancel(reason) {
        if (finished) return;
        finished = true;
        try {
          await reader.cancel(reason);
        } catch {
          /* stream already closed/errored */
        }
      },
    },
    { highWaterMark: 1 },
  );
}

export type PinnedLookup = (
  hostname: string,
  options: { all?: boolean } | undefined,
  callback: (
    error: NodeJS.ErrnoException | null,
    address: string | PinnedAddress[],
    family?: number,
  ) => void,
) => void;

// Node's socket lookup, already resolved by the caller. No DNS query happens
// here: the connection can only reach the addresses validated up front.
export function createPinnedLookup(addresses: readonly PinnedAddress[]): PinnedLookup {
  const pinned = addresses.map((entry) => ({ ...entry }));
  if (pinned.length === 0) throw new Error('pinned lookup requires an address');
  return (_hostname, options, callback) => {
    if (options?.all) {
      callback(null, pinned);
    } else {
      const first = pinned[0]!;
      callback(null, first.address, first.family);
    }
  };
}

export interface PinnedHttpsRequest {
  url: URL;
  host: string;
  addresses: PinnedAddress[];
  method: string;
  headers: Record<string, string>;
  body?: Uint8Array;
  signal?: AbortSignal;
}

// Shared transport used by both intentionally limited outbound fetches: it
// connects only to the pre-validated pinned addresses, never follows
// redirects (Node's https.request does not), and never negotiates compression.
export function sendPinnedHttpsRequest({
  url,
  host,
  addresses,
  method,
  headers,
  body,
  signal,
}: PinnedHttpsRequest): Promise<SafeFetchResponse> {
  return new Promise((resolve, reject) => {
    const lookup = createPinnedLookup(addresses);
    const requestHeaders: Record<string, string> = {};
    for (const [name, value] of Object.entries(headers)) {
      const lower = name.toLowerCase();
      if (lower === 'accept-encoding' || lower === 'host') continue;
      requestHeaders[name] = value;
    }
    requestHeaders['accept-encoding'] = 'identity';
    requestHeaders.host = url.host;
    if (body && !Object.keys(requestHeaders).some((name) => name.toLowerCase() === 'content-length')) {
      requestHeaders['content-length'] = String(body.byteLength);
    }
    const request = httpsRequest(
      {
        protocol: 'https:',
        hostname: host,
        port: 443,
        path: `${url.pathname}${url.search}`,
        method,
        headers: requestHeaders,
        servername: isIP(host) ? undefined : host,
        lookup,
        ...(signal ? { signal } : {}),
      },
      (response) => {
        const status = response.statusCode ?? 0;
        if (status < 200 || status > 599) {
          response.destroy();
          reject(new Error('invalid outbound HTTP response'));
          return;
        }
        resolve({
          status,
          statusText: response.statusMessage,
          headers: responseHeaders(response.headers),
          body: response,
        });
      },
    );
    request.once('error', reject);
    if (body) request.end(Buffer.from(body.buffer, body.byteOffset, body.byteLength));
    else request.end();
  });
}

const defaultTransport: SafeFetchTransport = (request) => sendPinnedHttpsRequest(request);

export function createSafeFetch(options: SafeOutboundFetchOptions = {}): SafeFetch {
  const lookup = createBoundedLookup(
    options.lookup ?? defaultLookup,
    options.maxConcurrentLookups ?? SAFE_FETCH_MAX_CONCURRENT_LOOKUPS,
  );
  const transport = options.transport ?? defaultTransport;
  const timeoutMs = options.timeoutMs ?? SAFE_FETCH_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? SAFE_FETCH_MAX_BYTES;

  return async (input, init) => {
    const callerSignal = combineRequestSignals(input, init);
    const signal = combineAbortSignals(timeoutMs, callerSignal);
    if (signal?.aborted) throw abortError();
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = (
      init?.method ?? (input instanceof Request ? input.method : 'GET')
    ).toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      throw new Error('method not allowed for outbound lookup');
    }
    if (
      (init?.body !== undefined && init?.body !== null) ||
      (input instanceof Request && input.body !== null)
    ) {
      throw new Error('body not allowed for outbound lookup');
    }
    const url = validateOutboundUrl(rawUrl);
    const { host, addresses } = await resolvePinnedTarget(url, lookup, signal);

    const headersInput =
      init?.headers ?? (input instanceof Request ? input.headers : undefined);
    const response = await withAbort(
      transport({
        url,
        host,
        addresses,
        method,
        headers: headersToRecord(headersInput),
        ...(signal ? { signal } : {}),
      }),
      signal,
      (late) => late.body?.destroy(),
    );
    if (REDIRECT_STATUSES.has(response.status)) {
      response.body?.destroy();
      throw new Error('outbound redirect blocked');
    }

    const emptyBody =
      method === 'HEAD' ||
      response.status === 204 ||
      response.status === 205 ||
      response.status === 304;
    try {
      if (!emptyBody) assertResponseSizeAllowed(response.headers, maxBytes);
    } catch (error) {
      response.body?.destroy();
      throw error;
    }
    let body: ReadableStream<Uint8Array> | null = null;
    if (emptyBody) {
      response.body?.destroy();
    } else if (response.body) {
      body = capResponseBody(response.body, maxBytes);
    }
    try {
      return new Response(body, {
        status: response.status,
        statusText: response.statusText ?? '',
        headers: response.headers,
      });
    } catch (error) {
      if (body) {
        try {
          await body.cancel(error);
        } catch {
          /* stream already closed/errored */
        }
      }
      response.body?.destroy();
      throw error;
    }
  };
}

export const safeFetch: SafeFetch = createSafeFetch();

// Adapter for SDKs that type fetch as a bindable function (e.g.
// @atproto-labs/did-resolver / @atproto/oauth-client). Avoids unsafe casts at
// call sites while keeping the actual hardened implementation.
export type BindableFetch = ((this: unknown, input: string | URL | Request, init?: RequestInit) => Promise<Response>) & {
  bind(context: unknown): (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
};

export function asBindableFetch(fetchImpl: SafeFetch): BindableFetch {
  const bound = (input: string | URL | Request, init?: RequestInit) => fetchImpl(input, init);
  const adapter = ((input: string | URL | Request, init?: RequestInit) => fetchImpl(input, init)) as BindableFetch;
  adapter.bind = () => bound;
  return adapter;
}
