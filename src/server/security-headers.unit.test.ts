import { describe, expect, it } from 'vitest';
import {
  FRAME_ANCESTORS,
  HTML_CACHE_CONTROL,
  REFERRER_POLICY,
  withSecurityHeaders,
} from './security-headers';

function expectBaselineHeaders(headers: Headers, expectedCsp: string) {
  expect(headers.get('Content-Security-Policy')).toBe(expectedCsp);
  expect(headers.get('X-Frame-Options')).toBe('DENY');
  expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
  expect(headers.get('Referrer-Policy')).toBe(REFERRER_POLICY);
}

describe('security response headers', () => {
  it('adds frame-ancestors, frame denial, nosniff and referrer policy to HTML and sets no-store', () => {
    const response = new Response('<h1>hi</h1>', {
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
    const secured = withSecurityHeaders(response);
    expectBaselineHeaders(secured.headers, FRAME_ANCESTORS);
    expect(secured.headers.get('Content-Security-Policy')).toBe("frame-ancestors 'none'");
    expect(secured.headers.get('Cache-Control')).toBe(HTML_CACHE_CONTROL);
    expect(HTML_CACHE_CONTROL).toBe('private, no-store');
  });

  it('adds the baseline headers to non-HTML responses without forcing no-store caching', () => {
    const json = withSecurityHeaders(
      new Response('{}', { headers: { 'content-type': 'application/json' } }),
    );
    expectBaselineHeaders(json.headers, FRAME_ANCESTORS);
    expect(json.headers.get('Cache-Control')).toBeNull();

    const plain = withSecurityHeaders(
      new Response('payload too large', {
        status: 413,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      }),
    );
    expectBaselineHeaders(plain.headers, FRAME_ANCESTORS);
    expect(plain.headers.get('Cache-Control')).toBeNull();
  });

  it('covers immutable redirect responses and keeps multiple Set-Cookie headers', () => {
    const redirect = Response.redirect('https://chatmo.test/stories', 302);
    const secured = withSecurityHeaders(redirect);
    expect(secured.status).toBe(302);
    expectBaselineHeaders(secured.headers, FRAME_ANCESTORS);

    const withCookies = new Response('ok', {
      headers: [
        ['content-type', 'text/html'],
        ['set-cookie', 'sid=abc; Path=/; HttpOnly'],
        ['set-cookie', 'oauth_bind=; Path=/; Max-Age=0'],
      ],
    });
    const cookies = withSecurityHeaders(withCookies).headers.getSetCookie();
    expect(cookies).toEqual(['sid=abc; Path=/; HttpOnly', 'oauth_bind=; Path=/; Max-Age=0']);
  });

  it("keeps the media route's stricter CSP and Cache-Control", () => {
    const media = new Response(new Uint8Array([1, 2, 3]), {
      headers: {
        'content-type': 'image/png',
        'Cache-Control': 'private, no-cache',
        'Content-Security-Policy': "default-src 'none'",
        'X-Content-Type-Options': 'nosniff',
      },
    });
    const secured = withSecurityHeaders(media);
    expectBaselineHeaders(secured.headers, "default-src 'none'; frame-ancestors 'none'");
    expect(secured.headers.get('Cache-Control')).toBe('private, no-cache');
  });

  it('preserves a no-referrer policy for capability-link pages', () => {
    const secured = withSecurityHeaders(
      new Response('<h1>invite</h1>', {
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'Referrer-Policy': 'no-referrer',
        },
      }),
    );
    expect(secured.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(secured.headers.get('Cache-Control')).toBe(HTML_CACHE_CONTROL);
  });

  it('keeps a public immutable asset Cache-Control on non-HTML responses', () => {
    const secured = withSecurityHeaders(
      new Response(new Uint8Array([1, 2, 3]), {
        headers: {
          'content-type': 'font/woff2',
          'Cache-Control': 'public, max-age=31536000, immutable',
        },
      }),
    );
    expectBaselineHeaders(secured.headers, FRAME_ANCESTORS);
    expect(secured.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
  });

  it('normalises an existing frame-ancestors directive to none', () => {
    const secured = withSecurityHeaders(
      new Response('ok', {
        headers: {
          'content-type': 'text/html',
          'Content-Security-Policy': "default-src 'self'; frame-ancestors 'self'",
        },
      }),
    );
    expect(secured.headers.get('Content-Security-Policy')).toBe(
      "default-src 'self'; frame-ancestors 'none'",
    );
  });
});
