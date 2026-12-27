// GET /api/stories/comments: authenticated same-origin lazy comment reads for expanded-story slides.
// Data: resolveViewer + SpaceView.listStoryComments; fixed JSON errors and private/no-store responses.
import { validateCidString } from '@atproto/lex';
import type { APIRoute } from 'astro';
import { resolveViewer } from '../../../server/space-view';

const DID_PATTERN = /^did:[a-z0-9]+:[A-Za-z0-9._:%-]+$/;
const STORY_URI_MAX = 2048;
const CID_MAX = 256;
const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'private, no-store',
};

function json(status: number, body: Record<string, unknown>, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...JSON_HEADERS, ...extra },
  });
}

function validStoryUri(value: string | null): value is string {
  if (!value || value.length > STORY_URI_MAX || /[\u0000-\u001f\u007f]/.test(value)) return false;
  const parts = value.split('/');
  return (
    parts.length === 7 &&
    parts[0] === 'at:space' &&
    DID_PATTERN.test(parts[1] ?? '') &&
    parts[2] === 'space.chatmo.community' &&
    parts[3] === 'self' &&
    parts[4] === parts[1] &&
    parts[5] === 'space.chatmo.story' &&
    Boolean(parts[6]) &&
    (parts[6]?.length ?? 0) <= 512 &&
    /^[A-Za-z0-9._~-]+$/.test(parts[6] ?? '')
  );
}

function validOptionalCid(value: string | null): value is string | null {
  if (value === null || value === '') return true;
  if (value.length > CID_MAX) return false;
  return validateCidString(value);
}

function isSameOrigin(request: Request): boolean {
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') return false;
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export const GET: APIRoute = async ({ request, cookies }) => {
  if (!isSameOrigin(request)) {
    return json(403, { error: 'Forbidden', message: 'same-origin request required' });
  }

  let session: Awaited<ReturnType<typeof resolveViewer>>;
  try {
    session = await resolveViewer(cookies.get('sid')?.value);
  } catch {
    return json(503, { error: 'ServiceUnavailable', message: 'session lookup failed' });
  }
  if (!session) {
    return json(401, { error: 'Unauthorized', message: 'sign in required' });
  }

  const url = new URL(request.url);
  const uri = url.searchParams.get('uri');
  const cid = url.searchParams.get('cid');
  if (!validStoryUri(uri) || !validOptionalCid(cid)) {
    return json(400, { error: 'InvalidRequest', message: 'invalid story reference' });
  }

  try {
    const result = await session.view.listStoryComments(session.did, {
      uri,
      cid: cid ?? '',
    });
    return json(200, { comments: result.items });
  } catch {
    // listStoryComments owns the D34 membership/strong-ref checks. Do not turn
    // their errors into information about a story, PDS, token, or upstream.
    return json(500, { error: 'CommentsUnavailable', message: 'comments unavailable' });
  }
};
