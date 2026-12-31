import { Readable } from 'node:stream';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  httpsRequest: vi.fn(),
  dnsLookup: vi.fn(),
}));

vi.mock('node:https', () => ({ request: mocks.httpsRequest }));
vi.mock('node:dns/promises', () => ({ lookup: mocks.dnsLookup }));

const { sendPinnedHttpsRequest } = await import('./safe-outbound-fetch');

interface RequestOptions {
  protocol?: string;
  hostname?: string;
  port?: number;
  path?: string;
  method?: string;
  headers?: Record<string, string>;
  servername?: string;
  lookup?: (
    hostname: string,
    options: { all?: boolean } | undefined,
    callback: (error: unknown, address: unknown, family?: number) => void,
  ) => void;
  signal?: AbortSignal;
}

interface RequestState {
  options?: RequestOptions;
  callback?: (response: unknown) => void;
  errorListener?: (error: unknown) => void;
  endArg?: unknown;
  endCalls: number;
}

function installHttpsMock(): RequestState {
  const state: RequestState = { endCalls: 0 };
  mocks.httpsRequest.mockImplementation(
    (options: RequestOptions, callback: (response: unknown) => void) => {
      state.options = options;
      state.callback = callback;
      const request = {
        once(event: string, listener: (error: unknown) => void) {
          if (event === 'error') state.errorListener = listener;
          return request;
        },
        end(body?: unknown) {
          state.endCalls += 1;
          state.endArg = body;
          return request;
        },
      };
      return request;
    },
  );
  return state;
}

function fakeResponse(
  statusCode: number,
  statusMessage = 'OK',
  headers: Record<string, string | string[]> = { 'content-type': 'text/plain' },
) {
  const body = new Readable({ read() {} });
  return Object.assign(body, { statusCode, statusMessage, headers });
}

const addresses = [
  { address: '93.184.216.34', family: 4 as const },
  { address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 as const },
];

beforeEach(() => {
  mocks.httpsRequest.mockReset();
  mocks.dnsLookup.mockReset();
});

describe('sendPinnedHttpsRequest', () => {
  it('builds a pinned HTTPS request with fixed identity encoding and writes the body', async () => {
    const state = installHttpsMock();
    const response = fakeResponse(200, 'OK', {
      'content-type': 'application/json',
      'x-multi': ['a', 'b'],
    });
    const signal = new AbortController().signal;
    const url = new URL('https://pds.example/xrpc/test?b=2&a=1');
    const backing = new Uint8Array([0, 104, 101, 108, 108, 111, 0]);
    const body = backing.subarray(1, 6);

    const pending = sendPinnedHttpsRequest({
      url,
      host: 'pds.example',
      addresses,
      method: 'POST',
      headers: {
        accept: 'application/json',
        'accept-encoding': 'gzip',
        'Accept-Encoding': 'br',
        host: 'attacker.example',
        'x-custom': 'one',
      },
      body,
      signal,
    });
    state.callback!(response);
    const result = await pending;

    expect(mocks.httpsRequest).toHaveBeenCalledTimes(1);
    expect(state.options?.protocol).toBe('https:');
    expect(state.options?.hostname).toBe('pds.example');
    expect(state.options?.port).toBe(443);
    expect(state.options?.path).toBe('/xrpc/test?b=2&a=1');
    expect(state.options?.method).toBe('POST');
    expect(state.options?.servername).toBe('pds.example');
    expect(state.options?.signal).toBe(signal);
    expect(mocks.dnsLookup).not.toHaveBeenCalled();

    const headers = state.options?.headers ?? {};
    expect(headers['accept-encoding']).toBe('identity');
    expect(headers['Accept-Encoding']).toBeUndefined();
    expect(headers.host).toBe('pds.example');
    expect(headers.accept).toBe('application/json');
    expect(headers['x-custom']).toBe('one');
    expect(headers['content-length']).toBe('5');

    expect(Buffer.isBuffer(state.endArg)).toBe(true);
    expect((state.endArg as Buffer).toString('utf8')).toBe('hello');

    const lookup = state.options!.lookup!;
    const resolved = await new Promise<{ error: unknown; address: unknown; family?: number }>(
      (resolve) => {
        lookup('pds.example', { all: true }, (error, address, family) => {
          resolve({ error, address, family });
        });
      },
    );
    expect(resolved.error).toBeNull();
    expect(resolved.address).toEqual(addresses);
    expect(mocks.dnsLookup).not.toHaveBeenCalled();

    expect(result.status).toBe(200);
    expect(result.statusText).toBe('OK');
    expect(result.headers.get('content-type')).toBe('application/json');
    expect(result.headers.get('x-multi')).toBe('a, b');
    expect(result.body).toBe(response);
  });

  it('omits servername for IP literal hosts and sends no content-length without a body', async () => {
    const state = installHttpsMock();
    const url = new URL('https://93.184.216.34/status');
    const ipv4 = sendPinnedHttpsRequest({
      url,
      host: '93.184.216.34',
      addresses: [{ address: '93.184.216.34', family: 4 }],
      method: 'GET',
      headers: {},
    });
    state.callback!(fakeResponse(204, 'No Content', {}));
    await ipv4;
    expect(state.options?.servername).toBeUndefined();
    expect(state.options?.hostname).toBe('93.184.216.34');
    expect(state.options?.headers?.['content-length']).toBeUndefined();
    expect(state.endArg).toBeUndefined();

    const state6 = installHttpsMock();
    const ipv6 = sendPinnedHttpsRequest({
      url: new URL('https://[2606:2800:220:1:248:1893:25c8:1946]/status'),
      host: '2606:2800:220:1:248:1893:25c8:1946',
      addresses: [{ address: '2606:2800:220:1:248:1893:25c8:1946', family: 6 }],
      method: 'GET',
      headers: {},
    });
    state6.callback!(fakeResponse(200, 'OK', {}));
    await ipv6;
    expect(state6.options?.servername).toBeUndefined();
    expect(state6.options?.headers?.host).toBe('[2606:2800:220:1:248:1893:25c8:1946]');
  });

  it('rejects and destroys the response for an invalid HTTP status', async () => {
    const state = installHttpsMock();
    const response = fakeResponse(199, 'Unexpected');
    const destroy = vi.spyOn(response, 'destroy');
    const pending = sendPinnedHttpsRequest({
      url: new URL('https://pds.example/x'),
      host: 'pds.example',
      addresses,
      method: 'GET',
      headers: {},
    });
    const assertion = expect(pending).rejects.toThrow(/invalid outbound HTTP response/);
    state.callback!(response);
    await assertion;
    expect(destroy).toHaveBeenCalled();
  });

  it('rejects when the request emits an error', async () => {
    const state = installHttpsMock();
    const error = new Error('socket hang up');
    const pending = sendPinnedHttpsRequest({
      url: new URL('https://pds.example/x'),
      host: 'pds.example',
      addresses,
      method: 'GET',
      headers: {},
    });
    const assertion = expect(pending).rejects.toBe(error);
    expect(state.errorListener).toBeTypeOf('function');
    state.errorListener!(error);
    await assertion;
  });
});
