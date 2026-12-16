import type { APIRoute } from 'astro';
import { oauthClient } from '../server/oauth';

export const GET: APIRoute = async () => {
  const client = await oauthClient();
  return new Response(JSON.stringify(client.clientMetadata, null, 2), {
    headers: { 'content-type': 'application/json' },
  });
};
