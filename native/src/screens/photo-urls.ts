// Browser object-URL cache for story photos and avatars (D38 slice D):
// dedupes blob fetches per (repo, cid), creates one object URL per loaded
// photo and revokes URLs on clear/evict/retain. Blob loading and object-URL
// creation are injected so tests run without a DOM or network.
// Tests: native/test/screens-photo-urls.test.ts.
export interface PhotoBytes {
  bytes: Uint8Array;
  mimeType: string;
}

export type PhotoUrlStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface PhotoUrlState {
  status: PhotoUrlStatus;
  url?: string;
}

export interface PhotoUrlStoreOptions {
  load: (repo: string, cid: string, signal?: AbortSignal) => Promise<PhotoBytes>;
  createObjectUrl?: (bytes: Uint8Array, mimeType: string) => string;
  revokeObjectUrl?: (url: string) => void;
  maxEntries?: number;
}

interface Entry {
  state: PhotoUrlState;
  controller?: AbortController;
}

export const DEFAULT_PHOTO_URL_MAX_ENTRIES = 24;

function keyFor(repo: string, cid: string): string {
  return `${repo}\u0000${cid}`;
}

function defaultCreateObjectUrl(bytes: Uint8Array, mimeType: string): string {
  const copy = new Uint8Array(bytes);
  const blob = new Blob([copy.buffer as ArrayBuffer], {
    type: mimeType || 'application/octet-stream',
  });
  return URL.createObjectURL(blob);
}

function defaultRevokeObjectUrl(url: string): void {
  URL.revokeObjectURL(url);
}

export class PhotoUrlStore {
  private readonly entries = new Map<string, Entry>();
  private readonly listeners = new Set<() => void>();
  private readonly createObjectUrl: (bytes: Uint8Array, mimeType: string) => string;
  private readonly revokeObjectUrl: (url: string) => void;
  private readonly maxEntries: number;

  constructor(private readonly options: PhotoUrlStoreOptions) {
    if (!options || typeof options.load !== 'function') {
      throw new TypeError('PhotoUrlStore requires a load function');
    }
    this.createObjectUrl = options.createObjectUrl ?? defaultCreateObjectUrl;
    this.revokeObjectUrl = options.revokeObjectUrl ?? defaultRevokeObjectUrl;
    const max = options.maxEntries ?? DEFAULT_PHOTO_URL_MAX_ENTRIES;
    this.maxEntries =
      typeof max === 'number' && Number.isFinite(max)
        ? Math.max(1, Math.floor(max))
        : DEFAULT_PHOTO_URL_MAX_ENTRIES;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch {
        // listener errors never break photo loading
      }
    }
  }

  peek(repo: string, cid: string): PhotoUrlState {
    const entry = this.entries.get(keyFor(repo, cid));
    if (!entry) return { status: 'idle' };
    return { ...entry.state };
  }

  // Start loading once; later calls return the existing state (use retry()
  // after an error).
  request(repo: string, cid: string): PhotoUrlState {
    const key = keyFor(repo, cid);
    const existing = this.entries.get(key);
    if (existing) return { ...existing.state };
    const controller = new AbortController();
    const entry: Entry = { state: { status: 'loading' }, controller };
    this.entries.set(key, entry);
    let loaded: Promise<PhotoBytes>;
    try {
      loaded = this.options.load(repo, cid, controller.signal);
    } catch {
      entry.state = { status: 'error' };
      entry.controller = undefined;
      this.notify();
      return this.peek(repo, cid);
    }
    Promise.resolve(loaded).then(
        (photo) => {
          const current = this.entries.get(key);
          if (!current || current !== entry || controller.signal.aborted) return;
          let url: string;
          try {
            url = this.createObjectUrl(photo.bytes, photo.mimeType);
          } catch {
            current.state = { status: 'error' };
            current.controller = undefined;
            this.notify();
            return;
          }
          if (this.entries.get(key) !== current) {
            this.revokeObjectUrl(url);
            return;
          }
          current.state = { status: 'ready', url };
          current.controller = undefined;
          this.evictBeyondMax(key);
          this.notify();
        },
        () => {
          const current = this.entries.get(key);
          if (!current || current !== entry) return;
          if (controller.signal.aborted) return;
          current.state = { status: 'error' };
          current.controller = undefined;
          this.notify();
        },
    );
    this.notify();
    return this.peek(repo, cid);
  }

  retry(repo: string, cid: string): PhotoUrlState {
    const key = keyFor(repo, cid);
    const entry = this.entries.get(key);
    if (entry && entry.state.status !== 'error') return { ...entry.state };
    this.releaseEntry(key, entry);
    return this.request(repo, cid);
  }

  // Revoke and drop every entry not present in `active`.
  retain(active: ReadonlyArray<{ repo: string; cid: string }>): void {
    const keep = new Set(active.map((item) => keyFor(item.repo, item.cid)));
    let changed = false;
    for (const [key, entry] of [...this.entries]) {
      if (keep.has(key)) continue;
      this.releaseEntry(key, entry);
      changed = true;
    }
    if (changed) this.notify();
  }

  clear(): void {
    const hadEntries = this.entries.size > 0;
    for (const [key, entry] of [...this.entries]) {
      this.releaseEntry(key, entry);
    }
    this.entries.clear();
    if (hadEntries) this.notify();
  }

  dispose(): void {
    this.clear();
    this.listeners.clear();
  }

  get size(): number {
    return this.entries.size;
  }

  private releaseEntry(key: string, entry: Entry | undefined): void {
    if (!entry) return;
    entry.controller?.abort();
    if (entry.state.status === 'ready' && entry.state.url) {
      this.revokeObjectUrl(entry.state.url);
    }
    this.entries.delete(key);
  }

  private evictBeyondMax(keepKey: string): void {
    if (this.entries.size <= this.maxEntries) return;
    for (const [key, entry] of [...this.entries]) {
      if (this.entries.size <= this.maxEntries) break;
      if (key === keepKey) continue;
      if (entry.state.status === 'loading') continue;
      this.releaseEntry(key, entry);
    }
  }
}
