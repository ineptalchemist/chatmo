// Development only: serves the allowlisted /dev/stories scene PNGs from the
// non-public fixtures/dev/story-scenes directory, GET only, with a no-cache
// dev header. Production answers 404 for /dev/* in src/middleware.ts before
// this route runs. Covered by dev-story-scenes.unit.test.ts and e2e/02-http.
import type { APIRoute } from 'astro';
import { readStoryScene } from '../../../server/dev-story-scenes';

function plain(status: number, body: string, extra: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', ...extra },
  });
}

export const GET: APIRoute = async ({ params }) => {
  const bytes = await readStoryScene(params.name ?? '');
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
