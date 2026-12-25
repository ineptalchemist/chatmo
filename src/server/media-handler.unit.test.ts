import { describe, expect, it, vi } from 'vitest';
import {
  createMediaHandler,
  type MediaHandlerDeps,
  type MediaRouteContext,
} from './media-handler';

const REPO = 'did:plc:k72mqx4v5tz2b3n7w6r4yf2a';
const VIEWER = 'did:plc:p4n7w3x2q6z5v4b3m2k7r6yf';
const CID = 'bafkreif7yeehlme6jmawebx7h5oannf2zor45auq2chewt64ugwcu5piya';
const PNG = new Uint8Array(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mN4kR+DFTEMLQkAoT5swZgI26EAAAAASUVORK5CYII=',
    'base64',
  ),
);

type Blob = { data: Uint8Array; mimeType: string };

function makeContext(overrides: Partial<MediaRouteContext> = {}): MediaRouteContext {
  return {
    params: { repo: REPO, cid: CID },
    cookies: { get: (name: string) => (name === 'sid' ? { value: 'sid-1' } : undefined) },
    request: new Request(`https://chatmo.test/media/${REPO}/${CID}`),
    ...overrides,
  };
}

function makeHandler(blob: Blob | null | (() => Promise<Blob | null>)) {
  const getBlob = vi.fn(async () => (typeof blob === 'function' ? blob() : blob));
  const resolveViewer: MediaHandlerDeps['resolveViewer'] = vi.fn(async () => ({
    did: VIEWER,
    view: { getBlob },
  }));
  const handler = createMediaHandler({ resolveViewer });
  return { handler, getBlob, resolveViewer };
}

describe('media proxy route handler (#107)', () => {
  it('rejects malformed repo or CID before resolving a session', async () => {
    const { handler, resolveViewer } = makeHandler({ data: PNG, mimeType: 'image/png' });
    for (const repo of ['', 'not-a-did', 'https://evil.example/a.png', 'did:plc:']) {
      const response = await handler(makeContext({ params: { repo, cid: CID } }));
      expect(response.status).toBe(400);
      expect(await response.text()).toBe('bad blob request');
    }
    for (const cid of ['', 'not-a-cid', 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi']) {
      const response = await handler(makeContext({ params: { repo: REPO, cid } }));
      expect(response.status).toBe(400);
      expect(await response.text()).toBe('bad blob request');
    }
    expect(resolveViewer).not.toHaveBeenCalled();
  });

  it('requires a signed-in session', async () => {
    const { handler, resolveViewer } = makeHandler({ data: PNG, mimeType: 'image/png' });
    vi.mocked(resolveViewer).mockResolvedValueOnce(null);
    const response = await handler(makeContext());
    expect(response.status).toBe(401);
    expect(await response.text()).toBe('sign in first');
    expect(resolveViewer).toHaveBeenCalledWith('sid-1');
  });

  it('returns 404 for missing/non-image blobs and 500 on unexpected lookup failure', async () => {
    const none = makeHandler(null);
    expect((await none.handler(makeContext())).status).toBe(404);
    expect(await (await none.handler(makeContext())).text()).toBe('not found');

    const failing = makeHandler(async () => {
      throw new Error('upstream');
    });
    const error = await failing.handler(makeContext());
    expect(error.status).toBe(500);
    expect(await error.text()).toBe('blob unavailable');

    for (const mimeType of ['text/html', 'image/svg+xml', 'application/octet-stream', '']) {
      const { handler } = makeHandler({ data: PNG, mimeType });
      const response = await handler(makeContext());
      expect(response.status, mimeType).toBe(404);
    }
  });

  it('serves a validated image with proxy cache headers, ETag and private no-cache', async () => {
    const { handler, getBlob } = makeHandler({ data: PNG, mimeType: 'image/png; charset=binary' });
    const response = await handler(makeContext());
    expect(getBlob).toHaveBeenCalledWith(VIEWER, REPO, CID);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('content-length')).toBe(String(PNG.byteLength));
    expect(response.headers.get('cache-control')).toBe('private, no-cache');
    expect(response.headers.get('etag')).toBe(`"${CID}"`);
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('content-security-policy')).toBe("default-src 'none'");
    expect(response.headers.get('content-disposition')).toBe('inline');
    expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual(Array.from(PNG));
  });

  it('answers 304 for matching If-None-Match values and preserves revalidation headers', async () => {
    const etag = `"${CID}"`;
    for (const match of [etag, `W/${etag}`, `"other", ${etag}`, '*']) {
      const { handler } = makeHandler({ data: PNG, mimeType: 'image/png' });
      const response = await handler({
        ...makeContext(),
        request: new Request(`https://chatmo.test/media/${REPO}/${CID}`, {
          headers: { 'if-none-match': match },
        }),
      });
      expect(response.status, match).toBe(304);
      expect(response.headers.get('etag')).toBe(etag);
      expect(response.headers.get('cache-control')).toBe('private, no-cache');
      expect(response.headers.get('content-security-policy')).toBe("default-src 'none'");
      expect(await response.text()).toBe('');
    }

    const { handler } = makeHandler({ data: PNG, mimeType: 'image/png' });
    const mismatch = await handler({
      ...makeContext(),
      request: new Request(`https://chatmo.test/media/${REPO}/${CID}`, {
        headers: { 'if-none-match': '"other"' },
      }),
    });
    expect(mismatch.status).toBe(200);
  });
});
