import type { APIRoute } from 'astro';
import { createCommunitySpace } from '../../server/space';

// Development only: creates the community space for the signed-in account.
export const GET: APIRoute = async ({ cookies }) => {
  const did = cookies.get('did')?.value;
  if (!did) return new Response('sign in first', { status: 401 });
  return Response.json({ space: await createCommunitySpace(did) });
};
