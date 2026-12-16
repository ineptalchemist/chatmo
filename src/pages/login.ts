import type { APIRoute } from 'astro';
import { oauthClient } from '../server/oauth';

export const POST: APIRoute = async ({ request }) => {
  const form = await request.formData();
  const handle = String(form.get('handle') ?? '').trim();
  if (!handle) return new Response('handle required', { status: 400 });
  const client = await oauthClient();
  const url = await client.authorize(handle);
  return Response.redirect(url.toString(), 302);
};
