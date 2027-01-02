const IMMUTABLE = /^\/_astro\//;
function withAssetHeaders(response, pathname) {
  const headers = new Headers(response.headers);
  headers.set(
    'Cache-Control',
    IMMUTABLE.test(pathname)
      ? 'public, max-age=31536000, immutable'
      : 'public, max-age=3600',
  );
  const type = headers.get('Content-Type');
  if (type && type.startsWith('text/') && !/charset=/i.test(type)) {
    headers.set('Content-Type', `${type}; charset=utf-8`);
  }
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'same-origin');
  return headers;
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('method not allowed', {
        status: 405,
        headers: { allow: 'GET, HEAD' },
      });
    }
    const response = await env.ASSETS.fetch(request);
    if (!response.ok) {
      // Assets not yet uploaded for a newer build fall through to the origin
      // (same-zone subrequests from a Worker do not re-enter this Worker).
      return fetch(request);
    }
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: withAssetHeaders(response, url.pathname),
    });
  },
};

