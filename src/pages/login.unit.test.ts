import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './login';
import { resetLoginRateLimiterForTests } from '../server/login-rate-limit';
import { oauthClient } from '../server/oauth';

vi.mock('../server/oauth', () => ({ oauthClient: vi.fn() }));
const mockedOAuthClient = vi.mocked(oauthClient);

interface LoginOptions {
  clientAddress?: string;
  cfConnectingIp?: string;
}

function loginContext(
  handle: string | null,
  options: LoginOptions = {},
  requestUrl = 'http://localhost:8080/login',
) {
  const body = new URLSearchParams();
  if (handle !== null) body.set('handle', handle);
  const headers: Record<string, string> = {
    'content-type': 'application/x-www-form-urlencoded',
  };
  if (options.cfConnectingIp) headers['cf-connecting-ip'] = options.cfConnectingIp;
  const request = new Request(requestUrl, { method: 'POST', headers, body });
  const cookies = { set: vi.fn(), delete: vi.fn(), get: vi.fn() };
  return { request, cookies, clientAddress: options.clientAddress };
}

async function callLogin(
  handle: string | null,
  options: LoginOptions = {},
): Promise<Response> {
  const context = loginContext(handle, options);
  return (POST as (ctx: unknown) => Promise<Response>)(context);
}

beforeEach(() => {
  resetLoginRateLimiterForTests();
});

describe('POST /login error redirects (#72)', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.stubEnv('CHATMO_ORIGIN', 'https://chatmo.example');
    vi.stubEnv('CHATMO_DEV_PLC_URL', '');
    mockedOAuthClient.mockReset();
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    errorSpy.mockRestore();
  });

  it('redirects an empty handle to the configured origin, not request.url', async () => {
    const response = await callLogin('');
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('https://chatmo.example/?error=handle');
    expect(response.headers.get('location')).not.toContain('localhost');
    expect(mockedOAuthClient).not.toHaveBeenCalled();
  });

  it('redirects an authorize/resolution failure to the configured origin', async () => {
    mockedOAuthClient.mockResolvedValue({
      authorize: vi.fn().mockRejectedValue(new Error('could not resolve that handle')),
    } as never);

    const response = await callLogin('not-a-handle');
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe('https://chatmo.example/?error=handle-not-found');
    expect(response.headers.get('location')).not.toContain('localhost');
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });
});

describe('POST /login rate limit', () => {
  let authorize: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.stubEnv('CHATMO_ORIGIN', 'https://chatmo.example');
    vi.stubEnv('CHATMO_DEV_PLC_URL', '');
    mockedOAuthClient.mockReset();
    authorize = vi.fn(async () => new URL('https://pds.example/authorize'));
    mockedOAuthClient.mockResolvedValue({ authorize } as never);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('blocks the 11th attempt on one normalized handle even across IPs', async () => {
    for (let i = 0; i < 10; i += 1) {
      const response = await callLogin(i % 2 === 0 ? 'Alice.Test' : ' alice.test ', {
        cfConnectingIp: `203.0.113.${i + 1}`,
      });
      expect(response.status).toBe(302);
    }
    const blocked = await callLogin('ALICE.TEST', { cfConnectingIp: '203.0.113.99' });
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(blocked.headers.get('cache-control')).toBe('no-store');
    expect(blocked.headers.get('retry-after')).toMatch(/^\d+$/);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(await blocked.text()).toBe('Too many sign-in attempts. Try again later.');
    expect(authorize).toHaveBeenCalledTimes(10);
  });

  it('blocks the 21st attempt from one IP across different handles', async () => {
    const options = { clientAddress: '198.51.100.20' };
    for (let i = 0; i < 20; i += 1) {
      const response = await callLogin(`person${i}.test`, options);
      expect(response.status).toBe(302);
    }
    const blocked = await callLogin('person-new.test', options);
    expect(blocked.status).toBe(429);
    expect(authorize).toHaveBeenCalledTimes(20);

    // A different client address is not affected by the first IP's bucket.
    const elsewhere = await callLogin('person-new.test', { clientAddress: '198.51.100.21' });
    expect(elsewhere.status).toBe(302);
  });

  it('allows attempts again after the window and keeps empty handles free', async () => {
    let now = 1_800_000_000_000;
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      const options = { clientAddress: '198.51.100.30' };
      for (let i = 0; i < 10; i += 1) {
        expect((await callLogin('window.test', options)).status).toBe(302);
      }
      expect((await callLogin('window.test', options)).status).toBe(429);

      now += 10 * 60 * 1000;
      expect((await callLogin('window.test', options)).status).toBe(302);

      // Empty handles never consume an IP or handle bucket.
      for (let i = 0; i < 12; i += 1) {
        expect((await callLogin('', { clientAddress: '198.51.100.31' })).status).toBe(303);
      }
      expect((await callLogin('fresh.test', { clientAddress: '198.51.100.31' })).status).toBe(302);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('still applies the handle bucket when no client IP is available', async () => {
    for (let i = 0; i < 10; i += 1) {
      expect((await callLogin('no-ip.test')).status).toBe(302);
    }
    expect((await callLogin('no-ip.test')).status).toBe(429);
  });

  it('skips the app throttle only for the local PDS fixture (e2e)', async () => {
    vi.stubEnv('CHATMO_DEV_PLC_URL', 'http://127.0.0.1:2582');
    for (let i = 0; i < 12; i += 1) {
      expect((await callLogin('alice.test', { clientAddress: '198.51.100.60' })).status).toBe(302);
    }
    expect(authorize).toHaveBeenCalledTimes(12);
  });
});

describe('POST /login identifier restriction', () => {
  let authorize: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.stubEnv('CHATMO_ORIGIN', 'https://chatmo.example');
    vi.stubEnv('CHATMO_DEV_PLC_URL', '');
    mockedOAuthClient.mockReset();
    authorize = vi.fn(async () => new URL('https://pds.example/authorize'));
    mockedOAuthClient.mockResolvedValue({ authorize } as never);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('rejects absolute URL and other scheme input before authorize or client loading', async () => {
    for (const input of [
      'https://attacker.example',
      'http://attacker.example/path',
      'HTTPS://attacker.example',
      'ftp://attacker.example',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'data:text/plain,hi',
      'at://attacker.example/x',
    ]) {
      const response = await callLogin(input);
      expect(response.status, input).toBe(303);
      expect(response.headers.get('location'), input).toBe(
        'https://chatmo.example/?error=handle',
      );
    }
    expect(mockedOAuthClient).not.toHaveBeenCalled();
    expect(authorize).not.toHaveBeenCalled();
  });

  it('still accepts handles and DIDs', async () => {
    const handleResponse = await callLogin('alice.test');
    expect(handleResponse.status).toBe(302);
    expect(authorize).toHaveBeenCalledWith('alice.test', expect.any(Object));

    const didResponse = await callLogin('did:plc:abcdefghijklmnopqrstuvwx');
    expect(didResponse.status).toBe(302);
    expect(authorize).toHaveBeenCalledWith(
      'did:plc:abcdefghijklmnopqrstuvwx',
      expect.any(Object),
    );
  });
});
