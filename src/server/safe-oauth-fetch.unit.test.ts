import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import {
  SAFE_OAUTH_FETCH_MAX_BYTES,
  SAFE_OAUTH_FETCH_MAX_REDIRECTS,
  SAFE_OAUTH_FETCH_TIMEOUT_MS,
  createSafeOAuthFetch,
  type SafeOAuthFetchOptions,
  type SafeOAuthFetchRequest,
} from './safe-oauth-fetch';
import {
  SAFE_FETCH_TIMEOUT_MS,
  type PinnedAddress,
  type SafeFetchResponse,
} from './safe-outbound-fetch';

const PUBLIC_ADDRESSES: PinnedAddress[] = [
  { address: '93.184.216.34', family: 4 },
  { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 },
];

function response(
  status = 200,
  body: string | null = '{"ok":true}',
  headers: Record<string, string> = { 'content-type': 'application/json' },
): SafeFetchResponse {
  return {
    status,
    statusText: status === 200 ? 'OK' : 'Other',
    headers: new Headers(headers),
    body: body === null ? null : Readable.from([Buffer.from(body, 'utf8')]),
  };
}

function harness(
  replies: SafeFetchResponse | SafeFetchResponse[] = response(),
  options: SafeOAuthFetchOptions = {},
) {
  const queue = Array.isArray(replies) ? [...replies] : [replies];
  const lookup = vi.fn(async () => PUBLIC_ADDRESSES);
  const seen: SafeOAuthFetchRequest[] = [];
  let index = 0;
  const transport = vi.fn(async (request: SafeOAuthFetchRequest) => {
    seen.push(request);
    const reply = queue[Math.min(index, queue.length - 1)];
    index += 1;
    if (reply instanceof Error) throw reply;
    return reply!;
  });
  return {
    lookup,
    transport,
    seen,
    fetch: createSafeOAuthFetch({ lookup, transport, ...options }),
  };
}

describe('safe OAuth fetch', () => {
  it('blocks unsafe URLs and unsupported methods before DNS or transport', async () => {
    const { lookup, transport, fetch } = harness();
    const badUrls = [
      'http://pds.example/xrpc',
      'https://pds.example:8443/xrpc',
      'https://user:pass@pds.example/xrpc',
      'https://localhost/xrpc',
      'https://foo.localhost/xrpc',
      'https://127.0.0.1/xrpc',
      'https://169.254.169.254/latest/meta-data',
      'https://10.0.0.5/xrpc',
      'https://[::1]/xrpc',
      'https://[::ffff:7f00:1]/xrpc',
      'https://[fec0::1]/xrpc',
      'https://2130706433/xrpc',
      'file:///etc/passwd',
      'data:text/plain,hello',
      'ftp://pds.example/xrpc',
    ];
    for (const url of badUrls) {
      await expect(fetch(url), url).rejects.toThrow();
    }
    for (const method of ['PUT', 'DELETE', 'PATCH', 'OPTIONS']) {
      await expect(
        fetch('https://pds.example/xrpc', { method }),
        method,
      ).rejects.toThrow(/method not allowed/);
    }
    await expect(
      fetch('https://pds.example/xrpc', { method: 'GET', body: 'not allowed' }),
    ).rejects.toThrow(/body not allowed/);
    expect(lookup).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
  });

  it('pins validated DNS addresses and forwards POST body and headers', async () => {
    const { lookup, transport, seen, fetch } = harness();
    const result = await fetch('https://pds.example/xrpc/com.atproto.repo.createRecord', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        dpop: 'dpop-proof',
        authorization: 'DPoP access-token',
        host: 'evil.example',
        connection: 'close',
        'content-length': '999',
        'transfer-encoding': 'chunked',
        'accept-encoding': 'gzip',
      },
      body: '{"ok":true}',
    });
    expect(result.status).toBe(200);
    expect(await result.text()).toBe('{"ok":true}');
    expect(lookup).toHaveBeenCalledWith('pds.example');
    expect(transport).toHaveBeenCalledTimes(1);
    expect(seen[0]?.method).toBe('POST');
    expect(seen[0]?.host).toBe('pds.example');
    expect(seen[0]?.addresses).toEqual(PUBLIC_ADDRESSES);
    expect(seen[0]?.headers['content-type']).toBe('application/json');
    expect(seen[0]?.headers.dpop).toBe('dpop-proof');
    expect(seen[0]?.headers.authorization).toBe('DPoP access-token');
    expect(seen[0]?.headers.host).toBe('pds.example');
    expect(seen[0]?.headers['accept-encoding']).toBe('identity');
    expect(seen[0]?.headers.connection).toBeUndefined();
    expect(seen[0]?.headers['content-length']).toBeUndefined();
    expect(seen[0]?.headers['transfer-encoding']).toBeUndefined();
    expect(new TextDecoder().decode(seen[0]?.body)).toBe('{"ok":true}');
  });

  it('supports string, Uint8Array, ArrayBuffer, URLSearchParams and Request bodies', async () => {
    const arrayBody = new Uint8Array([97, 114, 114, 97, 121]).buffer;
    const cases: Array<[BodyInit, string]> = [
      ['text-body', 'text-body'],
      [new TextEncoder().encode('bytes-body'), 'bytes-body'],
      [arrayBody, 'array'],
      [new URLSearchParams({ a: '1', b: 'two' }), 'a=1&b=two'],
      [new Blob(['blob-body'], { type: 'text/plain' }), 'blob-body'],
    ];
    for (const [body, expected] of cases) {
      const { seen, fetch } = harness();
      await fetch('https://pds.example/xrpc', { method: 'POST', body });
      expect(new TextDecoder().decode(seen[0]?.body)).toBe(expected);
    }

    const { seen, fetch } = harness();
    const request = new Request('https://pds.example/xrpc', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: 'request-body',
    });
    await fetch(request);
    expect(seen[0]?.method).toBe('POST');
    expect(seen[0]?.headers['content-type']).toBe('text/plain');
    expect(new TextDecoder().decode(seen[0]?.body)).toBe('request-body');
  });

  it('rejects redirects on non-GET/HEAD requests without replaying the body', async () => {
    const { lookup, transport, fetch } = harness(
      response(302, '', { location: 'https://other.example/token' }),
    );
    await expect(
      fetch('https://pds.example/token', { method: 'POST', body: 'grant=code' }),
    ).rejects.toThrow(/redirect blocked/);
    expect(transport).toHaveBeenCalledTimes(1);
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it('follows GET redirects with revalidation and preserves sensitive headers only same-origin', async () => {
    const sameOrigin = harness([
      response(302, '', { location: '/next?x=1' }),
      response(200, 'same', { 'content-type': 'text/plain' }),
    ]);
    const sameResult = await sameOrigin.fetch('https://pds.example/start', {
      headers: {
        accept: 'application/json',
        authorization: 'Bearer token',
        dpop: 'proof',
        cookie: 'sid=secret',
        'proxy-authorization': 'Basic secret',
      },
    });
    expect(await sameResult.text()).toBe('same');
    expect(sameResult.status).toBe(200);
    expect(sameResult.url).toBe('https://pds.example/next?x=1');
    expect(sameResult.redirected).toBe(true);
    expect(sameOrigin.lookup).toHaveBeenCalledTimes(2);
    expect(sameOrigin.seen[1]?.url.href).toBe('https://pds.example/next?x=1');
    expect(sameOrigin.seen[1]?.headers.accept).toBe('application/json');
    expect(sameOrigin.seen[1]?.headers.authorization).toBe('Bearer token');
    expect(sameOrigin.seen[1]?.headers.dpop).toBe('proof');
    expect(sameOrigin.seen[1]?.headers.cookie).toBe('sid=secret');
    expect(sameOrigin.seen[1]?.headers['proxy-authorization']).toBe('Basic secret');

    const crossOrigin = harness([
      response(302, '', { location: 'https://other.example/next' }),
      response(200, 'cross', { 'content-type': 'text/plain' }),
    ]);
    const crossResult = await crossOrigin.fetch('https://pds.example/start', {
      headers: {
        accept: 'application/json',
        authorization: 'Bearer token',
        dpop: 'proof',
        cookie: 'sid=secret',
        'proxy-authorization': 'Basic secret',
      },
    });
    expect(await crossResult.text()).toBe('cross');
    expect(crossResult.url).toBe('https://other.example/next');
    expect(crossResult.redirected).toBe(true);
    expect(crossOrigin.lookup).toHaveBeenCalledTimes(2);
    expect(crossOrigin.lookup).toHaveBeenNthCalledWith(1, 'pds.example');
    expect(crossOrigin.lookup).toHaveBeenNthCalledWith(2, 'other.example');
    expect(crossOrigin.seen[1]?.host).toBe('other.example');
    expect(crossOrigin.seen[1]?.addresses).toEqual(PUBLIC_ADDRESSES);
    expect(crossOrigin.seen[1]?.headers.host).toBe('other.example');
    expect(crossOrigin.seen[1]?.headers.accept).toBe('application/json');
    expect(crossOrigin.seen[1]?.headers.authorization).toBeUndefined();
    expect(crossOrigin.seen[1]?.headers.dpop).toBeUndefined();
    expect(crossOrigin.seen[1]?.headers.cookie).toBeUndefined();
    expect(crossOrigin.seen[1]?.headers['proxy-authorization']).toBeUndefined();
  });

  it('blocks redirects to private addresses and protocol downgrades', async () => {
    for (const location of [
      'https://127.0.0.1/secret',
      'https://169.254.169.254/latest',
      'https://[::1]/secret',
      'http://pds.example/downgrade',
      'file:///etc/passwd',
    ]) {
      const { lookup, transport, fetch } = harness(response(302, '', { location }));
      await expect(fetch('https://pds.example/start'), location).rejects.toThrow();
      expect(transport, location).toHaveBeenCalledTimes(1);
      expect(lookup, location).toHaveBeenCalledTimes(1);
    }
  });

  it('honours redirect manual/error modes and the max hop limit', async () => {
    const manual = harness(response(302, '', { location: 'https://other.example/next' }));
    const manualResult = await manual.fetch('https://pds.example/start', {
      redirect: 'manual',
    });
    expect(manualResult.status).toBe(302);
    expect(manualResult.headers.get('location')).toBe('https://other.example/next');
    expect(manualResult.redirected).toBe(false);
    expect(manual.transport).toHaveBeenCalledTimes(1);

    const error = harness(response(302, '', { location: 'https://other.example/next' }));
    await expect(
      error.fetch('https://pds.example/start', { redirect: 'error' }),
    ).rejects.toThrow(/redirect blocked/);
    expect(error.transport).toHaveBeenCalledTimes(1);

    const loopReplies = Array.from({ length: SAFE_OAUTH_FETCH_MAX_REDIRECTS + 2 }, () =>
      response(302, '', { location: '/again' }),
    );
    const loop = harness(loopReplies);
    await expect(loop.fetch('https://pds.example/loop')).rejects.toThrow(
      /too many outbound redirects/,
    );
    expect(loop.transport).toHaveBeenCalledTimes(SAFE_OAUTH_FETCH_MAX_REDIRECTS + 1);

    const small = harness(
      Array.from({ length: 3 }, () => response(302, '', { location: '/again' })),
      { maxRedirects: 1 },
    );
    await expect(small.fetch('https://pds.example/loop')).rejects.toThrow(
      /too many outbound redirects/,
    );
    expect(small.transport).toHaveBeenCalledTimes(2);
  });

  it('enforces response byte caps on declared and streamed bodies', async () => {
    expect(SAFE_OAUTH_FETCH_MAX_BYTES).toBe(16 * 1024 * 1024);
    const lookup = async (): Promise<PinnedAddress[]> => PUBLIC_ADDRESSES;

    const under = createSafeOAuthFetch({
      lookup,
      maxBytes: 5,
      transport: async () => response(200, 'hello', { 'content-type': 'text/plain' }),
    });
    expect(await (await under('https://pds.example/x')).text()).toBe('hello');

    const declaredReply = response(200, 'hi', { 'content-length': '9' });
    const declaredDestroy = vi.spyOn(declaredReply.body!, 'destroy');
    const declared = createSafeOAuthFetch({
      lookup,
      maxBytes: 8,
      transport: async () => declaredReply,
    });
    await expect(declared('https://pds.example/x')).rejects.toThrow(/exceeds byte limit/);
    expect(declaredDestroy).toHaveBeenCalled();

    const chunkedBody = Readable.from([Buffer.from('abc'), Buffer.from('def')]);
    const chunkedDestroy = vi.spyOn(chunkedBody, 'destroy');
    const chunked = createSafeOAuthFetch({
      lookup,
      maxBytes: 5,
      transport: async () => ({
        status: 200,
        statusText: 'OK',
        headers: new Headers(),
        body: chunkedBody,
      }),
    });
    const streamed = await chunked('https://pds.example/x');
    await expect(streamed.text()).rejects.toThrow(/exceeds byte limit/);
    expect(chunkedDestroy).toHaveBeenCalled();
  });

  it('honours Request input headers and signal', async () => {
    const { seen, fetch } = harness();
    const request = new Request('https://pds.example/xrpc', {
      headers: { accept: 'application/did+json', dpop: 'request-proof' },
    });
    await fetch(request);
    expect(seen[0]?.headers.accept).toBe('application/did+json');
    expect(seen[0]?.headers.dpop).toBe('request-proof');
    expect(seen[0]?.headers.host).toBe('pds.example');
    expect(seen[0]?.headers['accept-encoding']).toBe('identity');

    let resolveLookup!: (addresses: PinnedAddress[]) => void;
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const slow = createSafeOAuthFetch({
      timeoutMs: 0,
      lookup: () =>
        new Promise<PinnedAddress[]>((resolve) => {
          resolveLookup = resolve;
          markStarted();
        }),
      transport: async () => response(),
    });
    const controller = new AbortController();
    const abortable = new Request('https://pds.example/xrpc', { signal: controller.signal });
    const pending = slow(abortable);
    await started;
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    resolveLookup(PUBLIC_ADDRESSES);
  });

  it('defaults URLSearchParams content-type and rejects unsupported bodies', async () => {
    const search = harness();
    await search.fetch('https://pds.example/xrpc', {
      method: 'POST',
      body: new URLSearchParams({ a: '1', b: 'two' }),
    });
    expect(search.seen[0]?.headers['content-type']).toBe(
      'application/x-www-form-urlencoded;charset=UTF-8',
    );

    const explicit = harness();
    await explicit.fetch('https://pds.example/xrpc', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ a: '1' }),
    });
    expect(explicit.seen[0]?.headers['content-type']).toBe('application/x-www-form-urlencoded');

    for (const body of [new FormData(), new ReadableStream<Uint8Array>()]) {
      const unsupported = harness();
      await expect(
        unsupported.fetch('https://pds.example/xrpc', { method: 'POST', body: body as BodyInit }),
      ).rejects.toThrow(/unsupported outbound request body/);
      expect(unsupported.lookup).not.toHaveBeenCalled();
      expect(unsupported.transport).not.toHaveBeenCalled();
    }
  });

  it('returns non-redirect 3xx statuses as normal responses in follow and error modes', async () => {
    for (const status of [300, 304]) {
      for (const mode of ['follow', 'error'] as const) {
        const { fetch, transport } = harness(
          response(
            status,
            status === 304 ? null : 'body',
            status === 304 ? {} : { 'content-type': 'text/plain' },
          ),
        );
        const result = await fetch('https://pds.example/x', { redirect: mode });
        expect(result.status, `${status} ${mode}`).toBe(status);
        if (status === 304) {
          expect(result.body).toBeNull();
        } else {
          expect(await result.text()).toBe('body');
        }
        expect(transport).toHaveBeenCalledTimes(1);
      }
    }
  });

  it('treats 205 as an empty-body response and destroys the underlying body', async () => {
    const body = Readable.from([Buffer.from('ignored')]);
    const destroy = vi.spyOn(body, 'destroy');
    const { fetch } = harness({
      status: 205,
      statusText: 'Reset Content',
      headers: new Headers(),
      body,
    });
    const result = await fetch('https://pds.example/x');
    expect(result.status).toBe(205);
    expect(result.body).toBeNull();
    expect(destroy).toHaveBeenCalled();
  });

  it('destroys a late OAuth transport response after abort', async () => {
    let resolveTransport: ((value: SafeFetchResponse) => void) | undefined;
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const fetch = createSafeOAuthFetch({
      timeoutMs: 0,
      lookup: async () => PUBLIC_ADDRESSES,
      transport: () => {
        markStarted();
        return new Promise<SafeFetchResponse>((resolve) => {
          resolveTransport = resolve;
        });
      },
    });
    const controller = new AbortController();
    const pending = fetch('https://pds.example/x', { signal: controller.signal });
    await started;
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });

    const lateBody = Readable.from([Buffer.from('late')]);
    const lateDestroy = vi.spyOn(lateBody, 'destroy');
    resolveTransport!({
      status: 200,
      statusText: 'OK',
      headers: new Headers(),
      body: lateBody,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(lateDestroy).toHaveBeenCalled();
  });

  it('uses a separate 120 s default hard deadline for authenticated OAuth traffic', async () => {
    expect(SAFE_OAUTH_FETCH_TIMEOUT_MS).toBe(120_000);
    expect(SAFE_FETCH_TIMEOUT_MS).toBe(10_000);
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout');
    try {
      const { fetch } = harness();
      await fetch('https://pds.example/x');
      expect(timeoutSpy).toHaveBeenCalledWith(120_000);
    } finally {
      timeoutSpy.mockRestore();
    }
  });
});
