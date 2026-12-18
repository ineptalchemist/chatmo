import type { APIRoute } from 'astro';
import { resolveViewer } from '../../server/space-view';

// Development only: creates the community space for the signed-in account.
export const GET: APIRoute = async ({ cookies }) => {
  const session = await resolveViewer(cookies.get('did')?.value);
  if (!session) return new Response('sign in first', { status: 401 });
  return Response.json({ space: await session.view.createCommunitySpace(session.did) });
};
