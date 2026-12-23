import { defineMiddleware } from 'astro:middleware';
import {
  applyBodyLimit,
  declaredBodyTooLarge,
  rememberLimitedRequest,
  smallBodyLimitFor,
} from './server/request-limits';

function payloadTooLarge(): Response {
  return new Response('payload too large', {
    status: 413,
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
}

// Every /dev/* route is a development affordance (gallery, create-space).
// `import.meta.env.DEV` is a build-time constant: true under `astro dev`,
// false in a production build, so production returns 404 for the whole tree.
export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = context.url;
  if ((pathname === '/dev' || pathname.startsWith('/dev/')) && !import.meta.env.DEV) {
    return new Response('Not found', {
      status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  }

  const bodyLimit = smallBodyLimitFor(pathname);
  if (bodyLimit !== null) {
    // The middleware enforces the cap for every body shape (declared length or
    // chunked/no Content-Length) and buffers the accepted body for the route.
    if (declaredBodyTooLarge(context.request, bodyLimit)) {
      return payloadTooLarge();
    }
    const original = context.request;
    const limited = await applyBodyLimit(original, bodyLimit);
    if (!limited) return payloadTooLarge();
    rememberLimitedRequest(original, limited);
  }

  return next();
});
