// Native identity service (D38): on-device handle resolution through the D36
// resolver (never public.api.bsky.app), DID document fetch from plc.directory
// or did:web -> handle (alsoKnownAs) + PDS (#atproto_pds), public
// app.bsky.actor.profile/self through the account's PDS getRecord, and avatar
// blob bytes with the shared magic-byte check and 2 MiB cap. DID documents and
// public profiles use bounded positive/negative TTL caches that are
// shape-validated on every read; fetch and clock are injectable.
// Tests: native/test/data-identity.test.ts.
import { MAX_AVATAR_BYTES } from '../../../shared/media-limits';
import type { AcceptedImageMimeType } from '../../../shared/image-type';
import {
  HandleResolutionError,
  InvalidHandleError,
  createDeviceHandleResolver,
  normalizeHandle,
  type DeviceHandleResolver,
  type FetchLike,
} from '../handle-resolver';
import { BlobValidationError, validateImageBytes } from './blobs';
import { RequestTimeoutError, fetchWithTimeout } from './errors';

export const PLC_DIRECTORY_URL = 'https://plc.directory';
export const DEFAULT_IDENTITY_TIMEOUT_MS = 10_000;
export const DEFAULT_MAX_DID_DOCUMENT_BYTES = 64 * 1024;
export const DEFAULT_MAX_PROFILE_BYTES = 64 * 1024;
export const DEFAULT_DID_CACHE_TTL_MS = 10 * 60_000;
export const DEFAULT_DID_NEGATIVE_CACHE_TTL_MS = 30_000;
export const DEFAULT_PROFILE_CACHE_TTL_MS = 5 * 60_000;
export const DEFAULT_PROFILE_NEGATIVE_CACHE_TTL_MS = 30_000;
export const DEFAULT_CACHE_MAX_ENTRIES = 256;

export type IdentityErrorCode =
  | 'invalid_did'
  | 'unsupported_did_method'
  | 'invalid_handle'
  | 'handle_resolution_failed'
  | 'did_document_fetch_failed'
  | 'did_document_invalid'
  | 'profile_fetch_failed'
  | 'profile_invalid'
  | 'avatar_fetch_failed'
  | 'avatar_too_large'
  | 'avatar_not_image'
  | 'response_too_large'
  | 'request_timeout';

export class IdentityError extends Error {
  readonly code: IdentityErrorCode;

  constructor(code: IdentityErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'IdentityError';
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// DID document URL + parsing
// ---------------------------------------------------------------------------

/**
 * Resolve a DID to its DID document URL: `did:plc` -> plc.directory,
 * `did:web` -> https://<host>/.well-known/did.json or /<path>/did.json.
 */
export function didDocumentUrl(did: string): string {
  if (typeof did !== 'string' || did.length === 0 || did.length > 2048) {
    throw new IdentityError('invalid_did', 'A DID is required');
  }
  if (did.startsWith('did:plc:')) {
    const specific = did.slice('did:plc:'.length);
    if (!/^[A-Za-z0-9._%-]+$/.test(specific)) {
      throw new IdentityError('invalid_did', 'Invalid did:plc identifier');
    }
    return `${PLC_DIRECTORY_URL}/${did}`;
  }
  if (did.startsWith('did:web:')) {
    const specific = did.slice('did:web:'.length);
    if (specific.length === 0) throw new IdentityError('invalid_did', 'Invalid did:web identifier');
    const segments = specific.split(':');
    const rawHost = segments[0] ?? '';
    let host: string;
    try {
      host = decodeURIComponent(rawHost).toLowerCase();
    } catch {
      throw new IdentityError('invalid_did', 'Invalid did:web host');
    }
    if (!/^[a-z0-9.-]+(?::\d+)?$/.test(host) || host.includes('..')) {
      throw new IdentityError('invalid_did', 'Invalid did:web host');
    }
    const pathSegments: string[] = [];
    for (const segment of segments.slice(1)) {
      let decoded: string;
      try {
        decoded = decodeURIComponent(segment);
      } catch {
        throw new IdentityError('invalid_did', 'Invalid did:web path');
      }
      if (!decoded || !/^[A-Za-z0-9._~-]+$/.test(decoded)) {
        throw new IdentityError('invalid_did', 'Invalid did:web path');
      }
      pathSegments.push(decoded);
    }
    return pathSegments.length === 0
      ? `https://${host}/.well-known/did.json`
      : `https://${host}/${pathSegments.join('/')}/did.json`;
  }
  if (did.startsWith('did:')) {
    throw new IdentityError('unsupported_did_method', 'Unsupported DID method');
  }
  throw new IdentityError('invalid_did', 'Invalid DID');
}

export interface DidDocumentView {
  did: string;
  handle: string | null;
  pdsUrl: string | null;
  alsoKnownAs: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname.length > 0 && !url.username && !url.password;
  } catch {
    return false;
  }
}

function serviceTypeIncludes(type: unknown): boolean {
  if (typeof type === 'string') return type === 'AtprotoPersonalDataServer';
  if (Array.isArray(type)) return type.includes('AtprotoPersonalDataServer');
  return false;
}

/** Validate and extract handle + PDS endpoint from a DID document. */
export function parseDidDocument(did: string, raw: unknown): DidDocumentView {
  if (!isRecord(raw)) throw new IdentityError('did_document_invalid', 'DID document is malformed');
  if (raw.id !== did) throw new IdentityError('did_document_invalid', 'DID document id mismatch');
  const alsoKnownAs: string[] = [];
  if (raw.alsoKnownAs !== undefined) {
    if (!Array.isArray(raw.alsoKnownAs)) {
      throw new IdentityError('did_document_invalid', 'DID document alsoKnownAs is malformed');
    }
    for (const alias of raw.alsoKnownAs) {
      if (typeof alias !== 'string') {
        throw new IdentityError('did_document_invalid', 'DID document alsoKnownAs is malformed');
      }
      alsoKnownAs.push(alias);
    }
  }
  let handle: string | null = null;
  for (const alias of alsoKnownAs) {
    if (!alias.startsWith('at://')) continue;
    try {
      handle = normalizeHandle(alias.slice('at://'.length));
      break;
    } catch {
      // Ignore non-handle or malformed aliases.
    }
  }
  let pdsUrl: string | null = null;
  if (raw.service !== undefined) {
    if (!Array.isArray(raw.service)) {
      throw new IdentityError('did_document_invalid', 'DID document service is malformed');
    }
    for (const service of raw.service) {
      if (!isRecord(service)) continue;
      const id = typeof service.id === 'string' ? service.id : '';
      if (id !== '#atproto_pds' && !id.endsWith('#atproto_pds')) continue;
      if (!serviceTypeIncludes(service.type)) continue;
      const endpoint = typeof service.serviceEndpoint === 'string' ? service.serviceEndpoint : null;
      if (!endpoint || !isHttpsUrl(endpoint)) continue;
      const parsed = new URL(endpoint);
      if (parsed.search || parsed.hash) continue;
      const path = parsed.pathname.replace(/\/+$/, '');
      pdsUrl = path && path !== '/' ? `${parsed.origin}${path}` : parsed.origin;
      break;
    }
  }
  return { did, handle, pdsUrl, alsoKnownAs };
}

export function isValidDidDocumentView(value: unknown, did: string): value is DidDocumentView {
  if (!isRecord(value)) return false;
  if (value.did !== did) return false;
  if (value.handle !== null) {
    if (typeof value.handle !== 'string') return false;
    try {
      if (normalizeHandle(value.handle) !== value.handle) return false;
    } catch {
      return false;
    }
  }
  if (value.pdsUrl !== null) {
    if (typeof value.pdsUrl !== 'string' || !isHttpsUrl(value.pdsUrl)) return false;
  }
  if (!Array.isArray(value.alsoKnownAs)) return false;
  if (!value.alsoKnownAs.every((alias) => typeof alias === 'string')) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Public app.bsky.actor.profile/self parsing
// ---------------------------------------------------------------------------

export interface PublicProfileView {
  did: string;
  displayName: string | null;
  description: string | null;
  avatarCid: string | null;
  avatarMimeType: string | null;
  avatarSize: number | null;
}

export function parsePublicProfile(did: string, recordValue: unknown): PublicProfileView {
  if (!isRecord(recordValue)) throw new IdentityError('profile_invalid', 'Profile record is malformed');
  if (recordValue.displayName !== undefined && typeof recordValue.displayName !== 'string') {
    throw new IdentityError('profile_invalid', 'Profile displayName is malformed');
  }
  if (recordValue.description !== undefined && typeof recordValue.description !== 'string') {
    throw new IdentityError('profile_invalid', 'Profile description is malformed');
  }
  let avatarCid: string | null = null;
  let avatarMimeType: string | null = null;
  let avatarSize: number | null = null;
  const avatar = recordValue.avatar;
  if (isRecord(avatar) && avatar.$type === 'blob') {
    const ref = avatar.ref;
    let cid: string | null = null;
    if (isRecord(ref) && typeof ref.$link === 'string') cid = ref.$link;
    else if (typeof ref === 'string') cid = ref;
    if (cid && typeof avatar.mimeType === 'string' && avatar.mimeType.length > 0) {
      avatarCid = cid;
      avatarMimeType = avatar.mimeType;
      if (typeof avatar.size === 'number' && Number.isFinite(avatar.size) && avatar.size >= 0) {
        avatarSize = avatar.size;
      }
    }
  }
  return {
    did,
    displayName: typeof recordValue.displayName === 'string' && recordValue.displayName.length > 0
      ? recordValue.displayName
      : null,
    description: typeof recordValue.description === 'string' && recordValue.description.length > 0
      ? recordValue.description
      : null,
    avatarCid,
    avatarMimeType,
    avatarSize,
  };
}

export function isValidPublicProfileView(value: unknown, did: string): value is PublicProfileView {
  if (!isRecord(value)) return false;
  if (value.did !== did) return false;
  for (const key of ['displayName', 'description', 'avatarCid', 'avatarMimeType'] as const) {
    const field = value[key];
    if (field !== null && typeof field !== 'string') return false;
  }
  if (value.avatarSize !== null) {
    if (typeof value.avatarSize !== 'number' || !Number.isFinite(value.avatarSize)) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Bounded TTL cache (positive and negative entries)
// ---------------------------------------------------------------------------

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

class TtlCache<T> {
  private readonly entries = new Map<string, CacheEntry<T>>();
  private readonly maxEntries: number;
  private readonly now: () => number;

  constructor(maxEntries: number, now: () => number) {
    this.maxEntries = Math.max(0, Math.floor(maxEntries));
    this.now = now;
  }

  get(key: string): { hit: true; value: T } | { hit: false } {
    const entry = this.entries.get(key);
    if (!entry) return { hit: false };
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(key);
      return { hit: false };
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
    return { hit: true, value: entry.value };
  }

  set(key: string, value: T, ttlMs: number): void {
    if (!(ttlMs > 0) || this.maxEntries <= 0) return;
    const now = this.now();
    for (const [existingKey, entry] of this.entries) {
      if (entry.expiresAt <= now) this.entries.delete(existingKey);
    }
    this.entries.delete(key);
    this.entries.set(key, { value, expiresAt: now + ttlMs });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  delete(key: string): void {
    this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}

// ---------------------------------------------------------------------------
// Bounded response readers
// ---------------------------------------------------------------------------

async function cancelBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // ignore
  }
}

async function readBytesLimited(
  response: Response,
  maxBytes: number,
  onTooLarge: () => IdentityError,
): Promise<Uint8Array> {
  const declared = response.headers.get('content-length');
  if (declared != null) {
    const parsed = Number(declared);
    if (Number.isFinite(parsed) && parsed > maxBytes) {
      await cancelBody(response);
      throw onTooLarge();
    }
  }
  if (!response.body) {
    const buffer = new Uint8Array(await response.arrayBuffer());
    if (buffer.byteLength > maxBytes) throw onTooLarge();
    return buffer;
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
          throw onTooLarge();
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
  return merged;
}

function decodeUtf8(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

function assertHttpsResponse(response: Response, onInvalid: () => IdentityError): void {
  if (!response.url) return;
  let url: URL;
  try {
    url = new URL(response.url);
  } catch {
    throw onInvalid();
  }
  if (url.protocol !== 'https:') throw onInvalid();
}

// ---------------------------------------------------------------------------
// IdentityService
// ---------------------------------------------------------------------------

export interface IdentityServiceOptions {
  fetch?: FetchLike;
  handleResolver?: DeviceHandleResolver;
  now?: () => number;
  timeoutMs?: number;
  maxDidDocumentBytes?: number;
  maxProfileBytes?: number;
  didCacheTtlMs?: number;
  didNegativeCacheTtlMs?: number;
  profileCacheTtlMs?: number;
  profileNegativeCacheTtlMs?: number;
  maxCacheEntries?: number;
}

export interface ResolvedIdentity {
  did: string;
  handle: string | null;
  pdsUrl: string | null;
  alsoKnownAs: string[];
}

export interface AvatarBytes {
  bytes: Uint8Array;
  mimeType: AcceptedImageMimeType;
  cid: string;
}

export interface IdentityCallOptions {
  signal?: AbortSignal;
  noCache?: boolean;
}

export interface ProfileCallOptions extends IdentityCallOptions {
  pdsUrl?: string;
}

export interface AvatarCallOptions extends ProfileCallOptions {
  cid?: string;
}

export class IdentityService {
  private readonly fetchFn: FetchLike;
  private readonly handleResolver: DeviceHandleResolver;
  private readonly now: () => number;
  private readonly timeoutMs: number;
  private readonly maxDidDocumentBytes: number;
  private readonly maxProfileBytes: number;
  private readonly didCacheTtlMs: number;
  private readonly didNegativeCacheTtlMs: number;
  private readonly profileCacheTtlMs: number;
  private readonly profileNegativeCacheTtlMs: number;
  private readonly didCache: TtlCache<DidDocumentView | null>;
  private readonly profileCache: TtlCache<PublicProfileView | null>;

  constructor(options: IdentityServiceOptions = {}) {
    const fetchFn = options.fetch ?? (globalThis.fetch as FetchLike | undefined);
    if (typeof fetchFn !== 'function') throw new TypeError('A fetch implementation is required');
    this.fetchFn = (input, init) => fetchFn(input, init);
    this.now = options.now ?? (() => Date.now());
    this.timeoutMs = options.timeoutMs ?? DEFAULT_IDENTITY_TIMEOUT_MS;
    this.maxDidDocumentBytes = options.maxDidDocumentBytes ?? DEFAULT_MAX_DID_DOCUMENT_BYTES;
    this.maxProfileBytes = options.maxProfileBytes ?? DEFAULT_MAX_PROFILE_BYTES;
    this.didCacheTtlMs = options.didCacheTtlMs ?? DEFAULT_DID_CACHE_TTL_MS;
    this.didNegativeCacheTtlMs =
      options.didNegativeCacheTtlMs ?? DEFAULT_DID_NEGATIVE_CACHE_TTL_MS;
    this.profileCacheTtlMs = options.profileCacheTtlMs ?? DEFAULT_PROFILE_CACHE_TTL_MS;
    this.profileNegativeCacheTtlMs =
      options.profileNegativeCacheTtlMs ?? DEFAULT_PROFILE_NEGATIVE_CACHE_TTL_MS;
    const maxEntries = options.maxCacheEntries ?? DEFAULT_CACHE_MAX_ENTRIES;
    this.didCache = new TtlCache<DidDocumentView | null>(maxEntries, this.now);
    this.profileCache = new TtlCache<PublicProfileView | null>(maxEntries, this.now);
    this.handleResolver =
      options.handleResolver ??
      createDeviceHandleResolver({ fetch: this.fetchFn, now: this.now });
  }

  clearCache(): void {
    this.didCache.clear();
    this.profileCache.clear();
    this.handleResolver.clearCache();
  }

  /** On-device handle -> DID resolution (D36 resolver; no AppView). */
  async resolveHandle(handle: string, options: { signal?: AbortSignal } = {}): Promise<string | null> {
    try {
      return await this.handleResolver.resolve(handle, options.signal ? { signal: options.signal } : {});
    } catch (error) {
      if (error instanceof InvalidHandleError) {
        throw new IdentityError('invalid_handle', 'Invalid handle');
      }
      if (error instanceof HandleResolutionError) {
        throw new IdentityError('handle_resolution_failed', 'Handle could not be resolved');
      }
      throw error;
    }
  }

  /** Resolve a handle or DID to its DID, handle and PDS endpoint. */
  async resolveIdentity(
    handleOrDid: string,
    options: IdentityCallOptions = {},
  ): Promise<ResolvedIdentity | null> {
    if (typeof handleOrDid !== 'string' || handleOrDid.trim().length === 0) {
      throw new IdentityError('invalid_did', 'An identifier is required');
    }
    const input = handleOrDid.trim();
    let did: string;
    if (input.startsWith('did:')) {
      did = input;
    } else {
      const resolved = await this.resolveHandle(input, options.signal ? { signal: options.signal } : {});
      if (!resolved) return null;
      did = resolved;
    }
    const doc = await this.resolveDidDocument(did, options);
    if (!doc) return null;
    return {
      did,
      handle: doc.handle,
      pdsUrl: doc.pdsUrl,
      alsoKnownAs: doc.alsoKnownAs,
    };
  }

  /** Fetch and parse a DID document, with bounded positive/negative caches. */
  async resolveDidDocument(
    did: string,
    options: IdentityCallOptions = {},
  ): Promise<DidDocumentView | null> {
    const url = didDocumentUrl(did);
    if (!options.noCache) {
      const cached = this.didCache.get(did);
      if (cached.hit) {
        if (cached.value === null) return null;
        if (isValidDidDocumentView(cached.value, did)) return cached.value;
        this.didCache.delete(did);
      }
    }
    let response: Response;
    try {
      response = await fetchWithTimeout(
        this.fetchFn,
        url,
        { method: 'GET', headers: { accept: 'application/did+json, application/json' }, redirect: 'follow' },
        { timeoutMs: this.timeoutMs, ...(options.signal ? { signal: options.signal } : {}) },
      );
    } catch (error) {
      if (error instanceof RequestTimeoutError) {
        throw new IdentityError('request_timeout', 'DID document request timed out', { cause: error });
      }
      if (options.signal?.aborted) throw error;
      throw new IdentityError('did_document_fetch_failed', 'DID document request failed', { cause: error });
    }
    if (response.status === 404 || response.status === 410) {
      await cancelBody(response);
      this.didCache.set(did, null, this.didNegativeCacheTtlMs);
      return null;
    }
    if (!response.ok) {
      await cancelBody(response);
      throw new IdentityError('did_document_fetch_failed', 'DID document request failed');
    }
    assertHttpsResponse(response, () => new IdentityError('did_document_fetch_failed', 'DID document redirect left https'));
    let bytes: Uint8Array;
    try {
      bytes = await readBytesLimited(
        response,
        this.maxDidDocumentBytes,
        () => new IdentityError('response_too_large', 'DID document is too large'),
      );
    } catch (error) {
      if (error instanceof IdentityError) throw error;
      if (options.signal?.aborted) throw error;
      throw new IdentityError('did_document_fetch_failed', 'DID document response failed', { cause: error });
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(decodeUtf8(bytes));
    } catch {
      throw new IdentityError('did_document_invalid', 'DID document is not valid JSON');
    }
    const view = parseDidDocument(did, parsed);
    this.didCache.set(did, view, this.didCacheTtlMs);
    return view;
  }

  /** Read the public app.bsky.actor.profile/self record through the account's PDS. */
  async getPublicProfile(
    did: string,
    options: ProfileCallOptions = {},
  ): Promise<PublicProfileView | null> {
    if (!options.noCache) {
      const cached = this.profileCache.get(did);
      if (cached.hit) {
        if (cached.value === null) return null;
        if (isValidPublicProfileView(cached.value, did)) return cached.value;
        this.profileCache.delete(did);
      }
    }
    let pdsUrl = options.pdsUrl;
    if (!pdsUrl) {
      const doc = await this.resolveDidDocument(did, options);
      pdsUrl = doc?.pdsUrl ?? undefined;
    }
    if (!pdsUrl) {
      this.profileCache.set(did, null, this.profileNegativeCacheTtlMs);
      return null;
    }
    const url = new URL(`${pdsUrl.replace(/\/+$/, '')}/xrpc/com.atproto.repo.getRecord`);
    url.searchParams.set('repo', did);
    url.searchParams.set('collection', 'app.bsky.actor.profile');
    url.searchParams.set('rkey', 'self');
    let response: Response;
    try {
      response = await fetchWithTimeout(
        this.fetchFn,
        url.href,
        { method: 'GET', headers: { accept: 'application/json' }, redirect: 'follow' },
        { timeoutMs: this.timeoutMs, ...(options.signal ? { signal: options.signal } : {}) },
      );
    } catch (error) {
      if (error instanceof RequestTimeoutError) {
        throw new IdentityError('request_timeout', 'Profile request timed out', { cause: error });
      }
      if (options.signal?.aborted) throw error;
      throw new IdentityError('profile_fetch_failed', 'Profile request failed', { cause: error });
    }
    if (!response.ok) {
      if (response.status === 404) {
        await cancelBody(response);
        this.profileCache.set(did, null, this.profileNegativeCacheTtlMs);
        return null;
      }
      let bodyBytes: Uint8Array;
      try {
        bodyBytes = await readBytesLimited(
          response,
          this.maxProfileBytes,
          () => new IdentityError('response_too_large', 'Profile response is too large'),
        );
      } catch {
        throw new IdentityError('profile_fetch_failed', 'Profile request failed');
      }
      let errorBody: unknown = null;
      try {
        errorBody = JSON.parse(decodeUtf8(bodyBytes));
      } catch {
        errorBody = null;
      }
      if (isRecord(errorBody) && errorBody.error === 'RecordNotFound') {
        this.profileCache.set(did, null, this.profileNegativeCacheTtlMs);
        return null;
      }
      throw new IdentityError('profile_fetch_failed', 'Profile request failed');
    }
    assertHttpsResponse(response, () => new IdentityError('profile_fetch_failed', 'Profile redirect left https'));
    let bytes: Uint8Array;
    try {
      bytes = await readBytesLimited(
        response,
        this.maxProfileBytes,
        () => new IdentityError('response_too_large', 'Profile response is too large'),
      );
    } catch (error) {
      if (error instanceof IdentityError) throw error;
      if (options.signal?.aborted) throw error;
      throw new IdentityError('profile_fetch_failed', 'Profile response failed', { cause: error });
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(decodeUtf8(bytes));
    } catch {
      throw new IdentityError('profile_invalid', 'Profile response is not valid JSON');
    }
    if (!isRecord(parsed) || !('value' in parsed)) {
      throw new IdentityError('profile_invalid', 'Profile response is malformed');
    }
    const view = parsePublicProfile(did, parsed.value);
    this.profileCache.set(did, view, this.profileCacheTtlMs);
    return view;
  }

  /** Fetch avatar blob bytes with magic-byte and 2 MiB checks. */
  async getAvatarBytes(
    did: string,
    options: AvatarCallOptions = {},
  ): Promise<AvatarBytes | null> {
    let pdsUrl = options.pdsUrl;
    let cid = options.cid;
    if (!pdsUrl) {
      const doc = await this.resolveDidDocument(did, options);
      pdsUrl = doc?.pdsUrl ?? undefined;
    }
    if (!cid) {
      const profile = await this.getPublicProfile(did, options);
      cid = profile?.avatarCid ?? undefined;
    }
    if (!pdsUrl || !cid) return null;
    const url = new URL(`${pdsUrl.replace(/\/+$/, '')}/xrpc/com.atproto.sync.getBlob`);
    url.searchParams.set('did', did);
    url.searchParams.set('cid', cid);
    let response: Response;
    try {
      response = await fetchWithTimeout(
        this.fetchFn,
        url.href,
        { method: 'GET', headers: { accept: 'image/*' }, redirect: 'follow' },
        { timeoutMs: this.timeoutMs, ...(options.signal ? { signal: options.signal } : {}) },
      );
    } catch (error) {
      if (error instanceof RequestTimeoutError) {
        throw new IdentityError('request_timeout', 'Avatar request timed out', { cause: error });
      }
      if (options.signal?.aborted) throw error;
      throw new IdentityError('avatar_fetch_failed', 'Avatar request failed', { cause: error });
    }
    if (response.status === 404) {
      await cancelBody(response);
      return null;
    }
    if (!response.ok) {
      await cancelBody(response);
      throw new IdentityError('avatar_fetch_failed', 'Avatar request failed');
    }
    assertHttpsResponse(response, () => new IdentityError('avatar_fetch_failed', 'Avatar redirect left https'));
    let bytes: Uint8Array;
    try {
      bytes = await readBytesLimited(
        response,
        MAX_AVATAR_BYTES,
        () => new IdentityError('avatar_too_large', 'Avatar exceeds the size limit'),
      );
    } catch (error) {
      if (error instanceof IdentityError) throw error;
      if (options.signal?.aborted) throw error;
      throw new IdentityError('avatar_fetch_failed', 'Avatar response failed', { cause: error });
    }
    try {
      const validated = validateImageBytes(bytes, { maxBytes: MAX_AVATAR_BYTES });
      return { bytes: validated.bytes, mimeType: validated.mimeType, cid };
    } catch (error) {
      if (error instanceof BlobValidationError) {
        if (error.code === 'image_too_large') {
          throw new IdentityError('avatar_too_large', 'Avatar exceeds the size limit');
        }
        throw new IdentityError('avatar_not_image', 'Avatar is not an accepted image');
      }
      throw error;
    }
  }
}
