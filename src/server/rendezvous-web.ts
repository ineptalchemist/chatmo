// App-session JSON API for the web BFF and the capability-link landing page
// (#98). Same action dispatcher and store as the native XRPC endpoint; auth is
// the opaque `sid` app-session cookie resolved server-side, never a DID from
// the request body. Same-origin JSON POSTs only (no CORS headers).
import { RendezvousError } from './rendezvous';
import type { RendezvousStore } from './rendezvous';
import {
  executeRendezvousAction,
  PayloadTooLargeError,
  readRendezvousJsonBody,
  XRPC_BODY_LIMIT,
  type InviteAction,
} from './rendezvous-xrpc';

const ACTIONS = new Set<string>([
  'create',
  'list',
  'claim',
  'confirm',
  'abort',
  'decline',
  'cancel',
  'ack',
]);

export interface RendezvousWebOptions {
  store: RendezvousStore;
  sid?: string;
  resolveSession: (sid: string) => Promise<string | null>;
  clientIp?: string | null;
  bodyLimit?: number;
}

function json(status: number, body: unknown, extra?: Record<string, string>): Response {
  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...(extra ?? {}),
  });
  return new Response(JSON.stringify(body), { status, headers });
}

export async function handleRendezvousWebRequest(
  request: Request,
  actionParam: string,
  options: RendezvousWebOptions,
): Promise<Response> {
  if (!ACTIONS.has(actionParam)) {
    return json(404, { error: 'MethodNotFound', message: 'method not found' });
  }
  const action = actionParam as InviteAction;
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
  }
  const isGet = action === 'list';
  if (isGet && request.method !== 'GET') {
    return json(405, { error: 'MethodNotAllowed', message: 'method not allowed' }, { allow: 'GET' });
  }
  if (!isGet && request.method !== 'POST') {
    return json(405, { error: 'MethodNotAllowed', message: 'method not allowed' }, { allow: 'POST' });
  }

  let did: string | null = null;
  if (options.sid) {
    try {
      did = await options.resolveSession(options.sid);
    } catch {
      return json(503, { error: 'ServiceUnavailable', message: 'session lookup failed' });
    }
  }
  if (!did) {
    return json(401, { error: 'Unauthorized', message: 'sign in required' });
  }

  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return json(400, { error: 'InvalidRequest', message: 'invalid request' });
  }

  try {
    let body: Record<string, unknown> | undefined;
    if (!isGet) {
      const contentType = request.headers.get('content-type') ?? '';
      if (!contentType.toLowerCase().includes('application/json')) {
        return json(415, { error: 'UnsupportedMediaType', message: 'application/json required' });
      }
      body = await readRendezvousJsonBody(request, options.bodyLimit ?? XRPC_BODY_LIMIT);
    }
    const result = executeRendezvousAction(action, {
      store: options.store,
      did,
      query: url.searchParams,
      body,
      clientIp: options.clientIp ?? null,
    });
    return json(result.status, result.body);
  } catch (error) {
    if (error instanceof PayloadTooLargeError) {
      return json(413, { error: 'PayloadTooLarge', message: 'request body too large' });
    }
    if (error instanceof RendezvousError) {
      return json(error.status, { error: error.code, message: error.message });
    }
    return json(500, { error: 'InternalError', message: 'request failed' });
  }
}
