// Public OAuth client metadata for the web confidential client at /client-metadata.json.
// Covered by config.unit.test.ts and scripts/live-check.mjs.
import type { APIRoute } from 'astro';
import { oauthClient } from '../server/oauth';

export const GET: APIRoute = async () => {
  const client = await oauthClient();
  return new Response(JSON.stringify(client.clientMetadata, null, 2), {
    headers: { 'content-type': 'application/json' },
  });
};
