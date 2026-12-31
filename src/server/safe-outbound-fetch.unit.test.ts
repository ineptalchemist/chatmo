import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import {
  SAFE_FETCH_MAX_BYTES,
  SAFE_FETCH_TIMEOUT_MS,
  asBindableFetch,
  createBoundedLookup,
  createPinnedLookup,
  createSafeFetch,
  isPublicIp,
  withAbort,
  type PinnedAddress,
  type SafeFetchRequest,
  type SafeFetchResponse,
  type SafeFetchTransport,
} from './safe-outbound-fetch';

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
  lookupResult: PinnedAddress[] = [
    { address: '93.184.216.34', family: 4 },
    { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 },
  ],
  reply: SafeFetchResponse = response(),
) {
  const lookup = vi.fn(async () => lookupResult);
  const seen: SafeFetchRequest[] = [];
  const transport: SafeFetchTransport = vi.fn(async (request) => {
    seen.push(request);
    return reply;
  });
  return { lookup, transport, seen, fetch: createSafeFetch({ lookup, transport }) };
}

describe('safe outbound fetch', () => {
  it('keeps the non-public IP policy', () => {
    expect(isPublicIp('8.8.8.8')).toBe(true);
    expect(isPublicIp('2001:4860:4860::8888')).toBe(true);
    for (const address of [
      '127.0.0.1',
      '10.0.0.1',
      '169.254.169.254',
      '100.64.0.1',
      '::1',
      'fc00::1',
      'fe80::1',
      '::ffff:127.0.0.1',
      '64:ff9b::7f00:1',
      '64:ff9b:1::1',
      '2001:0::1',
      '192.88.99.1',
      '2002:7f00:1::',
      '::ffff:0:7f00:1',
      'fec0::1',
      '2001:2::1',
      '2001:10::1',
      '3fff::1',
    ]) {
      expect(isPublicIp(address), address).toBe(false);
    }
    expect(isPublicIp('::ffff:0:808:808')).toBe(false);
    expect(isPublicIp('8.8.4.4')).toBe(true);
    expect(isPublicIp('2606:4700:4700::1111')).toBe(true);
  });

  it('rejects unsafe URLs, methods and bodies before DNS or transport', async () => {
    const { lookup, transport, fetch } = harness();
    const badUrls = [
      'http://pds.example/xrpc',
      'https://pds.example:8443/xrpc',
      'https://user:pass@pds.example/xrpc',
      'https://localhost/xrpc',
      'https://foo.localhost/xrpc',
      'https://127.0.0.1/xrpc',
      'https://10.0.0.1/xrpc',
      'https://[::1]/xrpc',
      'https://[::ffff:127.0.0.1]/xrpc',
      'https://[64:ff9b::7f00:1]/xrpc',
    ];
    for (const url of badUrls) {
      await expect(fetch(url), url).rejects.toThrow();
    }
    await expect(fetch('https://pds.example/xrpc', { method: 'POST' })).rejects.toThrow();
    await expect(
      fetch('https://pds.example/xrpc', { method: 'GET', body: 'x' }),
    ).rejects.toThrow();
    expect(lookup).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
  });

  it('rejects empty, private or mixed DNS answers without contacting the host', async () => {
    for (const addresses of [
      [],
      [{ address: '10.0.0.5', family: 4 as const }],
      [
        { address: '93.184.216.34', family: 4 as const },
        { address: '192.168.1.5', family: 4 as const },
      ],
    ]) {
      const { lookup, transport, fetch } = harness(addresses);
      await expect(fetch('https://pds.example/xrpc')).rejects.toThrow(/blocked/);
      expect(lookup).toHaveBeenCalledTimes(1);
      expect(transport).not.toHaveBeenCalled();
    }
  });

  it('pins the validated addresses and strips non-allowlisted headers', async () => {
    const addresses: PinnedAddress[] = [
      { address: '93.184.216.34', family: 4 },
      { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 },
    ];
    const { lookup, transport, seen, fetch } = harness(addresses);
    const result = await fetch('https://pds.example/xrpc/com.atproto.repo.getRecord?repo=x', {
      headers: {
        accept: 'application/json',
        'user-agent': 'chatmo-test',
        authorization: 'Bearer secret',
        cookie: 'sid=secret',
        'proxy-authorization': 'Basic secret',
      },
    });
    expect(result.status).toBe(200);
    expect(await result.text()).toBe('{"ok":true}');
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(lookup).toHaveBeenCalledWith('pds.example');
    expect(transport).toHaveBeenCalledTimes(1);
    expect(seen[0]?.addresses).toEqual(addresses);
    expect(seen[0]?.host).toBe('pds.example');
    expect(seen[0]?.headers).toEqual({
      accept: 'application/json',
      'user-agent': 'chatmo-test',
    });
    expect(seen[0]?.method).toBe('GET');
  });

  it('pinned lookup never re-resolves DNS and supports all/single address forms', () => {
    const pinned: PinnedAddress[] = [
      { address: '93.184.216.34', family: 4 },
      { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 },
    ];
    const lookup = createPinnedLookup(pinned);
    const all: unknown[][] = [];
    lookup('pds.example', { all: true }, (error, address) => all.push([error, address]));
    expect(all[0]?.[0]).toBeNull();
    expect(all[0]?.[1]).toEqual(pinned);

    const single: unknown[][] = [];
    lookup('pds.example', undefined, (error, address, family) =>
      single.push([error, address, family]),
    );
    expect(single[0]).toEqual([null, '93.184.216.34', 4]);
  });

  it('never follows redirects', async () => {
    for (const status of [301, 302, 303, 307, 308]) {
      const { transport, fetch } = harness(undefined, response(status, 'moved'));
      await expect(fetch('https://pds.example/xrpc'), String(status)).rejects.toThrow(
        /redirect blocked/,
      );
      expect(transport).toHaveBeenCalledTimes(1);
    }
  });

  it('applies a default deadline even when the caller passes no signal', async () => {
    const stalled = createSafeFetch({
      timeoutMs: 25,
      lookup: async () => [{ address: '93.184.216.34', family: 4 }],
      transport: () => new Promise<SafeFetchResponse>(() => {}),
    });
    await expect(stalled('https://pds.example/xrpc')).rejects.toMatchObject({
      name: 'AbortError',
    });
  });

  it('honours an already-aborted or mid-lookup abort signal', async () => {
    const preAborted = new AbortController();
    preAborted.abort();
    const first = harness();
    await expect(
      first.fetch('https://pds.example/xrpc', { signal: preAborted.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(first.lookup).not.toHaveBeenCalled();

    const slowLookup = createSafeFetch({
      lookup: () => new Promise<PinnedAddress[]>(() => {}),
      transport: async () => response(),
    });
    const controller = new AbortController();
    const pending = slowLookup('https://pds.example/xrpc', { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('returns a HEAD/204 response without constructing a body stream', async () => {
    const { fetch } = harness(undefined, response(204, null));
    const result = await fetch('https://pds.example/xrpc', { method: 'HEAD' });
    expect(result.status).toBe(204);
    expect(result.body).toBeNull();
  });

  it('rejects canonicalized IP literals, schemes, zones and new blocked IPv6 ranges', async () => {
    const { lookup, transport, fetch } = harness();
    for (const url of [
      'https://2130706433/',
      'https://0177.0.0.1/',
      'https://0x7f000001/',
      'https://127.1/',
      'https://localhost./',
      'https://[::ffff:7f00:1]/',
      'https://[::ffff:0:7f00:1]/',
      'https://[fe80::1%25eth0]/',
      'https://[fec0::1]/',
      'https://[2001:2::1]/',
      'https://[2001:10::1]/',
      'https://[3fff::1]/',
      'file:///etc/passwd',
      'data:text/plain,hello',
      'ftp://pds.example/xrpc',
    ]) {
      await expect(fetch(url), url).rejects.toThrow();
    }
    expect(lookup).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();

    // An explicit default :443 is accepted and follows the pinned path.
    const allowed = harness();
    const result = await allowed.fetch('https://pds.example:443/xrpc');
    expect(result.status).toBe(200);
    expect(allowed.lookup).toHaveBeenCalledWith('pds.example');
    expect(allowed.transport).toHaveBeenCalledTimes(1);
  });

  it('never lets callers override Host or accept-encoding and passes non-2xx through', async () => {
    const { seen, fetch } = harness();
    const result = await fetch('https://pds.example/xrpc', {
      headers: {
        accept: 'application/json',
        host: 'evil.example',
        'accept-encoding': 'gzip',
      },
    });
    expect(result.status).toBe(200);
    expect(seen[0]?.headers).toEqual({ accept: 'application/json' });

    const notFound = harness(undefined, response(404, 'missing', { 'content-type': 'text/plain' }));
    const missing = await notFound.fetch('https://pds.example/missing');
    expect(missing.status).toBe(404);
    expect(await missing.text()).toBe('missing');
  });

  it('honours Request input URL, method, headers and signal', async () => {
    const first = harness();
    const request = new Request('https://pds.example/xrpc', {
      headers: { accept: 'application/json', 'user-agent': 'chatmo-request' },
    });
    const result = await first.fetch(request);
    expect(await result.text()).toBe('{"ok":true}');
    expect(first.seen[0]?.url.href).toBe('https://pds.example/xrpc');
    expect(first.seen[0]?.headers).toEqual({
      accept: 'application/json',
      'user-agent': 'chatmo-request',
    });

    // init.headers replaces Request.headers per fetch semantics.
    const override = harness();
    await override.fetch(request, { headers: { accept: 'application/did+json' } });
    expect(override.seen[0]?.headers).toEqual({ accept: 'application/did+json' });

    // Request method is still validated (POST rejected before lookup).
    const postRequest = new Request('https://pds.example/xrpc', {
      method: 'POST',
      body: 'x',
    });
    const rejected = harness();
    await expect(rejected.fetch(postRequest)).rejects.toThrow(/method not allowed/);
    expect(rejected.lookup).not.toHaveBeenCalled();

    // A Request's own signal aborts a pending lookup.
    let resolveLookup!: (addresses: PinnedAddress[]) => void;
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const slow = createSafeFetch({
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
    resolveLookup([{ address: '93.184.216.34', family: 4 }]);
  });

  it('enforces a response byte cap on declared length and streamed chunks', async () => {
    expect(SAFE_FETCH_MAX_BYTES).toBe(8 * 1024 * 1024);
    const lookup = async (): Promise<PinnedAddress[]> => [
      { address: '93.184.216.34', family: 4 },
    ];

    const under = createSafeFetch({
      lookup,
      maxBytes: 5,
      transport: async () => response(200, 'hello', { 'content-type': 'text/plain' }),
    });
    const allowed = await under('https://pds.example/x');
    expect(await allowed.text()).toBe('hello');

    const declaredReply = response(200, 'hi', { 'content-length': '9' });
    const declaredDestroy = vi.spyOn(declaredReply.body!, 'destroy');
    const declared = createSafeFetch({
      lookup,
      maxBytes: 8,
      transport: async () => declaredReply,
    });
    await expect(declared('https://pds.example/x')).rejects.toThrow(/exceeds byte limit/);
    expect(declaredDestroy).toHaveBeenCalled();

    const chunkedBody = Readable.from([Buffer.from('abc'), Buffer.from('def')]);
    const chunkedDestroy = vi.spyOn(chunkedBody, 'destroy');
    const chunked = createSafeFetch({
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

  it('bounds concurrent DNS lookups and rejects queued lookups on abort', async () => {
    const pending: Array<{ host: string; resolve: (addresses: PinnedAddress[]) => void }> = [];
    const lookup = vi.fn(
      (host: string) =>
        new Promise<PinnedAddress[]>((resolve) => {
          pending.push({ host, resolve });
        }),
    );
    const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
    const fetcher = createSafeFetch({
      lookup,
      maxConcurrentLookups: 2,
      timeoutMs: 0,
      transport: async () => response(),
    });

    const first = fetcher('https://a.example/x');
    const second = fetcher('https://b.example/x');
    const third = fetcher('https://c.example/x');
    await tick();
    expect(lookup).toHaveBeenCalledTimes(2);
    expect(pending.map((entry) => entry.host)).toEqual(['a.example', 'b.example']);

    pending[0]!.resolve([{ address: '93.184.216.34', family: 4 }]);
    await tick();
    expect(lookup).toHaveBeenCalledTimes(3);
    expect(pending.map((entry) => entry.host)).toEqual(['a.example', 'b.example', 'c.example']);

    pending[1]!.resolve([{ address: '93.184.216.34', family: 4 }]);
    pending[2]!.resolve([{ address: '93.184.216.34', family: 4 }]);
    expect((await Promise.all([first, second, third])).map((res) => res.status)).toEqual([
      200, 200, 200,
    ]);

    // Queued (never started) lookups reject immediately when aborted.
    const queuedPending: Array<{ host: string; resolve: (addresses: PinnedAddress[]) => void }> = [];
    const queuedLookup = vi.fn(
      (host: string) =>
        new Promise<PinnedAddress[]>((resolve) => {
          queuedPending.push({ host, resolve });
        }),
    );
    const limited = createSafeFetch({
      lookup: queuedLookup,
      maxConcurrentLookups: 1,
      timeoutMs: 0,
      transport: async () => response(),
    });
    const running = limited('https://one.example/x');
    await tick();
    expect(queuedLookup).toHaveBeenCalledTimes(1);
    const controller = new AbortController();
    const queued = limited('https://two.example/x', { signal: controller.signal });
    await tick();
    controller.abort();
    await expect(queued).rejects.toMatchObject({ name: 'AbortError' });
    expect(queuedLookup).toHaveBeenCalledTimes(1);
    queuedPending[0]!.resolve([{ address: '93.184.216.34', family: 4 }]);
    expect((await running).status).toBe(200);
  });

  it('rejects only redirect statuses and returns other 3xx responses normally', async () => {
    expect(SAFE_FETCH_TIMEOUT_MS).toBe(10_000);
    const notModified = harness(undefined, response(304, null, {}));
    const result = await notModified.fetch('https://pds.example/x');
    expect(result.status).toBe(304);
    expect(result.body).toBeNull();

    const choices = harness(undefined, response(300, 'pick', { 'content-type': 'text/plain' }));
    const choiceResult = await choices.fetch('https://pds.example/x');
    expect(choiceResult.status).toBe(300);
    expect(await choiceResult.text()).toBe('pick');

    const redirect = harness(
      undefined,
      response(302, 'moved', { location: 'https://other.example/' }),
    );
    await expect(redirect.fetch('https://pds.example/x')).rejects.toThrow(/redirect blocked/);
  });

  it('treats 205 as an empty-body response and destroys the underlying body', async () => {
    const body = Readable.from([Buffer.from('ignored')]);
    const destroy = vi.spyOn(body, 'destroy');
    const { fetch } = harness(undefined, {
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

  it('withAbort consumes aborted promises and late responses without leaks', async () => {
    const aborted = new AbortController();
    aborted.abort();
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    try {
      await expect(
        withAbort(Promise.reject(new Error('late failure')), aborted.signal),
      ).rejects.toMatchObject({ name: 'AbortError' });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }

    const lateBody = Readable.from([Buffer.from('late')]);
    const lateDestroy = vi.spyOn(lateBody, 'destroy');
    const lateResponse: SafeFetchResponse = {
      status: 200,
      statusText: 'OK',
      headers: new Headers(),
      body: lateBody,
    };
    await expect(
      withAbort(Promise.resolve(lateResponse), aborted.signal, (value) => value.body?.destroy()),
    ).rejects.toMatchObject({ name: 'AbortError' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(lateDestroy).toHaveBeenCalled();
  });

  it('destroys a transport response that resolves after an abort', async () => {
    let resolveTransport: ((value: SafeFetchResponse) => void) | undefined;
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const fetcher = createSafeFetch({
      timeoutMs: 0,
      lookup: async () => [{ address: '93.184.216.34', family: 4 }],
      transport: () => {
        markStarted();
        return new Promise<SafeFetchResponse>((resolve) => {
          resolveTransport = resolve;
        });
      },
    });
    const controller = new AbortController();
    const pending = fetcher('https://pds.example/x', { signal: controller.signal });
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

  it('releases a bounded lookup slot when a lookup rejects', async () => {
    const lookup = vi.fn(async (host: string) => {
      if (host === 'bad.example') throw new Error('dns failure');
      return [{ address: '93.184.216.34', family: 4 } as PinnedAddress];
    });
    const fetcher = createSafeFetch({
      lookup,
      maxConcurrentLookups: 1,
      timeoutMs: 0,
      transport: async () => response(),
    });
    await expect(fetcher('https://bad.example/x')).rejects.toThrow(/dns failure/);
    expect((await fetcher('https://good.example/x')).status).toBe(200);
    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it('createBoundedLookup treats Infinity as unbounded and clamps invalid limits to 1', async () => {
    const pending: Array<() => void> = [];
    const releaseAll = () => pending.splice(0).forEach((release) => release());
    const makeLookup = () =>
      vi.fn(
        (_host: string) =>
          new Promise<PinnedAddress[]>((resolve) => {
            pending.push(() => resolve([{ address: '93.184.216.34', family: 4 }]));
          }),
      );
    const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

    const unboundedLookup = makeLookup();
    const unbounded = createBoundedLookup(unboundedLookup, Infinity);
    const a = unbounded('a.example');
    const b = unbounded('b.example');
    const c = unbounded('c.example');
    await tick();
    expect(unboundedLookup).toHaveBeenCalledTimes(3);
    releaseAll();
    await Promise.all([a, b, c]);

    for (const limit of [0, -2, Number.NaN]) {
      const edgeLookup = makeLookup();
      const bounded = createBoundedLookup(edgeLookup, limit);
      const first = bounded('a.example');
      const second = bounded('b.example');
      await tick();
      expect(edgeLookup, String(limit)).toHaveBeenCalledTimes(1);
      releaseAll();
      await first;
      await tick();
      expect(edgeLookup, String(limit)).toHaveBeenCalledTimes(2);
      releaseAll();
      await second;
    }
  });

  it('asBindableFetch forwards calls unbound and through bind()', async () => {
    const impl = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit) =>
        new Response('ok', { status: 200 }),
    );
    const adapter = asBindableFetch(impl);
    expect(typeof adapter).toBe('function');
    const bound = adapter.bind(undefined);
    expect(typeof bound).toBe('function');

    const first = await adapter('https://pds.example/x');
    expect(await first.text()).toBe('ok');
    const second = await bound('https://pds.example/y', { method: 'GET' });
    expect(await second.text()).toBe('ok');
    expect(impl).toHaveBeenCalledTimes(2);
    expect(impl.mock.calls[0]?.[0]).toBe('https://pds.example/x');
    expect(impl.mock.calls[1]?.[0]).toBe('https://pds.example/y');
    expect(impl.mock.calls[1]?.[1]).toEqual({ method: 'GET' });
  });
});
