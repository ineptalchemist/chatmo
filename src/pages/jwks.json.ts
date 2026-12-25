// Public JWKS for the web confidential client at /jwks.json (no private key material).
// Covered by scripts/live-check.mjs and config.unit.test.ts.
import type { APIRoute } from 'astro';
import { oauthClient } from '../server/oauth';

export const GET: APIRoute = async () => {
  const client = await oauthClient();
  return new Response(JSON.stringify(client.jwks), {
    headers: { 'content-type': 'application/json' },
  });
};
