// Native app-private friend observations (D34/D38). Not authoritative
// friendship state: friendships live in the two signed space halves. This
// store only remembers (a) previously verified timestamps for the grace
// cleanup, (b) repeated definitive-denial counts, and (c) the pending own-half
// expiry for accepted invites. Stored behind a small JSON key-value interface,
// shape-validated on every read and bounded in entry count. No secrets.
// Tests: native/test/data-friend-state.test.ts.
import {
  evaluateOwnHalfCleanup,
  type CleanupDenialKind,
  type OwnHalfCleanupReason,
} from '../../../shared/mutual-rules';

export interface FriendLocalState {
  viewerDid: string;
  otherDid: string;
  previouslyVerifiedAt: number | null;
  firstDeniedAt: number | null;
  denialSyncs: number;
  pendingHalfExpiresAt: number | null;
}

/** Small app-private key-value store interface (in-memory or platform KV). */
export interface FriendStateStorage {
  read(key: string): string | null | Promise<string | null>;
  write(key: string, value: string): void | Promise<void>;
  remove(key: string): void | Promise<void>;
}

/** In-memory default for tests and local development. */
export class MemoryFriendStateStorage implements FriendStateStorage {
  private readonly values = new Map<string, string>();

  read(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  write(key: string, value: string): void {
    this.values.set(key, value);
  }

  remove(key: string): void {
    this.values.delete(key);
  }

  get size(): number {
    return this.values.size;
  }

  snapshot(): Record<string, string> {
    return Object.fromEntries(this.values);
  }
}

export const FRIEND_STATE_STORAGE_KEY = 'chatmo.friend-local-state.v1';
export const DEFAULT_FRIEND_STATE_MAX_ENTRIES = 512;

interface StoredFriendStateDocument {
  v: 1;
  entries: FriendLocalState[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isTimestampOrNull(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}

/** Validate one observation read from storage; malformed entries are dropped. */
export function validateFriendLocalState(value: unknown): FriendLocalState | null {
  if (!isRecord(value)) return null;
  const viewerDid = value.viewerDid;
  const otherDid = value.otherDid;
  if (typeof viewerDid !== 'string' || viewerDid.length === 0 || viewerDid.length > 2048) {
    return null;
  }
  if (typeof otherDid !== 'string' || otherDid.length === 0 || otherDid.length > 2048) {
    return null;
  }
  if (!isTimestampOrNull(value.previouslyVerifiedAt)) return null;
  if (!isTimestampOrNull(value.firstDeniedAt)) return null;
  if (
    typeof value.denialSyncs !== 'number' ||
    !Number.isSafeInteger(value.denialSyncs) ||
    value.denialSyncs < 0
  ) {
    return null;
  }
  if (!isTimestampOrNull(value.pendingHalfExpiresAt)) return null;
  return {
    viewerDid,
    otherDid,
    previouslyVerifiedAt: value.previouslyVerifiedAt,
    firstDeniedAt: value.firstDeniedAt,
    denialSyncs: value.denialSyncs,
    pendingHalfExpiresAt: value.pendingHalfExpiresAt,
  };
}

function pairKey(viewerDid: string, otherDid: string): string {
  return `${viewerDid}\u0000${otherDid}`;
}

function parseStoredDocument(raw: string | null): FriendLocalState[] {
  if (typeof raw !== 'string' || raw.length === 0) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!isRecord(parsed) || parsed.v !== 1 || !Array.isArray(parsed.entries)) return [];
  const byKey = new Map<string, FriendLocalState>();
  for (const candidate of parsed.entries) {
    const state = validateFriendLocalState(candidate);
    if (!state) continue;
    const key = pairKey(state.viewerDid, state.otherDid);
    // Later duplicates replace earlier ones while keeping a deterministic order.
    byKey.delete(key);
    byKey.set(key, state);
  }
  return [...byKey.values()];
}

function serializeEntries(entries: readonly FriendLocalState[]): string {
  const document: StoredFriendStateDocument = { v: 1, entries: [...entries] };
  return JSON.stringify(document);
}

function cloneState(state: FriendLocalState): FriendLocalState {
  return { ...state };
}

export interface FriendLocalStateStoreOptions {
  storage?: FriendStateStorage;
  maxEntries?: number;
  key?: string;
}

/**
 * Local observations keyed by (viewer, other). Mutations are serialized so
 * concurrent reads/writes cannot lose an update, entries are shape-validated
 * on read, and the document is bounded to `maxEntries` (oldest evicted first).
 */
export class FriendLocalStateStore {
  private readonly storage: FriendStateStorage;
  private readonly maxEntries: number;
  private readonly key: string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(options: FriendLocalStateStoreOptions = {}) {
    this.storage = options.storage ?? new MemoryFriendStateStorage();
    const max = options.maxEntries ?? DEFAULT_FRIEND_STATE_MAX_ENTRIES;
    this.maxEntries = Number.isFinite(max) ? Math.max(0, Math.floor(max)) : DEFAULT_FRIEND_STATE_MAX_ENTRIES;
    this.key = options.key ?? FRIEND_STATE_STORAGE_KEY;
  }

  private runExclusive<T>(task: () => Promise<T>): Promise<T> {
    const result = this.queue.then(task, task);
    this.queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private async loadEntries(): Promise<FriendLocalState[]> {
    const raw = await this.storage.read(this.key);
    const entries = parseStoredDocument(raw);
    if (this.maxEntries <= 0) return [];
    return entries.length > this.maxEntries ? entries.slice(entries.length - this.maxEntries) : entries;
  }

  private async saveEntries(entries: FriendLocalState[]): Promise<void> {
    const bounded =
      this.maxEntries <= 0
        ? []
        : entries.length > this.maxEntries
          ? entries.slice(entries.length - this.maxEntries)
          : entries;
    if (bounded.length === 0) {
      await this.storage.remove(this.key);
      return;
    }
    await this.storage.write(this.key, serializeEntries(bounded));
  }

  get(viewerDid: string, otherDid: string): Promise<FriendLocalState | null> {
    return this.runExclusive(async () => {
      const entries = await this.loadEntries();
      const found = entries.find(
        (entry) => entry.viewerDid === viewerDid && entry.otherDid === otherDid,
      );
      return found ? cloneState(found) : null;
    });
  }

  listForViewer(viewerDid: string): Promise<FriendLocalState[]> {
    return this.runExclusive(async () => {
      const entries = await this.loadEntries();
      return entries.filter((entry) => entry.viewerDid === viewerDid).map(cloneState);
    });
  }

  recordVerified(viewerDid: string, otherDid: string, now: number): Promise<FriendLocalState> {
    return this.runExclusive(async () => {
      const entries = await this.loadEntries();
      const next: FriendLocalState = {
        viewerDid,
        otherDid,
        previouslyVerifiedAt: now,
        firstDeniedAt: null,
        denialSyncs: 0,
        pendingHalfExpiresAt: null,
      };
      const key = pairKey(viewerDid, otherDid);
      const remaining = entries.filter((entry) => pairKey(entry.viewerDid, entry.otherDid) !== key);
      remaining.push(next);
      await this.saveEntries(remaining);
      return cloneState(next);
    });
  }

  recordDefinitiveDenial(
    viewerDid: string,
    otherDid: string,
    now: number,
  ): Promise<FriendLocalState> {
    return this.runExclusive(async () => {
      const entries = await this.loadEntries();
      const key = pairKey(viewerDid, otherDid);
      const index = entries.findIndex((entry) => pairKey(entry.viewerDid, entry.otherDid) === key);
      const existing = index >= 0 ? (entries[index] as FriendLocalState) : null;
      const next: FriendLocalState = {
        viewerDid,
        otherDid,
        previouslyVerifiedAt: existing?.previouslyVerifiedAt ?? null,
        firstDeniedAt: existing?.firstDeniedAt ?? now,
        denialSyncs: (existing?.denialSyncs ?? 0) + 1,
        pendingHalfExpiresAt: existing?.pendingHalfExpiresAt ?? null,
      };
      const remaining = entries.filter((_, entryIndex) => entryIndex !== index);
      remaining.push(next);
      await this.saveEntries(remaining);
      return cloneState(next);
    });
  }

  /**
   * Record that an accepted invite's own half was written before the other
   * half exists. A previously verified edge keeps the marker it already has
   * (once verified, accepted-invite expiry no longer applies).
   */
  markAcceptedPending(viewerDid: string, otherDid: string, expiresAt: number): Promise<void> {
    return this.runExclusive(async () => {
      const entries = await this.loadEntries();
      const key = pairKey(viewerDid, otherDid);
      const index = entries.findIndex((entry) => pairKey(entry.viewerDid, entry.otherDid) === key);
      if (index >= 0) {
        const existing = entries[index] as FriendLocalState;
        if (existing.previouslyVerifiedAt !== null) return;
        existing.pendingHalfExpiresAt = expiresAt;
        await this.saveEntries(entries);
        return;
      }
      entries.push({
        viewerDid,
        otherDid,
        previouslyVerifiedAt: null,
        firstDeniedAt: null,
        denialSyncs: 0,
        pendingHalfExpiresAt: expiresAt,
      });
      await this.saveEntries(entries);
    });
  }

  /** Clear active cleanup state after the viewer's own half was removed. */
  clearAfterOwnHalfRemoved(viewerDid: string, otherDid: string): Promise<void> {
    return this.runExclusive(async () => {
      const entries = await this.loadEntries();
      const key = pairKey(viewerDid, otherDid);
      const remaining = entries.filter((entry) => pairKey(entry.viewerDid, entry.otherDid) !== key);
      if (remaining.length === entries.length) return;
      await this.saveEntries(remaining);
    });
  }

  /** Remove every observation (sign-out/device wipe). */
  clearAll(): Promise<void> {
    return this.runExclusive(async () => {
      await this.storage.remove(this.key);
    });
  }
}

export type GraceCleanupReason =
  | OwnHalfCleanupReason
  | 'pending-or-accept'
  | 'no-observation';

export interface GraceCleanupInput {
  denialKind: CleanupDenialKind;
  nowMs: number;
  /** True while the invite accept / pending half window is still open. */
  activePendingOrAccept?: boolean;
}

/**
 * D34 grace gate: remove an own half only for an edge that was previously
 * verified mutual, on a definitive denial, after at least two denial syncs
 * and at least 24 hours since the first denial. Never during a pending or
 * in-flight accept window. Re-verification clears the denial state.
 */
export function evaluateGraceCleanup(
  state: FriendLocalState | null,
  input: GraceCleanupInput,
): { remove: boolean; reason: GraceCleanupReason } {
  if (!state) return { remove: false, reason: 'no-observation' };
  if (input.activePendingOrAccept) return { remove: false, reason: 'pending-or-accept' };
  if (state.pendingHalfExpiresAt !== null && input.nowMs < state.pendingHalfExpiresAt) {
    return { remove: false, reason: 'pending-or-accept' };
  }
  const decision = evaluateOwnHalfCleanup({
    previouslyVerified: state.previouslyVerifiedAt !== null,
    denialKind: input.denialKind,
    denialSyncs: state.denialSyncs,
    firstDeniedAtMs: state.firstDeniedAt ?? input.nowMs,
    nowMs: input.nowMs,
  });
  return { remove: decision.remove, reason: decision.reason };
}
