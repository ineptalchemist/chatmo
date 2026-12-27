// Request body caps (#63). The node adapter's global limit fits a maximum-size
// story image (10 MiB) plus multipart overhead; small form routes get a much
// smaller cap enforced by middleware, including for bodies sent without a
// Content-Length header (chunked / streamed). Path entries also cover their
// subpaths (e.g. `/messages/<peer>` for the direct-message thread forms).
import { MAX_MEDIA_BLOB_BYTES } from './media-limits';

export { MAX_MEDIA_BLOB_BYTES } from './media-limits';
export const ADAPTER_BODY_SIZE_LIMIT = MAX_MEDIA_BLOB_BYTES + 2 * 1024 * 1024;
export const SMALL_BODY_LIMIT = 64 * 1024;
export const SMALL_BODY_PATHS = ['/login', '/logout', '/profile', '/settings', '/messages'] as const;
// D42 `/profile/home` is a multipart builder form (banner + up to 4 photos), so
// it is exempt from the 64 KiB `/profile` subpath cap and bounded by the
// adapter body limit instead (`HOME_BUILDER_BODY_LIMIT`).
export const HOME_BUILDER_PATH = '/profile/home';
export const HOME_BUILDER_BODY_LIMIT = ADAPTER_BODY_SIZE_LIMIT;

const smallBodyPathSet = new Set<string>(SMALL_BODY_PATHS);

function canonicalPathname(pathname: string): string {
  if (pathname.length <= 1) return pathname;
  return pathname.replace(/\/+$/, '') || '/';
}

export function smallBodyLimitFor(pathname: string): number | null {
  const canonical = canonicalPathname(pathname);
  if (canonical === HOME_BUILDER_PATH) return null;
  if (smallBodyPathSet.has(canonical)) return SMALL_BODY_LIMIT;
  for (const path of SMALL_BODY_PATHS) {
    if (canonical.startsWith(`${path}/`)) return SMALL_BODY_LIMIT;
  }
  return null;
}

export function declaredBodyTooLarge(request: Request, limit: number): boolean {
  const declared = request.headers.get('content-length');
  if (declared === null) return false;
  const declaredBytes = Number(declared);
  return Number.isFinite(declaredBytes) && declaredBytes > limit;
}

// Returns a Request with the body buffered when it fits in `limit`, or null
// when the declared Content-Length or the streamed body exceeds it. The body
// is read through a counting reader so a missing or false Content-Length cannot
// bypass the cap.
export async function applyBodyLimit(request: Request, limit: number): Promise<Request | null> {
  if (request.method === 'GET' || request.method === 'HEAD') return request;
  if (declaredBodyTooLarge(request, limit)) return null;
  if (request.body === null) return request;

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  }

  if (total === 0) {
    return new Request(request.url, {
      method: request.method,
      headers: request.headers,
      signal: request.signal,
    });
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new Request(request.url, {
    method: request.method,
    headers: request.headers,
    body,
    signal: request.signal,
  });
}

// Middleware buffers a small form body once (including chunked requests with no
// Content-Length) so the route can parse it without reading the stream twice.
// Astro page frontmatter gets the original Request, so the buffered replacement
// is keyed by it instead of swapping context.request.
const bufferedRequests = new WeakMap<Request, Request>();

export function rememberLimitedRequest(original: Request, limited: Request): void {
  if (original !== limited) bufferedRequests.set(original, limited);
}

// Reads a form body with the same cap, including chunked requests without a
// Content-Length. Returns null when the body exceeds `limit`; callers answer a
// plain 413.
export async function readFormDataWithLimit(
  request: Request,
  limit: number = SMALL_BODY_LIMIT,
): Promise<FormData | null> {
  const remembered = bufferedRequests.get(request);
  if (remembered) bufferedRequests.delete(request);
  const limited = remembered ?? (await applyBodyLimit(request, limit));
  if (!limited) return null;
  return limited.formData();
}

// The node adapter throws this while a route reads an over-limit body; routes
// map it to a plain-text 413 instead of letting it become a 500 page.
export function isBodyTooLargeError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === 'object'; depth += 1) {
    const candidate = current as { name?: unknown; message?: unknown; cause?: unknown };
    if (candidate.name === 'BodySizeLimitError') return true;
    if (
      typeof candidate.message === 'string' &&
      candidate.message.startsWith('Body size limit exceeded')
    ) {
      return true;
    }
    current = candidate.cause;
  }
  return false;
}
