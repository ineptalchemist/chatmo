// XRPC routes for the thin invite rendezvous (docs/friends.md, #98).
// Native clients authenticate each request with a short-lived service-auth JWT
// (verified per endpoint NSID); the web BFF uses the same action dispatcher
// through an app-session route (src/server/rendezvous-web.ts).
// Tests: rendezvous-xrpc.unit.test.ts.
import { isIP } from 'node:net';
import type { InviteDirection, RendezvousStore } from './rendezvous';
import { RendezvousError } from './rendezvous';
import { applyBodyLimit } from './request-limits';
import { ServiceAuthError, type VerifiedServiceAuth } from './service-auth';

export const INVITE_NSIDS = {
  create: 'space.chatmo.inviteCreate',
  list: 'space.chatmo.inviteList',
  claim: 'space.chatmo.inviteClaim',
  confirm: 'space.chatmo.inviteConfirm',
  abort: 'space.chatmo.inviteAbort',
  decline: 'space.chatmo.inviteDecline',
  cancel: 'space.chatmo.inviteCancel',
  ack: 'space.chatmo.inviteAck',
} as const;

export type InviteNsid = (typeof INVITE_NSIDS)[keyof typeof INVITE_NSIDS];
export type InviteAction = keyof typeof INVITE_NSIDS;

const ACTION_BY_NSID = new Map<string, InviteAction>(
  (Object.entries(INVITE_NSIDS) as [InviteAction, InviteNsid][]).map(([action, nsid]) => [
    nsid,
    action,
  ]),
);
export const XRPC_BODY_LIMIT = 16 * 1024;

// Client IP for per-IP create rate buckets: prefer Cloudflare's
// CF-Connecting-IP when it is a literal IP, else the adapter's socket address.
export function rendezvousClientIp(
  headers: Headers,
  clientAddress?: string | null,
): string | null {
  const cfIp = headers.get('cf-connecting-ip');
  if (cfIp && isIP(cfIp)) return cfIp;
  return typeof clientAddress === 'string' && clientAddress.length > 0
    ? clientAddress
    : null;
}

export interface RendezvousVerifierLike {
  verifyAuthorizationHeader(
    header: string | null | undefined,
    expectedLxm: string,
  ): Promise<Pick<VerifiedServiceAuth, 'issuerDid'>>;
}

export interface RendezvousXrpcOptions {
  store: RendezvousStore;
  verifier: RendezvousVerifierLike;
  clientIp?: string | null;
  bodyLimit?: number;
}

export interface RendezvousActionResult {
  status: number;
  body: unknown;
}

export class PayloadTooLargeError extends Error {
  constructor() {
    super('payload too large');
    this.name = 'PayloadTooLargeError';
  }
}

function corsHeaders(): Headers {
  return new Headers({
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, content-type',
    'Access-Control-Max-Age': '600',
  });
}

function jsonResponse(status: number, body: unknown): Response {
  const headers = corsHeaders();
  headers.set('content-type', 'application/json; charset=utf-8');
  headers.set('cache-control', 'no-store');
  return new Response(JSON.stringify(body), { status, headers });
}

function errorBody(error: RendezvousError): { error: string; message: string } {
  return { error: error.code, message: error.message };
}

export async function readRendezvousJsonBody(
  request: Request,
  bodyLimit: number = XRPC_BODY_LIMIT,
): Promise<Record<string, unknown>> {
  const limited = await applyBodyLimit(request, bodyLimit);
  if (!limited) throw new PayloadTooLargeError();
  let text: string;
  try {
    text = await limited.text();
  } catch {
    throw new RendezvousError('InvalidRequest');
  }
  if (text.length === 0) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new RendezvousError('InvalidRequest');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new RendezvousError('InvalidRequest');
  }
  return parsed as Record<string, unknown>;
}

function requiredString(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  if (typeof value !== 'string' || value.length === 0 || value.length > 512) {
    throw new RendezvousError('InvalidRequest');
  }
  return value;
}

function optionalSecret(body: Record<string, unknown>): string | null {
  if (body.secret === undefined || body.secret === null) return null;
  if (typeof body.secret === 'string' && body.secret.length <= 512) return body.secret;
  throw new RendezvousError('InvalidRequest');
}

function listParams(query: URLSearchParams): {
  direction?: InviteDirection;
  limit?: number;
  cursor?: string;
} {
  const directionParam = query.get('direction');
  if (
    directionParam !== null &&
    directionParam !== 'incoming' &&
    directionParam !== 'outgoing' &&
    directionParam !== 'all'
  ) {
    throw new RendezvousError('InvalidRequest');
  }
  let limit: number | undefined;
  const limitParam = query.get('limit');
  if (limitParam !== null) {
    if (!/^\d{1,3}$/.test(limitParam)) throw new RendezvousError('InvalidRequest');
    limit = Number(limitParam);
  }
  const cursor = query.get('cursor') ?? undefined;
  return {
    direction: (directionParam ?? undefined) as InviteDirection | undefined,
    limit,
    cursor,
  };
}

export function executeRendezvousAction(
  action: InviteAction,
  input: {
    store: RendezvousStore;
    did: string;
    query?: URLSearchParams;
    body?: Record<string, unknown>;
    clientIp?: string | null;
  },
): RendezvousActionResult {
  const { store, did } = input;
  if (action === 'list') {
    const params = listParams(input.query ?? new URLSearchParams());
    const page = store.listInvites({ did, ...params });
    return {
      status: 200,
      body: {
        invites: page.invites,
        ...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
      },
    };
  }
  const body = input.body ?? {};
  if (action === 'create') {
    if (body.inviteeDid !== undefined && body.inviteeDid !== null && typeof body.inviteeDid !== 'string') {
      throw new RendezvousError('InvalidRequest');
    }
    const inviteeDid =
      body.inviteeDid === undefined || body.inviteeDid === null ? null : body.inviteeDid;
    const created = store.createInvite({
      inviterDid: did,
      inviteeDid,
      clientIp: input.clientIp ?? null,
    });
    return {
      status: 200,
      body: { invite: created.invite, secret: created.secret, reused: created.reused },
    };
  }
  if (action === 'claim') {
    const id = requiredString(body, 'id');
    const secret = optionalSecret(body);
    return { status: 200, body: { invite: store.claimInvite({ id, did, secret }) } };
  }
  if (action === 'confirm') {
    const id = requiredString(body, 'id');
    return { status: 200, body: { invite: store.confirmInvite({ id, did }) } };
  }
  if (action === 'abort') {
    const id = requiredString(body, 'id');
    const secret = optionalSecret(body);
    return { status: 200, body: { invite: store.abortInvite({ id, did, secret }) } };
  }
  if (action === 'decline') {
    const id = requiredString(body, 'id');
    const secret = optionalSecret(body);
    return { status: 200, body: { invite: store.declineInvite({ id, did, secret }) } };
  }
  if (action === 'cancel') {
    const id = requiredString(body, 'id');
    return { status: 200, body: store.cancelInvite({ id, did }) };
  }
  if (action === 'ack') {
    const id = requiredString(body, 'id');
    return { status: 200, body: store.ackInvite({ id, did }) };
  }
  throw new RendezvousError('NotFound');
}

export async function handleRendezvousXrpc(
  request: Request,
  options: RendezvousXrpcOptions,
): Promise<Response> {
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return jsonResponse(400, { error: 'InvalidRequest', message: 'invalid request' });
  }
  const prefix = '/xrpc/';
  if (!url.pathname.startsWith(prefix)) {
    return jsonResponse(404, { error: 'MethodNotFound', message: 'method not found' });
  }
  const nsid = url.pathname.slice(prefix.length);
  const action = ACTION_BY_NSID.get(nsid);
  if (!action) {
    return jsonResponse(404, { error: 'MethodNotFound', message: 'method not found' });
  }
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }
  const isGet = action === 'list';
  if (isGet && request.method !== 'GET') {
    const res = jsonResponse(405, { error: 'MethodNotAllowed', message: 'method not allowed' });
    res.headers.set('allow', 'GET, OPTIONS');
    return res;
  }
  if (!isGet && request.method !== 'POST') {
    const res = jsonResponse(405, { error: 'MethodNotAllowed', message: 'method not allowed' });
    res.headers.set('allow', 'POST, OPTIONS');
    return res;
  }

  let verified: Pick<VerifiedServiceAuth, 'issuerDid'>;
  try {
    verified = await options.verifier.verifyAuthorizationHeader(
      request.headers.get('authorization'),
      nsid,
    );
  } catch (error) {
    if (error instanceof ServiceAuthError) {
      return jsonResponse(error.status, {
        error: error.status === 401 ? 'Unauthorized' : 'ServiceUnavailable',
        message: 'service auth failed',
      });
    }
    return jsonResponse(500, { error: 'InternalError', message: 'request failed' });
  }

  try {
    const body = isGet
      ? undefined
      : await readRendezvousJsonBody(request, options.bodyLimit ?? XRPC_BODY_LIMIT);
    const result = executeRendezvousAction(action, {
      store: options.store,
      did: verified.issuerDid,
      query: url.searchParams,
      body,
      clientIp: options.clientIp ?? null,
    });
    return jsonResponse(result.status, result.body);
  } catch (error) {
    if (error instanceof PayloadTooLargeError) {
      return jsonResponse(413, { error: 'PayloadTooLarge', message: 'request body too large' });
    }
    if (error instanceof RendezvousError) {
      return jsonResponse(error.status, errorBody(error));
    }
    return jsonResponse(500, { error: 'InternalError', message: 'request failed' });
  }
}
