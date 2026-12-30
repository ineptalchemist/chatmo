// Hardened outbound HTTP for server-side lookups of user-controlled URLs
// (public PDS profiles/avatars, DID documents, service-auth issuer documents).
// Only public HTTPS GET/HEAD is allowed; redirects are rejected; the validated
// DNS answers are pinned for the actual socket connection, so a second DNS
// answer cannot rebind the request to a private address.
// Tests: safe-outbound-fetch.unit.test.ts.
import { lookup as dnsLookup } from 'node:dns/promises';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { Readable } from 'node:stream';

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
}

export const SAFE_FETCH_TIMEOUT_MS = 10_000;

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
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['100::', 64],
  ['2001:0::', 32],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  BLOCKED_IPS.addSubnet(network, prefix, 'ipv6');
}
// IPv4-mapped IPv6 (::ffff:0:0/96) is checked on its own: Node's BlockList
// matches IPv4 lookups against mapped IPv6 rules, so adding it to BLOCKED_IPS
// would block every IPv4 address. Fail closed on all mapped forms instead of
// matching only dotted ones.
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

function abortError(): Error {
  const error = new Error('The operation was aborted');
  error.name = 'AbortError';
  return error;
}

function withAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

function normalizeHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/^\[|\]$/g, '');
}

async function defaultLookup(hostname: string): Promise<PinnedAddress[]> {
  const entries = await dnsLookup(hostname, { all: true, verbatim: true });
  return entries.map((entry) => ({
    address: entry.address,
    family: entry.family === 6 ? 6 : 4,
  }));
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

function responseHeaders(raw: HeadersInit | Record<string, string | string[] | undefined>): Headers {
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

const defaultTransport: SafeFetchTransport = ({ url, host, addresses, method, headers, signal }) => {
  return new Promise((resolve, reject) => {
    const lookup = createPinnedLookup(addresses);
    const request = httpsRequest(
      {
        protocol: 'https:',
        hostname: host,
        port: 443,
        path: `${url.pathname}${url.search}`,
        method,
        headers: { 'accept-encoding': 'identity', ...headers, host: url.host },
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
    request.end();
  });
};

export function createSafeFetch(options: SafeOutboundFetchOptions = {}): SafeFetch {
  const lookup = options.lookup ?? defaultLookup;
  const transport = options.transport ?? defaultTransport;
  const timeoutMs = options.timeoutMs ?? SAFE_FETCH_TIMEOUT_MS;

  return async (input, init) => {
    const callerSignal = init?.signal ?? undefined;
    const timeoutSignal = timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined;
    const signal =
      callerSignal && timeoutSignal
        ? AbortSignal.any([callerSignal, timeoutSignal])
        : (callerSignal ?? timeoutSignal);
    if (signal?.aborted) throw abortError();
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = (
      init?.method ?? (input instanceof Request ? input.method : 'GET')
    ).toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      throw new Error('method not allowed for outbound lookup');
    }
    if (init?.body !== undefined && init.body !== null) {
      throw new Error('body not allowed for outbound lookup');
    }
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
    if (!host || bareHost === 'localhost' || bareHost.endsWith('.localhost')) {
      throw new Error('blocked outbound host');
    }

    let addresses: PinnedAddress[];
    const literalFamily = isIP(host);
    if (literalFamily === 4 || literalFamily === 6) {
      if (!isPublicIp(host)) throw new Error('blocked outbound address');
      addresses = [{ address: host, family: literalFamily }];
    } else {
      addresses = await withAbort(lookup(host), signal);
      if (addresses.length === 0 || addresses.some((entry) => !isPublicIp(entry.address))) {
        throw new Error('blocked outbound address');
      }
    }

    const response = await withAbort(
      transport({
        url,
        host,
        addresses,
        method,
        headers: headersToRecord(init?.headers),
        ...(signal ? { signal } : {}),
      }),
      signal,
    );
    if (response.status >= 300 && response.status < 400) {
      response.body?.destroy();
      throw new Error('outbound redirect blocked');
    }

    const body =
      method === 'HEAD' || response.status === 204 || response.status === 304
        ? null
        : response.body
          ? (Readable.toWeb(response.body) as unknown as ReadableStream<Uint8Array>)
          : null;
    return new Response(body, {
      status: response.status,
      statusText: response.statusText ?? '',
      headers: response.headers,
    });
  };
}

export const safeFetch: SafeFetch = createSafeFetch();
