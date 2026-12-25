// Development only: creates the community space for the signed-in account.
// Covered by dev-gate.unit.test.ts; dev routes 404 in production.
import type { APIRoute } from 'astro';
import { resolveViewer } from '../../server/space-view';

export const GET: APIRoute = async ({ cookies }) => {
  const session = await resolveViewer(cookies.get('sid')?.value);
  if (!session) return new Response('sign in first', { status: 401 });
  return Response.json({ space: await session.view.createCommunitySpace(session.did) });
};
