import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { RendezvousStore, initializeRendezvousSchema, type RendezvousPolicy } from './rendezvous';
import { handleRendezvousWebRequest } from './rendezvous-web';

const ALICE = 'did:plc:alice';
const BOB = 'did:plc:bob';
const CAROL = 'did:plc:carol';

function setup(policy: Partial<RendezvousPolicy> = {}, options: { bodyLimit?: number; failSession?: boolean; clientIp?: string | null } = {}) {
  const db = new DatabaseSync(':memory:');
  initializeRendezvousSchema(db);
  const store = new RendezvousStore({ db, policy });
  const sessions = new Map<string, string>([
    ['sid-alice', ALICE],
    ['sid-bob', BOB],
    ['sid-carol', CAROL],
  ]);
  async function call(
    method: string,
    action: string,
    opts: { sid?: string; body?: unknown; rawBody?: string; contentType?: string | null } = {},
  ) {
    const headers: Record<string, string> = {};
    if (opts.contentType !== null) {
      headers['content-type'] = opts.contentType ?? 'application/json';
    }
    let body: string | undefined;
    if (opts.rawBody !== undefined) body = opts.rawBody;
    else if (opts.body !== undefined) body = JSON.stringify(opts.body);
    if (opts.sid) headers.cookie = `sid=${opts.sid}`;
    const [actionName, query = ''] = action.split('?');
    const request = new Request(
      `https://chatmo.space/api/invites/${actionName}${query ? `?${query}` : ''}`,
      {
        method,
        headers,
        body: method === 'GET' ? undefined : body,
      },
    );
    const response = await handleRendezvousWebRequest(request, actionName, {
      store,
      sid: opts.sid,
      resolveSession: async (sid) => {
        if (options.failSession) throw new Error('db down');
        return sessions.get(sid) ?? null;
      },
      clientIp: options.clientIp ?? null,
      bodyLimit: options.bodyLimit,
    });
    const text = response.status === 204 ? '' : await response.text();
    return { response, json: text ? (JSON.parse(text) as Record<string, unknown>) : null };
  }
  return { call, store };
}

describe('handleRendezvousWebRequest', () => {
  it('requires a resolved app session, correct methods and JSON content type', async () => {
    const { call } = setup({}, { bodyLimit: 100 });
    const noSession = await call('GET', 'list');
    expect(noSession.response.status).toBe(401);
    expect(noSession.json).toEqual({ error: 'Unauthorized', message: 'sign in required' });
    expect((await call('GET', 'list', { sid: 'unknown' })).response.status).toBe(401);

    const list = await call('GET', 'list', { sid: 'sid-alice' });
    expect(list.response.status).toBe(200);
    expect(list.json).toEqual({ invites: [] });
    expect(list.response.headers.get('cache-control')).toBe('no-store');
    expect(list.response.headers.get('content-type')).toContain('application/json');
    expect(list.response.headers.get('access-control-allow-origin')).toBeNull();

    const unknown = await call('GET', 'nope', { sid: 'sid-alice' });
    expect(unknown.response.status).toBe(404);
    const wrongMethod = await call('GET', 'create', { sid: 'sid-alice' });
    expect(wrongMethod.response.status).toBe(405);
    expect(wrongMethod.response.headers.get('allow')).toBe('POST');
    const wrongList = await call('POST', 'list', { sid: 'sid-alice', body: {} });
    expect(wrongList.response.status).toBe(405);
    expect(wrongList.response.headers.get('allow')).toBe('GET');

    const noType = await call('POST', 'create', { sid: 'sid-alice', body: {}, contentType: null });
    expect(noType.response.status).toBe(415);
    const formType = await call('POST', 'create', {
      sid: 'sid-alice',
      body: {},
      contentType: 'application/x-www-form-urlencoded',
    });
    expect(formType.response.status).toBe(415);
    const badJson = await call('POST', 'create', { sid: 'sid-alice', rawBody: '{' });
    expect(badJson.response.status).toBe(400);
    const arrayJson = await call('POST', 'create', { sid: 'sid-alice', rawBody: '[]' });
    expect(arrayJson.response.status).toBe(400);

    const preflight = await call('OPTIONS', 'list');
    expect(preflight.response.status).toBe(204);
    expect(preflight.response.headers.get('access-control-allow-origin')).toBeNull();

    const failed = setup({}, { failSession: true });
    expect((await failed.call('GET', 'list', { sid: 'sid-alice' })).response.status).toBe(503);
    const limited = await call('POST', 'create', {
      sid: 'sid-alice',
      rawBody: JSON.stringify({ inviteeDid: 'x'.repeat(200) }),
    });
    expect(limited.response.status).toBe(413);
  });

  it('runs the invite actions using the session DID and never a body DID', async () => {
    const { call } = setup();
    const created = await call('POST', 'create', {
      sid: 'sid-alice',
      body: { inviteeDid: BOB, inviterDid: CAROL },
    });
    expect(created.response.status).toBe(200);
    expect((created.json?.invite as { inviterDid: string }).inviterDid).toBe(ALICE);
    const id = (created.json?.invite as { id: string }).id;

    const bobIncoming = await call('GET', 'list?direction=incoming', { sid: 'sid-bob' });
    expect((bobIncoming.json?.invites as { id: string }[]).map((i) => i.id)).toEqual([id]);
    const claim = await call('POST', 'claim', { sid: 'sid-bob', body: { id, did: CAROL } });
    expect((claim.json?.invite as { status: string }).status).toBe('accepting');
    const confirm = await call('POST', 'confirm', { sid: 'sid-bob', body: { id } });
    expect(confirm.json?.invite).toMatchObject({ status: 'accepted', inviteeDid: BOB });
    const ack = await call('POST', 'ack', { sid: 'sid-alice', body: { id } });
    expect(ack.json).toEqual({ id, acknowledged: true });

    const open = await call('POST', 'create', { sid: 'sid-alice', body: {} });
    const openId = (open.json?.invite as { id: string }).id;
    const secret = open.json?.secret as string;
    expect(secret).toEqual(expect.any(String));
    const missing = await call('POST', 'claim', { sid: 'sid-carol', body: { id: openId } });
    expect(missing.response.status).toBe(404);
    const claimed = await call('POST', 'claim', { sid: 'sid-carol', body: { id: openId, secret } });
    expect((claimed.json?.invite as { status: string }).status).toBe('accepting');
    const abort = await call('POST', 'abort', { sid: 'sid-carol', body: { id: openId, secret } });
    expect((abort.json?.invite as { status: string }).status).toBe('pending');
    const cancelled = await call('POST', 'cancel', { sid: 'sid-alice', body: { id: openId } });
    expect(cancelled.json).toEqual({ id: openId, status: 'cancelled' });

    const second = await call('POST', 'create', { sid: 'sid-alice', body: { inviteeDid: CAROL } });
    const secondId = (second.json?.invite as { id: string }).id;
    const declined = await call('POST', 'decline', { sid: 'sid-carol', body: { id: secondId } });
    expect((declined.json?.invite as { status: string }).status).toBe('declined');
  });

  it('maps store validation, conflicts and rate limits', async () => {
    const { call } = setup({ createsPerDay: 1, pendingOutgoingMax: 5 });
    const self = await call('POST', 'create', { sid: 'sid-alice', body: { inviteeDid: ALICE } });
    expect(self.response.status).toBe(400);
    const missing = await call('POST', 'confirm', { sid: 'sid-bob', body: {} });
    expect(missing.response.status).toBe(400);
    const badSecret = await call('POST', 'claim', { sid: 'sid-bob', body: { id: 'x', secret: 4 } });
    expect(badSecret.response.status).toBe(400);
    const first = await call('POST', 'create', { sid: 'sid-alice', body: { inviteeDid: BOB } });
    const id = (first.json?.invite as { id: string }).id;
    const second = await call('POST', 'create', { sid: 'sid-alice', body: { inviteeDid: CAROL } });
    expect(second.response.status).toBe(429);
    expect(second.json?.error).toBe('RateLimited');
    const conflict = await call('POST', 'confirm', { sid: 'sid-bob', body: { id } });
    expect(conflict.response.status).toBe(409);
    expect(conflict.json?.error).toBe('Conflict');
    const notFound = await call('POST', 'claim', {
      sid: 'sid-bob',
      body: { id: 'AAAAAAAAAAAAAAAAAAAAAA' },
    });
    expect(notFound.response.status).toBe(404);
    expect(notFound.json?.error).toBe('NotFound');
  });

  it('applies the per-IP create limit when the route supplies a client IP', async () => {
    const { call } = setup(
      { createsPerDay: 10, createsPerIpPerDay: 1, pendingOutgoingMax: 10 },
      { clientIp: '198.51.100.7' },
    );
    const first = await call('POST', 'create', { sid: 'sid-alice', body: { inviteeDid: BOB } });
    expect(first.response.status).toBe(200);
    const second = await call('POST', 'create', { sid: 'sid-bob', body: { inviteeDid: CAROL } });
    expect(second.response.status).toBe(429);
    expect(second.json?.error).toBe('RateLimited');
  });
});
