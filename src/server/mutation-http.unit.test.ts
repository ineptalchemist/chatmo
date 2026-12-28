import { describe, expect, it, vi } from 'vitest';
import { SMALL_BODY_LIMIT } from './request-limits';
import { onRequest } from '../middleware';
import {
  isEnhancedMutationRequest,
  isSameOrigin,
  mutationErrorJson,
  mutationErrorStatus,
  mutationJson,
} from './mutation-http';

const URL = 'https://chatmo.test/messages/did:plc:peer';

function request(headers: Record<string, string> = {}): Request {
  return new Request(URL, { method: 'POST', headers });
}

describe('D44 mutation HTTP negotiation', () => {
  it('returns private no-store JSON for enhanced requests rejected by the small-body middleware cap', async () => {
    const request = new Request('https://chatmo.test/messages/did:plc:peer', {
      method: 'POST',
      headers: { accept: 'application/json', 'x-chatmo-mutation': '1', 'content-length': String(SMALL_BODY_LIMIT + 1) },
      body: new Uint8Array(1),
    });
    const next = vi.fn(async () => new Response('should not run'));
    const response = await onRequest({ request, url: new globalThis.URL(request.url), locals: {} } as never, next);
    if (!response) throw new Error('middleware returned no response');
    expect(response.status).toBe(413);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toEqual({ error: 'PayloadTooLarge', message: 'request body too large' });
    expect(next).not.toHaveBeenCalled();
  });
  it('accepts same-origin and browser none requests only', () => {
    expect(isSameOrigin(request())).toBe(true);
    expect(isSameOrigin(request({ 'sec-fetch-site': 'same-origin' }))).toBe(true);
    expect(isSameOrigin(request({ 'sec-fetch-site': 'none' }))).toBe(true);
    expect(isSameOrigin(request({ origin: 'https://chatmo.test' }))).toBe(true);
    expect(isSameOrigin(request({ origin: 'https://other.test' }))).toBe(false);
    expect(isSameOrigin(request({ origin: 'not a url' }))).toBe(false);
    expect(isSameOrigin(request({ 'sec-fetch-site': 'cross-site' }))).toBe(false);
    expect(isSameOrigin(request({ 'sec-fetch-site': 'same-site' }))).toBe(false);
    expect(
      isSameOrigin(
        new Request('http://127.0.0.1:8080/messages/did:plc:peer', {
          method: 'POST',
          headers: { origin: 'https://chatmo.space', 'sec-fetch-site': 'same-origin' },
        }),
        'https://chatmo.space',
      ),
    ).toBe(true);
    expect(
      isSameOrigin(
        new Request('http://127.0.0.1:8080/messages/did:plc:peer', {
          method: 'POST',
          headers: { origin: 'https://evil.example', 'sec-fetch-site': 'same-origin' },
        }),
        'https://chatmo.space',
      ),
    ).toBe(false);
  });

  it('requires both JSON accept negotiation and the mutation header', () => {
    expect(isEnhancedMutationRequest(request())).toBe(false);
    expect(isEnhancedMutationRequest(request({ accept: 'application/json' }))).toBe(false);
    expect(isEnhancedMutationRequest(request({ 'x-chatmo-mutation': '1' }))).toBe(false);
    expect(
      isEnhancedMutationRequest(
        request({ accept: 'text/html', 'x-chatmo-mutation': '1' }),
      ),
    ).toBe(false);
    expect(
      isEnhancedMutationRequest(
        request({
          accept: 'text/html, application/json; charset=utf-8',
          'x-chatmo-mutation': '1',
        }),
      ),
    ).toBe(true);
    expect(
      isEnhancedMutationRequest(
        request({ accept: 'application/json', 'x-chatmo-mutation': 'true' }),
      ),
    ).toBe(false);
  });

  it('returns JSON with private no-store caching and preserves extra headers', async () => {
    const response = mutationJson(201, { ok: true }, { location: '/messages' });
    expect(response.status).toBe(201);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('location')).toBe('/messages');
    expect(await response.json()).toEqual({ ok: true });
  });
});

describe('D44 fixed mutation errors', () => {
  const cases: Array<[number, string, string, unknown]> = [
    [400, 'InvalidRequest', 'invalid request', { name: 'LexValidationError' }],
    [400, 'InvalidRequest', 'invalid request', { error: 'InvalidRequest' }],
    [401, 'Unauthorized', 'sign in required', new Error('sign-in session unavailable')],
    [403, 'Forbidden', 'request not allowed', new Error('not a mutual')],
    [404, 'NotFound', 'resource not found', { error: 'RecordNotFound' }],
    [409, 'Conflict', 'submission id already used', { name: 'MutationConflictError' }],
    [410, 'Gone', 'resource has expired', new Error('story has expired')],
    [413, 'PayloadTooLarge', 'request body too large', { name: 'PayloadTooLargeError' }],
    [503, 'ServiceUnavailable', 'service unavailable', { name: 'ServiceUnavailable' }],
    [500, 'InternalError', 'request failed', new Error('secret upstream detail')],
  ];

  it.each(cases)('returns exact safe JSON for status %s', async (status, error, message, input) => {
    expect(mutationErrorStatus(input)).toBe(status);
    const response = mutationErrorJson(input);
    expect(response.status).toBe(status);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toEqual({ error, message });
  });

  it('prefers recognized numeric statuses and hides all fallback detail', async () => {
    expect(mutationErrorStatus({ status: 403, message: 'password=secret' })).toBe(403);
    expect(mutationErrorStatus(null)).toBe(500);
    expect(mutationErrorStatus('not an object')).toBe(500);
    expect(await mutationErrorJson(new Error('internal token secret')).json()).toEqual({
      error: 'InternalError',
      message: 'request failed',
    });
  });
});
