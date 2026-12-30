// Request middleware: /dev/* dev-build gate, 64 KiB form body caps, security
// headers, special metadata routes, and opt-in dev performance tracing.
// Covered by dev-gate/request-limits/security-headers/well-known/perf-trace units and e2e/02-http.
import { defineMiddleware } from 'astro:middleware';
import {
  applyBodyLimit,
  declaredBodyTooLarge,
  rememberLimitedRequest,
  smallBodyLimitFor,
} from './server/request-limits';
import { devRouteBlocked } from './server/dev-gate';
import { withSecurityHeaders } from './server/security-headers';
import { didWebResponse, securityTxtResponse } from './server/well-known';
import { loadConfig } from './server/config';
import { assetLinksResponse } from './server/assetlinks';
import { NATIVE_CLIENT_ID_PATH, nativeClientMetadataResponse } from './server/native-metadata';
import { withPerfRequest } from './server/perf-trace';
import { runWithRequestContext } from './server/request-context';
import { isEnhancedMutationRequest, mutationJson } from './server/mutation-http';
import { startExpiryWorker, type ExpiryWorker, type ExpiryWorkerOptions } from './server/expiry-worker';


let expiryWorkerStarted = false;
function ensureExpiryWorkerStarted(): void {
  if (expiryWorkerStarted || import.meta.env.DEV) return;
  expiryWorkerStarted = true;
  const raw = process.env.CHATMO_EXPIRY_SWEEP_MS;
  const parsed = raw === undefined ? Number.NaN : Number(raw);
  const intervalMs = Number.isFinite(parsed) ? Math.max(0, parsed) : undefined;
  const worker = startExpiryWorker(intervalMs === undefined ? {} : { intervalMs });
  const stop = () => worker.stop();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

const PERF_TRACE_ENABLED = import.meta.env.DEV && Boolean(process.env.CHATMO_PERF_TRACE);
function payloadTooLarge(request: Request): Response {
  if (isEnhancedMutationRequest(request)) {
    return mutationJson(413, {
      error: 'PayloadTooLarge',
      message: 'request body too large',
    });
  }
  return new Response('payload too large', {
    status: 413,
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  });
}

// Every /dev/* route is a development affordance (gallery, create-space,
// stories/messages previews, story-scene fixture route). `import.meta.env.DEV`
// is a build-time constant: true under `astro dev`, false in a production
// build, so production returns 404 for the whole tree before any route runs
// (the decision is tested in src/server/dev-gate.unit.test.ts). Keep dev-only
// assets out of public/: @astrojs/node serves public files statically before
// this middleware.
export const onRequest = defineMiddleware(async (context, next) => {
  ensureExpiryWorkerStarted();
  const run = async (): Promise<Response> => {
    const { pathname } = context.url;
    if (pathname === '/.well-known/did.json') {
      return withSecurityHeaders(didWebResponse(context.request.method));
    }
    if (pathname === '/.well-known/assetlinks.json') {
      return withSecurityHeaders(assetLinksResponse(context.request.method));
    }
    if (pathname === '/.well-known/security.txt') {
      return withSecurityHeaders(securityTxtResponse(context.request.method));
    }
    if (pathname === NATIVE_CLIENT_ID_PATH) {
      return withSecurityHeaders(
        nativeClientMetadataResponse(loadConfig().origin, context.request.method),
      );
    }
    if (devRouteBlocked(pathname, import.meta.env.DEV)) {
      return withSecurityHeaders(
        new Response('Not found', {
          status: 404,
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        }),
      );
    }

    const bodyLimit = smallBodyLimitFor(pathname);
    if (bodyLimit !== null) {
      // The middleware enforces the cap for every body shape (declared length or
      // chunked/no Content-Length) and buffers the accepted body for the route.
      if (declaredBodyTooLarge(context.request, bodyLimit)) {
        return withSecurityHeaders(payloadTooLarge(context.request));
      }
      const original = context.request;
      const limited = await applyBodyLimit(original, bodyLimit);
      if (!limited) return withSecurityHeaders(payloadTooLarge(context.request));
      rememberLimitedRequest(original, limited);
    }

    return withSecurityHeaders(await next());
  };

  const runInRequest = () => runWithRequestContext(run, context.locals);
  return PERF_TRACE_ENABLED ? withPerfRequest(context.request, runInRequest) : runInRequest();
});

