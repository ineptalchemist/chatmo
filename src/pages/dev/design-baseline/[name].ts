// Development only: serves allowlisted /dev/design baseline PNGs from
// e2e/__screenshots__ at request time (GET only, no production copies).
// Production answers 404 for /dev/* in src/middleware.ts before this route
// runs. Covered by design-manifest.unit.test.ts.
import type { APIRoute } from 'astro';
import { readDesignBaseline } from '../../../server/design-manifest';

function plain(status: number, body: string, extra: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', ...extra },
  });
}

export const GET: APIRoute = async ({ params }) => {
  const bytes = await readDesignBaseline(params.name ?? '');
  if (!bytes) return plain(404, 'not found');
  return new Response(bytes, {
    status: 200,
    headers: {
      'content-type': 'image/png',
      'content-length': String(bytes.byteLength),
      'cache-control': 'no-cache',
    },
  });
};

export const ALL: APIRoute = () => plain(405, 'method not allowed', { allow: 'GET' });
