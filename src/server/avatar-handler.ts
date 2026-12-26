// BFF avatar proxy (issue #76): serves the resolved member avatar (space
// profile avatar for the owner/mutual when set, D42; public Bluesky profile
// avatar fallback) without ever
// exposing a third-party URL or PDS credential to the browser. DID-scoped
// only: the route never forwards a client-supplied URL.
import { detectImageMimeType } from './image-type';
import { MAX_AVATAR_BYTES } from './media-limits';
import type { AvatarResult } from './space-view';

const DID_PATTERN = /^did:[a-z0-9]+:[A-Za-z0-9._:%-]+$/;
const CACHE_CONTROL = 'private, no-cache';

export interface AvatarRouteContext {
  params: Record<string, string | undefined>;
  cookies: { get(name: string): { value: string } | undefined };
  request: Request;
}

export interface AvatarHandlerDeps {
  resolveViewer(
    cookieSid: string | undefined,
  ): Promise<{
    did: string;
    view: { getAvatar(viewerDid: string, subjectDid: string): Promise<AvatarResult | null> };
  } | null>;
}

function matchesEtag(header: string, etag: string): boolean {
  return header.split(',').some((raw) => {
    const token = raw.trim();
    return token === etag || token === `W/${etag}` || token === '*';
  });
}

function plain(status: number, body: string): Response {
  return new Response(body, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
}

export function createAvatarHandler(deps: AvatarHandlerDeps) {
  return async function handleAvatarRequest(context: AvatarRouteContext): Promise<Response> {
    const did = context.params.did ?? '';
    if (!DID_PATTERN.test(did)) return plain(400, 'bad avatar request');

    const session = await deps.resolveViewer(context.cookies.get('sid')?.value);
    if (!session) return plain(401, 'sign in first');

    let avatar: AvatarResult | null;
    try {
      avatar = await session.view.getAvatar(session.did, did);
    } catch {
      return plain(500, 'avatar unavailable');
    }
    if (!avatar) return plain(404, 'not found');

    const data = new Uint8Array(avatar.data);
    if (data.byteLength === 0 || data.byteLength > MAX_AVATAR_BYTES) {
      return plain(404, 'not found');
    }
    // Validate the bytes by magic number; the upstream MIME type is not trusted.
    const mimeType = detectImageMimeType(data);
    if (!mimeType) return plain(404, 'not found');

    const version = String(avatar.version ?? '').replace(/[^A-Za-z0-9._:-]/g, '') || 'avatar';
    const etag = `"${version}"`;
    const cacheHeaders = {
      ETag: etag,
      'Cache-Control': CACHE_CONTROL,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
    };

    const ifNoneMatch = context.request.headers.get('if-none-match');
    if (ifNoneMatch && matchesEtag(ifNoneMatch, etag)) {
      return new Response(null, { status: 304, headers: cacheHeaders });
    }

    return new Response(data, {
      status: 200,
      headers: {
        ...cacheHeaders,
        'Content-Type': mimeType,
        'Content-Length': String(data.byteLength),
        'Content-Disposition': 'inline',
      },
    });
  };
}
