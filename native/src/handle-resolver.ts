import { isAtprotoDid } from '@atproto/oauth-client';

/**
 * On-device AT Protocol handle resolution.
 *
 * Order (https://atproto.com/specs/handle, checked 2026-12-25):
 *   1. GET https://<handle>/.well-known/atproto-did (body is a DID)
 *   2. DNS TXT `_atproto.<handle>` with record value `did=<did>`, queried over a
 *      configurable DNS-over-HTTPS endpoint.
 *
 * Privacy: the handle host sees the well-known request (and the TLS SNI), and
 * the configured DoH provider sees `_atproto.<handle>` queries. chatmo servers
 * never see handles from this resolver. There is no public.api.bsky.app or
 * chatmo handle-resolver fallback.
 */

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface HandleResolverOptions {
  fetch?: FetchLike;
  /** DoH JSON endpoint (RFC 8484 / Google-flavored JSON). Default: Cloudflare. */
  dohEndpoint?: string;
  timeoutMs?: number;
  cacheTtlMs?: number;
  negativeCacheTtlMs?: number;
  maxWellKnownBytes?: number;
  maxDohBytes?: number;
  now?: () => number;
  maxCacheEntries?: number;
}

export interface DeviceHandleResolver {
  resolve(handle: string, options?: { signal?: AbortSignal; noCache?: boolean }): Promise<string | null>;
  clearCache(): void;
}

export const DEFAULT_DOH_ENDPOINT = 'https://cloudflare-dns.com/dns-query';
export const DEFAULT_HANDLE_TIMEOUT_MS = 5_000;
export const DEFAULT_HANDLE_CACHE_TTL_MS = 5 * 60_000;
export const DEFAULT_HANDLE_NEGATIVE_CACHE_TTL_MS = 30_000;
export const DEFAULT_MAX_WELL_KNOWN_BYTES = 2_048;
export const DEFAULT_MAX_DOH_BYTES = 64 * 1024;
const DEFAULT_MAX_CACHE_ENTRIES = 256;

const HANDLE_REGEX =
  /^([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/;
const RESERVED_TLDS = new Set([
  'alt',
  'arpa',
  'example',
  'internal',
  'invalid',
  'local',
  'localhost',
  'onion',
]);

export class InvalidHandleError extends Error {
  readonly code = 'invalid_handle';
  constructor() {
    super('Invalid handle');
    this.name = 'InvalidHandleError';
  }
}

export class HandleResolutionError extends Error {
  readonly code = 'handle_resolution_failed';
  constructor(message: string) {
    super(message);
    this.name = 'HandleResolutionError';
  }
}

/**
 * Validate and normalize user input to the canonical lowercase handle. Accepts
 * a leading '@' and surrounding whitespace from UI input, then enforces the
 * AT Protocol handle syntax.
 */
export function normalizeHandle(input: string): string {
  if (typeof input !== 'string') throw new InvalidHandleError();
  let value = input.trim();
  if (value.startsWith('@')) value = value.slice(1);
  value = value.toLowerCase();
  if (value.length === 0 || value.length > 253) throw new InvalidHandleError();
  if (!HANDLE_REGEX.test(value)) throw new InvalidHandleError();
  const segments = value.split('.');
  if (segments.length < 2) throw new InvalidHandleError();
  const tld = segments[segments.length - 1];
  if (!tld || RESERVED_TLDS.has(tld)) throw new InvalidHandleError();
  return value;
}

type CacheEntry = { value: string | null; expiresAt: number };

interface ResolverConfig {
  fetch: FetchLike;
  dohEndpoint: string;
  timeoutMs: number;
  cacheTtlMs: number;
  negativeCacheTtlMs: number;
  maxWellKnownBytes: number;
  maxDohBytes: number;
  now: () => number;
  maxCacheEntries: number;
}

export class DeviceHandleResolverImpl implements DeviceHandleResolver {
  private readonly config: ResolverConfig;
  private readonly cache = new Map<string, CacheEntry>();

  constructor(options: HandleResolverOptions = {}) {
    const fetchFn = options.fetch ?? (globalThis.fetch as FetchLike | undefined);
    if (typeof fetchFn !== 'function') {
      throw new TypeError('A fetch implementation is required');
    }
    const endpoint = options.dohEndpoint ?? DEFAULT_DOH_ENDPOINT;
    let parsed: URL;
    try {
      parsed = new URL(endpoint);
    } catch {
      throw new TypeError('Invalid DoH endpoint');
    }
    if (parsed.protocol !== 'https:') {
      throw new TypeError('DoH endpoint must use https');
    }
    this.config = {
      // Invoke detached so browser fetch never receives the config object as
      // its `this` (Chrome throws Illegal invocation for a non-Window receiver).
      fetch: (input, init) => fetchFn(input, init),
      dohEndpoint: parsed.href,
      timeoutMs: options.timeoutMs ?? DEFAULT_HANDLE_TIMEOUT_MS,
      cacheTtlMs: options.cacheTtlMs ?? DEFAULT_HANDLE_CACHE_TTL_MS,
      negativeCacheTtlMs: options.negativeCacheTtlMs ?? DEFAULT_HANDLE_NEGATIVE_CACHE_TTL_MS,
      maxWellKnownBytes: options.maxWellKnownBytes ?? DEFAULT_MAX_WELL_KNOWN_BYTES,
      maxDohBytes: options.maxDohBytes ?? DEFAULT_MAX_DOH_BYTES,
      now: options.now ?? (() => Date.now()),
      maxCacheEntries: options.maxCacheEntries ?? DEFAULT_MAX_CACHE_ENTRIES,
    };
  }

  clearCache(): void {
    this.cache.clear();
  }

  async resolve(
    handle: string,
    options: { signal?: AbortSignal; noCache?: boolean } = {},
  ): Promise<string | null> {
    const normalized = normalizeHandle(handle);
    throwIfAborted(options.signal);

    const now = this.config.now();
    if (!options.noCache) {
      const cached = this.cache.get(normalized);
      if (cached) {
        if (cached.expiresAt > now) return cached.value;
        this.cache.delete(normalized);
      }
    }

    let result: string | null = null;
    const wellKnownDid = await this.resolveWellKnown(normalized, options.signal);
    if (wellKnownDid) {
      result = wellKnownDid;
    } else {
      result = await this.resolveDohTxt(normalized, options.signal);
    }

    this.remember(normalized, result);
    return result;
  }

  private remember(handle: string, value: string | null): void {
    const now = this.config.now();
    const ttl = value ? this.config.cacheTtlMs : this.config.negativeCacheTtlMs;
    if (!(ttl > 0)) return;
    for (const [key, entry] of this.cache) {
      if (entry.expiresAt <= now) this.cache.delete(key);
    }
    this.cache.delete(handle);
    this.cache.set(handle, { value, expiresAt: now + ttl });
    while (this.cache.size > this.config.maxCacheEntries) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }
  }

  private async resolveWellKnown(handle: string, callerSignal?: AbortSignal): Promise<string | null> {
    const url = `https://${handle}/.well-known/atproto-did`;
    let response: Response;
    try {
      response = await this.fetchWithTimeout(
        url,
        {
          method: 'GET',
          headers: { accept: 'text/plain' },
          redirect: 'follow',
        },
        callerSignal,
        'well-known',
      );
    } catch (err) {
      if (callerSignal?.aborted) throw abortError(callerSignal);
      return null;
    }

    try {
      if (!response.ok) {
        await cancelBody(response);
        return null;
      }
      if (response.url) {
        let finalUrl: URL;
        try {
          finalUrl = new URL(response.url);
        } catch {
          await cancelBody(response);
          return null;
        }
        if (finalUrl.protocol !== 'https:') {
          await cancelBody(response);
          return null;
        }
      }
      const text = await readBodyTextLimited(response, this.config.maxWellKnownBytes);
      const did = text.trim();
      return isAtprotoDid(did) ? did : null;
    } catch (err) {
      if (callerSignal?.aborted) throw abortError(callerSignal);
      return null;
    }
  }

  private async resolveDohTxt(handle: string, callerSignal?: AbortSignal): Promise<string | null> {
    const url = new URL(this.config.dohEndpoint);
    url.searchParams.set('name', `_atproto.${handle}`);
    url.searchParams.set('type', 'TXT');

    let response: Response;
    try {
      response = await this.fetchWithTimeout(
        url.href,
        {
          method: 'GET',
          headers: { accept: 'application/dns-json' },
          redirect: 'follow',
        },
        callerSignal,
        'doh',
      );
    } catch (err) {
      if (callerSignal?.aborted) throw abortError(callerSignal);
      if (err instanceof HandleResolutionError) throw err;
      throw new HandleResolutionError('DoH request failed');
    }

    try {
      if (!response.ok) {
        await cancelBody(response);
        throw new HandleResolutionError('DoH server returned an error');
      }
      if (response.url) {
        try {
          if (new URL(response.url).protocol !== 'https:') {
            await cancelBody(response);
            throw new HandleResolutionError('DoH redirect left https');
          }
        } catch (err) {
          if (err instanceof HandleResolutionError) throw err;
          await cancelBody(response);
          throw new HandleResolutionError('Invalid DoH response URL');
        }
      }
      const contentType = response.headers.get('content-type') ?? '';
      if (!/^application\/(dns-)?json\b/i.test(contentType.trim())) {
        await cancelBody(response);
        throw new HandleResolutionError('Unexpected DoH content type');
      }
      const text = await readBodyTextLimited(response, this.config.maxDohBytes);
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        throw new HandleResolutionError('Malformed DoH JSON');
      }
      return parseDohTxtResponse(json);
    } catch (err) {
      if (callerSignal?.aborted) throw abortError(callerSignal);
      if (err instanceof HandleResolutionError) throw err;
      if (err instanceof BodyTooLargeError) {
        throw new HandleResolutionError('DoH response too large');
      }
      throw new HandleResolutionError('Malformed DoH response');
    }
  }

  private async fetchWithTimeout(
    url: string,
    init: RequestInit,
    callerSignal: AbortSignal | undefined,
    kind: 'well-known' | 'doh',
  ): Promise<Response> {
    throwIfAborted(callerSignal);
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.config.timeoutMs);
    const onAbort = () => controller.abort();
    callerSignal?.addEventListener('abort', onAbort, { once: true });
    try {
      return await this.config.fetch(url, { ...init, signal: controller.signal });
    } catch (err) {
      if (callerSignal?.aborted) throw abortError(callerSignal);
      if (timedOut) {
        throw new HandleResolutionError(
          kind === 'doh' ? 'DoH lookup timed out' : 'Well-known lookup timed out',
        );
      }
      throw err;
    } finally {
      clearTimeout(timer);
      callerSignal?.removeEventListener('abort', onAbort);
    }
  }
}

class BodyTooLargeError extends Error {}
class TimeoutError extends Error {}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError(signal);
}

function abortError(signal: AbortSignal): Error {
  if (signal.reason instanceof Error) return signal.reason;
  const error = new Error('Aborted');
  error.name = 'AbortError';
  return error;
}

async function cancelBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // ignore
  }
}

async function readBodyTextLimited(response: Response, maxBytes: number): Promise<string> {
  const declared = response.headers.get('content-length');
  if (declared != null) {
    const parsed = Number(declared);
    if (Number.isFinite(parsed) && parsed > maxBytes) {
      await cancelBody(response);
      throw new BodyTooLargeError('Response too large');
    }
  }
  if (!response.body) {
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
      throw new BodyTooLargeError('Response too large');
    }
    return text;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          try {
            await reader.cancel();
          } catch {
            // ignore
          }
          throw new BodyTooLargeError('Response too large');
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

function parseDohTxtResponse(json: unknown): string | null {
  if (!isRecord(json) || typeof json.Status !== 'number') {
    throw new HandleResolutionError('Invalid DoH response');
  }
  if (json.Status !== 0) {
    if (json.Status === 3) return null; // NXDOMAIN
    throw new HandleResolutionError('DoH lookup did not succeed');
  }
  if (!('Answer' in json) || json.Answer == null) return null;
  if (!Array.isArray(json.Answer)) {
    throw new HandleResolutionError('Invalid DoH Answer');
  }
  const didRecords: string[] = [];
  for (const answer of json.Answer) {
    if (!isRecord(answer) || typeof answer.type !== 'number' || typeof answer.data !== 'string') {
      throw new HandleResolutionError('Malformed DoH answer entry');
    }
    if (answer.type !== 16) continue; // TXT
    const data = decodeTxtData(answer.data);
    if (!data.startsWith('did=')) continue;
    const did = data.slice('did='.length);
    if (!isAtprotoDid(did)) {
      throw new HandleResolutionError('Malformed DID in DNS record');
    }
    didRecords.push(did);
  }
  if (didRecords.length === 0) return null;
  const unique = new Set(didRecords);
  if (unique.size > 1) {
    throw new HandleResolutionError('Conflicting DID records');
  }
  return didRecords[0] ?? null;
}

/**
 * DoH TXT records arrive either as plain text (Google) or as one or more quoted
 * strings with backslash escapes (Cloudflare / DNS wire presentation format).
 */
function decodeTxtData(raw: string): string {
  if (!raw.startsWith('"')) return raw;
  let result = '';
  let i = 0;
  while (i < raw.length) {
    while (i < raw.length && raw[i] === ' ') i += 1;
    if (i >= raw.length) break;
    if (raw[i] !== '"') {
      // Mixed/unquoted trailing content; treat the rest verbatim.
      result += raw.slice(i);
      break;
    }
    i += 1;
    let closed = false;
    while (i < raw.length) {
      const ch = raw[i];
      if (ch === '\\') {
        if (i + 1 < raw.length) {
          const next = raw[i + 1];
          if (/^[0-9]{3}$/.test(raw.slice(i + 1, i + 4))) {
            result += String.fromCharCode(Number(raw.slice(i + 1, i + 4)));
            i += 4;
          } else {
            result += next;
            i += 2;
          }
        } else {
          i += 1;
        }
        continue;
      }
      if (ch === '"') {
        closed = true;
        i += 1;
        break;
      }
      result += ch;
      i += 1;
    }
    if (!closed) throw new HandleResolutionError('Malformed TXT record');
  }
  return result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function createDeviceHandleResolver(options: HandleResolverOptions = {}): DeviceHandleResolver {
  return new DeviceHandleResolverImpl(options);
}
