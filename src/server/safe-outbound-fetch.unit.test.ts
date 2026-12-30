import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import {
  createPinnedLookup,
  createSafeFetch,
  isPublicIp,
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
    ]) {
      expect(isPublicIp(address), address).toBe(false);
    }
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
});
