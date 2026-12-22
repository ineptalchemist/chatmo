import type { APIRoute } from 'astro';
import { oauthClient } from '../server/oauth';
import { SIGN_IN_PATHS } from '../server/sign-in-messages';

function backToSignIn(request: Request, path: string, status = 303): Response {
  return Response.redirect(new URL(path, request.url).toString(), status);
}

export const POST: APIRoute = async ({ request }) => {
  const form = await request.formData();
  const handle = String(form.get('handle') ?? '').trim();
  if (!handle) return backToSignIn(request, SIGN_IN_PATHS.error('handle'));

  let client: Awaited<ReturnType<typeof oauthClient>>;
  try {
    client = await oauthClient();
  } catch {
    // Client configuration/startup failure: generic sign-in message.
    return backToSignIn(request, SIGN_IN_PATHS.error('signin'));
  }

  try {
    const url = await client.authorize(handle);
    return Response.redirect(url.toString(), 302);
  } catch {
    // Unknown handle or a resolution/authorize failure: land back on `/`
    // with a fixed friendly message, never the exception text.
    return backToSignIn(request, SIGN_IN_PATHS.error('handle-not-found'));
  }
};
