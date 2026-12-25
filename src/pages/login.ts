// POST /login: validates the handle form, sets the oauth_bind cookie and returns the OAuth authorize redirect; failures redirect with fixed markers.
// Covered by login.unit.test.ts, oauth-binding.unit.test.ts, request-limits.unit.test.ts and e2e/01-auth, 02-http.
import type { APIRoute } from 'astro';
import { loadConfig } from '../server/config';
import { oauthClient } from '../server/oauth';
import {
  OAUTH_BIND_COOKIE,
  createOAuthBindToken,
  hashOAuthBindToken,
  oauthBindCookieOptions,
} from '../server/oauth-binding';
import { SIGN_IN_PATHS } from '../server/sign-in-messages';
import { readFormDataWithLimit } from '../server/request-limits';
import { logAuthFailure } from '../server/auth-errors';

function backToSignIn(path: string, status = 303): Response {
  return Response.redirect(loadConfig().origin + path, status);
}

function payloadTooLarge(): Response {
  return new Response('payload too large', {
    status: 413,
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
}

export const POST: APIRoute = async ({ request, cookies }) => {
  const form = await readFormDataWithLimit(request);
  if (!form) return payloadTooLarge();
  const handle = String(form.get('handle') ?? '').trim();
  if (!handle) return backToSignIn(SIGN_IN_PATHS.error('handle'));

  let client: Awaited<ReturnType<typeof oauthClient>>;
  try {
    client = await oauthClient();
  } catch {
    // Client configuration/startup failure: generic sign-in message.
    return backToSignIn(SIGN_IN_PATHS.error('signin'));
  }

  // Bind the pending OAuth state to this browser: the cookie holds the random
  // token and the state row stores only its hash.
  const bindToken = createOAuthBindToken();
  try {
    const url = await client.authorize(handle, { state: hashOAuthBindToken(bindToken) });
    cookies.set(OAUTH_BIND_COOKIE, bindToken, oauthBindCookieOptions(loadConfig().origin));
    return Response.redirect(url.toString(), 302);
  } catch (error) {
    logAuthFailure('login-authorize', error);
    // Unknown handle or a resolution/authorize failure: land back on `/`
    // with a fixed friendly message, never the exception text.
    return backToSignIn(SIGN_IN_PATHS.error('handle-not-found'));
  }
};
