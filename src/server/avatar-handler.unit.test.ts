import { describe, expect, it, vi } from 'vitest';
import { createAvatarHandler, type AvatarRouteContext } from './avatar-handler';
import type { AvatarResult } from './space-view';

const DID = 'did:plc:k72mqx4v5tz2b3n7w6r4yf2a';
const OTHER = 'did:plc:p4n7w3x2q6z5v4b3m2k7r6yf';
const PNG = new Uint8Array(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mN4kR+DFTEMLQkAoT5swZgI26EAAAAASUVORK5CYII=',
    'base64',
  ),
);

function makeContext(url = `https://chatmo.test/avatar/${DID}`, sid: string | undefined = 'sid-1') {
  return {
    params: { did: DID },
    cookies: { get: (name: string) => (name === 'sid' && sid !== undefined ? { value: sid } : undefined) },
    request: new Request(url),
  } satisfies AvatarRouteContext;
}

function makeHandler(avatar: AvatarResult | null | (() => Promise<AvatarResult | null>)) {
  const getAvatar = vi.fn(async () => (typeof avatar === 'function' ? avatar() : avatar));
  const resolveViewer = vi.fn(async () => ({ did: OTHER, view: { getAvatar } }));
  const handler = createAvatarHandler({ resolveViewer });
  return { handler, getAvatar, resolveViewer };
}

describe('avatar proxy route handler', () => {
  it('rejects malformed DIDs before resolving a session', async () => {
    const { handler, resolveViewer } = makeHandler({ data: PNG, mimeType: 'image/png', version: 'v1' });
    for (const did of ['', 'not-a-did', 'https://evil.example/a.png', 'did:plc:', 'did:plc:bad/path']) {
      const response = await handler({ ...makeContext(), params: { did } });
      expect(response.status).toBe(400);
      expect(await response.text()).toBe('bad avatar request');
    }
    expect(resolveViewer).not.toHaveBeenCalled();
  });

  it('requires a signed-in session', async () => {
    const { handler, resolveViewer } = makeHandler({ data: PNG, mimeType: 'image/png', version: 'v1' });
    resolveViewer.mockResolvedValueOnce(null as never);
    const response = await handler(makeContext(`https://chatmo.test/avatar/${DID}`, undefined));
    expect(response.status).toBe(401);
    expect(await response.text()).toBe('sign in first');
  });

  it('returns 404 when no avatar resolves and 500 on unexpected lookup failure', async () => {
    const none = makeHandler(null);
    const response = await none.handler(makeContext());
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('not found');

    const failing = makeHandler(async () => {
      throw new Error('upstream');
    });
    const error = await failing.handler(makeContext());
    expect(error.status).toBe(500);
    expect(await error.text()).toBe('avatar unavailable');
  });

  it('validates image magic bytes and size before serving', async () => {
    const notImage = makeHandler({
      data: new TextEncoder().encode('<html>not an image</html>'),
      mimeType: 'image/png',
      version: 'v1',
    });
    const bad = await notImage.handler(makeContext());
    expect(bad.status).toBe(404);
    expect(await bad.text()).toBe('not found');

    const empty = makeHandler({ data: new Uint8Array(), mimeType: 'image/png', version: 'v1' });
    expect((await empty.handler(makeContext())).status).toBe(404);

    const huge = makeHandler({
      data: new Uint8Array(2 * 1024 * 1024 + 1),
      mimeType: 'image/png',
      version: 'v1',
    });
    expect((await huge.handler(makeContext())).status).toBe(404);
  });

  it('serves a validated avatar with proxy cache headers and ETag revalidation', async () => {
    const { handler, getAvatar } = makeHandler({
      data: PNG,
      // A lying upstream MIME type is ignored in favour of the detected bytes.
      mimeType: 'image/jpeg',
      version: 'bafkreif7yeehlme6jmawebx7h5oannf2zor45auq2chewt64ugwcu5piya',
    });
    const response = await handler(makeContext(`https://chatmo.test/avatar/${DID}?url=https://evil.example/x.png`));
    expect(getAvatar).toHaveBeenCalledWith(OTHER, DID);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('content-length')).toBe(String(PNG.byteLength));
    expect(response.headers.get('cache-control')).toBe('private, no-cache');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('content-security-policy')).toBe("default-src 'none'");
    expect(response.headers.get('content-disposition')).toBe('inline');
    const etag = response.headers.get('etag');
    expect(etag).toBe('"bafkreif7yeehlme6jmawebx7h5oannf2zor45auq2chewt64ugwcu5piya"');
    expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual(Array.from(PNG));

    const revalidated = await handler(
      makeContext(`https://chatmo.test/avatar/${DID}`, 'sid-1'),
    );
    expect(revalidated.status).toBe(200);
    const notModified = await handler({
      ...makeContext(),
      request: new Request(`https://chatmo.test/avatar/${DID}`, {
        headers: { 'if-none-match': etag ?? '' },
      }),
    });
    expect(notModified.status).toBe(304);
    expect(notModified.headers.get('etag')).toBe(etag);
    expect(notModified.headers.get('cache-control')).toBe('private, no-cache');
    expect(notModified.headers.get('content-security-policy')).toBe("default-src 'none'");
    expect(await notModified.text()).toBe('');

    const wrongEtag = await handler({
      ...makeContext(),
      request: new Request(`https://chatmo.test/avatar/${DID}`, {
        headers: { 'if-none-match': '"other"' },
      }),
    });
    expect(wrongEtag.status).toBe(200);
  });
});
