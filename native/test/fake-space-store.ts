import type {
  SpaceGetResult,
  SpaceListedRecord,
  SpaceReadClient,
  SpaceStore,
  SpaceWriteResult,
} from '../src/data/spaces';

export interface StoredRecord {
  collection: string;
  rkey: string;
  cid: string;
  value: unknown;
  valid?: boolean;
}

let cidCounter = 0;
function nextCid(): string {
  cidCounter += 1;
  return `bafyfakecid${cidCounter.toString().padStart(4, '0')}`;
}

export function recordNotFoundError(): Error {
  const error = new Error('Record not found');
  Object.assign(error, { error: 'RecordNotFound', status: 400 });
  return error;
}

/** In-memory SpaceStore fake shared by the native data-layer tests. */
export class FakeSpaceStore implements SpaceStore {
  readonly did: string;
  readonly uri: string;
  readonly records = new Map<string, StoredRecord>();
  readonly calls: Array<{ method: string; args: unknown[] }> = [];
  private tidCounter = 0;
  pageSizeOverride?: number;

  constructor(did: string, uri = `at:space/${did}/space.chatmo.community/self`) {
    this.did = did;
    this.uri = uri;
  }

  private key(collection: string, rkey: string): string {
    return `${collection}/${rkey}`;
  }

  putStored(record: StoredRecord): StoredRecord {
    this.records.set(this.key(record.collection, record.rkey), record);
    return record;
  }

  async create(record: unknown, options?: { rkey?: string; validate?: boolean; signal?: AbortSignal }): Promise<SpaceWriteResult> {
    this.calls.push({ method: 'create', args: [record, options] });
    const value = record as { $type: string };
    const rkey = options?.rkey ?? `tid${(this.tidCounter += 1)}`;
    const cid = nextCid();
    const uri = `at://${this.did}/${value.$type}/${rkey}`;
    this.putStored({ collection: value.$type, rkey, cid, value, valid: true });
    return { uri, cid };
  }

  async put(record: unknown, options?: { rkey?: string; validate?: boolean; signal?: AbortSignal }): Promise<SpaceWriteResult> {
    this.calls.push({ method: 'put', args: [record, options] });
    const value = record as { $type: string };
    const rkey = options?.rkey;
    if (!rkey) throw new TypeError('rkey required');
    const cid = nextCid();
    const uri = `at://${this.did}/${value.$type}/${rkey}`;
    this.putStored({ collection: value.$type, rkey, cid, value, valid: true });
    return { uri, cid };
  }

  async delete(collection: string, options?: { rkey?: string; signal?: AbortSignal }): Promise<void> {
    this.calls.push({ method: 'delete', args: [collection, options] });
    const rkey = options?.rkey;
    if (!rkey) throw new TypeError('rkey required');
    this.records.delete(this.key(collection, rkey));
  }

  async get(collection: string, options?: { rkey?: string; repo?: string; signal?: AbortSignal }): Promise<SpaceGetResult> {
    this.calls.push({ method: 'get', args: [collection, options] });
    const rkey = options?.rkey;
    if (!rkey) throw new TypeError('rkey required');
    const stored = this.records.get(this.key(collection, rkey));
    if (!stored) throw recordNotFoundError();
    const repo = options?.repo ?? this.did;
    return {
      uri: `at://${repo}/${collection}/${rkey}`,
      cid: stored.cid,
      value: stored.value,
    };
  }

  async list(
    collection: string,
    options?: { repo?: string; limit?: number; cursor?: string; signal?: AbortSignal },
  ): Promise<{ records: SpaceListedRecord[]; cursor?: string }> {
    this.calls.push({ method: 'list', args: [collection, options] });
    const repo = options?.repo ?? this.did;
    const all = [...this.records.values()]
      .filter((record) => record.collection === collection)
      .sort((a, b) => a.rkey.localeCompare(b.rkey));
    const pageSize = this.pageSizeOverride ?? 100;
    const start = options?.cursor ? Number(options.cursor) : 0;
    const slice = all.slice(start, start + pageSize);
    const next = start + pageSize < all.length ? String(start + pageSize) : undefined;
    return {
      records: slice.map((record) => ({
        collection: repo === this.did ? record.collection : record.collection,
        rkey: record.rkey,
        cid: record.cid,
        valid: record.valid !== false,
        ...(record.valid === false ? {} : { value: record.value }),
      })),
      ...(next ? { cursor: next } : {}),
    };
  }
}

export function fakeReadClient(inner: SpaceStore): SpaceReadClient {
  return {
    did: inner.did,
    uri: inner.uri,
    get: (collection, options) => inner.get(collection, options),
    list: (collection, options) => inner.list(collection, options),
  };
}
