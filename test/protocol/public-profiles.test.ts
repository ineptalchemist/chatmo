// Protocol test for the public Bluesky profile lookup (issue #76) against the
// in-process dev-env TestPds/TestPlc: DID document handle + PDS endpoint, the
// public app.bsky.actor.profile/self record and the public sync.getBlob avatar.
import { rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TestNetworkNoAppView } from '@atproto/dev-env';
import { createDidResolver, type AtprotoDidResolver } from '@atproto-labs/did-resolver';
import { createPublicProfileService } from '../../src/server/public-profiles';

const PASSWORD = 'hunter2hunter2';
const PNG_BYTES = new Uint8Array(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mN4kR+DFTEMLQkAoT5swZgI26EAAAAASUVORK5CYII=',
    'base64',
  ),
);

let network: TestNetworkNoAppView;
let didResolver: AtprotoDidResolver;
let pdsTempDirs: string[] = [];

beforeAll(async () => {
  network = await TestNetworkNoAppView.create();
  const { cfg } = network.pds.ctx;
  const dirs = new Set<string>([dirname(cfg.db.accountDbLoc)]);
  if (cfg.blobstore.provider === 'disk') dirs.add(cfg.blobstore.location);
  pdsTempDirs = [...dirs];
  didResolver = createDidResolver({ plcDirectoryUrl: network.plc.url, allowHttp: true });
});

afterAll(async () => {
  try {
    await network?.close();
  } finally {
    for (const dir of pdsTempDirs) rmSync(dir, { recursive: true, force: true });
  }
});

async function createAccount(label: string) {
  const handle = `${label}.test`;
  const res = await fetch(`${network.pds.url}/xrpc/com.atproto.server.createAccount`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: `${label}@chatmo.test`, handle, password: PASSWORD }),
  });
  if (!res.ok) throw new Error(`createAccount ${handle}: ${res.status} ${await res.text()}`);
  const session = (await res.json()) as { did: string; handle: string; accessJwt: string };
  return { did: session.did, handle: session.handle, accessJwt: session.accessJwt };
}

describe('public profile lookup over a real PDS + PLC', () => {
  it('resolves the handle and reads the public Bluesky profile + avatar blob', async () => {
    const account = await createAccount('profilepublic');
    const service = createPublicProfileService({
      resolveDid: (did, options) => didResolver.resolve(did as never, options),
      allowHttp: true,
    });

    // With no app.bsky.actor.profile record, the handle still resolves and the
    // profile fields fall back to absent (non-Bsky PDS behaviour).
    const before = await service.lookup(account.did);
    expect(before).toEqual({ handle: account.handle });
    expect(await service.getAvatar(account.did)).toBeNull();

    // Upload an avatar blob and write a public Bluesky profile record.
    const upload = await fetch(`${network.pds.url}/xrpc/com.atproto.repo.uploadBlob`, {
      method: 'POST',
      headers: { authorization: `Bearer ${account.accessJwt}`, 'content-type': 'image/png' },
      body: PNG_BYTES,
    });
    expect(upload.ok).toBe(true);
    const blob = ((await upload.json()) as { blob: unknown }).blob;
    const put = await fetch(`${network.pds.url}/xrpc/com.atproto.repo.putRecord`, {
      method: 'POST',
      headers: { authorization: `Bearer ${account.accessJwt}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        repo: account.did,
        collection: 'app.bsky.actor.profile',
        rkey: 'self',
        record: {
          $type: 'app.bsky.actor.profile',
          displayName: 'Public Name',
          avatar: blob,
          createdAt: new Date().toISOString(),
        },
      }),
    });
    if (!put.ok) {
      throw new Error(`putRecord: ${put.status} ${await put.text()}`);
    }

    const fresh = createPublicProfileService({
      resolveDid: (did, options) => didResolver.resolve(did as never, options),
      allowHttp: true,
    });
    const after = await fresh.lookup(account.did);
    expect(after.handle).toBe(account.handle);
    expect(after.displayName).toBe('Public Name');
    expect(after.avatar?.mimeType).toBe('image/png');
    expect(after.avatar?.size).toBe(PNG_BYTES.byteLength);

    const avatar = await fresh.getAvatar(account.did);
    expect(avatar?.mimeType).toBe('image/png');
    expect(Array.from(avatar?.data ?? [])).toEqual(Array.from(PNG_BYTES));
  });
});
