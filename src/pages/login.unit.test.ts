import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './login';
import { oauthClient } from '../server/oauth';

vi.mock('../server/oauth', () => ({ oauthClient: vi.fn() }));
const mockedOAuthClient = vi.mocked(oauthClient);

function loginContext(handle: string | null, requestUrl = 'http://localhost:8080/login') {
  const body = new URLSearchParams();
  if (handle !== null) body.set('handle', handle);
  const request = new Request(requestUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
  });
  const cookies = { set: vi.fn(), delete: vi.fn(), get: vi.fn() };
  return { request, cookies };
}

async function callLogin(handle: string | null): Promise<Response> {
  const context = loginContext(handle);
  return (POST as (ctx: unknown) => Promise<Response>)(context);
}

describe('POST /login error redirects (#72)', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.stubEnv('CHATMO_ORIGIN', 'https://chatmo.example');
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
