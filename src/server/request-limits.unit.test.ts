import { describe, expect, it } from 'vitest';
import {
  ADAPTER_BODY_SIZE_LIMIT,
  MAX_MEDIA_BLOB_BYTES,
  SMALL_BODY_LIMIT,
  SMALL_BODY_PATHS,
  applyBodyLimit,
  declaredBodyTooLarge,
  isBodyTooLargeError,
  readFormDataWithLimit,
  rememberLimitedRequest,
  smallBodyLimitFor,
} from './request-limits';

function streamedBody(chunks: number[], headers: Record<string, string> = {}): Request {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const size of chunks) controller.enqueue(new Uint8Array(size));
      controller.close();
    },
  });
  return new Request('https://chatmo.test/login', {
    method: 'POST',
    headers,
    body,
    duplex: 'half',
  } as RequestInit);
}

describe('request body limits', () => {
  it('fits a 10 MiB image plus multipart overhead in the adapter limit', () => {
    expect(MAX_MEDIA_BLOB_BYTES).toBe(10 * 1024 * 1024);
    expect(ADAPTER_BODY_SIZE_LIMIT).toBeGreaterThan(MAX_MEDIA_BLOB_BYTES);
    expect(ADAPTER_BODY_SIZE_LIMIT - MAX_MEDIA_BLOB_BYTES).toBeGreaterThanOrEqual(1024 * 1024);
    expect(ADAPTER_BODY_SIZE_LIMIT).toBeLessThanOrEqual(16 * 1024 * 1024);
  });

  it('caps only the small form routes (and their subpaths) at 64 KiB', () => {
    expect(SMALL_BODY_LIMIT).toBe(64 * 1024);
    expect(SMALL_BODY_PATHS).toEqual(['/login', '/logout', '/profile', '/settings', '/messages']);
    for (const path of SMALL_BODY_PATHS) {
      expect(smallBodyLimitFor(path)).toBe(SMALL_BODY_LIMIT);
      expect(smallBodyLimitFor(`${path}/`)).toBe(SMALL_BODY_LIMIT);
    }
    // D39 thread forms live under /messages/<peer>: the prefix keeps the cap.
    expect(smallBodyLimitFor('/profile/home')).toBeNull();
    expect(smallBodyLimitFor('/messages/did:plc:x')).toBe(SMALL_BODY_LIMIT);
    expect(smallBodyLimitFor('/messages/did:plc:x/')).toBe(SMALL_BODY_LIMIT);
    expect(smallBodyLimitFor('/stories')).toBeNull();
    expect(smallBodyLimitFor('/friends')).toBeNull();
    expect(smallBodyLimitFor('/media/did:plc:x/bafk')).toBeNull();
    expect(smallBodyLimitFor('/login-other')).toBeNull();
    expect(smallBodyLimitFor('/messages-other')).toBeNull();
  });

  it('keeps a body under the limit readable downstream', async () => {
    const original = new Request('https://chatmo.test/login', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'handle=alice.test',
    });
    const limited = await applyBodyLimit(original, SMALL_BODY_LIMIT);
    expect(limited).not.toBeNull();
    expect(await limited!.text()).toBe('handle=alice.test');
    expect(limited!.method).toBe('POST');
    expect(limited!.headers.get('content-type')).toBe('application/x-www-form-urlencoded');
  });

  it('rejects an oversized Content-Length and an oversized stream without Content-Length', async () => {
    const declared = new Request('https://chatmo.test/login', {
      method: 'POST',
      headers: { 'content-length': String(SMALL_BODY_LIMIT + 1) },
      body: new Uint8Array(1),
    });
    expect(await applyBodyLimit(declared, SMALL_BODY_LIMIT)).toBeNull();

    const chunked = streamedBody([40 * 1024, 40 * 1024]);
    expect(chunked.headers.get('content-length')).toBeNull();
    expect(await applyBodyLimit(chunked, SMALL_BODY_LIMIT)).toBeNull();

    // A lying Content-Length cannot bypass the streamed check either.
    const lying = streamedBody([40 * 1024, 40 * 1024], { 'content-length': '10' });
    expect(await applyBodyLimit(lying, SMALL_BODY_LIMIT)).toBeNull();
  });

  it('accepts a streamed body without Content-Length when it fits', async () => {
    const chunked = streamedBody([1024, 2048]);
    const limited = await applyBodyLimit(chunked, SMALL_BODY_LIMIT);
    expect(limited).not.toBeNull();
    expect((await limited!.arrayBuffer()).byteLength).toBe(3072);
  });

  it('reads a chunked form without Content-Length through the capped helper', async () => {
    const encoded = 'handle=alice.test';
    const bytes = new TextEncoder().encode(encoded);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, 8));
        controller.enqueue(bytes.slice(8));
        controller.close();
      },
    });
    const request = new Request('https://chatmo.test/profile', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
      duplex: 'half',
    } as RequestInit);
    expect(request.headers.get('content-length')).toBeNull();
    expect(declaredBodyTooLarge(request, SMALL_BODY_LIMIT)).toBe(false);
    const form = await readFormDataWithLimit(request);
    expect(form?.get('handle')).toBe('alice.test');

    // A body buffered by middleware is parsed without touching the original
    // (already-consumed) stream again.
    const bufferedOriginal = new Request('https://chatmo.test/profile', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'intent=invite',
    });
    const bufferedLimited = await applyBodyLimit(bufferedOriginal, SMALL_BODY_LIMIT);
    expect(bufferedLimited).not.toBeNull();
    rememberLimitedRequest(bufferedOriginal, bufferedLimited!);
    const rememberedForm = await readFormDataWithLimit(bufferedOriginal);
    expect(rememberedForm?.get('intent')).toBe('invite');

    const tooBig = new Request('https://chatmo.test/profile', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(SMALL_BODY_LIMIT + 1));
          controller.close();
        },
      }),
      duplex: 'half',
    } as RequestInit);
    expect(await readFormDataWithLimit(tooBig)).toBeNull();
  });

  it('recognises the adapter body size limit error', () => {
    expect(isBodyTooLargeError(new Error('Body size limit exceeded: received more than 1 bytes'))).toBe(true);
    const named = new Error('too big');
    named.name = 'BodySizeLimitError';
    expect(isBodyTooLargeError(named)).toBe(true);
    expect(isBodyTooLargeError(new Error('wrapped', { cause: named }))).toBe(true);
    expect(isBodyTooLargeError(new Error('something else'))).toBe(false);
    expect(isBodyTooLargeError(null)).toBe(false);
  });
});
