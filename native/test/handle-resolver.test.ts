import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DOH_ENDPOINT,
  DeviceHandleResolverImpl,
  HandleResolutionError,
  InvalidHandleError,
  createDeviceHandleResolver,
  normalizeHandle,
  type FetchLike,
} from '../src/handle-resolver';

const DID = 'did:plc:ewvi7nxzyoun6zhxrhs64oiz';
const OTHER_DID = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa';

type FetchCall = { url: string; init?: RequestInit };

function jsonResponse(body: unknown, init: { status?: number; contentType?: string; url?: string } = {}) {
  const response = new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { 'content-type': init.contentType ?? 'application/dns-json' },
  });
  if (init.url) {
    Object.defineProperty(response, 'url', { value: init.url });
  }
  return response;
}

function textResponse(
  body: string,
  init: { status?: number; contentType?: string; contentLength?: string; url?: string } = {},
) {
  const headers: Record<string, string> = {
    'content-type': init.contentType ?? 'text/plain',
  };
  if (init.contentLength) headers['content-length'] = init.contentLength;
  const response = new Response(body, { status: init.status ?? 200, headers });
  if (init.url) {
    Object.defineProperty(response, 'url', { value: init.url });
  }
  return response;
}

function dohTxt(records: string[], status = 0) {
  return {
    Status: status,
    Answer: records.map((data) => ({ name: '_atproto.alice.bsky.social', type: 16, TTL: 300, data })),
  };
}

/**
 * Models browser native fetch, which throws Illegal invocation when called with
 * an arbitrary object as `this` (as happens when a plain config object holds it).
 */
function makeBrowserLikeFetch(handler: (url: string, init?: RequestInit) => Promise<Response>): FetchLike {
  const browserFetch: FetchLike = async function (this: unknown, input, init) {
    if (this !== undefined && this !== globalThis) {
      throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation");
    }
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return handler(url, init);
  };
  return browserFetch;
}

function makeResolver(handler: (url: string, init?: RequestInit) => Promise<Response>, opts: Record<string, unknown> = {}) {
  const calls: FetchCall[] = [];
  const fetch: FetchLike = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    return handler(url, init);
  };
  const resolver = new DeviceHandleResolverImpl({ fetch, ...opts });
  return { resolver, calls };
}

describe('handle syntax', () => {
  it('normalizes user input and validates AT Protocol handle syntax', () => {
    expect(normalizeHandle('  @Alice.Bsky.Social ')).toBe('alice.bsky.social');
    expect(normalizeHandle('8.cn')).toBe('8.cn');
    expect(normalizeHandle('name.t--t')).toBe('name.t--t');
    expect(normalizeHandle('xn--ls8h.test')).toBe('xn--ls8h.test');

    for (const bad of [
      '',
      'alice',
      'alice.',
      '.alice.com',
      'alice..bsky.social',
      'alice_bob.bsky.social',
      'alice.0',
      'cn.8',
      '127.0.0.1',
      'alice@bsky.social',
      'alice.bsky.social:443',
      'alice .bsky.social',
      'alice.bsky.social.',
      '💩.test',
      'a'.repeat(64) + '.com',
      ('a'.repeat(60) + '.').repeat(5) + 'com',
      'alice.local',
      'alice.onion',
      'handle.invalid',
      'alice.example',
      'laptop.localhost',
    ]) {
      expect(() => normalizeHandle(bad), bad).toThrow(InvalidHandleError);
    }
  });

  it('does not perform network requests for invalid handles', async () => {
    const { resolver, calls } = makeResolver(async () => textResponse(DID));
    await expect(resolver.resolve('not a handle')).rejects.toBeInstanceOf(InvalidHandleError);
    expect(calls).toHaveLength(0);
  });
});

describe('well-known resolution', () => {
  it('uses https://<handle>/.well-known/atproto-did first and validates the DID', async () => {
    const { resolver, calls } = makeResolver(async (url) => {
      if (url.startsWith('https://alice.bsky.social/.well-known/atproto-did')) {
        return textResponse(`  ${DID}\n`, { url });
      }
      throw new Error('should not fall back to DNS');
    });
    await expect(resolver.resolve('Alice.Bsky.Social')).resolves.toBe(DID);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://alice.bsky.social/.well-known/atproto-did');
  });

  it('falls back to DoH when well-known returns 404 (bsky.app has no document)', async () => {
    const { resolver, calls } = makeResolver(async (url) => {
      if (url.includes('/.well-known/atproto-did')) return textResponse('not found', { status: 404 });
      expect(url.startsWith(`${DEFAULT_DOH_ENDPOINT}?`)).toBe(true);
      return jsonResponse(dohTxt([`"did=${DID}"`]));
    }, { dohEndpoint: DEFAULT_DOH_ENDPOINT });
    await expect(resolver.resolve('alice.bsky.social')).resolves.toBe(DID);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.url).toContain('name=_atproto.alice.bsky.social');
    expect(calls[1]?.url).toContain('type=TXT');
    expect((calls[1]?.init?.headers as Record<string, string>)?.accept).toBe('application/dns-json');
  });

  it('parses both unquoted and quoted/escaped TXT records', async () => {
    for (const data of [`did=${DID}`, `"did=${DID}"`, `"did=" "${DID}"`, `"did=\\${DID.slice(0, 4)}${DID.slice(4)}"`]) {
      const { resolver } = makeResolver(async (url) => {
        if (url.includes('/.well-known/atproto-did')) return textResponse('', { status: 404 });
        return jsonResponse(dohTxt([data]));
      });
      await expect(resolver.resolve('alice.bsky.social'), data).resolves.toBe(DID);
    }
  });

  it('ignores unrelated TXT records and accepts duplicate matching records', async () => {
    const { resolver } = makeResolver(async (url) => {
      if (url.includes('/.well-known/atproto-did')) return textResponse('', { status: 404 });
      return jsonResponse(dohTxt(['v=spf1 -all', `did=${DID}`, `did=${DID}`]));
    });
    await expect(resolver.resolve('alice.bsky.social')).resolves.toBe(DID);
  });

  it('treats malformed, oversized, non-https-redirect and failing well-known answers as fallback', async () => {
    const cases: Array<() => Promise<Response>> = [
      async () => textResponse('not-a-did'),
      async () => textResponse('did:example:not-atproto'),
      async () => textResponse(DID, { contentLength: '9999' }),
      async () => textResponse(DID, { url: 'http://alice.bsky.social/.well-known/atproto-did' }),
      async () => Promise.reject(new TypeError('network down')),
      async () => textResponse(DID, { status: 500 }),
    ];
    for (const wellKnown of cases) {
      const { resolver, calls } = makeResolver(async (url) => {
        if (url.includes('/.well-known/atproto-did')) return wellKnown();
        return jsonResponse(dohTxt([`did=${DID}`]));
      });
      await expect(resolver.resolve('alice.bsky.social')).resolves.toBe(DID);
      expect(calls).toHaveLength(2);
    }
  });
});

describe('DNS TXT over DoH', () => {
  it('throws on malformed DoH answers and failures', async () => {
    const cases: Array<() => Promise<Response>> = [
      async () => jsonResponse({ Answer: [] }),
      async () => jsonResponse({ Status: 2 }),
      async () => jsonResponse({ Status: 0, Answer: 'nope' }),
      async () => jsonResponse({ Status: 0, Answer: [{ name: '_atproto.alice.bsky.social', type: 16, TTL: 300 }] }),
      async () => jsonResponse(dohTxt(['did=not-a-did'])),
      async () => jsonResponse(dohTxt([`did=${DID}`, `did=${OTHER_DID}`])),
      async () => jsonResponse({ Status: 0 }, { contentType: 'text/plain' }),
      async () => jsonResponse({ Status: 0 }, { status: 500 }),
      async () => new Response('not json', { status: 200, headers: { 'content-type': 'application/dns-json' } }),
    ];
    for (const doh of cases) {
      const { resolver } = makeResolver(async (url) => {
        if (url.includes('/.well-known/atproto-did')) return textResponse('', { status: 404 });
        return doh();
      });
      await expect(resolver.resolve('alice.bsky.social')).rejects.toBeInstanceOf(HandleResolutionError);
    }
  });

  it('returns null on NXDOMAIN or no matching record', async () => {
    for (const body of [{ Status: 3 }, { Status: 0, Answer: [] }, { Status: 0 }, { Status: 0, Answer: [{ name: 'x', type: 1, TTL: 1, data: '1.2.3.4' }] }, dohTxt(['v=spf1 -all'])]) {
      const { resolver } = makeResolver(async (url) => {
        if (url.includes('/.well-known/atproto-did')) return textResponse('', { status: 404 });
        return jsonResponse(body);
      });
      await expect(resolver.resolve('alice.bsky.social')).resolves.toBeNull();
    }
  });

  it('enforces response size limits for DoH', async () => {
    const large = 'x'.repeat(2_000);
    const { resolver } = makeResolver(
      async (url) => {
        if (url.includes('/.well-known/atproto-did')) return textResponse('', { status: 404 });
        return jsonResponse({ Status: 0, Answer: [{ name: 'x', type: 16, TTL: 1, data: large }] });
      },
      { maxDohBytes: 256 },
    );
    await expect(resolver.resolve('alice.bsky.social')).rejects.toBeInstanceOf(HandleResolutionError);
  });

  it('uses a configurable DoH endpoint', async () => {
    const endpoint = 'https://doh.example/dns-query';
    const { resolver, calls } = makeResolver(
      async (url) => {
        if (url.includes('/.well-known/atproto-did')) return textResponse('', { status: 404 });
        return jsonResponse(dohTxt([`did=${DID}`]));
      },
      { dohEndpoint: endpoint },
    );
    await resolver.resolve('alice.bsky.social');
    expect(calls[1]?.url.startsWith(`${endpoint}?`)).toBe(true);
    expect(() => createDeviceHandleResolver({ dohEndpoint: 'http://doh.example/dns-query' })).toThrow(
      TypeError,
    );
  });

  it('times out stalled requests and propagates caller aborts', async () => {
    const fetch: FetchLike = async (_input, init) =>
      await new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const error = new Error('Aborted');
          error.name = 'AbortError';
          reject(error);
        });
      });
    const resolver = new DeviceHandleResolverImpl({ fetch, timeoutMs: 20 });
    await expect(resolver.resolve('alice.bsky.social')).rejects.toBeInstanceOf(HandleResolutionError);

    const controller = new AbortController();
    const pending = resolver.resolve('alice.bsky.social', { signal: controller.signal });
    controller.abort(Object.assign(new Error('cancelled'), { name: 'AbortError' }));
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('caches positive and negative results with TTL and supports noCache', async () => {
    let now = 1_000_000;
    let wellKnownCalls = 0;
    const { resolver, calls } = makeResolver(
      async (url) => {
        if (url.includes('/.well-known/atproto-did')) {
          wellKnownCalls += 1;
          return textResponse(wellKnownCalls === 1 ? DID : '', { status: wellKnownCalls === 1 ? 200 : 404 });
        }
        return jsonResponse(dohTxt([`did=${DID}`]));
      },
      { now: () => now, cacheTtlMs: 1_000, negativeCacheTtlMs: 100 },
    );
    await expect(resolver.resolve('alice.bsky.social')).resolves.toBe(DID);
    expect(calls).toHaveLength(1);
    await expect(resolver.resolve('alice.bsky.social')).resolves.toBe(DID);
    expect(calls).toHaveLength(1);
    now += 1_001;
    await expect(resolver.resolve('alice.bsky.social')).resolves.toBe(DID);
    expect(calls).toHaveLength(3); // well-known miss + DoH hit
    await expect(resolver.resolve('alice.bsky.social', { noCache: true })).resolves.toBe(DID);
    expect(calls.length).toBeGreaterThan(3);
    resolver.clearCache();

    let nullNow = 5_000_000;
    let dohCalls = 0;
    const negative = makeResolver(
      async (url) => {
        if (url.includes('/.well-known/atproto-did')) return textResponse('', { status: 404 });
        dohCalls += 1;
        return jsonResponse({ Status: 3 });
      },
      { now: () => nullNow, cacheTtlMs: 1_000, negativeCacheTtlMs: 100 },
    );
    await expect(negative.resolver.resolve('alice.bsky.social')).resolves.toBeNull();
    expect(dohCalls).toBe(1);
    await expect(negative.resolver.resolve('alice.bsky.social')).resolves.toBeNull();
    expect(dohCalls).toBe(1);
    nullNow += 101;
    await expect(negative.resolver.resolve('alice.bsky.social')).resolves.toBeNull();
    expect(dohCalls).toBe(2);
  });
});

describe('browser fetch this-binding', () => {
  it('resolves via well-known without invoking fetch with the config object as this', async () => {
    const calls: FetchCall[] = [];
    const fetch = makeBrowserLikeFetch(async (url) => {
      calls.push({ url });
      if (url.startsWith('https://alice.bsky.social/.well-known/atproto-did')) {
        return textResponse(DID, { url });
      }
      throw new Error('should not fall back to DNS');
    });
    const resolver = new DeviceHandleResolverImpl({ fetch });
    await expect(resolver.resolve('alice.bsky.social')).resolves.toBe(DID);
    expect(calls.map((call) => call.url)).toEqual(['https://alice.bsky.social/.well-known/atproto-did']);
  });

  it('resolves via DoH fallback without invoking fetch with the config object as this', async () => {
    const calls: FetchCall[] = [];
    const fetch = makeBrowserLikeFetch(async (url) => {
      calls.push({ url });
      if (url.includes('/.well-known/atproto-did')) return textResponse('', { status: 404 });
      return jsonResponse(dohTxt([`\"did=${DID}\"`]));
    });
    const resolver = new DeviceHandleResolverImpl({ fetch });
    await expect(resolver.resolve('alice.bsky.social')).resolves.toBe(DID);
    expect(calls).toHaveLength(2);
  });
});

describe('privacy defaults', () => {
  it('defaults to DoH, not a Bluesky/chatmo XRPC resolver', () => {
    const endpoint = new URL(DEFAULT_DOH_ENDPOINT);
    expect(endpoint.protocol).toBe('https:');
    expect(endpoint.hostname).toBe('cloudflare-dns.com');
    expect(DEFAULT_DOH_ENDPOINT).not.toContain('bsky.app');
    expect(DEFAULT_DOH_ENDPOINT).not.toContain('chatmo');
  });
});
