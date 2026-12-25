// Capability-link accept endpoint: authenticated app-session POST claims the invite, writes the invitee's own half and confirms.
// Covered by test/protocol/*.test.ts and e2e/04-profile, 11-friends-handshake.
import type { APIRoute } from 'astro';
import { resolveViewer } from '../../../server/space-view';
import { readRendezvousJsonBody, PayloadTooLargeError } from '../../../server/rendezvous-xrpc';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export const POST: APIRoute = async ({ request, cookies }) => {
  const session = await resolveViewer(cookies.get('sid')?.value);
  if (!session) return json(401, { error: 'Unauthorized', message: 'sign in required' });
  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().includes('application/json')) {
    return json(415, { error: 'UnsupportedMediaType', message: 'application/json required' });
  }
  let body: Record<string, unknown>;
  try {
    body = await readRendezvousJsonBody(request);
  } catch (error) {
    if (error instanceof PayloadTooLargeError) {
      return json(413, { error: 'PayloadTooLarge', message: 'request body too large' });
    }
    return json(400, { error: 'InvalidRequest', message: 'invalid request' });
  }
  const id = typeof body.id === 'string' ? body.id : '';
  const secret = typeof body.secret === 'string' ? body.secret : undefined;
  if (!id || id.length > 64) {
    return json(400, { error: 'InvalidRequest', message: 'invalid invite' });
  }
  try {
    await session.view.acceptInvite(session.did, '', { inviteId: id, secret });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'invitation not found or already answered') {
      return json(404, { error: 'NotFound', message });
    }
    if (message === 'rate limit exceeded') {
      return json(429, { error: 'RateLimited', message });
    }
    if (message === 'invalid friend request') {
      return json(400, { error: 'InvalidRequest', message });
    }
    if (message === 'sign-in session unavailable') {
      return json(401, { error: 'Unauthorized', message });
    }
    console.error('chatmo: could not accept invite link:', error instanceof Error ? error.name : 'error');
    return json(500, { error: 'InternalError', message: 'could not accept invite' });
  }
  return json(200, { ok: true, status: 'accepted' });
};
