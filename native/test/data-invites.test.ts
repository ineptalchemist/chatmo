import { describe, expect, it } from 'vitest';
import {
  CHATMO_SERVICE_AUDIENCE,
  INVITE_NSIDS,
  InviteClient,
  InviteRpcError,
  MAX_SERVICE_AUTH_CACHE_ENTRIES,
  type InviteClientOptions,
  type InviteView,
} from '../src/data/invites';

const BOB = 'did:plc:bob';
const INVITE_ID = 'inviteid1234567890abcdef';
const SECRET = 'capability-secret-value-1234567890abcdef';

function inviteView(overrides: Partial<InviteView> = {}): InviteView {
  return {
    id: INVITE_ID,
    inviterDid: 'did:plc:alice',
    inviteeDid: BOB,
    status: 'pending',
    createdAt: '2026-12-25T00:00:00.000Z',
    expiresAt: '2027-01-01T00:00:00.000Z',
    requiresSecret: false,
    ...overrides,
  };
}

interface RecordedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function defaultBody(nsid: string, body: unknown): unknown {
  const input = (body ?? {}) as Record<string, unknown>;
  const id = typeof input.id === 'string' ? input.id : INVITE_ID;
  if (nsid === INVITE_NSIDS.create) {
    return { invite: inviteView(), secret: null, reused: false };
  }
  if (nsid === INVITE_NSIDS.list) {
    return { invites: [inviteView()], nextCursor: 'next-cursor' };
  }
  if (nsid === INVITE_NSIDS.cancel) return { id, status: 'cancelled' };
  if (nsid === INVITE_NSIDS.ack) return { id, acknowledged: true };
  return { invite: inviteView({ id }) };
}

function makeClient(
  options: {
    rendezvous?: (url: URL, init: RequestInit, callNumber: number) => Response | Promise<Response>;
    token?: (url: URL, init: RequestInit) => Response | Promise<Response>;
    clock?: { now: number };
    clientOptions?: Partial<Omit<InviteClientOptions, 'session' | 'fetch'>>;
  } = {},
) {
  const clock = options.clock ?? { now: 1_800_000_000_000 };
  const tokenCalls: RecordedCall[] = [];
  const rendezvousCalls: RecordedCall[] = [];
  let rendezvousCount = 0;
  const session = {
    async fetchHandler(path: `/${string}`, init: RequestInit = {}): Promise<Response> {
      const url = new URL(path, 'https://pds.example');
      tokenCalls.push({
        url: url.toString(),
        method: init.method ?? 'GET',
        headers: { ...((init.headers as Record<string, string>) ?? {}) },
        body: null,
      });
      if (options.token) return options.token(url, init);
      const lxm = url.searchParams.get('lxm') ?? 'missing';
      return new Response(JSON.stringify({ token: `token-${lxm}` }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  };
  const fetchFn = async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const headers = { ...((init.headers as Record<string, string>) ?? {}) };
    let body: unknown = null;
    if (typeof init.body === 'string' && init.body.length > 0) {
      body = JSON.parse(init.body);
    }
    rendezvousCalls.push({ url: url.toString(), method: init.method ?? 'GET', headers, body });
    rendezvousCount += 1;
    if (options.rendezvous) {
      return options.rendezvous(url, init, rendezvousCount);
    }
    const nsid = url.pathname.replace('/xrpc/', '');
    return new Response(JSON.stringify(defaultBody(nsid, body)), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  const client = new InviteClient({
    session,
    fetch: fetchFn as never,
    now: () => clock.now,
    ...options.clientOptions,
  });
  return { client, tokenCalls, rendezvousCalls, clock };
}

describe('invite rendezvous client (D38)', () => {
  it('calls all eight endpoints with the documented request/response shapes', async () => {
    const { client, rendezvousCalls, tokenCalls } = makeClient();

    const created = await client.createInvite({ inviteeDid: BOB });
    expect(created).toEqual({ invite: inviteView(), secret: null, reused: false });
    const openLink = await client.createInvite({});
    expect(openLink.invite.id).toBe(INVITE_ID);

    const list = await client.listInvites({ direction: 'incoming', limit: 2, cursor: 'abc' });
    expect(list).toEqual({ invites: [inviteView()], nextCursor: 'next-cursor' });

    const claim = await client.claimInvite({ id: INVITE_ID, secret: SECRET });
    expect(claim.invite.id).toBe(INVITE_ID);
    const claimNoSecret = await client.claimInvite({ id: INVITE_ID });
    expect(claimNoSecret.invite.id).toBe(INVITE_ID);

    const confirm = await client.confirmInvite({ id: INVITE_ID });
    expect(confirm.invite.id).toBe(INVITE_ID);
    const abort = await client.abortInvite({ id: INVITE_ID });
    expect(abort.invite.id).toBe(INVITE_ID);
    const decline = await client.declineInvite({ id: INVITE_ID, secret: SECRET });
    expect(decline.invite.id).toBe(INVITE_ID);
    const cancel = await client.cancelInvite({ id: INVITE_ID });
    expect(cancel).toEqual({ id: INVITE_ID, status: 'cancelled' });
    const ack = await client.ackInvite({ id: INVITE_ID });
    expect(ack).toEqual({ id: INVITE_ID, acknowledged: true });

    expect(rendezvousCalls).toHaveLength(10);
    const byIndex = rendezvousCalls;

    // create (targeted)
    expect(byIndex[0]!.url).toBe(`https://chatmo.space/xrpc/${INVITE_NSIDS.create}`);
    expect(byIndex[0]!.method).toBe('POST');
    expect(byIndex[0]!.body).toEqual({ inviteeDid: BOB });
    expect(byIndex[0]!.headers.authorization).toBe(`Bearer token-${INVITE_NSIDS.create}`);
    expect(byIndex[0]!.headers['content-type']).toBe('application/json');

    // create (open link body excludes inviteeDid)
    expect(byIndex[1]!.body).toEqual({});

    // list GET query
    expect(byIndex[2]!.url).toBe(
      `https://chatmo.space/xrpc/${INVITE_NSIDS.list}?direction=incoming&limit=2&cursor=abc`,
    );
    expect(byIndex[2]!.method).toBe('GET');
    expect(byIndex[2]!.headers.authorization).toBe(`Bearer token-${INVITE_NSIDS.list}`);
    expect(byIndex[2]!.headers['content-type']).toBeUndefined();
    expect(byIndex[2]!.body).toBeNull();

    // claim with/without secret
    expect(byIndex[3]!.method).toBe('POST');
    expect(byIndex[3]!.body).toEqual({ id: INVITE_ID, secret: SECRET });
    expect(byIndex[4]!.body).toEqual({ id: INVITE_ID });
    expect(byIndex[3]!.headers.authorization).toBe(`Bearer token-${INVITE_NSIDS.claim}`);

    // confirm / abort / decline / cancel / ack
    expect(byIndex[5]!.url).toBe(`https://chatmo.space/xrpc/${INVITE_NSIDS.confirm}`);
    expect(byIndex[5]!.body).toEqual({ id: INVITE_ID });
    expect(byIndex[6]!.url).toBe(`https://chatmo.space/xrpc/${INVITE_NSIDS.abort}`);
    expect(byIndex[6]!.body).toEqual({ id: INVITE_ID });
    expect(byIndex[7]!.url).toBe(`https://chatmo.space/xrpc/${INVITE_NSIDS.decline}`);
    expect(byIndex[7]!.body).toEqual({ id: INVITE_ID, secret: SECRET });
    expect(byIndex[8]!.url).toBe(`https://chatmo.space/xrpc/${INVITE_NSIDS.cancel}`);
    expect(byIndex[8]!.body).toEqual({ id: INVITE_ID });
    expect(byIndex[9]!.url).toBe(`https://chatmo.space/xrpc/${INVITE_NSIDS.ack}`);
    expect(byIndex[9]!.body).toEqual({ id: INVITE_ID });

    // Service-auth calls carry aud + lxm for each NSID; one mint per NSID.
    expect(tokenCalls).toHaveLength(8);
    for (const nsid of Object.values(INVITE_NSIDS)) {
      const call = tokenCalls.find((entry) => new URL(entry.url).searchParams.get('lxm') === nsid);
      expect(call, `service auth for ${nsid}`).toBeDefined();
      const url = new URL(call!.url);
      expect(url.origin).toBe('https://pds.example');
      expect(url.pathname).toBe('/xrpc/com.atproto.server.getServiceAuth');
      expect(url.searchParams.get('aud')).toBe(CHATMO_SERVICE_AUDIENCE);
      expect(url.searchParams.get('lxm')).toBe(nsid);
      // Combined audience is URL-encoded in the query string.
      expect(url.search).toContain('aud=did%3Aweb%3Achatmo.space%23chatmo');
    }
  });

  it('caches service-auth tokens per NSID for ~50 s and refreshes after expiry', async () => {
    const { client, tokenCalls, rendezvousCalls, clock } = makeClient();

    await client.listInvites({ direction: 'incoming' });
    await client.listInvites({ direction: 'outgoing' });
    expect(tokenCalls).toHaveLength(1);
    expect(rendezvousCalls.map((call) => call.headers.authorization)).toEqual([
      `Bearer token-${INVITE_NSIDS.list}`,
      `Bearer token-${INVITE_NSIDS.list}`,
    ]);

    // Another NSID uses its own cached token.
    await client.confirmInvite({ id: INVITE_ID });
    expect(tokenCalls).toHaveLength(2);
    await client.confirmInvite({ id: INVITE_ID });
    expect(tokenCalls).toHaveLength(2);

    // Still inside the ~50 s window.
    clock.now += 49_999;
    await client.listInvites({ direction: 'incoming' });
    expect(tokenCalls).toHaveLength(2);

    // Expired: refresh only the list token.
    clock.now += 2;
    await client.listInvites({ direction: 'incoming' });
    expect(tokenCalls).toHaveLength(3);

    client.clearServiceAuthCache();
    await client.confirmInvite({ id: INVITE_ID });
    expect(tokenCalls).toHaveLength(4);
  });

  it('single-flights concurrent token mints for the same NSID', async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let tokenCount = 0;
    const session = {
      fetchHandler: async (path: `/${string}`) => {
        tokenCount += 1;
        await gate;
        const lxm = new URL(path, 'https://pds.example').searchParams.get('lxm');
        return new Response(JSON.stringify({ token: `token-${lxm}` }), { status: 200 });
      },
    };
    const client = new InviteClient({
      session,
      fetch: (async (input: string | URL | Request) => {
        const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
        const nsid = url.pathname.replace('/xrpc/', '');
        return new Response(JSON.stringify(defaultBody(nsid, {})), { status: 200 });
      }) as never,
    });
    const pending = Promise.all([
      client.listInvites({ direction: 'incoming' }),
      client.listInvites({ direction: 'outgoing' }),
    ]);
    await Promise.resolve();
    release?.();
    await pending;
    expect(tokenCount).toBe(1);
  });

  it('retries once with a fresh token on 401 and never leaks tokens in errors', async () => {
    let calls = 0;
    const { client, tokenCalls, rendezvousCalls } = makeClient({
      rendezvous: (url, _init, callNumber) => {
        calls += 1;
        if (callNumber === 1) {
          return new Response(JSON.stringify({ error: 'Unauthorized', message: 'expired' }), {
            status: 401,
          });
        }
        const nsid = url.pathname.replace('/xrpc/', '');
        return new Response(JSON.stringify(defaultBody(nsid, {})), { status: 200 });
      },
    });
    const page = await client.listInvites({ direction: 'incoming' });
    expect(page.invites).toHaveLength(1);
    expect(calls).toBe(2);
    expect(tokenCalls).toHaveLength(2);
    expect(rendezvousCalls[0]!.headers.authorization).toBe(
      `Bearer token-${INVITE_NSIDS.list}`,
    );
    expect(rendezvousCalls[1]!.headers.authorization).toBe(
      `Bearer token-${INVITE_NSIDS.list}`,
    );

    const failing = makeClient({
      rendezvous: () =>
        new Response(
          JSON.stringify({ error: 'Unauthorized', message: `secret ${SECRET} token-${INVITE_NSIDS.list}` }),
          { status: 401 },
        ),
    });
    await expect(failing.client.listInvites({ direction: 'incoming' })).rejects.toMatchObject({
      name: 'InviteRpcError',
      code: 'Unauthorized',
      status: 401,
    });
    let caught: unknown;
    try {
      await failing.client.listInvites({ direction: 'incoming' });
    } catch (error) {
      caught = error;
    }
    expect(String((caught as Error).message)).not.toContain(SECRET);
    expect(String((caught as Error).message)).not.toContain('token-');
  });

  it('maps server error names, HTTP statuses and malformed responses', async () => {
    const cases: Array<[number, unknown, string]> = [
      [400, { error: 'InvalidRequest' }, 'InvalidRequest'],
      [404, { error: 'NotFound' }, 'NotFound'],
      [409, { error: 'Conflict' }, 'Conflict'],
      [429, { error: 'RateLimited' }, 'RateLimited'],
      [503, { error: 'ServiceUnavailable' }, 'ServiceUnavailable'],
      [413, { error: 'PayloadTooLarge' }, 'PayloadTooLarge'],
      [405, { error: 'MethodNotAllowed' }, 'MethodNotAllowed'],
      [500, { error: 'InternalError' }, 'InternalError'],
      [418, { error: 'SomethingElse' }, 'InternalError'],
      [400, {}, 'InvalidRequest'],
    ];
    for (const [status, body, code] of cases) {
      const { client } = makeClient({
        rendezvous: () =>
          new Response(JSON.stringify(body), {
            status,
            headers: { 'content-type': 'application/json' },
          }),
      });
      await expect(client.confirmInvite({ id: INVITE_ID })).rejects.toMatchObject({
        code,
        status,
      });
    }

    const malformed = makeClient({
      rendezvous: () => new Response(JSON.stringify({ invite: { id: 'x' } }), { status: 200 }),
    });
    await expect(malformed.client.claimInvite({ id: INVITE_ID })).rejects.toMatchObject({
      code: 'InvalidResponse',
    });

    const nonJson = makeClient({
      rendezvous: () => new Response('not json', { status: 200 }),
    });
    await expect(nonJson.client.listInvites()).rejects.toMatchObject({
      code: 'InvalidResponse',
    });

    const listShape = makeClient({
      rendezvous: () => new Response(JSON.stringify({ invites: [{}] }), { status: 200 }),
    });
    await expect(listShape.client.listInvites()).rejects.toMatchObject({ code: 'InvalidResponse' });
  });

  it('maps network failures, timeouts and service-auth failures', async () => {
    const network = makeClient({
      rendezvous: () => {
        throw new Error('fetch failed');
      },
    });
    await expect(network.client.listInvites()).rejects.toMatchObject({ code: 'NetworkError' });

    const tokenFailed = makeClient({
      token: () => new Response(JSON.stringify({ error: 'ScopeMissingError' }), { status: 403 }),
    });
    await expect(tokenFailed.client.listInvites()).rejects.toMatchObject({
      code: 'ServiceAuthError',
      status: 403,
    });
    expect(tokenFailed.rendezvousCalls).toHaveLength(0);

    const tokenMalformed = makeClient({
      token: () => new Response(JSON.stringify({ nope: true }), { status: 200 }),
    });
    await expect(tokenMalformed.client.listInvites()).rejects.toMatchObject({
      code: 'ServiceAuthError',
    });

    const timeout = makeClient({
      clientOptions: { timeoutMs: 5 },
      rendezvous: (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            const error = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
          });
        }),
    });
    await expect(timeout.client.listInvites()).rejects.toMatchObject({ code: 'RequestTimeout' });
  });

  it('rejects invalid client input before touching the network', async () => {
    const { client, rendezvousCalls, tokenCalls } = makeClient();
    await expect(client.listInvites({ limit: 0 })).rejects.toMatchObject({
      code: 'InvalidRequest',
    });
    await expect(client.listInvites({ limit: 101 })).rejects.toMatchObject({
      code: 'InvalidRequest',
    });
    await expect(client.listInvites({ direction: 'sideways' as never })).rejects.toMatchObject({
      code: 'InvalidRequest',
    });
    await expect(client.createInvite({ inviteeDid: '' })).rejects.toMatchObject({
      code: 'InvalidRequest',
    });
    await expect(client.claimInvite({ id: '' })).rejects.toMatchObject({
      code: 'InvalidRequest',
    });
    await expect(client.ackInvite({ id: '' })).rejects.toMatchObject({
      code: 'InvalidRequest',
    });
    await expect(client.declineInvite({ id: INVITE_ID, secret: 7 as never })).rejects.toMatchObject({
      code: 'InvalidRequest',
    });
    expect(rendezvousCalls).toHaveLength(0);
    expect(tokenCalls).toHaveLength(0);
  });

  it('bounds the token cache', async () => {
    const { client, tokenCalls } = makeClient({
      clientOptions: { maxTokenCacheEntries: 2 },
    });
    for (const nsid of [INVITE_NSIDS.list, INVITE_NSIDS.create, INVITE_NSIDS.confirm]) {
      const call = new URL(`https://chatmo.space/xrpc/${nsid}`);
      void call;
    }
    await client.listInvites();
    await client.createInvite({ inviteeDid: BOB });
    await client.confirmInvite({ id: INVITE_ID });
    // With max 2, the oldest (list) token was evicted; the other two remain cached.
    const before = tokenCalls.length;
    await client.createInvite({ inviteeDid: BOB });
    await client.confirmInvite({ id: INVITE_ID });
    expect(tokenCalls.length).toBe(before);
    await client.listInvites();
    expect(tokenCalls.length).toBe(before + 1);
    expect(MAX_SERVICE_AUTH_CACHE_ENTRIES).toBeGreaterThanOrEqual(2);
  });
});
