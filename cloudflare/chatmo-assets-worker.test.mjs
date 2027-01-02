// chatmo-assets Worker: asset headers, methods and origin fallback.
import assert from 'node:assert/strict';
import test from 'node:test';

import worker from './chatmo-assets-worker.mjs';

function assetResponse(body = 'ok', type = 'text/plain', status = 200) {
  return new Response(body, {
    status,
    headers: type ? { 'Content-Type': type } : {},
  });
}

test('GET hashed /_astro assets get immutable caching, charset and security headers', async () => {
  const request = new Request('https://chatmo.space/_astro/app.js?v=1');
  const env = {
    ASSETS: {
      fetch: async (received) => {
        assert.equal(received, request);
        return assetResponse('console.log(1)', 'text/javascript');
      },
    },
  };
  const response = await worker.fetch(request, env);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'console.log(1)');
  assert.equal(response.headers.get('Cache-Control'), 'public, max-age=31536000, immutable');
  assert.equal(response.headers.get('Content-Type'), 'text/javascript; charset=utf-8');
  assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(response.headers.get('Referrer-Policy'), 'same-origin');
});

test('GET unhashed assets cache for one hour and keep binary content types unchanged', async () => {
  const request = new Request('https://chatmo.space/fonts/site.woff2');
  const env = {
    ASSETS: { fetch: async () => assetResponse('[font]', 'font/woff2') },
  };
  const response = await worker.fetch(request, env);
  assert.equal(response.headers.get('Cache-Control'), 'public, max-age=3600');
  assert.equal(response.headers.get('Content-Type'), 'font/woff2');
  assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(response.headers.get('Referrer-Policy'), 'same-origin');
});

test('text types keep an existing charset and JSON is not treated as text', async () => {
  const existingCharset = new Request('https://chatmo.space/fonts/licence.txt');
  const response = await worker.fetch(existingCharset, {
    ASSETS: { fetch: async () => assetResponse('licence', 'text/plain; charset=iso-8859-1') },
  });
  assert.equal(response.headers.get('Content-Type'), 'text/plain; charset=iso-8859-1');

  const jsonRequest = new Request('https://chatmo.space/icons/meta.json');
  const jsonResponse = await worker.fetch(jsonRequest, {
    ASSETS: { fetch: async () => assetResponse('{}', 'application/json') },
  });
  assert.equal(jsonResponse.headers.get('Content-Type'), 'application/json');
  assert.equal(jsonResponse.headers.get('Cache-Control'), 'public, max-age=3600');
});

test('HEAD requests are served through ASSETS.fetch', async () => {
  const request = new Request('https://chatmo.space/og.png', { method: 'HEAD' });
  let seenMethod = null;
  const response = await worker.fetch(request, {
    ASSETS: {
      fetch: async (received) => {
        seenMethod = received.method;
        return new Response(null, { status: 200, headers: { 'Content-Type': 'image/png' } });
      },
    },
  });
  assert.equal(seenMethod, 'HEAD');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), 'image/png');
  assert.equal(response.headers.get('Cache-Control'), 'public, max-age=3600');
  assert.equal(await response.text(), '');
});

test('non-GET/HEAD methods get 405 without touching assets or origin', async () => {
  const originalFetch = globalThis.fetch;
  let fallbackCalled = false;
  globalThis.fetch = async () => {
    fallbackCalled = true;
    throw new Error('origin must not be called');
  };
  try {
    for (const method of ['POST', 'PUT', 'DELETE']) {
      let assetCalled = false;
      const request = new Request('https://chatmo.space/_astro/app.js', { method });
      const response = await worker.fetch(request, {
        ASSETS: {
          fetch: async () => {
            assetCalled = true;
            return assetResponse();
          },
        },
      });
      assert.equal(response.status, 405, method);
      assert.equal(response.headers.get('Allow'), 'GET, HEAD');
      assert.equal(await response.text(), 'method not allowed');
      assert.equal(assetCalled, false);
      assert.equal(fallbackCalled, false);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('missing or non-OK assets fall back to origin without looping through the Worker', async () => {
  const originalFetch = globalThis.fetch;
  try {
    for (const status of [404, 500]) {
      const request = new Request('https://chatmo.space/_astro/new-hash.js');
      const originResponse = new Response('from origin', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      });
      let fallbackRequest = null;
      globalThis.fetch = async (received) => {
        fallbackRequest = received;
        return originResponse;
      };
      const response = await worker.fetch(request, {
        ASSETS: { fetch: async () => assetResponse('missing', 'text/plain', status) },
      });
      assert.equal(fallbackRequest, request);
      assert.equal(response, originResponse);
      assert.equal(await response.text(), 'from origin');
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});
