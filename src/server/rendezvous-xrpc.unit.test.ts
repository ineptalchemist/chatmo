import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { INVITE_NSIDS, handleRendezvousXrpc, rendezvousClientIp, XRPC_BODY_LIMIT } from './rendezvous-xrpc';
import { RendezvousStore, initializeRendezvousSchema, type RendezvousPolicy } from './rendezvous';
import { ServiceAuthError } from './service-auth';

const ALICE = 'did:plc:alice';
const BOB = 'did:plc:bob';
const CAROL = 'did:plc:carol';

function setup(policy: Partial<RendezvousPolicy> = {}, bodyLimit?: number) {
  const db = new DatabaseSync(':memory:');
  initializeRendezvousSchema(db);
  const store = new RendezvousStore({ db, policy });
  const seen: { lxm?: string; header?: string | null } = {};
  const verifier = {
    async verifyAuthorizationHeader(header: string | null | undefined, lxm: string) {
      seen.header = header;
      seen.lxm = lxm;
      if (!header) throw new ServiceAuthError('MissingToken');
      const token = header.replace(/^Bearer\s+/i, '');
      if (token === 'unavailable') throw new ServiceAuthError('ResolutionFailed');
      if (!token.startsWith('did:plc:')) throw new ServiceAuthError('InvalidToken');
      return { issuerDid: token };
    },
  };
  async function call(
    method: string,
    nsid: string,
    options: { did?: string; body?: unknown; rawBody?: string; headers?: Record<string, string>; clientIp?: string } = {},
  ) {
    const headers: Record<string, string> = { ...(options.headers ?? {}) };
    if (options.did) headers.authorization = `Bearer ${options.did}`;
    let body: string | undefined;
    if (options.rawBody !== undefined) body = options.rawBody;
    else if (options.body !== undefined) body = JSON.stringify(options.body);
    const request = new Request(`https://chatmo.space/xrpc/${nsid}`, {
      method,
      headers,
      body: method === 'GET' || method === 'HEAD' ? undefined : body,
    });
    const response = await handleRendezvousXrpc(request, {
      store,
      verifier,
      clientIp: options.clientIp ?? null,
      bodyLimit: bodyLimit ?? XRPC_BODY_LIMIT,
    });
    let json: unknown = null;
    if (response.status !== 204) {
      const text = await response.text();
      json = text ? JSON.parse(text) : null;
    }
    return { response, json: json as Record<string, unknown> };
  }
  return { call, seen, store };
}

describe('handleRendezvousXrpc', () => {
  it('answers CORS preflight, validates methods/NSIDs, and maps auth failures', async () => {
    const { call, seen } = setup();
    const preflight = await call('OPTIONS', INVITE_NSIDS.create);
    expect(preflight.response.status).toBe(204);
    expect(preflight.response.headers.get('access-control-allow-origin')).toBe('*');
    expect(preflight.response.headers.get('access-control-allow-headers')).toContain('authorization');
    expect(seen.header).toBeUndefined();

    const unknown = await call('POST', 'space.chatmo.unknown');
    expect(unknown.response.status).toBe(404);
    expect(unknown.json?.error).toBe('MethodNotFound');

    const wrongMethod = await call('GET', INVITE_NSIDS.create);
    expect(wrongMethod.response.status).toBe(405);
    expect(wrongMethod.response.headers.get('allow')).toBe('POST, OPTIONS');

    const wrongList = await call('POST', INVITE_NSIDS.list);
    expect(wrongList.response.status).toBe(405);
    expect(wrongList.response.headers.get('allow')).toBe('GET, OPTIONS');

    const unauth = await call('GET', INVITE_NSIDS.list);
    expect(unauth.response.status).toBe(401);
    expect(unauth.json).toEqual({ error: 'Unauthorized', message: 'service auth failed' });

    const bad = await call('GET', INVITE_NSIDS.list, { headers: { authorization: 'Bearer nope' } });
    expect(bad.response.status).toBe(401);
    const down = await call('GET', INVITE_NSIDS.list, { headers: { authorization: 'Bearer unavailable' } });
    expect(down.response.status).toBe(503);
    expect(down.json?.error).toBe('ServiceUnavailable');

    const list = await call('GET', INVITE_NSIDS.list, { did: ALICE });
    expect(list.response.status).toBe(200);
    expect(list.json).toEqual({ invites: [] });
    expect(list.response.headers.get('cache-control')).toBe('no-store');
    expect(list.response.headers.get('access-control-allow-origin')).toBe('*');
    expect(list.response.headers.get('content-type')).toContain('application/json');
    expect(seen.lxm).toBe(INVITE_NSIDS.list);
  });

  it('runs create/claim/confirm/list/ack and the open-link secret flow over XRPC', async () => {
    const { call } = setup();
    const created = await call('POST', INVITE_NSIDS.create, {
      did: ALICE,
      body: { inviteeDid: BOB },
    });
    expect(created.json).toMatchObject({
      invite: { inviterDid: ALICE, inviteeDid: BOB, status: 'pending', requiresSecret: false },
      secret: null,
      reused: false,
    });
    const id = (created.json?.invite as { id: string }).id;

    const incoming = await call('GET', INVITE_NSIDS.list, { did: BOB });
    expect((incoming.json?.invites as { id: string }[]).map((i) => i.id)).toEqual([id]);
    const claimed = await call('POST', INVITE_NSIDS.claim, { did: BOB, body: { id } });
    expect((claimed.json?.invite as { status: string }).status).toBe('accepting');
    const confirmed = await call('POST', INVITE_NSIDS.confirm, { did: BOB, body: { id } });
    expect(confirmed.json?.invite).toMatchObject({ status: 'accepted', inviteeDid: BOB });
    const acked = await call('POST', INVITE_NSIDS.ack, { did: ALICE, body: { id } });
    expect(acked.json).toEqual({ id, acknowledged: true });

    const open = await call('POST', INVITE_NSIDS.create, { did: ALICE, body: {} });
    const openId = (open.json?.invite as { id: string }).id;
    const secret = open.json?.secret as string;
    expect(secret).toMatch(/^[A-Za-z0-9_-]{43,}$/);
    expect((open.json?.invite as { requiresSecret: boolean }).requiresSecret).toBe(true);
    const noSecret = await call('POST', INVITE_NSIDS.claim, { did: BOB, body: { id: openId } });
    expect(noSecret.response.status).toBe(404);
    expect(noSecret.json?.error).toBe('NotFound');
    const openClaim = await call('POST', INVITE_NSIDS.claim, {
      did: BOB,
      body: { id: openId, secret },
    });
    expect((openClaim.json?.invite as { status: string }).status).toBe('accepting');
    const aborted = await call('POST', INVITE_NSIDS.abort, {
      did: BOB,
      body: { id: openId, secret },
    });
    expect((aborted.json?.invite as { status: string }).status).toBe('pending');
    await call('POST', INVITE_NSIDS.claim, { did: CAROL, body: { id: openId, secret } });
    const openAccepted = await call('POST', INVITE_NSIDS.confirm, { did: CAROL, body: { id: openId } });
    expect(openAccepted.json?.invite).toMatchObject({ status: 'accepted', inviteeDid: CAROL });

    const cancelTarget = await call('POST', INVITE_NSIDS.create, {
      did: ALICE,
      body: { inviteeDid: CAROL },
    });
    const cancelId = (cancelTarget.json?.invite as { id: string }).id;
    const cancelled = await call('POST', INVITE_NSIDS.cancel, { did: ALICE, body: { id: cancelId } });
    expect(cancelled.json).toEqual({ id: cancelId, status: 'cancelled' });

    const declineTarget = await call('POST', INVITE_NSIDS.create, {
      did: ALICE,
      body: { inviteeDid: BOB },
    });
    const declineId = (declineTarget.json?.invite as { id: string }).id;
    const declined = await call('POST', INVITE_NSIDS.decline, { did: BOB, body: { id: declineId } });
    expect((declined.json?.invite as { status: string }).status).toBe('declined');
  });

  it('validates JSON/body size, paginates lists, and maps store errors and client IP', async () => {
    const { call } = setup({ createsPerDay: 10, pendingOutgoingMax: 10, createsPerIpPerDay: 1 }, 100);
    const badJson = await call('POST', INVITE_NSIDS.create, { did: ALICE, rawBody: '{' });
    expect(badJson.response.status).toBe(400);
    const arrayJson = await call('POST', INVITE_NSIDS.create, { did: ALICE, rawBody: '[]' });
    expect(arrayJson.response.status).toBe(400);
    const tooLarge = await call('POST', INVITE_NSIDS.create, {
      did: ALICE,
      rawBody: JSON.stringify({ inviteeDid: 'x'.repeat(200) }),
    });
    expect(tooLarge.response.status).toBe(413);
    expect(tooLarge.json?.error).toBe('PayloadTooLarge');
    const badType = await call('POST', INVITE_NSIDS.create, { did: ALICE, body: { inviteeDid: 7 } });
    expect(badType.response.status).toBe(400);
    const badSecret = await call('POST', INVITE_NSIDS.claim, { did: BOB, body: { id: 'x', secret: 7 } });
    expect(badSecret.response.status).toBe(400);
    const missingId = await call('POST', INVITE_NSIDS.confirm, { did: BOB, body: {} });
    expect(missingId.response.status).toBe(400);
    const selfInvite = await call('POST', INVITE_NSIDS.create, {
      did: ALICE,
      body: { inviteeDid: ALICE },
    });
    expect(selfInvite.response.status).toBe(400);
    const conflict = await call('POST', INVITE_NSIDS.confirm, { did: BOB, body: { id: 'not/valid' } });
    expect(conflict.response.status).toBe(400);

    const first = await call('POST', INVITE_NSIDS.create, {
      did: ALICE,
      body: { inviteeDid: BOB },
      clientIp: '203.0.113.5',
    });
    const firstId = (first.json?.invite as { id: string }).id;
    // Same IP from another DID hits the per-IP limit.
    const ipLimited = await call('POST', INVITE_NSIDS.create, {
      did: BOB,
      body: { inviteeDid: CAROL },
      clientIp: '203.0.113.5',
    });
    expect(ipLimited.response.status).toBe(429);
    expect(ipLimited.json?.error).toBe('RateLimited');
    await call('POST', INVITE_NSIDS.create, {
      did: ALICE,
      body: { inviteeDid: CAROL },
      clientIp: '203.0.113.6',
    });
    const page1 = await call('GET', `${INVITE_NSIDS.list}?direction=outgoing&limit=1`, { did: ALICE });
    expect((page1.json?.invites as unknown[]).length).toBe(1);
    expect(page1.json?.nextCursor).toEqual(expect.any(String));
    const page2 = await call(
      'GET',
      `${INVITE_NSIDS.list}?direction=outgoing&limit=1&cursor=${encodeURIComponent(page1.json?.nextCursor as string)}`,
      { did: ALICE },
    );
    expect((page2.json?.invites as unknown[]).length).toBe(1);
    expect(page2.json?.nextCursor).toBeUndefined();
    const badLimit = await call('GET', `${INVITE_NSIDS.list}?limit=0`, { did: ALICE });
    expect(badLimit.response.status).toBe(400);
    const badDirection = await call('GET', `${INVITE_NSIDS.list}?direction=sideways`, { did: ALICE });
    expect(badDirection.response.status).toBe(400);
    const notFound = await call('POST', INVITE_NSIDS.claim, {
      did: BOB,
      body: { id: 'AAAAAAAAAAAAAAAAAAAAAA' },
    });
    expect(notFound.response.status).toBe(404);
    expect(notFound.json?.error).toBe('NotFound');
    await call('POST', INVITE_NSIDS.claim, { did: BOB, body: { id: firstId } });
    const stateConflict = await call('POST', INVITE_NSIDS.cancel, { did: ALICE, body: { id: firstId } });
    expect(stateConflict.response.status).toBe(409);
    expect(stateConflict.json?.error).toBe('Conflict');
  });
});

describe('rendezvousClientIp', () => {
  it('prefers a literal CF-Connecting-IP and falls back to the socket address', () => {
    expect(rendezvousClientIp(new Headers({ 'cf-connecting-ip': '198.51.100.7' }), '127.0.0.1')).toBe(
      '198.51.100.7',
    );
    expect(rendezvousClientIp(new Headers({ 'cf-connecting-ip': '2001:db8::7' }), '127.0.0.1')).toBe(
      '2001:db8::7',
    );
    expect(rendezvousClientIp(new Headers({ 'cf-connecting-ip': 'not-an-ip' }), '127.0.0.1')).toBe(
      '127.0.0.1',
    );
    expect(rendezvousClientIp(new Headers(), '::1')).toBe('::1');
    expect(rendezvousClientIp(new Headers(), '')).toBeNull();
    expect(rendezvousClientIp(new Headers(), undefined)).toBeNull();
  });
});
