// Response security headers (#64), applied in middleware to every app
// response. The media route's stricter CSP and caching are preserved: an
// existing CSP gets frame-ancestors appended (or normalised to 'none') and an
// existing Cache-Control is never overwritten.
export const FRAME_ANCESTORS = "frame-ancestors 'none'";
export const REFERRER_POLICY = 'same-origin';
export const HTML_CACHE_CONTROL = 'private, no-store';

function withFrameAncestors(existing: string): string {
  if (/frame-ancestors\b/i.test(existing)) {
    return existing.replace(/frame-ancestors\s+[^;]*/i, FRAME_ANCESTORS);
  }
  return `${existing}; ${FRAME_ANCESTORS}`;
}

export function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  const existingCsp = headers.get('Content-Security-Policy');
  headers.set('Content-Security-Policy', existingCsp ? withFrameAncestors(existingCsp) : FRAME_ANCESTORS);
  headers.set('X-Frame-Options', 'DENY');
  headers.set('X-Content-Type-Options', 'nosniff');
  if (headers.get('Referrer-Policy') !== 'no-referrer') {
    headers.set('Referrer-Policy', REFERRER_POLICY);
  }

  const contentType = (headers.get('content-type') ?? '').toLowerCase();
  if (contentType.startsWith('text/html')) {
    headers.set('Cache-Control', HTML_CACHE_CONTROL);
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
