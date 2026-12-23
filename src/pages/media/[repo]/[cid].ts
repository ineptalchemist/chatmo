// BFF blob proxy: serves image blobs from the member's space repo, never
// exposing PDS credentials or blob URLs to the browser.
import type { APIRoute } from 'astro';
import { validateCidString } from '@atproto/lex';
import { resolveViewer } from '../../../server/space-view';

const DID_PATTERN = /^did:[a-z0-9]+:[A-Za-z0-9._:%-]+$/;
const IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
// Blobs are member-only: revalidate with ETag (304) so a signed-out or
// removed viewer cannot keep reading cached images.
const CACHE_CONTROL = 'private, no-cache';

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

export const GET: APIRoute = async ({ params, cookies, request }) => {
  const repo = params.repo ?? '';
  const cid = params.cid ?? '';
  if (!DID_PATTERN.test(repo) || !validateCidString(cid, { flavor: 'raw' })) {
    return plain(400, 'bad blob request');
  }

  const session = await resolveViewer(cookies.get('sid')?.value);
  if (!session) return plain(401, 'sign in first');

  let blob: Awaited<ReturnType<typeof session.view.getBlob>>;
  try {
    blob = await session.view.getBlob(session.did, repo, cid);
  } catch {
    // Unexpected upstream/storage failures are logged by the space service
    // (without secrets) and surface as a plain 500, not a misleading 404.
    return plain(500, 'blob unavailable');
  }
  if (!blob) return plain(404, 'not found');

  const mimeType = blob.mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!IMAGE_MIME_TYPES.has(mimeType)) return plain(404, 'not found');

  const etag = `"${cid}"`;
  const cacheHeaders = {
    ETag: etag,
    'Cache-Control': CACHE_CONTROL,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'",
  };

  const ifNoneMatch = request.headers.get('if-none-match');
  if (ifNoneMatch && matchesEtag(ifNoneMatch, etag)) {
    return new Response(null, { status: 304, headers: cacheHeaders });
  }

  const body = new Uint8Array(blob.data);
  return new Response(body, {
    status: 200,
    headers: {
      ...cacheHeaders,
      'Content-Type': mimeType,
      'Content-Length': String(blob.data.byteLength),
      'Content-Disposition': 'inline',
    },
  });
};
