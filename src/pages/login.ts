// POST /login: validates the handle form, throttles attempts per IP/handle,
// sets the oauth_bind cookie and returns the OAuth authorize redirect; failures
// redirect with fixed markers or a plain 429.
// Covered by login.unit.test.ts, oauth-binding.unit.test.ts, request-limits.unit.test.ts and e2e/01-auth, 02-http.
import type { APIRoute } from 'astro';
import { clientIp } from '../server/client-ip';
import { loadConfig } from '../server/config';
import { consumeLoginAttempt } from '../server/login-rate-limit';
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

export const POST: APIRoute = async ({ request, cookies, clientAddress }) => {
  const form = await readFormDataWithLimit(request);
  if (!form) return payloadTooLarge();
  const handle = String(form.get('handle') ?? '').trim();
  if (!handle) return backToSignIn(SIGN_IN_PATHS.error('handle'));

  // The OAuth SDK treats a URL-like authorize() input as a service URL, so
  // reject absolute URL/scheme input (anything like https://attacker.example)
  // here; handles and DIDs remain valid identifiers.
  if (/^[a-z][a-z0-9+.-]*:/i.test(handle) && !/^did:/i.test(handle)) {
    return backToSignIn(SIGN_IN_PATHS.error('handle'));
  }

  // The local PDS/PLC fixture signs the same seeded accounts in repeatedly
  // across e2e specs; loadConfig rejects the fixture flag in production builds.
  const config = loadConfig();
  if (!(config.isDevelopment && config.devPlcUrl)) {
    const limit = consumeLoginAttempt({ ip: clientIp(request.headers, clientAddress), handle });
    if (!limit.allowed) {
      return new Response('Too many sign-in attempts. Try again later.', {
        status: 429,
        headers: {
          'content-type': 'text/plain; charset=utf-8',
          'cache-control': 'no-store',
          'retry-after': String(limit.retryAfterSeconds),
        },
      });
    }
  }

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
