// Deterministic placeholder blobs for fake mode. The bytes are the same tiny
// solid-colour PNGs that scripts/seed.mjs uploads, addressed by valid CIDv1 raw
// sha256 CIDs computed from those bytes.
import { cidForRawBytes } from '@atproto/lex';
import type { BlobRefView } from './space-view';

const FIXTURE_PNGS = {
  coral: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mN4kR+DFTEMLQkAoT5swZgI26EAAAAASUVORK5CYII=',
  teal: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mPQa2vHihiGlgQAr0pOwdIqOmsAAAAASUVORK5CYII=',
  sky: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mPwazmCFTEMLQkAi5FlgYTUG8YAAAAASUVORK5CYII=',
  plum: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mPoipmCFTEMLQkA6mRegdbhZS0AAAAASUVORK5CYII=',
} as const;

export type FixturePngName = keyof typeof FIXTURE_PNGS;

export interface FakeBlobEntry {
  bytes: Uint8Array;
  mimeType: string;
  repos: Set<string>;
}

export const fakeBlobStore = new Map<string, FakeBlobEntry>();

function decodeBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export const fixturePngs = {} as Record<FixturePngName, BlobRefView>;

for (const [name, base64] of Object.entries(FIXTURE_PNGS) as [FixturePngName, string][]) {
  const bytes = decodeBase64(base64);
  const cid = (await cidForRawBytes(bytes)).toString();
  fixturePngs[name] = { cid, mimeType: 'image/png', size: bytes.byteLength };
  fakeBlobStore.set(cid, { bytes, mimeType: 'image/png', repos: new Set() });
}

export function ownFakeBlob(repo: string, cid: string): void {
  fakeBlobStore.get(cid)?.repos.add(repo);
}

// Store uploaded bytes and register the uploading repo as an owner, returning
// the typed blob ref kept in the fake record.
export async function storeFakeBlob(
  repo: string,
  bytes: Uint8Array,
  mimeType: string,
): Promise<BlobRefView> {
  const cid = (await cidForRawBytes(bytes)).toString();
  const existing = fakeBlobStore.get(cid);
  if (existing) {
    existing.repos.add(repo);
    existing.mimeType = mimeType;
  } else fakeBlobStore.set(cid, { bytes, mimeType, repos: new Set([repo]) });
  return { cid, mimeType, size: bytes.byteLength };
}
