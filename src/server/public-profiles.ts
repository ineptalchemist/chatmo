// Public atproto identity/profile lookup for members (issue #76): resolve a
// DID's handle (DID document alsoKnownAs), read their public Bluesky profile
// record (app.bsky.actor.profile/self) from their PDS, and fetch avatar bytes
// through the app's proxy. Nothing here writes records or needs OAuth scopes.
// Results are cached in a bounded in-memory TTL cache; failures fall back to
// whatever the caller already has (space profile or short DID) and never throw
// into page rendering.
// Tests: public-profiles.unit.test.ts, test/protocol/public-profiles.test.ts.
import { validateCidString } from '@atproto/lex';
import { ACCEPTED_MEDIA_MIME_TYPES, detectImageMimeType, type AcceptedImageMimeType } from './image-type';
import { MAX_AVATAR_BYTES } from './media-limits';
import { countGraphemes, stripControlCharacters, utf8ByteLength } from './payload';
import { safeFetch } from './safe-outbound-fetch';
import type { BlobRefView, PublicProfile } from './space-view';
import { perfCounter, perfSpan } from './perf-trace';

export interface ResolvedPublicIdentity {
  handle?: string;
  displayName?: string;
  avatar?: BlobRefView;
}

export interface PublicProfileService {
  lookup(did: string): Promise<ResolvedPublicIdentity>;
  lookupMany(dids: readonly string[]): Promise<Map<string, ResolvedPublicIdentity>>;
  getAvatar(
    did: string,
  ): Promise<{ data: Uint8Array; mimeType: AcceptedImageMimeType; version: string } | null>;
}

export type ResolveDidFn = (
  did: string,
  options?: { signal?: AbortSignal },
) => Promise<unknown>;

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface PublicProfileServiceOptions {
  resolveDid: ResolveDidFn;
  fetch?: FetchLike;
  now?: () => number;
  /** Positive cache TTL (handle + profile + negative profile lookups). */
  ttlMs?: number;
  /** Cache TTL when the DID resolved but it has no Bluesky profile record. */
  negativeTtlMs?: number;
  /** Short cache TTL for transient resolver/fetch failures. */
  failureTtlMs?: number;
  /** Hard cap on cached DIDs; oldest entries are evicted first. */
  maxEntries?: number;
  /** Per-outbound-call timeout (DID document fetch / PDS record fetch / avatar). */
  timeoutMs?: number;
  /** Allow http PDS/PLC endpoints (development fixture only). */
  allowHttp?: boolean;
  /** Upper bound on a getRecord JSON response body. */
  maxProfileBytes?: number;
  /** Upper bound on avatar bytes (also enforced by the route). */
  maxAvatarBytes?: number;
  /** Avatar bytes cache bounds/TTL. */
  maxAvatarEntries?: number;
  maxAvatarCacheBytes?: number;
  avatarTtlMs?: number;
  /** Max parallel lookups in lookupMany. */
  concurrency?: number;
}

interface CachedIdentity {
  identity: ResolvedPublicIdentity;
  pdsUrl?: string;
  avatarCid?: string;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

export class BoundedTtlCache<T> {
  private readonly entries = new Map<string, CacheEntry<T>>();

  constructor(
    private readonly maxEntries: number,
    private readonly now: () => number,
  ) {}

  get size(): number {
    return this.entries.size;
  }

  get(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    // Refresh recency (Map preserves insertion order).
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T, ttlMs: number): void {
    if (this.entries.has(key)) this.entries.delete(key);
    while (this.entries.size >= Math.max(1, this.maxEntries)) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
    this.entries.set(key, { value, expiresAt: this.now() + ttlMs });
  }

  delete(key: string): boolean {
    return this.entries.delete(key);
  }
}

const HANDLE_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const DID_PATTERN = /^did:[a-z0-9]+:[A-Za-z0-9._:%-]+$/;
const ACCEPTED_MIME = new Set<string>(ACCEPTED_MEDIA_MIME_TYPES);
const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });

export function normalizeHandle(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  let candidate = value.trim();
  if (/^at:\/\//i.test(candidate)) candidate = candidate.slice(5);
  if (!candidate || candidate.length > 253) return undefined;
  if (/[\s/@?#\\]/.test(candidate)) return undefined;
  const labels = candidate.toLowerCase().split('.');
  if (labels.length < 2) return undefined;
  if (!labels.every((label) => HANDLE_LABEL.test(label))) return undefined;
  return labels.join('.');
}

// Extract the first `alsoKnownAs` `at://<handle>` entry from a DID document.
export function extractHandleFromDidDocument(document: unknown): string | undefined {
  if (!document || typeof document !== 'object') return undefined;
  const alsoKnownAs = (document as { alsoKnownAs?: unknown }).alsoKnownAs;
  if (!Array.isArray(alsoKnownAs)) return undefined;
  for (const entry of alsoKnownAs) {
    if (typeof entry !== 'string') continue;
    if (!/^at:\/\//i.test(entry)) continue;
    const handle = normalizeHandle(entry);
    if (handle) return handle;
  }
  return undefined;
}

function serviceTypeMatches(type: unknown, wanted: string): boolean {
  if (typeof type === 'string') return type === wanted;
  return Array.isArray(type) && type.some((entry) => entry === wanted);
}

// Extract the DID document's atproto PDS service endpoint. Only https is
// accepted in production; `allowHttp` enables the local development fixture.
export function extractPdsEndpoint(document: unknown, allowHttp = false): string | undefined {
  if (!document || typeof document !== 'object') return undefined;
  const services = (document as { service?: unknown }).service;
  if (!Array.isArray(services)) return undefined;
  for (const service of services) {
    if (!service || typeof service !== 'object') continue;
    const candidate = service as { id?: unknown; type?: unknown; serviceEndpoint?: unknown };
    if (typeof candidate.id !== 'string') continue;
    if (!candidate.id.endsWith('#atproto_pds') && candidate.id !== 'atproto_pds') continue;
    if (!serviceTypeMatches(candidate.type, 'AtprotoPersonalDataServer')) continue;
    if (typeof candidate.serviceEndpoint !== 'string') continue;
    let url: URL;
    try {
      url = new URL(candidate.serviceEndpoint);
    } catch {
      continue;
    }
    if (url.username || url.password || url.search || url.hash) continue;
    if (url.protocol !== 'https:' && !(allowHttp && url.protocol === 'http:')) continue;
    const path = url.pathname.replace(/\/+$/, '');
    return `${url.origin}${path}`;
  }
  return undefined;
}

function normalizeDisplayName(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const cleaned = stripControlCharacters(value).trim();
  if (!cleaned) return undefined;
  if (countGraphemes(cleaned) <= 64 && utf8ByteLength(cleaned) <= 256) return cleaned;
  let out = '';
  let graphemes = 0;
  for (const segment of segmenter.segment(cleaned)) {
    if (graphemes >= 64) break;
    const next = out + segment.segment;
    if (utf8ByteLength(next) > 256) break;
    out = next;
    graphemes += 1;
  }
  return out.trim() || undefined;
}

function parseAvatarBlob(value: unknown): BlobRefView | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const blob = value as { ref?: unknown; mimeType?: unknown; size?: unknown };
  const ref = blob.ref;
  if (!ref || typeof ref !== 'object') return undefined;
  const cid = (ref as { $link?: unknown }).$link;
  if (typeof cid !== 'string' || !validateCidString(cid, { flavor: 'raw' })) return undefined;
  const mimeType = typeof blob.mimeType === 'string' ? blob.mimeType.trim().toLowerCase() : '';
  if (!ACCEPTED_MIME.has(mimeType)) return undefined;
  const size =
    typeof blob.size === 'number' && Number.isFinite(blob.size) && blob.size > 0
      ? Math.floor(blob.size)
      : 0;
  if (size > MAX_AVATAR_BYTES) return undefined;
  return { cid, mimeType, size };
}

export function parseBlueskyProfileRecord(value: unknown): {
  displayName?: string;
  avatar?: BlobRefView;
} {
  if (!value || typeof value !== 'object') return {};
  const record = value as { displayName?: unknown; avatar?: unknown };
  const displayName = normalizeDisplayName(record.displayName);
  const avatar = parseAvatarBlob(record.avatar);
  return {
    ...(displayName !== undefined ? { displayName } : {}),
    ...(avatar !== undefined ? { avatar } : {}),
  };
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

// Merge priority (D42, amending #76): a set space.chatmo.profile wins for
// display name and avatar on chatmo surfaces; the public Bluesky profile is
// the fallback. Bio always comes from the space profile, and the handle always
// comes from identity resolution (DID document), enabling the @handle display
// even when the space has no profile record.
export function mergePublicProfile(
  spaceProfile: PublicProfile | undefined,
  identity: ResolvedPublicIdentity | undefined,
): PublicProfile | undefined {
  const displayName = nonEmpty(spaceProfile?.displayName) ?? nonEmpty(identity?.displayName);
  const bio = nonEmpty(spaceProfile?.bio);
  const avatar = spaceProfile?.avatar ?? identity?.avatar;
  const handle = nonEmpty(identity?.handle);
  if (!displayName && !bio && !avatar && !handle) return undefined;
  return {
    ...(displayName !== undefined ? { displayName } : {}),
    ...(bio !== undefined ? { bio } : {}),
    ...(avatar !== undefined ? { avatar: { ...avatar } } : {}),
    ...(handle !== undefined ? { handle } : {}),
  };
}

async function runWithTimeout<T>(
  task: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error('profile lookup timed out'));
    }, timeoutMs);
  });
  try {
    return await Promise.race([task(controller.signal), timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function readResponseBytes(
  response: Response,
  maxBytes: number,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const declared = response.headers.get('content-length');
  if (declared !== null) {
    const length = Number(declared);
    if (Number.isFinite(length) && length > maxBytes) {
      await response.body?.cancel().catch(() => {});
      throw new Error('response exceeds byte limit');
    }
  }
  if (!response.body) return new Uint8Array(0);
  const reader = response.body.getReader();
  let aborted = signal?.aborted ?? false;
  const onAbort = () => {
    aborted = true;
    void reader.cancel().catch(() => {});
  };
  if (aborted) {
    await reader.cancel().catch(() => {});
    throw new Error('response read aborted');
  }
  signal?.addEventListener('abort', onAbort, { once: true });
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (aborted) throw new Error('response read aborted');
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('response exceeds byte limit');
      }
      chunks.push(value);
    }
  } finally {
    signal?.removeEventListener('abort', onAbort);
    try {
      reader.releaseLock();
    } catch {
      /* already released after cancel */
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export function createPublicProfileService(
  options: PublicProfileServiceOptions,
): PublicProfileService {
  const allowHttp = options.allowHttp ?? false;
  // Production lookups of member-controlled PDS URLs go through the pinned,
  // private-IP-blocking, no-redirect fetch. Only the explicit dev fixture keeps
  // the unrestricted fetch so loopback http PDSes still work in tests/dev.
  const fetchImpl: FetchLike = options.fetch
    ?? (allowHttp
      ? (input, init) => globalThis.fetch(input, init)
      : (input, init) => safeFetch(input, init));
  const now = options.now ?? (() => Date.now());
  const ttlMs = options.ttlMs ?? 10 * 60_000;
  const negativeTtlMs = options.negativeTtlMs ?? 5 * 60_000;
  const failureTtlMs = options.failureTtlMs ?? 60_000;
  const timeoutMs = options.timeoutMs ?? 2_500;
  const maxProfileBytes = options.maxProfileBytes ?? 64 * 1024;
  const maxAvatarBytes = options.maxAvatarBytes ?? MAX_AVATAR_BYTES;
  const maxAvatarEntries = options.maxAvatarEntries ?? 32;
  const maxAvatarCacheBytes = options.maxAvatarCacheBytes ?? 8 * 1024 * 1024;
  const avatarTtlMs = options.avatarTtlMs ?? 5 * 60_000;
  const concurrency = Math.max(1, options.concurrency ?? 6);

  const cache = new BoundedTtlCache<CachedIdentity>(options.maxEntries ?? 512, now);
  const inflight = new Map<string, Promise<CachedIdentity>>();
  const avatarCache = new BoundedTtlCache<{ data: Uint8Array; mimeType: AcceptedImageMimeType }>(
    maxAvatarEntries,
    now,
  );
  let avatarCacheBytes = 0;
  const avatarCacheSizes = new Map<string, number>();

  function setAvatarCache(
    key: string,
    value: { data: Uint8Array; mimeType: AcceptedImageMimeType },
    ttlMsForEntry: number,
  ): void {
    if (value.data.byteLength > maxAvatarCacheBytes) return;
    while (
      (avatarCache.size >= maxAvatarEntries || avatarCacheBytes + value.data.byteLength > maxAvatarCacheBytes) &&
      avatarCache.size > 0
    ) {
      // Evict the oldest entry; BoundedTtlCache does not expose keys, so keep
      // a tiny parallel key list ordered by insertion/recency.
      const oldest = avatarCacheKeys.values().next().value;
      if (oldest === undefined) break;
      avatarCacheKeys.delete(oldest);
      const oldSize = avatarCacheSizes.get(oldest) ?? 0;
      avatarCacheSizes.delete(oldest);
      avatarCacheBytes -= oldSize;
      avatarCache.delete(oldest);
    }
    avatarCacheKeys.add(key);
    avatarCacheSizes.set(key, value.data.byteLength);
    avatarCacheBytes += value.data.byteLength;
    avatarCache.set(key, value, ttlMsForEntry);
  }

  function getAvatarCache(
    key: string,
  ): { data: Uint8Array; mimeType: AcceptedImageMimeType } | undefined {
    const hit = avatarCache.get(key);
    if (hit) {
      avatarCacheKeys.delete(key);
      avatarCacheKeys.add(key);
    }
    return hit;
  }

  // Ordered key set mirroring avatarCache entries (oldest first).
  const avatarCacheKeys = new Set<string>();

  async function resolveIdentity(did: string): Promise<{ value: CachedIdentity; ttlMs: number }> {
    if (!DID_PATTERN.test(did)) {
      return { value: { identity: {} }, ttlMs: failureTtlMs };
    }
    let document: unknown;
    try {
      document = await runWithTimeout(
        (signal) => {
          perfCounter('pds.did.resolve');
          return perfSpan('external.pds.did.resolve', () => options.resolveDid(did, { signal }));
        },
        timeoutMs,
      );
    } catch {
      return { value: { identity: {} }, ttlMs: failureTtlMs };
    }
    if (!document || typeof document !== 'object') {
      return { value: { identity: {} }, ttlMs: failureTtlMs };
    }
    const handle = extractHandleFromDidDocument(document);
    const pdsUrl = extractPdsEndpoint(document, allowHttp);
    if (!pdsUrl) {
      return { value: { identity: handle ? { handle } : {} }, ttlMs: negativeTtlMs };
    }
    const recordUrl =
      `${pdsUrl}/xrpc/com.atproto.repo.getRecord?repo=${encodeURIComponent(did)}` +
      `&collection=app.bsky.actor.profile&rkey=self`;
    let response: Response;
    try {
      response = await runWithTimeout(
        (signal) => {
          perfCounter('pds.profile.get');
          return perfSpan('external.pds.profile.get', () =>
            fetchImpl(recordUrl, {
              signal,
              headers: { accept: 'application/json' },
            }),
          );
        },
        timeoutMs,
      );
    } catch {
      return {
        value: { identity: handle ? { handle } : {}, pdsUrl },
        ttlMs: failureTtlMs,
      };
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      const notFound = response.status === 400 || response.status === 404;
      return {
        value: { identity: handle ? { handle } : {}, pdsUrl },
        ttlMs: notFound ? negativeTtlMs : failureTtlMs,
      };
    }
    let parsed: unknown;
    try {
      const bytes = await runWithTimeout(
        (signal) => readResponseBytes(response, maxProfileBytes, signal),
        timeoutMs,
      );
      parsed = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return {
        value: { identity: handle ? { handle } : {}, pdsUrl },
        ttlMs: failureTtlMs,
      };
    }
    const value =
      parsed && typeof parsed === 'object' ? (parsed as { value?: unknown }).value : undefined;
    const profile = parseBlueskyProfileRecord(value);
    const hasProfile = profile.displayName !== undefined || profile.avatar !== undefined;
    const identity: ResolvedPublicIdentity = {
      ...(handle !== undefined ? { handle } : {}),
      ...(profile.displayName !== undefined ? { displayName: profile.displayName } : {}),
      ...(profile.avatar !== undefined ? { avatar: { ...profile.avatar } } : {}),
    };
    return {
      value: {
        identity,
        pdsUrl,
        ...(profile.avatar !== undefined ? { avatarCid: profile.avatar.cid } : {}),
      },
      ttlMs: hasProfile ? ttlMs : negativeTtlMs,
    };
  }

  function loadEntry(did: string): Promise<CachedIdentity> {
    const cached = cache.get(did);
    if (cached) {
      perfCounter('profile.public.hit');
      return Promise.resolve(cached);
    }
    const pending = inflight.get(did);
    if (pending) {
      perfCounter('profile.public.pending');
      return pending;
    }
    perfCounter('profile.public.miss');
    const promise = resolveIdentity(did)
      .then(({ value, ttlMs: entryTtl }) => {
        cache.set(did, value, entryTtl);
        return value;
      })
      .catch(() => {
        const fallback: CachedIdentity = { identity: {} };
        cache.set(did, fallback, failureTtlMs);
        return fallback;
      })
      .finally(() => {
        inflight.delete(did);
      });
    inflight.set(did, promise);
    return promise;
  }

  function sanitize(identity: ResolvedPublicIdentity): ResolvedPublicIdentity {
    return {
      ...(identity.handle !== undefined ? { handle: identity.handle } : {}),
      ...(identity.displayName !== undefined ? { displayName: identity.displayName } : {}),
      ...(identity.avatar !== undefined ? { avatar: { ...identity.avatar } } : {}),
    };
  }

  async function lookup(did: string): Promise<ResolvedPublicIdentity> {
    const entry = await loadEntry(did);
    return sanitize(entry.identity);
  }

  async function lookupMany(dids: readonly string[]): Promise<Map<string, ResolvedPublicIdentity>> {
    const unique = [...new Set(dids)];
    const out = new Map<string, ResolvedPublicIdentity>();
    let index = 0;
    async function worker(): Promise<void> {
      for (;;) {
        const current = index;
        index += 1;
        if (current >= unique.length) return;
        const did = unique[current]!;
        out.set(did, await lookup(did));
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, unique.length) }, () => worker()));
    return out;
  }

  async function getAvatar(
    did: string,
  ): Promise<{ data: Uint8Array; mimeType: AcceptedImageMimeType; version: string } | null> {
    const entry = await loadEntry(did);
    const pdsUrl = entry.pdsUrl;
    const cid = entry.avatarCid;
    if (!pdsUrl || !cid) return null;
    const key = `${did}\0${cid}`;
    const cached = getAvatarCache(key);
    if (cached) {
      perfCounter('profile.avatar.hit');
      return { ...cached, version: cid };
    }
    perfCounter('profile.avatar.miss');
    const blobUrl =
      `${pdsUrl}/xrpc/com.atproto.sync.getBlob?did=${encodeURIComponent(did)}` +
      `&cid=${encodeURIComponent(cid)}`;
    try {
      const response = await runWithTimeout(
        (signal) => {
          perfCounter('pds.avatar.get');
          return perfSpan('external.pds.avatar.get', () => fetchImpl(blobUrl, { signal }));
        },
        timeoutMs,
      );
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        return null;
      }
      const bytes = await runWithTimeout(
        (signal) => readResponseBytes(response, maxAvatarBytes, signal),
        timeoutMs,
      );
      if (bytes.byteLength === 0 || bytes.byteLength > maxAvatarBytes) return null;
      const mimeType = detectImageMimeType(bytes);
      if (!mimeType) return null;
      setAvatarCache(key, { data: bytes, mimeType }, avatarTtlMs);
      return { data: bytes, mimeType, version: cid };
    } catch {
      return null;
    }
  }

  return { lookup, lookupMany, getAvatar };
}
